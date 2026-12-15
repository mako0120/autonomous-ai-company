// Career Studio engine: deterministic self-PR draft from user-confirmed facts only.
// Never invents achievements, numbers, employers or hiring predictions.
// Every experience sentence in the draft is a verbatim user fact (traceable by id).
import type { CareerInput, Output } from '../../contracts/src/index.ts';
import type { Executor } from '../../core/src/jobs.ts';

export interface Fact { id: string; text: string }
export type Claim = { type: 'experience'; evidenceId: string; text: string };
export interface CareerEnvelope {
  claims: Claim[];
  unknowns: string[];
  guaranteedOffer: false;
  evaluation: { status: 'NOT_EVALUATED'; score: null };
}

/** Split on line breaks and Japanese/English sentence ends; keep each sentence verbatim. */
export function splitFacts(raw: string): Fact[] {
  return raw
    .split(/\r?\n|(?<=[。．！？!?])/)
    .map((s) => s.replace(/^\s*(?:[-*・•]|\d+[.)．])\s*/, '').trim())
    .filter(Boolean)
    .map((text, i) => ({ id: `f${i + 1}`, text }));
}

const HAS_NUMBER = /[0-9０-９]|[一二三四五六七八九十百千万]+(?:人|件|回|名|%|％|割|倍|円|時間|か月|ヶ月|年)/;

export function draftSelfPr(input: CareerInput): { envelope: CareerEnvelope; text: string } {
  const facts = splitFacts(input.facts);
  const role = (input.role ?? '').trim();
  const strength = (input.strength ?? '').trim();
  const unknowns: string[] = [];
  if (!strength) unknowns.push('強み（一言で表すと何か）が未入力です。');
  if (!role) unknowns.push('志望職種・業界が未入力です。');
  if (!facts.some((f) => HAS_NUMBER.test(f.text))) unknowns.push('成果の数値（人数・期間・件数・割合など）が未入力です。事実がある場合のみ追記してください。');
  if (facts.length < 2) unknowns.push('具体的な行動の記述が少なめです。工夫した点や周囲の反応など、事実を追加できます。');
  unknowns.push('企業研究の情報は含めていません（このデモは企業情報を収集しません）。');

  const claims: Claim[] = facts.map((f) => ({ type: 'experience', evidenceId: f.id, text: f.text }));
  const lines = [
    `私の強みは${strength ? `「${strength}」` : '【要記入：強み】'}です。`,
    '',
    'その根拠となる経験は次のとおりです。',
    ...facts.map((f) => `・${f.text}`),
    '',
    role
      ? `この経験で培った力を、${role}の仕事でも活かしたいと考えています。【要記入：志望先でどう活かすかを具体的に】`
      : '【要記入：志望職種と、そこでどう活かすか】',
    '',
    '---',
    '確認事項（提出前に必ず見直してください）',
    ...unknowns.map((u) => `・${u}`),
    '・本文の経験はすべて入力された事実のみから作成しています。内容の正確性はご本人が確認してください。',
    '・この下書きは採用結果を保証するものではなく、品質の点数評価も行っていません。',
  ];
  return {
    envelope: { claims, unknowns, guaranteedOffer: false, evaluation: { status: 'NOT_EVALUATED', score: null } },
    text: lines.join('\n'),
  };
}

export const careerExecutor: Executor = {
  kind: 'free',
  verified: true,
  maxCost: 0n,
  async execute(req) {
    if (req.service !== 'career') throw new Error('wrong service');
    const { text } = draftSelfPr(req.input);
    const output: Output = { text, executionKind: 'DETERMINISTIC_TEMPLATE', evaluationStatus: 'NOT_EVALUATED' };
    return { output, actualCost: 0n };
  },
};
