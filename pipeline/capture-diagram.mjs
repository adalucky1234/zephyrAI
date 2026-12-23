// Captures a real Retina browser screenshot of an episode's actual rendered System Map diagram
// (from read.html + player.js + styles.css) and saves it to episodes/<domain>/<epId>.diagram.png
// (fitted uncropped onto a 1400x735 / 1.905:1 warm-paper social card for Open Graph, Bluesky, X, LinkedIn, Discord, and broadcast.html).
//
// Usage:
//   node pipeline/capture-diagram.mjs <domain> <epId> [--force]
//   node pipeline/capture-diagram.mjs --queue [--force]
//   node pipeline/capture-diagram.mjs --all-latest [--force]

import { access, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webmanifest": "application/manifest+json",
};

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

async function startStaticServer(rootDir = ROOT_DIR) {
  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || "/", "http://127.0.0.1");
      let rel = decodeURIComponent(u.pathname);
      if (rel === "/") rel = "/index.html";
      const abs = path.resolve(rootDir, "." + rel);
      if (!abs.startsWith(rootDir)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const buf = await readFile(abs);
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, {
        "content-type": MIME[ext] || "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(buf);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const addr = srv.address();
  return { server: srv, origin: `http://127.0.0.1:${addr.port}` };
}

export function diagramPngRelPath(domainId, episodeId) {
  return path.join("episodes", domainId, `${episodeId}.diagram.png`);
}

export async function captureBatchDiagramPngs(targets, { force = false, rootDir = ROOT_DIR } = {}) {
  const todo = [];
  for (const t of targets) {
    if (!t?.domain || !t?.episodeId) continue;
    const outAbs = path.join(rootDir, diagramPngRelPath(t.domain, t.episodeId));
    const epAbs = path.join(rootDir, "episodes", t.domain, `${t.episodeId}.json`);
    if (!existsSync(epAbs)) continue;
    if (!force && existsSync(outAbs)) {
      todo.push({ ...t, outAbs, cached: true });
    } else {
      todo.push({ ...t, outAbs, cached: false });
    }
  }

  const pending = todo.filter((t) => !t.cached);
  if (!pending.length) return todo.map((t) => t.outAbs);

  const chromePath = findChromeBinary();
  if (!chromePath) {
    console.warn("[capture-diagram] No system Chrome/Chromium binary found; skipping browser screenshot.");
    return [];
  }

  let playwrightMod;
  try {
    playwrightMod = await import("playwright-core");
  } catch {
    console.warn("[capture-diagram] playwright-core not installed; skipping browser screenshot.");
    return [];
  }

  const { server, origin } = await startStaticServer(rootDir);
  const browser = await playwrightMod.chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
  });

  const saved = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 960 },
      deviceScaleFactor: 2,
      colorScheme: "light",
    });

    await context.addInitScript(() => {
      try {
        localStorage.setItem("zephyr_theme_mode", "light");
      } catch {}
    });

    // Block slow/irrelevant 3rd-party scripts (ads, analytics, auth) while keeping local files + Google Fonts fast
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (
        url.startsWith(origin) ||
        url.startsWith("https://fonts.googleapis.com") ||
        url.startsWith("https://fonts.gstatic.com") ||
        url.startsWith("data:")
      ) {
        return route.continue();
      }
      return route.abort();
    });

    const page = await context.newPage();

    for (const item of pending) {
      const url = `${origin}/read.html?d=${encodeURIComponent(item.domain)}&ep=${encodeURIComponent(item.episodeId)}`;
      await page.setViewportSize({ width: 1280, height: 960 });
      await page.goto(url, { waitUntil: "networkidle", timeout: 25000 }).catch(() => {});
      await page.waitForSelector(".sm-chart .hld .node", { timeout: 12000 });

      // Prepare clean editorial framing around the REAL rendered System Map diagram
      const dims = await page.evaluate(async () => {
        await (document.fonts?.ready || Promise.resolve());
        document.documentElement.dataset.theme = "light";

        const style = document.createElement("style");
        style.textContent = `
          header, footer, #hero-actions, #cover, .read-meter,
          .chapter-tabs, .scene-head, .sm-analogy, .signals-strip,
          .hld-hint, .sm-dock, #flowbar, .sm-legend,
          .sm-flow-wrap, .sm-why, .caption,
          #article-bar, #sponsor-slot, #ask, #more-stories, .site-meta-links {
            display: none !important;
          }
          body {
            background: #faf9f5 !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          main {
            max-width: none !important;
            width: 1180px !important;
            margin: 0 !important;
            padding: 20px 32px 16px 32px !important;
            background: #faf9f5 !important;
            box-sizing: border-box !important;
            overflow: visible !important;
          }
          #hero {
            display: block !important;
            margin: 0 0 8px 0 !important;
            padding: 0 !important;
            max-width: 1116px !important;
          }
          #meta {
            font-size: 12.5px !important;
            margin-bottom: 4px !important;
          }
          #headline {
            font-size: 30px !important;
            line-height: 1.15 !important;
            margin: 0 !important;
          }
          .stage-shell, #stage, .scene, .sm-oneline {
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            background: transparent !important;
            box-shadow: none !important;
            overflow: visible !important;
          }
          .sm-oneline {
            margin-bottom: 10px !important;
          }
          .sm-oneline p {
            font-size: 17px !important;
            line-height: 1.32 !important;
            margin: 2px 0 0 0 !important;
          }
          .sm-chart {
            margin: 0 !important;
          }
          .hld-wrap {
            overflow: visible !important;
            max-width: none !important;
          }
          .node {
            animation: none !important;
            opacity: 1 !important;
            transform: none !important;
          }
          #zephyr-card-footer {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-top: 10px;
            padding-top: 8px;
            border-top: 1px solid rgba(24, 24, 27, 0.1);
            font-family: "JetBrains Mono", monospace;
            font-size: 12px;
            color: #57534e;
          }
          #zephyr-card-footer b {
            color: #18181b;
            font-weight: 600;
          }
        `;
        document.head.appendChild(style);

        const main = document.querySelector("main");
        let foot = document.getElementById("zephyr-card-footer");
        if (!foot && main) {
          foot = document.createElement("div");
          foot.id = "zephyr-card-footer";
          foot.innerHTML = `<span><b>zephyrbrief.com</b> · Interactive System &amp; Mechanism Map</span><span>Click any step live for Plain + Expert views &amp; Hover Glossary →</span>`;
          main.appendChild(foot);
        }

        // Remove any in-flight animated packet circles & clear active walkthrough highlights so every box is crisp
        document.querySelectorAll("svg.wires circle").forEach((c) => c.remove());
        document.querySelectorAll(".is-done, .is-now, .is-sel, .hot, .sel").forEach((el) =>
          el.classList.remove("is-done", "is-now", "is-sel", "hot", "sel")
        );

        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (typeof window.__relayout === "function") window.__relayout();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (typeof window.__relayout === "function") window.__relayout();

        const r = main.getBoundingClientRect();
        return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
      });

      await page.setViewportSize({
        width: Math.max(1200, dims.width + 40),
        height: Math.max(720, dims.height + 40),
      });
      await page.evaluate(async () => {
        if (typeof window.__relayout === "function") window.__relayout();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      });

      const rawPng = await page.locator("main").screenshot({ type: "png" });

      // Fit the real uncropped diagram onto a 1400x735 (1.905:1 OG standard) #faf9f5 canvas inside Chromium
      const rawB64 = rawPng.toString("base64");
      const fittedB64 = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = "data:image/png;base64," + b64;
        await img.decode();
        const W = 1400;
        const H = 735;
        const pad = 16;
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#faf9f5";
        ctx.fillRect(0, 0, W, H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        const scale = Math.min((W - pad * 2) / img.width, (H - pad * 2) / img.height);
        const dw = Math.round(img.width * scale);
        const dh = Math.round(img.height * scale);
        const dx = Math.round((W - dw) / 2);
        const dy = Math.round((H - dh) / 2);
        ctx.drawImage(img, dx, dy, dw, dh);
        return canvas.toDataURL("image/png").split(",")[1];
      }, rawB64);

      const finalBuf = Buffer.from(fittedB64, "base64");
      await writeFile(item.outAbs, finalBuf);
      console.log(`[capture-diagram] ✓ ${item.domain}/${item.episodeId} -> ${path.relative(rootDir, item.outAbs)} (${Math.round(finalBuf.length / 1024)} KB)`);
      saved.push(item.outAbs);
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  return saved;
}

