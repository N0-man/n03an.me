# Latent Corpus — source project

A config-driven research knowledge graph (3D neural view, 2D cluster, lineage tree) that builds into **one static HTML file** (`dist/latent_corpus.html` + `dist/assets/`). No backend.

## Layout
- `data/categories.json` — categories (name, color; order = layout order). `data/site.json` — title, default selected paper.
- `data/papers/<id>.json` — one file per paper (the only thing you change to add content).
- `assets/papers/` — each paper's real main figures (up to 4: `<id>-1.<ext>`...), referenced by the record's `images` (`[{src, caption}]`). `assets/latent-corpus-logo.svg` — the standalone logo (not copied to `dist/`). `assets/site/avatar.png` — the round avatar (links to https://n03an.me/), cut from `avatar/avatar.png`; the build copies `assets/site/` into `dist/assets/site/`.
- `src/template.html`, `src/css/*.css`, `src/js/*.js` — UI source; files are concatenated in file-name order inside one IIFE.
- `build.mjs` — deterministic build (`tools/lib/corpus.mjs` = schema validation). `dist/` is generated but COMMITTED (a parent-level rule ignores `dist/`; `.gitignore` here re-includes it, so do not remove that).
- `tools/` — ingestion (`ingest.mjs`, `seed-lspapers.mjs`, `derive-lineage.mjs`; network only here, cached in `.cache/`).
- `.claude/skills/*`, `.claude/agents/paper-ingestor.md` — the add-paper / add-category / build-and-verify workflows.

## Rules
- Adding/changing papers or categories = data only. Never touch `src/` for that; never hand-edit `dist/`.
- `abstract` and `overview` are verbatim alphaXiv text. `images` must be real figures from the paper (never generated). `inherits` is derived from citations by `tools/derive-lineage.mjs`.
- Dates are real (`submitted: YYYY-MM-DD`); nothing in the UI hardcodes a year, count or category.
- Four views live in `src/js/50-render3d.js` (3D + the shared label placement), `60-render2d.js` (cluster + tree), `64-render-orbital.js`; labels + links share `45-flow.js` (links always flow; `state.showAll` is the LABELS toggle only, top-bar toggle / `L`).
- **After EVERY change run the gate**: `npm run verify` (build + `--check` + browser test, desktop viewport) for data changes, `npm run verify:full` (all five viewport sizes) for `src/` changes. `/add-paper`, `/add-category` and the `paper-ingestor` agent must end with it and must not report success until it passes (`build-and-verify` skill).
- Orbital Well "semantic peers" = the 10 papers most similar by topic (tags + title/summary/abstract text + same-category bonus; see `src/js/12-similarity.js`). Institutions are never used.

## Paper record fields
Required: `id` (= file name), `order` (unique int; list position), `arxivId`, `title`, `shortTitle` (<=30 chars, labels graph nodes), `category` (must exist), `authors` (<=8 names), `authorCount`, `orgs` (may be `[]`), `submitted`, `citations`, `paperUrl`, `inherits` (ids of earlier papers), `abstract`, `bibtex`.
Optional: `tags`, `summary`, `xLikes`, `pdfPages`, `conference {name, track, site?, url?}`, `repoUrl`, `projectUrl`, `arxivUrl`, `overview` (markdown), `images`.
