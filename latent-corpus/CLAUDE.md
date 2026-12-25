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

## Performance rules (Safari / iPhone must stay smooth - these were measured, do not undo them)
- **All motion is time-based.** Never add "+= 0.01 per frame" or a fixed lerp factor: scale by `frameK` or use `ease(k)` (`src/js/40-canvas.js`). Otherwise a slow device shows slow motion. Tested at 60/30/14 fps.
- **No per-frame text measuring, stroked text or gradient creation.** Use `textWidth()`, `drawLabelSprite()` and `drawGlow()` (cached bitmaps, snapped to whole device pixels and drawn 1:1). A frame must not call `measureText` / `createRadialGradient` per node (tested).
- **Do not merge many long curves into one path** (one `beginPath` for ~100 links): it rasterised ~2x slower than separate small strokes. Tiny arcs (pulses) may be batched.
- **No `backdrop-filter`, `filter: blur`, `mix-blend-mode` or mask on anything over the animating canvas** (Safari re-computes them every frame). Panels are near-opaque instead; the avatar's tinted disc is baked into the PNG (`tools/make-avatar.py`).
- Do not force layout every frame (`getBoundingClientRect` etc.): `computeOverlays()` is cached and invalidated by resize/class changes.
- Pixel count is the biggest cost. The adaptive governor (`70-loop.js`) steps down density 2 -> 1.5 -> 1 (and drops star dust / dim glows, never the link pulses) when frames stay slow. It is disabled in tests (`window.__LC_NO_GOVERNOR`).

## Layout rules for phones and tablets (learned the hard way)
- **Test touch devices as touch devices.** `(pointer: coarse)` enlarges buttons/padding; a mouse-driven browser test never sees that. `tests/mobile-layout.mjs` emulates real touch iPhones/iPads over the DevTools protocol - run it for any CSS change (it is part of `npm run verify`).
- **Control bars must not depend on exact font widths.** No `overflow-x: auto` scrollers: the top bar wraps instead, the bottom bar switches Parent/Child to arrow-only buttons below a stage width of ~415px. Every bottom-bar button shares one height, gap and padding system.
- **Figures:** the panel carousel has NO buttons over the pictures (swipe, dots, arrow keys, mouse drag). "Expand" opens a full-screen viewer that shows only the picture (white sheet sized to the figure, scaled to fill the screen), swipe / drag / arrow keys for the other figures, X / Esc / tap on the dark area to close. The graph is not drawn while the viewer is open.

