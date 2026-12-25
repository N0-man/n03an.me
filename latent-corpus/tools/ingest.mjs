#!/usr/bin/env node
/**
 * Add ONE paper to the corpus from a BibTeX entry, an arXiv/alphaXiv URL or an id.
 *
 *   node tools/ingest.mjs <arxiv-id | url | file.bib | "@misc{...}"> --category "Robotics"
 *        [--short-title "Name"]   label shown on the graph (<= 24 chars; default derived from the title)
 *        [--order N]              position in the list (default: last)
 *        [--repo URL] [--project URL] [--orgs "MIT,Stanford University"]
 *        [--dry-run]
 *        [--refresh]              paper is already in the corpus: re-fetch alphaXiv (abstract / AI overview / BibTeX)
 *                                 and update that record, keeping its id, order, category, figures and hand-set fields
 *        [--refresh-figures]      paper is already in the corpus: re-collect its main figures only (everything else untouched)
 *        [--max-figures N]        how many main figures to keep (default 4)
 *
 * What it does (all real data, nothing invented):
 *   - abstract verbatim + AI overview (markdown) from alphaXiv
 *   - title / authors / submission date from arXiv (BibTeX only used to find the id)
 *   - the paper's own main figures (up to 4) from arXiv HTML (alphaXiv figures as fallback)
 *     -> assets/papers/<id>-1.<ext>, <id>-2.<ext>, ... recorded as `images: [{src, caption}]`
 *   - citations from alphaXiv
 *   - writes data/papers/<id>.json, then re-derives lineage for the whole corpus
 * It does NOT guess `category` (you pass it) — see data/categories.json.
 * Afterwards run: node build.mjs
 */
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import * as S from './lib/sources.mjs';
import { buildRecord, writePaper, readTakenIds, deriveShortTitle, saveFigures } from './lib/record.mjs';
import { PAPER_FIELD_ORDER } from './lib/corpus.mjs';

const ROOT = S.ROOT;
const argv = process.argv.slice(2);
const val = n => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const flag = n => argv.includes(n);
const input = argv.find(a => !a.startsWith('--') && a !== val('--max-figures') && a !== val('--category') && a !== val('--short-title') && a !== val('--order') && a !== val('--repo') && a !== val('--project') && a !== val('--orgs'));
const fail = m => { console.error(`ingest: ${m}`); process.exit(1); };

if (!input) fail('usage: node tools/ingest.mjs <arxiv-id|url|file.bib|bibtex-text> --category "<category>"');
const category = val('--category');
const cats = JSON.parse(readFileSync(join(ROOT, 'data/categories.json'), 'utf8'));
if (!category && !flag('--refresh') && !flag('--refresh-figures')) fail(`--category is required. One of: ${cats.map(c => c.name).join(' | ')}`);
if (category && !cats.some(c => c.name === category)) fail(`unknown category "${category}". Known: ${cats.map(c => c.name).join(' | ')}. To add one, use the add-category skill.`);

const text = existsSync(input) ? readFileSync(input, 'utf8') : input;
const arxivId = S.parseArxivId(text);
if (!arxivId) fail('could not find an arXiv id (####.#####) in the input');

const taken = readTakenIds(ROOT);
let existing = null;
for (const f of taken) {
  const rec = JSON.parse(readFileSync(join(ROOT, 'data/papers', `${f}.json`), 'utf8'));
  if (rec.arxivId === arxivId) existing = rec;
}
const refreshing = flag('--refresh') || flag('--refresh-figures');
if (existing && !refreshing) fail(`already in the corpus as "${existing.id}" (use --refresh to re-fetch its text, --refresh-figures for its figures)`);
if (!existing && refreshing) fail(`${arxivId} is not in the corpus yet; drop --refresh / --refresh-figures to add it`);
const maxFigures = val('--max-figures') ? Number(val('--max-figures')) : 4;

