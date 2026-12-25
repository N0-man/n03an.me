---
name: add-paper
description: Add research papers to the Latent Corpus graph from BibTeX and/or URLs. Use when the user gives a BibTeX entry, arXiv/alphaXiv link or arXiv id and wants it added (optionally to a category).
---

# add-paper

Adding a paper is a **data-only** change. Delegate to the `paper-ingestor` agent (one call can carry several papers):

> Use the `paper-ingestor` agent with the pasted BibTeX/URLs and the category if the user gave one.

Doing it yourself, per paper:

```bash
node tools/ingest.mjs <arxiv-id | url | file.bib | "@misc{…}"> --category "<category name>" --dry-run   # inspect
node tools/ingest.mjs <same args>                                                                     # write
npm run verify          # MANDATORY last step - see below
```

What gets pulled automatically: verbatim abstract + AI overview (alphaXiv), title/authors/date (arXiv), the paper's real main figures - up to 4, `images` field, files `assets/papers/<id>-1.<ext>`... (arXiv HTML in document order, alphaXiv fallback) - shown as a carousel, citations (alphaXiv), lineage edges (references to other corpus papers).

Rules
- The category must exist in `data/categories.json` — otherwise use the `add-category` skill first.
- Never edit `dist/` or `src/` for this: adding a paper is a data-only change.
- Every saved figure must be a real figure of the paper; look at each one (Read tool). Remove wrong ones from `images` and from `assets/papers/`. No figure is better than a wrong one.
- Re-collect figures for a paper already in the corpus: `node tools/ingest.mjs <id> --refresh-figures [--max-figures N]`; for all papers: `node tools/refresh-figures.mjs`.
- Never rewrite `abstract` / `overview` (they must stay verbatim from alphaXiv).
- Re-fetch an existing paper's alphaXiv text (abstract / AI overview): `node tools/ingest.mjs <id> --refresh`.
- To remove a paper: delete `data/papers/<id>.json` and its `assets/papers/<id>-*` files, then `node tools/derive-lineage.mjs` and rebuild.

## Mandatory last step: build and verify (after EVERY change)
Every add / refresh / remove ends with the `build-and-verify` skill. The one-liner is:

```bash
npm run verify     # node build.mjs  ->  node build.mjs --check  ->  headless-Chrome behaviour test (desktop viewport)
```

- Run it after **each change request** (one paper or a whole batch), and again after any fix you make while verifying.
- While ingesting a batch, also run the fast gate `node build.mjs && node build.mjs --check` after each individual paper so a bad record is caught immediately.
- Show the user what it printed (counts, hash, PASS/FAIL). **Do not say the paper is added until `npm run verify` has passed.** If it fails, fix the *data* (never weaken the validator or the tests) and run it again.
