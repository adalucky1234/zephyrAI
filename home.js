// zephyrbrief Home: latest article from every domain + reading streak + continue reading.
import { DOMAINS, renderTabs } from "./domains.js?v=30";
import { applyAccent } from "./theme.js?v=30";
import "./auth.js?v=27";
import { renderSponsorSlot } from "./ads.js";
import {
  isPinned, togglePin, getProgress, renderProgressBadgeHtml,
  mountSavedDrawer, mountStreakChip, renderStreakCard, renderRewardsCard,
} from "./reading.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

renderTabs("read.html", { home: true });
applyAccent("#c96442");
mountStreakChip();
renderStreakCard($("#streak"));
renderRewardsCard($("#rewards"));
mountSavedDrawer();
renderSponsorSlot();

$("#home-count").textContent = DOMAINS.length;
$("#home-date").textContent = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) + " · updated hourly";

function ts(item) {
  const t = Date.parse(item.generatedAt || "");
  if (!Number.isNaN(t)) return t;
  const m = String(item.id || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2})(?:-(\d{2}))?/);
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3] || "00"}:00Z`) : 0;
}
function ago(t) {
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
const href = (d, id) => `read.html?d=${encodeURIComponent(d.id)}&ep=${encodeURIComponent(id)}`;
const pubOf = (src) => { const p = String(src || "").split(" — "); return p.length > 1 ? p[p.length - 1] : ""; };

function pinBtn(d, item) {
  const on = isPinned(d.id, item.id);
  return `<button type="button" class="card-pin-btn story-pin-btn${on ? " on" : ""}" data-d="${esc(d.id)}" data-ep="${esc(item.id)}" aria-label="${on ? "Unpin" : "Pin"} article" title="${on ? "Pinned" : "Pin to favorites"}">${on ? "★" : "☆"}</button>`;
}

function card(entry) {
  const { d, item } = entry;
  const { pct } = getProgress(d.id, item.id);
  const thumb = item.image ? `<div class="hc-thumb"><img src="${esc(item.image)}" alt="" loading="lazy"></div>` : `<div class="hc-thumb hc-thumb-empty"></div>`;
  return (
    `<div class="home-card-wrap" style="--c:${esc(d.color)}">` +
      `<a class="home-card" href="${href(d, item.id)}">` +
        thumb +
        `<div class="home-card-body">` +
          `<div class="home-card-meta"><span class="home-dom"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</span><span class="home-ago">${esc(ago(ts(item)))}</span></div>` +
          `<h3 class="home-card-h">${esc(item.headline)}</h3>` +
          `<div class="home-card-foot">${renderProgressBadgeHtml(pct)}${pubOf(item.source) ? `<span class="home-pub">${esc(pubOf(item.source))}</span>` : ""}</div>` +
        `</div>` +
      `</a>` +
      pinBtn(d, item) +
    `</div>`
  );
}

function featured(entry) {
  const { d, item } = entry;
  const { pct } = getProgress(d.id, item.id);
  return (
    `<div class="home-card-wrap feat" style="--c:${esc(d.color)}">` +
      `<a class="home-feat" href="${href(d, item.id)}">` +
        (item.image ? `<div class="feat-img"><img src="${esc(item.image)}" alt="${esc(item.headline)}"></div>` : "") +
        `<div class="feat-body">` +
          `<div class="home-card-meta"><span class="home-dom"><span class="t-dot" style="--c:${esc(d.color)}"></span>${esc(d.name)}</span><span class="home-ago">${esc(ago(ts(item)))}</span></div>` +
          `<h3 class="feat-h">${esc(item.headline)}</h3>` +
          `<p class="feat-src">${esc(String(item.source || "").split(" — ")[0])}</p>` +
          `<div class="feat-foot">${renderProgressBadgeHtml(pct)}<span class="feat-cta">Read the briefing →</span></div>` +
        `</div>` +
      `</a>` +
      pinBtn(d, item) +
    `</div>`
  );
}

function wirePins(root, entries) {
  root.querySelectorAll(".story-pin-btn").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const hit = entries.find((x) => x.d.id === b.dataset.d && x.item.id === b.dataset.ep);
      if (!hit) return;
      togglePin({
        domainId: hit.d.id, domainName: hit.d.name, domainColor: hit.d.color,
        epId: hit.item.id, headline: hit.item.headline, source: hit.item.source || "", image: hit.item.image || "",
      });
    };
  });
}

let entries = [];
function render() {
  const sorted = [...entries].sort((a, b) => ts(b.item) - ts(a.item));
  if (!sorted.length) {
    $("#home-grid").innerHTML = `<p class="empty">No briefings yet — check back at the top of the hour.</p>`;
    return;
  }
  // Just in
  $("#featured").hidden = false;
  $("#featured-card").innerHTML = featured(sorted[0]);
  $("#featured-sub").textContent = `${sorted[0].d.name} · ${ago(ts(sorted[0].item))}`;
  wirePins($("#featured-card"), sorted);

  // Grid: one latest article per domain, newest first (featured one is still included for completeness)
  const rest = sorted.slice(1);
  $("#home-grid").innerHTML = rest.length ? rest.map(card).join("") : `<p class="empty">More domains will appear here as briefings publish.</p>`;
  $("#grid-sub").textContent = `${rest.length} other domains · newest first`;
  wirePins($("#home-grid"), sorted);

  // Continue reading: in-progress articles (1–99%), most recent first, from any domain
  const prog = [];
  for (const d of DOMAINS) {
    const list = byDomain[d.id] || [];
    for (const item of list.slice(0, 12)) {
      const { pct } = getProgress(d.id, item.id);
      if (pct > 0 && pct < 100) prog.push({ d, item, pct });
    }
  }
  prog.sort((a, b) => b.pct - a.pct || ts(b.item) - ts(a.item));
  const cont = prog.slice(0, 3);
  $("#continue").hidden = cont.length === 0;
  if (cont.length) {
    $("#continue-grid").innerHTML = cont.map(card).join("");
    wirePins($("#continue-grid"), cont);
  }
}

const byDomain = {};
await Promise.all(DOMAINS.map(async (d) => {
  try {
    const r = await fetch(`episodes/${d.id}/index.json`, { cache: "no-store" });
    const list = r.ok ? await r.json() : [];
    list.sort((a, b) => ts(b) - ts(a));
    byDomain[d.id] = list;
    if (list[0]) entries.push({ d, item: list[0] });
  } catch {}
}));
render();

window.addEventListener("zephyr:pins", render);
window.addEventListener("zephyr:progress", render);
if (location.hash === "#streak") setTimeout(() => $("#streak")?.scrollIntoView({ behavior: "smooth", block: "center" }), 200);
setInterval(async () => {
  // refresh feed every 10 minutes while open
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
  render();
}, 10 * 60 * 1000);
