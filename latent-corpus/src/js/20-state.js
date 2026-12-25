/* ============================================================
   4. APPLICATION STATE
   ============================================================ */
const state = {
  view: 'neural3d', // 'neural3d' | 'cluster2d' | 'tree2d' | 'orbital'
  proj3d: 'sphere', // 'sphere' | 'helix' | 'topography'
  wAxis: 0,         // -1.0 to 1.0
  drift: 0.5,       // 0..1  how far neurons bob up/down in space (1 = the full original motion; default 50%)
  autoOrbit: true,
  selectedId: paperById.has(SITE.defaultPaper) ? SITE.defaultPaper : PAPERS[0].id,
  hoveredId: null,
  activeCategories: new Set(CATEGORIES.map(c => c.name)),
  activeOrg: null,
  showAllOrgs: false,
  searchQuery: '',
  // Labels only (links always stay visible and flowing):
  // true  = every node that is big enough for its text is labelled, non-highlighted ones dimmed
  // false = only the selected / hovered paper's lineage is labelled
  showAll: readPref('lc-show-all', true),
  // Orbital Well
  orbitalSpeed: 1.0,
  orbitalPaused: false,
  orbitalShowPeers: true,
  monthMin: MONTH_MIN,
  monthMax: MONTH_MAX,
  inspectorTab: 'abstract', // 'abstract' | 'overview'
  parentCycle: 0,
  childCycle: 0
};

function getVisiblePapers() {
  const q = state.searchQuery.trim().toLowerCase();
  return PAPERS.filter(p => {
    if (!state.activeCategories.has(p.category)) return false;
    if (state.activeOrg && !p.orgs.includes(state.activeOrg)) return false;
    if (p.month < state.monthMin || p.month > state.monthMax) return false;
    if (q && !p.hay.includes(q)) return false;
    return true;
  });
}
