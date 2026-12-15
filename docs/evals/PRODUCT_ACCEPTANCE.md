# Product acceptance design (candidate, not implementation)
Related: Issue #4. Owner: ChatGPT (evaluation); Claude owns service implementation. This proposal does not amend the core API or claim product readiness.

## First usable flows
Prompt Studio: capture goal, context, constraints, target output and verification; show editable prompt, explicit allowed actions, copy/export, and evaluation status. The initial deterministic mode must identify itself as such. Do not fabricate comparison scores or silently discard explicit user constraints.
Career Studio: capture user-confirmed facts; create an editable draft with evidence links, surface missing facts, distinguish company research from user achievements, and provide practice feedback without guaranteeing offers. Company sources need URL and retrieval date; source validity needs separate verification. Japanese résumé/PDF/DOCX, interview, privacy and accessibility must be verified against real implementations before claiming support.

## Executable reference
Run: `node docs/evals/run-product-acceptance.mjs`. No dependencies beyond Node standard library; no external network. Fixtures are synthetic, the example.org URL is not an actual researched employer. The 11 prompt and 13 career checks validate structural preservation, explicit action allowlist, evidence traceability, uncertainty and unavailable-score handling. ChatGPT tool runtime executed identical decision/suite functions: 24/24. CLI/CI not run.

## Boundaries
This deliberately narrow reference accepts exact canonical evidence text only. Real drafts may paraphrase; semantic entailment, unsupported text outside the evidence envelope, prompt injection, actual tool execution, source authenticity, factual consistency across documents, language quality and bias require separate evaluation. Envelope fields cannot be trusted as proof of behavior. A passing fixture is not proof of privacy, safety, or generated-output quality. Bind evaluation to actual app outputs, test untrusted inputs and verify side effects independently.

## MVP release checks still required
Prompt: wizard with missing/contradictory inputs; preserve constraints after edits; generation and copy/export; actual output regression on synthetic task set; no tool calls unless authorized.
Career: edit/confirm facts; reject fabricated qualifications; company source verification and freshness; cross-document consistency; Japanese résumé layout and PDF/DOCX opening/printing; deletion and tenant isolation; no false hiring predictions.
Both: keyboard/mobile flows, failure recovery, explicit demo limitations, no paid calls, no customer data in repository, independent review and actual E2E evidence. The contract owner must review mappings before these checks are used as binding API requirements.
