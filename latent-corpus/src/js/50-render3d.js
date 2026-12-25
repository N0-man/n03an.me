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
  // Camera inertia & auto-orbit
  if (state.autoOrbit && !dragState.active && pointers.size === 0) {
    cam3d.rotY += 0.0022;
  } else if (!dragState.active && pointers.size === 0) {
    cam3d.rotY += cam3d.velY;
    cam3d.rotX += cam3d.velX;
    cam3d.velX *= 0.92;
    cam3d.velY *= 0.92;
  }
  cam3d.rotX = Math.max(-1.35, Math.min(1.35, cam3d.rotX));
  cam3d.zoom += (cam3d.targetZoom - cam3d.zoom) * 0.14;

  // Smooth lerp node 3D positions
  PAPERS.forEach(p => {
    const n = node3D[p.id];
    n.x += (n.tx - n.x) * 0.085;
    n.y += (n.ty - n.y) * 0.085;
    n.z += (n.tz - n.z) * 0.085;
  });

  // 1. Ambient Hyperplane Grid
  draw3DHyperplaneGrid();

  // 2. Faint Starfield Dust
  ctx.fillStyle = '#94a3b8';
  for (let i = 0; i < starDust.length; i++) {
    const d = starDust[i];
    const pr = project3D(d.x, d.y, d.z);
    if (!pr) continue;
    ctx.globalAlpha = Math.max(0.03, Math.min(0.3, d.a * pr.scale));
    ctx.beginPath();
    ctx.arc(pr.sx, pr.sy, Math.max(0.5, d.r * pr.scale), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Project visible nodes
  const projMap = new Map();
  screenNodesCache = [];
  const sizeK = Math.min(1, 0.62 + 0.38 * fit3d);   // keep nodes tappable on small screens
  const minR = isPhone() ? 3.2 : 2.6;
  visible.forEach(p => {
    const n = node3D[p.id];
    const breath = Math.sin(animTime * 1.4 + n.phase) * 4 * state.drift;
    const pr = project3D(n.x, n.y + breath, n.z);
    if (pr) {
      const radius = Math.max(minR, (4.2 + n.impact * 0.55) * Math.max(0.48, pr.scale) * sizeK);
      const item = { paper: p, sx: pr.sx, sy: pr.sy, r: radius, scale: pr.scale * fit3d, depth: pr.scale, z: pr.z };
      projMap.set(p.id, item);
      screenNodesCache.push(item);
    }
  });

  // 3. Curved 3D Synaptic Pathways & Animated Impulses
  for (let i = 0; i < synapses.length; i++) {
    const syn = synapses[i];
    if (!visibleIds.has(syn.from) || !visibleIds.has(syn.to)) continue;
    const a = projMap.get(syn.from);
    const b = projMap.get(syn.to);
    if (!a || !b) continue;

    syn.t = (syn.t + syn.speed) % 1;

    const isAnc = focusId && ((syn.to === focusId && ancestors.has(syn.from)) || (ancestors.has(syn.to) && ancestors.has(syn.from)));
    const isDesc = focusId && ((syn.from === focusId && descendants.has(syn.to)) || (descendants.has(syn.from) && descendants.has(syn.to)));

    let stroke = 'rgba(100, 116, 139, 0.22)';
    let lineW = 1.05;
    let pulseColor = null;

    if (focusId) {
      if (isAnc) {
        stroke = 'rgba(245, 158, 11, 0.8)';
        lineW = 2.1;
        pulseColor = '#fde68a';
      } else if (isDesc) {
        stroke = 'rgba(34, 211, 238, 0.8)';
        lineW = 2.1;
        pulseColor = '#a5f3fc';
      } else {
        const d = dimEdge({ stroke: 'rgba(100, 116, 139, 0.2)', lw: 0.95 });
        stroke = d.stroke; lineW = d.lw; pulseColor = d.pulse;
      }
    } else {
      pulseColor = CAT_COLOR[paperById.get(syn.to).category];
    }

    const mx = (a.sx + b.sx) * 0.5;
    const my = (a.sy + b.sy) * 0.5;
    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const dist = Math.hypot(dx, dy) || 1;
    const bow = Math.min(34, dist * 0.16);
    const cx = mx - (dy / dist) * bow;
    const cy = my + (dx / dist) * bow;

    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.quadraticCurveTo(cx, cy, b.sx, b.sy);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineW;
    ctx.stroke();

    if (pulseColor) {
      const t = syn.t;
      const inv = 1 - t;
      const px = inv * inv * a.sx + 2 * inv * t * cx + t * t * b.sx;
      const py = inv * inv * a.sy + 2 * inv * t * cy + t * t * b.sy;
      ctx.beginPath();
      ctx.fillStyle = pulseColor;
      ctx.arc(px, py, (isAnc || isDesc) ? 2.8 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Z-Depth Sort (back-to-front painter's algorithm) & Draw Neurons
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
    const alpha = isDim ? dof * 0.34 : dof;

    let color = CAT_COLOR[p.category];
    if (isAnc) color = '#f59e0b';
    if (isDesc) color = '#22d3ee';

    ctx.save();
    ctx.globalAlpha = alpha;

    // Soft outer radial aura
    const auraR = item.r * (isSel || isHov ? 3.8 : 2.5);
    const grad = ctx.createRadialGradient(item.sx, item.sy, item.r * 0.2, item.sx, item.sy, auraR);
    grad.addColorStop(0, color + 'cc');
    grad.addColorStop(0.45, color + '33');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(item.sx, item.sy, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Pulsing halo ring for selected/hovered
    if (isSel || isHov) {
      const pulse = 1 + Math.sin(animTime * 4.2) * 0.2;
      ctx.strokeStyle = isSel ? '#f8fafc' : color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r * 1.9 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Bright solid neuron core
    ctx.fillStyle = isSel ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // 5. Labels (priority order, overlap-free): selected/hovered > direct lineage > landmarks
  drawNodeLabels(screenNodesCache, focusId, directParents, directChildren, ancestors, descendants, item => {
    return item.depth > 0.78 && item.paper.citations >= 15000;
  });
}

// A node must be big enough for its label: text taller than the dot it names looks wrong.
const MIN_LABEL_R = 4.7;
const labelSize = r => clamp(5.5 + r * 0.9, 9, 12);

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
   - always-on labels need node radius >= MIN_LABEL_R, and their font follows the node size. */
function drawNodeLabels(items, focusId, directParents, directChildren, ancestors, descendants, isLandmark, showRest, opts) {
  const place = createLabelPlacer([...(overlays || []), ...((opts && opts.reserved) || [])]);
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

  // discs that a background label must not cover: highlighted nodes, and nodes nearer than it
  const highlighted = [...tiers[0], ...tiers[1], ...tiers[2]].map(it => ({ x: it.sx, y: it.sy, r: it.r * 1.4 + 3, item: it }));
  const discOf = it => ({ x: it.sx, y: it.sy, r: it.r * 1.25 + 2, item: it });
  const nearerThan = item => items.filter(o => o !== item && (o.depth || 1) > (item.depth || 1) * 1.03 && onScreen(o) && o.r >= 3).map(discOf);

  ctx.save();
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
      ctx.font = font;
      const w = ctx.measureText(p.shortTitle).width;
      let blockers;
      if (ti >= 3) {
        blockers = highlighted.filter(d => d.item !== item);
        if (items.some(o => o.depth && o.depth !== 1)) blockers = blockers.concat(nearerThan(item));
      }
      placeAround(place, p.shortTitle, item, w, font, color, { strict: ti >= 3, blockers });
    });
  });
  ctx.restore();
}
