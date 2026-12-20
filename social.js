// Article action bar (Medium-style): hold-to-clap, ask, share, save, listen, more.
// Claps are public vanity counters stored in Supabase via two tiny RPCs (zb_clap_add / zb_clap_get).
import { isPinned, togglePin, artKey } from "./reading.js";

const SB_URL = "https://eaaemyozyksgsaumcsqf.supabase.co";
const SB_KEY = "sb_publishable_NLAK-5n4OmZhnZMY7xDZHg_7TS7bgGy";
const MINE_KEY = "zephyr_claps_v1";
const MAX_MINE = 50;
const PROD_HOSTS = /(^|\.)zephyrbrief\.com$|\.vercel\.app$/;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
export const fmtCount = (n) => {
  n = Math.max(0, Math.round(Number(n) || 0));
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  if (n < 1e6) return `${Math.round(n / 1000)}K`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
};

const readMine = () => { try { return JSON.parse(localStorage.getItem(MINE_KEY) || "{}") || {}; } catch { return {}; } };
const writeMine = (m) => { try { localStorage.setItem(MINE_KEY, JSON.stringify(m)); } catch {} };

async function rpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return r.json();
}

export function articleUrls(domainId, epId) {
  const read = `${location.origin}/read.html?d=${encodeURIComponent(domainId)}&ep=${encodeURIComponent(epId)}`;
  const share = PROD_HOSTS.test(location.hostname)
    ? `${location.origin}/share/${encodeURIComponent(domainId)}/${encodeURIComponent(epId)}`
    : read;
  return { read, share };
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    document.body.append(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

const ICON = {
  ask: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M12 4C7.3 4 3.5 7 3.5 10.8c0 2 1 3.8 2.7 5.1-.1 1.2-.6 2.4-1.5 3.4 1.7-.1 3.2-.7 4.3-1.6.9.2 1.9.4 3 .4 4.7 0 8.5-3 8.5-6.8S16.700 4 12 4z"/></svg>`,
  save: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5h9v15l-4.500-3.600-4.500 3.600z"/><path d="M18 2.500v5M15.500 5h5" stroke-linecap="round"/></svg>`,
  saved: `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4.5h9v15l-4.500-3.600-4.500 3.600z"/><path d="M18 2.500v5M15.500 5h5" stroke-linecap="round" fill="none"/></svg>`,
  listen: `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.500"/><path d="M10 8.500l5.500 3.500-5.500 3.500z"/></svg>`,
  share: `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.500 9H6.500a1.500 1.500 0 0 0-1.500 1.500v8A1.500 1.500 0 0 0 6.500 20h11a1.500 1.500 0 0 0 1.500-1.500v-8A1.500 1.500 0 0 0 17.500 9h-2"/><path d="M12 15V3.500M8.500 7L12 3.500 15.500 7"/></svg>`,
  more: `<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/></svg>`,
};

let barCtl = null;

export function mountArticleBar(host, art) {
  // art: { domain:{id,name,color}, ep:{id,headline,image,source}, hook }
  if (!host || !art?.ep) return;
  barCtl?.abort();
  barCtl = new AbortController();
  const { signal } = barCtl;
  const { domain, ep } = art;
  const key = artKey(domain.id, ep.id);
  const urls = articleUrls(domain.id, ep.id);
  const shareText = `${ep.headline}`;
  const st = { total: 0, pending: 0, inFlight: 0, mine: Number(readMine()[key]) || 0, flushT: null };

  host.hidden = false;
  host.innerHTML =
    `<div class="ab-left">` +
      `<button type="button" class="ab-btn ab-clap${st.mine ? " on" : ""}" aria-label="Clap — hold to clap more" title="Click to clap · hold to clap more (up to ${MAX_MINE})">` +
        `<span class="ab-clap-ic" aria-hidden="true">👏</span><span class="ab-count" aria-live="polite">0</span>` +
        `<span class="ab-bubble" aria-hidden="true"></span>` +
      `</button>` +
      `<button type="button" class="ab-btn ab-ask" aria-label="Jump to follow-up questions" title="Ask a follow-up">${ICON.ask}<span class="ab-lbl">Ask</span></button>` +
    `</div>` +
    `<div class="ab-right">` +
      `<button type="button" class="ab-btn ab-ico ab-save" aria-label="Save article" title="Save to favorites"></button>` +
      `<button type="button" class="ab-btn ab-ico ab-listen" aria-label="Listen to this briefing" title="Listen">${ICON.listen}</button>` +
      `<div class="ab-pop-host"><button type="button" class="ab-btn ab-ico ab-share" aria-label="Share this article" aria-haspopup="true" aria-expanded="false" title="Share">${ICON.share}</button></div>` +
      `<div class="ab-pop-host"><button type="button" class="ab-btn ab-ico ab-more" aria-label="More actions" aria-haspopup="true" aria-expanded="false" title="More">${ICON.more}</button></div>` +
    `</div>`;

  const $ = (s) => host.querySelector(s);
  const countEl = $(".ab-count"), clapBtn = $(".ab-clap"), bubble = $(".ab-bubble");
  const paintCount = () => { countEl.textContent = fmtCount(st.total + st.inFlight + st.pending); };
  paintCount();

  // ---- claps ----
  rpc("zb_clap_get", { p_keys: [key] }).then((rows) => {
    const hit = Array.isArray(rows) ? rows.find((r) => r.article_key === key) : null;
    st.total = Number(hit?.total) || 0;
    paintCount();
  }).catch(() => {});

  const flush = async () => {
    if (!st.pending) return;
    const n = st.pending;
    st.pending = 0; st.inFlight += n;
    try {
      const total = await rpc("zb_clap_add", { p_key: key, p_n: n });
      st.total = Number(total) || st.total + n;
    } catch {
      st.pending += n; // offline: keep and retry on next clap
    }
    st.inFlight -= n;
    paintCount();
  };
  window.addEventListener("pagehide", () => { if (st.pending) flush(); }, { signal });

  let bubbleT = null, burstSum = 0, burstT = null;
  const addClap = () => {
    if (st.mine >= MAX_MINE) {
      clapBtn.classList.remove("pop"); void clapBtn.offsetWidth; clapBtn.classList.add("pop");
      bubble.textContent = "MAX 50 👏"; bubble.classList.add("show");
      clearTimeout(bubbleT); bubbleT = setTimeout(() => bubble.classList.remove("show"), 900);
      return false;
    }
    st.mine++; st.pending++;
    const m = readMine(); m[key] = st.mine; writeMine(m);
    clapBtn.classList.add("on");
    clapBtn.classList.remove("pop"); void clapBtn.offsetWidth; clapBtn.classList.add("pop");
    burstSum++;
    bubble.textContent = `+${burstSum}`; bubble.classList.add("show");
    clearTimeout(bubbleT); bubbleT = setTimeout(() => bubble.classList.remove("show"), 1000);
    clearTimeout(burstT); burstT = setTimeout(() => { burstSum = 0; }, 1200);
    paintCount();
    clearTimeout(st.flushT); st.flushT = setTimeout(flush, 700);
    window.dispatchEvent(new CustomEvent("zephyr:action", { detail: { type: "clap", key, mine: st.mine } }));
    return true;
  };
  let holdT = null, holdI = null, usedPointer = false;
  const stopHold = () => { clearTimeout(holdT); clearInterval(holdI); holdT = holdI = null; };
  clapBtn.addEventListener("pointerdown", (e) => {
    if (e.button && e.button !== 0) return;
    usedPointer = true;
    addClap();
    holdT = setTimeout(() => { holdI = setInterval(() => { if (!addClap()) stopHold(); }, 85); }, 380);
  }, { signal });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => clapBtn.addEventListener(ev, stopHold, { signal }));
  clapBtn.addEventListener("click", (e) => { if (usedPointer) { usedPointer = false; e.preventDefault(); return; } addClap(); }, { signal });
  clapBtn.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });

  // ---- ask ----
  $(".ab-ask").addEventListener("click", () => {
    const a = document.getElementById("ask");
    a?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => document.getElementById("ask-input")?.focus({ preventScroll: true }), 500);
  }, { signal });

  // ---- save / listen ----
  const saveBtn = $(".ab-save");
  const paintSave = () => {
    const on = isPinned(domain.id, ep.id);
    saveBtn.innerHTML = on ? ICON.saved : ICON.save;
    saveBtn.classList.toggle("on", on);
    saveBtn.setAttribute("aria-pressed", String(on));
    saveBtn.title = on ? "Saved — click to remove" : "Save to favorites";
  };
  paintSave();
  window.addEventListener("zephyr:pins", paintSave, { signal });
  saveBtn.addEventListener("click", () => {
    const now = togglePin({ domainId: domain.id, domainName: domain.name, domainColor: domain.color, epId: ep.id, headline: ep.headline, source: ep.source?.title || "", image: ep.image || "" });
    window.dispatchEvent(new CustomEvent("zephyr:action", { detail: { type: now ? "pin" : "unpin", key } }));
  }, { signal });
  $(".ab-listen").addEventListener("click", () => document.getElementById("play")?.click(), { signal });

  // ---- popovers (share / more) ----
  const closePops = () => host.querySelectorAll(".ab-pop").forEach((p) => { p.remove(); });
  const closeAndReset = () => { closePops(); host.querySelectorAll("[aria-haspopup]").forEach((b) => b.setAttribute("aria-expanded", "false")); };
  document.addEventListener("click", (e) => { if (!host.contains(e.target)) closeAndReset(); }, { signal });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAndReset(); }, { signal });

  const toast = (t) => window.__zbToast?.(t);
  const shared = (via) => {
    window.dispatchEvent(new CustomEvent("zephyr:action", { detail: { type: "share", key, via } }));
  };
  const copyLink = async () => {
    const ok = await copyText(urls.share);
    toast(ok ? "Link copied ✓" : "Couldn't copy — long-press the address bar instead");
    if (ok) shared("copy");
    closeAndReset();
  };
  const enc = encodeURIComponent;
  const targets = [
    { id: "x", label: "Post on X", href: `https://twitter.com/intent/tweet?text=${enc(shareText)}&url=${enc(urls.share)}` },
    { id: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(urls.share)}` },
    { id: "reddit", label: "Reddit", href: `https://www.reddit.com/submit?url=${enc(urls.share)}&title=${enc(shareText)}` },
    { id: "whatsapp", label: "WhatsApp", href: `https://wa.me/?text=${enc(`${shareText} ${urls.share}`)}` },
    { id: "email", label: "Email", href: `mailto:?subject=${enc(shareText)}&body=${enc(`${shareText}\n\n${urls.share}`)}` },
  ];
  const openPop = (btn, html, wire) => {
    const wasOpen = btn.getAttribute("aria-expanded") === "true";
    closeAndReset();
    if (wasOpen) return;
    btn.setAttribute("aria-expanded", "true");
    const pop = document.createElement("div");
    pop.className = "ab-pop";
    pop.setAttribute("role", "menu");
    pop.innerHTML = html;
    btn.parentElement.append(pop);
    wire(pop);
  };
  $(".ab-share").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
      try { await navigator.share({ title: ep.headline, text: art.hook || ep.headline, url: urls.share }); shared("native"); return; } catch (err) { if (err?.name === "AbortError") return; }
    }
    openPop(btn,
      `<div class="ab-pop-h">Share this briefing</div>` +
      `<button type="button" class="ab-item" data-act="copy" role="menuitem"><span>🔗</span> Copy link</button>` +
      targets.map((t) => `<a class="ab-item" role="menuitem" href="${esc(t.href)}" target="_blank" rel="noopener" data-via="${t.id}">${esc(t.label)}</a>`).join(""),
      (pop) => {
        pop.querySelector("[data-act=copy]").onclick = copyLink;
        pop.querySelectorAll("a[data-via]").forEach((a) => { a.onclick = () => { shared(a.dataset.via); closeAndReset(); }; });
      });
  }, { signal });
  $(".ab-more").addEventListener("click", (e) => {
    openPop(e.currentTarget,
      (ep.source?.url ? `<a class="ab-item" role="menuitem" href="${esc(ep.source.url)}" target="_blank" rel="noopener">📄 Read the original source ↗</a>` : "") +
      `<button type="button" class="ab-item" data-act="copy" role="menuitem">🔗 Copy link</button>` +
      `<a class="ab-item" role="menuitem" href="archive.html?d=${esc(domain.id)}">🗂 ${esc(domain.name)} archive</a>`,
      (pop) => { pop.querySelector("[data-act=copy]").onclick = copyLink; });
  }, { signal });

  // keep the Listen icon in sync with playback
  const syncListen = () => {
    const p = document.getElementById("play");
    const playing = p && /Pause/.test(p.textContent);
    $(".ab-listen")?.classList.toggle("on", Boolean(playing));
  };
  const pl = document.getElementById("play");
  if (pl) new MutationObserver(syncListen).observe(pl, { childList: true, characterData: true, subtree: true });
  signal.addEventListener("abort", () => { clearTimeout(st.flushT); stopHold(); });
}
