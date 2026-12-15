// Studio API contract v0.1.0-candidate (adopted from PR #5 cc7681d; NOT yet agreed).
// openapi.json is the source of truth; this module adds types and the
// invariants the schema alone cannot express (see docs/design/STUDIO_API_CANDIDATE.md).
import { readFileSync } from 'node:fs';
import { validate, type Schema } from './schema.ts';

export const CONTRACT_VERSION = '0.1.0-candidate';
export const openapi: Schema = JSON.parse(readFileSync(new URL('../openapi.json', import.meta.url), 'utf8'));
const schemas = (openapi.components as { schemas: Record<string, Schema> }).schemas;

export type Service = 'prompt' | 'career';
export type Mode = 'free' | 'paid';
export interface PromptInput { goal: string; context?: string; constraints?: string; output: string; verification?: string }
export interface CareerInput { facts: string; role?: string; strength?: string }
export type JobRequest =
  | { service: 'prompt'; operation: 'compose_prompt'; requestedMode: Mode; input: PromptInput }
  | { service: 'career'; operation: 'draft_self_pr'; requestedMode: Mode; input: CareerInput };
export interface Output { text: string; executionKind: 'DETERMINISTIC_TEMPLATE' | 'MODEL_GENERATED'; evaluationStatus: 'NOT_EVALUATED' }
export type JobStatus = 'QUEUED' | 'RUNNING' | 'OUTCOME_UNKNOWN' | 'SUCCEEDED' | 'FAILED';
export type FailureCode = 'EXECUTION_FAILED' | 'CANCELLED_BEFORE_DISPATCH' | 'UNSUPPORTED_OUTPUT';
export interface Job {
  id: string; service: Service; operation: JobRequest['operation']; requestedMode: Mode; createdAt: string;
  status: JobStatus; output?: Output; failureCode?: FailureCode;
}
export interface Entitlements {
  services: Service[]; remainingUnits: number; paidEnabled: boolean;
  freeCapacityStatus: 'AVAILABLE' | 'EXHAUSTED' | 'UNKNOWN'; asOf: string;
}

/** Stable error code -> HTTP status, as declared in openapi.json responses. */
export const ERROR_STATUS = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  NOT_ENTITLED: 403,
  PAID_DISABLED: 403,
  NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  QUOTA_EXHAUSTED: 429,
  CAPACITY_EXHAUSTED: 429,
  CASH_UNAVAILABLE: 503,
  PROVIDER_UNVERIFIED: 503,
  COST_UNKNOWN: 503,
  SERVICE_UNAVAILABLE: 503,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

/** Request body limit enforced on raw UTF-8 bytes before JSON parsing (proposal; needs agreement). */
export const MAX_BODY_BYTES = 32 * 1024;
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9._~-]{16,128}$/;

const REQUIRED_TEXT: Record<Service, string[]> = { prompt: ['goal', 'output'], career: ['facts'] };

export function schemaErrors(name: string, value: unknown): string[] {
  if (!Object.hasOwn(schemas, name)) throw new Error(`unknown schema ${name}`);
  return validate(schemas[name], value, openapi);
}

/** Schema validation plus invariants beyond the schema: required text must not be whitespace-only. */
export function parseJobRequest(value: unknown): { ok: true; request: JobRequest } | { ok: false; errors: string[] } {
  const errors = schemaErrors('JobRequest', value);
  if (errors.length) return { ok: false, errors };
  const req = value as JobRequest;
  for (const field of REQUIRED_TEXT[req.service]) {
    if (!String((req.input as unknown as Record<string, string>)[field]).trim()) errors.push(`$.input.${field}: whitespace only`);
  }
  return errors.length ? { ok: false, errors } : { ok: true, request: req };
}
