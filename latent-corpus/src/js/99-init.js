/* ============================================================
   12. INITIALIZE
   ============================================================ */
document.getElementById('brand-name').textContent = SITE.title;
document.getElementById('brand-sub').textContent = SITE.subtitle || '';
syncMonthSliders();
recomputeFit();
renderSidebar();
renderStats();
renderInspector();
requestAnimationFrame(loop);

// Read-only hook used by tests/behavior.mjs and for debugging in the console.
window.__lc = {
  state,
  cam3d,
  cam2d,
  orbitalCam,
  setShowAll,
  paperCount: PAPERS.length,
  shortTitles: PAPERS.map(p => p.shortTitle),
  nodes: () => screenNodesCache.map(n => ({ id: n.paper.id, short: n.paper.shortTitle, sx: n.sx, sy: n.sy, r: n.r, depth: n.depth, role: n.role })),
  paper: id => paperById.get(id),
  peers: id => peerRank(id),                       // every other paper, most similar first: [{id, score}]
  peerRing: { count: PEER_COUNT, minScore: PEER_MIN_SCORE },
  select: id => selectPaper(id, false, { open: true }),
  frame: renderFrame   // render one frame synchronously (tests don't depend on requestAnimationFrame)
};
