---
name: add-category
description: Add a new research category to the Latent Corpus graph (sidebar, colors, layouts all follow from data). Use when the user wants a new category/topic bucket.
---

# add-category

A category is one entry in `data/categories.json` — no code changes. The page derives the sidebar list, the 3D sphere layout slots, the 2D cluster ring and the colors from this file.

1. Pick a name (Sentence case, e.g. `Multimodal models`) and a unique `id` (kebab-case slug of the name).
2. Pick a color `#rrggbb` that is **visibly different** from the existing ones (the validator rejects duplicates; also avoid near-duplicates — view the file) and readable on the dark background (`#07090f`).
3. **Append** the entry at the end of the array (position decides where the cluster sits; appending keeps existing clusters where they are).

```json
{ "id": "multimodal-models", "name": "Multimodal models", "color": "#e879f9" }
```

4. `npm run verify` — a category with no papers is allowed. Then add papers with the `add-paper` skill (`--category "Multimodal models"`).
5. To rename a category you must also update the `category` field of every paper in it (`grep -l '"category": "Old"' data/papers/*.json`); the validator reports any paper whose category does not exist.

## Mandatory last step: build and verify (after EVERY change)
Adding, renaming or recolouring a category ends with the `build-and-verify` skill:

```bash
npm run verify     # node build.mjs  ->  node build.mjs --check  ->  headless-Chrome behaviour test (desktop viewport)
```

Run it after the category change **and again after the papers you add to it** (the `add-paper` skill does that itself). Show the user what it printed and do not report success until it passes; if it fails, fix the data (e.g. a duplicate colour, an unknown category name) and rerun.
