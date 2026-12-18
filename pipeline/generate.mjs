// Hourly pipeline, per domain: Google News RSS -> newest unseen item -> Gemini writes kid-friendly episode JSON
// -> validate -> (optional neural TTS) -> save under episodes/<domain>/.
// Run: GEMINI_API_KEY=... node pipeline/generate.mjs [domainId|all]    (Node 20+, zero dependencies)
import { writeFile, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const TEXT_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-3.7-flash"];
const TTS_MODEL = "gemini-3.8-flash-tts";
const IMG_MODELS = ["gemini-3.1-flash-lite-image", "gemini-3.1-flash-image"];
const KEY = process.env.GEMINI_API_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gen = (model, body) =>
  fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${KEY}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
  }).then((r) => r.json());

async function genWithFallback(models, body) {
  let lastErr = "all models failed";
  for (const m of models) {
    try {
      const r = await gen(m, body);
      if (!r.error && r.candidates?.[0]?.content?.parts?.length) return { model: m, res: r };
      lastErr = `${m}: ${r.error?.message || "empty response"}`;
    } catch (e) {
      lastErr = `${m}: ${e.message}`;
    }
    await sleep(1000);
  }
  throw new Error(lastErr);
}

const domains = JSON.parse(await readFile("domains.json", "utf8"));
const arg = process.argv[2] || "all";
const wantSet = arg === "all" ? null : new Set(arg.split(",").map((s) => s.trim()).filter(Boolean));
const todo = wantSet ? domains.filter((d) => wantSet.has(d.id)) : domains;
if (!todo.length) throw new Error("unknown domain " + arg);

const decodeXml = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const strip = (s) => decodeXml(s).replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const tag = (x, t) => strip((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [, ""])[1]);
const urlTag = (x, t) => decodeXml((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [, ""])[1]).trim();

async function resolveArticleUrl(u) {
  if (!u) return u;
  try {
    const r = await fetch(u, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
    if (r.url && !r.url.includes("consent.google")) return r.url;
  } catch {}
  return u;
}

function parseFeed(xml, sourceName) {
  const entries = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)].slice(0, 8);
  return entries.map((m) => {
    const chunk = m[0];
    const title = tag(chunk, "title");
    const text = (tag(chunk, "description") || tag(chunk, "summary") || tag(chunk, "content")).slice(0, 420);
    const atomLink = (chunk.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i) || [, ""])[1];
    const url = decodeXml(atomLink || urlTag(chunk, "link")).trim();
    return { sourceName, title, text, url };
  }).filter((x) => x.title && x.url && /^https?:\/\//.test(x.url));
}

