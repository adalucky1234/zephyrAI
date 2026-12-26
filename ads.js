// Domain-targeted sponsor/affiliate cards (byDomain -> byGroup -> custom, plus AdSense / EthicalAds / Carbon Ads)
// and zero-password 1-click Morning Visual Digest email capture (backed by RLS-protected Supabase RPC).

const SB_URL = "https://eaaemyozyksgsaumcsqf.supabase.co";
const SB_KEY = "sb_publishable_NLAK-5n4OmZhnZMY7xDZHg_7TS7bgGy";
const DIGEST_STORAGE = "zephyr_digest_sub_v1";
const LANG_STORAGE = "zephyr_transcript_lang";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

const DOMAIN_TO_GROUP = {
  ai: "tech",
  cybersecurity: "tech",
  cloud: "tech",
  chips: "tech",
  computer: "tech",
  robotics: "tech",
  medical: "life",
  bio: "life",
  neuro: "life",
  longevity: "life",
  nutrition: "life",
  "physical-therapy": "life",
  physics: "science",
  chemistry: "science",
  space: "science",
  energy: "science",
  startups: "markets",
  finance: "markets",
};

const GROUP_LABELS = {
  tech: "AI & Engineering",
  life: "Clinical & Health",
  science: "Deep Science & Space",
  markets: "Startups & Finance",
};

let adsCfgPromise = null;
function loadAdsConfig() {
  if (!adsCfgPromise) {
    adsCfgPromise = fetch("ads.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return adsCfgPromise;
}

export function resolveDomainGroup(domainId = "", explicitGroup = "") {
  if (explicitGroup && explicitGroup !== "all") return explicitGroup;
  return DOMAIN_TO_GROUP[domainId] || "";
}

export async function renderSponsorSlot(selector = "#sponsor-slot", { domainId = "", group = "" } = {}) {
  const el = typeof selector === "string" ? document.querySelector(selector) : selector;
  if (!el) return;
  const cfg = await loadAdsConfig();
  if (!cfg) return;
  const mode = cfg?.provider || "off";
  if (mode === "off") { el.hidden = true; return; }

  const activeDom = domainId || new URLSearchParams(location.search).get("d") || "";
  const activeGroup = resolveDomainGroup(activeDom, group);

  if (mode === "custom") {
    const c =
      (activeDom && cfg.byDomain?.[activeDom]) ||
      (activeGroup && cfg.byGroup?.[activeGroup]) ||
      cfg.custom;
    if (!c?.title) { el.hidden = true; return; }
    const ext = /^https?:\/\//i.test(c.url || "");
    const secExt = /^https?:\/\//i.test(c.secondaryUrl || "");
    const secHtml = c.secondaryCta && c.secondaryUrl
      ? `<a class="sponsor-sec-link" href="${esc(c.secondaryUrl)}"${secExt ? ' target="_blank" rel="noopener"' : ""}>${esc(c.secondaryCta)}</a>`
      : "";
    el.hidden = false;
    el.innerHTML =
      `<div class="sponsor-card">` +
        `<a class="sponsor-main-link" href="${esc(c.url || "about.html#sponsor")}"${ext ? ' target="_blank" rel="noopener sponsored"' : ""}>` +
          `<div class="sponsor-copy">` +
            `<span class="sponsor-eye">${esc(c.eyebrow || "Sponsored")}</span>` +
            `<strong class="sponsor-title">${esc(c.title)}</strong>` +
            `<span class="sponsor-text">${esc(c.text || "")}</span>` +
          `</div>` +
        `</a>` +
        `<div class="sponsor-actions">` +
          `<a class="sponsor-cta" href="${esc(c.url || "about.html#sponsor")}"${ext ? ' target="_blank" rel="noopener sponsored"' : ""}>${esc(c.cta || "Learn more →")}</a>` +
          secHtml +
        `</div>` +
      `</div>`;
    return;
  }

  if (mode === "adsense" && cfg.adsense?.client && !cfg.adsense.client.includes("XXXX")) {
    el.hidden = false;
    el.innerHTML =
      `<div class="sponsor-net"><span class="sponsor-eye">Advertisement</span>` +
      `<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(cfg.adsense.client)}" data-ad-slot="${esc(cfg.adsense.slot || "")}" data-ad-format="auto" data-full-width-responsive="true"></ins></div>`;
    if (!document.querySelector('script[src*="adsbygoogle.js"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.crossOrigin = "anonymous";
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.adsense.client)}`;
      document.head.append(s);
    }
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch {}
    return;
  }

  if (mode === "ethicalads" && cfg.ethicalads?.publisher && cfg.ethicalads.publisher !== "your-publisher-id") {
    el.hidden = false;
    el.innerHTML =
      `<div class="sponsor-net"><span class="sponsor-eye">Sponsored via EthicalAds</span>` +
      `<div class="flat adaptive" data-ea-publisher="${esc(cfg.ethicalads.publisher)}" data-ea-type="text"></div></div>`;
    if (!document.querySelector('script[src*="ethicalads.io"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://media.ethicalads.io/media/client/ethicalads.min.js";
      document.head.append(s);
    }
    return;
  }

  if (mode === "carbon" && cfg.carbon?.serve && !cfg.carbon.serve.includes("XXXX")) {
    el.hidden = false;
    el.innerHTML = `<div class="sponsor-net"><span class="sponsor-eye">Sponsored</span><div id="carbon-mount"></div></div>`;
    const s = document.createElement("script");
    s.async = true;
    s.id = "_carbonads_js";
    s.src = `//cdn.carbonads.com/carbon.js?serve=${encodeURIComponent(cfg.carbon.serve)}&placement=${encodeURIComponent(cfg.carbon.placement || "")}`;
    el.querySelector("#carbon-mount").append(s);
  }
}

// ---- Frictionless 1-Click Morning Visual Digest Email Capture ----
function readSavedDigest() {
  try { return JSON.parse(localStorage.getItem(DIGEST_STORAGE) || "null"); } catch { return null; }
}
function writeSavedDigest(rec) {
  try {
    if (rec) localStorage.setItem(DIGEST_STORAGE, JSON.stringify(rec));
    else localStorage.removeItem(DIGEST_STORAGE);
  } catch {}
}

async function submitDigestEmail({ email, topic, source }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(cleanEmail)) {
    throw new Error("Enter a valid email address.");
  }
  let lang = "en";
  try { lang = localStorage.getItem(LANG_STORAGE) || "en"; } catch {}

  const r = await fetch(`${SB_URL}/rest/v1/rpc/zb_subscribe_newsletter`, {
    method: "POST",
    headers: { apikey: SB_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_email: cleanEmail,
      p_topic: topic || "all",
      p_lang: lang,
      p_source: source || "web",
    }),
  });
  if (!r.ok) throw new Error("Could not save subscription right now. Try again.");
  const res = await r.json().catch(() => ({ ok: true }));
  if (res && res.ok === false) {
    throw new Error(res.error === "invalid_email" ? "Enter a valid email address." : "Could not save subscription.");
  }
  const saved = { email: cleanEmail, topic: topic || "all", ts: Date.now() };
  writeSavedDigest(saved);
  window.dispatchEvent(new CustomEvent("zephyr:digest", { detail: saved }));
  return saved;
}

