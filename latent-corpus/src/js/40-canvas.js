/* ============================================================
   6. CANVAS ENGINE (ResizeObserver + DPR + 60fps Loop)
   ============================================================ */
const stageEl = document.getElementById('canvas-stage');
const canvas = document.getElementById('main-canvas');
const ctx = canvas.getContext('2d');
const tooltipEl = document.getElementById('canvas-tooltip');

// ---- Cached text widths and pre-rendered sprites (glows, labels). Canvas text measuring, text
// stroking and gradient creation are the slow parts in Safari; each is now done once, not every frame.
const sprites = new Map();
function cachedSprite(key, make) {
  let sp = sprites.get(key);
  if (!sp) {
    if (sprites.size > 2500) sprites.clear();
    sp = make();
    sprites.set(key, sp);
  }
  return sp;
}
function spriteCanvas(wCss, hCss) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(wCss * dpr));
  c.height = Math.max(1, Math.ceil(hCss * dpr));
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  return { c, g };
}
const textWidths = new Map();
function textWidth(font, text) {
  const k = font + '|' + text;
  let w = textWidths.get(k);
  if (w === undefined) {
    ctx.font = font;
    w = ctx.measureText(text).width;
    textWidths.set(k, w);
  }
  return w;
}
// soft radial glow behind a node (colour + radius quantised so few sprites exist)
function drawGlow(color, x, y, radius) {
  const R = Math.max(4, Math.round(radius));
  const sp = cachedSprite(`g|${color}|${R}`, () => {
    const { c, g } = spriteCanvas(R * 2, R * 2);
    const grad = g.createRadialGradient(R, R, R * 0.07, R, R, R);
    grad.addColorStop(0, color + 'cc');
    grad.addColorStop(0.45, color + '33');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(R, R, R, 0, Math.PI * 2);
    g.fill();
    return { c };
  });
  // native size + whole device pixels => no resampling (the slow, blurry path)
  const d = sp.c.width / dpr;
  ctx.drawImage(sp.c, Math.round((x - d / 2) * dpr) / dpr, Math.round((y - d / 2) * dpr) / dpr, d, d);
}
// a label (dark halo + text) rendered once and blitted every frame
function drawLabelSprite(text, cx, baseY, font, color) {
  const sp = cachedSprite(`l|${font}|${color}|${text}`, () => {
    const size = parseFloat(/([\d.]+)px/.exec(font)[1]) || 11;
    const pad = 3;                                   // room for the 1.5 px halo
    const wCss = Math.ceil(textWidth(font, text) + pad * 2);
    const hCss = Math.ceil(size * 1.3 + pad * 2);
    const base = pad + size * 0.98;
    const { c, g } = spriteCanvas(wCss, hCss);
    g.font = font;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(7, 9, 15, 0.85)';
    g.strokeText(text, wCss / 2, base);
    g.fillStyle = color;
    g.fillText(text, wCss / 2, base);
    return { c, wCss, hCss, base };
  });
  ctx.drawImage(sp.c, Math.round((cx - sp.wCss / 2) * dpr) / dpr, Math.round((baseY - sp.base) * dpr) / dpr, sp.c.width / dpr, sp.c.height / dpr);
}

let stageW = 800;
let stageH = 600;
let animTime = 0;

// ---- Frame timing: every animation is driven by real elapsed time, not by "one step per frame",
// so a slower device (or Safari / Low Power Mode at 30 fps) shows the SAME speed, just less smooth.
let frameDt = 1 / 60;       // seconds since the previous frame
let frameK = 1;             // the same, in units of one 60 fps frame
const ease = k => 1 - Math.pow(1 - k, frameK);   // per-60fps-frame easing factor -> frame-rate independent

// ---- Render quality, lowered automatically when the device cannot keep up (see governor in 70-loop.js)
let renderQuality = 0;      // 0 full | 1 lighter (pixel density 1.5, no star dust / dim glows) | 2 lightest (density 1)
const DPR_CAP = [2, 1.5, 1];
let dpr = 1;
let LABEL_LOG = null;       // tests set an array here to observe every label that is drawn
let screenNodesCache = []; // For accurate hit testing across all 3 views

// Auto-fit: scale the world so the whole graph fits the stage on any screen.
let fit3d = 1;
let fit2d = 1;
const center2d = { cluster2d: { x: 0, y: 0 }, tree2d: { x: 0, y: 0 } };

function layoutBounds(posMap) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  PAPERS.forEach(p => {
    const q = posMap[p.id];
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  });
  return { x0, y0, x1, y1 };
}

