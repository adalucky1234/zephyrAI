// zephyrbrief Home: 3-Act Editorial Magazine Layout (Cover Spread -> Spotlight Trio -> Stream + Sticky Rail)
import { DOMAINS, renderTabs } from "./domains.js?v=59";
import { LANG_STORAGE, hasNeuralTts, langOptionsHtml, syncHeaderLangPill } from "./langs.js?v=62";
import { applyAccent } from "./theme.js?v=59";
import "./auth.js?v=27";
import { renderSponsorSlot, mountDigestSignup } from "./ads.js?v=64";
import {
  isPinned, togglePin, getProgress, renderProgressBadgeHtml, mountSavedDrawer,
} from "./reading.js?v=47";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

renderTabs("read.html", { home: true });
applyAccent("#c96442");
mountSavedDrawer();
mountDigestSignup("#home-digest", { topic: "all", variant: "rail", source: "home-rail" });
renderSponsorSlot("#sponsor-slot", { group: "all" });

$("#home-count").textContent = DOMAINS.length;
$("#home-date").textContent = new Date().toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }) + " · Tech 1h · Science 4h (PT)";

// Global 240-language selector synced across top header pill, rail card, and reader
let homeLang = localStorage.getItem(LANG_STORAGE) || "en";
const langSelects = [$("#header-lang"), $("#home-lang")].filter(Boolean);
function syncLangSelects() {
  for (const sel of langSelects) {
    if (!sel.options.length) sel.innerHTML = langOptionsHtml(homeLang);
    sel.value = homeLang;
  }
  syncHeaderLangPill(homeLang);
}
syncLangSelects();
function onHomeLangChange(e) {
  homeLang = e.currentTarget.value || "en";
  localStorage.setItem(LANG_STORAGE, homeLang);
  syncLangSelects();
  if (homePlayer.state === "playing" || homePlayer.state === "loading") {
    startHomePreview(homePlayer.entry, true);
  }
}
for (const sel of langSelects) {
  sel.addEventListener("change", onHomeLangChange);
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

const SVG_STAR_OFF = `<svg class="pin-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.9 2.45 4.97 5.48.8-3.96 3.86.93 5.46L12 16.4l-4.9 2.58.93-5.46-3.96-3.86 5.48-.8L12 3.9Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const SVG_STAR_ON = `<svg class="pin-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.9 2.45 4.97 5.48.8-3.96 3.86.93 5.46L12 16.4l-4.9 2.58.93-5.46-3.96-3.86 5.48-.8L12 3.9Z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;

function pinBtn(d, item, extraCls = "") {
  const on = isPinned(d.id, item.id);
  return `<button type="button" class="ed-pin story-pin-btn${extraCls ? " " + extraCls : ""}${on ? " on" : ""}" data-d="${esc(d.id)}" data-ep="${esc(item.id)}" aria-label="${on ? "Unpin" : "Pin"} article" title="${on ? "Saved" : "Save for later"}">${on ? SVG_STAR_ON : SVG_STAR_OFF}</button>`;
}

// ---- Homepage 35s Part-1 Mother-Tongue Audio Preview Controller (Streaming-grade SVG UI + iOS/Bluetooth hardened) ----
const homeAudio = document.createElement("audio");
homeAudio.preload = "auto";
homeAudio.playsInline = true;
homeAudio.setAttribute("playsinline", "");
homeAudio.setAttribute("webkit-playsinline", "");
// Keep out of layout without display:none so iOS WebKit keeps webkitShowPlaybackTargetPicker() wireless target active
homeAudio.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-99px;top:-99px;";
document.body.appendChild(homeAudio);

// Pure geometric vector icons — prevents iOS Apple Color Emoji from rendering chunky blue [⏸️]/[⏭️] emoji squares
const SVG_PLAY = `<svg class="ico-svg ico-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 5.5c0-.76.84-1.22 1.48-.81l9.05 5.72c.6.38.6 1.26 0 1.64l-9.05 5.72c-.64.41-1.48-.05-1.48-.81V5.5Z" fill="currentColor"/></svg>`;
const SVG_PLAY_OUTLINE = `<svg class="ico-svg ico-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.4 5.85c0-.68.74-1.09 1.31-.72l8.65 5.55c.53.34.53 1.1 0 1.44l-8.65 5.55c-.57.37-1.31-.04-1.31-.72V5.85Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`;
const SVG_PAUSE = `<svg class="ico-svg ico-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="7.1" y="5.3" width="3.1" height="13.4" rx="1.4" fill="currentColor"/><rect x="13.8" y="5.3" width="3.1" height="13.4" rx="1.4" fill="currentColor"/></svg>`;
const SVG_SPIN = `<svg class="ico-svg ico-spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="32 20"/></svg>`;
const SVG_NEXT = `<svg class="ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.8 6.4c0-.68.75-1.09 1.32-.72l7.55 4.84c.53.34.53 1.12 0 1.46l-7.55 4.84c-.57.37-1.32-.04-1.32-.72V6.4Z" fill="currentColor"/><rect x="16.4" y="5.85" width="2" height="12.3" rx="1" fill="currentColor"/></svg>`;
const SVG_ROUTE = `<svg class="ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.1 15.1a7.2 7.2 0 1 1 11.8 0" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M8.8 12.8a3.7 3.7 0 1 1 6.4 0" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M12 14.3 7.8 19.5h8.4L12 14.3Z" fill="currentColor"/></svg>`;
const SVG_CLOSE = `<svg class="ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7.5 16.5 16.5M16.5 7.5 7.5 16.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>`;
const SVG_EQ = `<svg class="hab-eq" viewBox="0 0 16 16" aria-hidden="true"><rect class="eq-b eq-b1" x="2.2" y="5" width="2.2" height="9" rx="1.1"/><rect class="eq-b eq-b2" x="6.9" y="2.5" width="2.2" height="11.5" rx="1.1"/><rect class="eq-b eq-b3" x="11.6" y="6.5" width="2.2" height="7.5" rx="1.1"/></svg>`;
const RING_CIRC = 125.66; // 2 * Math.PI * 20

const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause)>/gi;
const blobCache = new Map();
const homePlayer = {
  key: "", lang: "", entry: null, state: "idle", reqId: 0,
  synthTimer: null, abortCtrl: null, startedAt: 0, hasRealAudio: false, progress: 0, curSec: 0, durSec: 0,
};

