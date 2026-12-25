/* ============================================================
   5. 3D & 2D SPATIAL COORDINATES & CAMERAS
   ============================================================ */
const cam3d = {
  rotX: 0.28,
  rotY: -0.45,
  velX: 0,
  velY: 0,
  panX: 0,
  panY: 0,
  zoom: 1.0,
  targetZoom: 1.0,
  fov: 760
};

// cam2d.zoom is RELATIVE to the auto-fit of the current layout (1 = whole graph visible).
const cam2d = { x: 0, y: 0, zoom: 1, targetZoom: 1 };
const ZOOM3D = { min: 0.45, max: 3.2 };
const ZOOM2D = { min: 0.6, max: 7 };

// Deterministic pseudo-random helper
function hashNum(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// Per-node 3D & 2D coordinates
const node3D = {};
const nodeCluster2D = {};
const nodeTree2D = {};

const catIndexMap = Object.fromEntries(CATEGORIES.map((c, i) => [c.name, i]));
const catSize = Object.fromEntries(CATEGORIES.map(c => [c.name, PAPERS.filter(p => p.category === c.name).length]));

PAPERS.forEach((p, idx) => {
  const cIdx = catIndexMap[p.category];
  const phi = Math.acos(1 - 2 * ((cIdx + 0.5) / CATEGORIES.length));
  const theta = Math.PI * (1 + Math.sqrt(5)) * cIdx;
  const r1 = hashNum(idx * 3 + 1) - 0.5;
  const r2 = hashNum(idx * 3 + 2) - 0.5;
  const r3 = hashNum(idx * 3 + 3) - 0.5;
  const descCount = (childrenById.get(p.id) || []).length;
  const impact = Math.min(10, 2.0 + Math.log10(p.citations + 10) * 1.35 + descCount * 0.85);
  // jitter grows with the size of the category so dense categories stay legible
  const jf = 60 + 14 * Math.sqrt(catSize[p.category]);

  node3D[p.id] = {
    x: 0, y: 0, z: 0,
    tx: 0, ty: 0, tz: 0,
    w: (hashNum(idx * 7 + 5) - 0.5) * 2.0,   // 4th dimension latent coordinate
    wx: r1 * 240,
    wy: r2 * 220,
    wz: r3 * 240,
    phi,
    theta,
    jx: r1 * jf,
    jy: r2 * jf,
    jz: r3 * jf,
    phase: hashNum(idx + 11) * Math.PI * 2,
    impact
  };
});

/* ---------- 2D Cluster layout ----------
   Category clusters sit on an ellipse whose aspect follows the viewport
   (portrait phones get a tall ellipse); inside each cluster papers are laid
   out on a phyllotaxis spiral, so groups of 3 or 17 are equally legible. */
const clusterCenters = {};
let clusterAspect = 0;
function layoutCluster(aspect) {
  clusterAspect = aspect;
  const a = clamp(aspect, 0.45, 2.2);
  const rx = 520 * Math.sqrt(a) * 0.95;
  const ry = 520 / Math.sqrt(a) * 0.95;
  // keep the ring from collapsing into itself in extreme aspects
  const N = CATEGORIES.length;
  CATEGORIES.forEach((c, i) => {
    const angle = (i / N) * Math.PI * 2 - Math.PI / 2;
    clusterCenters[c.name] = { x: Math.cos(angle) * rx, y: Math.sin(angle) * ry };
  });
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  CATEGORIES.forEach(c => {
    const group = PAPERS.filter(p => p.category === c.name)
      .sort((p, q) => p.day - q.day || p.id.localeCompare(q.id));
    const center = clusterCenters[c.name];
    group.forEach((p, i) => {
      if (group.length === 1) { nodeCluster2D[p.id] = { x: center.x, y: center.y }; return; }
      const r = 25 * Math.sqrt(i + 0.6);
      const ang = i * GOLDEN + (CATEGORIES.indexOf(c) * 0.7);
      nodeCluster2D[p.id] = { x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * r };
    });
  });
}
layoutCluster(1.4);

/* ---------- Lineage tree layout ----------
   One row per month that has papers (oldest at the top). The world width and
   row spacing follow the viewport aspect (tall on phones, wide on desktops);
   crowded rows alternate between 2-3 sub-rows so nodes/labels never collide. */
let TREE_TOP = -300;
let TREE_ROW_STEP = 60;
let treeAspect = 0;
const treeRowY = rowIdx => TREE_TOP + rowIdx * TREE_ROW_STEP;
const treeRows = monthsList.map(m => PAPERS.filter(p => p.month === m)
  .sort((p, q) => p.day - q.day || catIndexMap[p.category] - catIndexMap[q.category] || p.id.localeCompare(q.id)));

function layoutTree(aspect) {
  treeAspect = aspect;
  const a = clamp(aspect, 0.4, 2.4);
  const worldW = clamp(1240 * Math.sqrt(a / 1.6), 640, 1380);
  const n = monthsList.length;
  TREE_ROW_STEP = clamp((worldW / a * 0.85) / Math.max(1, n - 1), 60, 132);
  TREE_TOP = -((n - 1) * TREE_ROW_STEP) / 2;
  treeRows.forEach((row, rowIdx) => {
    const spacing = Math.min(150, worldW / Math.max(1, row.length));
    const subRows = spacing >= 96 ? 1 : (spacing >= 56 ? 2 : 3);
    const amp = Math.min(34, TREE_ROW_STEP * 0.3);
    // spread over the (shorter) sub-row so neighbours in the same sub-row stay `spacing * subRows` apart
    const startX = -((row.length - 1) * spacing) / 2;
    row.forEach((p, col) => {
      const sub = subRows === 1 ? 0 : (col % subRows) - (subRows - 1) / 2;
      nodeTree2D[p.id] = { x: startX + col * spacing, y: treeRowY(rowIdx) + sub * amp };
    });
  });
}
layoutTree(1.6);

function update3DTargets() {
  const wAngle = state.wAxis * Math.PI * 0.75;
  const cosW = Math.cos(wAngle);
  const sinW = Math.sin(wAngle);

  PAPERS.forEach((p, idx) => {
    const n = node3D[p.id];
    let bx = 0, by = 0, bz = 0;

    if (state.proj3d === 'sphere') {
      const R = 235;
      bx = R * Math.sin(n.phi) * Math.cos(n.theta) + n.jx;
      by = R * Math.cos(n.phi) * 0.85 + n.jy;
      bz = R * Math.sin(n.phi) * Math.sin(n.theta) + n.jz;
    } else if (state.proj3d === 'helix') {
      // Chrono-Helix: height and winding follow the real submission date
      const tT = dayFraction(p);
      const cIdx = catIndexMap[p.category];
      const angle = tT * Math.PI * 4.0 + (cIdx / CATEGORIES.length) * Math.PI * 2;
      const radius = 165 + (idx % 4) * 32;
      bx = Math.cos(angle) * radius;
      by = 230 - tT * 460;
      bz = Math.sin(angle) * radius;
    } else {
      // Impact Topography: vertical elevation mapped to citation/lineage impact
      const cIdx = catIndexMap[p.category];
      const cAngle = (cIdx / CATEGORIES.length) * Math.PI * 2;
      const cRad = 210;
      bx = Math.cos(cAngle) * cRad + n.jx * 1.1;
      bz = Math.sin(cAngle) * cRad + n.jz * 1.1;
      by = 175 - n.impact * 35;
    }

    // 4D Hyperplane Rotation mixing 4th coordinate w into (x, y, z)
    const wCoord = n.w * 150;
    n.tx = bx * cosW - wCoord * sinW + n.wx * state.wAxis * 0.35;
    n.ty = by + n.wy * sinW * 0.55;
    n.tz = bz * cosW + wCoord * sinW + n.wz * state.wAxis * 0.35;
  });
}

update3DTargets();
PAPERS.forEach(p => {
  const n = node3D[p.id];
  n.x = n.tx; n.y = n.ty; n.z = n.tz;
});

// Ambient Starfield Dust
const starDust = Array.from({ length: 120 }, (_, i) => ({
  x: (hashNum(i * 5 + 1) - 0.5) * 950,
  y: (hashNum(i * 5 + 2) - 0.5) * 750,
  z: (hashNum(i * 5 + 3) - 0.5) * 950,
  r: 0.6 + hashNum(i * 5 + 4) * 1.1,
  a: 0.1 + hashNum(i * 5 + 5) * 0.22
}));

// Animated Synaptic Impulses along edges
const synapses = [];
PAPERS.forEach(child => {
  child.inherits.forEach((pid, i) => {
    synapses.push({
      from: pid,
      to: child.id,
      t: hashNum(pid.length * 13 + child.id.length * 7 + i),
      speed: 0.0026 + (i % 4) * 0.0005
    });
  });
});
