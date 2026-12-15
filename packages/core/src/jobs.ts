// Studio job service: admission, idempotency, durable-state semantics and fenced workers.
// In-memory reference; the production store must provide the same atomicity.
import { createHash, randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_KEY, parseJobRequest,
  type Entitlements, type ErrorCode, type Job, type JobRequest, type Output, type Service,
} from '../../contracts/src/index.ts';
import { decideAdmission, DECISION_ERROR } from './gate.ts';
import { Ledger } from './ledger.ts';

export interface AuthContext { tenantId: string }

/** Executes one operation. Product engines (prompt-engine, career-engine) implement this. */
export interface Executor {
  kind: 'free' | 'paid';
  /** Commercial-use terms verified from primary sources. Unverified executors are never dispatched. */
  verified: boolean;
  /** Worst-case cost in integer minor units. Must be 0n for free executors. */
  maxCost: bigint;
  execute(request: JobRequest): Promise<{ output: Output; actualCost: bigint }>;
}

export interface TenantPlan { services: Service[]; remainingUnits: number }

export type Result<T> = { ok: true; status: number; body: T } | { ok: false; code: ErrorCode };

interface JobRecord {
  job: Job; tenantId: string; request: JobRequest; hash: string;
  reservationId?: string; leaseUntil?: number; fence?: number; dispatched?: boolean;
}

export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

export class StudioCore {
  readonly ledger: Ledger;
  #paidEnabled: boolean;
  #executors: Map<string, Executor>;
  #plans: Map<string, TenantPlan>;
  #jobs = new Map<string, JobRecord>();
  #idem = new Map<string, string>(); // `${tenant}\0${key}` -> jobId
  #fence = 0;
  #now: () => Date;
  #newId: () => string;

  constructor(opts: {
    ledger: Ledger; plans: Map<string, TenantPlan>; executors?: Map<string, Executor>;
    paidEnabled?: boolean; now?: () => Date; newId?: () => string;
  }) {
    this.ledger = opts.ledger;
    this.#plans = opts.plans;
    this.#executors = opts.executors ?? new Map();
    this.#paidEnabled = opts.paidEnabled ?? false; // default deny paid execution
    this.#now = opts.now ?? (() => new Date());
    this.#newId = opts.newId ?? (() => `job_${randomUUID()}`);
    for (const e of this.#executors.values()) {
      if (e.kind === 'free' && e.maxCost !== 0n) throw new Error('free executor must have zero cost');
    }
  }

  static executorKey(service: string, operation: string, mode: string) { return `${service}/${operation}/${mode}`; }

