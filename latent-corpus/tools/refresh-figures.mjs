#!/usr/bin/env node
/**
 * Re-collect every paper's main figures (up to --max, default 4) and rewrite ONLY the
 * `images` field of each record. Selection rules: see saveFigures() in tools/lib/record.mjs.
 *
 *   node tools/refresh-figures.mjs                 all papers
 *   node tools/refresh-figures.mjs --only mamba-3,kimi-k3
 *   node tools/refresh-figures.mjs --max 3         keep at most 3 figures per paper
 *   node tools/refresh-figures.mjs --dry-run       report only; touches neither data/ nor assets/
 *
 * Deterministic: downloads are cached in .cache/img/, files are named <id>-1.<ext>, <id>-2.<ext>...
 * A paper for which no qualifying figure is found keeps whatever images it already has.
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { saveFigures } from './lib/record.mjs';
import { PAPER_FIELD_ORDER } from './lib/corpus.mjs';
import { ROOT } from './lib/sources.mjs';

const args = process.argv.slice(2);
const val = n => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const dry = args.includes('--dry-run');
const max = val('--max') ? Number(val('--max')) : 4;
const only = val('--only') ? new Set(val('--only').split(',')) : null;

const dir = join(ROOT, 'data/papers');
const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort();
const hist = new Map();
let totalBytes = 0;
const empty = [];
const CONCURRENCY = 3;
let next = 0;

async function worker() {
  while (next < files.length) {
    const f = files[next++];
    const rec = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (only && !only.has(rec.id)) continue;
    let res;
    try {
      res = await saveFigures({ arxivId: rec.arxivId, alphaId: alphaIdOf(rec), slug: rec.id, max, dryRun: dry });
    } catch (e) {
      console.log(`${rec.id}: FAILED ${e.message}`);
      continue;
    }
    if (!res.images) {
      empty.push(rec.id);
      console.log(`${rec.id}: no qualifying figure found${rec.images ? ' (keeping the existing images)' : ''}`);
      continue;
    }
    hist.set(res.images.length, (hist.get(res.images.length) || 0) + 1);
    totalBytes += res.bytes;
    console.log(`${rec.id}: ${res.images.length} image(s), ${res.source}, ${Math.round(res.bytes / 1024)} KB`);
    if (!dry) {
      rec.images = res.images;
      const out = {};
      for (const k of PAPER_FIELD_ORDER) if (rec[k] !== undefined) out[k] = rec[k];
      writeFileSync(join(dir, f), JSON.stringify(out, null, 2) + '\n');
    }
  }
}
// some non-arXiv items live on alphaXiv under their own id (taken from the paper URL)
function alphaIdOf(rec) {
  return rec.paperUrl?.match(/\/abs\/([^/?#]+)/)?.[1] || rec.arxivId;
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const h = [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([n, c]) => `${n} image(s): ${c}`).join(', ');
console.log(`\n${dry ? '(dry run) ' : ''}papers by figure count -> ${h || 'none'}; ${empty.length} with none${empty.length ? ` (${empty.join(', ')})` : ''}; ${(totalBytes / 1048576).toFixed(1)} MB`);
