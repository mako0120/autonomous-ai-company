// financial-gate-v1 sequences C01-C08 executed against the in-memory reference core.
// This proves the behavioural spec in one process; it does NOT prove atomicity of a production DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../src/ledger.ts';
import { StudioCore, type Executor, type TenantPlan } from '../src/jobs.ts';
import type { JobRequest } from '../../contracts/src/index.ts';

const out = { text: 'ok', executionKind: 'MODEL_GENERATED' as const, evaluationStatus: 'NOT_EVALUATED' as const };
const paidReq = { service: 'prompt', operation: 'compose_prompt', requestedMode: 'paid', input: { goal: 'g', output: 'o' } };
const freeReq = { ...paidReq, requestedMode: 'free' };
const K = (n: number) => `key-${String(n).padStart(12, '0')}`;

function setup(opts: { settled?: bigint; maxCost?: bigint; execute?: Executor['execute']; leaseClock?: { t: number } } = {}) {
  const clock = opts.leaseClock ?? { t: Date.parse('2026-12-15T00:00:00Z') };
  const now = () => new Date(clock.t);
  const calls: JobRequest[] = [];
  const paid: Executor = {
    kind: 'paid', verified: true, maxCost: opts.maxCost ?? 60n,
    execute: opts.execute ?? (async (r) => { calls.push(r); return { output: out, actualCost: 40n }; }),
  };
  const free: Executor = { kind: 'free', verified: true, maxCost: 0n, execute: async (r) => { calls.push(r); return { output: { ...out, executionKind: 'DETERMINISTIC_TEMPLATE' }, actualCost: 0n }; } };
  const plans = new Map<string, TenantPlan>([['A', { services: ['prompt', 'career'], remainingUnits: 100 }], ['B', { services: ['prompt'], remainingUnits: 100 }]]);
  let n = 0;
  const core = new StudioCore({
    ledger: new Ledger({ settled: opts.settled ?? 100n, now }), plans, paidEnabled: true, now, newId: () => `job_${++n}`,
    executors: new Map([[StudioCore.executorKey('prompt', 'compose_prompt', 'paid'), paid], [StudioCore.executorKey('prompt', 'compose_prompt', 'free'), free]]),
  });
  return { core, calls, clock };
}

test('C01 concurrent reservations: available 100, two requests of 60 -> one grant, total reserved 60', async () => {
  const { core } = setup();
  const results = await Promise.all([1, 2].map(async (i) => core.submit({ tenantId: 'A' }, K(i), { ...paidReq, input: { goal: `g${i}`, output: 'o' } })));
  assert.deepEqual(results.map((r) => r.ok).sort(), [false, true]);
  assert.deepEqual(results.find((r) => !r.ok), { ok: false, code: 'CASH_UNAVAILABLE' });
  assert.equal(core.ledger.reserved, 60n);
});

test('C02 same key + identical body: one reservation, at most one dispatch, replay returns stored job', async () => {
  const { core, calls } = setup();
  const a = core.submit({ tenantId: 'A' }, K(1), paidReq);
  const b = core.submit({ tenantId: 'A' }, K(1), JSON.parse(JSON.stringify(paidReq)));
  assert.ok(a.ok && b.ok);
  assert.equal(a.status, 202);
  assert.equal(b.status, 200);
  assert.equal(a.body.id, b.body.id);
  assert.equal(core.ledger.reserved, 60n);
  const c = core.claimNext(1000)!;
  await core.run(c.jobId, c.fence);
  core.submit({ tenantId: 'A' }, K(1), paidReq);
  assert.equal(core.claimNext(1000), null);
  assert.equal(calls.length, 1);
});

test('C02b key ordering in body does not change the canonical request', () => {
  const { core } = setup();
  core.submit({ tenantId: 'A' }, K(1), paidReq);
  const reordered = { input: { output: 'o', goal: 'g' }, requestedMode: 'paid', operation: 'compose_prompt', service: 'prompt' };
  const r = core.submit({ tenantId: 'A' }, K(1), reordered);
  assert.ok(r.ok && r.status === 200);
});

