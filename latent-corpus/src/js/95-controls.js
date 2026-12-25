/* ============================================================
   11. GLOBAL CONTROLS & KEYBOARD SHORTCUTS
   ============================================================ */
// View mode switcher
function resetCamera2D() {
  cam2d.x = 0; cam2d.y = 0; cam2d.zoom = 1; cam2d.targetZoom = 1;
}
// Each view owns its floating control pill
const VIEW_PILLS = {
  neural3d: document.getElementById('hyperplane-pill'),
  orbital: document.getElementById('pill-orbital')
};
document.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.view = btn.dataset.view;
    setDims(false);
    Object.entries(VIEW_PILLS).forEach(([view, el]) => el.classList.toggle('hidden', state.view !== view));
    resetCamera2D();
    recomputeFit();
  });
});

// 3D Projection modes
document.querySelectorAll('.proj-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.proj-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.proj3d = btn.dataset.proj;
    update3DTargets();
  });
});

// 4D W-Axis slider
const wSlider = document.getElementById('w-slider');
const wVal = document.getElementById('w-val');
wSlider.addEventListener('input', () => {
  state.wAxis = Number(wSlider.value) / 100;
  wVal.textContent = state.wAxis.toFixed(2);
  update3DTargets();
});

// Neuron drift: how far the nodes bob up/down while the layout is at rest (1 = full original motion)
const driftSlider = document.getElementById('drift-slider');
const driftVal = document.getElementById('drift-val');
driftSlider.addEventListener('input', () => {
  state.drift = Number(driftSlider.value) / 100;
  driftVal.textContent = `${Math.round(state.drift * 100)}%`;
});

// Slider look: the track fills from the bottom (Drift) or from the centre notch (W, which is bipolar)
function paintSlider(inp) {
  const min = Number(inp.min), max = Number(inp.max);
  const p = ((Number(inp.value) - min) / (max - min)) * 100;
  const lo = inp.dataset.bipolar ? Math.min(p, 50) : 0;
  const hi = inp.dataset.bipolar ? Math.max(p, 50) : p;
  inp.style.setProperty('--lo', `${lo}%`);
  inp.style.setProperty('--hi', `${hi}%`);
}
const dimInputs = [wSlider, driftSlider];
dimInputs.forEach(inp => {
  paintSlider(inp);
  inp.addEventListener('input', () => paintSlider(inp));
  inp.addEventListener('dblclick', () => { inp.value = inp.dataset.default; inp.dispatchEvent(new Event('input')); });
});
document.getElementById('dims-reset').addEventListener('click', () => {
  dimInputs.forEach(inp => { inp.value = inp.dataset.default; inp.dispatchEvent(new Event('input')); });
});

// The two sliders live in a popover anchored UNDER the "W · Drift" chip, with an arrow pointing at it.
// It appears on demand and goes away again: chip toggles it; an outside click, Escape, a view
// change or a few idle seconds close it.
const dimsPanel = document.getElementById('dims-panel');
const dimsBtn = document.getElementById('btn-dims');
const DIMS_IDLE_MS = 5000;
let dimsTimer = 0;
let dimsHeld = false;                      // pointer inside the panel (hover or drag): never auto-hide
function placeDims() {
  if (dimsPanel.classList.contains('hidden')) return;
  const st = stageEl.getBoundingClientRect();
  const cb = dimsBtn.getBoundingClientRect();
  const pw = dimsPanel.offsetWidth;
  const cx = cb.left + cb.width / 2 - st.left;
  const left = clamp(cx - pw / 2, 8, Math.max(8, st.width - pw - 8));
  dimsPanel.style.left = `${Math.round(left)}px`;
  dimsPanel.style.top = `${Math.round(cb.bottom - st.top + 10)}px`;
  dimsPanel.style.setProperty('--arrow-x', `${Math.round(clamp(cx - left, 18, pw - 18))}px`);
}
function armDimsTimer() {
  clearTimeout(dimsTimer);
  if (dimsPanel.classList.contains('hidden') || dimsHeld) return;
  dimsTimer = setTimeout(() => setDims(false), DIMS_IDLE_MS);
}
function setDims(open) {
  dimsPanel.classList.toggle('hidden', !open);
  dimsBtn.classList.toggle('active', open);
  dimsBtn.setAttribute('aria-expanded', String(open));
  if (open) { placeDims(); armDimsTimer(); } else { clearTimeout(dimsTimer); dimsHeld = false; }
}
dimsBtn.addEventListener('click', () => setDims(dimsPanel.classList.contains('hidden')));
dimsPanel.addEventListener('pointerenter', () => { dimsHeld = true; clearTimeout(dimsTimer); });
dimsPanel.addEventListener('pointerleave', () => { dimsHeld = false; armDimsTimer(); });
dimsPanel.addEventListener('pointerdown', () => { dimsHeld = true; clearTimeout(dimsTimer); });
dimsPanel.addEventListener('input', () => { clearTimeout(dimsTimer); });
window.addEventListener('pointerup', () => { if (dimsHeld) { dimsHeld = dimsPanel.matches(':hover'); armDimsTimer(); } });
// keep it glued to the chip when the layout moves (resize, rotation, the chip row scrolling on phones)
window.addEventListener('resize', placeDims);
VIEW_PILLS.neural3d.addEventListener('scroll', placeDims, { passive: true });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(placeDims).observe(stageEl);
document.addEventListener('pointerdown', e => {
  if (!dimsPanel.classList.contains('hidden') && !dimsPanel.contains(e.target) && !dimsBtn.contains(e.target)) setDims(false);
});

