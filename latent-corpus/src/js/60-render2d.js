
/* ============================================================
   7. 2D CLUSTER & LINEAGE TREE CANVAS RENDERERS
   ============================================================ */
function scale2D() {
  return cam2d.zoom * fit2d;
}

// the tree reserves a left gutter for its month labels
function gutter2D() {
  return state.view === 'tree2d' ? 26 : 0;
}

function world2DToScreen(wx, wy) {
  const c = center2d[state.view] || { x: 0, y: 0 };
  const s = scale2D();
  return {
    sx: stageW / 2 + gutter2D() + cam2d.x + (wx - c.x) * s,
    sy: stageH / 2 + 8 + cam2d.y + (wy - c.y) * s
  };
}

function screenToWorld2D(sx, sy) {
  const c = center2d[state.view] || { x: 0, y: 0 };
  const s = scale2D();
  return {
    wx: (sx - stageW / 2 - gutter2D() - cam2d.x) / s + c.x,
    wy: (sy - stageH / 2 - 8 - cam2d.y) / s + c.y
  };
}

function render2DGraph(visible, visibleIds, focusId, ancestors, descendants) {
  cam2d.zoom += (cam2d.targetZoom - cam2d.zoom) * ease(0.16);
  const posMap = state.view === 'cluster2d' ? nodeCluster2D : nodeTree2D;
  const s = scale2D();

  const monthLabels = [];   // lineage-tree axis labels, drawn on top of everything at the end

  // Background helpers
  if (state.view === 'cluster2d') {
    // Soft translucent category cluster halos
    CATEGORIES.forEach(c => {
      if (!state.activeCategories.has(c.name)) return;
      const group = visible.filter(p => p.category === c.name);
      if (!group.length) return;
      let cx = 0, cy = 0;
      group.forEach(p => { cx += posMap[p.id].x; cy += posMap[p.id].y; });
      cx /= group.length; cy /= group.length;
      let maxD = 50;
      group.forEach(p => {
        maxD = Math.max(maxD, Math.hypot(posMap[p.id].x - cx, posMap[p.id].y - cy) + 34);
      });
      const sc = world2DToScreen(cx, cy);
      const r = maxD * s;

      ctx.save();
      ctx.fillStyle = c.color + '11';
      ctx.strokeStyle = c.color + '33';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sc.sx, sc.sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // the name follows its cluster but never piles up on the edge once the cluster is panned away
      if (sc.sx > 0 && sc.sx < stageW && sc.sy - r - 6 > 14 && sc.sy - r - 6 < stageH - 4) {
        const fs = Math.round(clamp(10.5 * Math.sqrt(s / 0.5), 9, 13) * 2) / 2;
        const font = `600 ${fs}px -apple-system, Inter, sans-serif`;
        ctx.font = font;
        ctx.fillStyle = c.color + 'dd';
        ctx.textAlign = 'center';
        const tw = textWidth(font, c.name);
        ctx.fillText(c.name, clamp(sc.sx, tw / 2 + 6, stageW - tw / 2 - 6), sc.sy - r - 6);
      }
      ctx.restore();
    });
  } else {
    // Lineage Tree: one row guide per month that has papers
    ctx.save();
    monthsList.forEach((m, idx) => {
      if (m < state.monthMin || m > state.monthMax) return;
      const sc = world2DToScreen(0, treeRowY(idx));
      if (sc.sy < -20 || sc.sy > stageH + 20) return;
      ctx.strokeStyle = 'rgba(30, 38, 56, 0.9)';
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, sc.sy);
      ctx.lineTo(stageW - 8, sc.sy);
      ctx.stroke();
      ctx.setLineDash([]);

      monthLabels.push({ text: monthLabel(m), x: 10, y: sc.sy - 5 });
    });
    ctx.restore();
  }

  // Build screen cache
  const proj2D = new Map();
  screenNodesCache = [];
  const minR = isPhone() ? 4.2 : 4.5;
  visible.forEach(p => {
    const pt = posMap[p.id];
    const sc = world2DToScreen(pt.x, pt.y);
    const base = 5.5 + Math.log10(p.citations + 10) * 1.3;
    const r = clamp(base * (0.55 + 0.45 * s), minR, 26);
    const item = { paper: p, sx: sc.sx, sy: sc.sy, r, scale: s, depth: 1, z: 0 };
    proj2D.set(p.id, item);
    screenNodesCache.push(item);
  });

  // Curved inheritance links with arrowheads and travelling impulses. Geometry first. Each link and
  // arrowhead is drawn as its own small path on purpose: measured, one combined path of ~100 long curves
  // rasterises far slower than separate strokes. The tiny dim pulses are batched into one fill (cheap).
  const isTree = state.view === 'tree2d';
  const dimLinks = [], hiLinks = [];
  visible.forEach(child => {
    const b = proj2D.get(child.id);
    if (!b) return;
    child.inherits.forEach(pid => {
      if (!visibleIds.has(pid)) return;
      const a = proj2D.get(pid);
      if (!a) return;

      const isAnc = focusId && ((child.id === focusId && ancestors.has(pid)) || (ancestors.has(child.id) && ancestors.has(pid)));
      const isDesc = focusId && ((pid === focusId && descendants.has(child.id)) || (descendants.has(pid) && descendants.has(child.id)));

      let cpX, cpY;
      if (isTree) {
        cpX = (a.sx + b.sx) / 2;
        cpY = (a.sy + b.sy) / 2;
      } else {
        const dx = b.sx - a.sx;
        const dy = b.sy - a.sy;
        const d = Math.hypot(dx, dy) || 1;
        cpX = (a.sx + b.sx) / 2 - (dy / d) * Math.min(28, d * 0.14);
        cpY = (a.sy + b.sy) / 2 + (dx / d) * Math.min(28, d * 0.14);
      }
      // arrowhead near the target
      const angle = Math.atan2(b.sy - cpY, b.sx - cpX);
      const tipX = b.sx - Math.cos(angle) * (b.r + 3);
      const tipY = b.sy - Math.sin(angle) * (b.r + 3);
      const e = {
        ax: a.sx, ay: a.sy, bx: b.sx, by: b.sy, cpX, cpY,
        tipX, tipY,
        w1x: tipX - Math.cos(angle - 0.45) * 6, w1y: tipY - Math.sin(angle - 0.45) * 6,
        w2x: tipX - Math.cos(angle + 0.45) * 6, w2y: tipY - Math.sin(angle + 0.45) * 6,
        t: advanceSyn(pid, child.id)
      };
      if (isAnc) { e.stroke = '#f59e0b'; e.color = '#fde68a'; hiLinks.push(e); }
      else if (isDesc) { e.stroke = '#22d3ee'; e.color = '#a5f3fc'; hiLinks.push(e); }
      else dimLinks.push(e);
    });
  });
  const dimLook = focusId
    ? dimEdge({ stroke: 'rgba(100, 116, 139, 0.26)', lw: 1 })
    : { stroke: 'rgba(100, 116, 139, 0.32)', lw: 1.2, pulse: PULSE_DIM };
  const tracePath = e => {
    ctx.moveTo(e.ax, e.ay);
    if (isTree) ctx.bezierCurveTo(e.ax, e.cpY, e.bx, e.cpY, e.bx, e.by);
    else ctx.quadraticCurveTo(e.cpX, e.cpY, e.bx, e.by);
  };
  const pulseAt = e => (isTree
    ? cubicPoint(e.ax, e.ay, e.ax, e.cpY, e.bx, e.cpY, e.bx, e.by, e.t)
    : quadPoint(e.ax, e.ay, e.cpX, e.cpY, e.bx, e.by, e.t));
  const arrow = e => { ctx.moveTo(e.tipX, e.tipY); ctx.lineTo(e.w1x, e.w1y); ctx.lineTo(e.w2x, e.w2y); ctx.closePath(); };

  // dim links (separate small strokes), then all their pulses in one fill
  ctx.strokeStyle = dimLook.stroke;
  ctx.lineWidth = dimLook.lw;
  dimLinks.forEach(e => { ctx.beginPath(); tracePath(e); ctx.stroke(); });
  ctx.fillStyle = dimLook.stroke;
  dimLinks.forEach(e => { ctx.beginPath(); arrow(e); ctx.fill(); });
  {
    ctx.fillStyle = PULSE_DIM;
    ctx.beginPath();
    dimLinks.forEach(e => { const p = pulseAt(e); ctx.moveTo(p.x + 1.5, p.y); ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2); });
    ctx.fill();
  }
  // highlighted lineage: individually (a handful)
  hiLinks.forEach(e => {
    ctx.strokeStyle = e.stroke;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    tracePath(e);
    ctx.stroke();
    ctx.fillStyle = e.stroke;
    ctx.beginPath();
    arrow(e);
    ctx.fill();
    drawPulse(pulseAt(e), e.color, 2.6);
  });

  // Draw Nodes
  screenNodesCache.forEach(item => {
    const p = item.paper;
    const isSel = p.id === state.selectedId;
    const isHov = p.id === state.hoveredId;
    const isAnc = focusId && ancestors.has(p.id);
    const isDesc = focusId && descendants.has(p.id);
    const isDim = focusId && !isSel && !isHov && !isAnc && !isDesc;

    let color = CAT_COLOR[p.category];
    if (isAnc) color = '#f59e0b';
    if (isDesc) color = '#22d3ee';

    ctx.globalAlpha = isDim ? DIM_NODE_ALPHA : 1;

    if (isSel || isHov) {
      ctx.strokeStyle = isSel ? '#ffffff' : color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, item.r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isSel ? '#ffffff' : color;
    ctx.beginPath();
    ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  // Labels: highlights always, every other label only once zoomed in enough, never overlapping
  const directParents = new Set(focusId ? (paperById.get(focusId)?.inherits || []) : []);
  const directChildren = new Set(focusId ? (childrenById.get(focusId) || []) : []);
  const showRest = s >= (state.view === 'tree2d' ? 0.62 : 0.95);
  const monthRects = monthLabels.map(m => ({ x0: m.x - 4, x1: m.x + textWidth('600 10.5px ui-monospace, monospace', m.text) + 5, y0: m.y - 13, y1: m.y + 5 }));
  drawNodeLabels(screenNodesCache, focusId, directParents, directChildren, ancestors, descendants,
    item => item.paper.citations >= 15000, showRest, { reserved: monthRects });

  // Tree month labels last: always legible, never covered by node labels
  if (monthLabels.length) {
    ctx.save();
    ctx.font = '600 10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    monthLabels.forEach(m => {
      ctx.strokeStyle = 'rgba(7, 9, 15, 0.95)';
      ctx.strokeText(m.text, m.x, m.y);
      ctx.fillStyle = '#a9b6cc';
      ctx.fillText(m.text, m.x, m.y);
    });
    ctx.restore();
  }
}
