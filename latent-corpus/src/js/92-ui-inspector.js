
// which figure of each paper is showing (survives re-rendering, e.g. switching Abstract/Overview)
const figIndexByPaper = new Map();
let modalFigs = [];
let modalIdx = 0;

function renderFigureModal() {
  const im = modalFigs[modalIdx];
  const multi = modalFigs.length > 1;
  document.getElementById('modal-title').textContent = `${modalTitle} — Figure${multi ? ` ${modalIdx + 1} / ${modalFigs.length}` : ''}`;
  document.getElementById('modal-figure-container').innerHTML =
    `<div class="modal-stage"><img src="${esc(im.src)}" alt="${esc(im.caption || modalTitle)}" />${multi ? '<button class="car-nav prev" id="modal-prev" aria-label="Previous figure">‹</button><button class="car-nav next" id="modal-next" aria-label="Next figure">›</button>' : ''}</div>${im.caption ? `<div class="figure-caption">${esc(im.caption)}</div>` : ''}`;
  if (multi) {
    document.getElementById('modal-prev').addEventListener('click', () => stepModalFigure(-1));
    document.getElementById('modal-next').addEventListener('click', () => stepModalFigure(1));
  }
}
let modalTitle = '';
function stepModalFigure(dir) {
  if (modalFigs.length < 2) return;
  modalIdx = (modalIdx + dir + modalFigs.length) % modalFigs.length;
  renderFigureModal();
}

