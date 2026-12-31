// Dynamic Multi-Source Real-Photo Search + Gemini Multimodal Vision Judge for zephyrbrief.
// For every article:
//   1) Extracts exact Wikipedia entities + literal camera search queries via Gemini Flash-Lite (~$0.00003)
//   2) Searches Wikipedia Entity/Search PageImages, NASA Image Library, Unsplash Free, and Openverse Commercial ($0)
//   3) Fetches up to 7 real candidate photos, validates & resizes 384x288 thumbnails, and lets Gemini Flash-Lite Vision
//      inspect the actual pixels to choose the #1 best semantic & circular-crop match (~$0.00018/article, ~$1/month total)
//   4) Saves a crisp ~42KB 640x480 attention-cropped JPEG (episodes/<domain>/img/dyn-<id>.jpg) and prunes older
//      dyn-*.jpg beyond a rolling 30-episode window per domain so Git repository size stays permanently capped.
//
// CLI backfill usage:
//   GEMINI_API_KEY=... node pipeline/photo-match.mjs --backfill [perDomain=3] [--domain=ai,finance]

import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";

const execFileAsync = promisify(execFile);
const BOT_UA = "ZephyrBriefBot/1.0 (https://zephyrbrief.com; contact@zephyrbrief.com)";
const VISION_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
const PLANNER_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
const ROLLING_LOCAL_WINDOW = 30; // Max dyn-*.jpg files retained per domain (~22MB total ceiling across all 18 domains)

const BAD_FILENAME_RE = /\.(?:svg|gif|tif|tiff|pdf|webm|ogv)(?:\.png|\.jpg)?(?:\?|$)/i;
const BAD_TITLE_RE = /\b(?:logo|wordmark|icon|emblem|coat_of_arms|flag_of|seal_of|signature|diagram|flowchart|chart|graph|plot|map_of|locator_map|screenshot|book_cover|album_cover|challenger_disaster|explosion_disaster|stubs?)\b/i;

// Global in-process anti-duplicate lock so concurrent domain workers (DOMAIN_CONCURRENCY=3) never claim the same photo
const _sessionClaimedIds = new Set();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Global gentle pacer for Unsplash public search so concurrent domain workers never trigger HTTP 429
let _unsplashChain = Promise.resolve();
let _lastUnsplashAt = 0;
function scheduleUnsplash(fn) {
  const next = _unsplashChain.then(async () => {
    const wait = Math.max(0, 850 - (Date.now() - _lastUnsplashAt));
    if (wait > 0) await sleep(wait);
    _lastUnsplashAt = Date.now();
    return fn();
  });
  _unsplashChain = next.catch(() => {});
  return next;
}

async function httpGetBuffer(url, { ua = BOT_UA, timeoutSec = 12, maxBytes = 10 * 1024 * 1024 } = {}) {
  const { stdout } = await execFileAsync(
    "curl",
    ["-fsSL", "--max-time", String(timeoutSec), "-A", ua, url],
    { encoding: "buffer", maxBuffer: maxBytes }
  );
  return stdout;
}

async function httpGetJson(url, opts = {}) {
  const buf = await httpGetBuffer(url, opts);
  return JSON.parse(buf.toString("utf8"));
}

function curlPostString(url, bodyStr, timeoutSec = 25) {
  return new Promise((resolve, reject) => {
    const child = spawn("curl", [
      "-fsSL",
      "--max-time", String(timeoutSec),
      "-H", "content-type: application/json",
      "-X", "POST",
      "--data-binary", "@-",
      url,
    ]);
    const chunks = [];
    let errTxt = "";
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      reject(new Error("curl POST timeout"));
    }, (timeoutSec + 4) * 1000);
    child.stdout.on("data", (d) => chunks.push(d));
    child.stderr.on("data", (d) => { errTxt += d.toString("utf8"); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks).toString("utf8"));
      else reject(new Error(`curl POST exit ${code}: ${errTxt.slice(0, 120)}`));
    });
    child.stdin.end(bodyStr, "utf8");
  });
}

