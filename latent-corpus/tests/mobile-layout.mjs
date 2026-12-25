#!/usr/bin/env node
/**
 * Touch-device layout test: iPhones and iPads emulated as REAL touch devices
 * (mobile viewport + touch => `(pointer: coarse)` and `(hover: none)` match, so the enlarged
 * touch styles are exercised - tests/behavior.mjs runs with a mouse pointer and cannot see them).
 *
 * Checks, per device and orientation:
 *   - the top control bar (Sphere / Helix / Impact / W·Drift / Orbit) never clips or scrolls sideways
 *   - the bottom bar (Parent / Child / + / - / Reset) fits, does not touch the avatar, and its buttons are
 *     evenly sized and evenly spaced
 *   - the figure carousel has no arrow buttons over the pictures
 *   - the expanded figure is ONLY the picture (no panel around it), uses the screen, can be swiped
 *   - the page itself never scrolls sideways
 *
 * Needs Google Chrome (CHROME=/path to override) and a fresh build (node build.mjs). No dependencies:
 * it talks to Chrome over the DevTools protocol using Node's built-in WebSocket.
 *     node tests/mobile-layout.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = join(ROOT, 'dist/latent_corpus.html');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) { console.error(`Chrome not found at ${CHROME} (set CHROME=...)`); process.exit(2); }
if (!existsSync(HTML)) { console.error('dist/latent_corpus.html missing - run: node build.mjs'); process.exit(2); }

// a paper with several figures, taken from the data on disk
const multi = readdirSync(join(ROOT, 'data/papers')).filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(join(ROOT, 'data/papers', f), 'utf8'))).find(p => (p.images || []).length >= 3);

const DEVICES = [
  { name: 'iPhone 17 Pro Max portrait 440x956', w: 440, h: 956, dpr: 3 },
  { name: 'iPhone 16 portrait 393x852', w: 393, h: 852, dpr: 3 },
  { name: 'iPhone SE portrait 375x667', w: 375, h: 667, dpr: 2 },
  { name: 'iPhone 17 Pro Max landscape 956x440', w: 956, h: 440, dpr: 3 },
  { name: 'iPad portrait 820x1180', w: 820, h: 1180, dpr: 2 },
  { name: 'iPad landscape 1180x820', w: 1180, h: 820, dpr: 2 },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const prof = mkdtempSync(join(tmpdir(), 'lc-mobile-'));
const port = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${prof}`, `--remote-debugging-port=${port}`, '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
let ws;
for (let i = 0; i < 80 && !ws; i++) {
  try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const pg = t.find(x => x.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl); } catch { /* not up yet */ }
  if (!ws) await sleep(250);
}
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable'); await send('Runtime.enable');

