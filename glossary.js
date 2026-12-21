// Hover glossary: highlights domain terms inside expert-level text and shows a plain-English tooltip.
// Sources: scenes[0].glossary (article-specific, written with each briefing) + glossary/<domain>.json (curated per domain).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const domainCache = new Map();

let activeMatcher = null;
// "Context window" / "context windows" / "Context-window" are ONE concept: dedupe on this key.
export const canon = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w)).join(" ");

// Only short ALL-CAPS acronyms (e.g. OS, HR, RL, ATP, C2PA, NPS2, 5-HT2A) are case-sensitive so ordinary words like "it"/"os" never false-match.
const isStrict = (v) => v.length <= 6 && /[A-Z]/.test(v) && v === v.toUpperCase();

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

export function createGlossaryMatcher(domainTerms = [], articleTerms = []) {
  const entries = new Map(); // variant -> { term, def, canon }
  const add = (term, aka, def) => {
    if (!term || !def) return;
    const c = canon(term);
    for (const [k, v] of entries) if (v.canon === c) entries.delete(k); // newer entry replaces older entries of the same concept
    for (const v of [term, ...(aka || [])]) {
      const key = String(v).trim();
      if (key.length < 2) continue;
      entries.set(key, { term, def, canon: c });
      // "context windows" must also catch "context window" (and vice versa via the plural suffix in the regex)
      if (key.length > 5 && /[a-z]s$/i.test(key) && !/(ss|us|is)$/i.test(key) && !entries.has(key.slice(0, -1))) {
        entries.set(key.slice(0, -1), { term, def, canon: c });
      }
    }
  };
  for (const t of domainTerms || []) add(t.term, t.aka, t.def);
  for (const t of articleTerms || []) add(t.term, t.aka, t.def); // article-specific wording wins

  const ci = [], cs = [];
  for (const v of entries.keys()) (isStrict(v) ? cs : ci).push(v);
  const build = (list, flags) => {
    if (!list.length) return null;
    const alts = list.sort((a, b) => b.length - a.length).map((v) => reEsc(v) + (/[A-Za-z]$/.test(v) && v.length > 3 ? "(?:s|es)?" : ""));
    return new RegExp(`(?<![\\w-])(?:${alts.join("|")})(?![\\w-])`, flags);
  };
  const reCI = build(ci, "gi");
  const reCS = build(cs, "g");

  const lookup = (m) => {
    const lc = m.toLowerCase();
    for (const [k, v] of entries) if (k.toLowerCase() === lc) return v;
    const stem = lc.replace(/(es|s)$/, "");
    for (const [k, v] of entries) if (k.toLowerCase() === stem) return v;
    return null;
  };

  const matchTerms = (text, scope = new Set()) => {
    const raw = String(text ?? "");
    if (!raw || (!reCI && !reCS)) return { html: esc(raw), matched: [] };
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
    const out = [], matched = [], seen = scope;
    let pos = 0;
    for (const h of hits) {
      if (h.s < pos) continue;
      const k = h.info.canon || canon(h.info.term);
      if (seen.has(k)) continue;
      seen.add(k);
      matched.push(h.info.term);
      out.push(esc(raw.slice(pos, h.s)));
      out.push(`<span class="gl-term" tabindex="0" role="button" data-gl-term="${esc(h.info.term)}" data-gl-def="${esc(h.info.def)}">${esc(h.txt)}</span>`);
      pos = h.e;
    }
    out.push(esc(raw.slice(pos)));
    return { html: out.join(""), matched };
  };

  return {
    termify: (text, scope = new Set()) => matchTerms(text, scope).html,
    matchTerms,
  };
}

export async function loadGlossary(domainId, articleTerms = []) {
  const dom = await fetchDomain(domainId);
  activeMatcher = createGlossaryMatcher(dom, articleTerms);
}

// Returns HTML-safe markup for `text`, wrapping the first occurrence of each known term.
// Pass the same `scope` Set to every call that belongs to ONE reading section (e.g. the phase cards,
// or one box's expert panel): a concept is highlighted once per scope, not once per paragraph.
export const newScope = () => new Set();
export function termify(text, scope = new Set()) {
  if (!activeMatcher) return esc(String(text ?? ""));
  return activeMatcher.termify(text, scope);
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
