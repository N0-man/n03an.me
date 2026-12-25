
// which figure of each paper is showing (survives re-rendering, e.g. switching Abstract/Overview)
const figIndexByPaper = new Map();
let modalFigs = [];
let modalIdx = 0;
let modalOnIndex = null;     // tells the panel's carousel which figure the viewer ended on

/* Mouse drag-to-scroll for a scroll-snap track (touch and trackpads already scroll natively).
   Releases snap to the neighbouring slide when dragged far enough. Suppresses the click that
   follows a drag so it does not open / close anything. */
function enableMouseDrag(track, getIndex, snapTo) {
  let drag = null;
  let justDragged = false;
  track.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, sl: track.scrollLeft, idx: getIndex(), moved: false };
    track.style.scrollSnapType = 'none';
    track.style.cursor = 'grabbing';
    try { track.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  });
  track.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 4) drag.moved = true;
    track.scrollLeft = drag.sl - dx;
  });
  const end = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, w = Math.max(1, track.clientWidth);
    track.style.scrollSnapType = '';
    track.style.cursor = '';
    let i = drag.idx;
    if (Math.abs(dx) > w * 0.12) i = drag.idx + (dx < 0 ? 1 : -1);
    justDragged = drag.moved;
    const wasDrag = drag.moved;
    drag = null;
    if (wasDrag) snapTo(Math.max(0, Math.min(track.children.length - 1, i)));
    setTimeout(() => { justDragged = false; }, 0);
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('click', e => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
}

/* Full-screen figure viewer: just the image (nothing around it to shrink it), swipe / drag / arrow keys for
   the next and previous figure, tap the dark area or the X to close. */
const fvTrack = document.getElementById('fv-track');
const fvCount = document.getElementById('fv-count');
let fvTarget = null;         // slide a keyboard/programmatic scroll is heading to (ignore intermediate scroll events)
let fvTimer = 0;

// Each figure sits on a white sheet that is exactly as big as the picture, scaled to the largest size that fits.
function fitFigureSlides() {
  const cs = getComputedStyle(fvTrack.firstElementChild || fvTrack);
  const availW = fvTrack.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = fvTrack.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  fvTrack.querySelectorAll('.fv-fig').forEach(box => {
    const img = box.firstElementChild;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const k = Math.min(availW / img.naturalWidth, availH / img.naturalHeight, 4);
    box.style.width = `${Math.floor(img.naturalWidth * k)}px`;
    box.style.height = `${Math.floor(img.naturalHeight * k)}px`;
  });
}
function setFigureIndex(i) {
  modalIdx = i;
  fvCount.textContent = `${i + 1} / ${modalFigs.length}`;
  if (modalOnIndex) modalOnIndex(i);
}
function openFigureViewer(figs, startIdx, title, onIndex) {
  modalFigs = figs;
  modalOnIndex = onIndex || null;
  fvTarget = null;
  fvTrack.innerHTML = figs.map((im, i) =>
    `<div class="fv-slide" data-i="${i}" role="group" aria-label="Figure ${i + 1} of ${figs.length}"><div class="fv-fig"><img src="${esc(im.src)}" alt="${esc(im.caption || title)}" draggable="false" /></div></div>`).join('');
  fvCount.classList.toggle('hidden', figs.length < 2);
  document.getElementById('figure-modal').classList.add('open');
  fvTrack.scrollLeft = startIdx * fvTrack.clientWidth;
  setFigureIndex(startIdx);
  fvTrack.querySelectorAll('img').forEach(img => {
    if (img.complete) return;
    img.addEventListener('load', fitFigureSlides, { once: true });
  });
  fitFigureSlides();
}
function stepModalFigure(dir) {
  const n = modalFigs.length;
  if (n < 2) return;
  const i = (modalIdx + dir + n) % n;
  fvTarget = i;
  clearTimeout(fvTimer);
  fvTimer = setTimeout(() => { fvTarget = null; }, 900);
  fvTrack.scrollTo({ left: i * fvTrack.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  setFigureIndex(i);
}
fvTrack.addEventListener('scroll', () => {
  const w = Math.max(1, fvTrack.clientWidth);
  if (fvTarget !== null) {
    if (Math.abs(fvTrack.scrollLeft - fvTarget * w) < 3) { fvTarget = null; clearTimeout(fvTimer); }
    return;
  }
  const i = Math.round(fvTrack.scrollLeft / w);
  if (i !== modalIdx && i >= 0 && i < modalFigs.length) setFigureIndex(i);
}, { passive: true });
fvTrack.addEventListener('pointerdown', () => { fvTarget = null; });
fvTrack.addEventListener('wheel', () => { fvTarget = null; }, { passive: true });
// tapping the dark area around the picture closes the viewer
fvTrack.addEventListener('click', e => { if (!e.target.closest('.fv-fig')) closeModal(); });
enableMouseDrag(fvTrack, () => modalIdx, i => stepModalFigure(i - modalIdx));
// rotating the phone / resizing: refit, and stay on the same figure
window.addEventListener('resize', () => {
  if (!document.getElementById('figure-modal').classList.contains('open')) return;
  fitFigureSlides();
  fvTrack.scrollLeft = modalIdx * fvTrack.clientWidth;
});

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
      dots.forEach(d => d.addEventListener('click', () => goTo(Number(d.dataset.i))));
      document.getElementById('fig-carousel').addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(cur - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(cur + 1); }
      });
      if (figIdx) track.scrollLeft = figIdx * track.clientWidth;
      // no arrow buttons over the picture: swipe / trackpad / dots / arrow keys, and drag with a mouse
      enableMouseDrag(track, () => cur, i => goTo(i));
    }
    // a broken file must not leave an empty frame behind
    slides.forEach(sl => sl.querySelector('img').addEventListener('error', () => {
      if (slides.filter(x => x.isConnected).length <= 1) { section.style.display = 'none'; return; }
      sl.remove();
    }));
    const openFigure = i => openFigureViewer(figs, i, p.shortTitle, k => { if (k !== cur && track.isConnected) goTo(k, false); });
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