let keepAliveWavUri = "";
function getSilentKeepAliveWavUri() {
  if (keepAliveWavUri) return keepAliveWavUri;
  // 1.0s 24 kHz 16-bit mono WAV with inaudible ±2 LSB (-84 dBFS) dither.
  // Played with homeAudio.loop = true synchronously inside the user's tap so homeAudio NEVER hits `ended`
  // while /api/tts synthesizes (6–15s), keeping iOS Safari WebKit gesture lock & Car Bluetooth A2DP alive.
  const sr = 24000;
  const samples = 24000;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const putStr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  putStr(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  putStr(8, "WAVE");
  putStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  putStr(36, "data");
  v.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    v.setInt16(44 + i * 2, (i & 1) ? 2 : -2, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  keepAliveWavUri = `data:audio/wav;base64,${btoa(bin)}`;
  return keepAliveWavUri;
}

function startSilentKeepAliveOnHomeAudio() {
  homeAudio.onplaying = null;
  homeAudio.onended = null;
  homeAudio.onerror = null;
  homeAudio.loop = true;
  homeAudio.src = getSilentKeepAliveWavUri();
  homeAudio.play().catch(() => {});
}

function activatePlaybackAudioSession() {
  // Forces iOS 17+ AVAudioSessionCategoryPlayback: ignores physical Silent switch & routes to Car Bluetooth A2DP
  if ("audioSession" in navigator) {
    try { navigator.audioSession.type = "playback"; } catch {}
  }
  homeAudio.muted = false;
  homeAudio.volume = 1;
}

const orbKey = (dId, epId) => `${dId}:${epId}`;

function fmtClock(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

let routeToastTimer = null;
function showRouteToast() {
  const bar = ensureAudioBar();
  const tip = bar.querySelector("#hab-route-tip");
  if (!tip) return;
  const isZh = /^zh/i.test(homePlayer.lang || homeLang);
  tip.textContent = isZh
    ? "车里没声？① 在特斯拉大屏点开「蓝牙 (Bluetooth)」音乐 App；② 或从 iPhone 右上角下拉控制中心，点右上角蓝牙图标切换扬声器"
    : "No car audio? 1) Open the Bluetooth media app on your Tesla screen, or 2) swipe down iPhone Control Center to switch output.";
  tip.hidden = false;
  clearTimeout(routeToastTimer);
  routeToastTimer = setTimeout(() => { tip.hidden = true; }, 6800);
}

function ensureAudioBar() {
  let bar = $("#home-audio-bar");
  if (bar) return bar;
  bar = document.createElement("div");
  bar.id = "home-audio-bar";
  bar.className = "home-audio-bar";
  bar.hidden = true;
  bar.innerHTML =
    `<div class="hab-route-tip" id="hab-route-tip" hidden></div>` +
    `<div class="hab-row">` +
      `<a class="hab-main" id="hab-link" href="#">` +
        `<div class="hab-art" id="hab-art"><img id="hab-img" alt="">${SVG_EQ}</div>` +
        `<div class="hab-text">` +
          `<div class="hab-title" id="hab-title"></div>` +
          `<div class="hab-sub" id="hab-sub"></div>` +
        `</div>` +
      `</a>` +
      `<div class="hab-actions">` +
        `<button type="button" class="hab-icon-btn" id="hab-route" aria-label="Switch Bluetooth or speaker output" title="Audio output (Bluetooth / Speaker)">${SVG_ROUTE}</button>` +
        `<button type="button" class="hab-primary-btn" id="hab-toggle" aria-label="Pause or resume">${SVG_PAUSE}</button>` +
        `<button type="button" class="hab-icon-btn" id="hab-next" aria-label="Next briefing" title="Next briefing">${SVG_NEXT}</button>` +
        `<button type="button" class="hab-icon-btn hab-close" id="hab-stop" aria-label="Close player" title="Close">${SVG_CLOSE}</button>` +
      `</div>` +
    `</div>` +
    `<div class="hab-prog-track" id="hab-prog-track" role="slider" aria-label="Seek preview">` +
      `<div class="hab-prog-fill" id="hab-prog-fill"></div>` +
    `</div>`;
  document.body.appendChild(bar);
  bar.querySelector("#hab-link").onclick = (e) => {
    if (!homePlayer.entry) {
      e.preventDefault();
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      openSeamlessReader(homePlayer.entry);
    } else {
      persistSessionHandoff(homePlayer.entry);
    }
  };
  bar.querySelector("#hab-toggle").onclick = () => {
    if (homePlayer.entry) startHomePreview(homePlayer.entry);
  };
  bar.querySelector("#hab-next").onclick = () => stepHomePreview(1);
  bar.querySelector("#hab-stop").onclick = () => stopHomePreview();
  bar.querySelector("#hab-route").onclick = () => {
    if (typeof homeAudio.webkitShowPlaybackTargetPicker === "function") {
      try { homeAudio.webkitShowPlaybackTargetPicker(); } catch {}
    }
    showRouteToast();
  };
  bar.querySelector("#hab-prog-track").onclick = (e) => {
    if (!homePlayer.hasRealAudio || !(homeAudio.duration > 1)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    homeAudio.currentTime = ratio * homeAudio.duration;
    updatePlaybackProgress();
  };
  return bar;
}

function stepHomePreview(delta = 1) {
  const sorted = [...entries].sort((a, b) => ts(b.item) - ts(a.item));
  if (!sorted.length) return;
  const curIdx = sorted.findIndex((x) => orbKey(x.d.id, x.item.id) === homePlayer.key);
  const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + sorted.length) % sorted.length;
  startHomePreview(sorted[nextIdx], true);
}

function formatSubStatus() {
  if (!homePlayer.entry) return "";
  const isZh = /^zh/i.test(homePlayer.lang || homeLang);
  const domName = homePlayer.entry.d.name;
  if (homePlayer.state === "loading") {
    return `${domName} · ${isZh ? "正在准备双人播客…" : "Preparing preview…"}`;
  }
  const timeBit = homePlayer.durSec > 1 ? `${fmtClock(homePlayer.curSec)} / ${fmtClock(homePlayer.durSec)}` : (isZh ? "35 秒精华" : "35s preview");
  if (homePlayer.state === "paused") {
    return `${domName} · ${isZh ? "已暂停" : "Paused"} · ${timeBit}`;
  }
  return `${domName} · ${timeBit}`;
}

function syncAudioBar() {
  const bar = ensureAudioBar();
  if (homePlayer.state === "idle" || !homePlayer.entry) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const isLoading = homePlayer.state === "loading";
  const isPlaying = homePlayer.state === "playing";
  const isPaused = homePlayer.state === "paused";
  const { d, item } = homePlayer.entry;
  bar.style.setProperty("--c", d.color || "#c96442");
  bar.classList.toggle("is-playing", isPlaying);
  bar.classList.toggle("is-paused", isPaused);
  bar.classList.toggle("is-loading", isLoading);
  const img = bar.querySelector("#hab-img");
  if (img && item.image && img.getAttribute("src") !== item.image) {
    img.src = item.image;
  }
  const link = bar.querySelector("#hab-link");
  if (link) {
    link.href = href(d, item.id);
    link.setAttribute("aria-label", `Open article: ${item.headline}`);
  }
  bar.querySelector("#hab-title").textContent = item.headline;
  bar.querySelector("#hab-sub").textContent = formatSubStatus();
  bar.querySelector("#hab-toggle").innerHTML = isLoading ? SVG_SPIN : isPlaying ? SVG_PAUSE : SVG_PLAY;
  const fill = bar.querySelector("#hab-prog-fill");
  if (fill) fill.style.width = `${Math.round(homePlayer.progress * 1000) / 10}%`;
}

function updatePlaybackProgress() {
  if (!homePlayer.hasRealAudio || !(homeAudio.duration > 0.5)) return;
  homePlayer.curSec = homeAudio.currentTime || 0;
  homePlayer.durSec = homeAudio.duration || 0;
  homePlayer.progress = Math.max(0, Math.min(1, homePlayer.curSec / homePlayer.durSec));
  const offset = (RING_CIRC * (1 - homePlayer.progress)).toFixed(2);
  document.querySelectorAll(".ed-orb[data-orb-key]").forEach((orb) => {
    if (orb.dataset.orbKey === homePlayer.key) {
      const arc = orb.querySelector(".orb-ring-prog");
      if (arc) arc.style.strokeDashoffset = offset;
    }
  });
  const bar = $("#home-audio-bar");
  if (bar && !bar.hidden) {
    const sub = bar.querySelector("#hab-sub");
    if (sub) sub.textContent = formatSubStatus();
    const fill = bar.querySelector("#hab-prog-fill");
    if (fill) fill.style.width = `${Math.round(homePlayer.progress * 1000) / 10}%`;
  }
}
homeAudio.addEventListener("timeupdate", updatePlaybackProgress);
homeAudio.addEventListener("loadedmetadata", updatePlaybackProgress);
window.addEventListener("pageshow", () => {
  if (homePlayer.state === "playing" && homeAudio.paused) {
    homePlayer.state = "paused";
    syncOrbButtons();
  }
});

function syncOrbButtons() {
  const offset = (RING_CIRC * (1 - homePlayer.progress)).toFixed(2);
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
    btn.setAttribute("aria-label", isPlaying ? "Pause 35s audio preview" : isLoading ? "Loading audio preview" : isPaused ? "Resume 35s audio preview" : "Play 35s audio preview");
    const ico = btn.querySelector(".orb-play-ico");
    if (ico) ico.innerHTML = isLoading ? SVG_SPIN : isPlaying ? SVG_PAUSE : SVG_PLAY_OUTLINE;
    const arc = btn.querySelector(".orb-ring-prog");
    if (arc) arc.style.strokeDashoffset = active ? offset : String(RING_CIRC);
  });
  syncAudioBar();
}

function stopHomePreview() {
  homePlayer.reqId++;
  clearTimeout(homePlayer.synthTimer);
  if (homePlayer.abortCtrl) {
    try { homePlayer.abortCtrl.abort(); } catch {}
    homePlayer.abortCtrl = null;
  }
  try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch {}
  homeAudio.onplaying = null;
  homeAudio.onended = null;
  homeAudio.onerror = null;
  homeAudio.loop = false;
  homeAudio.pause();
  if ("mediaSession" in navigator) {
    try { navigator.mediaSession.playbackState = "none"; } catch {}
  }
  homePlayer.state = "idle";
  homePlayer.key = "";
  homePlayer.entry = null;
  homePlayer.hasRealAudio = false;
  homePlayer.progress = 0;
  homePlayer.curSec = 0;
  homePlayer.durSec = 0;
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
        try {
          const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(lang)}&dt=t&q=${encodeURIComponent(dlg)}`;
          const tr = await fetch(u);
          if (tr.ok) {
            const td = await tr.json();
            dlg = (td?.[0] || []).map((s) => s?.[0] || "").join("").trim() || dlg;
          }
        } catch {}
      }
    }
    if (myReqId !== homePlayer.reqId || !("speechSynthesis" in window)) return stopHomePreview();
    const lines = dlg.replace(/([^\n])\s+(?=(?:Ava|Brian|艾娃|布莱恩)\s*[:：])/gi, "$1\n").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const vs = speechSynthesis.getVoices() || [];
    const baseCode = String(lang || "en").toLowerCase().split("-")[0];
    const matchVoices = vs.filter((v) => String(v.lang || "").toLowerCase().startsWith(baseCode));
    const fallbackVoices = matchVoices.length ? matchVoices : vs.filter((v) => /^en/i.test(v.lang || ""));
    const femVoice = fallbackVoices[0] || null;
    const maleVoice = fallbackVoices.find((v) => v !== femVoice) || femVoice;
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
      const chosen = isAva ? femVoice : maleVoice;
      if (chosen) {
        utt.voice = chosen;
        utt.lang = chosen.lang || "en-US";
      } else {
        utt.lang = matchVoices.length ? lang : "en-US";
      }
      utt.rate = 1.04;
      utt.pitch = isAva ? 1.08 : 0.90;
      utt.onend = () => { homePlayer.synthTimer = setTimeout(next, 130); };
      utt.onerror = () => {
        if (idx < lines.length) homePlayer.synthTimer = setTimeout(next, 80);
        else stopHomePreview();
      };
      speechSynthesis.resume();
      speechSynthesis.speak(utt);
    };
    next();
  } catch {
    if (myReqId === homePlayer.reqId) stopHomePreview();
  }
}

function bindHomeMediaSession(entry) {
  if (!("mediaSession" in navigator) || !entry) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: entry.item.headline,
      artist: `zephyrbrief · ${entry.d.name} (35s Preview)`,
      ...(entry.item.image ? { artwork: [{ src: new URL(entry.item.image, location.href).href }] } : {}),
    });
    navigator.mediaSession.playbackState = "playing";
    navigator.mediaSession.setActionHandler("play", () => {
      if (homePlayer.entry && homePlayer.state === "paused") startHomePreview(homePlayer.entry);
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      if (homePlayer.entry && homePlayer.state === "playing") startHomePreview(homePlayer.entry);
    });
    navigator.mediaSession.setActionHandler("stop", () => {
      if (homePlayer.state === "playing" || homePlayer.state === "paused") stopHomePreview();
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => stepHomePreview(1));
    navigator.mediaSession.setActionHandler("previoustrack", () => stepHomePreview(-1));
  } catch {}
}

function playBlobOnHomeAudio(blobUrl, entry, lang, myReqId) {
  homePlayer.hasRealAudio = true;
  homeAudio.loop = false;
  homeAudio.onplaying = () => {
    if (myReqId !== homePlayer.reqId) return;
    homePlayer.state = "playing";
    if ("mediaSession" in navigator) {
      try { navigator.mediaSession.playbackState = "playing"; } catch {}
    }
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
  homeAudio.src = blobUrl;
  homeAudio.play().catch((err) => {
    if (myReqId !== homePlayer.reqId || err?.name === "AbortError") return;
    // Keep loaded blobUrl ready in paused state instead of wiping out the player if OS interrupted audio
    homePlayer.state = "paused";
    if ("mediaSession" in navigator) {
      try { navigator.mediaSession.playbackState = "paused"; } catch {}
    }
    syncOrbButtons();
  });
}

function startHomePreview(entry, forceRestart = false) {
  if (!entry) return;
  activatePlaybackAudioSession();
  const k = orbKey(entry.d.id, entry.item.id);
  const lang = homeLang || "en";

  if (!forceRestart && homePlayer.key === k && homePlayer.lang === lang) {
    if (homePlayer.state === "playing") {
      homeAudio.pause();
      try { if ("speechSynthesis" in window && speechSynthesis.speaking) speechSynthesis.pause(); } catch {}
      homePlayer.state = "paused";
      if ("mediaSession" in navigator) {
        try { navigator.mediaSession.playbackState = "paused"; } catch {}
      }
      syncOrbButtons();
      return;
    }
    if (homePlayer.state === "paused") {
      if (homePlayer.hasRealAudio && homeAudio.src && !homeAudio.ended) {
        homePlayer.state = "playing";
        if ("mediaSession" in navigator) {
          try { navigator.mediaSession.playbackState = "playing"; } catch {}
        }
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
      // Ignore accidental double-taps within 1.4s while driving
      if (Date.now() - homePlayer.startedAt < 1400) return;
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
  homePlayer.startedAt = Date.now();
  homePlayer.hasRealAudio = false;
  syncOrbButtons();
  bindHomeMediaSession(entry);

  if (hasNeuralTts(lang)) {
    const ttsUrl = `/api/tts?v=8&lang=${encodeURIComponent(lang)}&d=${encodeURIComponent(entry.d.id)}&ep=${encodeURIComponent(entry.item.id)}&scene=0`;
    const cachedBlobUrl = blobCache.get(ttsUrl);
    if (cachedBlobUrl) {
      playBlobOnHomeAudio(cachedBlobUrl, entry, lang, myReqId);
      return;
    }

    // 1) Synchronously unlock HTMLAudioElement inside user tap & keep AVAudioSession / Bluetooth A2DP continuously alive
    //    via a looping silent PCM stream so iOS Safari never drops gesture authorization during 10-15s synthesis.
    startSilentKeepAliveOnHomeAudio();

    // 2) Fetch full audio via single clean GET (bypasses iOS CoreMedia Range: bytes=0-1 double-fetch bug & guarantees Vercel Edge CDN cache HIT)
    const ac = new AbortController();
    homePlayer.abortCtrl = ac;
    (async () => {
      try {
        const res = await fetch(ttsUrl, { signal: ac.signal });
        if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob || blob.size < 512) throw new Error("Empty audio");
        if (blobCache.size >= 24) {
          const oldestKey = blobCache.keys().next().value;
          const oldestUrl = blobCache.get(oldestKey);
          blobCache.delete(oldestKey);
          try { URL.revokeObjectURL(oldestUrl); } catch {}
        }
        const blobUrl = URL.createObjectURL(blob);
        blobCache.set(ttsUrl, blobUrl);
        if (myReqId !== homePlayer.reqId) return;
        playBlobOnHomeAudio(blobUrl, entry, lang, myReqId);
      } catch (err) {
        if (myReqId !== homePlayer.reqId || err?.name === "AbortError") return;
        homeAudio.loop = false;
        fallbackHomeDeviceSpeech(entry, lang, myReqId);
      }
    })();
    return;
  }

  fallbackHomeDeviceSpeech(entry, lang, myReqId);
}

function circleArt(d, item, cls = "ed-orb") {
  const emoji = esc(d.emoji || "◆");
  const k = esc(orbKey(d.id, item.id));
  const playOverlay =
    `<span role="button" tabindex="0" class="orb-play-btn" data-d="${esc(d.id)}" data-ep="${esc(item.id)}" aria-label="Play 35s audio preview" aria-pressed="false" title="Listen to 35s preview">` +
      `<svg class="orb-ring" viewBox="0 0 44 44" aria-hidden="true">` +
        `<circle class="orb-ring-track" cx="22" cy="22" r="20"/>` +
        `<circle class="orb-ring-prog" cx="22" cy="22" r="20" stroke-dasharray="${RING_CIRC}" stroke-dashoffset="${RING_CIRC}"/>` +
      `</svg>` +
      `<span class="orb-play-ico" aria-hidden="true">${SVG_PLAY_OUTLINE}</span>` +
    `</span>`;
  if (item.image) {
    return (
      `<div class="${cls}" style="--c:${esc(d.color)}" data-emoji="${emoji}" data-orb-key="${k}">` +
        `<div class="ed-orb-disc"><img src="${esc(item.image)}" alt="${esc(item.headline)}" loading="lazy" referrerpolicy="no-referrer"></div>` +
        playOverlay +
      `</div>`
    );
  }
  return (
    `<div class="${cls} ed-orb-fallback" style="--c:${esc(d.color)}" data-orb-key="${k}">` +
      `<div class="ed-orb-disc"><span class="ed-orb-emoji">${emoji}</span></div>` +
      playOverlay +
    `</div>`
  );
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
      mountDigestSignup("#home-digest", { topic: activeGroup, variant: "rail", source: "home-rail" });
      renderSponsorSlot("#sponsor-slot", { group: activeGroup });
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
  // Wire the ENTIRE circular cover medallion (.ed-orb) so tapping anywhere on the picture triggers audio (safe & easy in a car)
  root.querySelectorAll(".ed-orb[data-orb-key]").forEach((orb) => {
    const btn = orb.querySelector(".orb-play-btn");
    const dId = btn?.dataset.d;
    const epId = btn?.dataset.ep;
    if (!dId || !epId) return;
    const trigger = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hit = list.find((x) => x.d.id === dId && x.item.id === epId);
      if (hit) startHomePreview(hit);
    };
    orb.onclick = trigger;
    if (btn) {
      btn.onclick = trigger;
      btn.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") trigger(e);
      };
    }
  });
  // Also seamless-transition without interrupting audio if the user taps the headline/card of the currently playing/paused story
  root.querySelectorAll("a.ed-lead-link, a.ed-spot-link, a.ed-row-link").forEach((a) => {
    a.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (!homePlayer.entry || homePlayer.state === "idle") return;
      const targetHref = href(homePlayer.entry.d, homePlayer.entry.item.id);
      if (a.getAttribute("href") === targetHref) {
        e.preventDefault();
        openSeamlessReader(homePlayer.entry);
      }
    });
  });
  syncOrbButtons();
}

let entries = [];
let leadHook = "";
const byDomain = {};

function render() {
  if (!$("#home-grid")) return;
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
    $("#spotlight-grid").innerHTML = spotItems.map(streamRowHtml).join("");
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
  if (!$("#home-grid")) return;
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

const READER_BODY_HTML =
  `<main>` +
    `<div class="hero" id="hero">` +
      `<div class="hero-copy">` +
        `<div id="meta" class="eyebrow">Loading…</div>` +
        `<h1 id="headline"></h1>` +
        `<div id="hero-actions" class="hero-actions" hidden>` +
          `<button id="pin-btn" class="pin-btn" type="button" aria-pressed="false">☆ Pin article</button>` +
          `<button id="share-btn" class="pin-btn share-btn" type="button" aria-label="Share this article">↗ Share</button>` +
          `<button id="read-status-btn" class="read-status-btn" type="button" title="Reading status — click to toggle 100% read"></button>` +
        `</div>` +
      `</div>` +
      `<figure id="cover" class="hero-art" hidden></figure>` +
    `</div>` +
    `<div class="stage-shell">` +
      `<div class="read-meter" aria-hidden="true"><div id="read-meter-fill" class="read-meter-fill"></div></div>` +
      `<section id="stage"></section>` +
    `</div>` +
    `<div id="article-bar" class="article-bar" role="toolbar" aria-label="Article actions" hidden></div>` +
    `<section id="digest-slot" class="digest-slot" aria-label="Morning email digest" hidden></section>` +
    `<aside id="sponsor-slot" class="sponsor-slot" aria-label="Sponsored" hidden></aside>` +
    `<section id="ask" class="ask-panel" aria-label="Follow-up questions">` +
      `<div class="ask-head"><div>` +
        `<h2 class="ask-title">Explore this story further</h2>` +
        `<p class="ask-sub">Tap a suggested question about this briefing, click any node in the diagram above, or ask your own.</p>` +
      `</div></div>` +
      `<div id="ask-chips" class="ask-chips"></div>` +
      `<form id="ask-form" class="ask-form">` +
        `<input id="ask-input" type="text" placeholder="Ask a question about this story…" autocomplete="off">` +
        `<button type="submit" class="primary">Ask</button>` +
      `</form>` +
      `<div id="ask-thread" class="ask-thread"></div>` +
    `</section>` +
    `<section id="more-stories" class="more-stories" aria-label="Domain archive" hidden>` +
      `<div class="more-head">` +
        `<h2 id="more-title" class="more-title">Earlier in this domain</h2>` +
        `<a id="more-all" class="more-sub more-link" href="archive.html">View full archive →</a>` +
      `</div>` +
      `<div id="story-grid" class="story-grid"></div>` +
    `</section>` +
    `<nav class="site-meta-links" aria-label="Site info">` +
      `<a href="about.html">About</a> · <a href="about.html#sponsor">Sponsor</a> · <a href="privacy.html">Privacy Policy</a> · <a href="archive.html">Archive</a>` +
    `</nav>` +
  `</main>` +
  `<footer>` +
    `<div class="footer-inner">` +
      `<div class="controls">` +
        `<button id="prev" aria-label="Previous scene">← Prev</button>` +
        `<button id="play" class="primary">Listen</button>` +
        `<button id="next" aria-label="Next scene">Next →</button>` +
      `</div>` +
      `<div id="dots" aria-label="Scene navigation"></div>` +
      `<div class="footer-right">` +
        `<select id="footer-lang" class="lang-select" aria-label="Transcript language"></select>` +
        `<label class="voice-toggle"><input type="checkbox" id="voice" checked> Voice</label>` +
      `</div>` +
    `</div>` +
  `</footer>`;

function persistSessionHandoff(entry) {
  if (!entry) return;
  const { d, item } = entry;
  const lang = homePlayer.lang || homeLang || "en";
  try {
    sessionStorage.setItem("zephyr_audio_handoff", JSON.stringify({
      d: d.id,
      ep: item.id,
      lang,
      scene: 0,
      currentTime: homePlayer.hasRealAudio ? (homeAudio.currentTime || 0) : 0,
      wasPlaying: homePlayer.state === "playing" || homePlayer.state === "loading",
      ttsUrl: `/api/tts?v=8&lang=${encodeURIComponent(lang)}&d=${encodeURIComponent(d.id)}&ep=${encodeURIComponent(item.id)}&scene=0`,
      ts: Date.now(),
    }));
  } catch {}
}

let openingReader = false;
async function openSeamlessReader(entry) {
  if (!entry || openingReader) return;
  openingReader = true;
  const { d, item } = entry;
  const lang = homePlayer.lang || homeLang || "en";
  persistSessionHandoff(entry);

  clearInterval(homeRefreshTimer);
  for (const sel of langSelects) sel.removeEventListener("change", onHomeLangChange);
  window.removeEventListener("zephyr:pins", render);
  window.removeEventListener("zephyr:progress", render);
  clearTimeout(homePlayer.synthTimer);
  homeAudio.removeEventListener("timeupdate", updatePlaybackProgress);
  homeAudio.removeEventListener("loadedmetadata", updatePlaybackProgress);
  homeAudio.onplaying = null;
  homeAudio.onended = null;
  homeAudio.onerror = null;

  const wasActive = homePlayer.key === orbKey(d.id, item.id) && homePlayer.state !== "idle";
  let adoptPayload = null;
  if (wasActive) {
    if (!homePlayer.hasRealAudio && homePlayer.state === "loading") {
      if (homePlayer.abortCtrl) {
        try { homePlayer.abortCtrl.abort(); } catch {}
        homePlayer.abortCtrl = null;
      }
      activatePlaybackAudioSession();
      startSilentKeepAliveOnHomeAudio();
    }
    adoptPayload = {
      audioEl: homeAudio,
      d: d.id,
      ep: item.id,
      lang,
      state: (homePlayer.state === "playing" || homePlayer.state === "loading") ? "playing" : "paused",
      hasRealAudio: Boolean(homePlayer.hasRealAudio && !homeAudio.ended),
      ttsUrl: `/api/tts?v=8&lang=${encodeURIComponent(lang)}&d=${encodeURIComponent(d.id)}&ep=${encodeURIComponent(item.id)}&scene=0`,
    };
  } else {
    stopHomePreview();
  }
  window.__zephyrAdoptedAudio = adoptPayload;

  const bar = $("#home-audio-bar");
  if (bar) bar.remove();

  document.body.classList.remove("home-page");
  const hr = document.querySelector(".header-right");
  if (hr) {
    if (!hr.querySelector("#home-nav")) {
      const hm = document.createElement("a");
      hm.id = "home-nav";
      hm.className = "ghost-btn home-nav-btn";
      hm.href = "index.html";
      hm.innerHTML = `<svg class="hm-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 10.6 12 3.8l8.2 6.8M6.2 9.3V19a1.2 1.2 0 0 0 1.2 1.2h9.2A1.2 1.2 0 0 0 17.8 19V9.3" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Home</span>`;
      hr.prepend(hm);
    }
    const archLink = hr.querySelector("a.nav-link");
    if (archLink) archLink.id = "arch";
    if (!hr.querySelector("#alerts-btn")) {
      const ab = document.createElement("button");
      ab.id = "alerts-btn";
      ab.className = "ghost-btn";
      ab.type = "button";
      ab.textContent = "Enable alerts";
      if (archLink) hr.insertBefore(ab, archLink);
      else hr.appendChild(ab);
    }
  }
  const oldTabs = document.getElementById("tabs");
  if (oldTabs) oldTabs.remove();
  const oldMain = document.querySelector("main");
  if (oldMain) {
    const tpl = document.createElement("template");
    tpl.innerHTML = READER_BODY_HTML;
    oldMain.replaceWith(tpl.content);
  }
  history.pushState({ spaReader: true, d: d.id, ep: item.id }, "", href(d, item.id));
  window.scrollTo(0, 0);
  await import("./player.js?v=67");
}

const prewarmedHomeUrls = new Set();
function prewarmLeadCoverAudio() {
  if (!entries.length) return;
  const lang = homeLang || "en";
  if (!hasNeuralTts(lang)) return;
  const lead = [...entries].sort((a, b) => ts(b.item) - ts(a.item))[0];
  if (!lead) return;
  const u = `/api/tts?v=8&lang=${encodeURIComponent(lang)}&d=${encodeURIComponent(lead.d.id)}&ep=${encodeURIComponent(lead.item.id)}&scene=0`;
  if (prewarmedHomeUrls.has(u) || blobCache.has(u)) return;
  prewarmedHomeUrls.add(u);
  fetch(u, { priority: "low" })
    .then((r) => (r.ok ? r.blob() : null))
    .then((b) => {
      if (b && b.size >= 512 && !blobCache.has(u)) {
        blobCache.set(u, URL.createObjectURL(b));
      }
    })
    .catch(() => {});
}

renderFilters();
renderDomainPills();
await loadAll();
// Cost guard: synthesize /api/tts lazily only when a reader explicitly clicks Play (never on passive page load).

window.addEventListener("zephyr:pins", render);
window.addEventListener("zephyr:progress", render);
const homeRefreshTimer = setInterval(loadAll, 10 * 60 * 1000);
