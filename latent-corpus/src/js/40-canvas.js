/* ============================================================
   6. CANVAS ENGINE (ResizeObserver + DPR + 60fps Loop)
   ============================================================ */
const stageEl = document.getElementById('canvas-stage');
const canvas = document.getElementById('main-canvas');
const ctx = canvas.getContext('2d');
const tooltipEl = document.getElementById('canvas-tooltip');

let stageW = 800;
let stageH = 600;
let animTime = 0;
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
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

// Greedy label placement: labels are drawn in priority order and skipped when they would
//  - overlap one already placed, or a reserved rectangle (control overlays, axis labels),
//  - cover a "blocker" disc (a nearer node in 3D, a highlighted node anywhere),
//  - leave the stage (strict mode: no nudging, so off-screen nodes never pile labels up on the edges).
function createLabelPlacer(reserved) {
  const rects = reserved ? reserved.slice() : [];
  const M = 5;
  return function place(text, cx, baseY, font, color, opts) {
    const strict = !opts || opts.strict !== false;
    const blockers = opts && opts.blockers;
    ctx.font = font;
    const w = ctx.measureText(text).width;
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
    if (blockers) {
      for (let i = 0; i < blockers.length; i++) {
        const b = blockers[i];
        const nx = Math.max(r.x0, Math.min(b.x, r.x1));
        const ny = Math.max(r.y0, Math.min(b.y, r.y1));
        if (Math.hypot(nx - b.x, ny - b.y) < b.r) return false;
      }
    }
    rects.push(r);
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(7, 9, 15, 0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, cx, baseY);
    ctx.fillStyle = color;
    ctx.fillText(text, cx, baseY);
    return true;
  };
}
