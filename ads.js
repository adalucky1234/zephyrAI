// Plug-and-play minimalist sponsor/ad slot supporting custom/affiliate cards, Google AdSense, EthicalAds, and Carbon Ads.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

export async function renderSponsorSlot(selector = "#sponsor-slot") {
  const el = document.querySelector(selector);
  if (!el) return;
  let cfg;
  try { cfg = await (await fetch("ads.json", { cache: "no-store" })).json(); } catch { return; }
  const mode = cfg?.provider || "off";
  if (mode === "off") { el.hidden = true; return; }

  if (mode === "custom" && cfg.custom) {
    const c = cfg.custom;
    const ext = /^https?:\/\//i.test(c.url || "");
    el.hidden = false;
    el.innerHTML =
      `<a class="sponsor-card" href="${esc(c.url || "about.html")}"${ext ? ' target="_blank" rel="noopener sponsored"' : ""}>` +
        `<div class="sponsor-copy">` +
          `<span class="sponsor-eye">${esc(c.eyebrow || "Sponsored")}</span>` +
          `<strong class="sponsor-title">${esc(c.title)}</strong>` +
          `<span class="sponsor-text">${esc(c.text)}</span>` +
        `</div>` +
        `<span class="sponsor-cta">${esc(c.cta || "Learn more →")}</span>` +
      `</a>`;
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
