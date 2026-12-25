/* ============================================================
   0. DATA-DERIVED CONFIG + SMALL HELPERS
   SITE, CATEGORIES and PAPERS are generated from data/ by build.mjs
   and injected above this module. Nothing here is hand-listed per
   category, month or paper.
   ============================================================ */
const CAT_COLOR = Object.fromEntries(CATEGORIES.map(c => [c.name, c.color]));

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function esc(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
// "2026-03-30" -> { y: 2026, m: 3, d: 30 } (pure string parsing: no timezone surprises)
function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}
function fmtDate(iso) {
  const { y, m, d } = parseISO(iso);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}
function monthIndex(iso) {
  const { y, m } = parseISO(iso);
  return y * 12 + (m - 1);
}
function monthLabel(idx) {
  return `${MONTH_NAMES[idx % 12]} ${Math.floor(idx / 12)}`;
}
function dayNumber(iso) {
  const { y, m, d } = parseISO(iso);
  return Date.UTC(y, m - 1, d) / 86400000;
}
const fmtNum = n => Number(n).toLocaleString('en-US');

// Layout modes (kept in sync with src/css/90-responsive.css)
const mqDesktop = window.matchMedia('(min-width: 1100px)');
const mqPhone = window.matchMedia('(max-width: 699px)');
const mqShortLandscape = window.matchMedia('(max-width: 699px) and (max-height: 460px)');
const isDesktop = () => mqDesktop.matches;
const isPhone = () => mqPhone.matches;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Tiny persisted UI preferences (localStorage may be unavailable: private mode, file://, tests)
function readPref(key, fallback) {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch (_) { return fallback; }
}
function writePref(key, on) {
  try { window.localStorage.setItem(key, on ? '1' : '0'); } catch (_) { /* ignore */ }
}