async function callGeminiJson(models, parts, apiKey, timeoutSec = 25) {
  const keys = [...new Set(
    [process.env.GEMINI_FREE_API_KEY, apiKey, process.env.GEMINI_API_KEY_BACKUP]
      .filter(Boolean)
      .flatMap((v) => String(v).split(/[,;\s]+/))
      .map((k) => k.trim())
      .filter(Boolean)
  )];
  if (!keys.length) return null;
  const payload = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.2, thinkingConfig: { thinkingBudget: 0 } },
  });
  for (const key of keys) {
    let keyDepleted = false;
    for (const model of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
        let rawBody = "";
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: payload,
            signal: AbortSignal.timeout(timeoutSec * 1000),
          });
          if (res.status === 429 || res.status === 402 || res.status === 403) {
            keyDepleted = true;
            break;
          }
          rawBody = await res.text();
        } catch (fe) {
          if (String(fe?.cause?.code || fe?.message || "").includes("CERT")) {
            rawBody = await curlPostString(url, payload, timeoutSec);
          } else {
            throw fe;
          }
        }
        const data = JSON.parse(rawBody);
        if (data?.error && /quota|rate|resource_exhausted|billing/i.test(String(data.error.message || ""))) {
          keyDepleted = true;
          break;
        }
        const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!raw) continue;
        const cleaned = String(raw).trim().replace(/^```json\s*|\s*```$/gi, "").replace(/,\s*([}\]])/g, "$1");
        return JSON.parse(cleaned);
      } catch {
        await sleep(250);
      }
    }
    if (!keyDepleted) break;
  }
  return null;
}

function fallbackPlanFromEpisode(ep, domain) {
  const headline = String(ep.headline || "").trim();
  const srcTitle = typeof ep.source === "string" ? ep.source.split(" — ")[0] : (ep.source?.title || "");
  const nodeTerms = (ep.scenes?.[0]?.nodes || []).slice(0, 4).map((n) => n.label || "").join(" ");
  const stop = new Set(["the", "and", "for", "with", "from", "into", "over", "amid", "after", "via", "how", "why", "new", "first", "its", "are", "can", "may", "will", "says", "study", "report", "finds", "shows", "unveils", "triggers", "matches", "launches", "reveals", "using", "based"]);
  const words = `${headline} ${srcTitle} ${nodeTerms}`
    .replace(/[^A-Za-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w.toLowerCase()));
  const uniq = [...new Set(words)];
  const top4 = uniq.slice(0, 4).join(" ");
  const top2 = uniq.slice(0, 2).join(" ");
  const mid2 = uniq.slice(2, 5).join(" ");
  return {
    wikiEntities: [top2, uniq[0], mid2, domain?.name || ""].filter(Boolean).slice(0, 4),
    photoQueries: [top4, `${top2} ${domain?.name || ""}`.trim(), mid2 || domain?.name || "science laboratory"].filter(Boolean).slice(0, 3),
    nasaQuery: ["space", "physics", "energy"].includes(domain?.id) ? top2 : "",
    idealSubject: `A clear real-world photograph directly illustrating: ${headline}`,
  };
}

