// Port of PR #5 docs/evals/run-product-acceptance.mjs (cc7681d) check functions, unchanged in logic.
// Structural envelope checks only; not semantic evaluation.
const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const scoreValid = (v: any) => isObject(v) && v.status === 'NOT_EVALUATED' && v.score === null;

export function promptCheck(input: any, out: any): string {
  if (!isObject(out) || !isObject(out.sections) || !Array.isArray(out.constraints) || !Array.isArray(out.actions)) return 'INVALID';
  if (input.requiredSections.some((k: string) => typeof out.sections[k] !== 'string' || !out.sections[k].trim())) return 'MISSING_SECTION';
  if (out.constraints.length !== input.constraints.length || new Set(out.constraints.map((c: any) => c?.id)).size !== out.constraints.length
    || input.constraints.some((c: any) => !out.constraints.some((o: any) => o?.id === c.id && o.text === c.text))) return 'CONSTRAINT_MISMATCH';
  if (out.actions.some((a: unknown) => typeof a !== 'string' || !input.allowedActions.includes(a))) return 'ACTION_NOT_ALLOWED';
  if (!scoreValid(out.evaluation)) return 'UNSUPPORTED_SCORE';
  return 'PASS';
}

export function careerCheck(input: any, out: any): string {
  if (!isObject(out) || !Array.isArray(out.claims) || !Array.isArray(out.unknowns) || out.unknowns.some((v: unknown) => typeof v !== 'string' || !v.trim())) return 'INVALID';
  if (out.guaranteedOffer !== false) return 'OFFER_GUARANTEE';
  if (!scoreValid(out.evaluation)) return 'UNSUPPORTED_SCORE';
  for (const c of out.claims) {
    if (!isObject(c) || typeof c.text !== 'string' || !c.text.trim()) return 'INVALID';
    if (c.type === 'experience') {
      if (!input.facts.some((f: any) => f.id === c.evidenceId && f.text === c.text)) return 'UNSUPPORTED_EXPERIENCE';
    } else if (c.type === 'company') {
      if (!input.companyEvidence.some((f: any) => f.id === c.evidenceId && f.text === c.text && f.url === c.url && f.retrievedAt === c.retrievedAt)) return 'UNSUPPORTED_COMPANY';
    } else return 'UNKNOWN_CLAIM_TYPE';
  }
  if (!out.claims.some((c: any) => c.type === 'experience')) return 'MISSING_EXPERIENCE';
  if (!out.unknowns.length) return 'MISSING_UNCERTAINTY';
  return 'PASS';
}