function renderInspector() {
  // remember the figure currently on screen (read the live scroll position: a swipe's scroll event may not have been delivered yet)
  const oldCar = document.getElementById('fig-carousel');
  if (oldCar && oldCar.dataset.pid) {
    const t = oldCar.querySelector('.car-track');
    if (oldCar.dataset.lock) figIndexByPaper.set(oldCar.dataset.pid, Number(oldCar.dataset.cur) || 0);   // button scroll still animating
    else if (t && t.clientWidth) figIndexByPaper.set(oldCar.dataset.pid, Math.round(t.scrollLeft / t.clientWidth));
  }
  const body = document.getElementById('inspector-body');
  const p = paperById.get(state.selectedId) || PAPERS[0];
  const figs = p.images || [];
  const figIdx = Math.min(figIndexByPaper.get(p.id) || 0, Math.max(0, figs.length - 1));
  const color = CAT_COLOR[p.category];
  const parents = p.inherits.map(id => paperById.get(id)).filter(Boolean);
  const children = (childrenById.get(p.id) || []).map(id => paperById.get(id)).filter(Boolean);
  const cf = p.conference;

  const venueText = cf ? [cf.name, cf.track, cf.site].filter(Boolean).map(esc).join(' · ') : '';
  const metaChips = [
    cf ? (cf.url
      ? `<a class="meta-chip venue" href="${esc(cf.url)}" target="_blank" rel="noopener">${venueText} ↗</a>`
      : `<span class="meta-chip venue">${venueText}</span>`) : '',
    `<span class="meta-chip">Citations <b>${fmtNum(p.citations)}</b></span>`,
    p.xLikes != null ? `<span class="meta-chip">X likes <b>${fmtNum(p.xLikes)}</b></span>` : '',
    p.pdfPages != null ? `<span class="meta-chip">PDF <b>${p.pdfPages}</b> pp</span>` : ''
  ].join('');

  const chip = (pr, dir) => `<button class="lineage-chip ${dir}" data-select="${esc(pr.id)}">${dir === 'parent' ? '↑' : '↓'} ${esc(pr.shortTitle)} <span class="d">${esc(pr.submitted.slice(0, 7))}</span></button>`;

  const hasOverview = !!(p.overview && p.overview.trim());
  const tab = state.inspectorTab === 'overview' ? 'overview' : 'abstract';
  const abstractHtml = p.abstract.trim().split(/\n\s*\n/).map(par => `<p>${esc(par.replace(/\s+/g, ' ').trim())}</p>`).join('');
  const tabBody = tab === 'abstract'
    ? `<div class="abstract-text" id="tab-body">${abstractHtml}</div>`
    : (hasOverview
      ? `<div class="md" id="tab-body">${renderMarkdown(p.overview)}</div>`
      : `<p class="md-empty" id="tab-body">No AI overview on alphaXiv for this paper.</p>`);

  body.innerHTML = `
    <div class="insp-top-meta">
      <span class="cat-pill" style="color:${color};background:${color}18;border-color:${color}44;">
        <span class="cat-dot" style="background:${color};"></span>${esc(p.category)}
      </span>
      <span class="year-badge">${esc(fmtDate(p.submitted))}</span>
    </div>

    <h2 class="insp-title">${esc(p.title)}</h2>
    ${p.summary ? `<p class="insp-summary">${esc(p.summary)}</p>` : ''}

    ${p.orgs.length ? `<div class="insp-orgs">
      ${p.orgs.map(o => `<button class="insp-org-badge ${state.activeOrg === o ? 'active' : ''}" data-org="${esc(o)}">${esc(o)}</button>`).join('')}
    </div>` : ''}

    <div class="authors-row">
      ${p.authors.map((a, idx) => {
        const initials = a.split(/\s+/).map(s => s[0]).join('').slice(0, 2).toUpperCase();
        const avColor = CATEGORIES[(idx * 3 + catIndexMap[p.category]) % CATEGORIES.length].color;
        return `<span class="author-chip"><span class="author-avatar" style="background:${avColor};">${esc(initials)}</span>${esc(a)}</span>`;
      }).join('')}
      ${p.authorCount > p.authors.length ? `<span class="author-chip more">+${fmtNum(p.authorCount - p.authors.length)} more</span>` : ''}
    </div>

    <div class="meta-row">${metaChips}</div>
    ${(p.tags && p.tags.length) ? `<div class="tag-row">${p.tags.map(t => `<span class="tag-chip">${esc(t)}</span>`).join('')}</div>` : ''}

    ${figs.length ? `
    <div class="insp-section" id="figure-section">
      <div class="insp-label">
        <span>Paper Figure${figs.length > 1 ? ` <span class="fig-count" id="fig-count">${figIdx + 1} / ${figs.length}</span>` : ''}</span>
        <button class="expand-btn" id="btn-expand-figure">Expand</button>
      </div>
      <div class="carousel${figs.length > 1 ? ' multi' : ''}" id="fig-carousel" data-pid="${esc(p.id)}" tabindex="${figs.length > 1 ? 0 : -1}" aria-roledescription="carousel" aria-label="Figures from the paper">
        <div class="car-track" id="car-track">
          ${figs.map((im, i) => `<div class="car-slide" data-i="${i}" role="group" aria-label="Figure ${i + 1} of ${figs.length}"><button class="figure-card" data-i="${i}" aria-label="Expand figure ${i + 1}"><img ${i === 0 ? 'id="figure-img"' : ''} src="${esc(im.src)}" alt="${esc(im.caption || p.title)}" ${i === 0 ? '' : 'loading="lazy"'} /></button></div>`).join('')}
        </div>
        ${figs.length > 1 ? `
        <button class="car-nav prev" id="car-prev" aria-label="Previous figure">‹</button>
        <button class="car-nav next" id="car-next" aria-label="Next figure">›</button>
        <div class="car-dots" id="car-dots">${figs.map((_, i) => `<button class="car-dot${i === figIdx ? ' active' : ''}" data-i="${i}" aria-label="Figure ${i + 1}"></button>`).join('')}</div>` : ''}
      </div>
      <div class="figure-caption" id="fig-caption">${figs[figIdx].caption ? esc(figs[figIdx].caption) : ''}</div>
    </div>` : ''}

    <div class="insp-section">
      <div class="insp-label"><span style="color:#f59e0b;">↑ Inherited From (${parents.length})</span></div>
      <div class="lineage-chips">
        ${parents.length ? parents.map(pr => chip(pr, 'parent')).join('') : '<span class="lineage-empty">Foundational root paper in corpus</span>'}
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-label"><span style="color:#22d3ee;">↓ Evolved Into (${children.length})</span></div>
      <div class="lineage-chips">
        ${children.length ? children.map(ch => chip(ch, 'child')).join('') : '<span class="lineage-empty">Frontier leaf paper in corpus</span>'}
      </div>
    </div>

    <div class="insp-section">
      <div class="tabs-bar" role="tablist">
        <button class="tab-btn ${tab === 'abstract' ? 'active' : ''}" role="tab" data-tab="abstract">Abstract</button>
        <button class="tab-btn ${tab === 'overview' ? 'active' : ''}" role="tab" data-tab="overview">Overview</button>
      </div>
      ${tabBody}
    </div>

    <div class="insp-section">
      <div class="action-row">
        <a class="action-btn" href="${esc(p.paperUrl)}" target="_blank" rel="noopener">alphaXiv ↗</a>
        ${p.arxivUrl ? `<a class="action-btn" href="${esc(p.arxivUrl)}" target="_blank" rel="noopener">arXiv ↗</a>` : ''}
        ${p.repoUrl ? `<a class="action-btn" href="${esc(p.repoUrl)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
        ${p.projectUrl ? `<a class="action-btn" href="${esc(p.projectUrl)}" target="_blank" rel="noopener">Project ↗</a>` : ''}
        <button class="action-btn full" id="btn-copy-bibtex">Copy BibTeX</button>
      </div>
    </div>
  `;
  body.scrollTop = 0;

  // Wire Inspector events
  body.querySelectorAll('[data-org]').forEach(btn => btn.addEventListener('click', () => toggleOrg(btn.dataset.org)));
  body.querySelectorAll('[data-select]').forEach(btn => btn.addEventListener('click', () => selectPaper(btn.dataset.select, true)));
  body.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.inspectorTab = btn.dataset.tab;
      const keep = body.scrollTop;
      renderInspector();
      body.scrollTop = keep;
    });
  });

  if (figs.length) {
    const track = document.getElementById('car-track');
    const section = document.getElementById('figure-section');
    const car = document.getElementById('fig-carousel');
    let cur = figIdx;
    car.dataset.cur = String(cur);
    let lock = null;           // target slide of an in-flight button/dot scroll (ignore its intermediate scroll events)
    let lockTimer = 0;
    const release = () => { lock = null; clearTimeout(lockTimer); delete car.dataset.lock; };
    const slides = [...track.querySelectorAll('.car-slide')];
    const dots = [...document.querySelectorAll('#car-dots .car-dot')];
    // This carousel only ever touches its own elements, and stops once the inspector has re-rendered
    // (a late scroll event from a replaced carousel must not write into the new one).
    const cntEl = document.getElementById('fig-count');
    const capEl = document.getElementById('fig-caption');
    const syncUI = i => {
      if (!track.isConnected) return;
      cur = i;
      car.dataset.cur = String(i);
      figIndexByPaper.set(p.id, i);
      if (cntEl) cntEl.textContent = `${i + 1} / ${figs.length}`;
      dots.forEach((d, k) => d.classList.toggle('active', k === i));
      capEl.textContent = figs[i].caption || '';
    };
    const goTo = (i, smooth = true) => {
      i = (i + figs.length) % figs.length;
      lock = i;
      car.dataset.lock = '1';
      clearTimeout(lockTimer);
      lockTimer = setTimeout(release, 900);
      track.scrollTo({ left: i * track.clientWidth, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
      syncUI(i);
    };
    // native swipe / trackpad scrolling drives the counter, dots and caption
    track.addEventListener('scroll', () => {
      if (!track.isConnected) return;
      if (lock !== null) {
        if (Math.abs(track.scrollLeft - lock * track.clientWidth) < 3) release();
        return;
      }
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (i !== cur && i >= 0 && i < figs.length) syncUI(i);
    }, { passive: true });
    track.addEventListener('pointerdown', release);
    track.addEventListener('wheel', release, { passive: true });
    if (figs.length > 1) {
      document.getElementById('car-prev').addEventListener('click', () => goTo(cur - 1));
      document.getElementById('car-next').addEventListener('click', () => goTo(cur + 1));
      dots.forEach(d => d.addEventListener('click', () => goTo(Number(d.dataset.i))));
      document.getElementById('fig-carousel').addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(cur - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(cur + 1); }
      });
      if (figIdx) track.scrollLeft = figIdx * track.clientWidth;
    }
    // a broken file must not leave an empty frame behind
    slides.forEach(sl => sl.querySelector('img').addEventListener('error', () => {
      if (slides.filter(x => x.isConnected).length <= 1) { section.style.display = 'none'; return; }
      sl.remove();
    }));
    const openFigure = i => {
      modalFigs = figs;
      modalIdx = i;
      modalTitle = p.shortTitle;
      renderFigureModal();
      document.getElementById('figure-modal').classList.add('open');
    };
    document.getElementById('btn-expand-figure').addEventListener('click', () => openFigure(cur));
    track.querySelectorAll('.figure-card').forEach(btn => btn.addEventListener('click', () => openFigure(Number(btn.dataset.i))));
  }

  const copyBtn = document.getElementById('btn-copy-bibtex');
  copyBtn.addEventListener('click', () => {
    const done = () => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy BibTeX'; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(p.bibtex).then(done, () => { legacyCopy(p.bibtex); done(); });
    } else {
      legacyCopy(p.bibtex);
      done();
    }
  });
}

function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (_) { /* ignore */ }
  document.body.removeChild(ta);
}

function selectPaper(id, center = false, opts = {}) {
  if (!paperById.has(id)) return;
  state.selectedId = id;
  state.parentCycle = 0;
  state.childCycle = 0;
  renderInspector();
  if (opts.open) openInspector();

  if (center && state.view !== 'neural3d') {
    const pos = state.view === 'cluster2d' ? nodeCluster2D[id] : nodeTree2D[id];
    const c = center2d[state.view];
    const s = cam2d.targetZoom * fit2d;
    if (cam2d.targetZoom > 1.2) {
      cam2d.x = -(pos.x - c.x) * s;
      cam2d.y = -(pos.y - c.y) * s;
    }
  }
}

function stepParent() {
  const p = paperById.get(state.selectedId);
  if (!p || !p.inherits.length) return;
  const nextId = p.inherits[state.parentCycle % p.inherits.length];
  state.parentCycle++;
  selectPaper(nextId, true);
}

function stepChild() {
  const kids = childrenById.get(state.selectedId) || [];
  if (!kids.length) return;
  const nextId = kids[state.childCycle % kids.length];
  state.childCycle++;
  selectPaper(nextId, true);
}
