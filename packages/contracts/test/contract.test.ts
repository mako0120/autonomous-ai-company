import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERROR_STATUS, openapi, parseJobRequest, schemaErrors, IDEMPOTENCY_KEY } from '../src/index.ts';
import { resolveRef, validate } from '../src/schema.ts';

const vectors: { id: string; schema: string; value: unknown; expected: boolean }[] =
  JSON.parse(readFileSync(new URL('./fixtures/studio-contract-vectors.json', import.meta.url), 'utf8'));

test('PR #5 contract vectors (24) against adopted openapi.json', () => {
  assert.equal(vectors.length, 24);
  for (const v of vectors) {
    assert.equal(schemaErrors(v.schema, v.value).length === 0, v.expected, v.id);
  }
});

test('every $ref resolves', () => {
  let refs = 0;
  const walk = (x: unknown): void => {
    if (x && typeof x === 'object') {
      const r = (x as Record<string, unknown>).$ref;
      if (typeof r === 'string') { refs++; resolveRef(openapi, r); }
      Object.values(x).forEach(walk);
    }
  };
  walk(openapi);
  assert.ok(refs >= 8);
});

test('ERROR_STATUS matches every declared error response', () => {
  const declared = new Map<string, number>();
  for (const ops of Object.values(openapi.paths as Record<string, Record<string, any>>)) {
    for (const op of Object.values(ops)) {
      for (const [status, r] of Object.entries(op.responses as Record<string, any>)) {
        const codes = r.content['application/json'].schema.properties?.code?.enum ?? [];
        for (const c of codes) declared.set(c, Number(status));
      }
    }
  }
  assert.deepEqual(Object.fromEntries([...declared].sort()), Object.fromEntries(Object.entries(ERROR_STATUS).sort()));
});

test('whitespace-only required text is rejected beyond schema', () => {
  const base = { service: 'prompt', operation: 'compose_prompt', requestedMode: 'free' } as const;
  assert.equal(parseJobRequest({ ...base, input: { goal: 'x', output: 'y' } }).ok, true);
  assert.equal(parseJobRequest({ ...base, input: { goal: ' \n\t', output: 'y' } }).ok, false);
  assert.equal(parseJobRequest({ ...base, input: { goal: 'x', output: '　' } }).ok, false);
  assert.equal(parseJobRequest({ service: 'career', operation: 'draft_self_pr', requestedMode: 'free', input: { facts: '   ' } }).ok, false);
});

test('validator fails closed on unsupported keywords and prototype keys', () => {
  assert.notEqual(validate({ type: 'string', contentEncoding: 'base64' }, 'x', {}).length, 0);
  const evil = JSON.parse('{"service":"prompt","operation":"compose_prompt","requestedMode":"free","input":{"goal":"a","output":"b"},"__proto__":{"x":1}}');
  assert.equal(parseJobRequest(evil).ok, false);
  assert.equal(schemaErrors('JobRequest', { service: 'prompt', operation: 'compose_prompt', requestedMode: 'free', input: { goal: 'a', output: 'b', toString: 'x' } }).length > 0, true);
});

test('idempotency key pattern', () => {
  assert.ok(IDEMPOTENCY_KEY.test('abcdefgh-1234567'));
  assert.ok(!IDEMPOTENCY_KEY.test('short'));
  assert.ok(!IDEMPOTENCY_KEY.test('abcdefgh 12345678'));
  assert.ok(!IDEMPOTENCY_KEY.test('x'.repeat(129)));
});
