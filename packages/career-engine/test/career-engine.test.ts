import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { careerExecutor, draftSelfPr, splitFacts } from '../src/index.ts';
import { careerCheck } from '../../prompt-engine/test/acceptance.ts';
import { schemaErrors } from '../../contracts/src/index.ts';

const fixture = JSON.parse(readFileSync(new URL('../../prompt-engine/test/fixtures/product-acceptance-v1.json', import.meta.url), 'utf8'));

test('PR #5 career acceptance envelope passes on actual engine output', () => {
  const fin = fixture.career.input;
  const { envelope } = draftSelfPr({ facts: fin.facts.map((f: { text: string }) => f.text).join('\n') });
  assert.equal(careerCheck(fin, envelope), 'PASS');
  assert.equal(careerCheck(fin, { ...envelope, claims: [...envelope.claims, { type: 'experience', evidenceId: 'f9', text: 'Managed 20 staff' }] }), 'UNSUPPORTED_EXPERIENCE');
  assert.equal(careerCheck(fin, { ...envelope, guaranteedOffer: true }), 'OFFER_GUARANTEE');
});

test('every experience line in the draft is a verbatim user fact', () => {
  const facts = '大学のゼミで5人のチームのリーダーを務めた。\n週1回の進捗会議を企画した。発表資料を作成した';
  const { envelope, text } = draftSelfPr({ facts, role: '企画職', strength: '周囲を巻き込む力' });
  const bullets = text.split('\n').filter((l) => l.startsWith('・') && !text.split('---')[1].includes(l)).map((l) => l.slice(1));
  assert.deepEqual(bullets, envelope.claims.map((c) => c.text));
  assert.deepEqual(envelope.claims.map((c) => c.text), ['大学のゼミで5人のチームのリーダーを務めた。', '週1回の進捗会議を企画した。', '発表資料を作成した']);
  assert.ok(text.includes('「周囲を巻き込む力」'));
  assert.ok(text.includes('企画職'));
});

test('no invented numbers or achievements: digits in output only come from user input', () => {
  const { text } = draftSelfPr({ facts: 'サークルで会計を担当した' });
  assert.equal(/[0-9０-９]/.test(text), false);
  assert.ok(text.includes('【要記入：強み】'));
});

test('unknowns surface missing facts; quantified facts are recognised', () => {
  const a = draftSelfPr({ facts: '資料を作成した' }).envelope.unknowns.join();
  assert.match(a, /強み/);
  assert.match(a, /志望職種/);
  assert.match(a, /数値/);
  const b = draftSelfPr({ facts: '売上を前年比120%にした。三人で企画した。', role: 'x', strength: 'y' }).envelope.unknowns.join();
  assert.doesNotMatch(b, /数値/);
  assert.match(b, /企業研究/);
});

test('fact splitting keeps sentences verbatim', () => {
  assert.deepEqual(splitFacts('A。B！\n- C\n\n'), [{ id: 'f1', text: 'A。' }, { id: 'f2', text: 'B！' }, { id: 'f3', text: 'C' }]);
});

test('executor output conforms to schema, never guarantees offers or scores', async () => {
  const r = await careerExecutor.execute({ service: 'career', operation: 'draft_self_pr', requestedMode: 'free', input: { facts: 'x'.repeat(4000), role: 'r'.repeat(300), strength: 's'.repeat(300) } });
  assert.deepEqual(schemaErrors('Output', r.output), []);
  assert.match(r.output.text, /保証するものではなく/);
  assert.equal(r.output.evaluationStatus, 'NOT_EVALUATED');
});
