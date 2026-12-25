# Latent Corpus

An interactive knowledge graph of research papers, built from a small set of data files into **one static HTML page** (`dist/latent_corpus.html`, plus `dist/assets/` for figures). No backend, no framework, no runtime dependencies.

- **100 papers** across 10 categories, each with its verbatim alphaXiv abstract, alphaXiv's AI overview, the paper's own figure, and lineage links derived from who-cites-whom.
- **Four views:** 3D Neural (Semantic Sphere / Chrono-Helix / Impact Topography), 2D Cluster, Lineage Tree, **Orbital Well** (the selected paper is the Sun; its parents, ancestors, children and descendants orbit it, plus a ring of its **10 semantic peers** - the papers most similar by topic: shared tags, title/summary/abstract text and category; shared institutions are ignored).
- **Links always flow:** every lineage link is drawn and animated in every view - amber/cyan for the selected paper's ancestors/descendants, dim for the rest.
- **Labels** toggle (top bar, next to search; key `L`): on = every node big enough for its text is labelled (dimmed unless part of the selected paper's lineage; labels never overlap, never sit on a nearer node, never pile up at the screen edge); off = only the selected paper's lineage is labelled. It only affects labels, never the links.
- **3D Neural sliders:** the *W · Drift* chip opens a small popover right under it with two vertical sliders - **W** (4D hyperplane rotation, notch = 0) and **Drift** (how far the neurons bob up and down: 100% = the full original motion, **default 50%**, 0 = still). Double-click a slider, or press *Reset*, to restore its default. The popover closes on an outside click, `Esc`, a view change or a few idle seconds. *Reset Camera* (bottom bar) also resets W.
- Works on desktop, iPad and iPhone (touch: drag, pinch, tap).

```bash
node build.mjs                 # validate data, build dist/latent_corpus.html (deterministic)
open dist/latent_corpus.html   # or serve dist/ from any static host
```

Requires Node 20+. Chrome is only needed for the behaviour test. `dist/` is committed on purpose (it is the deliverable).

---

## Adding papers and categories with Claude

Start Claude Code **inside this folder** (`latent-corpus/`). The project ships three skills and one agent in `.claude/`:

| What | Name | Use it to |
| --- | --- | --- |
| Skill | `add-paper` | add one or more papers (to an existing category) |
| Skill | `add-category` | create a new category |
| Skill | `build-and-verify` | validate, rebuild and run the browser tests |
| Agent | `paper-ingestor` | does the actual ingestion; the skills hand work to it |

You can type the slash command (`/add-paper`, `/add-category`, `/build-and-verify`) or just describe what you want; Claude picks the skill up from the request.

### 1. Add papers to an existing category

Paste BibTeX, links or arXiv ids and name the category:

```text
/add-paper  Robotics

@misc{lee2026example,
  title={Some Robot Paper}, author={...}, eprint={2701.01234}, archivePrefix={arXiv}, ...
}
https://arxiv.org/abs/2701.05678
2701.09999
```

or in plain words:

> Add these three papers to **World models**: 2701.01234, https://www.alphaxiv.org/abs/2701.05678, and this BibTeX: `@misc{...}`

For every paper the agent will:

1. read the arXiv id from the BibTeX / URL (it only needs the id);
2. **pull** the verbatim abstract and AI overview from alphaXiv, the title/authors/date from arXiv, the citation count, and the paper's own main figures (up to 4, in document order; arXiv HTML first, alphaXiv's extracted figures as a fallback) into `assets/papers/`, shown as a carousel;
3. write `data/papers/<id>.json`, then **re-derive lineage** for the whole corpus (a paper inherits from earlier corpus papers that it cites);
4. **look at every saved figure** to make sure it is real (and drop any that is not), fill in organizations if alphaXiv/arXiv show them, rebuild, and report what it found and what is missing.

If you do not name a category the agent picks the best fit from the abstract and the papers already in each category; if nothing fits it stops and offers to create one.

### 2. Add a new category (optionally with papers)