test('C03 same key + different body: conflict, no new reservation or dispatch', () => {
  const { core } = setup();
  core.submit({ tenantId: 'A' }, K(1), paidReq);
  const r = core.submit({ tenantId: 'A' }, K(1), { ...paidReq, input: { goal: 'other', output: 'o' } });
  assert.deepEqual(r, { ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(core.ledger.reserved, 60n);
});

test('C03b idempotency keys are tenant-scoped', () => {
  const { core } = setup({ settled: 1000n });
  const a = core.submit({ tenantId: 'A' }, K(1), paidReq);
  const b = core.submit({ tenantId: 'B' }, K(1), paidReq);
  assert.ok(a.ok && b.ok && a.body.id !== b.body.id && b.status === 202);
});

test('C04 provider timeout after possible dispatch: keep reservation, OUTCOME_UNKNOWN, no retry', async () => {
  const { core, calls } = setup({ execute: async () => { throw new Error('timeout'); } });
  const s = core.submit({ tenantId: 'A' }, K(1), paidReq);
  assert.ok(s.ok);
  const c = core.claimNext(1000)!;
  await core.run(c.jobId, c.fence);
  const j = core.getJob({ tenantId: 'A' }, s.body.id);
  assert.ok(j.ok && j.body.status === 'OUTCOME_UNKNOWN');
  assert.equal(core.ledger.reserved, 60n);
  assert.equal(core.claimNext(1000), null, 'no blind retry');
  core.reconcileUnknown(s.body.id, { actualCost: 10n });
  assert.equal(core.ledger.reserved, 0n);
  assert.equal(core.ledger.spent, 10n);
  assert.equal(calls.length, 0);
});

test('C05 stale worker after lease expiry is rejected; free job re-runs once with new fence', async () => {
  const clock = { t: 0 };
  const { core, calls } = setup({ leaseClock: clock });
  const s = core.submit({ tenantId: 'A' }, K(1), freeReq);
  assert.ok(s.ok);
  const first = core.claimNext(1000)!;
  clock.t += 1001; // lease expired before worker 1 started
  const second = core.claimNext(1000)!;
  assert.ok(second.fence > first.fence);
  assert.equal(await core.run(first.jobId, first.fence), 'STALE');
  assert.equal(await core.run(second.jobId, second.fence), 'DONE');
  assert.equal(calls.length, 1);
  const j = core.getJob({ tenantId: 'A' }, s.body.id);
  assert.ok(j.ok && j.body.status === 'SUCCEEDED');
});

test('C05b paid job whose lease expired mid-dispatch becomes OUTCOME_UNKNOWN, never re-dispatched', async () => {
  const clock = { t: 0 };
  let release!: () => void;
  const { core, calls } = setup({
    leaseClock: clock,
    execute: async (r) => { calls.push(r); await new Promise<void>((res) => { release = res; }); return { output: out, actualCost: 40n }; },
  });
  const s = core.submit({ tenantId: 'A' }, K(1), paidReq);
  assert.ok(s.ok);
  const c = core.claimNext(1000)!;
  const running = core.run(c.jobId, c.fence);
  await new Promise((r) => setImmediate(r));
  clock.t += 1001;
  assert.equal(core.claimNext(1000), null);
  release();
  assert.equal(await running, 'STALE');
  const j = core.getJob({ tenantId: 'A' }, s.body.id);
  assert.ok(j.ok && j.body.status === 'OUTCOME_UNKNOWN');
  assert.equal(calls.length, 1);
  assert.equal(core.ledger.reserved, 60n);
});

test('C06 actual cost above reserved maximum: liability recorded, circuit opens, paid blocked', async () => {
  const { core } = setup({ settled: 1000n, execute: async () => ({ output: out, actualCost: 90n }) });
  core.submit({ tenantId: 'A' }, K(1), paidReq);
  const c = core.claimNext(1000)!;
  await core.run(c.jobId, c.fence);
  assert.equal(core.ledger.spent, 90n);
  assert.equal(core.ledger.circuitOpen, true);
  assert.equal(core.ledger.incidents[0].kind, 'COST_OVERRUN');
  assert.deepEqual(core.submit({ tenantId: 'A' }, K(2), paidReq), { ok: false, code: 'PAID_DISABLED' });
  assert.ok(core.submit({ tenantId: 'A' }, K(3), freeReq).ok, 'free work is unaffected');
});

test('C07 payment reversal during active reservation: liability kept, new paid denied, escalated', () => {
  const { core } = setup();
  core.submit({ tenantId: 'A' }, K(1), paidReq);
  core.ledger.reverse(80n);
  assert.equal(core.ledger.reserved, 60n);
  assert.equal(core.ledger.circuitOpen, true);
  assert.equal(core.ledger.incidents[0].kind, 'CASH_SHORTFALL');
  assert.deepEqual(core.submit({ tenantId: 'A' }, K(2), { ...paidReq, input: { goal: 'x', output: 'o' } }), { ok: false, code: 'PAID_DISABLED' });
});

test('C08 tenant B guessing tenant A ids: indistinguishable NOT_FOUND, no mutation', () => {
  const { core } = setup();
  const s = core.submit({ tenantId: 'A' }, K(1), paidReq);
  assert.ok(s.ok);
  const before = core.ledger.snapshot();
  assert.deepEqual(core.getJob({ tenantId: 'B' }, s.body.id), core.getJob({ tenantId: 'B' }, 'job_missing'));
  assert.equal(core.ledger.get('B', 'res_1'), undefined);
  assert.equal(core.ledger.get('B', 'res_1'), core.ledger.get('B', 'res_404'));
  assert.deepEqual(core.ledger.snapshot(), before);
});

test('paid execution is denied by default and never silently downgraded or upgraded', () => {
  const plans = new Map([['A', { services: ['prompt' as const], remainingUnits: 5 }]]);
  const core = new StudioCore({ ledger: new Ledger({ settled: 10_000n }), plans });
  assert.deepEqual(core.submit({ tenantId: 'A' }, K(1), paidReq), { ok: false, code: 'PAID_DISABLED' });
  assert.deepEqual(core.submit({ tenantId: 'A' }, K(2), freeReq), { ok: false, code: 'PROVIDER_UNVERIFIED' });
  assert.equal(core.ledger.reserved, 0n);
});

test('quota and entitlement', () => {
  const { core } = setup();
  assert.deepEqual(core.submit({ tenantId: 'Z' }, K(1), freeReq), { ok: false, code: 'NOT_ENTITLED' });
  assert.deepEqual(core.submit({ tenantId: 'B' }, K(1), { service: 'career', operation: 'draft_self_pr', requestedMode: 'free', input: { facts: 'x' } }), { ok: false, code: 'NOT_ENTITLED' });
  const plans = new Map([['A', { services: ['prompt' as const], remainingUnits: 1 }]]);
  const free: Executor = { kind: 'free', verified: true, maxCost: 0n, execute: async () => ({ output: out, actualCost: 0n }) };
  const c2 = new StudioCore({ ledger: new Ledger({ settled: 0n }), plans, executors: new Map([[StudioCore.executorKey('prompt', 'compose_prompt', 'free'), free]]) });
  assert.ok(c2.submit({ tenantId: 'A' }, K(1), freeReq).ok);
  assert.deepEqual(c2.submit({ tenantId: 'A' }, K(2), freeReq), { ok: false, code: 'QUOTA_EXHAUSTED' });
});

test('unverified executor is never dispatched; free executor with cost is rejected at construction', () => {
  const plans = new Map([['A', { services: ['prompt' as const], remainingUnits: 5 }]]);
  const unverified: Executor = { kind: 'free', verified: false, maxCost: 0n, execute: async () => { throw new Error('must not run'); } };
  const core = new StudioCore({ ledger: new Ledger({ settled: 0n }), plans, executors: new Map([[StudioCore.executorKey('prompt', 'compose_prompt', 'free'), unverified]]) });
  assert.deepEqual(core.submit({ tenantId: 'A' }, K(1), freeReq), { ok: false, code: 'PROVIDER_UNVERIFIED' });
  assert.throws(() => new StudioCore({ ledger: new Ledger({ settled: 0n }), plans, executors: new Map([['x', { ...unverified, maxCost: 1n }]]) }));
});
