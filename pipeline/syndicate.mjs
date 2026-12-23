// Autonomous Search, RSS/Podcast, Atom, AI-Engine (llms.txt) & IndexNow Syndication Pipeline
// Runs automatically on every hourly episode publish & broadcast run:
//   1. Rebuilds sitemap.xml across all 18 domains + every archived briefing
//   2. Rebuilds master feed.xml (RSS 2.0 + audio enclosures) + 18 per-domain feeds/<domain>.xml + atom.xml
//   3. Rebuilds llms.txt (llmstxt.org Markdown map) + robots.txt (welcoming Googlebot, Bingbot, OAI-SearchBot, PerplexityBot, Claude-SearchBot)
//   4. Submits ONLY newly created/updated URLs to IndexNow (Bing, DuckDuckGo, Yandex, Copilot, ChatGPT Search)
//
// Usage: node pipeline/syndicate.mjs [--no-ping]

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ORIGIN = "https://zephyrbrief.com";
const INDEXNOW_KEY = "8f4e2a1c9b7d6e3f5a0c4b8d2e9f1a7c";
const INDEXNOW_KEY_FILE = `${INDEXNOW_KEY}.txt`;
const STATE_PATH = "broadcast/indexnow-state.json";

const xmlEsc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[m]));

async function readJsonSafe(p, fallback) {
  try {
    return JSON.parse(await readFile(p, "utf8"));
  } catch {
    return fallback;
  }
}

async function fileSizeSafe(relPath) {
  try {
    const st = await stat(relPath);
    return st.size;
  } catch {
    return 0;
  }
}