```text
/add-category  "Multimodal models"
```

> Create a category **Multimodal models** and add these papers to it: 2701.01234, 2701.05678

What happens: `add-category` appends one entry to `data/categories.json` (id, name, a colour that does not clash with existing ones - tell Claude if you want a specific hex). The sidebar, colours, 3D sphere slot, cluster ring and orbit colours all come from that file, so no code changes. The agent then ingests the papers into it. A category may be empty; it just shows `0`.

Several categories in one go works too:

> Add category **Audio** with 2701.0001, 2701.0002, and category **Code models** with 2701.0003

### 3. Build and verify - automatic after every change

`/add-paper`, `/add-category` and the `paper-ingestor` agent **always finish by running `build-and-verify`** (`npm run verify`), after every paper, batch or category change, and they will not tell you it worked until it has passed. You can also run it yourself, or ask Claude to:

```text
/build-and-verify
```

```bash
npm run verify        # data changes: build + `--check` that dist/ matches + browser test on the desktop viewport (~3 min)
npm run verify:full   # UI changes (src/): the same, on all five viewport sizes - iPhone x2, iPad x2, desktop (~15 min)
```

The gate runs two tests. `tests/mobile-layout.mjs` emulates real **touch** iPhones and iPads (iPhone 17 Pro Max, 16, SE, landscape, iPad portrait/landscape) and checks that the top and bottom control bars never clip or scroll sideways and are evenly spaced, the figure carousel has no buttons over the pictures, and the expanded figure is just the picture, filling the screen and swipeable. `tests/behavior.mjs` covers the four views, touch gestures, the carousel, the labels toggle, the W / Drift panel, orbital peers, the avatar and the phone/iPad/desktop layouts.

### 4. Other everyday requests

| You say | What happens |
| --- | --- |
| "Move *Mamba-3* to Architectures" | edits `category` in `data/papers/mamba-3.json`, rebuilds |
| "Rename category *Open models* to *Open weights*" | renames it in `categories.json` and in every paper in it |
| "Remove *Hawkeye*" | deletes its record and figures, re-derives lineage, rebuilds |
| "Re-fetch the overview for *Kimi K3*" | re-runs ingestion for that paper (alphaXiv may have generated one since) |
| "A figure for *X* is wrong" | the agent removes it, or re-collects with `--refresh-figures` / picks another from the paper (never a generated one) |

---

## Doing it without Claude

```bash
# one paper (BibTeX file, BibTeX text, URL or id). --dry-run shows the record and writes nothing.
node tools/ingest.mjs 2701.01234 --category "World models" --dry-run
node tools/ingest.mjs paper.bib   --category "World models"
#   optional: --short-title "Name" (graph label, <= 24 chars)  --order N  --repo URL  --project URL  --orgs "MIT,Stanford University"
node tools/ingest.mjs 2701.01234 --refresh   # paper already in the corpus: re-fetch abstract / AI overview, keep everything else
node tools/ingest.mjs 2701.01234 --refresh-figures --max-figures 3   # re-collect that paper's figures only
node tools/refresh-figures.mjs [--only id,id] [--dry-run]               # re-collect figures for all papers (cached, deterministic)

node tools/derive-lineage.mjs      # recompute links for the whole corpus (also run by ingest)
node build.mjs                     # validate + build
node build.mjs --check             # fail if dist/ is stale
npm run verify                     # build + check + browser test, desktop viewport (the gate after any data change)
npm run verify:full                # the same on all five viewport sizes (after UI changes)
node tests/behavior.mjs            # browser behaviour test alone (needs Chrome; CHROME=/path to override; ONLY=desktop limits it)
```

A new category by hand: append `{ "id": "audio", "name": "Audio", "color": "#e879f9" }` to `data/categories.json`.

---

## Data

