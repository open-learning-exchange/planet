import { Router } from 'express';
import WebSocket from 'ws';

import { requireManager, SessionInfo } from '../../middleware/auth';
import { HttpError, toHttpError } from '../../middleware/errors';
import { DbDoc } from './models/db-doc.model';
import { listProviders } from './providers/clients';
import { chat, chatNoSave } from './services/chat.service';
import { chatUsage, conversationChange, getConversation, listConversations, updateConversation } from './services/history.service';

// Under nginx's 150 s proxy_read_timeout, so a model that thinks for minutes before writing keeps its socket
const HEARTBEAT_MS = 30000;

const isValidData = (data: any) => data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 0;

const respondWithConversation = (res: any, next: any, conversation?: DbDoc) => conversation ?
  res.status(200).json(conversation) :
  next(new HttpError(404, 'Conversation not found'));

export function registerChatApiRoutes(app: Router) {
  app.post('/chat', async (req: any, res: any, next: any) => {
    const { data, save } = req.body ?? {};

    if (!isValidData(data)) {
      return next(new HttpError(400, 'The "data" field must be a non-empty object'));
    }

    try {
      if (!save) {
        const response = await chatNoSave(data.content, data.aiProvider, data.context);
        return res.status(200).json({
          'status': 'Success',
          'chat': response
        });
      }
      const response = await chat(data, res.locals.session, false);
      return res.status(201).json({
        'status': 'Success',
        'chat': response.completionText,
        'citations': response.citations,
        'couchDBResponse': response.couchSaveResponse
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/chat/providers', (req: any, res: any, next: any) => {
    void req;
    listProviders().then((providers) => res.status(200).json({ providers })).catch(next);
  });

  app.get('/chat/conversations', (req: any, res: any, next: any) => {
    void req;
    listConversations(res.locals.session).then((conversations) => res.status(200).json(conversations)).catch(next);
  });

  app.get('/chat/conversations/:id', (req: any, res: any, next: any) => {
    getConversation(req.params.id, res.locals.session).then((conversation) => respondWithConversation(res, next, conversation)).catch(next);
  });

  app.patch('/chat/conversations/:id', (req: any, res: any, next: any) => {
    const change = conversationChange(req.body);
    if (!change) {
      return next(new HttpError(400, 'Send a non-empty "title" or "shared": true'));
    }
    return updateConversation(req.params.id, res.locals.session, change)
      .then((conversation) => respondWithConversation(res, next, conversation))
      .catch(next);
  });

  app.get('/chat/usage', requireManager, (req: any, res: any, next: any) => {
    void req;
    chatUsage().then((usage) => res.status(200).json(usage)).catch(next);
  });
}

export function registerChatApiWebSocket(wss: WebSocket.Server) {
  wss.on('connection', (ws, req, session?: SessionInfo) => {
    if (!session) {
      ws.close(1008, 'A valid Planet session is required');
      return;
    }
    ws.on('message', async (data) => {
      const heartbeat = setInterval(() => ws.ping(), HEARTBEAT_MS);
      try {
        const payload = JSON.parse(data.toString());
        if (!isValidData(payload)) {
          ws.send(JSON.stringify({ 'type': 'error', 'error': 'Invalid data format.' }));
          return;
        }

        const sendPartial = (response: string) => ws.send(JSON.stringify({ 'type': 'partial', response }));
        if (payload.save === false) {
          const completionText = await chatNoSave(payload.content, payload.aiProvider, payload.context, sendPartial);
          ws.send(JSON.stringify({ 'type': 'final', completionText }));
          return;
        }

        const chatResponse = await chat(payload, session, true, sendPartial);

        ws.send(JSON.stringify({
          'type': 'final',
          'completionText': chatResponse.completionText,
          'citations': chatResponse.citations,
          'couchDBResponse': chatResponse.couchSaveResponse
        }));
      } catch (error) {
        ws.send(JSON.stringify({ 'type': 'error', 'error': toHttpError(error).message }));
      } finally {
        clearInterval(heartbeat);
      }
    });

    ws.on('close', () => {
      console.log('WebSocket connection closed'); // eslint-disable-line no-console
    });
  });
}
