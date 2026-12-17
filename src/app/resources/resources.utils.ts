import mime from 'mime';

import { formatBytes } from '@shared/utils';
import { coverUrl } from '@shared/ui/cover';

import { fileTypes } from './resources.constants';

interface ResourceAttachment {
  content_type?: string;
  length?: number;
}

interface ResourceDocumentWithAttachments {
  openWhichFile?: string;
  coverFileName?: string;
  _attachments?: Record<string, ResourceAttachment>;
}

const attachmentsFor = (doc?: ResourceDocumentWithAttachments | null): Record<string, ResourceAttachment> =>
  Object.fromEntries(Object.entries(doc?._attachments ?? {}).filter(([ name ]) => name !== doc?.coverFileName));

export const resourceFileNames = (doc?: ResourceDocumentWithAttachments | null): string[] => Object.keys(attachmentsFor(doc));

export const hasResourceFile = (doc?: ResourceDocumentWithAttachments | null): boolean => resourceFileNames(doc).length > 0;

export const resourceCoverUrl = (doc: ResourceDocumentWithAttachments & { _id?: string }, parentDomain?: string): string =>
  doc._attachments?.[doc.coverFileName] ? coverUrl('resources', doc, parentDomain) : '';

export const resourceAttachmentFilename = (doc?: ResourceDocumentWithAttachments | null): string => {
  const attachments = attachmentsFor(doc);
  if (doc?.openWhichFile && attachments[doc.openWhichFile]) {
    return doc.openWhichFile;
  }
  return Object.keys(attachments)[0] ?? '';
};

export const resourceDownloadFilename = (title: string | undefined, filename: string): string => {
  const name = title?.trim();
  if (!name) {
    return '';
  }
  const basename = filename.slice(filename.lastIndexOf('/') + 1);
  const dot = basename.lastIndexOf('.');
  const extension = dot > -1 ? basename.slice(dot) : '';
  return name.toLowerCase().endsWith(extension.toLowerCase()) ? name : name + extension;
};

const fileTypeFor = (value: string) => fileTypes.find(fileType => fileType.value === value);

const matchFileType = (contentType?: string | null) => fileTypes.find(({ pattern }) => contentType && pattern?.test(contentType));

const attachmentFileType = (doc: ResourceDocumentWithAttachments, filename: string) => {
  const storedType = doc._attachments?.[filename]?.content_type?.split(';')[0].trim().toLowerCase();
  return matchFileType(storedType) ?? matchFileType(mime.getType(filename)) ?? fileTypeFor('other');
};

// Zip uploads are unzipped, so an unzipped web page without a chosen start file is a web bundle
export const resourceFileType = (doc?: ResourceDocumentWithAttachments | null) => {
  const filename = resourceAttachmentFilename(doc);
  if (!filename) {
    return undefined;
  }
  const isWebBundle = filename !== doc?.openWhichFile &&
    Object.keys(attachmentsFor(doc)).some(name => attachmentFileType(doc, name).value === 'html');
  return isWebBundle ? fileTypeFor('html') : attachmentFileType(doc, filename);
};

export const resourceFileTypeValue = (doc?: ResourceDocumentWithAttachments | null) => resourceFileType(doc)?.value;

export const formatResourceAttachmentSize = (
  doc?: ResourceDocumentWithAttachments | null,
  filename?: string
): string => {
  const attachments = attachmentsFor(doc);
  const selectedFilename = filename || resourceAttachmentFilename(doc);
  return formatBytes(attachments[selectedFilename]?.length);
};

export const formatResourceAttachmentsSize = (doc?: ResourceDocumentWithAttachments | null): string => {
  const attachmentLengths = Object.values(attachmentsFor(doc))
    .map(attachment => attachment.length)
    .filter((length): length is number => length !== undefined);
  if (attachmentLengths.length === 0) {
    return '';
  }
  const totalSize = attachmentLengths.reduce((total, length) => total + length, 0);
  return formatBytes(totalSize);
};