```
data/
  site.json            title + which paper is selected on load
  categories.json      [{ id, name, color }]  (order = position in the layouts)
  papers/<id>.json     one file per paper
assets/
  papers/              each paper's main figures `<id>-1.webp`, `<id>-2.svg`... (referenced by the record's "images")
  site/avatar.png      the round avatar (links to https://n03an.me/), generated from avatar/avatar.png
  latent-corpus-logo.svg   the Latent Corpus logo (same three-node mark as the top bar), standalone and transparent
```

Paper record (`data/papers/<id>.json`): required `id` (= file name), `order` (unique number, list position), `arxivId`, `title`, `shortTitle` (graph label), `category` (must exist), `authors` (first 8), `authorCount`, `orgs` (may be `[]`), `submitted` (`YYYY-MM-DD`), `citations`, `paperUrl`, `inherits` (ids of earlier papers), `abstract`, `bibtex`. Optional: `tags`, `summary`, `xLikes`, `pdfPages`, `conference`, `repoUrl`, `projectUrl`, `arxivUrl`, `overview` (markdown), `images` (`[{ src, caption }]`, 1-4 main figures, the first is the lead one).

Rules that keep the output trustworthy:

- `abstract` and `overview` are copied verbatim from alphaXiv. Never rewritten.
- `images` are real figures from the paper (up to 4). If none exist the paper simply has no figure.
- `inherits` comes from citations, not from guesses.
- Nothing in the UI hard-codes a year, month, count or category: the time axis, sliders, lanes and counts all come from the data, so papers dated 2027 just work.

## How the build stays deterministic

`build.mjs` has no clock, randomness or network. It reads `data/`, `src/` and `assets/`, validates everything (schema, categories exist, lineage ids exist and are acyclic, images exist), and writes `dist/`. CSS and JS modules are joined in file-name order, papers are sorted by `order`, JSON keys are written in a fixed order. The same inputs give the same bytes (it prints a sha256); `node build.mjs --check` proves `dist/` is current. Network access exists only in `tools/` (ingestion) and is cached in `.cache/` (git-ignored).

## Project layout

```
build.mjs                     deterministic build + validation entry point
src/template.html             page shell (top bar, panels, logo)
src/css/*.css  src/js/*.js    UI modules (joined in file-name order)
  50-render3d.js, 60-render2d.js, 64-render-orbital.js   the four views (+ label placement in 50)
  45-flow.js                  shared edge/label helpers (labels toggle, always-on link flow)
tools/                        ingestion: ingest.mjs, seed-lspapers.mjs, derive-lineage.mjs, lib/
tests/behavior.mjs            end-to-end browser test
.claude/skills, .claude/agents  add-paper, add-category, build-and-verify, paper-ingestor
```

## Performance (Safari / iPhone)

The page is built to stay smooth on phones and Safari: all animation is **time-based** (an orbit, link pulse or the sphere -> helix morph takes the same wall-clock time at 60, 30 or 14 fps), labels and glows are cached bitmaps, nothing blurs or blends over the canvas, and an **adaptive quality governor** lowers the canvas pixel density (2 -> 1.5 -> 1) if frames stay slow - link pulses always keep flowing. Measured under a 6x CPU throttle (a phone-class CPU) the 3D view went from 14 fps to ~56 fps, the cluster 43 -> 59, the tree 33 -> 43. The rules that keep it that way are in `CLAUDE.md`; the browser test guards them (no per-frame text measuring / gradients, speed independent of frame rate).

## Troubleshooting

- **`Validation failed`** - the message names the file and field. Typical: unknown category (add it first), duplicate `order`, a lineage id that no longer exists.
- **"No AI overview on alphaXiv"** - alphaXiv generates overviews on demand; for some papers none exists yet. Re-run ingestion later to pick it up.
- **No figure** - the paper has no arXiv HTML rendering and alphaXiv extracted none. The page shows no figure section rather than a placeholder.
- **Empty organizations** - not every paper exposes affiliations. Add them in the record (`"orgs": ["MIT"]`) if you know them.
- **Browser test shows `retrying ... rAF flake`** - headless Chrome sometimes never starts `requestAnimationFrame`; the test retries on its own.
