import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import { tmpdir } from 'os';
import { join } from 'path';
import WebSocket from 'ws';

import { authenticateUpgrade, OpenRoute, requireManager, requireSessionExcept } from './middleware/auth';
import { respondWithError } from './middleware/errors';
import { browserCors } from './middleware/origin';
import { registerChatApiRoutes, registerChatApiWebSocket } from './modules/chatapi/register';
import { registerPublicRoutes } from './modules/public/register';
import { registerCurrencyRoutes } from './modules/currency/register';
import { registerKeyRoutes } from './modules/keys/register';
import { registerUploadRoutes } from './modules/uploads/register';
import { getConfiguration, reloadConfiguration } from './services/config.service';
import { getKeys } from './services/keys.service';

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ 'noServer': true, 'path': '/api/chat' });
const api = express.Router();

const openRoutes: OpenRoute[] = [
  { 'methods': [ 'GET', 'HEAD' ], 'path': /^\/api\/?$/i },
  { 'methods': [ 'GET', 'HEAD' ], 'path': /^\/api\/chat\/providers\/?$/i },
  { 'methods': [ 'GET', 'HEAD', 'POST' ], 'path': /^\/api\/public\//i }
];

app.use(browserCors);
app.use(requireSessionExcept(openRoutes));
// Parse JSON bodies (as sent by API clients)
app.use(express.json({ 'limit': '10MB' }));

api.get('/', (req: Request, res: Response) => {
  void req;
  res.status(200).json({
    'status': 'Success',
    'message': 'OLE Gateway Service',
  });
});

api.post('/configuration/reload', requireManager, (req: Request, res: Response, next: NextFunction) => {
  reloadConfiguration().then(() => res.status(204).end(), next);
});

registerChatApiRoutes(api);
registerPublicRoutes(api);
registerChatApiWebSocket(wss);
registerCurrencyRoutes(api);
registerKeyRoutes(api);
registerUploadRoutes(api, join(tmpdir(), 'planet-uploads'));
app.use('/api', api);
server.on('upgrade', authenticateUpgrade(wss));

app.use(respondWithError);

const port = Number(process.env.SERVE_PORT || 5000);

server.listen(port, () => console.log(`Gateway running on port ${port}`)); // eslint-disable-line no-console

// A failed read is logged, and the next request tries again
getConfiguration().catch(() => undefined);
getKeys('ai').catch(() => undefined);
