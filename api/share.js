// Share landing page: /share/<domain>/<episode-id> → rich Open Graph card (headline + 1400x735 PNG real System Map diagram),
// then instantly forwards humans to the real article. Crawlers (X, WhatsApp, Discord, LinkedIn, Bluesky…) don't run JS,
// so serving a raster PNG og:image (/api/og) instead of .svg guarantees every shared link renders a crisp preview card.
const D_RE = /^[a-z][a-z-]{1,30}$/;
const EP_RE = /^\d{4}-\d{2}-\d{2}T[\d.-]{2,8}$/;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const clip = (s, n) => (String(s || "").length > n ? String(s).slice(0, n - 1).trimEnd() + "…" : String(s || ""));

export default async function handler(req, res) {
  const d = String(req.query?.d || "");
  const ep = String(req.query?.ep || "");
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0];
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "zephyrbrief.com").split(",")[0];
  const origin = `${proto}://${host}`;

  if (!D_RE.test(d) || !EP_RE.test(ep)) {
    res.statusCode = 302;
    res.setHeader("Location", "/index.html");
    return res.end();
  }

  const target = `${origin}/read.html?d=${encodeURIComponent(d)}&ep=${encodeURIComponent(ep)}`;
  let headline = "zephyrbrief — frontier briefings, explained clearly";
  let desc = "Plain-English briefings with interactive diagrams and audio, from 18 frontier domains, updated hourly.";
  const image = `${origin}/api/og?d=${encodeURIComponent(d)}&ep=${encodeURIComponent(ep)}&v=real2`;
  try {
    const r = await fetch(`${origin}/episodes/${d}/${ep}.json`);
    if (r.ok) {
      const j = await r.json();
      headline = j.headline || headline;
      const sys = (j.scenes || []).find((s) => s.type === "system") || {};
      desc = sys.explain?.oneLine || sys.hook || j.source?.title || desc;
    }
  } catch {}

  const title = `${clip(headline, 90)} · zephyrbrief`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="description" content="${esc(clip(desc, 200))}">
<meta property="og:site_name" content="zephyrbrief">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(clip(headline, 90))}">
<meta property="og:description" content="${esc(clip(desc, 200))}">
<meta property="og:url" content="${esc(target)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1400">
<meta property="og:image:height" content="735">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(clip(headline, 90))}">
<meta name="twitter:description" content="${esc(clip(desc, 200))}">
<meta name="twitter:image" content="${esc(image)}">
<link rel="canonical" href="${esc(target)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body><p><a href="${esc(target)}">${esc(headline)}</a></p>
<script>location.replace(${JSON.stringify(target)});</script></body></html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).send(html);
}
