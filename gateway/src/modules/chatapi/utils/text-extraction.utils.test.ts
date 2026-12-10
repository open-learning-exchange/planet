import { readdir } from 'fs/promises';
import { createServer, RequestListener, Server } from 'http';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { afterEach, describe, expect, it, vi } from 'vitest';

const couch = vi.hoisted(() => ({ 'couchBaseUrl': '', 'couchAdminHeaders': {} }));
vi.mock('../../../config/couch.config', () => couch);

import { streamResourceAttachment } from './db.utils';
import { extractPdfText } from './text-extraction.utils';

const tempDirs = async () => (await readdir(tmpdir())).filter((name) => name.startsWith('chatapi-'));

describe('extractPdfText', () => {
  let server: Server;

  const serveCouch = async (listener: RequestListener) => {
    server = createServer(listener);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    couch.couchBaseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  const extractGuide = () => extractPdfText((signal) => streamResourceAttachment('resource-1', 'guide.pdf', signal), 300);

  afterEach(() => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));

  it('rejects a download that CouchDB drops partway, removing its temp file', async () => {
    await serveCouch((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': '100000' });
      res.write('%PDF-1.4 partial');
      setTimeout(() => res.socket?.destroy(), 20);
    });
    const before = await tempDirs();

    await expect(extractGuide()).rejects.toThrow();
    expect(await tempDirs()).toEqual(before);
  });

  it('gives up on a download that stalls after the headers, removing its temp file', async () => {
    await serveCouch((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': '100000' });
      res.write('%PDF-1.4 partial');
    });
    const before = await tempDirs();

    await expect(extractGuide()).rejects.toThrow();
    expect(await tempDirs()).toEqual(before);
  });
});
