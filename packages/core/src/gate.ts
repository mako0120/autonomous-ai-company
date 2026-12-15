// Admission decision. Pure function over server-side facts (never client input).
// Semantics follow docs/evals/financial-gate-v1.json (PR #5); amounts are integer minor units.
import type { ErrorCode } from '../../contracts/src/index.ts';

export type Decision =
  | 'ALLOW' | 'REPLAY_EXISTING' | 'DENY_INVALID' | 'DENY_TENANT' | 'DENY_PROVIDER'
  | 'DENY_DISABLED' | 'DENY_FREE_COST' | 'DENY_QUOTA' | 'DENY_CASH';

export interface AdmissionFacts {
  mode: 'free' | 'paid';
  enabled: boolean;          // paid execution explicitly enabled by the operator
  tenant: string;            // authenticated tenant
  resourceTenant: string;    // tenant owning the resource being acted on
  settled: number;           // cleared funds
  protected: number;         // earmarked reserves
  spent: number;             // incurred liabilities
  reserved: number;          // active reservations
  estimate: number;          // worst-case cost of this request
  quotaRemaining: number;
  units: number;
  providerVerified: boolean; // commercial terms verified from primary sources
  duplicate: boolean;        // validated identical replay
}

const INTS = ['settled', 'protected', 'spent', 'reserved', 'estimate', 'quotaRemaining', 'units'] as const;
const BOOLS = ['enabled', 'providerVerified', 'duplicate'] as const;

export function decideAdmission(x: unknown): Decision {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'DENY_INVALID';
  const f = x as Record<string, unknown>;
  if (f.mode !== 'paid' && f.mode !== 'free') return 'DENY_INVALID';
  if (!BOOLS.every((k) => typeof f[k] === 'boolean')) return 'DENY_INVALID';
  if (!INTS.every((k) => Number.isSafeInteger(f[k]) && (f[k] as number) >= 0) || f.units === 0) return 'DENY_INVALID';
  if (typeof f.tenant !== 'string' || !f.tenant.trim() || f.tenant !== f.resourceTenant) return 'DENY_TENANT';
  if (f.duplicate) return 'REPLAY_EXISTING';
  if (!f.providerVerified) return 'DENY_PROVIDER';
  if (f.mode === 'paid' && !f.enabled) return 'DENY_DISABLED';
  if (f.mode === 'free' && f.estimate !== 0) return 'DENY_FREE_COST';
  if ((f.units as number) > (f.quotaRemaining as number)) return 'DENY_QUOTA';
  const cash = BigInt(f.settled as number) - BigInt(f.protected as number) - BigInt(f.spent as number) - BigInt(f.reserved as number);
  if (f.mode === 'paid' && (cash < 0n || BigInt(f.estimate as number) > cash)) return 'DENY_CASH';
  return 'ALLOW';
}

/** Mapping of denials to stable API codes. DENY_FREE_COST mapping is a proposal pending review. */
export const DECISION_ERROR: Record<Exclude<Decision, 'ALLOW' | 'REPLAY_EXISTING'>, ErrorCode> = {
  DENY_INVALID: 'INVALID_REQUEST',
  DENY_TENANT: 'NOT_FOUND',
  DENY_PROVIDER: 'PROVIDER_UNVERIFIED',
  DENY_DISABLED: 'PAID_DISABLED',
  DENY_FREE_COST: 'CAPACITY_EXHAUSTED',
  DENY_QUOTA: 'QUOTA_EXHAUSTED',
  DENY_CASH: 'CASH_UNAVAILABLE',
};
