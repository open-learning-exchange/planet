import { randomBytes } from 'crypto';
import { once } from 'events';
import { Request, Response, Router } from 'express';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, rm, writeFile } from 'fs/promises';
import { IncomingHttpHeaders, request } from 'http';
import { join } from 'path';
import { json } from 'stream/consumers';
import { pipeline } from 'stream/promises';

import { couchBaseUrl } from '../../config/couch.config';
import { SessionInfo, sessionCredentials } from '../../middleware/auth';
import { HttpError } from '../../middleware/errors';

interface UploadResult {
  status: number;
  body: unknown;
}

interface Upload {
  owner: string;
  db: string;
  docId: string;
  contentType: string;
  length: number;
  offset: number;
  // CouchDB reads only as fast as it writes, so the bytes fed to it track the save
  saved: number;
  touched: number;
  busy: boolean;
  saving: boolean;
  result?: UploadResult;
}

// nginx's client_max_body_size
const MAX_LENGTH = 1024 * 1024 * 1024;
const ABANDONED_MS = 24 * 60 * 60 * 1000;
const SWEEP_MS = 60 * 60 * 1000;
// A healthy save never sits idle this long
const STALLED_MS = 2 * 60 * 1000;
const DB_NAME = /^[a-z][a-z0-9_$()+-]*$/;

const putToCouch = async (upload: Upload, path: string, headers: IncomingHttpHeaders): Promise<UploadResult> => {
  const couchRequest = request(`${couchBaseUrl}/${upload.db}/${encodeURIComponent(upload.docId)}`, {
    'method': 'PUT',
    'headers': { ...sessionCredentials(headers), 'content-type': upload.contentType, 'content-length': upload.length }
  });
  couchRequest.setTimeout(STALLED_MS, () => couchRequest.destroy(new Error('CouchDB stopped answering')));
  const file = createReadStream(path).on('data', (chunk) => {
    upload.saved += chunk.length;
  });
  const [ [ couchResponse ] ] = await Promise.all([ once(couchRequest, 'response'), pipeline(file, couchRequest) ]);
  return { 'status': couchResponse.statusCode, 'body': await json(couchResponse) };
};

// The last chunk doesn't wait for it: a Pi's SD card takes about 140 s for 450 MB, past nginx's 150 s
const save = async (upload: Upload, path: string, headers: IncomingHttpHeaders) => {
  upload.saving = true;
  upload.saved = 0;
  try {
    const result = await putToCouch(upload, path, headers);
    // CouchDB 2.3.1 can answer 500 after storing the doc, so the file stays for Retry's save, whose 409 tells the browser
    if (result.status >= 500) {
      throw new Error(`CouchDB answered ${result.status}`);
    }
    upload.result = result;
    await rm(path);
  } catch (error) {
    console.error(`Error saving an upload to ${upload.db}: ${error}`); // eslint-disable-line no-console
  } finally {
    upload.saving = false;
  }
};

const position = ({ offset, saving, saved, result }: Upload) => ({ offset, saving, saved, result });

// The browser sends the multipart body it would have PUT to CouchDB in chunks, each a short request, so a slow link
// stays under Cloudflare's 120 s limit and a dropped connection resumes from the last chunk stored
export function registerUploadRoutes(app: Router, dir: string) {
  const uploads = new Map<string, Upload>();
  const partPath = (id: string) => join(dir, id);
  // A restart loses the records, so partials from before it can never finish
  const ready = rm(dir, { 'recursive': true, 'force': true }).then(() => mkdir(dir, { 'recursive': true }));

  setInterval(() => {
    for (const [ id, upload ] of uploads) {
      if (!upload.busy && !upload.saving && Date.now() - upload.touched > ABANDONED_MS) {
        uploads.delete(id);
        rm(partPath(id), { 'force': true }).catch(() => undefined);
      }
    }
  }, SWEEP_MS).unref();

  // Another member's upload answers as unknown, the same as one that never existed
  const ownUpload = (req: Request<{ id: string }>, res: Response) => {
    const upload = uploads.get(req.params.id);
    if (!upload || upload.owner !== (res.locals.session as SessionInfo).name) {
      throw new HttpError(404, 'Unknown upload');
    }
    upload.touched = Date.now();
    return upload;
  };

  app.post('/uploads', async (req: Request, res: Response) => {
    const { db, docId, contentType, length } = req.body ?? {};
    if (
      // A dot segment would turn the PUT into a database or server URL
      typeof db !== 'string' || !DB_NAME.test(db) || typeof docId !== 'string' || [ '', '.', '..' ].includes(docId) ||
      typeof contentType !== 'string' || !contentType.startsWith('multipart/related;') ||
      !Number.isInteger(length) || length < 1 || length > MAX_LENGTH
    ) {
      throw new HttpError(400, 'An upload needs a db, a docId, a multipart/related contentType and a length up to 1 GB');
    }
    await ready;
    const id = randomBytes(16).toString('hex');
    await writeFile(partPath(id), '');
    const owner = (res.locals.session as SessionInfo).name;
    uploads.set(id, {
      owner, db, docId, contentType, length, 'offset': 0, 'saved': 0, 'touched': Date.now(), 'busy': false, 'saving': false
    });
    res.status(201).json({ id });
  });

  app.get('/uploads/:id', (req: Request<{ id: string }>, res: Response) => {
    res.status(200).json(position(ownUpload(req, res)));
  });

  // An empty chunk at the full length starts the save again, after one that ended without CouchDB's answer
  app.patch('/uploads/:id', async (req: Request<{ id: string }>, res: Response) => {
    const upload = ownUpload(req, res);
    if (upload.busy || upload.saving || upload.result || Number(req.headers['upload-offset']) !== upload.offset) {
      throw new HttpError(412, `The upload is at ${upload.offset} bytes`);
    }
    if (!(Number(req.headers['content-length']) <= upload.length - upload.offset)) {
      throw new HttpError(413, 'A chunk needs a Content-Length that stays within the upload\'s length');
    }
    const path = partPath(req.params.id);
    const file = createWriteStream(path, { 'flags': 'a' });
    upload.busy = true;
    try {
      await pipeline(req, file);
    } finally {
      upload.offset += file.bytesWritten;
      upload.busy = false;
    }
    if (upload.offset === upload.length) {
      void save(upload, path, req.headers);
    }
    res.status(200).json(position(upload));
  });
}
