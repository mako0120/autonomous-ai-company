// HTTP transport for the Studio API candidate using node:http only.
// Authentication is injected; this module never trusts tenant, price or provider from the client.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { ERROR_STATUS, MAX_BODY_BYTES, type ErrorCode } from '../../contracts/src/index.ts';
import type { AuthContext, Result, StudioCore } from './jobs.ts';

export type Authenticate = (req: IncomingMessage) => AuthContext | null;

/**
 * Development-only bearer tokens -> tenant. Refuses to run when NODE_ENV=production,
 * so a demo token map can never become the production auth mechanism.
 */
export function devTokenAuth(tokens: Record<string, string>): Authenticate {
  if (process.env.NODE_ENV === 'production') throw new Error('devTokenAuth is disabled in production');
  const entries = Object.entries(tokens).map(([t, tenantId]) => [Buffer.from(t), tenantId] as const);
  return (req) => {
    const m = /^Bearer ([A-Za-z0-9._~-]{16,256})$/.exec(req.headers.authorization ?? '');
    if (!m) return null;
    const given = Buffer.from(m[1]);
    for (const [t, tenantId] of entries) {
      if (t.length === given.length && timingSafeEqual(t, given)) return { tenantId };
    }
    return null;
  };
}

function send(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(data),
  });
  res.end(data);
}

function fail(res: ServerResponse, code: ErrorCode, requestId: string) {
  send(res, ERROR_STATUS[code], { code, requestId });
}

function reply<T>(res: ServerResponse, r: Result<T>, requestId: string) {
  if (r.ok) send(res, r.status, r.body);
  else fail(res, r.code, requestId);
}

async function readBody(req: IncomingMessage): Promise<Buffer | 'TOO_LARGE'> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_BODY_BYTES) return 'TOO_LARGE';
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return 'TOO_LARGE';
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export function createStudioServer(core: StudioCore, authenticate: Authenticate): Server {
  return createServer(async (req, res) => {
    const requestId = randomUUID();
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const ctx = authenticate(req);
      if (req.method === 'GET' && url.pathname === '/v1/entitlements') {
        if (!ctx) return fail(res, 'UNAUTHENTICATED', requestId);
        return reply(res, core.entitlements(ctx), requestId);
      }
      if (req.method === 'POST' && url.pathname === '/v1/jobs') {
        if (!ctx) return fail(res, 'UNAUTHENTICATED', requestId);
        if (!/^application\/json(;|$)/i.test(req.headers['content-type'] ?? '')) return fail(res, 'INVALID_REQUEST', requestId);
        const raw = await readBody(req);
        if (raw === 'TOO_LARGE') return fail(res, 'PAYLOAD_TOO_LARGE', requestId);
        let body: unknown;
        try {
          body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
        } catch {
          return fail(res, 'INVALID_REQUEST', requestId);
        }
        const key = req.headers['idempotency-key'];
        return reply(res, core.submit(ctx, typeof key === 'string' ? key : undefined, body), requestId);
      }
      const m = /^\/v1\/jobs\/([^/]{1,128})$/.exec(url.pathname);
      if (req.method === 'GET' && m) {
        if (!ctx) return fail(res, 'UNAUTHENTICATED', requestId);
        return reply(res, core.getJob(ctx, decodeURIComponent(m[1])), requestId);
      }
      return fail(res, 'NOT_FOUND', requestId);
    } catch {
      // Never leak internals; unknown state fails closed.
      if (!res.headersSent) fail(res, 'SERVICE_UNAVAILABLE', requestId);
      else res.destroy();
    }
  });
}
