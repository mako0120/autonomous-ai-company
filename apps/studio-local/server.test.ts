// Smoke test of the local demo server (runs in CI; browser E2E is e2e/test_studio_e2e.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('demo server: localhost only, CSP, token-gated API, end-to-end job', async (t) => {
  const proc = spawn(process.execPath, ['apps/studio-local/server.ts'], { env: { ...process.env, PORT: '0' } });
  t.after(() => proc.kill());
  const [line] = await once(proc.stdout, 'data');
  const base = /http:\/\/127\.0\.0\.1:\d+/.exec(String(line))![0];
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy')!, /script-src 'self'/);
  const html = await page.text();
  const token = /name="dev-token" content="(dev-[0-9a-f]{48})"/.exec(html)![1];
  assert.equal((await fetch(`${base}/v1/entitlements`)).status, 401);
  const auth = { authorization: `Bearer ${token}` };
  const r = await fetch(`${base}/v1/jobs`, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': 'smoke-test-key-0001' },
    body: JSON.stringify({ service: 'career', operation: 'draft_self_pr', requestedMode: 'free', input: { facts: '資料を作成した' } }),
  });
  assert.equal(r.status, 202);
  const { id } = await r.json();
  let job;
  for (let i = 0; i < 50; i++) {
    job = await (await fetch(`${base}/v1/jobs/${id}`, { headers: auth })).json();
    if (job.status === 'SUCCEEDED') break;
    await new Promise((res) => setTimeout(res, 50));
  }
  assert.equal(job.status, 'SUCCEEDED');
  assert.match(job.output.text, /・資料を作成した/);
  const paid = await fetch(`${base}/v1/jobs`, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': 'smoke-test-key-0002' },
    body: JSON.stringify({ service: 'career', operation: 'draft_self_pr', requestedMode: 'paid', input: { facts: 'x' } }),
  });
  assert.equal(paid.status, 403);
  assert.equal((await fetch(`${base}/../package.json`)).status, 404);
  assert.equal((await fetch(`${base}/server.ts`)).status, 404);
});
