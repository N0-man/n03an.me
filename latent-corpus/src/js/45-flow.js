/* ============================================================
   6b. SHARED EDGE / LABEL HELPERS
   Links are ALWAYS drawn and animated: the selected / hovered paper's lineage in
   amber (ancestors) and cyan (descendants), every other link dim but alive.
   state.showAll only decides about LABELS:
     true  : every node big enough for its text is labelled (dimmed when not highlighted)
     false : the classic look - only the selected / hovered paper's lineage is labelled
   ============================================================ */
// Opacity of nodes that are not part of the highlighted lineage (a plain alpha: costs nothing extra to draw)
const DIM_NODE_ALPHA = 0.6;
const PULSE_DIM = 'rgba(148, 163, 184, 0.62)';
const AMBER_BRIGHT = 'rgba(245, 158, 11, 0.86)';
const CYAN_BRIGHT = 'rgba(34, 211, 238, 0.86)';

// Look of a link that is NOT part of the highlighted lineage: dim, but still flowing.
// base = { stroke, lw }
function dimEdge(base) {
  return { stroke: base.stroke, lw: base.lw, pulse: PULSE_DIM };
}

const synByKey = new Map(synapses.map(s => [s.from + '>' + s.to, s]));
function advanceSyn(from, to) {
  const syn = synByKey.get(from + '>' + to);
  if (!syn) return 0.5;
  syn.t = (syn.t + syn.speed * frameK) % 1;
  return syn.t;
}

function quadPoint(ax, ay, cx, cy, bx, by, t) {
  const u = 1 - t;
  return { x: u * u * ax + 2 * u * t * cx + t * t * bx, y: u * u * ay + 2 * u * t * cy + t * t * by };
}
function cubicPoint(ax, ay, c1x, c1y, c2x, c2y, bx, by, t) {
  const u = 1 - t;
  return {
    x: u * u * u * ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * bx,
    y: u * u * u * ay + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * by
  };
}
function drawPulse(pt, color, radius) {
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
  ctx.fill();
}

const paperIndex = new Map(PAPERS.map((p, i) => [p.id, i]));

// On a portrait phone the details sheet covers the lower part of the stage:
// views that centre their content shift it into the free area instead.
function bottomInset() {
  if (!isPhone() || stageH < stageW) return 0;
  if (!bodyEl.classList.contains('drawer-right')) return 0;
  return Math.round(stageH * (bodyEl.classList.contains('sheet-expanded') ? 0.85 : 0.46));
}

// Rectangles (stage coordinates) of the floating controls that sit on top of the canvas.
// Labels keep clear of them. Measuring forces a layout, which is slow in Safari, so it is only
// redone when something that can move them changed (resize, a panel/drawer/pill class change)
// and otherwise at most a few times per second.
let overlays = [];
let overlaysDirty = true;
let overlaysAt = -1e9;
function computeOverlays() {
  const now = performance.now();
  if (!overlaysDirty && now - overlaysAt < 500) return;
  overlaysDirty = false;
  overlaysAt = now;
  const out = [];
  const sr = stageEl.getBoundingClientRect();
  const add = el => {
    if (!el || el.classList.contains('hidden')) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    out.push({ x0: r.left - sr.left - 4, x1: r.right - sr.left + 4, y0: r.top - sr.top - 4, y1: r.bottom - sr.top + 4 });
  };
  add(VIEW_PILLS[state.view]);
  add(document.getElementById('dims-panel'));
  add(document.getElementById('bottom-hud'));
  add(document.getElementById('site-logo'));
  overlays = out;
}
const markOverlaysDirty = () => { overlaysDirty = true; };
window.addEventListener('resize', markOverlaysDirty);
window.addEventListener('orientationchange', markOverlaysDirty);
if (typeof MutationObserver !== 'undefined') {
  new MutationObserver(markOverlaysDirty).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(markOverlaysDirty).observe(stageEl, { attributes: true, attributeFilter: ['class', 'style'], subtree: true });
}
