/* ============================================================
   3. INDEXING & GRAPH HELPERS
   ============================================================ */
const paperById = new Map(PAPERS.map(p => [p.id, p]));
const childrenById = new Map(PAPERS.map(p => [p.id, []]));

// Validate all inherits references and build reverse adjacency
PAPERS.forEach(p => {
  p.inherits = p.inherits.filter(pid => paperById.has(pid) && pid !== p.id);
  p.inherits.forEach(pid => childrenById.get(pid).push(p.id));
  p.month = monthIndex(p.submitted);
  p.day = dayNumber(p.submitted);
  p.citations = p.citations || 0;
  p.hay = [p.title, p.shortTitle, p.category, (p.tags || []).join(' '), p.orgs.join(' '), p.authors.join(' ')]
    .join(' ').toLowerCase();
});

// Time span is derived from the data: new papers extend it automatically.
const MONTH_MIN = Math.min(...PAPERS.map(p => p.month));
const MONTH_MAX = Math.max(...PAPERS.map(p => p.month));
const DAY_MIN = Math.min(...PAPERS.map(p => p.day));
const DAY_MAX = Math.max(...PAPERS.map(p => p.day));
const dayFraction = p => (p.day - DAY_MIN) / Math.max(1, DAY_MAX - DAY_MIN);
// Months that actually contain papers (one lineage-tree row each)
const monthsList = Array.from(new Set(PAPERS.map(p => p.month))).sort((a, b) => a - b);

// Organisations, most common first
const orgCounts = new Map();
PAPERS.forEach(p => p.orgs.forEach(o => orgCounts.set(o, (orgCounts.get(o) || 0) + 1)));
const ALL_ORGS = Array.from(orgCounts.keys()).sort((a, b) => orgCounts.get(b) - orgCounts.get(a) || a.localeCompare(b));
const ORG_TOP_N = 12;

const ancestorCache = new Map();
const descendantCache = new Map();
function walk(startIds, next) {
  const visited = new Set();
  const stack = [...startIds];
  while (stack.length) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    next(cur).forEach(id => stack.push(id));
  }
  return visited;
}
function getAncestors(id) {
  if (!ancestorCache.has(id)) {
    ancestorCache.set(id, walk(paperById.get(id)?.inherits || [], c => paperById.get(c)?.inherits || []));
  }
  return ancestorCache.get(id);
}
function getDescendants(id) {
  if (!descendantCache.has(id)) {
    descendantCache.set(id, walk(childrenById.get(id) || [], c => childrenById.get(c) || []));
  }
  return descendantCache.get(id);
}
