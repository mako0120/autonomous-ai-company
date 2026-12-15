import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decideAdmission } from '../src/gate.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/financial-gate-v1.json', import.meta.url), 'utf8'));

test('financial-gate-v1 P01-P20 against core decideAdmission', () => {
  assert.equal(fixture.cases.length, 20);
  for (const c of fixture.cases) assert.equal(decideAdmission(c.input), c.expected, `${c.id} ${c.description}`);
});

test('PR #5 extra cases E01-E14', () => {
  const seed = fixture.cases.find((c: { id: string }) => c.id === 'P01').input;
  const M = Number.MAX_SAFE_INTEGER;
  const extra: [string, unknown, string][] = [
    ['E01', null, 'DENY_INVALID'], ['E02', [], 'DENY_INVALID'],
    ['E03', { ...seed, enabled: 'true' }, 'DENY_INVALID'], ['E04', { ...seed, providerVerified: 'true' }, 'DENY_INVALID'],
    ['E05', { ...seed, duplicate: 'false' }, 'DENY_INVALID'], ['E06', { ...seed, estimate: 0.5 }, 'DENY_INVALID'],
    ['E07', { ...seed, estimate: M + 1 }, 'DENY_INVALID'], ['E08', { ...seed, tenant: 42, resourceTenant: 42 }, 'DENY_TENANT'],
    ['E09', { ...seed, tenant: ' ', resourceTenant: ' ' }, 'DENY_TENANT'], ['E10', { ...seed, duplicate: true, resourceTenant: 'B' }, 'DENY_TENANT'],
    ['E11', { ...seed, settled: 0, protected: 1, spent: 0, reserved: 0, estimate: 0 }, 'DENY_CASH'],
    ['E12', { ...seed, settled: M, protected: M - 1, spent: 0, reserved: 0, estimate: 1 }, 'ALLOW'],
    ['E13', { ...seed, settled: M, protected: M - 1, spent: 0, reserved: 0, estimate: 2 }, 'DENY_CASH'],
    ['E14', { ...seed, settled: 0, protected: M, spent: M, reserved: M, estimate: 0 }, 'DENY_CASH'],
  ];
  for (const [id, input, expected] of extra) assert.equal(decideAdmission(input), expected, id);
});
