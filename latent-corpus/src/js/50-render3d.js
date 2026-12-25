function draw3DHyperplaneGrid() {
  ctx.save();
  const yPlane = state.proj3d === 'topography' ? 185 : 225;

  // Concentric hyperplane rings
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  [140, 260, 380].forEach(rad => {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const pr = project3D(Math.cos(a) * rad, yPlane, Math.sin(a) * rad);
      if (!pr) { started = false; continue; }
      if (!started) { ctx.moveTo(pr.sx, pr.sy); started = true; }
      else ctx.lineTo(pr.sx, pr.sy);
    }
    ctx.stroke();
  });

  // Radial axes
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const p1 = project3D(0, yPlane, 0);
    const p2 = project3D(Math.cos(a) * 380, yPlane, Math.sin(a) * 380);
    if (p1 && p2) {
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function render3DNeural(visible, visibleIds, focusId, ancestors, descendants) {
  // Camera inertia & auto-orbit (all time-based: same speed at 30, 60 or 14 fps)
  if (state.autoOrbit && !dragState.active && pointers.size === 0) {
    cam3d.rotY += 0.0022 * frameK;
  } else if (!dragState.active && pointers.size === 0) {
    cam3d.rotY += cam3d.velY * frameK;
    cam3d.rotX += cam3d.velX * frameK;
    const damp = Math.pow(0.92, frameK);
    cam3d.velX *= damp;
    cam3d.velY *= damp;
  }
  cam3d.rotX = Math.max(-1.35, Math.min(1.35, cam3d.rotX));
  cam3d.zoom += (cam3d.targetZoom - cam3d.zoom) * ease(0.14);

  // Smooth lerp node 3D positions (sphere <-> helix <-> topography transitions)
  const posK = ease(0.085);
  for (let i = 0; i < PAPERS.length; i++) {
    const n = node3D[PAPERS[i].id];
    n.x += (n.tx - n.x) * posK;
    n.y += (n.ty - n.y) * posK;
    n.z += (n.tz - n.z) * posK;
  }

  // 1. Ambient Hyperplane Grid
  draw3DHyperplaneGrid();

  // 2. Faint Starfield Dust: three alpha buckets = three fills instead of 120 (skipped when the device is struggling)
  if (renderQuality < 1) {
    const buckets = [[], [], []];
    for (let i = 0; i < starDust.length; i++) {
      const d = starDust[i];
      const pr = project3D(d.x, d.y, d.z);
      if (!pr) continue;
      const al = Math.max(0.03, Math.min(0.3, d.a * pr.scale));
      buckets[al < 0.1 ? 0 : (al < 0.2 ? 1 : 2)].push(pr.sx, pr.sy, Math.max(0.5, d.r * pr.scale));
    }
    ctx.fillStyle = '#94a3b8';
    [0.06, 0.15, 0.25].forEach((alpha, bi) => {
      const b = buckets[bi];
      if (!b.length) return;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i < b.length; i += 3) { ctx.moveTo(b[i] + b[i + 2], b[i + 1]); ctx.arc(b[i], b[i + 1], b[i + 2], 0, Math.PI * 2); }
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  // Project visible nodes
  const projMap = new Map();
  screenNodesCache = [];
  const sizeK = Math.min(1, 0.62 + 0.38 * fit3d);   // keep nodes tappable on small screens
  const minR = isPhone() ? 3.2 : 2.6;
  const drift = 4 * state.drift;
  for (let i = 0; i < visible.length; i++) {
    const p = visible[i];
    const n = node3D[p.id];
    const breath = Math.sin(animTime * 1.4 + n.phase) * drift;
    const pr = project3D(n.x, n.y + breath, n.z);
    if (pr) {
      const radius = Math.max(minR, (4.2 + n.impact * 0.55) * Math.max(0.48, pr.scale) * sizeK);
      const item = { paper: p, sx: pr.sx, sy: pr.sy, r: radius, scale: pr.scale * fit3d, depth: pr.scale, z: pr.z };
      projMap.set(p.id, item);
      screenNodesCache.push(item);
    }
  }

  // 3. Curved 3D synaptic pathways & animated impulses.
  // Geometry first. Links are stroked one by one on purpose: measured, a single combined path of ~100
  // curves rasterises MUCH slower than 100 small strokes. The tiny dim pulses are one fill (cheap).
  const dimLinks = [], hiLinks = [];
  for (let i = 0; i < synapses.length; i++) {
    const syn = synapses[i];
    if (!visibleIds.has(syn.from) || !visibleIds.has(syn.to)) continue;
    const a = projMap.get(syn.from);
    const b = projMap.get(syn.to);
    if (!a || !b) continue;

    syn.t = (syn.t + syn.speed * frameK) % 1;

    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const dist = Math.hypot(dx, dy) || 1;
    const bow = Math.min(34, dist * 0.16);
    const e = { ax: a.sx, ay: a.sy, bx: b.sx, by: b.sy, cx: (a.sx + b.sx) * 0.5 - (dy / dist) * bow, cy: (a.sy + b.sy) * 0.5 + (dx / dist) * bow, t: syn.t, color: null };

    const isAnc = focusId && ((syn.to === focusId && ancestors.has(syn.from)) || (ancestors.has(syn.to) && ancestors.has(syn.from)));
    const isDesc = focusId && ((syn.from === focusId && descendants.has(syn.to)) || (descendants.has(syn.from) && descendants.has(syn.to)));
    if (isAnc) { e.stroke = 'rgba(245, 158, 11, 0.8)'; e.color = '#fde68a'; hiLinks.push(e); }
    else if (isDesc) { e.stroke = 'rgba(34, 211, 238, 0.8)'; e.color = '#a5f3fc'; hiLinks.push(e); }
    else {
      if (!focusId) e.color = CAT_COLOR[paperById.get(syn.to).category];   // nothing selected: pulses take the category colour
      dimLinks.push(e);
    }
  }
  const dimLook = focusId ? dimEdge({ stroke: 'rgba(100, 116, 139, 0.2)', lw: 0.95 }) : { stroke: 'rgba(100, 116, 139, 0.22)', lw: 1.05 };
  ctx.strokeStyle = dimLook.stroke;
  ctx.lineWidth = dimLook.lw;
  for (let i = 0; i < dimLinks.length; i++) {
    const e = dimLinks[i];
    ctx.beginPath();
    ctx.moveTo(e.ax, e.ay);
    ctx.quadraticCurveTo(e.cx, e.cy, e.bx, e.by);
    ctx.stroke();
  }
  for (let i = 0; i < hiLinks.length; i++) {
    const e = hiLinks[i];
    ctx.beginPath();
    ctx.moveTo(e.ax, e.ay);
    ctx.quadraticCurveTo(e.cx, e.cy, e.bx, e.by);
    ctx.strokeStyle = e.stroke;
    ctx.lineWidth = 2.1;
    ctx.stroke();
  }
  const pulseAt = e => { const u = 1 - e.t; return { x: u * u * e.ax + 2 * u * e.t * e.cx + e.t * e.t * e.bx, y: u * u * e.ay + 2 * u * e.t * e.cy + e.t * e.t * e.by }; };
  {
    if (focusId) {
      ctx.fillStyle = dimLook.pulse;
      ctx.beginPath();
      for (let i = 0; i < dimLinks.length; i++) { const p = pulseAt(dimLinks[i]); ctx.moveTo(p.x + 1.6, p.y); ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2); }
      ctx.fill();
    } else {
      for (let i = 0; i < dimLinks.length; i++) { const p = pulseAt(dimLinks[i]); drawPulse(p, dimLinks[i].color, 1.6); }
    }
  }
  for (let i = 0; i < hiLinks.length; i++) drawPulse(pulseAt(hiLinks[i]), hiLinks[i].color, 2.8);

  // 4. Z-depth sort (back-to-front painter's algorithm) & draw neurons
  screenNodesCache.sort((a, b) => b.z - a.z);

  const directParents = new Set(focusId ? (paperById.get(focusId)?.inherits || []) : []);
  const directChildren = new Set(focusId ? (childrenById.get(focusId) || []) : []);

  for (let i = 0; i < screenNodesCache.length; i++) {
    const item = screenNodesCache[i];
    const p = item.paper;
    const isSel = p.id === state.selectedId;
    const isHov = p.id === state.hoveredId;
    const isAnc = focusId && ancestors.has(p.id);
    const isDesc = focusId && descendants.has(p.id);
    const isDim = focusId && !isSel && !isHov && !isAnc && !isDesc;

    const dof = Math.max(0.3, Math.min(1.0, (item.depth - 0.35) / 0.8));
    ctx.globalAlpha = isDim ? dof * DIM_NODE_ALPHA : dof;

    let color = CAT_COLOR[p.category];
    if (isAnc) color = '#f59e0b';
    if (isDesc) color = '#22d3ee';

    // soft aura: a cached glow sprite instead of a new gradient per node per frame. Background (dim)
    // nodes get a smaller one (less to blend), none at all when the device is struggling.
    if (!isDim) drawGlow(color, item.sx, item.sy, item.r * (isSel || isHov ? 3.8 : 2.5));
    else if (renderQuality < 1) drawGlow(color, item.sx, item.sy, item.r * 1.8);

    // pulsing halo ring for selected/hovered
    if (isSel || isHov) {
      const pulse = 1 + Math.sin(animTime * 4.2) * 0.2;
      ctx.strokeStyle = isSel ? '#f8fafc' : color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r * 1.9 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // bright solid neuron core
    ctx.fillStyle = isSel ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 5. Labels (priority order, overlap-free): selected/hovered > direct lineage > landmarks
  drawNodeLabels(screenNodesCache, focusId, directParents, directChildren, ancestors, descendants, item => {
    return item.depth > 0.78 && item.paper.citations >= 15000;
  });
}

// A node must be big enough for its label: text taller than the dot it names looks wrong.
const MIN_LABEL_R = 4.7;
const labelSize = r => Math.ceil(clamp(5.5 + r * 0.9, 9, 12) * 2) / 2;    // half-pixel steps keep the sprite cache small; rounding UP keeps the 9.7 px floor for MIN_LABEL_R nodes

// Try the label below the node, then above, right, left and the four diagonals.
function placeAround(place, text, item, w, font, color, opts) {
  const { sx, sy, r } = item;
  const gap = r + 4;
  return place(text, sx, sy + r + 13, font, color, opts)
    || place(text, sx, sy - r - 6, font, color, opts)
    || place(text, sx + gap + w / 2 + 3, sy + 4, font, color, opts)
    || place(text, sx - gap - w / 2 - 3, sy + 4, font, color, opts)
    || place(text, sx + gap + w / 2, sy + r + 14, font, color, opts)
    || place(text, sx - gap - w / 2, sy + r + 14, font, color, opts)
    || place(text, sx + gap + w / 2, sy - r - 7, font, color, opts)
    || place(text, sx - gap - w / 2, sy - r - 7, font, color, opts);
}

/* Shared by every view: draws node labels without overlap.
   Priority: selected/hovered > direct lineage > landmarks > everything else.
   state.showAll (labels only) adds a label to every node that is big enough for it (dimmed when it
   is not part of the highlighted lineage). Rules that keep dense graphs readable:
   - only nodes whose centre is on screen are labelled (no pile-up at the edges),
   - a label never covers a highlighted node, nor a nearer node (3D depth order),
   - a label never sits under the control overlays or the axis labels (opts.reserved),
   - always-on labels need node radius >= MIN_LABEL_R, and their font follows the node size.
   Text widths and the label bitmaps are cached (see 40-canvas.js), so a frame costs arithmetic only. */
function drawNodeLabels(items, focusId, directParents, directChildren, ancestors, descendants, isLandmark, showRest, opts) {
  const place = createLabelPlacer((opts && opts.reserved) ? overlays.concat(opts.reserved) : overlays);
  const all = state.showAll;
  const onScreen = it => it.sx >= 0 && it.sx <= stageW && it.sy >= 0 && it.sy <= stageH;
  const tiers = [[], [], [], [], []];
  items.forEach(item => {
    if (!onScreen(item)) return;
    const p = item.paper;
    const isSel = p.id === state.selectedId;
    const isHov = p.id === state.hoveredId;
    const isDirect = directParents.has(p.id) || directChildren.has(p.id);
    const isDim = focusId && !isSel && !isHov && !ancestors.has(p.id) && !descendants.has(p.id);
    const big = item.r >= MIN_LABEL_R;
    if (isSel || isHov) tiers[0].push(item);
    else if (isDirect) tiers[1].push(item);
    else if (!isDim && isLandmark(item)) tiers[2].push(item);
    else if (!isDim && (showRest || all) && big) tiers[3].push(item);
    else if (all && big) tiers[4].push(item);
  });
  // nearer nodes (3D) and bigger papers claim label space first
  const byDepth = (a, b) => (b.depth || 1) - (a.depth || 1) || b.paper.citations - a.paper.citations;
  tiers[2].sort(byDepth); tiers[3].sort(byDepth); tiers[4].sort(byDepth);

  // Discs a background label must not cover: highlighted nodes always, any other node only when it is
  // NEARER than the label's own node (3D). Built once per frame.
  const hl = new Set([...tiers[0], ...tiers[1], ...tiers[2]]);
  const has3d = state.view === 'neural3d';
  const discs = [];
  items.forEach(o => {
    if (!onScreen(o)) return;
    const isHl = hl.has(o);
    if (!isHl && (!has3d || o.r < 3)) return;
    discs.push({ x: o.sx, y: o.sy, r: isHl ? o.r * 1.4 + 3 : o.r * 1.25 + 2, item: o, depth: o.depth || 1, hl: isHl });
  });

  tiers.forEach((tier, ti) => {
    tier.forEach(item => {
      const p = item.paper;
      const isSel = p.id === state.selectedId;
      const isAnc = focusId && ancestors.has(p.id);
      const isDesc = focusId && descendants.has(p.id);
      const dimmed = ti === 4;
      const size = ti === 0 ? 12 : (ti <= 2 ? 11 : labelSize(item.r));
      const font = `${ti === 0 ? '600' : '500'} ${size}px -apple-system, Inter, sans-serif`;
      const color = isSel ? '#ffffff' : (isAnc ? '#fde68a' : (isDesc ? '#a5f3fc' : (dimmed ? '#8b99b1' : '#e2e8f0')));
      ctx.globalAlpha = dimmed ? 0.8 : 1;
      const w = textWidth(font, p.shortTitle);
      placeAround(place, p.shortTitle, item, w, font, color, ti >= 3
        ? { strict: true, discs, self: item, selfDepth: item.depth || 1 }
        : { strict: false });
    });
  });
  ctx.globalAlpha = 1;
}