  entitlements(ctx: AuthContext): Result<Entitlements> {
    const plan = this.#plans.get(ctx.tenantId);
    if (!plan) return { ok: false, code: 'NOT_ENTITLED' };
    const freeAvailable = [...this.#executors.values()].some((e) => e.kind === 'free' && e.verified);
    return {
      ok: true, status: 200,
      body: {
        services: [...plan.services], remainingUnits: plan.remainingUnits,
        paidEnabled: this.#paidEnabled && !this.ledger.circuitOpen,
        freeCapacityStatus: freeAvailable ? 'AVAILABLE' : 'UNKNOWN', asOf: this.#now().toISOString(),
      },
    };
  }

  /** Synchronous end to end: validation, idempotency, admission, quota, reservation and enqueue are atomic. */
  submit(ctx: AuthContext, idempotencyKey: string | undefined, body: unknown): Result<Job> {
    if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY.test(idempotencyKey)) return { ok: false, code: 'INVALID_REQUEST' };
    const parsed = parseJobRequest(body);
    if (!parsed.ok) return { ok: false, code: 'INVALID_REQUEST' };
    const req = parsed.request;
    const hash = createHash('sha256').update(canonicalJson(req)).digest('hex');
    const idemKey = `${ctx.tenantId}\0${idempotencyKey}`;
    const existingId = this.#idem.get(idemKey);
    if (existingId) {
      const rec = this.#jobs.get(existingId)!;
      return rec.hash === hash ? { ok: true, status: 200, body: { ...rec.job } } : { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
    }
    const plan = this.#plans.get(ctx.tenantId);
    if (!plan || !plan.services.includes(req.service)) return { ok: false, code: 'NOT_ENTITLED' };
    const executor = this.#executors.get(StudioCore.executorKey(req.service, req.operation, req.requestedMode));
    if (req.requestedMode === 'paid' && (!this.#paidEnabled || this.ledger.circuitOpen)) return { ok: false, code: 'PAID_DISABLED' };
    if (!executor) return { ok: false, code: 'PROVIDER_UNVERIFIED' };
    const cash = this.ledger.snapshot();
    const toNum = (b: bigint) => (b >= 0n && b <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(b) : NaN);
    const decision = decideAdmission({
      mode: req.requestedMode, enabled: this.#paidEnabled, tenant: ctx.tenantId, resourceTenant: ctx.tenantId,
      settled: toNum(cash.settled), protected: toNum(cash.protected), spent: toNum(cash.spent), reserved: toNum(cash.reserved),
      estimate: toNum(executor.maxCost), quotaRemaining: plan.remainingUnits, units: 1,
      providerVerified: executor.verified, duplicate: false,
    });
    if (decision === 'DENY_INVALID') return { ok: false, code: 'COST_UNKNOWN' }; // server-side facts unusable: fail closed
    if (decision !== 'ALLOW') return { ok: false, code: DECISION_ERROR[decision as keyof typeof DECISION_ERROR] };

    const id = this.#newId();
    let reservationId: string | undefined;
    if (req.requestedMode === 'paid') {
      const r = this.ledger.reserve(ctx.tenantId, id, executor.maxCost);
      if (!r) return { ok: false, code: 'CASH_UNAVAILABLE' };
      reservationId = r.id;
    }
    plan.remainingUnits -= 1;
    const job: Job = {
      id, service: req.service, operation: req.operation, requestedMode: req.requestedMode,
      createdAt: this.#now().toISOString(), status: 'QUEUED',
    };
    this.#jobs.set(id, { job, tenantId: ctx.tenantId, request: req, hash, reservationId });
    this.#idem.set(idemKey, id);
    return { ok: true, status: 202, body: { ...job } };
  }

  /** Polling never triggers execution. Other tenants' jobs are indistinguishable from missing ones. */
  getJob(ctx: AuthContext, jobId: string): Result<Job> {
    const rec = this.#jobs.get(jobId);
    if (!rec || rec.tenantId !== ctx.tenantId) return { ok: false, code: 'NOT_FOUND' };
    return { ok: true, status: 200, body: structuredClone(rec.job) };
  }

  /**
   * Claim the next runnable job with a lease and a new fence. A RUNNING job whose lease
   * expired is only re-run if nothing may have been dispatched; otherwise it becomes OUTCOME_UNKNOWN.
   */
  claimNext(leaseMs: number): { jobId: string; fence: number } | null {
    const now = this.#now().getTime();
    for (const rec of this.#jobs.values()) {
      if (rec.job.status === 'RUNNING' && rec.leaseUntil! <= now) {
        if (rec.dispatched && rec.job.requestedMode === 'paid') {
          rec.job.status = 'OUTCOME_UNKNOWN';
          this.ledger.markUnknown(rec.reservationId!);
          rec.fence = undefined;
          continue;
        }
        rec.job.status = 'QUEUED';
      }
      if (rec.job.status === 'QUEUED') {
        rec.job.status = 'RUNNING';
        rec.leaseUntil = now + leaseMs;
        rec.fence = ++this.#fence;
        return { jobId: rec.job.id, fence: rec.fence };
      }
    }
    return null;
  }

  #current(jobId: string, fence: number): JobRecord | null {
    const rec = this.#jobs.get(jobId);
    const now = this.#now().getTime();
    return rec && rec.job.status === 'RUNNING' && rec.fence === fence && rec.leaseUntil! > now ? rec : null;
  }

  /** Execute a claimed job. Stale fences are rejected before dispatch and before any write. */
  async run(jobId: string, fence: number): Promise<'DONE' | 'STALE'> {
    const rec = this.#current(jobId, fence);
    if (!rec) return 'STALE';
    const ex = this.#executors.get(StudioCore.executorKey(rec.request.service, rec.request.operation, rec.request.requestedMode));
    if (!ex || !ex.verified || (rec.job.requestedMode === 'paid' && (!this.#paidEnabled || this.ledger.circuitOpen))) {
      rec.job.status = 'FAILED';
      rec.job.failureCode = 'CANCELLED_BEFORE_DISPATCH';
      if (rec.reservationId) this.ledger.cancel(rec.reservationId);
      return 'DONE';
    }
    if (rec.reservationId) this.ledger.markDispatching(rec.reservationId);
    rec.dispatched = true;
    let result: { output: Output; actualCost: bigint } | undefined;
    let error = false;
    try {
      result = await ex.execute(structuredClone(rec.request));
    } catch {
      error = true;
    }
    if (!this.#current(jobId, fence)) {
      // Lease lost while executing: do not write results. Paid outcome becomes reconciliation work.
      if (rec.job.status === 'RUNNING' && rec.reservationId) {
        rec.job.status = 'OUTCOME_UNKNOWN';
        this.ledger.markUnknown(rec.reservationId);
      }
      return 'STALE';
    }
    if (error || !result) {
      if (rec.reservationId) {
        rec.job.status = 'OUTCOME_UNKNOWN'; // provider failure is not proof of no liability
        this.ledger.markUnknown(rec.reservationId);
      } else {
        rec.job.status = 'FAILED';
        rec.job.failureCode = 'EXECUTION_FAILED';
      }
      return 'DONE';
    }
    if (rec.reservationId) this.ledger.reconcile(rec.reservationId, result.actualCost);
    rec.job.status = 'SUCCEEDED';
    rec.job.output = result.output;
    return 'DONE';
  }

  /** Operator reconciliation of an OUTCOME_UNKNOWN paid job from trusted provider evidence. */
  reconcileUnknown(jobId: string, evidence: { actualCost: bigint; output?: Output }) {
    const rec = this.#jobs.get(jobId);
    if (!rec || rec.job.status !== 'OUTCOME_UNKNOWN' || !rec.reservationId) throw new Error('not reconcilable');
    this.ledger.reconcile(rec.reservationId, evidence.actualCost);
    if (evidence.output) {
      rec.job.status = 'SUCCEEDED';
      rec.job.output = evidence.output;
    } else {
      rec.job.status = 'FAILED';
      rec.job.failureCode = 'EXECUTION_FAILED';
    }
  }
}
