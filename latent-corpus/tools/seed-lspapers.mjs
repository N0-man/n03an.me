#!/usr/bin/env node
/**
 * One-time bulk seed: tools/seed/lspapers-catalog.json (the 100-paper reading
 * list, with arXiv ids/dates/institutions/venues) -> data/papers/*.json,
 * enriched from alphaXiv (verbatim abstract + AI overview) and arXiv (figure).
 *
 *   node tools/seed-lspapers.mjs [--limit N] [--only 2603.28052,...] [--keep-existing]
 *
 * Re-running overwrites data/papers/* and assets/papers/* unless --keep-existing.
 * Lineage (`inherits`) is derived afterwards by tools/derive-lineage.mjs.
 */
import { readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildRecord, writePaper } from './lib/record.mjs';
import { ROOT } from './lib/sources.mjs';

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const val = n => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const catalog = JSON.parse(readFileSync(join(ROOT, 'tools/seed/lspapers-catalog.json'), 'utf8')).papers;
const shortTitles = JSON.parse(readFileSync(join(ROOT, 'tools/seed/short-titles.json'), 'utf8'));

let todo = catalog;
if (val('--only')) {
  const only = new Set(val('--only').split(','));
  todo = todo.filter(c => only.has(c.id));
}
if (val('--limit')) todo = todo.slice(0, Number(val('--limit')));

if (!flag('--keep-existing')) {
  rmSync(join(ROOT, 'data/papers'), { recursive: true, force: true });
  rmSync(join(ROOT, 'assets/papers'), { recursive: true, force: true });
}
mkdirSync(join(ROOT, 'data/papers'), { recursive: true });

// Ids are assigned sequentially, before any network call, so they never depend on timing.
import { deriveShortTitle, uniqueId } from './lib/record.mjs';
const taken = new Set();
const reserved = todo.map(c => {
  const short = shortTitles[c.id] || deriveShortTitle(c.title);
  const id = uniqueId(short, taken, c.id);
  taken.add(id);
  return { c, short, id };
});
if (flag('--list-titles')) {
  for (const r of reserved) console.log(`${String(r.c.rank).padStart(3)}  ${r.c.id.padEnd(12)} ${r.short.padEnd(28)} ${r.short.length > 24 ? '<< long' : ''}`);
  process.exit(0);
}

const CONCURRENCY = 4;
const results = new Array(reserved.length);
const problems = [];
let next = 0;
let done = 0;

async function worker() {
  while (next < reserved.length) {
    const i = next++;
    const { c, short, id } = reserved[i];
    try {
      const rec = await buildRecord({
        arxivId: c.id,
        catalog: c,
        category: c.category,
        order: c.rank,
        idOverride: id,
        shortTitleOverride: short,
        maxFigures: val('--max-figures') ? Number(val('--max-figures')) : 4,
      });
      writePaper(ROOT, rec);
      results[i] = rec;
      if (!rec.images) problems.push(`${c.rank} ${c.id}: no figure found`);
      if (!rec.overview) problems.push(`${c.rank} ${c.id}: no alphaXiv AI overview`);
      if (!rec.orgs.length) problems.push(`${c.rank} ${c.id}: no organizations found`);
    } catch (err) {
      problems.push(`${c.rank} ${c.id}: FAILED ${err.message}`);
    }
    done++;
    if (done % 10 === 0 || done === reserved.length) console.log(`  ${done}/${reserved.length}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const ok = results.filter(Boolean);
console.log(`\nseeded ${ok.length}/${reserved.length} papers; ${ok.filter(r => r.images).length} with figures, ${ok.filter(r => r.overview).length} with AI overview`);
if (problems.length) console.log(`\nNotes (${problems.length}):\n  ${problems.join('\n  ')}`);
if (existsSync(join(ROOT, '.cache'))) console.log('\n(cache in .cache/ is reused by tools/derive-lineage.mjs)');
