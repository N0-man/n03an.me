/* ============================================================
   3b. SEMANTIC SIMILARITY  (the "semantic peers" ring of the Orbital Well)
   score(a, b) = 0.55 * 3 * cosine( TF-IDF of tags x3 + title x2 + editorial summary + first 70
                                    words of the abstract )
               + 0.35 * topic-tag overlap (shared tags / the smaller tag set)
               + 0.10 * same category
   Institutions are deliberately NOT used: sharing an author's university says nothing about topic.
   Pure function of the data (no randomness), computed lazily per paper.
   ============================================================ */
const SIM_STOP = new Set(('the a an of and or to in on for with is are be by as at from that this these those it its we our can not but ' +
  'which their they more than such into via using use used also have has been over under between both each other new two one how what when ' +
  'while without within across among model models language large paper show shows method approach results performance training learning data ' +
  'based propose present introduce').split(' '));
const simTokens = text => (String(text).toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).filter(w => !SIM_STOP.has(w));

const SIM = (() => {
  const counts = new Map();
  const df = new Map();
  PAPERS.forEach(p => {
    const c = new Map();
    const add = (text, weight) => simTokens(text).forEach(w => c.set(w, (c.get(w) || 0) + weight));
    add((p.tags || []).join(' '), 3);
    add(p.title, 2);
    add(p.summary || '', 1);
    add(String(p.abstract).split(/\s+/).slice(0, 70).join(' '), 1);
    counts.set(p.id, c);
    c.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1));
  });
  const N = PAPERS.length;
  const vec = new Map();
  PAPERS.forEach(p => {
    const v = new Map();
    counts.get(p.id).forEach((tf, w) => {
      const d = df.get(w);
      if (d > 1 && d < N * 0.35) v.set(w, (1 + Math.log(tf)) * Math.log(N / d));   // drop one-off and ubiquitous words
    });
    let n = 0; v.forEach(x => { n += x * x; });
    n = Math.sqrt(n) || 1;
    v.forEach((x, w) => v.set(w, x / n));
    vec.set(p.id, v);
  });
  return { vec, tags: new Map(PAPERS.map(p => [p.id, new Set((p.tags || []).map(t => t.toLowerCase()))])) };
})();

function similarity(a, b) {
  let [va, vb] = [SIM.vec.get(a.id), SIM.vec.get(b.id)];
  if (va.size > vb.size) [va, vb] = [vb, va];
  let cos = 0;
  va.forEach((x, w) => { const y = vb.get(w); if (y) cos += x * y; });
  const ta = SIM.tags.get(a.id), tb = SIM.tags.get(b.id);
  let shared = 0; ta.forEach(t => { if (tb.has(t)) shared++; });
  const tagOverlap = shared / Math.max(1, Math.min(ta.size, tb.size));
  return 0.55 * 3 * cos + 0.35 * tagOverlap + (a.category === b.category ? 0.10 : 0);
}

// Every other paper, most similar first (ties: more cited, then id), cached per paper.
const peerRankCache = new Map();
function peerRank(id) {
  if (!peerRankCache.has(id)) {
    const me = paperById.get(id);
    peerRankCache.set(id, PAPERS.filter(p => p.id !== id)
      .map(p => ({ id: p.id, score: similarity(me, p) }))
      .sort((x, y) => y.score - x.score || paperById.get(y.id).citations - paperById.get(x.id).citations || (x.id < y.id ? -1 : 1)));
  }
  return peerRankCache.get(id);
}

const PEER_COUNT = 10;        // ring size
const PEER_MIN_SCORE = 0.2;   // below this a paper is not "similar", unless the ring would have fewer than 3
// Peers of `id` among `allowed` (a Set of ids: the visible papers minus the paper's own lineage).
function semanticPeers(id, allowed) {
  const pool = peerRank(id).filter(r => allowed.has(r.id));
  const strong = pool.filter(r => r.score >= PEER_MIN_SCORE).slice(0, PEER_COUNT);
  return (strong.length >= 3 ? strong : pool.slice(0, 3)).map(r => ({ paper: paperById.get(r.id), score: r.score }));
}
