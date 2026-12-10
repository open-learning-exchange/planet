import { Readable } from 'stream';
import { ReadableStream } from 'stream/web';

import { couchAdminHeaders, couchBaseUrl, resourceDB } from '../../../config/couch.config';
import { SessionInfo } from '../../../middleware/auth';
import { Attachment, DbDoc } from '../models/db-doc.model';

export const isUserConversationOwner = (doc: Pick<DbDoc, 'user'>, session: SessionInfo): boolean => doc.user === session.name;

// nano sends `_design`/`_local` ids unencoded, so `_design/../<db>/<id>` would reach other databases as the gateway's admin
export const isPlainDocId = (id: unknown): id is string => typeof id === 'string' && /^[^_/][^/]*$/.test(id);

export async function fetchResourceAttachments(docId: string): Promise<Record<string, Attachment>> {
  const doc = await resourceDB.get(docId) as { _attachments?: Record<string, Attachment> };
  return doc._attachments || {};
}

export async function streamResourceAttachment(docId: string, attachmentName: string, signal: AbortSignal): Promise<Readable> {
  const response = await fetch(
    `${couchBaseUrl}/resources/${encodeURIComponent(docId)}/${encodeURIComponent(attachmentName)}`,
    { 'headers': couchAdminHeaders, signal }
  );
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`CouchDB answered ${response.status}`);
  }
  return Readable.fromWeb(response.body as ReadableStream);
}
