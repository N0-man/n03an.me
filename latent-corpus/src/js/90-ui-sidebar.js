/* ============================================================
   10. UI RENDERING (Sidebar, Stats, Inspector)
   ============================================================ */
function renderStats() {
  const visible = getVisiblePapers();
  const visIds = new Set(visible.map(p => p.id));
  let links = 0;
  visible.forEach(p => p.inherits.forEach(pid => { if (visIds.has(pid)) links++; }));
  document.getElementById('stats-badge').textContent = `${visible.length} papers · ${links} links`;
}

function toggleOrg(org) {
  state.activeOrg = state.activeOrg === org ? null : org;
  renderSidebar();
  renderStats();
  renderInspector();
}

function renderSidebar() {
  const catListEl = document.getElementById('cat-list');
  catListEl.innerHTML = '';
  CATEGORIES.forEach(c => {
    const count = PAPERS.filter(p => p.category === c.name).length;
    const isActive = state.activeCategories.has(c.name);
    const btn = document.createElement('button');
    btn.className = `cat-item ${isActive ? 'active' : 'inactive'}`;
    btn.innerHTML = `
      <span class="cat-left">
        <span class="cat-dot" style="background:${c.color};box-shadow:0 0 8px ${c.color}88;"></span>
        <span class="cat-name">${esc(c.name)}</span>
      </span>
      <span class="cat-count">${count}</span>`;
    btn.addEventListener('click', () => {
      if (state.activeCategories.has(c.name)) {
        if (state.activeCategories.size > 1) state.activeCategories.delete(c.name);
      } else {
        state.activeCategories.add(c.name);
      }
      renderSidebar();
      renderStats();
    });
    catListEl.appendChild(btn);
  });

  // Organisations: top N by paper count (+ the active one, always), expandable
  const orgChipsEl = document.getElementById('org-chips');
  orgChipsEl.innerHTML = '';
  let shown = state.showAllOrgs ? ALL_ORGS : ALL_ORGS.slice(0, ORG_TOP_N);
  if (state.activeOrg && !shown.includes(state.activeOrg)) shown = [state.activeOrg, ...shown];
  shown.forEach(org => {
    const chip = document.createElement('button');
    chip.className = `org-chip ${state.activeOrg === org ? 'active' : ''}`;
    chip.innerHTML = `${esc(org)}<span class="n">${orgCounts.get(org)}</span>`;
    chip.title = org;
    chip.addEventListener('click', () => toggleOrg(org));
    orgChipsEl.appendChild(chip);
  });
  const moreBtn = document.getElementById('btn-org-more');
  if (ALL_ORGS.length > ORG_TOP_N) {
    moreBtn.style.display = 'inline-block';
    moreBtn.textContent = state.showAllOrgs ? 'Show fewer' : `Show all (${ALL_ORGS.length})`;
  } else {
    moreBtn.style.display = 'none';
  }

  document.getElementById('btn-clear-org').style.display = state.activeOrg ? 'inline-block' : 'none';
  document.getElementById('date-label').textContent = `${monthLabel(state.monthMin)} — ${monthLabel(state.monthMax)}`;
}
