---
name: build-and-verify
description: Validate the corpus data, build dist/latent_corpus.html deterministically, and run the end-to-end browser test (desktop, iPad, iPhone, touch). Run after EVERY data or src change - the add-paper and add-category skills (and the paper-ingestor agent) must finish with it. Use before saying the page works.
---

# build-and-verify

One command is the gate:

```bash
npm run verify        # data changes (add/refresh/remove paper, add/rename category): ~3 min
npm run verify:full   # UI / src changes: the same, but all five viewport sizes (iPhone x2, iPad x2, desktop): ~15 min
```

`npm run verify` = these steps, in order, stopping at the first failure:

```bash
node build.mjs                          # validates data/ (schema, lineage, images), writes dist/latent_corpus.html + dist/assets/
node build.mjs --check                  # fails if dist/ differs from a fresh build (stale dist / non-determinism)
node tests/mobile-layout.mjs            # real TOUCH iPhones/iPads (pointer: coarse): control bars, figure viewer, no sideways scroll
ONLY=desktop node tests/behavior.mjs    # headless Chrome: views paint, touch gestures, tabs, carousel, labels, W/Drift panel, orbital peers, no overflow
```

(`node build.mjs --validate` alone checks the data in about a second and writes nothing.)

Rules
- **Triggered after every change.** `add-paper`, `add-category` and the `paper-ingestor` agent all end here; so does any edit under `src/` (use `verify:full`).
- Report what you actually ran and what it printed (paper/category/image counts, sha256, PASS/FAIL lines). Never claim success without a passing run.
- The build has no clock, randomness or network access: the same `data/` + `src/` always gives the same bytes. Run it twice if in doubt; the hash must match.
- Validation errors name the file and field: fix the data, not the validator. A failing behaviour check is a real finding: fix the cause, do not weaken the test.
- Chrome is needed for the behaviour test (`CHROME=/path/to/chrome` to override). Headless Chrome occasionally never starts `requestAnimationFrame`; the test retries painting itself, rerun once before assuming a regression.
- `ONLY=<text>` limits the browser test to viewports whose name contains the text (`ONLY="iPhone portrait"`).
