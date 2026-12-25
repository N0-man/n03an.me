/* ============================================================
   9. POINTER, TOUCH & WHEEL INTERACTIONS (3D + 2D)
   One finger / mouse drag : rotate (3D) or pan (2D)
   Two fingers             : pinch-zoom + drag-pan
   Tap                     : select nearest node (touch-sized hit radius)
   ============================================================ */
const pointers = new Map();           // pointerId -> {x, y}
const dragState = {
  active: false,
  moved: false,
  panning: false,
  draggingNodeId: null,
  lastX: 0,
  lastY: 0,
  startX: 0,
  startY: 0,
  startT: 0,
  pointerType: 'mouse',
  pinchDist: 0,
  pinchMidX: 0,
  pinchMidY: 0
};
const TAP_SLOP_TOUCH = 9;
const TAP_SLOP_MOUSE = 4;

function hitTest(mx, my, touch) {
  const extra = touch ? 24 : 13;
  let best = null;
  let bestScore = Infinity;
  for (let i = screenNodesCache.length - 1; i >= 0; i--) {
    const n = screenNodesCache[i];
    const d = Math.hypot(mx - n.sx, my - n.sy);
    const reach = Math.max(extra, n.r + 5);
    if (d > reach) continue;
    const score = d - n.r * 0.6;            // prefer the node whose body is actually under the pointer
    if (score < bestScore) { best = n; bestScore = score; }
  }
  return best;
}

function twoPointerGeometry() {
  const [a, b] = [...pointers.values()];
  return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}

function applyPinch(ratio, midX, midY, dMidX, dMidY) {
  const rect = canvas.getBoundingClientRect();
  if (state.view === 'neural3d') {
    cam3d.targetZoom = clamp(cam3d.targetZoom * ratio, ZOOM3D.min, ZOOM3D.max);
    cam3d.zoom = cam3d.targetZoom;
    cam3d.panX += dMidX;
    cam3d.panY += dMidY;
  } else if (state.view === 'orbital') {
    orbitalCam.targetZoom = clamp(orbitalCam.targetZoom * ratio, ORBITAL_ZOOM.min, ORBITAL_ZOOM.max);
    orbitalCam.zoom = orbitalCam.targetZoom;
  } else {
    // zoom about the gesture centre so the content under the fingers stays put
    const px = midX - rect.left;
    const py = midY - rect.top;
    const before = screenToWorld2D(px, py);
    cam2d.targetZoom = clamp(cam2d.targetZoom * ratio, ZOOM2D.min, ZOOM2D.max);
    cam2d.zoom = cam2d.targetZoom;
    const after = world2DToScreen(before.wx, before.wy);
    cam2d.x += px - after.sx + dMidX;
    cam2d.y += py - after.sy + dMidY;
  }
}

// Zoom the active view by a factor (wheel, HUD buttons)
function zoomView(factor) {
  switch (state.view) {
    case 'neural3d': cam3d.targetZoom = clamp(cam3d.targetZoom * factor, ZOOM3D.min, ZOOM3D.max); break;
    case 'orbital': orbitalCam.targetZoom = clamp(orbitalCam.targetZoom * factor, ORBITAL_ZOOM.min, ORBITAL_ZOOM.max); break;
    default: cam2d.targetZoom = clamp(cam2d.targetZoom * factor, ZOOM2D.min, ZOOM2D.max);
  }
}

canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointers */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 1) {
    dragState.active = true;
    dragState.moved = false;
    dragState.lastX = dragState.startX = e.clientX;
    dragState.lastY = dragState.startY = e.clientY;
    dragState.startT = performance.now();
    dragState.pointerType = e.pointerType || 'mouse';
    dragState.panning = (e.button === 2 || e.shiftKey);
    dragState.draggingNodeId = null;
    if (state.view === 'cluster2d' && !dragState.panning && dragState.pointerType === 'mouse') {
      const hit = hitTest(mx, my, false);
      if (hit) dragState.draggingNodeId = hit.paper.id;
    }
    cam3d.velX = 0;
    cam3d.velY = 0;
  } else if (pointers.size === 2) {
    // second finger: switch to pinch/pan and cancel any tap
    dragState.moved = true;
    dragState.draggingNodeId = null;
    const g = twoPointerGeometry();
    dragState.pinchDist = g.dist;
    dragState.pinchMidX = g.mx;
    dragState.pinchMidY = g.my;
  }
  tooltipEl.classList.remove('visible');
});

