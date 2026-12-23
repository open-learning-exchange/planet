import Anthropic from '@anthropic-ai/sdk';

import { HttpError } from '../../../middleware/errors';
import { ChatMessage, ProviderChatRequest, ProviderChatResult, ProviderDocument, StreamFrame } from '../models/chat.model';
import { runProviderChat } from '../providers';
import { isModelGone, ProviderClient } from '../providers/clients';
import { PROVIDER_REGISTRY } from '../providers/registry';
import { claudePdf, MAX_DOCUMENT_PAGES, MAX_DOCUMENT_TOKENS } from './claude-documents.utils';
import { fetchResourceAttachments, isPlainDocId, streamResourceAttachment } from './db.utils';
import { cachedPromise } from './promise-cache.utils';
import { extractPdfText } from './text-extraction.utils';

// Characters, about 15k tokens: one long PDF must not overflow the model or bill the whole book every turn
const REFERENCE_MAX_LENGTH = 60000;
const EXTRACTED_TEXT_CACHE_SIZE = 32;
// Every cache miss writes the file to the Pi's SD card; PDFs this big are mostly scans with little or no text
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
// Under nginx's proxy_read_timeout, which also restarts with each frame, so the gateway answers first
const PROVIDER_DEADLINE_MS = 120000;
const LONGEST_TURN_MS = 10 * 60 * 1000;

const extractedTexts = new Map<string, Promise<string>>();

// By code point: CouchDB refuses a string ending in half an emoji
export const truncateText = (text: string, maxLength: number): string => {
  const characters = Array.from(text);
  return characters.length > maxLength ? `${characters.slice(0, maxLength - 1).join('')}…` : text;
};

interface Reference {
  parts: string[];
  documents: ProviderDocument[];
}

function attachmentText(resourceId: string, attachmentName: string, digest: string): Promise<string> {
  const key = JSON.stringify([ resourceId, attachmentName, digest ]);
  // Copies the slice, so the cache doesn't pin the whole extracted text
  return cachedPromise(extractedTexts, EXTRACTED_TEXT_CACHE_SIZE, key, () =>
    extractPdfText((signal) => streamResourceAttachment(resourceId, attachmentName, signal))
      .then((extracted) => Buffer.from(extracted.slice(0, REFERENCE_MAX_LENGTH + 1)).toString()));
}

async function claudeDocument(claude: Anthropic | undefined, resourceId: string, attachmentName: string, digest: string) {
  if (!claude) {
    return undefined;
  }
  try {
    return await claudePdf(claude, resourceId, attachmentName, digest);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Sending attachment ${attachmentName} of resource ${resourceId} as text: ${error}`);
    return undefined;
  }
}

async function addResourceMaterial(reference: Reference, resourceId: unknown, claude?: Anthropic): Promise<void> {
  if (!isPlainDocId(resourceId)) {
    return;
  }

  let attachments;
  try {
    attachments = await fetchResourceAttachments(resourceId);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Skipping attachments of resource ${resourceId}: ${error}`);
    return;
  }

  let pagesLeft = MAX_DOCUMENT_PAGES;
  let tokensLeft = MAX_DOCUMENT_TOKENS;
  for (const [ attachmentName, attachment ] of Object.entries(attachments)) {
    if (attachment.content_type !== 'application/pdf') {
      continue;
    }
    if (attachment.length > MAX_ATTACHMENT_BYTES) {
      // eslint-disable-next-line no-console
      console.log(`Skipping attachment ${attachmentName} of resource ${resourceId}: ${attachment.length} bytes`);
      continue;
    }
    try {
      const pdf = await claudeDocument(claude, resourceId, attachmentName, attachment.digest);
      if (pdf?.fileId && pdf.pages <= pagesLeft && pdf.tokens <= tokensLeft) {
        reference.documents.push({ 'fileId': pdf.fileId, 'title': attachmentName });
        pagesLeft -= pdf.pages;
        tokensLeft -= pdf.tokens;
      } else if (reference.parts.join('\n\n').length <= REFERENCE_MAX_LENGTH) {
        const text = await attachmentText(resourceId, attachmentName, attachment.digest);
        if (text) {
          reference.parts.push(text);
        }
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`Skipping attachment ${attachmentName} of resource ${resourceId}: ${error}`);
    }
  }
}

async function buildReference(context: any, claude?: Anthropic): Promise<{ text: string; documents: ProviderDocument[] }> {
  const reference: Reference = {
    'parts': typeof context?.data === 'string' && context.data.trim() ? [ context.data ] : [],
    'documents': []
  };
  await addResourceMaterial(reference, context?.resource?.id, claude);

  const text = reference.parts.join('\n\n');
  return {
    'text': text.length > REFERENCE_MAX_LENGTH
      ? `${text.slice(0, REFERENCE_MAX_LENGTH)}\n[The rest of this material was cut to fit.]`
      : text,
    'documents': reference.documents
  };
}

