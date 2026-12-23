// zephyrbrief Home: 3-Act Editorial Magazine Layout (Cover Spread -> Spotlight Trio -> Stream + Sticky Rail)
import { DOMAINS, renderTabs } from "./domains.js?v=30";
import { LANG_STORAGE, langOptionsHtml } from "./langs.js?v=40";
import { applyAccent } from "./theme.js?v=30";
import "./auth.js?v=27";
import { renderSponsorSlot } from "./ads.js";
import {
  isPinned, togglePin, getProgress, renderProgressBadgeHtml, mountSavedDrawer,
} from "./reading.js?v=39";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

renderTabs("read.html", { home: true });
applyAccent("#c96442");
mountSavedDrawer();
renderSponsorSlot();

$("#home-count").textContent = DOMAINS.length;
$("#home-date").textContent = new Date().toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric" }) + " · Tech & Markets 1h · Science 4h (PT)";

// Global 180+ language selector synced with reader
const langSel = $("#home-lang");
if (langSel) {
  const curLang = localStorage.getItem(LANG_STORAGE) || "en";
  langSel.innerHTML = langOptionsHtml(curLang);
  langSel.addEventListener("change", () => {
    localStorage.setItem(LANG_STORAGE, langSel.value);
  });
}

const GROUPS = [
  { id: "all", label: "All domains", ids: null },
  { id: "tech", label: "AI & Tech", ids: new Set(["ai", "cybersecurity", "cloud", "chips", "computer", "robotics"]) },
  { id: "life", label: "Life & Health", ids: new Set(["medical", "bio", "neuro", "longevity", "nutrition", "physical-therapy"]) },
  { id: "science", label: "Science & Space", ids: new Set(["physics", "chemistry", "space", "energy"]) },
  { id: "markets", label: "Startups & Finance", ids: new Set(["startups", "finance"]) },
];
let activeGroup = "all";

