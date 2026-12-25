/* ============================================================
   7c. ORBITAL WELL (ego-centric gravity solar system)
   The selected paper is the Sun. Its lineage orbits around it in rings:
   parents, ancestors, children, descendants, and (optionally) semantic peers
   (same category or shared organisation). Selecting another paper warps it
   to the centre. Drag spins the rings, wheel / pinch zooms.
   ============================================================ */
const ORBITAL_ZOOM = { min: 0.6, max: 2.6 };
const orbitalCam = { zoom: 1, targetZoom: 1, spin: 0 };
let orbitalAngle = 0;
// Smoothly interpolated positions relative to the Sun (planets glide when the centre changes)
const orbitalNodePos = {};
PAPERS.forEach((p, idx) => {
  orbitalNodePos[p.id] = {
    x: (hashNum(idx * 3 + 1) - 0.5) * 300,
    y: (hashNum(idx * 3 + 2) - 0.5) * 300,
    impact: Math.min(10, 2.0 + Math.log10(p.citations + 10) * 1.35)
  };
});

function renderOrbitalWell(visible, visibleIds, focusId, ancestors, descendants) {
  orbitalCam.zoom += (orbitalCam.targetZoom - orbitalCam.zoom) * 0.14;
  if (!state.orbitalPaused) orbitalAngle += 0.004 * state.orbitalSpeed;
  const angle0 = orbitalAngle + orbitalCam.spin;
  screenNodesCache = [];

  const centerPaper = paperById.get(state.selectedId) || visible[0] || PAPERS[0];
  if (!centerPaper) return;

  const topPad = isPhone() ? 54 : 62;
  const botPad = isPhone() ? 78 : 70;
  const areaH = stageH - bottomInset();
  const cx = stageW / 2;
  const cy = topPad + (areaH - topPad - botPad) / 2;
  const unitR = Math.max(90, Math.min(stageW, areaH - topPad - botPad) * 0.5) * 0.92 * orbitalCam.zoom;

  // Concentric gravity rings around the centre paper
  const directParents = new Set(centerPaper.inherits);
  const directChildren = new Set(childrenById.get(centerPaper.id) || []);
  const allAnc = getAncestors(centerPaper.id);
  const allDesc = getDescendants(centerPaper.id);

  const ring1 = [], ring2 = [], ring3 = [], ring4 = [];
  const peerPool = new Set();
  visible.forEach(p => {
    if (p.id === centerPaper.id) return;
    if (directParents.has(p.id)) ring1.push(p);
    else if (allAnc.has(p.id)) ring2.push(p);
    else if (directChildren.has(p.id)) ring3.push(p);
    else if (allDesc.has(p.id)) ring4.push(p);
    else peerPool.add(p.id);          // not lineage: a candidate for the semantic-peers ring
  });
  // Semantic peers = the most similar papers by topic (tags + text), NOT by institution; see 12-similarity.js
  const ring5 = state.orbitalShowPeers ? semanticPeers(centerPaper.id, peerPool).map(r => r.paper) : [];

  const rings = [
    { r: unitR * 0.28, label: 'PARENTS',        color: '#f59e0b', list: ring1, dir: 1,  spd: 1.0 },
    { r: unitR * 0.46, label: 'ANCESTORS',      color: '#f59e0b', list: ring2, dir: -1, spd: 0.72 },
    { r: unitR * 0.64, label: 'CHILDREN',       color: '#22d3ee', list: ring3, dir: 1,  spd: 0.58 },
    { r: unitR * 0.80, label: 'DESCENDANTS',    color: '#22d3ee', list: ring4, dir: -1, spd: 0.44 },
    { r: unitR * 0.97, label: 'SEMANTIC PEERS', color: '#64748b', list: ring5, dir: 1,  spd: 0.26 }
  ];

  // 1. Rings
  ctx.save();
  rings.forEach((rg, idx) => {
    if (idx === 4 && !state.orbitalShowPeers) return;
    ctx.strokeStyle = rg.color + (idx === 4 ? '30' : '40');
    ctx.setLineDash(idx === 4 ? [3, 6] : []);
    ctx.lineWidth = idx === 4 ? 1 : 1.15;
    ctx.beginPath();
    ctx.arc(cx, cy, rg.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '600 9px ui-monospace, monospace';
    ctx.fillStyle = rg.color + 'b0';
    ctx.textAlign = 'center';
    if (rg.r > 40) ctx.fillText(rg.label, cx, cy - rg.r - 4);
  });
  ctx.restore();

  // 2. Target slots on each ring, eased towards (planets glide when the Sun changes)
  const targets = new Map();
  targets.set(centerPaper.id, { tx: 0, ty: 0, role: 'sun' });
  const activeList = [centerPaper];
  rings.forEach((rg, rIdx) => {
    rg.list.forEach((p, i) => {
      const baseA = (i / Math.max(1, rg.list.length)) * Math.PI * 2 + rIdx * 0.7;
      const a = baseA + angle0 * rg.dir * rg.spd;
      targets.set(p.id, {
        tx: Math.cos(a) * rg.r,
        ty: Math.sin(a) * rg.r,
        role: rIdx < 2 ? 'anc' : (rIdx < 4 ? 'desc' : 'peer')
      });
      activeList.push(p);
    });
  });

  const phone = isPhone();
  const projMap = new Map();
  activeList.forEach(p => {
    const tgt = targets.get(p.id);
    const pos = orbitalNodePos[p.id];
    pos.x += (tgt.tx - pos.x) * 0.12;
    pos.y += (tgt.ty - pos.y) * 0.12;
    const zk = Math.min(1.25, orbitalCam.zoom);
    const r = tgt.role === 'sun'
      ? Math.max(12, 15 * zk)
      : Math.max(phone ? 4.2 : 4.5, (tgt.role === 'peer' ? 4.8 : 6.2 + pos.impact * 0.35) * zk);
    const item = { paper: p, sx: cx + pos.x, sy: cy + pos.y, r, scale: orbitalCam.zoom, depth: 1, z: 0, role: tgt.role };
    projMap.set(p.id, item);
    screenNodesCache.push(item);
  });
  const sun = projMap.get(centerPaper.id);

  // 3. Radial gravity tethers from the Sun to its lineage, with impulses flowing
  //    parent -> Sun -> child (inheritance direction)
  activeList.forEach(p => {
    if (p.id === centerPaper.id) return;
    const item = projMap.get(p.id);
    if (item.role === 'peer') return;
    const direct = directParents.has(p.id) || directChildren.has(p.id);
    const isAnc = item.role === 'anc';
    ctx.strokeStyle = isAnc ? 'rgba(245, 158, 11, 0.36)' : 'rgba(34, 211, 238, 0.36)';
    ctx.lineWidth = direct ? 1.6 : 0.9;
    ctx.beginPath();
    ctx.moveTo(sun.sx, sun.sy);
    ctx.lineTo(item.sx, item.sy);
    ctx.stroke();

    // Impulses always flow along every tether; the direct lineage is brighter.
    {
      const t = (animTime * 0.42 * (direct ? 1 : 0.7) + hashNum((paperIndex.get(p.id) || 0) * 5 + 2)) % 1;
      const f = isAnc ? t : 1 - t; // ancestors flow into the Sun, descendants flow out of it
      const px = item.sx + (sun.sx - item.sx) * f;
      const py = item.sy + (sun.sy - item.sy) * f;
      drawPulse({ x: px, y: py }, direct ? (isAnc ? '#fde68a' : '#a5f3fc') : PULSE_DIM, direct ? 2.6 : 1.5);
    }
  });

  // 4. Sun + planets
  const allLabelled = state.showAll;
  screenNodesCache.forEach(item => {
    const p = item.paper;
    const isSun = item.role === 'sun';
    const isHov = p.id === state.hoveredId;
    let color = CAT_COLOR[p.category];
    if (item.role === 'anc') color = '#f59e0b';
    if (item.role === 'desc') color = '#22d3ee';

    ctx.save();
    ctx.globalAlpha = item.role === 'peer' && !isHov ? 0.6 : 1.0;

    if (isSun) {
      const pulse = 1 + Math.sin(animTime * 3.2) * 0.12;
      const g = ctx.createRadialGradient(item.sx, item.sy, 2, item.sx, item.sy, item.r * 3.6 * pulse);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, color + 'dd');
      g.addColorStop(0.65, color + '33');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r * 3.6 * pulse, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const g = ctx.createRadialGradient(item.sx, item.sy, 1, item.sx, item.sy, item.r * 2.2);
      g.addColorStop(0, color + 'aa');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isHov || isSun) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isSun ? 2 : 1.5;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r + (isSun ? 4 : 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = isSun ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // 5. Labels. Lineage planets are labelled in both modes; peers only when "always show" is on
  //    and only if the dot is big enough for its text. Overlap-free, Sun first.
  const place = createLabelPlacer(overlays);
  ctx.save();
  const highlighted = screenNodesCache.filter(it => it.role !== 'peer').map(it => ({ x: it.sx, y: it.sy, r: it.r * 1.4 + 3, item: it }));
  const order = [...screenNodesCache].sort((a, b) => {
    const rank = it => (it.role === 'sun' ? 0 : it.paper.id === state.hoveredId ? 1 : it.role === 'peer' ? 3 : 2);
    return rank(a) - rank(b) || b.paper.citations - a.paper.citations;
  });
  order.forEach(item => {
    const p = item.paper;
    if (item.sx < 0 || item.sx > stageW || item.sy < 0 || item.sy > stageH) return;
    const isSun = item.role === 'sun';
    const isHov = p.id === state.hoveredId;
    const peer = item.role === 'peer' && !isHov;
    if (peer && (!allLabelled || item.r < MIN_LABEL_R)) return;
    const size = isSun || isHov ? 12 : (peer ? labelSize(item.r) : 10.5);
    const font = `${isSun || isHov ? '600' : '500'} ${size}px -apple-system, Inter, sans-serif`;
    const color = isSun ? '#ffffff' : (item.role === 'anc' ? '#fde68a' : (item.role === 'desc' ? '#a5f3fc' : '#8b99b1'));
    ctx.globalAlpha = peer ? 0.8 : 1;
    ctx.font = font;
    const w = ctx.measureText(p.shortTitle).width;
    placeAround(place, p.shortTitle, item, w, font, color, { strict: peer, blockers: peer ? highlighted : undefined });
  });
  ctx.restore();

  // empty-state hint when the Sun has no lineage and peers are off
  if (activeList.length === 1) {
    ctx.save();
    ctx.font = '500 12px -apple-system, Inter, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.fillText('No lineage links in the corpus for this paper', cx, cy + unitR * 0.5);
    ctx.restore();
  }
}