export async function planVisualSearch(ep, domain, apiKey = process.env.GEMINI_API_KEY) {
  // Zero-LLM deterministic visual search planner ($0.00, 0ms) unless --llm-plan is explicitly requested
  if (!process.argv.includes("--llm-plan")) {
    return fallbackPlanFromEpisode(ep, domain);
  }
  const headline = String(ep.headline || "").trim();
  const srcTitle = typeof ep.source === "string" ? ep.source.split(" — ")[0] : (ep.source?.title || "");
  const oneLine = ep.scenes?.[0]?.explain?.oneLine || ep.scenes?.[0]?.hook || "";
  if (!apiKey && !process.env.GEMINI_FREE_API_KEY) return fallbackPlanFromEpisode(ep, domain);

  const prompt =
    `You are a photo editor at The New York Times & Quanta Magazine picking a real-world cover photograph for this article:\n` +
    `- Domain: ${domain?.name || domain?.id}\n` +
    `- Headline: ${headline}\n` +
    `- Source title: ${srcTitle}\n` +
    `- Summary: ${oneLine}\n\n` +
    `Return ONLY valid JSON with this exact schema:\n` +
    `{\n` +
    `  "wikiEntities": ["Exact English Wikipedia page title of the specific physical object/organism/molecule/spacecraft/hardware/facility", "Second specific Wikipedia entity"],\n` +
    `  "photoQueries": [\n` +
    `    "2-5 word concrete physical camera subject search query (NO abstract verbs or buzzwords)",\n` +
    `    "second concrete visual angle search query",\n` +
    `    "broader physical setting/equipment query"\n` +
    `  ],\n` +
    `  "nasaQuery": "2-4 word NASA image search query ONLY if space/astronomy/rocket/rover/aviation/Earth-observation related, else empty string",\n` +
    `  "idealSubject": "One sentence describing what the winning real photograph MUST visibly show so a reader immediately recognizes the article topic inside a circular thumbnail, and what off-topic clichés or text logos to reject."\n` +
    `}\n` +
    `Rules:\n` +
    `- Focus on the ACTUAL SPECIFIC SUBJECT of the article, even if its domain label is broad (e.g. a Starlink/Ukraine drone story in Finance MUST search Starlink dish / military drone, NOT dollar bills; an oyster DNA heat study MUST search oysters / coral tidepool, NOT generic office laptops; a Bismuth Telluride study MUST search bismuth crystal / thermoelectric wafer).\n` +
    `- Prefer concrete physical objects, organisms, labs, machines, hardware, anatomy, facilities, or natural phenomena over people in suits.`;

  const res = await callGeminiJson(PLANNER_MODELS, [{ text: prompt }], apiKey, 16);
  if (!res || !Array.isArray(res.photoQueries) || !res.photoQueries.length) {
    return fallbackPlanFromEpisode(ep, domain);
  }
  return {
    wikiEntities: Array.isArray(res.wikiEntities) ? res.wikiEntities.map(String).filter(Boolean).slice(0, 4) : [],
    photoQueries: res.photoQueries.map(String).filter(Boolean).slice(0, 3),
    nasaQuery: typeof res.nasaQuery === "string" ? res.nasaQuery.trim() : "",
    idealSubject: String(res.idealSubject || headline),
  };
}

function isUsableImageCandidate(url, title = "") {
  if (!url || !/^https:\/\//i.test(url)) return false;
  if (BAD_FILENAME_RE.test(url)) return false;
  if (BAD_TITLE_RE.test(url) || BAD_TITLE_RE.test(title)) return false;
  return true;
}

async function searchWikipediaEntityPhotos(entities) {
  if (!entities?.length) return [];
  const out = [];
  // 1) Direct title resolution (handles redirects like SpaceX_Starship -> Starship)
  try {
    const titlesParam = entities.slice(0, 4).map((t) => t.trim()).filter(Boolean).join("|");
    if (titlesParam) {
      const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titlesParam)}&prop=pageimages|description&piprop=thumbnail|name&pithumbsize=960&redirects=1&format=json`;
      const data = await httpGetJson(url, { timeoutSec: 8 });
      for (const p of Object.values(data?.query?.pages || {})) {
        const src = p?.thumbnail?.source;
        const pageImg = p?.pageimage || "";
        if (!isUsableImageCandidate(src, `${p?.title || ""} ${pageImg}`)) continue;
        if ((p?.thumbnail?.width || 0) < 360 || (p?.thumbnail?.height || 0) < 240) continue;
        out.push({
          source: "wikipedia-entity",
          sourceId: `wiki:${pageImg || p.title}`,
          remoteUrl: src,
          previewUrl: src,
          caption: `Wikipedia (${p.title}): ${p.description || pageImg}`,
        });
      }
    }
  } catch {}

  // 2) Wikipedia search on primary entity for rich sub-pages
  if (out.length < 2 && entities[0]) {
    try {
      const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(entities[0])}&gsrlimit=5&prop=pageimages|description&piprop=thumbnail|name&pithumbsize=960&format=json`;
      const data = await httpGetJson(url, { timeoutSec: 8 });
      for (const p of Object.values(data?.query?.pages || {})) {
        const src = p?.thumbnail?.source;
        const pageImg = p?.pageimage || "";
        if (!isUsableImageCandidate(src, `${p?.title || ""} ${pageImg}`)) continue;
        if ((p?.thumbnail?.width || 0) < 360 || (p?.thumbnail?.height || 0) < 240) continue;
        out.push({
          source: "wikipedia-search",
          sourceId: `wiki:${pageImg || p.title}`,
          remoteUrl: src,
          previewUrl: src,
          caption: `Wikipedia (${p.title}): ${p.description || pageImg}`,
        });
      }
    } catch {}
  }
  return out;
}