canvas.addEventListener('pointermove', e => {
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size >= 2) {
    const g = twoPointerGeometry();
    applyPinch(g.dist / dragState.pinchDist, g.mx, g.my, g.mx - dragState.pinchMidX, g.my - dragState.pinchMidY);
    dragState.pinchDist = g.dist;
    dragState.pinchMidX = g.mx;
    dragState.pinchMidY = g.my;
    return;
  }

  if (dragState.active && pointers.has(e.pointerId)) {
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    const slop = dragState.pointerType === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH;
    if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > slop) dragState.moved = true;

    if (state.view === 'neural3d') {
      if (dragState.panning) {
        cam3d.panX += dx;
        cam3d.panY += dy;
      } else if (dragState.moved) {
        cam3d.rotY += dx * 0.0065;
        cam3d.rotX += dy * 0.0065;
        cam3d.velY = dx * 0.002;
        cam3d.velX = dy * 0.002;
      }
    } else if (state.view === 'orbital') {
      // spin the rings by dragging around the Sun
      if (dragState.moved) orbitalCam.spin += dx * 0.008;
    } else if (dragState.draggingNodeId && state.view === 'cluster2d') {
      if (dragState.moved) {
        const wPos = screenToWorld2D(mx, my);
        nodeCluster2D[dragState.draggingNodeId].x = wPos.wx;
        nodeCluster2D[dragState.draggingNodeId].y = wPos.wy;
      }
    } else if (dragState.moved) {
      cam2d.x += dx;
      cam2d.y += dy;
    }

    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    tooltipEl.classList.remove('visible');
    return;
  }

  // Hover affordances exist only for mouse / pen
  if (e.pointerType === 'touch') return;
  const hit = hitTest(mx, my, false);
  if (hit) {
    state.hoveredId = hit.paper.id;
    canvas.style.cursor = 'pointer';
    const p = hit.paper;
    const kids = childrenById.get(p.id) || [];
    tooltipEl.innerHTML = `
      <div class="tt-title">${esc(p.title)}</div>
      <div class="tt-meta">
        <span style="color:${CAT_COLOR[p.category]};">● ${esc(p.category)}</span>
        <span>${esc(fmtDate(p.submitted))}</span>
        ${p.orgs.length ? `<span>${esc(p.orgs.slice(0, 2).join(', '))}</span>` : ''}
      </div>
      <div class="tt-lineage">
        <span style="color:#f59e0b;">↑ ${p.inherits.length} Parents</span>
        <span style="color:#22d3ee;">↓ ${kids.length} Children</span>
      </div>`;
    tooltipEl.style.left = `${Math.max(12, Math.min(stageW - 12 - 215, mx + 16))}px`;
    tooltipEl.style.top = `${Math.max(12, Math.min(stageH - 90, my - 18))}px`;
    tooltipEl.classList.add('visible');
  } else {
    state.hoveredId = null;
    canvas.style.cursor = 'grab';
    tooltipEl.classList.remove('visible');
  }
});

function endPointer(e, cancelled) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }

  if (pointers.size === 1) {
    // pinch ended with one finger left: continue as a (non-tap) drag from its position
    const rest = [...pointers.values()][0];
    dragState.lastX = rest.x;
    dragState.lastY = rest.y;
    return;
  }
  if (pointers.size > 0) return;

  const wasActive = dragState.active;
  dragState.active = false;
  dragState.draggingNodeId = null;
  if (!wasActive || cancelled) return;

  const elapsed = performance.now() - dragState.startT;
  if (!dragState.moved && elapsed < 700) {
    const touch = dragState.pointerType !== 'mouse';
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top, touch);
    if (hit) {
      selectPaper(hit.paper.id, false, { open: true });
    }
  }
}
canvas.addEventListener('pointerup', e => endPointer(e, false));
canvas.addEventListener('pointercancel', e => endPointer(e, true));
canvas.addEventListener('pointerleave', e => {
  if (e.pointerType === 'mouse' && !dragState.active) {
    state.hoveredId = null;
    tooltipEl.classList.remove('visible');
  }
});

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.1 : 0.9;
  zoomView(factor);
}, { passive: false });