function ts(item) {
  const t = Date.parse(item.generatedAt || "");
  if (!Number.isNaN(t)) return t;
  const m = String(item.id || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2})(?:-(\d{2}))?/);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3] || "00"}:00Z`) : 0;
}
function ago(t) {
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}
const href = (d, id) => `read.html?d=${encodeURIComponent(d.id)}&ep=${encodeURIComponent(id)}`;
const pubOf = (src) => { const p = String(src || "").split(" — "); return p.length > 1 ? p[p.length - 1] : ""; };
const srcTitleOf = (src) => String(src || "").split(" — ")[0];

function pinBtn(d, item) {
  const on = isPinned(d.id, item.id);
  return `<button type="button" class="ed-pin story-pin-btn${on ? " on" : ""}" data-d="${esc(d.id)}" data-ep="${esc(item.id)}" aria-label="${on ? "Unpin" : "Pin"} article" title="${on ? "Pinned" : "Save for later"}">${on ? "★" : "☆"}</button>`;
}

function circleArt(d, item, cls = "ed-orb") {
  const emoji = esc(d.emoji || "◆");
  if (item.image) {
    return `<div class="${cls}" style="--c:${esc(d.color)}" data-emoji="${emoji}"><img src="${esc(item.image)}" alt="${esc(item.headline)}" loading="lazy"></div>`;
  }
  return `<div class="${cls} ed-orb-fallback" style="--c:${esc(d.color)}"><span>${emoji}</span></div>`;
}

function leadHtml(entry, hook) {
  const { d, item } = entry;
  const { pct } = getProgress(d.id, item.id);
  const pub = pubOf(item.source);
  const dek = hook || srcTitleOf(item.source);
  return (
    `<div class="ed-lead-wrap" style="--c:${esc(d.color)}">` +
      `<a class="ed-lead-link" href="${href(d, item.id)}">` +
        `<div class="ed-lead-copy">` +
          `<div class="ed-eyebrow">` +
            `<span class="ed-dom"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</span>` +
            `<span class="ed-dot-sep">·</span>` +
            `<span class="ed-time">${esc(ago(ts(item)))}</span>` +
            `<span class="ed-lead-badge">Cover story</span>` +
          `</div>` +
          `<h2 class="ed-lead-h">${esc(item.headline)}</h2>` +
          (dek ? `<p class="ed-lead-dek">${esc(dek)}</p>` : "") +
          `<div class="ed-lead-foot">` +
            `<span class="ed-lead-cta">Read &amp; listen →</span>` +
            (pub ? `<span class="ed-pub">${esc(pub)}</span>` : "") +
            renderProgressBadgeHtml(pct) +
          `</div>` +
        `</div>` +
        `<div class="ed-lead-visual">${circleArt(d, item, "ed-orb ed-orb-lg")}</div>` +
      `</a>` +
      pinBtn(d, item) +
    `</div>`
  );
}

function spotlightCardHtml(entry) {
  const { d, item } = entry;
  const { pct } = getProgress(d.id, item.id);
  const pub = pubOf(item.source);
  return (
    `<article class="ed-spot-card" style="--c:${esc(d.color)}">` +
      `<a class="ed-spot-link" href="${href(d, item.id)}">` +
        `<div class="ed-spot-top">` +
          `<div class="ed-eyebrow"><span class="ed-dom"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</span><span class="ed-time">${esc(ago(ts(item)))}</span></div>` +
          circleArt(d, item, "ed-orb ed-orb-md") +
        `</div>` +
        `<h3 class="ed-spot-h">${esc(item.headline)}</h3>` +
        `<p class="ed-spot-src">${esc(srcTitleOf(item.source))}</p>` +
        `<div class="ed-row-foot">${renderProgressBadgeHtml(pct)}${pub ? `<span class="ed-pub">${esc(pub)}</span>` : ""}</div>` +
      `</a>` +
      pinBtn(d, item) +
    `</article>`
  );
}

function streamRowHtml(entry) {
  const { d, item } = entry;
  const { pct } = getProgress(d.id, item.id);
  const pub = pubOf(item.source);
  return (
    `<article class="ed-row" style="--c:${esc(d.color)}">` +
      `<a class="ed-row-link" href="${href(d, item.id)}">` +
        `<div class="ed-row-body">` +
          `<div class="ed-eyebrow">` +
            `<span class="ed-dom"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</span>` +
            `<span class="ed-dot-sep">·</span>` +
            `<span class="ed-time">${esc(ago(ts(item)))}</span>` +
            (pub ? `<span class="ed-dot-sep">·</span><span class="ed-pub">${esc(pub)}</span>` : "") +
          `</div>` +
          `<h3 class="ed-row-h">${esc(item.headline)}</h3>` +
          `<p class="ed-row-dek">${esc(srcTitleOf(item.source))}</p>` +
          `<div class="ed-row-foot">${renderProgressBadgeHtml(pct)}<span class="ed-read-cue">Open briefing →</span></div>` +
        `</div>` +
        circleArt(d, item, "ed-orb ed-orb-sm") +
      `</a>` +
      pinBtn(d, item) +
    `</article>`
  );
}

function railItemHtml(entry) {
  const { d, item, pct } = entry;
  return (
    `<a class="ed-rail-item" href="${href(d, item.id)}" style="--c:${esc(d.color)}">` +
      `<div class="ed-rail-meta"><span class="t-dot" style="--c:${esc(d.color)}"></span><span>${esc(d.name)}</span><span class="ed-time">${pct}%</span></div>` +
      `<div class="ed-rail-h">${esc(item.headline)}</div>` +
    `</a>`
  );
}

function renderFilters() {
  const nav = $("#ed-filters");
  if (!nav) return;
  nav.innerHTML = GROUPS.map((g) =>
    `<button type="button" class="ed-filter-tab${g.id === activeGroup ? " active" : ""}" data-group="${g.id}">${esc(g.label)}</button>`
  ).join("");
  nav.querySelectorAll(".ed-filter-tab").forEach((b) => {
    b.onclick = () => {
      activeGroup = b.dataset.group;
      renderFilters();
      render();
    };
  });
}

function renderDomainPills() {
  const box = $("#domain-pills");
  if (!box) return;
  box.innerHTML = DOMAINS.map((d) =>
    `<a class="ed-dom-pill" href="read.html?d=${encodeURIComponent(d.id)}" style="--c:${esc(d.color)}"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</a>`
  ).join("");
}

function wirePins(root, list) {
  root.querySelectorAll(".story-pin-btn").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const hit = list.find((x) => x.d.id === b.dataset.d && x.item.id === b.dataset.ep);
      if (!hit) return;
      togglePin({
        domainId: hit.d.id, domainName: hit.d.name, domainColor: hit.d.color,
        epId: hit.item.id, headline: hit.item.headline, source: hit.item.source || "", image: hit.item.image || "",
      });
    };
  });
}

let entries = [];
let leadHook = "";
const byDomain = {};

function render() {
  const sorted = [...entries].sort((a, b) => ts(b.item) - ts(a.item));
  if (!sorted.length) {
    $("#home-grid").innerHTML = `<p class="empty">No briefings yet — check back at the top of the hour.</p>`;
    return;
  }

  const grp = GROUPS.find((g) => g.id === activeGroup) || GROUPS[0];
  const filtered = grp.ids ? sorted.filter((e) => grp.ids.has(e.d.id)) : sorted;

  // Act 1: Flagship Cover Spread (always newest overall when on "All", or newest in selected group)
  const lead = filtered[0] || sorted[0];
  $("#ed-lead").hidden = false;
  $("#ed-lead").innerHTML = leadHtml(lead, lead === sorted[0] ? leadHook : "");
  wirePins($("#ed-lead"), sorted);

  // Act 2: Spotlight Trio (next 3 stories when viewing All and >= 4 items exist)
  const showSpot = activeGroup === "all" && filtered.length >= 5;
  const spotItems = showSpot ? filtered.slice(1, 4) : [];
  $("#ed-spotlight").hidden = !showSpot;
  if (showSpot) {
    $("#spotlight-grid").innerHTML = spotItems.map(spotlightCardHtml).join("");
    $("#spotlight-sub").textContent = `${spotItems.map((x) => x.d.name).join(" · ")}`;
    wirePins($("#spotlight-grid"), sorted);
  }

  // Act 3: Editorial Reading Stream
  const streamItems = showSpot ? filtered.slice(4) : filtered.slice(1);
  $("#stream-heading").textContent = activeGroup === "all" ? "Across the frontier" : grp.label;
  $("#grid-sub").textContent = `${streamItems.length} briefing${streamItems.length === 1 ? "" : "s"} · newest first`;
  $("#home-grid").innerHTML = streamItems.length
    ? streamItems.map(streamRowHtml).join("")
    : `<p class="empty">No additional briefings in this group yet.</p>`;
  wirePins($("#home-grid"), sorted);

  // Rail: Continue reading
  const prog = [];
  for (const d of DOMAINS) {
    const list = byDomain[d.id] || [];
    for (const item of list.slice(0, 12)) {
      const { pct } = getProgress(d.id, item.id);
      if (pct > 0 && pct < 100) prog.push({ d, item, pct });
    }
  }
  prog.sort((a, b) => b.pct - a.pct || ts(b.item) - ts(a.item));
  const cont = prog.slice(0, 4);
  $("#continue").hidden = cont.length === 0;
  if (cont.length) $("#continue-grid").innerHTML = cont.map(railItemHtml).join("");
}

async function loadAll() {
  entries = [];
  await Promise.all(DOMAINS.map(async (d) => {
    try {
      const r = await fetch(`episodes/${d.id}/index.json`, { cache: "no-store" });
      const list = r.ok ? await r.json() : [];
      list.sort((a, b) => ts(b) - ts(a));
      byDomain[d.id] = list;
      if (list[0]) entries.push({ d, item: list[0] });
    } catch {}
  }));
  // Fetch lead story's punchy one-line hook so the cover spread reads like a magazine
  const top = [...entries].sort((a, b) => ts(b.item) - ts(a.item))[0];
  if (top) {
    try {
      const r = await fetch(`episodes/${top.d.id}/latest.json`, { cache: "no-store" });
      if (r.ok) {
        const ep = await r.json();
        leadHook = ep?.scenes?.[0]?.explain?.oneLine || ep?.scenes?.[0]?.hook || "";
      }
    } catch {}
  }
  render();
}

renderFilters();
renderDomainPills();
await loadAll();

window.addEventListener("zephyr:pins", render);
window.addEventListener("zephyr:progress", render);
setInterval(loadAll, 10 * 60 * 1000);