async function fetchOneFeed(name, url) {
  const r = await fetch(url, { headers: { "user-agent": "zephyrAI/1.0 (+https://zephyrbrief.com)" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseFeed(await r.text(), name);
}

async function fetchCandidates(d, seen) {
  const feeds = [...(d.feeds || [])];
  const results = await Promise.allSettled(feeds.map((f) => fetchOneFeed(f.name, f.url)));
  const buckets = results.filter((r) => r.status === "fulfilled" && r.value.length).map((r) => r.value);

  // Scoped Google News fallback if curated feeds returned few items
  if (buckets.reduce((n, b) => n + b.length, 0) < 6 && d.query) {
    try {
      const gUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(d.query + " when:2d")}&hl=en-US&gl=US&ceid=US:en`;
      const gItems = await fetchOneFeed("Curated News", gUrl);
      if (gItems.length) buckets.push(gItems);
    } catch {}
  }

  // Round-robin interleave across sources so every lab/journal/magazine gets representation
  const out = [], usedTitles = new Set();
  for (let round = 0; round < 6 && out.length < 12; round++) {
    for (const b of buckets) {
      const it = b[round];
      if (!it) continue;
      const key = it.title.toLowerCase();
      if (seen.has(it.title) || seen.has(it.url) || usedTitles.has(key)) continue;
      usedTitles.add(key);
      out.push(it);
      if (out.length >= 12) break;
    }
  }
  return out;
}

const PROMPT = (d, candidates) => `You are Zephy, a warm, witty, wise host explaining ${d.name} news to a curious 20-year-old over coffee.
Tone: humorous (dry wit, clever everyday metaphors), full of quiet wisdom, genuinely approachable and easy to follow. Never stiff, never textbook-y, never talking down. Define real technical terms naturally in a few plain words, and weave one memorable takeaway of wisdom into each scene. Write narration to be spoken aloud with natural rhythm and conversational pauses.

STEP 1 — PICK THE BEST STORY:
Review the ${candidates.length} candidate articles below from frontier company lab blogs, newest research papers, and top periodicals/magazines.
Select the SINGLE most groundbreaking, technically substantive, and valuable story (prioritize real breakthroughs, landmark papers, frontier releases, major clinical/scientific results, or consequential rulings; skip routine PR, fluff, local human-interest stories, or vague opinion pieces).
Set "sourceIndex" to the 1-based integer index of your chosen article.

STEP 2 — WRITE THE EPISODE:
Turn ONLY that chosen article into ONE JSON episode. Output JSON only. State as fact only what the chosen source supports. Background explanation of how the underlying tech generally works is allowed, but do not invent specifics about this announcement; say "typical design" in narration where needed.
Schema: {sourceIndex(1..${candidates.length}),id,generatedAt,headline(<=60 chars, punchy),source:{title,url},scenes:[
 {type:"problem",title,narration(60-90 words),i18n:{"zh-CN":(natural Simplified Chinese translation of narration)},hook(1 sentence),stats:[3 x {value,label}] (only numbers present in the source),bullets[3]},
 {type:"hld",title,narration(60-90 words walking the flow),i18n:{"zh-CN":(natural Simplified Chinese translation of narration)},
   layers:[3-5 x {id,label}] (left-to-right swimlanes, e.g. Client/Gateway/Services/Data or domain equivalents),
   nodes:[8-11 x {id,layer,label,kind(client|service|model|data|external|infra),tip(1-2 sentences: what it does),tradeoff(optional: cost/limit/risk)}],
   edges:[8-14 x {from,to,label(<=4 words describing what flows)}],
   flow:[6-9 node ids: ordered main request/data path; every consecutive pair MUST have an edge]},
 {type:"algorithm",title,narration(60-90 words),i18n:{"zh-CN":(natural Simplified Chinese translation of narration)},analogy(relatable to a 20-year-old),steps:[4-5 x {t,d}],code(optional 2-5 line pseudocode),formula(optional),gotcha,quiz:{q,options[3],answer(index),why}},
 {type:"apps",title,narration(40-70 words),i18n:{"zh-CN":(natural Simplified Chinese translation of narration)},cards:[3 x {emoji,title,text,stack(tech stack hint)}],tldr(1 sentence)}],
 faq:[3 x {q,a(2-3 concise sentences answering a likely follow-up on the key stats or implications, grounded in the source)}]}

CANDIDATES:
${candidates.map((c, i) => `[${i + 1}] (${c.sourceName}) ${c.title}\n    ${c.text}\n    URL: ${c.url}`).join("\n\n")}`;

function validate(ep) {
  const types = ep.scenes?.map((s) => s.type).join();
  if (types !== "problem,hld,algorithm,apps") throw new Error("bad scene order: " + types);
  const h = ep.scenes[1];
  if (!h?.nodes?.length || !h?.layers?.length || h.nodes.length < 5 || h.layers.length < 2) throw new Error("diagram too small");
  const layers = new Set(h.layers.map((l) => l.id));
  for (const n of h.nodes) if (!layers.has(n.layer)) n.layer = h.layers[0].id;
  const ids = new Set(h.nodes.map((n) => n.id));
  h.edges = (h.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to));
  h.flow = (h.flow || []).filter((id) => ids.has(id));
  if (h.flow.length < 3) h.flow = h.nodes.slice(0, Math.min(7, h.nodes.length)).map((n) => n.id);
  const has = (a, b) => h.edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  for (let i = 1; i < h.flow.length; i++) {
    if (!has(h.flow[i - 1], h.flow[i])) h.edges.push({ from: h.flow[i - 1], to: h.flow[i], label: "" });
  }
}

function wav(pcm) { // 24kHz 16-bit mono
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
let hasFfmpeg = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { hasFfmpeg = false; }

let hasEdgeTts = true;
try { execFileSync("python3", ["-c", "import edge_tts"], { stdio: "ignore" }); } catch { hasEdgeTts = false; }

async function addAudio(dir, ep, allowGeminiFallback) {
  await mkdir(`${dir}/audio/${ep.id}`, { recursive: true });
  for (const [i, s] of ep.scenes.entries()) {
    const mp3 = `${dir}/audio/${ep.id}/${i}.mp3`;
    if (hasEdgeTts) {
      try {
        execFileSync("python3", ["-m", "edge_tts", "--voice", "en-US-AndrewMultilingualNeural", "--rate=+2%", "--text", s.narration, "--write-media", mp3], { stdio: "ignore", timeout: 45000 });
        s.audio = mp3;
        continue;
      } catch (e) { console.warn("  edge-tts failed scene", i, e.message); }
    }
    if (!allowGeminiFallback) continue;
    try {
      const r = await gen(TTS_MODEL, {
        contents: [{ parts: [{ text: `Speak clearly and naturally, like a warm, witty, wise research podcast host: ${s.narration}` }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } } },
      });
      const base = `${dir}/audio/${ep.id}/${i}`;
      await writeFile(`${base}.wav`, wav(Buffer.from(r.candidates[0].content.parts[0].inlineData.data, "base64")));
      if (hasFfmpeg) { execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.wav`, "-b:a", "64k", mp3]); await rm(`${base}.wav`); s.audio = mp3; }
      else s.audio = `${base}.wav`;
      await sleep(7000);
    } catch (e) { console.warn("  tts failed scene", i, e.message); }
  }
  for (const old of (await readdir(`${dir}/audio`)).sort().reverse().slice(24)) await rm(`${dir}/audio/${old}`, { recursive: true, force: true });
}

