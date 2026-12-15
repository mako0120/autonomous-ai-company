# studio-local — Prompt Studio + Career Studio local demo (Issue #4)

```
node apps/studio-local/server.ts      # Node >= 22.18 / 24, no install
# open the printed http://127.0.0.1:8787
```

- **Local only.** It binds `127.0.0.1`, issues a random dev token on each start, and refuses to run with `NODE_ENV=production`. It is not a deployment target.
- **No AI and no network.** `packages/prompt-engine` and `packages/career-engine` are deterministic templates, and the output is labelled `DETERMINISTIC_TEMPLATE` / `NOT_EVALUATED`. There is no quality score.
- **Contract.** It calls the reference core (`packages/core`) through the **candidate** Studio API v0.1.0. Nothing connects to production until that contract is agreed.
- **Career.** Every experience line is a verbatim user fact. Missing information appears as `【要記入：…】` placeholders plus a checklist. It makes no hiring guarantee and invents no numbers.
- **Prompt.** Constraints are kept verbatim and in order. Context is fenced as data (with a mitigation for delimiter injection), and the prompt tells the model to ask questions rather than guess.
- **UX.** The page follows the WAI-ARIA tabs pattern with arrow keys, labels, `aria-live` status and `aria-invalid`, and 44px tap targets. Drafts are kept when a rebuild is invalid, stale input is flagged, a manually edited draft needs confirmation before it is replaced, and the page supports dark mode and mobile widths.

## Tests
- `node --test "apps/**/*.test.ts"`: server smoke test, which also runs in CI.
- `python apps/studio-local/e2e/test_studio_e2e.py`: real Chromium via Python Playwright at 1280×900 and 390×844, with every non-localhost request blocked. It runs locally only, because CI does not install browsers. That keeps the 0 JPY budget and avoids adding a dependency to CI.

## Not done
Résumé/ES export (PDF/DOCX), company research with sources, interview practice, AI generation, accounts and persistence, a screen-reader audit on real devices, and `packages/ui` extraction.