/* runs INSIDE the page (serialised with toString) */
async function probe(multiId) {
  const lc = window.__lc, d = document, sleep = ms => new Promise(r => setTimeout(r, ms));
  const rc = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
  const out = { vw: innerWidth, vh: innerHeight, coarse: matchMedia('(pointer: coarse)').matches };
  const click = async (sel, ms = 350) => { d.querySelector(sel).click(); await sleep(ms); };

  // ---- 3D view: top bar + bottom bar
  await click('.seg-btn[data-view="neural3d"]', 600);
  const pill = d.querySelector('.hyperplane-pill:not(.hidden)');
  const ps = getComputedStyle(pill);
  out.pill = { overflowX: ps.overflowX, sw: pill.scrollWidth, cw: pill.clientWidth, rect: rc(pill), kids: [...pill.children].map(rc).filter(k => k.w > 0 && k.h > 0) };
  const hud = d.getElementById('bottom-hud');
  out.hud = { rect: rc(hud), kids: [...hud.children].map(c => ({ id: c.id || 'sep', ...rc(c), text: c.textContent.trim() })), sw: hud.scrollWidth, cw: hud.clientWidth };
  out.logo = rc(d.getElementById('site-logo'));
  out.docScroll = { sw: d.documentElement.scrollWidth, cw: d.documentElement.clientWidth };

  // ---- Orbital controls bar too
  await click('.seg-btn[data-view="orbital"]', 600);
  const op = d.querySelector('.hyperplane-pill:not(.hidden)');
  out.orbitalPill = { overflowX: getComputedStyle(op).overflowX, sw: op.scrollWidth, cw: op.clientWidth, kids: [...op.children].map(rc).filter(k => k.w > 0 && k.h > 0), rect: rc(op) };   // hidden elements (the hint text) have no box
  await click('.seg-btn[data-view="neural3d"]', 400);

  // ---- carousel + full-screen viewer
  lc.select(multiId); await sleep(500);
  out.carouselArrows = d.querySelectorAll('#fig-carousel .car-nav, #car-prev, #car-next').length;
  out.carouselDots = d.querySelectorAll('#car-dots .car-dot').length;
  d.getElementById('btn-expand-figure').click(); await sleep(500);
  const fm = d.getElementById('figure-modal');
  const slides = [...d.querySelectorAll('.fv-slide')];
  const img0 = slides[0] && slides[0].querySelector('img');
  for (let i = 0; i < 40 && img0 && !img0.complete; i++) await sleep(100);
  await sleep(150);
  const r0 = img0 ? img0.getBoundingClientRect() : null;
  out.viewer = {
    open: fm.classList.contains('open'),
    slides: slides.length,
    panelChrome: fm.querySelectorAll('.modal-box, .modal-head, .modal-title, .car-nav, .figure-caption').length,
    imgRect: r0 && { w: r0.width, h: r0.height, l: r0.left, r: r0.right, t: r0.top, b: r0.bottom },
    close: rc(d.getElementById('modal-close')),
    count: d.getElementById('fv-count').textContent,
    trackOverflowX: getComputedStyle(d.getElementById('fv-track')).overflowX
  };
  // swipe to the next figure (what a finger does: the track scrolls)
  const tr = d.getElementById('fv-track');
  tr.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'touch', bubbles: true }));
  tr.scrollLeft = tr.clientWidth; await sleep(500);
  out.viewer.afterSwipe = d.getElementById('fv-count').textContent;
  // tapping the dark area around the picture closes it
  const slide = d.querySelector('.fv-slide');
  slide.click(); await sleep(200);
  out.viewer.closedByTap = !fm.classList.contains('open');
  out.docScrollAfter = { sw: d.documentElement.scrollWidth, cw: d.documentElement.clientWidth };
  return JSON.stringify(out);
}

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${detail}`}`); if (!ok) failed++; };
const near = (a, b, t) => Math.abs(a - b) <= t;