function recomputeFit() {
  const topPad = state.view === 'neural3d' ? 70 : 24; // room for the 3D control pill
  const botPad = isPhone() ? 84 : 76;                 // room for the bottom HUD
  fit3d = clamp(Math.min(stageW / 760, (stageH - topPad - botPad + 40) / 640), 0.24, 1.5);
  [['cluster2d', nodeCluster2D], ['tree2d', nodeTree2D]].forEach(([name, posMap]) => {
    const b = layoutBounds(posMap);
    const margin = name === 'cluster2d' ? 80 : 70;
    const bw = (b.x1 - b.x0) + margin * 2;
    const bh = (b.y1 - b.y0) + margin * 2;
    center2d[name] = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    if (name === state.view) {
      fit2d = clamp(Math.min((stageW - (name === 'tree2d' ? 36 : 0)) / bw, (stageH - topPad - botPad + 40) / bh), 0.1, 1.6);
    }
  });
}

function resizeCanvas() {
  const rect = stageEl.getBoundingClientRect();
  stageW = Math.max(1, Math.floor(rect.width));
  stageH = Math.max(1, Math.floor(rect.height));
  const newDpr = Math.min(window.devicePixelRatio || 1, DPR_CAP[renderQuality]);
  if (newDpr !== dpr) sprites.clear();              // cached sprites are rendered at the old pixel density
  dpr = newDpr;
  canvas.width = Math.floor(stageW * dpr);
  canvas.height = Math.floor(stageH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Re-flow the cluster layout when the viewport aspect changes (e.g. rotating a phone)
  const aspect = stageW / stageH;
  if (Math.abs(aspect - clusterAspect) / clusterAspect > 0.12) layoutCluster(aspect);
  if (Math.abs(aspect - treeAspect) / treeAspect > 0.12) layoutTree(aspect);
  recomputeFit();
}

if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => resizeCanvas()).observe(stageEl);
}
window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 120));
resizeCanvas();

// Safe 3D Perspective Projection (clamped zCam > 80). `scale` is perspective only;
// `fit` (viewport fit) is folded into the screen position.
function project3D(x, y, z) {
  const cosY = Math.cos(cam3d.rotY), sinY = Math.sin(cam3d.rotY);
  const x1 = x * cosY - z * sinY;
  const z1 = x * sinY + z * cosY;

  const cosX = Math.cos(cam3d.rotX), sinX = Math.sin(cam3d.rotX);
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;

  const dist = 780 / cam3d.zoom;
  const zCam = dist + z2;
  if (zCam <= 80) return null;

  const scale = cam3d.fov / zCam;
  const topShift = state.view === 'neural3d' ? 14 : 0;
  return {
    sx: stageW / 2 + cam3d.panX + x1 * scale * fit3d,
    sy: stageH / 2 + topShift + cam3d.panY + y2 * scale * fit3d,
    scale,
    z: z2
  };
}

// Greedy label placement: labels are placed in priority order and skipped when they would
//  - overlap one already placed, or a reserved rectangle (control overlays, axis labels),
//  - cover a blocking disc (opts.discs: highlighted nodes always block, other nodes only when nearer in 3D),
//  - leave the stage (strict mode: no nudging, so off-screen nodes never pile labels up on the edges).
function createLabelPlacer(reserved) {
  const rects = reserved ? reserved.slice() : [];
  const M = 5;
  return function place(text, cx, baseY, font, color, opts) {
    const strict = !opts || opts.strict !== false;
    const w = textWidth(font, text);
    const size = parseFloat(/([\d.]+)px/.exec(font)[1]) || 11;
    const r = { x0: cx - w / 2 - 3, x1: cx + w / 2 + 3, y0: baseY - size * 0.95, y1: baseY + size * 0.32 };
    if (strict) {
      if (r.x0 < M || r.x1 > stageW - M || r.y0 < M || r.y1 > stageH - M) return false;
    } else {
      // highlighted labels may slide back into view, but only if the node itself is on screen
      const shift = r.x0 < M ? M - r.x0 : (r.x1 > stageW - M ? (stageW - M) - r.x1 : 0);
      if (shift) { cx += shift; r.x0 += shift; r.x1 += shift; }
      if (r.y1 < 0 || r.y0 > stageH) return false;
    }
    for (let i = 0; i < rects.length; i++) {
      const o = rects[i];
      if (r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0) return false;
    }
    const discs = opts && opts.discs;
    if (discs) {
      const selfDepth = (opts.selfDepth || 1) * 1.03;
      for (let i = 0; i < discs.length; i++) {
        const b = discs[i];
        if (b.item === opts.self) continue;
        if (!b.hl && !(b.depth > selfDepth)) continue;     // a farther node never hides a label
        const nx = b.x < r.x0 ? r.x0 : (b.x > r.x1 ? r.x1 : b.x);
        const ny = b.y < r.y0 ? r.y0 : (b.y > r.y1 ? r.y1 : b.y);
        const dx = nx - b.x, dy = ny - b.y;
        if (dx * dx + dy * dy < b.r * b.r) return false;
      }
    }
    rects.push(r);
    if (LABEL_LOG) LABEL_LOG.push({ t: text, x0: cx - w / 2, x1: cx + w / 2, y: baseY, size, fill: color });
    drawLabelSprite(text, cx, baseY, font, color);
    return true;
  };
}
