import { NextFunction, Request, Response } from 'express';
import { IncomingHttpHeaders, IncomingMessage, STATUS_CODES } from 'http';
import { Duplex } from 'stream';
import WebSocket from 'ws';

import { couchBaseUrl } from '../config/couch.config';
import { isAllowedOrigin } from './origin';

export interface SessionInfo {
  name: string;
  roles: string[];
}

export interface OpenRoute {
  methods: string[];
  path: RegExp;
}

class SessionValidationError extends Error {
  constructor(public readonly upstreamStatus?: number) {
    super('Planet session validation is unavailable');
    this.name = 'SessionValidationError';
  }
}

interface SessionSlotWaiter {
  resolve: (acquired: boolean) => void;
  timer?: NodeJS.Timeout;
}

const SESSION_TIMEOUT_MS = 10000;
const SESSION_SLOT_WAIT_MS = 2000;
const SESSION_VALIDATION_CONCURRENCY = Number(process.env.SESSION_VALIDATION_CONCURRENCY) || 16;
const UNAVAILABLE_SESSION_STATUSES = new Set([ 408, 429 ]);
const MANAGER_ROLES = [ '_admin', 'manager' ];
let sessionValidationsInFlight = 0;
const sessionSlotWaiters = new Set<SessionSlotWaiter>();

const acquireSessionSlot = (): Promise<boolean> => {
  if (sessionValidationsInFlight < SESSION_VALIDATION_CONCURRENCY) {
    sessionValidationsInFlight += 1;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const waiter: SessionSlotWaiter = { resolve };
    waiter.timer = setTimeout(() => {
      sessionSlotWaiters.delete(waiter);
      console.error('gateway: session validation gave up waiting for a slot'); // eslint-disable-line no-console
      resolve(false);
    }, SESSION_SLOT_WAIT_MS);
    sessionSlotWaiters.add(waiter);
  });
};

// A freed slot passes straight to the longest waiter, so the in-flight count only drops when nobody is queued
const releaseSessionSlot = () => {
  const [ waiter ] = sessionSlotWaiters;
  if (!waiter) {
    sessionValidationsInFlight -= 1;
    return;
  }
  sessionSlotWaiters.delete(waiter);
  clearTimeout(waiter.timer);
  waiter.resolve(true);
};

export const authSessionCookie = (cookieHeader: string | undefined): string | undefined => {
  for (const cookie of cookieHeader?.split(';') || []) {
    const separator = cookie.indexOf('=');
    if (separator > 0 && cookie.slice(0, separator).trim() === 'AuthSession') {
      const value = cookie.slice(separator + 1).trim();
      if (value) {
        return value;
      }
    }
  }
  return undefined;
};

const sessionCredentials = (headers: IncomingHttpHeaders): Record<string, string> | undefined => {
  const credentials: Record<string, string> = {};
  const cookie = authSessionCookie(headers.cookie);
  if (cookie) {
    credentials.cookie = `AuthSession=${cookie}`;
  }
  if (/^basic \S/i.test(headers.authorization || '')) {
    credentials.authorization = headers.authorization as string;
  }
  return Object.keys(credentials).length > 0 ? credentials : undefined;
};

interface SessionCheck {
  session: SessionInfo | null;
  renewedCookie?: string;
}

async function fetchSession(credentials: Record<string, string>): Promise<SessionCheck> {
  try {
    const response = await fetch(`${couchBaseUrl}/_session`, {
      'headers': credentials,
      'signal': AbortSignal.timeout(SESSION_TIMEOUT_MS)
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status >= 400 && response.status < 500 && !UNAVAILABLE_SESSION_STATUSES.has(response.status)) {
        return { 'session': null };
      }
      throw new SessionValidationError(response.status);
    }
    const body = await response.json() as { userCtx?: { name?: string | null; roles?: string[] } };
    if (!body.userCtx?.name) {
      return { 'session': null };
    }
    return {
      'session': { 'name': body.userCtx.name, 'roles': body.userCtx.roles || [] },
      'renewedCookie': response.headers.get('set-cookie') || undefined
    };
  } catch (error) {
    const sessionError = error instanceof SessionValidationError ? error : new SessionValidationError();
    const upstreamStatus = sessionError.upstreamStatus === undefined ? '' : ` (CouchDB status ${sessionError.upstreamStatus})`;
    console.error(`gateway: session validation failed${upstreamStatus}: ${error}`); // eslint-disable-line no-console
    throw sessionError;
  }
}

async function checkSession(headers: IncomingHttpHeaders): Promise<SessionCheck> {
  const credentials = sessionCredentials(headers);
  if (!credentials) {
    return { 'session': null };
  }
  if (!await acquireSessionSlot()) {
    throw new SessionValidationError();
  }
  try {
    return await fetchSession(credentials);
  } finally {
    releaseSessionSlot();
  }
}

export async function requireSession(req: Request, res: Response, next: NextFunction) {
  let check: SessionCheck;
  try {
    check = await checkSession(req.headers);
  } catch {
    res.status(503).json({ 'error': 'Service Unavailable', 'message': 'Planet session validation is unavailable' });
    return;
  }
  if (!check.session) {
    res.status(401).json({ 'error': 'Unauthorized', 'message': 'A valid Planet session is required' });
    return;
  }
  if (check.renewedCookie) {
    res.append('Set-Cookie', check.renewedCookie);
  }
  res.locals.session = check.session;
  next();
}

export const isManager = (session?: SessionInfo): boolean => !!session?.roles.some((role) => MANAGER_ROLES.includes(role));

export function requireManager(req: Request, res: Response, next: NextFunction) {
  if (!isManager(res.locals.session)) {
    res.status(403).json({ 'error': 'Forbidden', 'message': 'A manager session is required' });
    return;
  }
  next();
}

export const requireSessionExcept = (openRoutes: OpenRoute[]) => (req: Request, res: Response, next: NextFunction) => {
  if (openRoutes.some((route) => route.methods.includes(req.method) && route.path.test(req.path))) {
    next();
    return;
  }
  requireSession(req, res, next).catch(next);
};

const rejectUpgrade = (socket: Duplex, status: number) => {
  socket.once('finish', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};

export const authenticateUpgrade = (wss: WebSocket.Server) => {
  const renewedCookies = new WeakMap<IncomingMessage, string>();
  wss.on('headers', (headers, req) => {
    const cookie = renewedCookies.get(req);
    if (cookie) {
      headers.push(`Set-Cookie: ${cookie}`);
    }
  });

  const upgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const onSocketError = (error: Error) => {
      console.error(`gateway: WebSocket upgrade failed: ${error.message}`); // eslint-disable-line no-console
    };
    socket.on('error', onSocketError);
    if (!wss.shouldHandle(req)) {
      rejectUpgrade(socket, 404);
      return;
    }
    if (!isAllowedOrigin(req.headers)) {
      rejectUpgrade(socket, 403);
      return;
    }
    let check: SessionCheck;
    try {
      check = await checkSession(req.headers);
    } catch {
      rejectUpgrade(socket, 503);
      return;
    }
    const { session, renewedCookie } = check;
    if (!session) {
      rejectUpgrade(socket, 401);
      return;
    }
    if (renewedCookie) {
      renewedCookies.set(req, renewedCookie);
    }
    socket.removeListener('error', onSocketError);
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, session));
  };

  return (req: IncomingMessage, socket: Duplex, head: Buffer) => upgrade(req, socket, head).catch((error) => {
    console.error(`gateway: WebSocket upgrade failed: ${error}`); // eslint-disable-line no-console
    socket.destroy();
  });
};