// Figures only: leave every other field of the record alone.
if (existing && flag('--refresh-figures') && !flag('--refresh')) {
  const res = await saveFigures({ arxivId, alphaId: existing.paperUrl?.match(/\/abs\/([^/?#]+)/)?.[1] || arxivId, slug: existing.id, max: maxFigures, dryRun: flag('--dry-run') });
  if (!res.images) fail('no qualifying figure found; the record keeps its current images');
  console.log(`${existing.id}: ${res.images.length} figure(s) from ${res.source}`);
  res.images.forEach(im => console.log(`  ${im.src}  ${im.caption ? im.caption.slice(0, 90) : ''}`));
  if (flag('--dry-run')) process.exit(0);
  const out = {};
  for (const k of PAPER_FIELD_ORDER) { const v = k === 'images' ? res.images : existing[k]; if (v !== undefined) out[k] = v; }
  writePaper(ROOT, out);
  console.log('next: node build.mjs');
  process.exit(0);
}
if (existing && !flag('--dry-run')) {
  // bypass the cache so alphaXiv is asked again
  for (const [kind, ext] of [['alphaxiv', 'json'], ['alphaxiv-page', 'html']]) rmSync(join(ROOT, '.cache', kind, `${arxivId}.${ext}`), { force: true });
}

const api = await S.fetchArxivApi(arxivId);
if (!api) fail(`arXiv has no record for ${arxivId}`);
const maxOrder = Math.max(0, ...[...taken].map(f => JSON.parse(readFileSync(join(ROOT, 'data/papers', `${f}.json`), 'utf8')).order));
const orgs = val('--orgs') ? val('--orgs').split(',').map(s => s.trim()).filter(Boolean) : [];
const catalog = {
  title: api.title,
  authors: api.authors,
  dates: { submitted: api.published },
  primaryArxivCategory: api.primaryCategory,
  institutions: orgs,
  codeUrls: val('--repo') ? [val('--repo')] : [],
  projectUrl: val('--project') || undefined,
  abstract: api.summary,
};
// A dry run must not touch the project: figures go to a scratch dir that is thrown away.
const scratch = flag('--dry-run') ? mkdtempSync(join(tmpdir(), 'lc-dry-')) : ROOT;
let rec = await buildRecord({
  root: scratch,
  arxivId,
  catalog,
  category: category || existing?.category,
  order: val('--order') ? Number(val('--order')) : (existing ? existing.order : maxOrder + 1),
  taken,
  idOverride: existing?.id,
  skipFigure: !!existing,   // --refresh never overwrites figures that are already chosen
  maxFigures,
  shortTitleOverride: val('--short-title') || existing?.shortTitle || deriveShortTitle(api.title),
});
if (existing) {
  // keep everything that was curated by hand or by the catalog; only refresh the alphaXiv text (abstract, AI overview) and the BibTeX
  const keep = ['citations', 'tags', 'summary', 'xLikes', 'pdfPages', 'conference', 'repoUrl', 'projectUrl', 'paperUrl', 'arxivUrl', 'images', 'inherits', 'authors', 'authorCount', 'submitted', 'title'];
  for (const k of keep) if (existing[k] !== undefined) rec[k] = existing[k];
  if (existing.orgs?.length) rec.orgs = existing.orgs;
  const ordered = {};
  for (const k of PAPER_FIELD_ORDER) if (rec[k] !== undefined) ordered[k] = rec[k];
  rec = ordered;
}

console.log(JSON.stringify({ ...rec, abstract: rec.abstract.slice(0, 120) + '…', overview: rec.overview ? `${rec.overview.length} chars of markdown` : '(none)', bibtex: '…' }, null, 2));
if (flag('--dry-run')) process.exit(0);
writePaper(ROOT, rec);
execFileSync('node', [join(ROOT, 'tools/derive-lineage.mjs')], { stdio: 'inherit' });
console.log(`\nwrote data/papers/${rec.id}.json${rec.images ? ` and ${rec.images.length} figure(s)` : ' (no real figure found: no images)'}\nnext: node build.mjs`);
if (!rec.overview) console.log('note: alphaXiv has no AI overview for this paper yet; the Overview tab will say so.');
if (!rec.orgs.length) console.log('note: no organizations known. Pass --orgs "A,B" or edit the record.');