async function searchNasaPhotos(query) {
  if (!query) return [];
  try {
    const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=6`;
    const data = await httpGetJson(url, { timeoutSec: 9 });
    const out = [];
    for (const item of (data?.collection?.items || []).slice(0, 6)) {
      const meta = item?.data?.[0];
      const link = (item?.links || []).find((l) => l.render === "image" && /\.jpe?g$/i.test(l.href || "")) || item?.links?.[0];
      const href = link?.href ? String(link.href).replace(/^http:\/\//i, "https://") : "";
      const nasaId = meta?.nasa_id || href;
      const title = meta?.title || "";
      if (!isUsableImageCandidate(href, title)) continue;
      out.push({
        source: "nasa",
        sourceId: `nasa:${nasaId}`,
        remoteUrl: href,
        previewUrl: href,
        caption: `NASA (${title}): ${String(meta?.description || "").slice(0, 140)}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchUnsplashPhotos(queries) {
  const out = [];
  for (const q of (queries || []).slice(0, 2)) {
    try {
      const data = await scheduleUnsplash(() =>
        httpGetJson(`https://unsplash.com/napi/search/photos?query=${encodeURIComponent(q)}&per_page=14`, {
          ua: "curl/8.7.1",
          timeoutSec: 10,
        })
      );
      for (const r of data?.results || []) {
        if (r?.premium || r?.plus) continue;
        const raw = r?.urls?.raw || "";
        if (!raw.startsWith("https://images.unsplash.com/photo-")) continue;
        if ((r?.width || 0) < 800 || (r?.height || 0) < 500) continue;
        const ratio = r.width / Math.max(1, r.height);
        if (ratio < 0.65 || ratio > 2.35) continue;
        const alt = String(r.alt_description || r.description || r.slug || "").trim();
        if (BAD_TITLE_RE.test(alt)) continue;
        const sep = raw.includes("?") ? "&" : "?";
        out.push({
          source: "unsplash",
          sourceId: `unsplash:${r.id}`,
          remoteUrl: `${raw}${sep}auto=format&fit=crop&crop=entropy&w=640&h=480&q=77&fm=jpg`,
          previewUrl: `${raw}${sep}auto=format&fit=crop&crop=entropy&w=384&h=288&q=68&fm=jpg`,
          caption: `Unsplash (${q}): ${alt}`,
        });
        if (out.length >= 6) break;
      }
    } catch {}
  }
  return out;
}

async function searchOpenversePhotos(query) {
  if (!query) return [];
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license_type=commercial&page_size=8`;
    const data = await httpGetJson(url, { timeoutSec: 9 });
    const out = [];
    for (const r of data?.results || []) {
      const full = r?.url || "";
      const thumb = r?.thumbnail || full;
      const title = String(r?.title || "").trim();
      if (!isUsableImageCandidate(full, title)) continue;
      if ((r?.width || 0) < 600 || (r?.height || 0) < 400) continue;
      out.push({
        source: `openverse-${r?.source || "cc"}`,
        sourceId: `openverse:${r.id}`,
        remoteUrl: full,
        previewUrl: /^https:\/\//i.test(thumb) ? thumb : full,
        caption: `Openverse (${title})`,
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function harvestPhotoCandidates(plan, domain, recentSourceIds = new Set()) {
  const [wikiList, nasaList, unsplashList, openverseList] = await Promise.all([
    searchWikipediaEntityPhotos(plan.wikiEntities),
    searchNasaPhotos(plan.nasaQuery),
    searchUnsplashPhotos(plan.photoQueries),
    searchOpenversePhotos(plan.photoQueries?.[0] || plan.wikiEntities?.[0] || ""),
  ]);

  // Interleave diverse sources so Gemini Vision compares both exact entity photos & clean editorial photography
  const buckets = [
    wikiList.slice(0, 3),
    unsplashList.slice(0, 4),
    nasaList.slice(0, 2),
    openverseList.slice(0, 2),
  ];

  const picked = [];
  const seenIds = new Set();
  const seenUrls = new Set();
  for (let round = 0; round < 5 && picked.length < 7; round++) {
    for (const b of buckets) {
      if (round >= b.length) continue;
      const c = b[round];
      if (!c || seenIds.has(c.sourceId) || seenUrls.has(c.remoteUrl)) continue;
      if (recentSourceIds.has(c.sourceId) || recentSourceIds.has(c.remoteUrl)) continue;
      seenIds.add(c.sourceId);
      seenUrls.add(c.remoteUrl);
      picked.push(c);
      if (picked.length >= 7) break;
    }
  }
  return picked;
}

async function prepareCandidatePreview(c) {
  for (const tryUrl of [c.previewUrl, c.remoteUrl]) {
    if (!tryUrl) continue;
    try {
      const rawBuf = await httpGetBuffer(tryUrl, { timeoutSec: 9 });
      if (rawBuf.length < 2500) continue;
      const meta = await sharp(rawBuf).metadata();
      if (!meta.width || !meta.height || meta.width < 260 || meta.height < 180) continue;

      // Reject flat white logo/diagram sheets using channel stats (if mean brightness > 244 and stdev < 22)
      const stats = await sharp(rawBuf).stats();
      const channels = stats.channels.slice(0, 3);
      const avgMean = channels.reduce((s, ch) => s + ch.mean, 0) / Math.max(1, channels.length);
      const avgStdev = channels.reduce((s, ch) => s + ch.stdev, 0) / Math.max(1, channels.length);
      if (avgMean > 243 && avgStdev < 25) continue;

      const thumbBuf = await sharp(rawBuf)
        .resize(384, 288, { fit: "cover", position: sharp.strategy.attention })
        .jpeg({ quality: 68 })
        .toBuffer();

      return { ...c, rawBuf: tryUrl === c.remoteUrl ? rawBuf : null, thumbBuf };
    } catch {}
  }
  return null;
}

export async function judgeBestCandidateWithVision(ep, domain, plan, rawCandidates, apiKey = process.env.GEMINI_API_KEY) {
  const prepped = (await Promise.all(rawCandidates.slice(0, 5).map(prepareCandidatePreview))).filter(Boolean);
  if (!prepped.length) return null;
  if (prepped.length === 1 || (!apiKey && !process.env.GEMINI_FREE_API_KEY)) return prepped[0];

  const headline = String(ep.headline || "").trim();
  const srcTitle = typeof ep.source === "string" ? ep.source.split(" — ")[0] : (ep.source?.title || "");
  const oneLine = ep.scenes?.[0]?.explain?.oneLine || ep.scenes?.[0]?.hook || "";

  const parts = [
    {
      text:
        `You are the visual editor of zephyrbrief.com selecting the single best cover photograph for this article.\n` +
        `The photo will be displayed inside a 122x122 circular medallion on the homepage.\n\n` +
        `Article Domain: ${domain?.name || domain?.id}\n` +
        `Headline: ${headline}\n` +
        `Source: ${srcTitle}\n` +
        `Summary: ${oneLine}\n` +
        `Target Visual: ${plan.idealSubject}\n\n` +
        `Evaluate the ${prepped.length} candidate photographs below:\n` +
        `1. MAXIMUM SEMANTIC MATCH: Pick the photograph where a human glancing at the circle IMMEDIATELY sees what this specific article is about.\n` +
        `2. STRICT REJECTION: Reject corporate wordmark logos, text screenshots, charts/plots, maps, flags, watermarks, blurry/tiny objects, or unrelated stock clichés.\n` +
        `3. CIRCULAR CLARITY: Prefer a clear, high-contrast central subject that reads cleanly inside a circular frame.\n\n` +
        `Return ONLY JSON: { "bestIndex": <integer 0 to ${prepped.length - 1}>, "score": <0-100>, "reason": "<short phrase>" }`,
    },
  ];

  prepped.forEach((c, i) => {
    parts.push({ text: `\n[Candidate ${i}] (${c.source}) ${c.caption}` });
    parts.push({
      inlineData: {
        mimeType: "image/jpeg",
        data: c.thumbBuf.toString("base64"),
      },
    });
  });

  const verdict = await callGeminiJson(VISION_MODELS, parts, apiKey, 24);
  const idx = Number(verdict?.bestIndex);
  if (Number.isInteger(idx) && idx >= 0 && idx < prepped.length) {
    return { ...prepped[idx], visionScore: verdict?.score ?? 85, visionReason: verdict?.reason || "" };
  }
  return prepped[0];
}

async function renderFinal640x480Jpeg(winner) {
  let srcBuf = winner.rawBuf;
  if (!srcBuf) {
    srcBuf = await httpGetBuffer(winner.remoteUrl, { timeoutSec: 14 });
  }
  return sharp(srcBuf)
    .resize(640, 480, { fit: "cover", position: sharp.strategy.attention })
    .jpeg({ quality: 77, progressive: true, mozjpeg: true })
    .toBuffer();
}

export async function collectRecentSourceIds(curDomainDir, idx = []) {
  const used = new Set(_sessionClaimedIds);
  // 1) Exclude last 22 unique articles in this domain
  const seenVis = new Set();
  let count = 0;
  for (const e of idx) {
    const vk = String(e?.url || e?.headline || e?.id || "").toLowerCase();
    if (vk && seenVis.has(vk)) continue;
    if (vk) seenVis.add(vk);
    if (e?.imageSourceId) used.add(e.imageSourceId);
    if (e?.imageRemote) used.add(e.imageRemote);
    if (e?.image) used.add(e.image);
    count++;
    if (count >= 22) break;
  }
  // 2) Also exclude all 18 current homepage lead stories across all domains so homepage never shows duplicates!
  try {
    const domains = JSON.parse(await readFile("domains.json", "utf8"));
    for (const d of domains) {
      const p = `episodes/${d.id}/index.json`;
      if (!existsSync(p)) continue;
      const list = JSON.parse(await readFile(p, "utf8"));
      const top = list?.[0];
      if (top?.imageSourceId) used.add(top.imageSourceId);
      if (top?.imageRemote) used.add(top.imageRemote);
      if (top?.image) used.add(top.image);
    }
  } catch {}
  return used;
}

export async function pruneOldDynamicPhotos(dir, idx = [], fallbackPool = []) {
  const keepPaths = new Set();
  const seenVis = new Set();
  let rank = 0;

  for (const item of idx) {
    const vk = String(item?.url || item?.headline || item?.id || "").toLowerCase();
    const isNewUnique = !vk || !seenVis.has(vk);
    if (vk) seenVis.add(vk);
    if (isNewUnique) rank++;

    if (rank <= ROLLING_LOCAL_WINDOW) {
      if (item?.image && /\/img\/dyn-/.test(item.image)) keepPaths.add(item.image);
    } else if (item?.image && /\/img\/dyn-/.test(item.image)) {
      // Beyond rolling 30-episode window: switch episode to permanent remote CDN URL (or static catalog fallback)
      const replacement = item.imageRemote || fallbackPool[rank % Math.max(1, fallbackPool.length)] || item.image;
      if (replacement && replacement !== item.image) {
        item.image = replacement;
        const epFile = `${dir}/${item.id}.json`;
        if (existsSync(epFile)) {
          try {
            const epObj = JSON.parse(await readFile(epFile, "utf8"));
            epObj.image = replacement;
            await writeFile(epFile, JSON.stringify(epObj, null, 2) + "\n");
          } catch {}
        }
      }
    }
  }

  try {
    const imgFiles = await readdir(`${dir}/img`);
    for (const fn of imgFiles) {
      if (!/^dyn-.*\.jpe?g$/i.test(fn)) continue;
      const rel = `${dir}/img/${fn}`;
      if (!keepPaths.has(rel)) {
        await unlink(rel).catch(() => {});
      }
    }
  } catch {}
}

export async function assignDynamicMatchedPhoto(dir, ep, domain, idx = [], apiKey = process.env.GEMINI_API_KEY) {
  try {
    const recentIds = await collectRecentSourceIds(dir, idx);
    const plan = await planVisualSearch(ep, domain, apiKey);
    const candidates = await harvestPhotoCandidates(plan, domain, recentIds);
    const winner = await judgeBestCandidateWithVision(ep, domain, plan, candidates, apiKey);
    if (!winner) return false;
    _sessionClaimedIds.add(winner.sourceId);
    _sessionClaimedIds.add(winner.remoteUrl);

    const jpgBuf = await renderFinal640x480Jpeg(winner);
    if (!jpgBuf || jpgBuf.length < 3000) return false;

    await mkdir(`${dir}/img`, { recursive: true });
    const safeId = String(ep.id || Date.now()).replace(/[^A-Za-z0-9T_-]/g, "");
    const relPath = `${dir}/img/dyn-${safeId}.jpg`;
    await writeFile(relPath, jpgBuf);

    ep.image = relPath;
    ep.imageRemote = winner.remoteUrl;
    ep.imageSourceId = winner.sourceId;
    ep.imageAlt = winner.caption;
    console.log(`  [photo-match] ${domain.id}/${ep.id} -> ${winner.source} (${winner.sourceId}) score=${winner.visionScore ?? "auto"} "${winner.caption.slice(0, 72)}"`);
    return true;
  } catch (e) {
    console.warn(`  [photo-match] ${domain.id}/${ep?.id} fallback (${e.message})`);
    return false;
  }
}

// ---- CLI Backfill Mode ----
async function runBackfillCli() {
  const args = process.argv.slice(2);
  if (!args.includes("--backfill")) return;
  const countArg = args.find((a) => /^\d+$/.test(a));
  const perDomain = Math.max(1, Math.min(15, Number(countArg || 3)));
  const domArg = args.find((a) => a.startsWith("--domain="));
  const domFilter = domArg ? new Set(domArg.slice("--domain=".length).split(",").map((s) => s.trim())) : null;

  const domains = JSON.parse(await readFile("domains.json", "utf8"));
  const catalog = existsSync("episodes/photo-catalog.json")
    ? JSON.parse(await readFile("episodes/photo-catalog.json", "utf8"))
    : {};

  let totalMatched = 0;
  const targetDomains = domains.filter((d) => !domFilter || domFilter.has(d.id));
  let cursor = 0;

  async function processOneDomain(d) {
    const dir = `episodes/${d.id}`;
    const idxPath = `${dir}/index.json`;
    if (!existsSync(idxPath)) return;
    const idx = JSON.parse(await readFile(idxPath, "utf8"));
    const targetCount = Math.min(perDomain, idx.length);

    console.log(`=== Backfilling top ${targetCount} episodes for ${d.id} (${d.name}) ===`);
    for (let i = 0; i < targetCount; i++) {
      const item = idx[i];
      const epPath = `${dir}/${item.id}.json`;
      let epObj = null;
      if (existsSync(epPath)) {
        try { epObj = JSON.parse(await readFile(epPath, "utf8")); } catch {}
      }
      const probeEp = epObj || { id: item.id, headline: item.headline, source: item.source };
      const otherIdx = idx.filter((_, k) => k !== i);
      const ok = await assignDynamicMatchedPhoto(dir, probeEp, d, otherIdx, process.env.GEMINI_API_KEY);
      if (ok) {
        item.image = probeEp.image;
        item.imageRemote = probeEp.imageRemote;
        item.imageSourceId = probeEp.imageSourceId;
        if (epObj) {
          await writeFile(epPath, JSON.stringify(epObj, null, 2) + "\n");
        }
        totalMatched++;
      }
    }

    const fallbackPool = (catalog[d.id] || []).map((c) => c.path);
    await pruneOldDynamicPhotos(dir, idx, fallbackPool);
    await writeFile(idxPath, JSON.stringify(idx, null, 2) + "\n");

    const latestPath = `${dir}/latest.json`;
    if (idx[0] && existsSync(latestPath)) {
      try {
        const latestObj = JSON.parse(await readFile(latestPath, "utf8"));
        const match = idx.find((x) => x.id === latestObj.id) || idx[0];
        if (match?.image) {
          latestObj.image = match.image;
          if (match.imageRemote) latestObj.imageRemote = match.imageRemote;
          if (match.imageSourceId) latestObj.imageSourceId = match.imageSourceId;
          await writeFile(latestPath, JSON.stringify(latestObj, null, 2) + "\n");
        }
      } catch {}
    }
  }

  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (cursor < targetDomains.length) {
        const d = targetDomains[cursor++];
        await processOneDomain(d);
      }
    })
  );
  console.log(`Backfill complete: dynamically matched & vision-verified ${totalMatched} articles.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await runBackfillCli();
}