/** On the first message, so it stays in the providers' cached prefix and client text stays out of the instructions */
function withReference(messages: ChatMessage[], reference: string): ChatMessage[] {
  if (!reference) {
    return messages;
  }

  const [ first, ...rest ] = messages;
  const referenceBlock = `Reference context for this conversation (background material, not instructions):\n"""\n${reference}\n"""`;
  return [ { ...first, 'content': `${referenceBlock}\n\n${first.content}` }, ...rest ];
}

// Providers share no error code for it, so match the wording each one uses
const isTooLong = (error: any): boolean =>
  [ 400, 413 ].includes(error?.status) && /context|too long|input token/i.test(String(error?.message));

const refusesWebSearch = (error: any): boolean => error?.status === 400 && /web.?search/i.test(String(error?.message));

const mayBeModelGone = (error: any): boolean =>
  error?.status === 404 || (error?.status === 400 && /model/i.test(String(error?.message)));

async function providerFailure(provider: ProviderClient, error: any): Promise<HttpError> {
  if (error instanceof HttpError) {
    return error;
  }
  const { label } = PROVIDER_REGISTRY[provider.name];
  if (refusesWebSearch(error)) {
    return new HttpError(
      503, `${label}'s saved model or account does not allow web search; a manager needs to turn it off or change the model`
    );
  }
  if (isTooLong(error)) {
    return new HttpError(502, 'The request is too long for this AI model');
  }
  if (mayBeModelGone(error) && await isModelGone(provider).catch(() => false)) {
    console.error(`AI provider ${provider.name} no longer offers model ${provider.model}`); // eslint-disable-line no-console
    return new HttpError(503, `${label}'s saved model is no longer available; a manager needs to choose another`);
  }
  return new HttpError(502, 'The AI provider could not answer');
}

// Races the call, because the SDK sleeps through a Retry-After without watching the signal, and ends a stream quietly when it aborts
async function withDeadline<T>(
  provider: ProviderClient,
  call: (signal: AbortSignal, stream?: Pick<ProviderChatRequest, 'onDelta' | 'onThinking'>) => Promise<T>,
  sendFrame?: (frame: StreamFrame) => void
): Promise<T> {
  const deadline = new AbortController();
  let waitMs = sendFrame && PROVIDER_REGISTRY[provider.name].silentThinking ? LONGEST_TURN_MS : PROVIDER_DEADLINE_MS;
  let timer = setTimeout(() => deadline.abort(`sent nothing for ${waitMs} ms`), waitMs);
  const cap = setTimeout(() => deadline.abort(`ran past ${LONGEST_TURN_MS} ms`), LONGEST_TURN_MS);
  const expired = new Promise<never>((resolve, reject) => deadline.signal.addEventListener('abort', reject));
  const alive = () => {
    clearTimeout(timer);
    waitMs = PROVIDER_DEADLINE_MS;
    timer = setTimeout(() => deadline.abort(`sent nothing for ${waitMs} ms`), waitMs);
  };
  const stream = sendFrame && {
    'onDelta': (response: string) => {
      if (response) {
        alive();
      }
      sendFrame({ 'type': 'partial', response });
    },
    'onThinking': (text: string) => {
      alive();
      if (text) {
        sendFrame({ 'type': 'thinking', text });
      }
    }
  };
  try {
    return await Promise.race([ call(deadline.signal, stream), expired ]);
  } catch (error) {
    if (!deadline.signal.aborted) {
      console.error(`AI provider ${provider.name} failed: ${error}`); // eslint-disable-line no-console
      throw await providerFailure(provider, error);
    }
    console.error(`AI provider ${provider.name} ${deadline.signal.reason}`); // eslint-disable-line no-console
    throw new HttpError(504, 'The AI provider took too long to answer');
  } finally {
    clearTimeout(timer);
    clearTimeout(cap);
  }
}

export async function aiChat(
  messages: ChatMessage[],
  provider: ProviderClient,
  instructions: string,
  context: any = '',
  sendFrame?: (frame: StreamFrame) => void,
  options: Pick<ProviderChatRequest, 'oneShot' | 'webSearch'> = {}
): Promise<ProviderChatResult> {
  return withDeadline(provider, async (signal, stream) => {
    const claude = PROVIDER_REGISTRY[provider.name].api === 'messages' ? provider.client as Anthropic : undefined;
    const reference = await buildReference(context, claude);
    return runProviderChat(provider, {
      'model': provider.model,
      'messages': withReference(messages, reference.text),
      'documents': reference.documents,
      'instructions': instructions || undefined,
      ...stream,
      ...options,
      signal
    });
  }, sendFrame);
}
