import Anthropic, { toFile } from '@anthropic-ai/sdk';
import { createReadStream } from 'fs';

import { streamResourceAttachment } from './db.utils';
import { cachedPromise } from './promise-cache.utils';
import { pdfInfo, pdfText, withDownloadedPdf } from './text-extraction.utils';

export const MAX_DOCUMENT_PAGES = 100;
export const MAX_DOCUMENT_TOKENS = 100000;
const FILE_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const REUSE_MARGIN_MS = 60 * 60 * 1000;
const UPLOAD_CACHE_SIZE = 1000;
const PAGE_IMAGE_TOKENS = 1600;
const CHARACTERS_PER_TOKEN = 3;

export interface ClaudePdf {
  fileId: string | null;
  pages: number;
  tokens: number;
  expiresAt: number;
}

const uploads = new Map<string, Promise<ClaudePdf>>();

function uploadPdf(client: Anthropic, resourceId: string, attachmentName: string): Promise<ClaudePdf> {
  const expiresAt = Date.now() + FILE_LIFETIME_SECONDS * 1000;
  return withDownloadedPdf((signal) => streamResourceAttachment(resourceId, attachmentName, signal), async (filePath, signal) => {
    const { pages, encrypted } = await pdfInfo(filePath, signal);
    if (encrypted || pages > MAX_DOCUMENT_PAGES) {
      return { 'fileId': null, pages, 'tokens': 0, expiresAt };
    }
    const tokens = pages * PAGE_IMAGE_TOKENS + Math.ceil((await pdfText(filePath, signal)).length / CHARACTERS_PER_TOKEN);
    if (tokens > MAX_DOCUMENT_TOKENS) {
      return { 'fileId': null, pages, tokens, expiresAt };
    }
    const file = await client.files.upload({
      'file': await toFile(createReadStream(filePath), 'document.pdf', { 'type': 'application/pdf' }),
      'expires_in_seconds': FILE_LIFETIME_SECONDS
    }, { signal });
    // eslint-disable-next-line no-console
    console.log(`Uploaded attachment ${attachmentName} of resource ${resourceId} as ${file.id}: ${pages} pages, ${tokens} tokens`);
    return { 'fileId': file.id, pages, tokens, expiresAt };
  });
}

export async function claudePdf(client: Anthropic, resourceId: string, attachmentName: string, digest: string): Promise<ClaudePdf> {
  const key = JSON.stringify([ client.apiKey, resourceId, attachmentName, digest ]);
  const upload = () => uploadPdf(client, resourceId, attachmentName);
  const pdf = await cachedPromise(uploads, UPLOAD_CACHE_SIZE, key, upload);
  if (pdf.expiresAt - Date.now() > REUSE_MARGIN_MS) {
    return pdf;
  }
  uploads.delete(key);
  return cachedPromise(uploads, UPLOAD_CACHE_SIZE, key, upload);
}
