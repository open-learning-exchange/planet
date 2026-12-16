import { couchAttachmentUrl } from '@shared/utils';

import { environment } from '../../../environments/environment';

export const coverUrl = (db: string, doc: { _id?: string, coverFileName?: string }, parentDomain?: string): string => {
  if (!doc?._id || !doc.coverFileName) {
    return '';
  }
  const base = parentDomain ? `${environment.parentProtocol}://${parentDomain}` : environment.couchAddress;
  return couchAttachmentUrl(base, db, doc._id, doc.coverFileName);
};