export async function ensureEpisodeDiagramPng(domainId, episodeId, opts = {}) {
  const outAbs = path.join(opts.rootDir || ROOT_DIR, diagramPngRelPath(domainId, episodeId));
  if (!opts.force && existsSync(outAbs)) return outAbs;
  await captureBatchDiagramPngs([{ domain: domainId, episodeId }], opts);
  return existsSync(outAbs) ? outAbs : null;
}

async function cli() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const pos = args.filter((a) => !a.startsWith("--"));
  const targets = [];

  if (args.includes("--queue")) {
    const q = JSON.parse(await readFile(path.join(ROOT_DIR, "broadcast/queue.json"), "utf8").catch(() => '{"items":[]}'));
    for (const it of q.items || []) {
      targets.push({ domain: it.domain, episodeId: it.episodeId });
    }
  }
  if (args.includes("--all-latest")) {
    const doms = JSON.parse(await readFile(path.join(ROOT_DIR, "domains.json"), "utf8"));
    for (const d of doms) {
      const idx = JSON.parse(await readFile(path.join(ROOT_DIR, "episodes", d.id, "index.json"), "utf8").catch(() => "[]"));
      const latest = Array.isArray(idx) ? idx[0] : idx?.episodes?.[0];
      const epId = typeof latest === "string" ? latest : latest?.id;
      if (epId) targets.push({ domain: d.id, episodeId: epId });
    }
  }
  if (pos.length >= 2) {
    targets.push({ domain: pos[0], episodeId: pos[1] });
  }

  const seen = new Set();
  const unique = targets.filter((t) => {
    const k = `${t.domain}__${t.episodeId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (!unique.length) {
    console.log("Usage: node pipeline/capture-diagram.mjs <domain> <epId> | --queue | --all-latest [--force]");
    return;
  }
  await captureBatchDiagramPngs(unique, { force });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli().catch((err) => {
    console.error("[capture-diagram] FATAL:", err);
    process.exit(1);
  });
}
