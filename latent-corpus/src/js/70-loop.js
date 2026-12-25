/* ============================================================
   8. MAIN ANIMATION LOOP
   ============================================================ */
function renderFrame() {
  animTime += 0.016;
  computeOverlays();
  ctx.clearRect(0, 0, stageW, stageH);

  const visible = getVisiblePapers();
  const visibleIds = new Set(visible.map(p => p.id));
  const focusId = state.hoveredId && visibleIds.has(state.hoveredId)
    ? state.hoveredId
    : (state.selectedId && visibleIds.has(state.selectedId) ? state.selectedId : null);

  const ancestors = focusId ? getAncestors(focusId) : new Set();
  const descendants = focusId ? getDescendants(focusId) : new Set();

  if (state.view === 'neural3d') {
    render3DNeural(visible, visibleIds, focusId, ancestors, descendants);
  } else if (state.view === 'orbital') {
    renderOrbitalWell(visible, visibleIds, focusId, ancestors, descendants);
  } else {
    render2DGraph(visible, visibleIds, focusId, ancestors, descendants);
  }
}

function loop() {
  requestAnimationFrame(loop);
  renderFrame();
}
