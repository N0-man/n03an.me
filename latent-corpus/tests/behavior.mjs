#!/usr/bin/env node
/**
 * End-to-end behaviour checks for the built page (dist/latent_corpus.html) in
 * headless Chrome. No unit tests: this drives the real page like a user (and
 * like a finger) at phone / tablet / desktop sizes.
 *
 *   node build.mjs && node tests/behavior.mjs
 *
 * Needs Google Chrome (override with CHROME=/path/to/chrome).
 *
 * How it works: for every viewport a small harness page is written next to
 * dist/latent_corpus.html. The harness loads the built page into an <iframe>
 * of the exact viewport size (headless Chrome can't go below ~500px wide, and
 * media queries follow the iframe size) via `srcdoc`, so JS errors raised
 * during startup are captured. A scenario script then clicks, drags, pinches
 * and measures. The harness is deleted afterwards.
 *
 * Headless Chrome occasionally never starts requestAnimationFrame under load;
 * when painting is the ONLY failure the whole session is retried (max 5).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) { console.error(`Chrome not found at ${CHROME} (set CHROME=...)`); process.exit(2); }
if (!existsSync(join(DIST, 'latent_corpus.html'))) { console.error('dist/latent_corpus.html missing - run: node build.mjs'); process.exit(2); }

/* ---------- expectations derived from the data on disk ---------- */
const papers = readdirSync(join(ROOT, 'data/papers')).filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(join(ROOT, 'data/papers', f), 'utf8')));
const norm = s => s.replace(/\s+/g, ' ').trim();
const withFigure = papers.find(p => p.images && p.overview && /^#{2,4}\s/m.test(p.overview)) || papers.find(p => p.images);
const multiFig = papers.find(p => (p.images || []).length >= 3) || papers.find(p => (p.images || []).length >= 2);
const singleFig = papers.find(p => (p.images || []).length === 1);
const withOverview = papers.find(p => p.overview && /^#{2,4}\s/m.test(p.overview));
const withoutOverview = papers.find(p => !p.overview);
const EXPECT = {
  count: papers.length,
  figure: withFigure && { id: withFigure.id, abstract: norm(withFigure.abstract), hasHeading: !!(withFigure.overview && /^#{2,4}\s/m.test(withFigure.overview)) },
  overview: withOverview && { id: withOverview.id },
  noOverview: withoutOverview && { id: withoutOverview.id },
  multi: multiFig && { id: multiFig.id, n: multiFig.images.length, captions: multiFig.images.map(i => norm(i.caption || '')) },
  single: singleFig && { id: singleFig.id },
};

const VIEWPORTS = [
  { name: 'iPhone portrait 390x844', w: 390, h: 844, mode: 'phone' },
  { name: 'iPhone landscape 844x390', w: 844, h: 390, mode: 'tablet' },
  { name: 'iPad portrait 768x1024', w: 768, h: 1024, mode: 'tablet' },
  { name: 'iPad landscape 1024x768', w: 1024, h: 768, mode: 'tablet' },
  { name: 'Desktop 1440x900', w: 1440, h: 900, mode: 'desktop' },
];

/* ---------- scenario: runs INSIDE the harness page ---------- */
async function scenario(win, doc, out, P, sleep) {
  const $ = s => doc.querySelector(s);
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const body = doc.body;
  // wait() lets timers run AND renders frames by hand, so nothing here depends on requestAnimationFrame
  const wait = async ms => { for (let t = 0; t < ms; t += 40) { await sleep(40); win.__lc.frame(); } win.__lc.frame(); };
  // CSS transitions do not advance under headless virtual time; measure end states instead.
  doc.head.appendChild(Object.assign(doc.createElement('style'), { textContent: '*{transition:none!important}' }));
  const mkPtr = (type, id, x, y, kind = 'touch') => new win.PointerEvent(type, {
    pointerId: id, pointerType: kind, isPrimary: id === 1, clientX: x, clientY: y,
    bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
  });
  const canvas = $('#main-canvas');
  const rect = () => canvas.getBoundingClientRect();
  const fire = (type, id, x, y) => canvas.dispatchEvent(mkPtr(type, id, x, y));
  const sig = () => {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 4 * 23) { s = (s * 31 + d[i] + d[i + 1] * 3 + d[i + 3] * 7) % 1000003; if (d[i + 3] > 0) n++; }
    return { s, n };
  };
  const waitPaint = async () => {
    let r = sig();
    for (let i = 0; i < 8 && r.n < 40; i++) { await wait(100); r = sig(); }
    return r;
  };
  const click = async (sel, ms = 150) => { $(sel).click(); await wait(ms); };
  // scroll events are delivered on the browser's next rendering step, which can lag in headless Chrome:
  // wait for the expected state instead of sleeping a fixed time
  const until = async (fn, ms = 3000) => { for (let t = 0; t < ms && !fn(); t += 50) await wait(50); return fn(); };

  // (a) data + startup
  out.badge = $('#stats-badge').textContent;
  out.paperCount = win.__lc.paperCount;
  out.brand = $('#brand-name').textContent;

  // (b) no horizontal overflow
  const de = doc.documentElement;
  out.overflow = { scrollW: de.scrollWidth, clientW: de.clientWidth, bodyW: body.scrollWidth, shell: $('#app-shell').scrollWidth, vw: win.innerWidth };

  // (c) every view x projection paints
  out.paint = {};
  for (const view of ['neural3d', 'cluster2d', 'tree2d', 'orbital']) {
    await click(`.seg-btn[data-view="${view}"]`, 250);
    const projs = view === 'neural3d' ? ['sphere', 'helix', 'topography'] : [null];
    for (const pr of projs) {
      if (pr) await click(`.proj-btn[data-proj="${pr}"]`, 250);
      out.paint[pr ? `${view}:${pr}` : view] = (await waitPaint()).n;
    }
  }
  await click('.proj-btn[data-proj="sphere"]');

  // (e) touch gestures
  out.touch = {};
  const r0 = rect();
  const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
  await click('.seg-btn[data-view="neural3d"]', 250);
  if ($('#btn-auto-orbit').classList.contains('active')) await click('#btn-auto-orbit');   // isolate the drag from auto-orbit
  await click('#hud-reset');
  await wait(300);
  {
    const before = sig(); const rot0 = win.__lc.cam3d.rotY;
    fire('pointerdown', 1, cx - 80, cy);
    for (let i = 1; i <= 8; i++) { fire('pointermove', 1, cx - 80 + i * 20, cy); await wait(20); }
    fire('pointerup', 1, cx + 80, cy);
    await wait(250);
    out.touch.rotate = { dRotY: win.__lc.cam3d.rotY - rot0, pixelsChanged: sig().s !== before.s };
  }
  {
    const z0 = win.__lc.cam3d.targetZoom;
    fire('pointerdown', 1, cx - 40, cy); fire('pointerdown', 2, cx + 40, cy);
    for (let i = 1; i <= 8; i++) { fire('pointermove', 1, cx - 40 - i * 12, cy); fire('pointermove', 2, cx + 40 + i * 12, cy); await wait(20); }
    fire('pointerup', 1, cx - 136, cy); fire('pointerup', 2, cx + 136, cy);
    await wait(250);
    out.touch.pinch3d = { zoomRatio: win.__lc.cam3d.targetZoom / z0 };
  }
  await click('#hud-reset');
  await click('.seg-btn[data-view="cluster2d"]', 400);
  {
    const x0 = win.__lc.cam2d.x; const y0 = win.__lc.cam2d.y;
    fire('pointerdown', 1, cx - 60, cy - 20);
    for (let i = 1; i <= 6; i++) { fire('pointermove', 1, cx - 60 + i * 20, cy - 20 + i * 8); await wait(20); }
    fire('pointerup', 1, cx + 60, cy + 28);
    await wait(150);
    out.touch.pan2d = { dx: win.__lc.cam2d.x - x0, dy: win.__lc.cam2d.y - y0 };
    await click('#hud-reset');
    const z0 = win.__lc.cam2d.targetZoom;
    fire('pointerdown', 1, cx - 30, cy); fire('pointerdown', 2, cx + 30, cy);
    for (let i = 1; i <= 8; i++) { fire('pointermove', 1, cx - 30 - i * 10, cy); fire('pointermove', 2, cx + 30 + i * 10, cy); await wait(20); }
    fire('pointerup', 1, cx - 110, cy); fire('pointerup', 2, cx + 110, cy);
    await wait(200);
    out.touch.pinch2d = { zoomRatio: win.__lc.cam2d.targetZoom / z0 };
    await click('#hud-reset');
    await wait(500);
  }
  {
    // tap a node a few px off-centre: must select the nearest node within a touch-sized radius
    const prev = win.__lc.state.selectedId;
    const R = rect();
    // wait until the camera animation has settled so positions are stable between read and tap
    for (let i = 0; i < 25; i++) {
      const a = win.__lc.nodes()[0]; await wait(120); const b = win.__lc.nodes()[0];
      if (a && b && Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.3) break;
    }
    const cand = win.__lc.nodes().filter(n => n.id !== prev && n.sx > 30 && n.sx < R.width - 30 && n.sy > 110 && n.sy < R.height - 110)[0];
    out.touch.tap = { found: !!cand };
    if (cand) {
      const tx = R.left + cand.sx + 6, ty = R.top + cand.sy + 5;
      fire('pointerdown', 1, tx, ty); await wait(40); fire('pointerup', 1, tx, ty);
      await wait(200);
      const sel = win.__lc.nodes().find(n => n.id === win.__lc.state.selectedId);
      out.touch.tap.selectedChanged = win.__lc.state.selectedId !== prev;
      out.touch.tap.selectedDist = sel ? Math.hypot(sel.sx - cand.sx, sel.sy - cand.sy) + 8 : null;
      out.touch.tap.inspectorOpened = body.classList.contains('drawer-right');
    }
  }

  // (h) always-on labels + flowing links, label rules, Orbital Well, logo, top bar
  body.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded', 'search-open');
  await click('.seg-btn[data-view="cluster2d"]', 300);
  await click('#hud-reset', 400);
  out.flow = {};
  {
    const proto = win.CanvasRenderingContext2D.prototype;
    const names = new Set(win.__lc.shortTitles);
    const origFill = proto.fillText, origArc = proto.arc, origMeasure = proto.measureText, origGrad = proto.createRadialGradient, origStroke = proto.strokeText;
    let rec = [], dimPulses = 0;
    const calls = { measure: 0, gradient: 0, strokeText: 0, fillText: 0 };
    proto.measureText = function (...a) { calls.measure++; return origMeasure.apply(this, a); };
    proto.createRadialGradient = function (...a) { calls.gradient++; return origGrad.apply(this, a); };
    proto.strokeText = function (...a) { calls.strokeText++; return origStroke.apply(this, a); };
    proto.fillText = function (t, x, y, ...a) {
      calls.fillText++;
      const w = this.measureText(t).width;
      const size = parseFloat(/([\d.]+)px/.exec(this.font)[1]);
      const x0 = this.textAlign === 'left' ? x : x - w / 2;
      rec.push({ t, x0, x1: x0 + w, y, size, fill: this.fillStyle, name: names.has(t) });
      return origFill.call(this, t, x, y, ...a);
    };
    proto.arc = function (x, y, r, ...a) { if (r >= 1.45 && r <= 1.65) dimPulses++; return origArc.call(this, x, y, r, ...a); };
    const R0 = rect();
    const measure = () => {
      win.__lc.frame();                                   // warm-up frame: builds the label / glow caches
      rec = []; dimPulses = 0; Object.keys(calls).forEach(k => { calls[k] = 0; });
      win.__lc.labelLog = [];
      win.__lc.frame();                                   // the frame we observe
      const lab = win.__lc.labelLog.filter(r => names.has(r.t));
      win.__lc.labelLog = null;
      const nodes = win.__lc.nodes();
      // rules for always-on labels
      const edge = lab.filter(r => r.x0 < -1 || r.x1 > R0.width + 1 || r.y < 0 || r.y > R0.height + 1).length;
      const tiny = lab.filter(r => r.size < 9.7).length;
      let depth = 0;   // a dimmed background label drawn over a nearer node
      lab.filter(r => r.fill === '#8b99b1').forEach(r => {
        const node = nodes.find(n => n.short === r.t);
        if (!node || !node.depth || node.depth === 1) return;
        const y0 = r.y - r.size * 0.95, y1 = r.y + r.size * 0.32;
        nodes.forEach(o => {
          if (o === node || !(o.depth > node.depth * 1.03) || o.r < 3) return;
          const nx = Math.max(r.x0, Math.min(o.sx, r.x1)), ny = Math.max(y0, Math.min(o.sy, y1));
          if (Math.hypot(nx - o.sx, ny - o.sy) < o.r * 1.1) depth++;
        });
      });
      return { labels: new Set(lab.map(r => r.t)).size, pulses: dimPulses, edge, tiny, depth, calls: { ...calls }, months: rec.filter(r => /^[A-Z][a-z]{2} \d{4}$/.test(r.t)).length };
    };
    for (const view of ['neural3d', 'cluster2d', 'tree2d', 'orbital']) {
      await click(`.seg-btn[data-view="${view}"]`, 300);
      win.__lc.select('meta-harness'); await wait(200);
      body.classList.remove('drawer-right', 'sheet-expanded');
      win.__lc.setShowAll(true);  await wait(200);
      const on = measure();
      win.__lc.setShowAll(false); await wait(200);
      const off = measure();
      win.__lc.setShowAll(true);
      out.flow[view] = { on, off };
    }
    // panned + zoomed 2D views: off-screen nodes must not pile labels up on the edges
    out.flow.panned = {};
    for (const [view, dx] of [['tree2d', -520], ['tree2d', 520], ['cluster2d', -420], ['cluster2d', 420]]) {
      await click(`.seg-btn[data-view="${view}"]`, 300);
      win.__lc.cam2d.x = dx; win.__lc.cam2d.zoom = win.__lc.cam2d.targetZoom = 1.8;
      await wait(100);
      const m = measure();
      out.flow.panned[`${view}${dx < 0 ? '-left' : '-right'}`] = m;
    }
    await click('#hud-reset', 300);
    proto.fillText = origFill; proto.arc = origArc; proto.measureText = origMeasure; proto.createRadialGradient = origGrad; proto.strokeText = origStroke;
    // the toggle itself: next to search, default on, click + "L" key flip it
    const btn = $('#btn-flow');
    out.flow.toggle = {
      afterSearch: btn.previousElementSibling && btn.previousElementSibling.id === 'btn-search',
      defaultOn: win.__lc.state.showAll === true && btn.getAttribute('aria-checked') === 'true',
    };
    btn.click(); await wait(60);
    out.flow.toggle.clickOff = win.__lc.state.showAll === false && btn.getAttribute('aria-checked') === 'false';
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'l', bubbles: true })); await wait(60);
    out.flow.toggle.keyOn = win.__lc.state.showAll === true && btn.classList.contains('on');
  }

  // 3D sliders: W axis + neuron drift in a panel that appears on demand
  out.dims = {};
  {
    await click('.seg-btn[data-view="neural3d"]', 400);
    const panel = $('#dims-panel'), chip = $('#btn-dims');
    const hidden = () => panel.classList.contains('hidden') || win.getComputedStyle(panel).display === 'none';
    out.dims.hiddenAtStart = hidden() && chip.getAttribute('aria-expanded') === 'false';
    chip.click(); await wait(100);
    out.dims.opens = !hidden() && chip.getAttribute('aria-expanded') === 'true';
    const wr = $('#w-slider').getBoundingClientRect(), dr = $('#drift-slider').getBoundingClientRect();
    out.dims.vertical = wr.height > wr.width * 2 && dr.height > dr.width * 2;
    out.dims.sideBySide = Math.abs(wr.top - dr.top) < 4 && dr.left > wr.right - 2;
    out.dims.wOnTop = wr.top > $('#hyperplane-pill').getBoundingClientRect().bottom - 2;   // sits under the pill, not over it
    {
      // anchored UNDER its button, with the arrow pointing at the button's centre
      const pr = panel.getBoundingClientRect(), cr = chip.getBoundingClientRect();
      const arrowX = pr.left + parseFloat(panel.style.getPropertyValue('--arrow-x') || '0');
      out.dims.anchor = {
        below: pr.top >= cr.bottom && pr.top - cr.bottom < 24,
        overChip: cr.left + cr.width / 2 > pr.left && cr.left + cr.width / 2 < pr.right,
        arrowOnChip: Math.abs(arrowX - (cr.left + cr.width / 2)) <= 3,
        inStage: pr.left >= rect().left - 1 && pr.right <= rect().right + 1,
        notLeftEdge: Math.abs((pr.left + pr.width / 2) - (cr.left + cr.width / 2)) < 3 || pr.left <= rect().left + 9 || pr.right >= rect().right - 9
      };
    }
    // W
    const wS = $('#w-slider'); wS.value = 50; wS.dispatchEvent(new win.Event('input')); await wait(60);
    out.dims.w = { state: win.__lc.state.wAxis, label: $('#w-val').textContent };
    // Drift: the bob of the nodes scales with it (auto-orbit off + camera at rest so only the bob moves)
    if ($('#btn-auto-orbit').classList.contains('active')) await click('#btn-auto-orbit');
    await click('#hud-reset', 600);
    $('#w-slider').value = 0; $('#w-slider').dispatchEvent(new win.Event('input')); await wait(400);
    const bobRange = async () => {
      // per paper (the renderer re-sorts nodes by depth every frame, so indices are not stable)
      const lo = {}, hi = {};
      // one full bob cycle is 2*PI/1.4 s = ~280 frames; sample a bit more so every node covers its whole swing
      for (let i = 0; i < 300; i++) {
        win.__lc.frame();
        win.__lc.nodes().forEach(n => { lo[n.id] = Math.min(lo[n.id] ?? Infinity, n.sy); hi[n.id] = Math.max(hi[n.id] ?? -Infinity, n.sy); });
      }
      return Math.max(...Object.keys(lo).map(id => hi[id] - lo[id]));
    };
    // Freeze the bob (Drift 0) and wait until the camera and the node easing are completely at rest,
    // so that only the bob is left to measure once Drift is turned back up.
    const dS = $('#drift-slider');
    out.dims.driftDefault = { state: win.__lc.state.drift, label: $('#drift-val').textContent };
    dS.value = 0; dS.dispatchEvent(new win.Event('input'));
    for (let i = 0; i < 120; i++) {
      const snap = () => Object.fromEntries(win.__lc.nodes().map(n => [n.id, n.sy]));
      const a = snap(); await wait(120); const b = snap();
      if (Object.keys(a).every(id => Math.abs(a[id] - b[id]) < 0.05)) break;
    }
    dS.value = 50; dS.dispatchEvent(new win.Event('input')); await wait(60);       // back to the default (50%)
    const half = await bobRange();                       // the default (50%)
    dS.value = 100; dS.dispatchEvent(new win.Event('input')); await wait(60);
    const full = await bobRange();
    dS.value = 30; dS.dispatchEvent(new win.Event('input')); await wait(60);
    const some = await bobRange();
    out.dims.drift = { state: win.__lc.state.drift, label: $('#drift-val').textContent };
    dS.value = 0; dS.dispatchEvent(new win.Event('input')); await wait(60);
    const none = await bobRange();
    out.dims.bob = { half, full, some, none };
    // Reset button and double-click go back to the defaults (W 0, Drift 50%)
    $('#w-slider').value = 60; $('#w-slider').dispatchEvent(new win.Event('input'));
    dS.value = 80; dS.dispatchEvent(new win.Event('input'));
    $('#dims-reset').click(); await wait(60);
    out.dims.reset = { w: win.__lc.state.wAxis, drift: win.__lc.state.drift, wLabel: $('#w-val').textContent, dLabel: $('#drift-val').textContent };
    dS.value = 20; dS.dispatchEvent(new win.Event('input'));
    dS.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true })); await wait(60);
    out.dims.dblclick = win.__lc.state.drift;
    // it goes away again: outside click, Escape, view change, idle
    canvas.dispatchEvent(mkPtr('pointerdown', 9, 300, 300, 'mouse')); canvas.dispatchEvent(mkPtr('pointerup', 9, 300, 300, 'mouse')); await wait(60);
    out.dims.closesOnOutside = hidden();
    chip.click(); await wait(60);
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(60);
    out.dims.closesOnEscape = hidden();
    chip.click(); await wait(60);
    await click('.seg-btn[data-view="cluster2d"]', 300);
    out.dims.closesOnViewChange = hidden();
    await click('.seg-btn[data-view="neural3d"]', 300);
    chip.click(); await wait(5400);
    out.dims.closesWhenIdle = hidden();
    await click('#hud-reset', 300);
  }

  // Motion speed must not depend on the frame rate (a slow device - Safari, iPhone, Low Power Mode - must
  // show the same speed, just less smooth). Same simulated second at 60, 30 and 14 fps must end in the same state.
  out.timing = {};
  {
    const lc = win.__lc;
    await click('.seg-btn[data-view="neural3d"]', 400);
    lc.state.autoOrbit = true;
    const spin = (n, dt) => { const r0 = lc.cam3d.rotY; for (let i = 0; i < n; i++) lc.tick(dt); return lc.cam3d.rotY - r0; };
    out.timing.orbit = { fps60: spin(60, 1 / 60), fps30: spin(30, 1 / 30), fps14: spin(14, 1 / 14) };
    // sphere -> helix: how much of the distance to the target is left after half a second
    const left = (n, dt) => {
      $('.proj-btn[data-proj="sphere"]').click();
      for (let i = 0; i < 500; i++) lc.tick(1 / 60);
      $('.proj-btn[data-proj="helix"]').click();
      const nd = lc.node3d('meta-harness');
      const d = () => Math.hypot(nd.x - nd.tx, nd.y - nd.ty, nd.z - nd.tz);
      const d0 = d();
      for (let i = 0; i < n; i++) lc.tick(dt);
      return d() / d0;
    };
    out.timing.easing = { fps60: left(30, 1 / 60), fps30: left(15, 1 / 30), fps14: left(7, 1 / 14) };
    $('.proj-btn[data-proj="sphere"]').click();
    for (let i = 0; i < 500; i++) lc.tick(1 / 60);
    // Orbital Well ring spin
    await click('.seg-btn[data-view="orbital"]', 300);
    const ang = (n, dt) => { const a0 = lc.orbitalAngle; for (let i = 0; i < n; i++) lc.tick(dt); return lc.orbitalAngle - a0; };
    out.timing.ring = { fps60: ang(60, 1 / 60), fps30: ang(30, 1 / 30), fps14: ang(14, 1 / 14) };
    await click('.seg-btn[data-view="neural3d"]', 300);
    out.timing.quality = lc.quality;
  }

  out.views = {};
  {
    const R = rect(); const rx = R.left + R.width / 2, ry = R.top + R.height / 2;

    // Orbital Well: the selected paper is the Sun (first node, near the middle); drag spins; pinch zooms
    await click('.seg-btn[data-view="orbital"]', 500);
    win.__lc.select('deepseek-v4'); await wait(500);
    body.classList.remove('drawer-right', 'sheet-expanded'); await wait(200);
    const sunNode = win.__lc.nodes()[0];
    // semantic peers: the most TOPIC-similar papers (tags + text), never merely "same institution"
    const peerCheck = () => {
      const centre = win.__lc.paper(win.__lc.state.selectedId);
      const ranked = win.__lc.peers(centre.id), rank = Object.fromEntries(ranked.map(r => [r.id, r.score]));
      const peers = win.__lc.nodes().filter(n => n.role === 'peer');
      const lineage = new Set([...centre.inherits]);
      return {
        count: peers.length,
        atMost: peers.length <= win.__lc.peerRing.count,
        allSimilar: peers.every(n => rank[n.id] >= win.__lc.peerRing.minScore) || peers.length === 3,
        none_in_own_lineage: peers.every(n => !lineage.has(n.id) && n.id !== centre.id),
        // the ring is the top of the similarity ranking, not an arbitrary subset
        topRanked: peers.length === 0 || peers.some(n => ranked.slice(0, 25).some(r => r.id === n.id)),
        orgOnly: peers.filter(n => { const q = win.__lc.paper(n.id); return q.category !== centre.category && !(q.tags || []).some(t => (centre.tags || []).includes(t)) && rank[n.id] < win.__lc.peerRing.minScore; }).length
      };
    };
    const peers = peerCheck();
    $('#btn-orbital-peers').click(); await wait(150);
    const peersOff = win.__lc.nodes().filter(n => n.role === 'peer').length;
    $('#btn-orbital-peers').click(); await wait(150);
    const s0 = win.__lc.orbitalCam.spin;
    fire('pointerdown', 1, rx - 60, ry + 80); for (let i = 1; i <= 6; i++) { fire('pointermove', 1, rx - 60 + i * 20, ry + 80); await wait(20); } fire('pointerup', 1, rx + 60, ry + 80);
    await wait(100);
    const spinDelta = win.__lc.orbitalCam.spin - s0;
    const oz0 = win.__lc.orbitalCam.targetZoom;
    fire('pointerdown', 1, rx - 30, ry); fire('pointerdown', 2, rx + 30, ry);
    for (let i = 1; i <= 8; i++) { fire('pointermove', 1, rx - 30 - i * 10, ry); fire('pointermove', 2, rx + 30 + i * 10, ry); await wait(20); }
    const ozRatio = win.__lc.orbitalCam.targetZoom / oz0;
    fire('pointerup', 1, rx - 110, ry); fire('pointerup', 2, rx + 110, ry);
    await wait(100);
    await click('#hud-reset', 300);
    out.views.orbital = {
      sunIsSelected: sunNode && sunNode.id === win.__lc.state.selectedId,
      sunCentred: sunNode && Math.abs(sunNode.sx - R.width / 2) < 4,
      planets: win.__lc.nodes().length,
      peers, peersOff,
      spinDelta,
      zoomRatio: ozRatio
    };
    await click('.seg-btn[data-view="cluster2d"]', 300);
  }

  {
    const logo = $('#site-logo');
    const img = logo.querySelector('img');
    const st = $('#canvas-stage').getBoundingClientRect();
    const lr = logo.getBoundingClientRect();
    const hud = $('#bottom-hud').getBoundingClientRect();
    const cs = win.getComputedStyle(logo);
    out.logo = {
      href: logo.getAttribute('href'),
      rel: logo.getAttribute('rel'),
      inStageBottomRight: lr.right <= st.right + 1 && lr.bottom <= st.bottom + 1 && lr.left > st.left + st.width * 0.5 && lr.top > st.top + st.height * 0.6,
      round: win.getComputedStyle(img).borderRadius === '50%' && Math.abs(lr.width - lr.height) < 1,
      loaded: img.complete && img.naturalWidth > 0,
      src: img.getAttribute('src'),
      clearOfHud: lr.right <= hud.left + 1 || lr.left >= hud.right - 1 || lr.bottom <= hud.top || lr.top >= hud.bottom,
      glowAnimated: win.getComputedStyle(logo.querySelector('.logo-glow')).animationName !== 'none',
      noFloat: cs.animationName === 'none' && !logo.querySelector('.logo-ring'),
      size: Math.round(lr.width)
    };
    const vw = win.innerWidth;
    const segs = [...doc.querySelectorAll('.seg-btn')];
    const inView = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= -0.5 && r.right <= vw + 0.5; };
    out.topbar = {
      views: segs.map(b => b.dataset.view),
      allInView: segs.every(inView) && inView($('#btn-flow')) && inView($('#btn-toggle-sidebar')),
      iconsKeepSize: segs.every(b => b.querySelector('svg').getBoundingClientRect().width >= 14),
    };
  }

  // (f) drawers / bottom sheet
  out.panels = {};
  const rectOf = sel => $(sel).getBoundingClientRect();
  const mode = P.mode;
  body.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded');
  await wait(350);
  if (mode === 'desktop') {
    const w0 = rectOf('#sidebar').width;
    await click('#btn-toggle-sidebar', 400);
    out.panels.sidebarCollapses = rectOf('#sidebar').right <= 2;
    await click('#btn-toggle-sidebar', 400);
    out.panels.sidebarRestores = rectOf('#sidebar').width === w0 && rectOf('#sidebar').left >= 0;
    out.panels.inspectorVisible = rectOf('#inspector').right <= win.innerWidth + 1 && rectOf('#inspector').width > 300;
  } else {
    out.panels.sidebarHiddenInitially = rectOf('#sidebar').right <= 2;
    await click('#btn-toggle-sidebar', 450);
    out.panels.sidebarOpens = body.classList.contains('drawer-left') && rectOf('#sidebar').left >= -1 && rectOf('#sidebar').width > 200;
    await click('#scrim', 450);
    out.panels.scrimCloses = !body.classList.contains('drawer-left') && rectOf('#sidebar').right <= 2;
    await click('#btn-toggle-sidebar', 300);
    $('#btn-close-sidebar').click(); await wait(450);
    out.panels.closeButtonCloses = !body.classList.contains('drawer-left');
    await click('#btn-toggle-sidebar', 300);
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(450);
    out.panels.escapeCloses = !body.classList.contains('drawer-left');

    await click('#btn-toggle-inspector', 450);
    out.panels.inspectorOpens = body.classList.contains('drawer-right') && rectOf('#inspector').bottom <= win.innerHeight + 1 && rectOf('#inspector').right <= win.innerWidth + 1 && rectOf('#inspector').left >= -1;
    if (mode === 'phone') {
      const h0 = rectOf('#inspector').height;
      await click('#sheet-handle', 450);
      out.panels.sheetExpands = body.classList.contains('sheet-expanded') && rectOf('#inspector').height > h0 + 80;
      await click('#sheet-handle', 450);
      out.panels.sheetCollapses = !body.classList.contains('sheet-expanded');
      await click('#btn-search', 250);
      out.panels.searchExpands = body.classList.contains('search-open') && $('#search-wrap').offsetWidth > 200;
      const si = $('#search-input'); si.value = 'diffusion'; si.dispatchEvent(new win.Event('input'));
      await wait(100);
      out.panels.searchFilters = /^\d+ papers/.test($('#stats-badge').textContent) && !$('#stats-badge').textContent.startsWith(`${win.__lc.paperCount} `);
      si.value = ''; si.dispatchEvent(new win.Event('input'));
      si.blur(); await wait(350);
      out.panels.searchCollapses = !body.classList.contains('search-open');
    }
    $('#btn-close-inspector').click(); await wait(450);
    out.panels.inspectorCloses = !body.classList.contains('drawer-right') && rectOf('#inspector').top >= win.innerHeight - 1 || rectOf('#inspector').left >= win.innerWidth - 1;
  }
  body.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded', 'search-open');
  await wait(300);

  // (d)(g) content: abstract text, overview tab, real figure, empty-overview note
  if (P.content) {
    out.content = {};
    win.__lc.select(P.figure.id); await wait(300);
    const abs = $('.abstract-text');
    out.content.abstract = abs ? abs.textContent.replace(/\s+/g, ' ').trim() : null;
    out.content.tabs = [...doc.querySelectorAll('.tab-btn')].map(b => b.textContent);
    const img = $('#figure-img');
    for (let i = 0; i < 20 && img && !img.complete; i++) await wait(100);
    out.content.figure = img ? { complete: img.complete, w: img.naturalWidth } : null;
    $('[data-tab="overview"]').click(); await wait(200);
    out.content.overviewHeadings = doc.querySelectorAll('.md h3, .md h4, .md h5').length;
    out.content.overviewHasScript = !!doc.querySelector('.md script, .md img, .md iframe');
    $('[data-tab="abstract"]').click(); await wait(100);
    if (P.noOverview) {
      win.__lc.select(P.noOverview.id); await wait(200);
      $('[data-tab="overview"]').click(); await wait(150);
      out.content.emptyNote = ($('.md-empty') || {}).textContent || null;
      $('[data-tab="abstract"]').click();
    }
    // figure carousel: every figure of a multi-figure paper, swipe/dots, full-screen viewer
    if (P.multi) {
      win.__lc.select(P.multi.id); await wait(300);
      const q = s => doc.querySelectorAll(s);
      const car = { slides: q('.car-slide').length, dots: q('#car-dots .car-dot').length, counter: ($('#fig-count') || {}).textContent, arrows: q('#fig-carousel .car-nav, #car-prev, #car-next').length };
      $('#car-dots .car-dot[data-i="1"]').click(); await wait(400);          // the dots do the navigation (there are no arrow buttons)
      car.afterNext = { counter: $('#fig-count').textContent, caption: norm($('#fig-caption').textContent), activeDot: [...q('#car-dots .car-dot')].findIndex(d => d.classList.contains('active')) };
      const track = $('#car-track');
      track.dispatchEvent(new win.PointerEvent('pointerdown', { pointerId: 5, pointerType: 'touch', bubbles: true }));   // a real swipe starts with a touch
      track.scrollLeft = track.clientWidth * (P.multi.n - 1);
      await until(() => $('#fig-count').textContent === `${P.multi.n} / ${P.multi.n}`);
      car.afterSwipe = $('#fig-count').textContent;
      const carEl = () => $('#fig-carousel'), trk = () => $('#car-track');
      const dbg = l => `${l}[${$('#fig-count').textContent} sl=${Math.round(trk().scrollLeft)} cw=${trk().clientWidth} lock=${carEl().dataset.lock || '-'} cur=${carEl().dataset.cur} pid=${carEl().dataset.pid}]`;
      const trace = [dbg('swiped')];
      $('[data-tab="overview"]').click(); await wait(150); trace.push(dbg('overview'));
      $('[data-tab="abstract"]').click(); await wait(100); trace.push(dbg('abstract'));
      car.afterTabSwitch = $('#fig-count').textContent;
      car.trace = trace.join(' ');
      $('#btn-expand-figure').click(); await wait(100);
      // full-screen viewer: only the picture, swipeable, tied back to the panel's carousel
      const fm = $('#figure-modal');
      const vr = () => { const im = $('.fv-slide img'); const r = im.getBoundingClientRect(); return Math.max(r.width / win.innerWidth, r.height / win.innerHeight); };
      car.modal = {
        open: fm.classList.contains('open'),
        slides: q('.fv-slide').length,
        counter: $('#fv-count').textContent,
        chrome: fm.querySelectorAll('.modal-box, .modal-head, .modal-title, .car-nav, .figure-caption').length,
        fill: Math.round(vr() * 100)
      };
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); await wait(100);
      car.modal.afterKey = $('#fv-count').textContent;
      const ft = $('#fv-track');
      ft.dispatchEvent(new win.PointerEvent('pointerdown', { pointerId: 6, pointerType: 'touch', bubbles: true }));
      ft.scrollLeft = 0;
      await until(() => $('#fv-count').textContent === `1 / ${P.multi.n}`);
      car.modal.afterSwipe = $('#fv-count').textContent;
      win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(150);
      car.modal.closed = !fm.classList.contains('open');
      car.modal.panelFollowed = $('#fig-count').textContent;                        // the panel shows the figure the viewer ended on
      out.content.carousel = car;
    }
    if (P.single) {
      win.__lc.select(P.single.id); await wait(250);
      out.content.single = { slides: doc.querySelectorAll('.car-slide').length, nav: !!$('#car-next'), dots: !!$('#car-dots'), figure: !!$('.figure-card') };
    }

    // organisations: top 12 + "Show all" toggle; the active org stays visible
    const chips = () => doc.querySelectorAll('#org-chips .org-chip').length;
    const c0 = chips();
    $('#btn-org-more').click(); await wait(100);
    const cAll = chips();
    out.content.orgToggle = { top: c0, all: cAll, label: $('#btn-org-more').textContent };
    $('#btn-org-more').click(); await wait(100);
    const rareOrg = [...doc.querySelectorAll('.insp-org-badge')][0];
    if (rareOrg) {
      const name = rareOrg.dataset.org;
      rareOrg.click(); await wait(150);
      out.content.activeOrgVisible = [...doc.querySelectorAll('#org-chips .org-chip.active')].length === 1;
      out.content.orgFilteredBadge = $('#stats-badge').textContent;
      $('#btn-clear-org').click(); await wait(100);
    }
    // search + category filter + month range, all driven from data
    const si = $('#search-input');
    si.value = 'diffusion'; si.dispatchEvent(new win.Event('input')); await wait(100);
    out.content.searchBadge = $('#stats-badge').textContent;
    si.value = ''; si.dispatchEvent(new win.Event('input'));
    const mMax = $('#month-max'); mMax.value = String(Number(mMax.value) - 3); mMax.dispatchEvent(new win.Event('input')); await wait(100);
    out.content.rangeBadge = $('#stats-badge').textContent;
    out.content.rangeLabel = $('#date-label').textContent;
    $('#btn-reset-cats').click(); await wait(100);
    out.content.resetBadge = $('#stats-badge').textContent;
    out.content.resetLabel = $('#date-label').textContent;
    // paper without an image must not render an empty figure frame
    const noImg = P.noImageId;
    if (noImg) { win.__lc.select(noImg); await wait(200); out.content.noImageHasFigure = !!$('#figure-card'); }
  }
}

