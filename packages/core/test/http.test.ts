// Real HTTP round trips on an ephemeral localhost port; responses validated against openapi.json.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Ledger } from '../src/ledger.ts';
import { StudioCore, type Executor } from '../src/jobs.ts';
import { createStudioServer, devTokenAuth } from '../src/http.ts';
import { schemaErrors, MAX_BODY_BYTES } from '../../contracts/src/index.ts';

const TOKENS = { 'dev-token-tenant-a-0001': 'A', 'dev-token-tenant-b-0001': 'B' };
const free: Executor = {
  kind: 'free', verified: true, maxCost: 0n,
  execute: async () => ({ output: { text: 'template', executionKind: 'DETERMINISTIC_TEMPLATE', evaluationStatus: 'NOT_EVALUATED' }, actualCost: 0n }),
};
const core = new StudioCore({
  ledger: new Ledger({ settled: 0n }),
  plans: new Map([['A', { services: ['prompt', 'career'], remainingUnits: 10 }], ['B', { services: ['prompt'], remainingUnits: 10 }]]),
  executors: new Map([[StudioCore.executorKey('prompt', 'compose_prompt', 'free'), free]]),
});
const server = createStudioServer(core, devTokenAuth(TOKENS));
let base = '';
before(async () => { await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => new Promise<void>((r) => server.close(() => r())));

const body = { service: 'prompt', operation: 'compose_prompt', requestedMode: 'free', input: { goal: '会議メモを要約', output: '箇条書き' } };
const post = (b: unknown, headers: Record<string, string> = {}) => fetch(`${base}/v1/jobs`, {
  method: 'POST',
  headers: { authorization: 'Bearer dev-token-tenant-a-0001', 'content-type': 'application/json', 'idempotency-key': 'idem-key-0000000001', ...headers },
  body: typeof b === 'string' ? b : JSON.stringify(b),
});
const errorShape = (j: unknown) => { const o = j as Record<string, unknown>; return Object.keys(o).sort().join() === 'code,requestId' && typeof o.requestId === 'string'; };

test('401 without or with wrong token', async () => {
  for (const auth of [undefined, 'Bearer nope', 'Bearer dev-token-tenant-a-0002']) {
    const r = await fetch(`${base}/v1/entitlements`, { headers: auth ? { authorization: auth } : {} });
    assert.equal(r.status, 401);
    const j = await r.json();
    assert.equal(j.code, 'UNAUTHENTICATED');
    assert.ok(errorShape(j));
  }
});

test('entitlements response matches schema', async () => {
  const r = await fetch(`${base}/v1/entitlements`, { headers: { authorization: 'Bearer dev-token-tenant-a-0001' } });
  assert.equal(r.status, 200);
  assert.deepEqual(schemaErrors('Entitlements', await r.json()), []);
});

test('submit 202 -> replay 200 -> conflict 409 -> poll -> cross-tenant 404', async () => {
  const a = await post(body);
  assert.equal(a.status, 202);
  const job = await a.json();
  assert.deepEqual(schemaErrors('Job', job), []);
  const replay = await post(body);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).id, job.id);
  const conflict = await post({ ...body, input: { goal: 'x', output: 'y' } });
  assert.equal(conflict.status, 409);
  const c = core.claimNext(1000)!;
  await core.run(c.jobId, c.fence);
  const poll = await fetch(`${base}/v1/jobs/${job.id}`, { headers: { authorization: 'Bearer dev-token-tenant-a-0001' } });
  const polled = await poll.json();
  assert.equal(polled.status, 'SUCCEEDED');
  assert.equal(polled.output.executionKind, 'DETERMINISTIC_TEMPLATE');
  assert.deepEqual(schemaErrors('Job', polled), []);
  const other = await fetch(`${base}/v1/jobs/${job.id}`, { headers: { authorization: 'Bearer dev-token-tenant-b-0001' } });
  const missing = await fetch(`${base}/v1/jobs/job_does_not_exist`, { headers: { authorization: 'Bearer dev-token-tenant-b-0001' } });
  assert.equal(other.status, 404);
  assert.equal(missing.status, 404);
  assert.equal((await other.json()).code, (await missing.json()).code);
});

test('400 on invalid JSON, whitespace input, client-supplied tenant, bad key, wrong content type, invalid UTF-8', async () => {
  const cases: [unknown, Record<string, string>?][] = [
    ['{not json'],
    [{ ...body, input: { goal: '   ', output: 'x' } }],
    [{ ...body, tenantId: 'B' }],
    [body, { 'idempotency-key': 'short' }],
    [body, { 'content-type': 'text/plain' }],
  ];
  for (const [b, h] of cases) {
    const r = await post(b, { 'idempotency-key': `idem-key-${Math.random().toString(36).slice(2).padEnd(12, '0')}`, ...h });
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.equal((await r.json()).code, 'INVALID_REQUEST');
  }
  const bad = await fetch(`${base}/v1/jobs`, {
    method: 'POST', body: Buffer.from([0x7b, 0xff, 0x7d]),
    headers: { authorization: 'Bearer dev-token-tenant-a-0001', 'content-type': 'application/json', 'idempotency-key': 'idem-key-utf8-000001' },
  });
  assert.equal(bad.status, 400);
});

test('413 on oversized body (bytes, before parsing)', async () => {
  const big = JSON.stringify({ ...body, input: { goal: 'あ'.repeat(MAX_BODY_BYTES / 3 + 10), output: 'x' } });
  const r = await post(big, { 'idempotency-key': 'idem-key-big-0000001' });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).code, 'PAYLOAD_TOO_LARGE');
});

test('paid request is denied by default (403 PAID_DISABLED)', async () => {
  const r = await post({ ...body, requestedMode: 'paid' }, { 'idempotency-key': 'idem-key-paid-000001' });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, 'PAID_DISABLED');
});

test('unknown route 404 and security headers', async () => {
  const r = await fetch(`${base}/admin`, { headers: { authorization: 'Bearer dev-token-tenant-a-0001' } });
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('devTokenAuth refuses production', () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try { assert.throws(() => devTokenAuth(TOKENS)); } finally { process.env.NODE_ENV = prev; }
});