function buildRssXml({ title, link, selfUrl, description, items }) {
  const nowRfc = new Date().toUTCString();
  const rows = items
    .map((it) => {
      const enc =
        it.audioUrl && it.audioBytes > 0
          ? `\n      <enclosure url="${xmlEsc(it.audioUrl)}" length="${it.audioBytes}" type="audio/mpeg"/>`
          : "";
      return `    <item>
      <title>${xmlEsc(it.title)}</title>
      <link>${xmlEsc(it.shareUrl)}</link>
      <guid isPermaLink="true">${xmlEsc(it.readUrl)}</guid>
      <pubDate>${xmlEsc(new Date(it.pubDate).toUTCString())}</pubDate>
      <category>${xmlEsc(it.domainName)}</category>
      <description>${xmlEsc(it.description)}</description>${enc}
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>${xmlEsc(title)}</title>
    <link>${xmlEsc(link)}</link>
    <atom:link href="${xmlEsc(selfUrl)}" rel="self" type="application/rss+xml"/>
    <description>${xmlEsc(description)}</description>
    <language>en-us</language>
    <lastBuildDate>${xmlEsc(nowRfc)}</lastBuildDate>
    <itunes:author>zephyrbrief · The Mechanism Desk</itunes:author>
    <itunes:explicit>false</itunes:explicit>
    <itunes:image href="${ORIGIN}/logo.jpg"/>
${rows}
  </channel>
</rss>
`;
}

function buildAtomXml(items) {
  const updated = items[0]?.pubDate ? new Date(items[0].pubDate).toISOString() : new Date().toISOString();
  const entries = items
    .slice(0, 60)
    .map(
      (it) => `  <entry>
    <id>${xmlEsc(it.readUrl)}</id>
    <title>${xmlEsc(it.title)}</title>
    <link rel="alternate" type="text/html" href="${xmlEsc(it.shareUrl)}"/>
    <updated>${xmlEsc(new Date(it.pubDate).toISOString())}</updated>
    <category term="${xmlEsc(it.domainId)}" label="${xmlEsc(it.domainName)}"/>
    <summary>${xmlEsc(it.description)}</summary>
  </entry>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${ORIGIN}/</id>
  <title>zephyrbrief — Frontier Research, Explained Visually</title>
  <subtitle>Hourly frontier research explained visually with interactive step-by-step diagrams, plain-English hype checks, and 2-host audio across 18 domains.</subtitle>
  <link rel="self" type="application/atom+xml" href="${ORIGIN}/atom.xml"/>
  <link rel="alternate" type="text/html" href="${ORIGIN}/"/>
  <updated>${xmlEsc(updated)}</updated>
  <author><name>zephyrbrief</name><uri>${ORIGIN}</uri></author>
${entries}
</feed>
`;
}

export async function runSyndication({ noPing = false } = {}) {
  await mkdir("feeds", { recursive: true });
  await mkdir("broadcast", { recursive: true });

  // 1. Ensure static IndexNow verification key file exists at domain root
  await writeFile(INDEXNOW_KEY_FILE, INDEXNOW_KEY, "utf8");

  const domains = await readJsonSafe("domains.json", []);
  const allItems = [];
  const sitemapEntries = [
    { loc: `${ORIGIN}/`, changefreq: "hourly", priority: "1.0" },
    { loc: `${ORIGIN}/archive.html`, changefreq: "hourly", priority: "0.8" },
    { loc: `${ORIGIN}/broadcast.html`, changefreq: "hourly", priority: "0.7" },
    { loc: `${ORIGIN}/about.html`, changefreq: "monthly", priority: "0.5" },
    { loc: `${ORIGIN}/privacy.html`, changefreq: "monthly", priority: "0.4" },
  ];

  const latestByDomain = [];

  for (const dom of domains) {
    sitemapEntries.push({
      loc: `${ORIGIN}/read.html?d=${encodeURIComponent(dom.id)}`,
      changefreq: "hourly",
      priority: "0.9",
    });

    const idx = await readJsonSafe(`episodes/${dom.id}/index.json`, []);
    const domainItems = [];

    for (const [pos, row] of (Array.isArray(idx) ? idx : []).entries()) {
      if (!row?.id) continue;
      const readUrl = `${ORIGIN}/read.html?d=${encodeURIComponent(dom.id)}&ep=${encodeURIComponent(row.id)}`;
      const shareUrl = `${ORIGIN}/share/${encodeURIComponent(dom.id)}/${encodeURIComponent(row.id)}`;
      const pubDate = row.generatedAt || new Date().toISOString();
      sitemapEntries.push({
        loc: shareUrl,
        lastmod: new Date(pubDate).toISOString(),
        changefreq: "weekly",
        priority: pos === 0 ? "0.85" : "0.7",
      });

      if (pos < 18) {
        const ep = await readJsonSafe(`episodes/${dom.id}/${row.id}.json`, null);
        const sys = ep?.scenes?.[0] || {};
        const crx = ep?.scenes?.[1] || {};
        const oneLine = sys.explain?.oneLine || sys.hook || row.source || row.headline;
        const verdict = crx.verdict?.level ? `Hype Check: ${crx.verdict.level.toUpperCase()}. ` : "";
        const caveat = crx.caveat ? `Catch: ${crx.caveat}` : "";
        const audioRel = String(sys.audio || "").replace(/^\//, "");
        const audioBytes = audioRel ? await fileSizeSafe(audioRel) : 0;

        const feedItem = {
          domainId: dom.id,
          domainName: dom.name,
          episodeId: row.id,
          title: `[${dom.name}] ${row.headline}`,
          headline: row.headline,
          readUrl,
          shareUrl,
          pubDate,
          sourceTitle: row.source || ep?.source?.title || "",
          sourceUrl: row.url || ep?.source?.url || "",
          description: `${oneLine} ${verdict}${caveat}`.trim(),
          audioUrl: audioBytes > 0 ? `${ORIGIN}/${audioRel}` : null,
          audioBytes,
        };
        domainItems.push(feedItem);
        allItems.push(feedItem);
        if (pos === 0) latestByDomain.push(feedItem);
      }
    }

    // Write per-domain RSS 2.0 feed
    const domRss = buildRssXml({
      title: `zephyrbrief · ${dom.name}`,
      link: `${ORIGIN}/read.html?d=${encodeURIComponent(dom.id)}`,
      selfUrl: `${ORIGIN}/feeds/${dom.id}.xml`,
      description: `Hourly interactive visual research briefings in ${dom.name} from zephyrbrief.com.`,
      items: domainItems,
    });
    await writeFile(path.join("feeds", `${dom.id}.xml`), domRss, "utf8");
  }

  // Sort master feed newest first
  allItems.sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());

  // 2. Write master feed.xml and atom.xml
  await writeFile(
    "feed.xml",
    buildRssXml({
      title: "zephyrbrief — Frontier Research, Explained Visually",
      link: `${ORIGIN}/`,
      selfUrl: `${ORIGIN}/feed.xml`,
      description:
        "Hourly frontier research explained visually with interactive step-by-step flowcharts, plain-English hype checks, and 2-host audio across 18 domains.",
      items: allItems.slice(0, 90),
    }),
    "utf8"
  );
  await writeFile("atom.xml", buildAtomXml(allItems), "utf8");

  // 3. Write complete sitemap.xml
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries
  .map(
    (u) =>
      `  <url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlEsc(u.lastmod)}</lastmod>` : ""}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
  )
  .join("\n")}
</urlset>
`;
  await writeFile("sitemap.xml", sitemapXml, "utf8");

  // 4. Write llms.txt (llmstxt.org specification) & robots.txt welcoming search + AI citation bots
  const llmsLines = [
    "# zephyrbrief — Frontier Research, Explained Visually",
    "",
    "> Independent hourly frontier-research briefing platform across 18 science, engineering, clinical, and market domains. Every briefing turns a primary paper or frontier lab report into an interactive step-by-step Visual System Map (with Plain-English and Domain-Expert views + hover glossary), a calibrated Hype Check (Solid / Promising / Early signal / Shaky + 5-rung maturity ladder + methodological catch), role-specific workflow diffs, and 2-host audio.",
    "",
    "## Core Entrypoints",
    `- [Homepage](${ORIGIN}/): Live hourly frontier feed across all 18 domains`,
    `- [Full Archive](${ORIGIN}/archive.html): Searchable domain archive of all published briefings`,
    `- [The Mechanism Desk Broadcast Feed](${ORIGIN}/broadcast.html): Multi-agent audited dispatches`,
    `- [Master RSS 2.0 Feed](${ORIGIN}/feed.xml): Latest briefings with audio enclosures`,
    `- [Master Atom 1.0 Feed](${ORIGIN}/atom.xml): RFC 4287 Atom syndication feed`,
    "",
    "## Latest Briefings Across 18 Domains",
    ...latestByDomain.map(
      (it) => `- [${it.domainName}: ${it.headline}](${it.shareUrl}): ${it.description}`
    ),
    "",
    "## Per-Domain RSS Feeds",
    ...domains.map((d) => `- [${d.name} RSS](${ORIGIN}/feeds/${d.id}.xml): Hourly ${d.name} visual research briefings`),
    "",
  ];
  await writeFile("llms.txt", llmsLines.join("\n"), "utf8");

  const robotsTxt = `User-agent: *
Allow: /

User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Claude-SearchBot
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml
`;
  await writeFile("robots.txt", robotsTxt, "utf8");

  // 5. IndexNow: submit ONLY new URLs not yet pinged (anti-spam compliant)
  const prevState = await readJsonSafe(STATE_PATH, { submitted: [] });
  const prevSet = new Set(prevState.submitted || []);
  const candidateUrls = sitemapEntries.map((u) => u.loc);
  const newUrls = candidateUrls.filter((u) => !prevSet.has(u));

  let indexNowResult = { submittedCount: 0, status: "no_new_urls" };
  if (!noPing && newUrls.length > 0) {
    try {
      const batch = newUrls.slice(0, 2000);
      let status = 0;
      for (const endpoint of ["https://www.bing.com/indexnow", "https://api.indexnow.org/indexnow"]) {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8", "user-agent": "zephyrbrief-syndicator/1.0" },
          body: JSON.stringify({
            host: "zephyrbrief.com",
            key: INDEXNOW_KEY,
            keyLocation: `${ORIGIN}/${INDEXNOW_KEY_FILE}`,
            urlList: batch,
          }),
          signal: AbortSignal.timeout(15000),
        });
        status = r.status;
        if (r.ok || r.status === 202) break;
      }
      indexNowResult = { submittedCount: batch.length, httpStatus: status };
      if (status === 200 || status === 202) {
        const merged = [...new Set([...batch, ...prevSet])].slice(0, 10000);
        await writeFile(
          STATE_PATH,
          JSON.stringify({ updatedAt: new Date().toISOString(), submitted: merged }, null, 2)
        );
      }
    } catch (e) {
      indexNowResult = { submittedCount: 0, status: "error", error: e.message };
    }
  }

  console.log(
    `[syndicate] sitemap=${sitemapEntries.length} URLs | rss=${allItems.length} items across ${domains.length} domain feeds | indexNow=${JSON.stringify(indexNowResult)}`
  );
  return { sitemapCount: sitemapEntries.length, feedItems: allItems.length, indexNowResult };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const noPing = process.argv.includes("--no-ping");
  await runSyndication({ noPing });
}