async function addImage(dir, ep, d) {
  try {
    await mkdir(`${dir}/img`, { recursive: true });
    const prompt = `Minimalist 16:9 editorial spot illustration in the style of Anthropic Research: warm off-white parchment background (#F4F3EE), crisp charcoal ink linework (#141413), flat muted ${d.color} accents, generous whitespace, NO text or letters anywhere. Subject (${d.name}): ${ep.headline}. ${ep.scenes[0]?.hook || ""}`;
    const { res: r } = await genWithFallback(IMG_MODELS, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"] },
    });
    const part = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part) return;
    const ext = part.inlineData.mimeType?.includes("jpeg") ? "jpg" : "png";
    const file = `${dir}/img/${ep.id}.${ext}`;
    await writeFile(file, Buffer.from(part.inlineData.data, "base64"));
    ep.image = file;
    for (const old of (await readdir(`${dir}/img`)).sort().reverse().slice(48)) await rm(`${dir}/img/${old}`, { force: true });
  } catch (e) { console.warn("  img failed:", e.message); }
}

const published = [];
async function run(d) {
  const dir = `episodes/${d.id}`;
  await mkdir(dir, { recursive: true });
  let idx = [];
  try { idx = JSON.parse(await readFile(`${dir}/index.json`, "utf8")); } catch {}
  const seen = new Set(idx.flatMap((e) => [e.source, e.url].filter(Boolean)));
  const candidates = await fetchCandidates(d, seen);
  if (!candidates.length) return console.log(`[${d.id}] no new items, skipped`);

  const { model: usedModel, res } = await genWithFallback(TEXT_MODELS, { contents: [{ parts: [{ text: PROMPT(d, candidates) }] }], generationConfig: { responseMimeType: "application/json" } });
  const raw = res.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("empty model response");
  const ep = JSON.parse(raw);
  validate(ep);
  const pickIdx = Number.isInteger(ep.sourceIndex) && ep.sourceIndex >= 1 && ep.sourceIndex <= candidates.length ? ep.sourceIndex - 1 : 0;
  const item = candidates[pickIdx];
  delete ep.sourceIndex;
  const now = new Date().toISOString();
  const directUrl = await resolveArticleUrl(item.url);
  const srcTitle = item.sourceName ? `${item.title} — ${item.sourceName}` : item.title;
  ep.id = now.slice(0, 16).replace(":", "-"); ep.generatedAt = now; ep.domain = d.id; ep.source = { title: srcTitle, url: directUrl };
  if (hasEdgeTts || d.tts) await addAudio(dir, ep, Boolean(d.tts));
  await addImage(dir, ep, d);
  if (!ep.image && idx[0]?.image) ep.image = idx[0].image;
  await writeFile(`${dir}/latest.json`, JSON.stringify(ep, null, 2));
  await writeFile(`${dir}/${ep.id}.json`, JSON.stringify(ep, null, 2));
  idx = [{ id: ep.id, generatedAt: ep.generatedAt, headline: ep.headline, source: srcTitle, url: directUrl, ...(ep.image ? { image: ep.image } : {}) }, ...idx.filter((e) => e.id !== ep.id)];
  await writeFile(`${dir}/index.json`, JSON.stringify(idx, null, 2));
  console.log(`[${d.id}] saved ${ep.id} (${usedModel}, picked #${pickIdx + 1}/${candidates.length} from ${item.sourceName}): ${ep.headline}`);
  published.push({ domain: d, ep });
}

