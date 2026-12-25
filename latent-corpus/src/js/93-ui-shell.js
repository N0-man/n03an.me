/* ============================================================
   10b. SHELL: drawers (tablet), bottom sheet (phone), search
   Desktop (>=1100px) shows both side panels permanently; below that the
   filters become a left drawer and the details a right drawer (tablet) or
   a bottom sheet (phone). Classes live on <body> so CSS owns the layout.
   ============================================================ */
const bodyEl = document.body;
const sidebarEl = document.getElementById('sidebar');

function closeModal() { document.getElementById('figure-modal').classList.remove('open'); }

function openSidebar() {
  if (isDesktop()) { sidebarEl.classList.remove('collapsed'); return; }
  bodyEl.classList.remove('drawer-right', 'sheet-expanded');
  bodyEl.classList.add('drawer-left');
}
function closeSidebar() {
  bodyEl.classList.remove('drawer-left');
  if (isDesktop()) sidebarEl.classList.add('collapsed');
}
function toggleSidebar() {
  if (isDesktop()) sidebarEl.classList.toggle('collapsed');
  else bodyEl.classList.contains('drawer-left') ? closeSidebar() : openSidebar();
}

function openInspector() {
  if (isDesktop()) return;
  bodyEl.classList.remove('drawer-left');
  bodyEl.classList.add('drawer-right');
}
function closeInspector() {
  bodyEl.classList.remove('drawer-right', 'sheet-expanded');
}
function toggleInspector() {
  bodyEl.classList.contains('drawer-right') ? closeInspector() : openInspector();
}
function toggleSheet() {
  bodyEl.classList.toggle('sheet-expanded');
}

function closeAllOverlays() {
  closeModal();
  bodyEl.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded', 'search-open');
}

document.getElementById('btn-toggle-sidebar').addEventListener('click', toggleSidebar);
document.getElementById('btn-close-sidebar').addEventListener('click', closeSidebar);
document.getElementById('btn-toggle-inspector').addEventListener('click', toggleInspector);
document.getElementById('btn-close-inspector').addEventListener('click', closeInspector);
document.getElementById('sheet-handle').addEventListener('click', toggleSheet);
document.getElementById('scrim').addEventListener('click', () => {
  bodyEl.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded');
});

// Phone: the search field expands over the top bar
const searchInput = document.getElementById('search-input');
document.getElementById('btn-search').addEventListener('click', () => {
  bodyEl.classList.add('search-open');
  searchInput.focus();
});
searchInput.addEventListener('blur', () => {
  if (isPhone()) setTimeout(() => bodyEl.classList.remove('search-open'), 120);
});
searchInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') searchInput.blur();
});

// Crossing a breakpoint (rotation, split view...) must never leave a stale overlay behind
[mqDesktop, mqPhone].forEach(mq => mq.addEventListener('change', () => {
  bodyEl.classList.remove('drawer-left', 'drawer-right', 'sheet-expanded', 'search-open');
  sidebarEl.classList.remove('collapsed');
  setTimeout(resizeCanvas, 50);
}));
