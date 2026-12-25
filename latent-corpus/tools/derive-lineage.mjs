#!/usr/bin/env node
/**
 * Derive each paper's `inherits` (the lineage edges) from evidence, not guesses:
 *
 *   paper A inherits paper B  <=>  A cites B  AND  B was submitted before A
 *
 * "A cites B" means B's arXiv id or full title appears in A's reference list
 * (arXiv HTML), in A's alphaXiv AI overview, or in alphaXiv's list of relevant
 * citations. Papers are ordered by (submitted, order) so the graph is acyclic.
 *
 *   node tools/derive-lineage.mjs                 recompute all papers
 *   node tools/derive-lineage.mjs --only meta-harness,mamba-3
 *   node tools/derive-lineage.mjs --dry-run       print, don't write
 *
 * Reads .cache/ (filled by the ingest tools); fetches nothing for papers whose
 * sources are already cached.
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as S from './lib/sources.mjs';
import { PAPER_FIELD_ORDER } from './lib/corpus.mjs';

const ROOT = S.ROOT;
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;

const dir = join(ROOT, 'data/papers');
const papers = readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const key = p => `${p.submitted}#${String(p.order).padStart(5, '0')}`;

const hasId = (text, arxivId) => /^\d{4}\.\d{4,5}$/.test(arxivId) && new RegExp(`(?<![0-9.])${arxivId.replace('.', '\\.')}(?![0-9])`).test(text);
const titleKeys = p => {
  const full = S.normTitle(p.title);
  const keys = new Set([full]);
  const pre = S.normTitle(p.title.split(/[:：]/)[0]);
  if (pre !== full && pre.length >= 18) keys.add(pre); // e.g. "the llama 3 herd of models"
  return [...keys].filter(k => k.length >= 14);
};
const byId = new Map(papers.map(p => [p.id, p]));

let edges = 0;
let changed = 0;
const evidence = [];
for (const p of papers) {
  if (only && !only.has(p.id)) continue;
  const ax = await S.fetchAlphaxiv(p.arxivId);
  const { html } = await S.fetchArxivHtml(p.arxivId);
  const citedTitles = (ax.overview?.citations || []).map(c => `${c.title || ''} ${c.fullCitation || ''}`).join(' \n ');
  const haystackRaw = [S.extractBibliographyText(html), ax.overview?.overview || '', citedTitles].join('\n');
  const haystack = S.normTitle(haystackRaw);

  const parents = [];
  for (const q of papers) {
    if (q.id === p.id || key(q) >= key(p)) continue; // must be strictly earlier => acyclic
    const hit = hasId(haystackRaw, q.arxivId) || titleKeys(q).some(k => haystack.includes(k));
    if (hit) parents.push(q);
  }
  parents.sort((a, b) => a.order - b.order);
  const next = parents.map(q => q.id);
  edges += next.length;
  if (JSON.stringify(next) !== JSON.stringify(p.inherits)) changed++;
  evidence.push(`${p.shortTitle} <- ${parents.map(q => q.shortTitle).join(', ') || '(none)'}`);
  p.inherits = next;
  if (!dry) {
    const out = {};
    for (const k of PAPER_FIELD_ORDER) if (p[k] !== undefined) out[k] = p[k];
    writeFileSync(join(dir, `${p.id}.json`), JSON.stringify(out, null, 2) + '\n');
  }
}

const children = new Map();
for (const p of papers) for (const pid of p.inherits) children.set(pid, (children.get(pid) || 0) + 1);
const isolated = papers.filter(p => p.inherits.length === 0 && !children.get(p.id));
console.log(`${edges} lineage edges across ${papers.length} papers (${changed} papers changed${dry ? ', dry run' : ''}).`);
console.log(`${isolated.length} papers have no links in the corpus (they stand alone): ${isolated.map(p => p.shortTitle).join(', ')}`);
if (dry || args.includes('--verbose')) console.log('\n' + evidence.join('\n'));
void byId;
