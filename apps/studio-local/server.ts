// Local-only demo: Prompt Studio + Career Studio over the reference core and candidate contract.
// Binds 127.0.0.1, uses a random per-start dev token, deterministic engines, no AI, no network,
// paid execution disabled, nothing persisted. NOT a production server.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { Ledger } from '../../packages/core/src/ledger.ts';
import { StudioCore } from '../../packages/core/src/jobs.ts';
import { createStudioServer, devTokenAuth } from '../../packages/core/src/http.ts';
import { promptExecutor } from '../../packages/prompt-engine/src/index.ts';
import { careerExecutor } from '../../packages/career-engine/src/index.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT ?? 8787);
const TENANT = 'local-demo';
const token = `dev-${randomBytes(24).toString('hex')}`;

const core = new StudioCore({
  ledger: new Ledger({ settled: 0n }), // no money in the demo
  plans: new Map([[TENANT, { services: ['prompt', 'career'], remainingUnits: 500 }]]),
  executors: new Map([
    [StudioCore.executorKey('prompt', 'compose_prompt', 'free'), promptExecutor],
    [StudioCore.executorKey('career', 'draft_self_pr', 'free'), careerExecutor],
  ]),
  paidEnabled: false,
});

// The core exposes a Server; reuse its request listener for /v1/* so the transport is identical.
const api = createStudioServer(core, devTokenAuth({ [token]: TENANT }));
const apiHandler = api.listeners('request')[0] as (req: unknown, res: unknown) => void;

// In-process worker loop (local only). A production deployment needs a durable queue.
setInterval(async () => {
  for (let claimed = core.claimNext(10_000); claimed; claimed = core.claimNext(10_000)) {
    await core.run(claimed.jobId, claimed.fence);
  }
}, 50).unref();

const STATIC: Record<string, string> = {
  '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/styles.css': 'styles.css',
};
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path.startsWith('/v1/')) return apiHandler(req, res);
  const file = STATIC[path];
  if (req.method !== 'GET' || !file) {
    res.writeHead(404, SECURITY_HEADERS).end();
    return;
  }
  let body = await readFile(new URL(`./public/${file}`, import.meta.url), 'utf8');
  if (file === 'index.html') body = body.replace('__DEV_TOKEN__', token);
  res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': TYPES[file.split('.').pop()!] });
  res.end(body);
});

server.listen(PORT, HOST, () => {
  console.log(`studio-local listening on http://${HOST}:${(server.address() as { port: number }).port}`);
});
