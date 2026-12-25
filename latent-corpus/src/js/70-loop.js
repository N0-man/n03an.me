/* ============================================================
   8. MAIN ANIMATION LOOP
   ============================================================ */
function renderFrame(dt = 1 / 60) {
  frameDt = dt;
  frameK = dt * 60;            // 1 at 60 fps, 2 at 30 fps ...: every animation scales by this
  animTime += dt;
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

/* Adaptive quality ("governor"). If frames keep taking > ~19 ms (under ~52 fps) the device cannot keep
   up: step down one level (1: pixel density 1.5, no star dust / dim glows; 2: pixel density 1).
   Link pulses stay on at every level. Motion speed is unaffected because every animation is
   time-based; this only buys smoothness back.
   It only ever steps down and never runs in the automated tests (window.__LC_NO_GOVERNOR). */
let govEma = 1 / 60;
let govSlowFrames = 0;
let govLastChange = 0;
function governor(rawDt, now) {
  if (window.__LC_NO_GOVERNOR || renderQuality >= 2 || rawDt > 0.25) return;   // > 250 ms = tab was hidden, ignore
  govEma += (rawDt - govEma) * 0.08;
  govSlowFrames = govEma > 0.019 ? govSlowFrames + 1 : 0;
  if (govSlowFrames > 60 && now - govLastChange > 2000) {
    renderQuality++;
    govLastChange = now;
    govSlowFrames = 0;
    govEma = 1 / 60;
    resizeCanvas();            // re-allocates the canvas at the lower pixel density
  }
}

let lastFrameTs = 0;
const figureViewerEl = document.getElementById('figure-modal');
function loop(ts) {
  requestAnimationFrame(loop);
  // the full-screen figure viewer is opaque and covers the graph: do not spend battery drawing it
  if (figureViewerEl.classList.contains('open')) { lastFrameTs = ts; return; }
  const raw = lastFrameTs ? (ts - lastFrameTs) / 1000 : 1 / 60;
  lastFrameTs = ts;
  governor(raw, ts);
  renderFrame(clamp(raw, 1 / 240, 0.1));     // never leap more than 100 ms at once (tab switches, long GC pauses)
}
