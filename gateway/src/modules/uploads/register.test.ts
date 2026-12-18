import express from 'express';
import { existsSync } from 'fs';
import { mkdtemp, readdir, writeFile } from 'fs/promises';
import { createServer, IncomingHttpHeaders, Server } from 'http';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { text } from 'stream/consumers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const couch = vi.hoisted(() => ({ 'url': '' }));

vi.mock('../../config/couch.config', () => ({
  get 'couchBaseUrl'() {
    return couch.url;
  }
}));

import { respondWithError } from '../../middleware/errors';
import { registerUploadRoutes } from './register';

const listen = async (server: Server) => {
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const startGateway = async (dir: string) => {
  const app = express();
  app.use((req, res, next) => {
    res.locals.session = { 'name': req.headers['x-test-user'], 'roles': [] };
    next();
  });
  app.use(express.json());
  registerUploadRoutes(app, dir);
  app.use(respondWithError);
  return createServer(app);
};

const doc = '{"_id":"res-1","_attachments":{"a.pdf":{"follows":true,"length":10}}}';
const body = `--b\r\nContent-Type: application/json\r\n\r\n${doc}\r\n--b\r\n\r\n0123456789\r\n--b--`;
const contentType = 'multipart/related; boundary="b"';

describe('upload routes', () => {
  let dir: string;
  let gateway: Server;
  let couchServer: Server;
  let gatewayUrl: string;
  let couchUrl: string;
  let couchPuts: Array<{ url: string; headers: IncomingHttpHeaders; body: string }>;
  let couchAnswer: { status: number; body: unknown };

  const call = (path: string, user: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    fetch(`${gatewayUrl}${path}`, { ...init, 'headers': { 'x-test-user': user, 'cookie': `AuthSession=${user}-cookie`, ...init.headers } });

  const create = async (user = 'amara', fields: object = {}) => {
    const response = await call('/uploads', user, {
      'method': 'POST',
      'headers': { 'content-type': 'application/json' },
      'body': JSON.stringify({ 'db': 'resources', 'docId': 'res-1', contentType, 'length': body.length, ...fields })
    });
    return { 'status': response.status, 'id': (await response.json()).id };
  };

  const patch = (id: string, offset: number, chunk: string, user = 'amara') => call(`/uploads/${id}`, user, {
    'method': 'PATCH',
    'headers': { 'content-type': 'application/offset+octet-stream', 'upload-offset': `${offset}` },
    'body': chunk
  });

  beforeAll(async () => {
    dir = join(await mkdtemp(join(tmpdir(), 'uploads-test-')), 'parts');
    couchServer = createServer(async (req, res) => {
      couchPuts.push({ 'url': req.url as string, 'headers': req.headers, 'body': await text(req) });
      res.writeHead(couchAnswer.status, { 'content-type': 'application/json' }).end(JSON.stringify(couchAnswer.body));
    });
    couchUrl = await listen(couchServer);
    gateway = await startGateway(dir);
    gatewayUrl = await listen(gateway);
  });

  afterAll(() => Promise.all([ gateway, couchServer ].map((server) => new Promise((resolve) => server.close(resolve)))));

  beforeEach(() => {
    couch.url = couchUrl;
    couchPuts = [];
    couchAnswer = { 'status': 201, 'body': { 'ok': true, 'id': 'res-1', 'rev': '1-a' } };
  });

  afterEach(() => vi.useRealTimers());

  it('stores chunks and PUTs the whole body to CouchDB as the member once the last one arrives', async () => {
    const { status, id } = await create();
    expect(status).toEqual(201);
    expect(id).toMatch(/^[0-9a-f]{32}$/);

    expect(await (await patch(id, 0, body.slice(0, 40))).json()).toEqual({ 'offset': 40 });
    expect(couchPuts).toEqual([]);
    const last = await patch(id, 40, body.slice(40));

    const result = { 'status': 201, 'body': { 'ok': true, 'id': 'res-1', 'rev': '1-a' } };
    expect(await last.json()).toEqual({ 'offset': body.length, result });
    expect(couchPuts).toEqual([ {
      'url': '/resources/res-1',
      'headers': expect.objectContaining({
        'cookie': 'AuthSession=amara-cookie', 'content-type': contentType, 'content-length': `${body.length}`
      }),
      body
    } ]);
    expect(await readdir(dir)).toEqual([]);
  });

  it('tells a retry where the upload stands, and returns the stored result once it has finished', async () => {
    const { id } = await create();
    await patch(id, 0, body.slice(0, 40));

    expect(await (await call(`/uploads/${id}`, 'amara')).json()).toEqual({ 'offset': 40 });
    await patch(id, 40, body.slice(40));
    expect(await (await call(`/uploads/${id}`, 'amara')).json())
      .toEqual({ 'offset': body.length, 'result': { 'status': 201, 'body': { 'ok': true, 'id': 'res-1', 'rev': '1-a' } } });
    expect((await patch(id, body.length, '')).status).toEqual(412);
    expect(couchPuts.length).toEqual(1);
  });

  it('stores CouchDB\'s refusal as the result', async () => {
    const conflict = { 'error': 'conflict', 'reason': 'Document update conflict.' };
    couchAnswer = { 'status': 409, 'body': conflict };
    const { id } = await create();

    expect(await (await patch(id, 0, body)).json()).toEqual({ 'offset': body.length, 'result': { 'status': 409, 'body': conflict } });
  });

  it('keeps the file when CouchDB can\'t be reached, and an empty chunk at the full length saves it again', async () => {
    couch.url = 'http://127.0.0.1:1';
    const { id } = await create();

    expect((await patch(id, 0, body)).status).toEqual(500);
    expect(await (await call(`/uploads/${id}`, 'amara')).json()).toEqual({ 'offset': body.length });
    couch.url = couchUrl;
    expect((await (await patch(id, body.length, '')).json()).result.status).toEqual(201);
    expect(couchPuts.map((put) => put.body)).toEqual([ body ]);
  });

  it('answers another member as if the upload didn\'t exist', async () => {
    const { id } = await create();

    expect((await call(`/uploads/${id}`, 'jo')).status).toEqual(404);
    expect((await patch(id, 0, body, 'jo')).status).toEqual(404);
    expect(await (await call(`/uploads/${id}`, 'amara')).json()).toEqual({ 'offset': 0 });
  });

  it('refuses a chunk at the wrong offset or past the length', async () => {
    const { id } = await create();
    await patch(id, 0, body.slice(0, 40));

    expect((await patch(id, 0, body.slice(0, 40))).status).toEqual(412);
    expect((await patch(id, 40, `${body.slice(40)}extra`)).status).toEqual(413);
    expect(await (await call(`/uploads/${id}`, 'amara')).json()).toEqual({ 'offset': 40 });
  });

  it('refuses an upload that is not a multipart doc write within 1 GB', async () => {
    expect((await create('amara', { 'length': 1024 * 1024 * 1024 + 1 })).status).toEqual(400);
    expect((await create('amara', { 'contentType': 'application/pdf' })).status).toEqual(400);
    expect((await create('amara', { 'db': '../_users' })).status).toEqual(400);
    expect((await create('amara', { 'docId': '' })).status).toEqual(400);
    expect((await create('amara', { 'docId': '..' })).status).toEqual(400);
  });

  it('removes partials left from before a restart, and uploads untouched for a day', async () => {
    vi.useFakeTimers({ 'toFake': [ 'setInterval', 'Date' ] });
    const restartDir = await mkdtemp(join(tmpdir(), 'uploads-test-'));
    await writeFile(join(restartDir, 'stale'), 'left over');
    const restarted = await startGateway(restartDir);
    const firstUrl = gatewayUrl;
    gatewayUrl = await listen(restarted);
    try {
      const { id } = await create();
      expect(await readdir(restartDir)).toEqual([ id ]);
      await patch(id, 0, body.slice(0, 40));

      vi.advanceTimersByTime(25 * 60 * 60 * 1000);

      await vi.waitFor(() => expect(existsSync(join(restartDir, id))).toBe(false));
      expect((await call(`/uploads/${id}`, 'amara')).status).toEqual(404);
    } finally {
      gatewayUrl = firstUrl;
      await new Promise((resolve) => restarted.close(resolve));
    }
  });
});