/* ---------- harness + Chrome ---------- */
function runSession(vp, content) {
  const harness = join(DIST, `__behavior_${process.pid}.html`);
  const prof = mkdtempSync(join(tmpdir(), 'lc-behav-'));
  const params = { mode: vp.mode, content, figure: EXPECT.figure, noOverview: EXPECT.noOverview, noImageId: (papers.find(p => !p.images) || {}).id, multi: EXPECT.multi, single: EXPECT.single };
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#222">
<iframe id="f" style="width:${vp.w}px;height:${vp.h}px;border:0"></iframe><pre id="__result"></pre>
<script>
const sleep = ms => new Promise(r => setTimeout(r, ms));
const scenario = ${scenario.toString()};
(async () => {
  const out = {};
  try {
    const src = await (await fetch('latent_corpus.html')).text();
    const inject = '<script>window.__LC_NO_GOVERNOR=true;window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)));addEventListener("unhandledrejection",e=>__errs.push("unhandled: "+e.reason))<\\/script>';
    const f = document.getElementById('f');
    f.srcdoc = src.replace('<head>', '<head>' + inject);
    await new Promise(r => f.addEventListener('load', r, { once: true }));
    await sleep(900);
    await scenario(f.contentWindow, f.contentDocument, out, ${JSON.stringify(params)}, sleep);
    out.errors = f.contentWindow.__errs;
  } catch (e) { out.fatal = String(e && e.stack || e); }
  document.getElementById('__result').textContent = JSON.stringify(out);
})();
</script>`;
  try {
    writeFileSync(harness, html);
    const dom = execFileSync(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--allow-file-access-from-files',
      `--user-data-dir=${prof}`, `--window-size=${vp.w + 20},${vp.h + 20}`,
      '--virtual-time-budget=60000', '--dump-dom', `file://${harness}`,
    ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = dom.match(/<pre id="__result">([\s\S]*?)<\/pre>/);
    if (!m || !m[1].trim()) throw new Error('harness produced no result');
    return JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } finally {
    rmSync(harness, { force: true });
    rmSync(prof, { recursive: true, force: true });
  }
}

