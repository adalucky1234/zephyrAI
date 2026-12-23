// zephyrbrief Home: 3-Act Editorial Magazine Layout (Cover Spread -> Spotlight Trio -> Stream + Sticky Rail)
import { DOMAINS, renderTabs } from "./domains.js?v=30";
import { LANG_STORAGE, hasNeuralTts, langOptionsHtml } from "./langs.js?v=42";
import { applyAccent } from "./theme.js?v=30";
import "./auth.js?v=27";
import { renderSponsorSlot } from "./ads.js";
import {
  isPinned, togglePin, getProgress, renderProgressBadgeHtml, mountSavedDrawer,
} from "./reading.js?v=42";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

renderTabs("read.html", { home: true });
applyAccent("#c96442");
mountSavedDrawer();
renderSponsorSlot();

$("#home-count").textContent = DOMAINS.length;
$("#home-date").textContent = new Date().toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric" }) + " · Tech & Markets 1h · Science 4h (PT)";

// Global 240-language selector synced across top pill, rail card, and reader
let homeLang = localStorage.getItem(LANG_STORAGE) || "en";
const langSelects = [$("#home-lang"), $("#home-top-lang")].filter(Boolean);
function syncLangSelects() {
  for (const sel of langSelects) {
    if (!sel.options.length) sel.innerHTML = langOptionsHtml(homeLang);
    sel.value = homeLang;
  }
}
syncLangSelects();
for (const sel of langSelects) {
  sel.addEventListener("change", () => {
    homeLang = sel.value || "en";
    localStorage.setItem(LANG_STORAGE, homeLang);
    syncLangSelects();
    if (homePlayer.state === "playing" || homePlayer.state === "loading") {
      startHomePreview(homePlayer.entry, true);
    }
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

// ---- Homepage 35s Part-1 Mother-Tongue Audio Preview Controller ----
const homeAudio = new Audio();
homeAudio.preload = "none";
const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause)>/gi;
const homePlayer = { key: "", lang: "", entry: null, state: "idle", reqId: 0, synthTimer: null };

const orbKey = (dId, epId) => `${dId}:${epId}`;

function syncOrbButtons() {
  document.querySelectorAll(".ed-orb[data-orb-key]").forEach((orb) => {
    const active = orb.dataset.orbKey === homePlayer.key && homePlayer.state !== "idle";
    const isLoading = active && homePlayer.state === "loading";
    const isPlaying = active && homePlayer.state === "playing";
    const isPaused = active && homePlayer.state === "paused";
    orb.classList.toggle("is-loading", isLoading);
    orb.classList.toggle("is-playing", isPlaying);
    orb.classList.toggle("is-paused", isPaused);
    const btn = orb.querySelector(".orb-play-btn");
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(isPlaying || isLoading));
    btn.setAttribute("aria-label", isPlaying ? "Pause 35s audio preview" : isLoading ? "Loading audio preview" : "Play 35s audio preview");
    const ico = btn.querySelector(".orb-play-ico");
    if (ico) ico.textContent = isPlaying ? "⏸" : isLoading ? "⋯" : "▶";
  });
}

function stopHomePreview() {
  homePlayer.reqId++;
  clearTimeout(homePlayer.synthTimer);
  try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch {}
  homeAudio.onplaying = null;
  homeAudio.onended = null;
  homeAudio.onerror = null;
  homeAudio.pause();
  homePlayer.state = "idle";
  homePlayer.key = "";
  homePlayer.entry = null;
  syncOrbButtons();
}

async function fallbackHomeDeviceSpeech(entry, lang, myReqId) {
  try {
    const r = await fetch(`episodes/${encodeURIComponent(entry.d.id)}/${encodeURIComponent(entry.item.id)}.json`);
    if (!r.ok || myReqId !== homePlayer.reqId) return stopHomePreview();
    const ep = await r.json();
    let dlg = String(ep?.scenes?.[0]?.narration || "").replace(VOCAL_TAG_RE, " ").trim();
    if (!dlg) return stopHomePreview();
    if (lang && lang !== "en") {
      const pre = ep?.scenes?.[0]?.i18n?.[lang];
      if (pre) dlg = String(pre).replace(VOCAL_TAG_RE, " ").trim();
      else {
        const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(dlg)}`;
        const tr = await fetch(u);
        if (tr.ok) {
          const td = await tr.json();
          dlg = (td?.[0] || []).map((s) => s?.[0] || "").join("").trim() || dlg;
        }
      }
    }
    if (myReqId !== homePlayer.reqId || !("speechSynthesis" in window)) return stopHomePreview();
    const lines = dlg.replace(/([^\n])\s+(?=(?:Ava|Brian|艾娃|布莱恩)\s*[:：])/gi, "$1\n").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    let idx = 0;
    homePlayer.state = "playing";
    syncOrbButtons();
    const next = () => {
      if (myReqId !== homePlayer.reqId || homePlayer.state !== "playing") return;
      if (idx >= lines.length) return stopHomePreview();
      const line = lines[idx++];
      const isAva = /^(ava|艾娃)\s*[:：]/i.test(line);
      const body = line.replace(/^(Ava|Brian|艾娃|布莱恩)\s*[:：]\s*/i, "").trim();
      const utt = new SpeechSynthesisUtterance(body);
      utt.lang = lang || "en-US";
      utt.rate = 1.04;
      utt.pitch = isAva ? 1.08 : 0.90;
      utt.onend = () => { homePlayer.synthTimer = setTimeout(next, 130); };
      utt.onerror = () => stopHomePreview();
      speechSynthesis.resume();
      speechSynthesis.speak(utt);
    };
    next();
  } catch {
    if (myReqId === homePlayer.reqId) stopHomePreview();
  }
}

function startHomePreview(entry, forceRestart = false) {
  if (!entry) return;
  const k = orbKey(entry.d.id, entry.item.id);
  const lang = homeLang || "en";

  if (!forceRestart && homePlayer.key === k && homePlayer.lang === lang) {
    if (homePlayer.state === "playing") {
      homeAudio.pause();
      try { if ("speechSynthesis" in window && speechSynthesis.speaking) speechSynthesis.pause(); } catch {}
      homePlayer.state = "paused";
      syncOrbButtons();
      return;
    }
    if (homePlayer.state === "paused") {
      if (homeAudio.src && homeAudio.currentTime > 0 && !homeAudio.ended) {
        homePlayer.state = "playing";
        syncOrbButtons();
        homeAudio.play().catch(() => stopHomePreview());
        return;
      }
      if ("speechSynthesis" in window && speechSynthesis.paused) {
        speechSynthesis.resume();
        homePlayer.state = "playing";
        syncOrbButtons();
        return;
      }
    }
    if (homePlayer.state === "loading") {
      stopHomePreview();
      return;
    }
  }

  stopHomePreview();
  const myReqId = ++homePlayer.reqId;
  homePlayer.key = k;
  homePlayer.lang = lang;
  homePlayer.entry = entry;
  homePlayer.state = "loading";
  syncOrbButtons();

  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: entry.item.headline,
        artist: `zephyrbrief · ${entry.d.name} (35s Preview)`,
        ...(entry.item.image ? { artwork: [{ src: new URL(entry.item.image, location.href).href }] } : {}),
      });
    } catch {}
  }

  if (hasNeuralTts(lang)) {
    const ttsUrl = `/api/tts?v=2&tier=lite&lang=${encodeURIComponent(lang)}&d=${encodeURIComponent(entry.d.id)}&ep=${encodeURIComponent(entry.item.id)}&scene=0`;
    homeAudio.src = ttsUrl;
    homeAudio.load();
    homeAudio.onplaying = () => {
      if (myReqId !== homePlayer.reqId) return;
      homePlayer.state = "playing";
      syncOrbButtons();
    };
    homeAudio.onended = () => {
      if (myReqId !== homePlayer.reqId) return;
      stopHomePreview();
    };
    homeAudio.onerror = () => {
      if (myReqId !== homePlayer.reqId) return;
      fallbackHomeDeviceSpeech(entry, lang, myReqId);
    };
    // Synchronous .play() inside tap handler guarantees iOS Safari playback
    homeAudio.play().catch((err) => {
      if (myReqId !== homePlayer.reqId) return;
      if (err?.name === "AbortError") return;
      stopHomePreview();
    });
    return;
  }

  fallbackHomeDeviceSpeech(entry, lang, myReqId);
}

function circleArt(d, item, cls = "ed-orb") {
  const emoji = esc(d.emoji || "◆");
  const k = esc(orbKey(d.id, item.id));
  const playOverlay =
    `<span role="button" tabindex="0" class="orb-play-btn" data-d="${esc(d.id)}" data-ep="${esc(item.id)}" aria-label="Play 35s audio preview" aria-pressed="false" title="Listen to 35s preview in your language">` +
      `<span class="orb-play-ico" aria-hidden="true">▶</span>` +
    `</span>`;
  if (item.image) {
    return `<div class="${cls}" style="--c:${esc(d.color)}" data-emoji="${emoji}" data-orb-key="${k}"><img src="${esc(item.image)}" alt="${esc(item.headline)}" loading="lazy">${playOverlay}</div>`;
  }
  return `<div class="${cls} ed-orb-fallback" style="--c:${esc(d.color)}" data-orb-key="${k}"><span class="ed-orb-emoji">${emoji}</span>${playOverlay}</div>`;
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
  root.querySelectorAll(".orb-play-btn").forEach((btn) => {
    const trigger = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hit = list.find((x) => x.d.id === btn.dataset.d && x.item.id === btn.dataset.ep);
      if (hit) startHomePreview(hit);
    };
    btn.onclick = trigger;
    btn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") trigger(e);
    };
  });
  syncOrbButtons();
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