export function mountDigestSignup(selector, { topic = "all", domainName = "", variant = "inline", source = "web" } = {}) {
  const host = typeof selector === "string" ? document.querySelector(selector) : selector;
  if (!host) return;

  let editing = false;

  function topicFocusLabel() {
    if (domainName) return domainName;
    if (topic && GROUP_LABELS[topic]) return GROUP_LABELS[topic];
    return "";
  }

  function paint() {
    const saved = !editing ? readSavedDigest() : null;
    host.hidden = false;
    const isRail = variant === "rail";
    const cls = isRail ? "digest-card digest-rail" : "digest-card digest-inline";

    if (saved?.email) {
      host.innerHTML =
        `<div class="${cls} is-subscribed">` +
          `<div class="digest-done-row">` +
            `<span class="digest-check" aria-hidden="true">✓</span>` +
            `<span class="digest-done-txt">Morning digest active for <b>${esc(saved.email)}</b></span>` +
            `<button type="button" class="digest-edit-btn">Change</button>` +
          `</div>` +
        `</div>`;
      host.querySelector(".digest-edit-btn").onclick = () => {
        editing = true;
        paint();
        host.querySelector("input[type=email]")?.focus();
      };
      return;
    }

    const focus = topicFocusLabel();
    const heading = focus && !isRail
      ? `Follow ${focus} in two minutes a day`
      : `Three visual briefings each morning`;
    const sub = focus
      ? `Get our sharpest 2-minute diagrams in ${focus} and frontier research sent to your inbox. No password required.`
      : `Get the top 3 visual mechanism maps and 2-minute audio briefings in your inbox. Free, no password required.`;
    const prefill = saved?.email || window.__zbAuthUser?.email || "";

    host.innerHTML =
      `<div class="${cls}">` +
        `<div class="digest-copy">` +
          `<span class="digest-kicker">Morning Visual Digest · Free</span>` +
          `<h3 class="digest-title">${esc(heading)}</h3>` +
          `<p class="digest-sub">${esc(sub)}</p>` +
        `</div>` +
        `<form class="digest-form" novalidate>` +
          `<div class="digest-input-row">` +
            `<input type="email" name="email" class="digest-input" required autocomplete="email" inputmode="email" placeholder="you@example.com" aria-label="Email address for morning digest" value="${esc(prefill)}">` +
            `<button type="submit" class="digest-btn">${isRail ? "Get digest" : "Get morning digest"}</button>` +
          `</div>` +
          `<div class="digest-foot">` +
            `<span class="digest-note">1 email/day · Zero spam · Unsubscribe in 1 click</span>` +
            `<span class="digest-err" hidden></span>` +
          `</div>` +
        `</form>` +
      `</div>`;

    const form = host.querySelector(".digest-form");
    const input = host.querySelector(".digest-input");
    const btn = host.querySelector(".digest-btn");
    const errEl = host.querySelector(".digest-err");

    form.onsubmit = async (e) => {
      e.preventDefault();
      errEl.hidden = true;
      const val = input.value.trim();
      if (!val || !val.includes("@")) {
        errEl.textContent = "Enter a valid email address.";
        errEl.hidden = false;
        input.focus();
        return;
      }
      btn.disabled = true;
      const prevTxt = btn.textContent;
      btn.textContent = "Saving…";
      try {
        await submitDigestEmail({ email: val, topic: topic || "all", source });
        editing = false;
        paint();
      } catch (err) {
        errEl.textContent = err.message || "Could not subscribe right now.";
        errEl.hidden = false;
        btn.disabled = false;
        btn.textContent = prevTxt;
      }
    };
  }

  paint();
  if (!host.__zbDigestBound) {
    host.__zbDigestBound = true;
    window.addEventListener("zephyr:digest", () => { editing = false; paint(); });
    window.addEventListener("zephyr:auth", () => { if (!readSavedDigest()) paint(); });
  }
}
