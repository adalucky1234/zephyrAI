// Hover glossary: highlights domain terms inside expert-level text and shows a plain-English tooltip.
// Sources: scenes[0].glossary (article-specific, written with each briefing) + glossary/<domain>.json (curated per domain).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const domainCache = new Map();

let entries = new Map();   // lowercase variant -> { term, def }
let reCI = null, reCS = null;

const isStrict = (v) => v.length <= 4 || (/[A-Z]/.test(v) && v === v.toUpperCase()) || /\d/.test(v);

async function fetchDomain(id) {
  if (domainCache.has(id)) return domainCache.get(id);
  let terms = [];
  try {
    const r = await fetch(`glossary/${encodeURIComponent(id)}.json`);
    if (r.ok) terms = (await r.json()).terms || [];
  } catch {}
  domainCache.set(id, terms);
  return terms;
}

export async function loadGlossary(domainId, articleTerms = []) {
  const dom = await fetchDomain(domainId);
  entries = new Map();
  const add = (term, aka, def) => {
    if (!term || !def) return;
    for (const v of [term, ...(aka || [])]) {
      const key = String(v).trim();
      if (key.length < 2) continue;
      entries.set(key, { term, def });
    }
  };
  for (const t of dom) add(t.term, t.aka, t.def);
  for (const t of articleTerms || []) add(t.term, t.aka, t.def); // article-specific wording wins
  const ci = [], cs = [];
  for (const v of entries.keys()) (isStrict(v) ? cs : ci).push(v);
  const build = (list, flags) => {
    if (!list.length) return null;
    const alts = list.sort((a, b) => b.length - a.length).map((v) => reEsc(v) + (/[A-Za-z]$/.test(v) && v.length > 3 ? "(?:s|es)?" : ""));
    return new RegExp(`(?<![\\w-])(?:${alts.join("|")})(?![\\w-])`, flags);
  };
  reCI = build(ci, "gi");
  reCS = build(cs, "g");
}

function lookup(m) {
  const lc = m.toLowerCase();
  for (const [k, v] of entries) if (k.toLowerCase() === lc) return v;
  const stem = lc.replace(/(es|s)$/, "");
  for (const [k, v] of entries) if (k.toLowerCase() === stem) return v;
  return null;
}

// Returns HTML-safe markup for `text`, wrapping the first occurrence of each known term.
export function termify(text) {
  const raw = String(text ?? "");
  if (!raw || (!reCI && !reCS)) return esc(raw);
  const hits = [];
  for (const re of [reCI, reCS]) {
    if (!re) continue;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(raw))) {
      const info = lookup(m[0]);
      if (info) hits.push({ s: m.index, e: m.index + m[0].length, info, txt: m[0] });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  hits.sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
  const out = [], seen = new Set();
  let pos = 0;
  for (const h of hits) {
    if (h.s < pos) continue;
    const k = h.info.term.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(esc(raw.slice(pos, h.s)));
    out.push(`<span class="gl-term" tabindex="0" role="button" data-gl-term="${esc(h.info.term)}" data-gl-def="${esc(h.info.def)}">${esc(h.txt)}</span>`);
    pos = h.e;
  }
  out.push(esc(raw.slice(pos)));
  return out.join("");
}

let tip = null, tipFor = null, hideT = null;
function ensureTip() {
  if (tip) return tip;
  tip = document.createElement("div");
  tip.className = "gl-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  return tip;
}
function showTip(el) {
  clearTimeout(hideT);
  const t = ensureTip();
  tipFor = el;
  t.innerHTML = `<b class="gl-tip-h">${esc(el.dataset.glTerm)}</b><span class="gl-tip-p">${esc(el.dataset.glDef)}</span><span class="gl-tip-k">Plain-English glossary</span>`;
  t.hidden = false;
  t.style.visibility = "hidden";
  const r = el.getBoundingClientRect();
  const tw = t.offsetWidth, th = t.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(10, Math.min(left, window.innerWidth - tw - 10));
  let top = r.top - th - 10;
  let below = false;
  if (top < 8) { top = r.bottom + 10; below = true; }
  t.style.left = `${Math.round(left + window.scrollX)}px`;
  t.style.top = `${Math.round(top + window.scrollY)}px`;
  t.style.setProperty("--arrow-x", `${Math.round(Math.min(tw - 16, Math.max(16, r.left + r.width / 2 - left)))}px`);
  t.classList.toggle("below", below);
  t.style.visibility = "visible";
  el.setAttribute("aria-describedby", "gl-tip");
  t.id = "gl-tip";
}
function hideTip() {
  clearTimeout(hideT);
  hideT = setTimeout(() => {
    if (tip) tip.hidden = true;
    tipFor?.removeAttribute("aria-describedby");
    tipFor = null;
  }, 90);
}

let mounted = false;
export function mountGlossaryTips() {
  if (mounted) return;
  mounted = true;
  const termOf = (e) => e.target?.closest?.(".gl-term");
  document.addEventListener("mouseover", (e) => { const t = termOf(e); if (t) showTip(t); }, true);
  document.addEventListener("mouseout", (e) => { if (termOf(e)) hideTip(); }, true);
  document.addEventListener("focusin", (e) => { const t = termOf(e); if (t) showTip(t); });
  document.addEventListener("focusout", (e) => { if (termOf(e)) hideTip(); });
  // Touch / click: toggle the tip and keep the click from triggering the surrounding card.
  document.addEventListener("click", (e) => {
    const t = termOf(e);
    if (t) {
      e.stopPropagation();
      if (tipFor === t && tip && !tip.hidden) hideTip(); else showTip(t);
      return;
    }
    if (tip && !tip.hidden && !e.target.closest(".gl-tip")) hideTip();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideTip();
    if ((e.key === "Enter" || e.key === " ") && termOf(e)) { e.preventDefault(); showTip(termOf(e)); }
  });
  window.addEventListener("scroll", () => { if (tip && !tip.hidden) hideTip(); }, { passive: true });
}