// Auto-Orbit & Reset
const orbitBtn = document.getElementById('btn-auto-orbit');
orbitBtn.addEventListener('click', () => {
  state.autoOrbit = !state.autoOrbit;
  orbitBtn.classList.toggle('active', state.autoOrbit);
});

// Orbital Well controls
const orbitalSpeedEl = document.getElementById('orbital-speed');
orbitalSpeedEl.addEventListener('input', () => {
  state.orbitalSpeed = Number(orbitalSpeedEl.value) / 100;
  document.getElementById('orbital-speed-val').textContent = state.orbitalSpeed.toFixed(1) + 'x';
});
const orbitalPauseBtn = document.getElementById('btn-orbital-pause');
orbitalPauseBtn.addEventListener('click', () => {
  state.orbitalPaused = !state.orbitalPaused;
  orbitalPauseBtn.textContent = state.orbitalPaused ? '▶ Resume' : '⏸ Pause';
  orbitalPauseBtn.classList.toggle('active', !state.orbitalPaused);
});
const orbitalPeersBtn = document.getElementById('btn-orbital-peers');
orbitalPeersBtn.addEventListener('click', () => {
  state.orbitalShowPeers = !state.orbitalShowPeers;
  orbitalPeersBtn.classList.toggle('active', state.orbitalShowPeers);
});

// Always-on labels + flowing links (top bar toggle, next to search; also the "L" key)
const flowBtn = document.getElementById('btn-flow');
function setShowAll(on) {
  state.showAll = on;
  flowBtn.setAttribute('aria-checked', String(on));
  flowBtn.classList.toggle('on', on);
  writePref('lc-show-all', on);
}
flowBtn.addEventListener('click', () => setShowAll(!state.showAll));
setShowAll(state.showAll);

function resetCamera() {
  if (state.view === 'orbital') {
    orbitalCam.targetZoom = 1; orbitalCam.spin = 0;
  } else if (state.view === 'neural3d') {
    cam3d.rotX = 0.28; cam3d.rotY = -0.45;
    cam3d.panX = 0; cam3d.panY = 0;
    cam3d.targetZoom = 1.0;
    state.wAxis = 0; wSlider.value = 0; wVal.textContent = '0.00';
    update3DTargets();
  } else {
    resetCamera2D();
  }
}

document.getElementById('hud-reset').addEventListener('click', resetCamera);
document.getElementById('hud-parent').addEventListener('click', stepParent);
document.getElementById('hud-child').addEventListener('click', stepChild);
document.getElementById('hud-zoom-in').addEventListener('click', () => zoomView(1.22));
document.getElementById('hud-zoom-out').addEventListener('click', () => zoomView(1 / 1.22));

// Search & Filters
searchInput.addEventListener('input', () => {
  state.searchQuery = searchInput.value;
  renderStats();
});

function resetFilters() {
  state.activeCategories = new Set(CATEGORIES.map(c => c.name));
  state.activeOrg = null;
  state.searchQuery = '';
  searchInput.value = '';
  state.monthMin = MONTH_MIN; state.monthMax = MONTH_MAX;
  syncMonthSliders();
  renderSidebar();
  renderStats();
  renderInspector();
}
document.getElementById('btn-reset-cats').addEventListener('click', resetFilters);

document.getElementById('btn-clear-org').addEventListener('click', () => {
  state.activeOrg = null;
  renderSidebar();
  renderStats();
  renderInspector();
});
document.getElementById('btn-org-more').addEventListener('click', () => {
  state.showAllOrgs = !state.showAllOrgs;
  renderSidebar();
});

// Month range sliders (indices are offsets from the first month in the data)
const mMinEl = document.getElementById('month-min');
const mMaxEl = document.getElementById('month-max');
function syncMonthSliders() {
  mMinEl.min = mMaxEl.min = 0;
  mMinEl.max = mMaxEl.max = MONTH_MAX - MONTH_MIN;
  mMinEl.value = state.monthMin - MONTH_MIN;
  mMaxEl.value = state.monthMax - MONTH_MIN;
}
mMinEl.addEventListener('input', () => {
  state.monthMin = Math.min(Number(mMinEl.value) + MONTH_MIN, state.monthMax);
  mMinEl.value = state.monthMin - MONTH_MIN;
  renderSidebar();
  renderStats();
});
mMaxEl.addEventListener('input', () => {
  state.monthMax = Math.max(Number(mMaxEl.value) + MONTH_MIN, state.monthMin);
  mMaxEl.value = state.monthMax - MONTH_MIN;
  renderSidebar();
  renderStats();
});

// Figure modal
const modal = document.getElementById('figure-modal');
document.getElementById('modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });

// Keyboard Shortcuts
window.addEventListener('keydown', e => {
  if (document.activeElement === searchInput) {
    if (e.key === 'Escape') searchInput.blur();
    return;
  }
  if (modal.classList.contains('open') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    stepModalFigure(e.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    bodyEl.classList.add('search-open');
    searchInput.focus();
  } else if (e.key === 'l' || e.key === 'L') {
    setShowAll(!state.showAll);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    stepParent();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    stepChild();
  } else if (e.key === 'Escape') {
    // close the top-most overlay first
    if (modal.classList.contains('open')) closeModal();
    else if (!dimsPanel.classList.contains('hidden')) setDims(false);
    else if (bodyEl.classList.contains('drawer-left') || bodyEl.classList.contains('drawer-right')) {
      bodyEl.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded');
    }
  }
});