for (const dev of DEVICES) {
  await send('Emulation.setDeviceMetricsOverride', { width: dev.w, height: dev.h, deviceScaleFactor: dev.dpr, mobile: true, screenOrientation: dev.w > dev.h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate', { url: `file://${HTML}` });
  await sleep(2200);
  const res = await send('Runtime.evaluate', { expression: `(${probe.toString()})(${JSON.stringify(multi.id)})`, awaitPromise: true, returnByValue: true });
  if (!res.result.result || !res.result.result.value) { check(`${dev.name}: page probe ran`, false, JSON.stringify(res.result).slice(0, 300)); continue; }
  const o = JSON.parse(res.result.result.value);
  const N = s => `${dev.name}: ${s}`;

  check(N('emulated as a touch device ((pointer: coarse))'), o.coarse === true, String(o.coarse));
  check(N('page does not scroll sideways'), o.docScroll.sw <= o.docScroll.cw && o.docScrollAfter.sw <= o.docScrollAfter.cw, JSON.stringify([o.docScroll, o.docScrollAfter]));

  // top bar: no clipping, no sideways scrolling, every control inside the bar and inside the screen
  const p = o.pill;
  check(N('top bar never scrolls sideways (no overflow-x scroller, nothing wider than itself)'), p.overflowX !== 'auto' && p.overflowX !== 'scroll' && p.sw <= p.cw + 1, JSON.stringify({ ox: p.overflowX, sw: p.sw, cw: p.cw }));
  check(N('top bar: every control is fully inside the bar and the screen'), p.kids.every(k => k.l >= p.rect.l - 0.5 && k.r <= p.rect.r + 0.5 && k.l >= 0 && k.r <= o.vw), JSON.stringify(p.kids.map(k => [Math.round(k.l), Math.round(k.r)])) + ' bar ' + Math.round(p.rect.l) + '-' + Math.round(p.rect.r));
  const op = o.orbitalPill;
  check(N('Orbital controls bar: no sideways scroll, nothing clipped'), op.overflowX !== 'auto' && op.overflowX !== 'scroll' && op.sw <= op.cw + 1 && op.kids.every(k => k.r <= op.rect.r + 0.5 && k.l >= op.rect.l - 0.5), JSON.stringify({ ox: op.overflowX, sw: op.sw, cw: op.cw }));

  // bottom bar
  const h = o.hud, btns = h.kids.filter(k => k.id !== 'sep' && k.id !== 'hud-sep');
  const sepIdx = h.kids.findIndex(k => k.id === 'hud-sep' || k.id === 'sep');
  check(N('bottom bar fits on screen and nothing in it is clipped'), h.rect.l >= 0 && h.rect.r <= o.vw && h.sw <= h.cw + 1, JSON.stringify({ l: h.rect.l, r: h.rect.r, sw: h.sw, cw: h.cw }));
  const lg = o.logo, overlapsLogo = !(h.rect.r <= lg.l - 4 || h.rect.l >= lg.r + 4 || h.rect.b <= lg.t || h.rect.t >= lg.b);
  check(N('bottom bar does not touch the avatar'), !overlapsLogo, JSON.stringify({ hud: [h.rect.l, h.rect.r], logo: [lg.l, lg.r] }));
  check(N('bottom bar buttons are all the same height (>= 36px, touch-sized)'), btns.every(b => near(b.h, btns[0].h, 0.5)) && btns[0].h >= 36, JSON.stringify(btns.map(b => b.h)));
  const zoomBtns = btns.filter(b => b.id === 'hud-zoom-in' || b.id === 'hud-zoom-out');
  check(N('+ and - are the same width as each other and no wider than 48px (no wasted space around the glyph)'), zoomBtns.length === 2 && near(zoomBtns[0].w, zoomBtns[1].w, 0.5) && zoomBtns[0].w <= 48, JSON.stringify(zoomBtns.map(b => b.w)));
  // even rhythm: gap between neighbouring buttons the same everywhere (the divider may add a little)
  const gaps = [];
  for (let i = 0; i < h.kids.length - 1; i++) {
    const a = h.kids[i], b = h.kids[i + 1];
    if (a.id === 'hud-sep' || b.id === 'hud-sep' || a.id === 'sep' || b.id === 'sep') continue;
    gaps.push(b.l - a.r);
  }
  check(N('bottom bar: spacing between buttons is even'), gaps.length > 0 && Math.max(...gaps) - Math.min(...gaps) <= 1.5, JSON.stringify(gaps));
  // Parent / Child must not be cramped next to each other while + / - float apart: compare the visual
  // distance between the CENTRES of neighbouring buttons of the same kind
  const byId = Object.fromEntries(btns.map(b => [b.id, b]));
  const c = b => (b.l + b.r) / 2;
  if (byId['hud-parent'] && byId['hud-child'] && byId['hud-zoom-in'] && byId['hud-zoom-out']) {
    const dPC = c(byId['hud-child']) - c(byId['hud-parent']), dZ = c(byId['hud-zoom-out']) - c(byId['hud-zoom-in']);
    check(N('Parent/Child are not cramped compared with +/- (centre distances within 45%)'), Math.min(dPC, dZ) / Math.max(dPC, dZ) >= 0.55, JSON.stringify({ parentChild: Math.round(dPC), plusMinus: Math.round(dZ) }));
  }

  // carousel + viewer
  check(N('figure carousel has no arrow buttons over the pictures (dots + swipe only)'), o.carouselArrows === 0 && o.carouselDots === multi.images.length, JSON.stringify({ arrows: o.carouselArrows, dots: o.carouselDots }));
  const v = o.viewer;
  check(N('expanded figure: full-screen viewer with one slide per figure'), v.open && v.slides === multi.images.length, JSON.stringify({ open: v.open, slides: v.slides }));
  check(N('expanded figure: only the picture - no panel, title bar, caption or arrows around it'), v.panelChrome === 0, String(v.panelChrome));
  const cover = v.imgRect ? Math.max(v.imgRect.w / o.vw, v.imgRect.h / o.vh) : 0;
  check(N('expanded figure uses the screen (fills >= 85% of the width or the height)'), cover >= 0.85, `covers ${(cover * 100).toFixed(0)}%`);
  check(N('expanded figure: picture and close button are fully on screen'), v.imgRect && v.imgRect.l >= 0 && v.imgRect.r <= o.vw && v.imgRect.t >= 0 && v.imgRect.b <= o.vh && v.close.l >= 0 && v.close.r <= o.vw && v.close.t >= 0 && v.close.w >= 40, JSON.stringify({ img: v.imgRect, close: v.close }));
  check(N('expanded figure: swipe moves to the next figure, a tap on the dark area closes it'), v.afterSwipe === `2 / ${multi.images.length}` && v.closedByTap, JSON.stringify({ count: v.count, afterSwipe: v.afterSwipe, closedByTap: v.closedByTap }));
}

ws.close(); chrome.kill();
await sleep(400);
rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(failed ? `\n${failed} check(s) failed` : '\nall touch-layout checks passed');
process.exit(failed ? 1 : 0);
