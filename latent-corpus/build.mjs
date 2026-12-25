#!/usr/bin/env node
/**
 * Deterministic build: data/ + src/ (+ assets/) -> dist/latent_corpus.html
 *
 *   node build.mjs              validate, then write dist/
 *   node build.mjs --validate   validate only
 *   node build.mjs --check      fail if dist/ is not exactly what a fresh build produces
 *
 * Determinism rules: no clock, no randomness, no network, no environment reads.
 * Inputs are consumed in a fixed order (CSS/JS by file name, papers by `order`
 * then id, JSON keys in a fixed order), so the same inputs give the same bytes.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { loadCorpus, validateCorpus, sortPapers, PAPER_FIELD_ORDER } from './tools/lib/corpus.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_HTML = 'latent_corpus.html';

let currentRoot = ROOT;
const read = rel => readFileSync(join(currentRoot, rel), 'utf8');
const listFiles = (rel, ext) =>
  readdirSync(join(currentRoot, rel)).filter(f => f.endsWith(ext)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const normalizeEol = s => s.replace(/\r\n/g, '\n').replace(/\s+$/, '') + '\n';

// JSON that is safe to embed inside an inline <script>.
const scriptJson = (value, indent) =>
  JSON.stringify(value, null, indent)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Pure: returns { html, assets: [relative paths], paperCount } or throws with all validation errors. */
export function buildPage(root = ROOT) {
  currentRoot = root;
  const corpus = loadCorpus(root);
  const errors = validateCorpus(root, corpus);
  if (errors.length) throw new Error(`Validation failed (${errors.length}):\n  - ${errors.join('\n  - ')}`);

  const papers = sortPapers(corpus.papers.map(p => p.data)).map(p => {
    const out = {};
    for (const k of PAPER_FIELD_ORDER) if (k in p && k !== 'order') out[k] = p[k];
    return out;
  });
  const dates = papers.map(p => p.submitted).sort();
  const dateMin = dates[0];
  const dateMax = dates[dates.length - 1];

  const categories = corpus.categories.map(c => {
    return { id: c.id, name: c.name, color: c.color };
  });
  const site = {
    title: corpus.site.title,
    defaultPaper: corpus.site.defaultPaper,
  };

  const css = listFiles('src/css', '.css').map(f => normalizeEol(read(`src/css/${f}`))).join('\n');
  const dataPrelude = [
    '/* ===== GENERATED from data/ by build.mjs — do not edit ===== */',
    `const SITE = ${scriptJson(site, 2)};`,
    `const CATEGORIES = ${scriptJson(categories, 2)};`,
    `const PAPERS = [\n${papers.map(p => '  ' + scriptJson(p)).join(',\n')}\n];`,
    '/* ===== END GENERATED ===== */',
  ].join('\n');
  const modules = listFiles('src/js', '.js').map(f => normalizeEol(read(`src/js/${f}`)));
  const js = ["(function () {", "'use strict';", dataPrelude, ...modules, '})();'].join('\n\n');

  const fill = {
    TITLE: escapeHtml(site.title),
    CSS: css.replace(/\s+$/, ''),
    JS: js.replace(/\s+$/, ''),
    PAPER_COUNT: String(papers.length),
  };
  let html = normalizeEol(read('src/template.html'));
  html = html.replace(/\{\{([A-Z_]+)\}\}/g, (m, key) => {
    if (!(key in fill)) throw new Error(`template.html: unknown placeholder ${m}`);
    return fill[key];
  });
  // Paper figures + site assets (logo...) that must sit next to the page in dist/
  const siteDir = join(root, 'assets/site');
  const siteAssets = existsSync(siteDir)
    ? readdirSync(siteDir).filter(f => !f.startsWith('.')).sort().map(f => `assets/site/${f}`)
    : [];
  for (const ref of new Set([...read('src/template.html').matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(m => m[1]))) {
    if (!existsSync(join(root, ref))) throw new Error(`template.html references ${ref}, which does not exist`);
  }
  const assets = [...new Set([...papers.flatMap(p => (p.images || []).map(im => im.src)), ...siteAssets])].sort();
  return { html, assets, paperCount: papers.length, categoryCount: categories.length, dateMin, dateMax };
}

const sha = buf => createHash('sha256').update(buf).digest('hex').slice(0, 16);

function main() {
  const args = new Set(process.argv.slice(2));
  let result;
  try {
    result = buildPage(ROOT);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  const { html, assets, paperCount, categoryCount, dateMin, dateMax } = result;
  const summary = `${paperCount} papers, ${categoryCount} categories, ${dateMin} → ${dateMax}, ${assets.length} images`;

  if (args.has('--validate')) {
    console.log(`valid: ${summary}`);
    return;
  }
  const dist = join(ROOT, 'dist');
  if (args.has('--check')) {
    const problems = [];
    const outPath = join(dist, OUT_HTML);
    if (!existsSync(outPath) || readFileSync(outPath, 'utf8') !== html) problems.push(`dist/${OUT_HTML} is stale`);
    for (const a of assets) {
      const dst = join(dist, a);
      if (!existsSync(dst) || !readFileSync(dst).equals(readFileSync(join(ROOT, a)))) problems.push(`dist/${a} is stale`);
    }
    if (problems.length) {
      console.error(`${problems.join('\n')}\nrun: node build.mjs`);
      process.exit(1);
    }
    console.log(`dist is up to date (${summary})`);
    return;
  }

  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, OUT_HTML), html);
  for (const a of assets) {
    mkdirSync(dirname(join(dist, a)), { recursive: true });
    copyFileSync(join(ROOT, a), join(dist, a));
  }
  console.log(`built dist/${OUT_HTML} — ${summary} — sha256:${sha(html)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