async function notifyPhone() {
  if (!published.length) return;
  const first = published[0];
  const title = published.length === 1
    ? `zephyrAI · ${first.domain.name}`
    : `zephyrAI · ${published.length} new briefings`;
  const lines = published.slice(0, 8).map(({ domain: d, ep }) => `${d.name}: ${ep.headline}`).join("\n");
  const firstUrl = `https://zephyrbrief.com/?d=${first.domain.id}`;

  // 1) Direct zephyrAI native Web Push (tapping opens zephyrAI app directly)
  const pushSecret = process.env.PUSH_SECRET?.trim();
  if (pushSecret) {
    try {
      const r = await fetch("https://zephyrbrief.com/api/notify", {
        method: "POST",
        headers: { "content-type": "application/json", "x-push-secret": pushSecret },
        body: JSON.stringify({
          title,
          body: published.length === 1 ? first.ep.headline : lines,
          url: `/index.html?d=${first.domain.id}`,
        }),
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed zephyrAI Web Push:", r.status);
    } catch (e) { console.warn("web push failed:", e.message); }
  }

  // 2) Discord webhook (optional)
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (discordUrl) {
    try {
      const desc = published.slice(0, 8).map(({ domain: d, ep }) =>
        `• **${d.name}** — [${ep.headline}](https://zephyrbrief.com/?d=${d.id})`
      ).join("\n");
      const content = published.length === 1
        ? `**${first.domain.name}:** ${first.ep.headline}`
        : `**${published.length} new briefings** — ${first.domain.name}: ${first.ep.headline}`;
      await fetch(discordUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: "zephyrAI",
          content,
          embeds: [{ title, url: firstUrl, color: 0xc96442, description: desc }],
        }),
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed Discord notification:", title);
    } catch (e) { console.warn("discord notify failed:", e.message); }
  }

  // 2) Optional ntfy.sh fallback
  const topic = process.env.NTFY_TOPIC?.trim();
  if (topic) {
    try {
      await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
        method: "POST",
        headers: { Title: title, Priority: "high", Click: firstUrl, Tags: "newspaper" },
        body: lines,
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed ntfy notification:", title);
    } catch (e) { console.warn("ntfy notify failed:", e.message); }
  }
}

for (const d of todo) {
  try { await run(d); } catch (e) { console.error(`[${d.id}] failed:`, e.message); } // one bad domain never blocks the rest
  await sleep(4000); // text model free-tier RPM
}
await notifyPhone();