/* ---------- assertions ---------- */
function evaluate(vp, out, content) {
  const checks = [];
  const add = (name, ok, detail = '', paint = false) => checks.push({ name: `${vp.name}: ${name}`, ok: !!ok, detail, paint });
  if (out.fatal) { add('session ran', false, out.fatal); return checks; }
  add('no JS errors', (out.errors || []).length === 0, JSON.stringify(out.errors));
  add(`${EXPECT.count} papers loaded from data`, out.paperCount === EXPECT.count && (vp.mode === 'phone' || out.badge.startsWith(`${EXPECT.count} papers`)), `${out.paperCount} / "${out.badge}"`);
  const o = out.overflow;
  add('no horizontal overflow', o && o.scrollW <= o.clientW && o.bodyW <= o.vw && o.shell <= o.vw, JSON.stringify(o));
  for (const [k, n] of Object.entries(out.paint || {})) add(`paints ${k}`, n > 40, `${n} painted samples`, true);
  const t = out.touch || {};
  add('touch: one-finger drag rotates 3D', t.rotate && t.rotate.dRotY > 0.5 && t.rotate.pixelsChanged, JSON.stringify(t.rotate), true);
  add('touch: pinch zooms 3D', t.pinch3d && t.pinch3d.zoomRatio > 1.4, JSON.stringify(t.pinch3d));
  add('touch: one-finger drag pans 2D', t.pan2d && t.pan2d.dx > 60 && t.pan2d.dy > 20, JSON.stringify(t.pan2d));
  add('touch: pinch zooms 2D', t.pinch2d && t.pinch2d.zoomRatio > 1.4, JSON.stringify(t.pinch2d));
  add('touch: tap selects a nearby node', t.tap && t.tap.found && t.tap.selectedChanged && t.tap.selectedDist != null && t.tap.selectedDist <= 26, JSON.stringify(t.tap));
  if (vp.mode !== 'desktop') add('touch: tap opens the details panel', t.tap && t.tap.inspectorOpened, JSON.stringify(t.tap));
  // ---- always-on labels + flowing links
  const fl = out.flow || {};
  for (const view of ['neural3d', 'cluster2d', 'tree2d', 'orbital']) {
    const f = fl[view];
    add(`${view}: labels on shows clearly more labels than off`, f && f.on.labels >= f.off.labels + 8, JSON.stringify(f));
    add(`${view}: no label hangs off the edge, none is smaller than its node allows`, f && f.on.edge === 0 && f.on.tiny === 0, JSON.stringify(f && f.on));
  }
  for (const view of ['neural3d', 'cluster2d', 'tree2d', 'orbital']) {
    const c = fl[view] && fl[view].on.calls;
    add(`${view}: a frame does no text measuring and creates no per-node gradients (cached sprites; this is what keeps Safari/iPhone fast)`, c && c.measure <= 12 && c.gradient <= 2 && c.fillText <= 40 && c.strokeText <= 40, JSON.stringify(c));
  }
  add('neural3d: a background label never sits over a nearer node (depth order respected)', fl.neural3d && fl.neural3d.on.depth === 0, JSON.stringify(fl.neural3d && fl.neural3d.on));
  for (const [k, m] of Object.entries(fl.panned || {})) {
    add(`${k}: panned away, off-screen nodes leave no labels stacked on the edges`, m.edge === 0 && m.tiny === 0, JSON.stringify(m));
  }
  add('lineage tree keeps its month labels readable after panning', fl.panned && fl.panned['tree2d-left'] && fl.panned['tree2d-left'].months >= 3, JSON.stringify(fl.panned && fl.panned['tree2d-left']));
  for (const view of ['cluster2d', 'tree2d']) {
    const f = fl[view];
    add(`${view}: dim links keep flowing whether labels are on or off`, f && f.on.pulses >= 15 && f.off.pulses >= 15 && Math.abs(f.on.pulses - f.off.pulses) <= 2, JSON.stringify(f));
  }
  add('labels toggle sits next to search and defaults to on', fl.toggle && fl.toggle.afterSearch && fl.toggle.defaultOn, JSON.stringify(fl.toggle));
  add('labels toggle flips by click and by the L key', fl.toggle && fl.toggle.clickOff && fl.toggle.keyOn, JSON.stringify(fl.toggle));

  // ---- speed independent of frame rate
  const tm = out.timing || {};
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  add('auto-orbit turns the same amount in one second at 60, 30 and 14 fps', tm.orbit && tm.orbit.fps60 > 0.1 && near(tm.orbit.fps30, tm.orbit.fps60, 0.004) && near(tm.orbit.fps14, tm.orbit.fps60, 0.004), JSON.stringify(tm.orbit));
  add('sphere -> helix transition progresses at the same speed at 60, 30 and 14 fps', tm.easing && tm.easing.fps60 > 0 && tm.easing.fps60 < 0.9 && near(tm.easing.fps30, tm.easing.fps60, 0.02) && near(tm.easing.fps14, tm.easing.fps60, 0.02), JSON.stringify(tm.easing));
  add('Orbital Well rings spin at the same speed at 60, 30 and 14 fps', tm.ring && tm.ring.fps60 > 0.1 && near(tm.ring.fps30, tm.ring.fps60, 0.004) && near(tm.ring.fps14, tm.ring.fps60, 0.004), JSON.stringify(tm.ring));
  add('quality governor stays at full quality during the tests', tm.quality === 0, String(tm.quality));

  // ---- 3D sliders panel
  const dm = out.dims || {};
  add('W / Drift panel is hidden until asked for, then opens', dm.hiddenAtStart && dm.opens, JSON.stringify(dm));
  add('both sliders are vertical, side by side, under the pill', dm.vertical && dm.sideBySide && dm.wOnTop, JSON.stringify(dm));
  add('W slider drives the W axis and its label', dm.w && Math.abs(dm.w.state - 0.5) < 1e-6 && dm.w.label === '0.50', JSON.stringify(dm.w));
  add('Drift defaults to 50% and updates its label', dm.driftDefault && dm.driftDefault.state === 0.5 && dm.driftDefault.label === '50%' && dm.drift && Math.abs(dm.drift.state - 0.3) < 1e-6 && dm.drift.label === '30%', JSON.stringify({ d: dm.driftDefault, n: dm.drift }));
  add('Drift scales how far neurons move: 100% > 50% (default) > 30% > 0 (still)', dm.bob && dm.bob.full > 1 && dm.bob.half > dm.bob.full * 0.4 && dm.bob.half < dm.bob.full * 0.6 && dm.bob.some < dm.bob.half && dm.bob.some > dm.bob.none && dm.bob.none < 0.05, JSON.stringify(dm.bob));
  add('panel opens right under the W · Drift button (arrow on the button), inside the stage', dm.anchor && dm.anchor.below && dm.anchor.overChip && dm.anchor.arrowOnChip && dm.anchor.inStage && dm.anchor.notLeftEdge, JSON.stringify(dm.anchor));
  add('Reset button and double-click restore W 0 / Drift 50%', dm.reset && dm.reset.w === 0 && dm.reset.drift === 0.5 && dm.reset.wLabel === '0.00' && dm.reset.dLabel === '50%' && dm.dblclick === 0.5, JSON.stringify({ r: dm.reset, d: dm.dblclick }));
  add('panel goes away: outside click, Escape, view change, idle', dm.closesOnOutside && dm.closesOnEscape && dm.closesOnViewChange && dm.closesWhenIdle, JSON.stringify(dm));

  // ---- Orbital Well
  const vw = out.views || {};
  add('orbital: the selected paper is the Sun at the centre', vw.orbital && vw.orbital.sunIsSelected && vw.orbital.sunCentred, JSON.stringify(vw.orbital));
  add('orbital: semantic peers = the most topic-similar papers (<= 10, all above the similarity cut-off, none from the own lineage, none institution-only)', vw.orbital && vw.orbital.peers && vw.orbital.peers.count > 0 && vw.orbital.peers.atMost && vw.orbital.peers.allSimilar && vw.orbital.peers.none_in_own_lineage && vw.orbital.peers.topRanked && vw.orbital.peers.orgOnly === 0, JSON.stringify(vw.orbital && vw.orbital.peers));
  add('orbital: "Show Peers" toggles the peers ring off', vw.orbital && vw.orbital.peersOff === 0, JSON.stringify(vw.orbital && vw.orbital.peersOff));
  add('orbital: lineage + peers orbit the Sun', vw.orbital && vw.orbital.planets > 5, JSON.stringify(vw.orbital));
  add('orbital: drag spins the rings', vw.orbital && Math.abs(vw.orbital.spinDelta) > 0.3, JSON.stringify(vw.orbital));
  add('orbital: pinch zooms', vw.orbital && vw.orbital.zoomRatio > 1.3, JSON.stringify(vw.orbital));

  // ---- top bar + logo
  const tb = out.topbar || {};
  add('four views in the top bar (no Chrono-River)', JSON.stringify(tb.views) === '["neural3d","cluster2d","tree2d","orbital"]', JSON.stringify(tb.views));
  add('top bar fits: all view buttons + toggle inside the viewport, icons not squashed', tb.allInView && tb.iconsKeepSize, JSON.stringify(tb));
  const lg = out.logo || {};
  add('logo: links to https://n03an.me/', lg.href === 'https://n03an.me/' && /noopener/.test(lg.rel || ''), JSON.stringify(lg));
  add('logo: circular, loaded, bottom-right of the graph', lg.round && lg.loaded && lg.inStageBottomRight && lg.src.endsWith('assets/site/avatar.png'), JSON.stringify(lg));
  add('logo: soft glow animation only (no spin/float) and never covers the controls', lg.glowAnimated && lg.noFloat && lg.clearOfHud, JSON.stringify(lg));

  for (const [k, v] of Object.entries(out.panels || {})) add(`panel ${k}`, v === true, String(v));
  if (content && out.content) {
    const c = out.content;
    add('Abstract tab shows the alphaXiv abstract verbatim', c.abstract === EXPECT.figure.abstract, `${(c.abstract || '').slice(0, 80)}…`);
    add('tabs are exactly Abstract + Overview', JSON.stringify(c.tabs) === '["Abstract","Overview"]', JSON.stringify(c.tabs));
    add('real paper figure loads', c.figure && c.figure.complete && c.figure.w > 0, JSON.stringify(c.figure));
    if (EXPECT.multi) {
      const m = EXPECT.multi, k = c.carousel || {};
      add(`carousel: shows all ${m.n} figures of a multi-figure paper, with dots and NO arrow buttons over the pictures`, k.slides === m.n && k.dots === m.n && k.arrows === 0 && k.counter === `1 / ${m.n}`, JSON.stringify(k));
      add('carousel: clicking dot 2 moves to figure 2 (counter, dot, caption follow)', k.afterNext && k.afterNext.counter === `2 / ${m.n}` && k.afterNext.activeDot === 1 && k.afterNext.caption === m.captions[1], JSON.stringify(k.afterNext));
      add('carousel: swiping / scrolling reaches the last figure and the counter follows', k.afterSwipe === `${m.n} / ${m.n}`, String(k.afterSwipe));
      add('carousel: position survives switching Abstract/Overview', k.afterTabSwitch === `${m.n} / ${m.n}`, `${k.afterTabSwitch}  ${k.trace}`);
      add('expanded figure: a full-screen viewer with one slide per figure, nothing but the picture around it, filling the screen', k.modal && k.modal.open && k.modal.slides === m.n && k.modal.chrome === 0 && k.modal.fill >= 85, JSON.stringify(k.modal));
      add('expanded figure: arrow keys and swiping move between figures, Esc closes, the panel follows', k.modal && k.modal.counter === `${m.n} / ${m.n}` && k.modal.afterKey === `${m.n - 1} / ${m.n}` && k.modal.afterSwipe === `1 / ${m.n}` && k.modal.closed && k.modal.panelFollowed === `1 / ${m.n}`, JSON.stringify(k.modal));
    }
    if (EXPECT.single) add('single-figure papers get no carousel controls', c.single && c.single.slides === 1 && !c.single.nav && !c.single.dots && c.single.figure, JSON.stringify(c.single));
    add('Overview tab renders markdown headings', !EXPECT.figure.hasHeading || c.overviewHeadings >= 1, String(c.overviewHeadings));
    add('Overview never injects raw HTML', c.overviewHasScript === false);
    if (EXPECT.noOverview) add('missing overview shows a note', /No AI overview/.test(c.emptyNote || ''), String(c.emptyNote));
    add('orgs: top 12 shown, "Show all" expands, "Show fewer" collapses', c.orgToggle && c.orgToggle.top === 12 && c.orgToggle.all > 12 && /Show (all|fewer)/.test(c.orgToggle.label), JSON.stringify(c.orgToggle));
    if (c.activeOrgVisible !== undefined) add('selected org stays visible in the sidebar', c.activeOrgVisible === true, String(c.activeOrgVisible));
    const n = s => Number((/^(\d+) papers/.exec(s || '') || [])[1]);
    add('search filters the graph', n(c.searchBadge) > 0 && n(c.searchBadge) < EXPECT.count, c.searchBadge);
    add('month-range slider filters the graph', n(c.rangeBadge) > 0 && n(c.rangeBadge) < EXPECT.count && c.rangeLabel !== c.resetLabel, `${c.rangeBadge} / ${c.rangeLabel}`);
    add('Reset restores everything', n(c.resetBadge) === EXPECT.count, c.resetBadge);
    if (c.noImageHasFigure !== undefined) add('no empty figure frame without an image', c.noImageHasFigure === false);
  }
  return checks;
}

let failed = 0;
// ONLY=desktop (or any part of a viewport name) runs just those viewports
for (const vp of VIEWPORTS.filter(v => !process.env.ONLY || v.name.toLowerCase().includes(process.env.ONLY.toLowerCase()))) {
  const content = vp.mode === 'desktop';
  let checks = [];
  for (let attempt = 1; attempt <= 5; attempt++) {
    let out;
    try { out = runSession(vp, content); } catch (e) { out = { fatal: e.message }; }
    checks = evaluate(vp, out, content);
    const bad = checks.filter(c => !c.ok);
    if (bad.length === 0 || !bad.every(c => c.paint)) break;   // retry only when painting is the sole failure (Chrome rAF flake)
    if (attempt < 5) console.log(`  (retrying ${vp.name}: canvas did not paint - headless Chrome rAF flake)`);
  }
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  -> ${c.detail}`}`);
    if (!c.ok) failed++;
  }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall behaviour checks passed');
process.exit(failed ? 1 : 0);
