// Deterministic Stage-0 Anti-Slop, Anti-Robot-Jargon & Traffic-Appeal Linter for zephyrbrief broadcasts.
// Enforces .agents/skills/broadcast-quality/SKILL.md before and after the 4-Agent Debate Council.
// CLI: node pipeline/broadcast-lint.mjs [broadcast/queue.json]

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
export const graphemes = (s) => [...seg.segment(String(s || ""))].length;
export const xWeightedLen = (s) => graphemes(String(s || "").replace(/https?:\/\/\S+/g, "x".repeat(23)));
export const utf8Bytes = (s) => Buffer.byteLength(String(s || ""), "utf8");
const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
const norm = (s) => String(s || "").toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set("the a an and or of to in on for with from by at as is are was were be been it its this that these those their into over under about after before than then them they you we not no but so if how what why when who which will can could would should may might more most less new first last also just only".split(" "));

export function jaccard(a, b) {
  const A = new Set(norm(a).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
  const B = new Set(norm(b).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function openingBigram(text) {
  const stripped = String(text || "").trim().replace(/^\[[^\]]+\]\s*/, "");
  const ws = norm(stripped).split(" ").filter(Boolean);
  return ws.slice(0, 3).join(" ");
}

// Tier A + B + C Hard-Banned AI-Slop Lexicon
const SLOP_TIER_A = /\b(delv(e|es|ed|ing)|underscor(e|es|ed|ing)|spearhead\w*|bolster\w*|foster\w*|garner\w*|illuminat\w*|unveil\w*|unleash\w*|supercharg\w*|revolutioniz\w*|democratiz\w*|reimagin\w*|transcend\w*|embark\w*|skyrocket\w*|catapult\w*|tapestry|beacon|testament to|harbinger|paradigm shift|watershed moment|holy grail|silver bullet|quantum leap|sea change|north star|secret sauce|magic bullet|dawn of)\b/i;
const SLOP_TIER_B = /\b(paradigms?|synerg\w*|orthogonal\w*|holistic\w*|utiliz\w*|operationaliz\w*|stakeholders?|unfair advantage|playbook|game[- ]chang\w*|10x|groundbreaking|jaw[- ]dropping|mind[- ]blowing|earth[- ]shattering|eye[- ]opening|breathtaking|bleeding[- ]edge|cutting[- ]edge|next[- ]gen(eration)?|seamless(ly)?|transformative|insane|wild)\b/i;
const SLOP_TIER_C = /\b(in today'?s fast[- ]paced|in an era of|in the ever[- ]evolving|as we navigate|landscape of|realm of|it'?s worth noting|it is important to note|at its core|at the end of the day|the bottom line is|let'?s unpack|let'?s dive in|deep dive|here'?s the kicker|here'?s the thing|make no mistake)\b/i;

// Hard-Banned Bureaucratic / Academic-Essay / Formal-Brochure Sludge & Canned AI Template Labels
const ROBOT_RUNG_RE = /\brung\s*[1-5]\s*\/\s*5\b/i;
const ROBOT_HEADER_RE = /^[A-Z][A-Z &/-]{2,26}\s*[·|]\s*[^:\n]{2,45}:/;
const ROBOT_JARGON_RE = /\b(operational mechanism|operates in sequence|causal crux|causal spine|mapped causally|aggregate household|sentiment bottlenecks?|liquidity gates?|physical retail settlement|provenance footer|watchlist move|practitioner move|zero-click triad|reality check\s*:|underlying mechanisms?|primary research|tight schedules|observational traits|electrophysiological|endophenotypes?|moreover|furthermore|consequently|subsequently|additionally|facilitat(e|es|ed|ing)|demonstrat(e|es|ed|ing)|isolat(e|es|ed|ing) distinct|stratified)\b/i;
const FORMAL_BROCHURE_BULLET_RE = /(?:^|\n)\s*[•\-*]\s*[A-Z][A-Za-z0-9 +&/-]{2,34}:\s+/;

const NOT_X_ITS_Y = /\b((it'?s|this is|that'?s|they'?re)\s+not\s+(just|merely|simply|only|about)|more than (just|merely|simply)|move over,)\b/i;
const RHETORICAL_QA = /\b(why does (this|it) matter\?|what'?s the catch\?|the catch\?|the result\?|the secret\?|sound familiar\?|what if i told you|ever wondered)\b/i;
const BANNED_OPENER = /^(breaking|just in|huge|alert|urgent|thread|a thread|scientists just|buckle up|stop scrolling|most people don'?t|99% of)\b/i;
const BANNED_CLOSER = /\b(thoughts\?|agree\?|drop a comment|bookmark this|save this for later|repost if|follow (us |me )?for more|stay tuned)\b/i;
const LINKEDIN_COMMENT_BRIDGE = /\b(link in (the )?(first )?comments?|in the first comment|check (the )?comments? below|see first comment)\b/i;
const WITHHELD_TEASER = /\b(read more to find out|click to see the catch|here'?s the catch\s*[↓⬇]|full catch below)\b/i;

// First-person casual friend voice + light product mention + casual feedback ask
const FIRST_PERSON_RE = /\b(I|I'm|I've|I'd|my|me)\b/;
const PRODUCT_FEATURE_RE = /\b(diagram\w*|flowchart\w*|visual map|audio|listen\w*|240\+ languages)\b/i;
const FEEDBACK_ASK_RE = /\b(feedback|suggest\w*|advice|critique|improve\w*|curious how|how do you|what feels (off|clunky|annoying|weird)|poke around|give it a (spin|try|look)|tell me (what|honestly|brutally)|what sucks|rough around the edges)\b/i;

const EMOJI_RE = /\p{Extended_Pictographic}/u;
const MATH_BOLD_RE = /[\u{1D400}-\u{1D7FF}]/u;
const HASHTAG_RE = /(?:^|\s)#[a-zA-Z][a-zA-Z0-9_]{1,30}\b/;
const URL_RE = /https?:\/\/\S+/i;

const BANNED_SUBREDDITS = new Set(["internetisbeautiful", "r/internetisbeautiful"]);
const REDDIT_FILTER_TRIGGER_RE = /\b(dicker|sex(ual|ually)?|porn\w*|nude\w*|naked|nsfw|suicide|self[- ]harm|kill(ing|ed)?\s+people)\b/i;
const PRIMARY_SOURCE_ONLY_SUBS = new Set([
  "science", "neuroscience", "medicine", "machinelearning", "hardware", "netsec", "chemistry", "longevity",
]);

const ALLOWED_CAPS = new Set([
  "AI", "DNA", "RNA", "ATP", "ADP", "USA", "US", "UK", "EU", "CEO", "GPU", "CPU", "TPU", "NPU",
  "API", "FDA", "NASA", "ISS", "UV", "CO2", "PCR", "MRI", "DEXA", "IEEE", "NIH", "WHO", "GDP",
  "VC", "YC", "IT", "OS", "AWS", "GCP", "PT", "ML", "LLM", "RL", "RAM", "HBM", "HBM3", "HBM3E",
  "SRAM", "DRAM", "EV", "GLP", "GLP-1", "GIP", "RTL", "FPGA", "ASIC", "EDA", "DFT", "BGP", "TLS",
  "TCP", "UDP", "HTTP", "HTTPS", "SNARK", "ZK", "QKD", "NEJM", "JAMA", "BMJ", "BJSM", "BIS",
  "RCT", "CVE", "POC", "SOC", "HPX", "NOCA", "IIT", "LRA", "LUFS", "PCB", "CAD", "DFM", "MFA", "TAP", "SDN",
  "PDFS", "ARXIV", "TLDR",
]);

function checkCasualBrevity(label, text, { maxParaChars = 235, maxSentenceWords = 24, requireLineBreaks = false } = {}, E, W) {
  const s = String(text || "").trim();
  if (!s) return;
  if (FORMAL_BROCHURE_BULLET_RE.test(s)) {
    E(`${label}.formal-bullets`, `${label} uses formal brochure bullets ('• Feature: ...') — write casual short friend-chat lines instead`);
  }
  const strippedUrls = s.replace(/https?:\/\/\S+/g, "").trim();
  const paras = strippedUrls.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (requireLineBreaks && paras.length < 3) {
    E(`${label}.no-linebreaks`, `${label} is lumped into ${paras.length} block(s) — break thoughts into short airy lines (3–14 words per line)`);
  }
  for (const p of paras) {
    if (graphemes(p) > maxParaChars) {
      E(`${label}.wall-of-text`, `${label} has a dense ${graphemes(p)}-char paragraph (max ${maxParaChars}) — split into short casual lines`);
      break;
    }
  }
  const sentences = strippedUrls.split(/[.?\n]+/).map((x) => x.trim()).filter(Boolean);
  for (const sent of sentences) {
    const wc = words(sent).length;
    if (wc > maxSentenceWords) {
      E(`${label}.long-sentence`, `${label} has a formal ${wc}-word sentence (max ${maxSentenceWords} words) — talk in short casual sentences like texting a friend`);
      break;
    }
  }
}

function checkCommonProse(label, text, { maxEmdash = 2, allowUrls = false, domainId = "" } = {}, E, W) {
  const s = String(text || "").trim();
  if (!s) {
    E(`${label}.empty`, `${label} is empty`);
    return;
  }
  const mA = s.match(SLOP_TIER_A);
  if (mA) E(`${label}.slop-a`, `${label} contains banned LLM cliché "${mA[0]}"`);
  const mB = s.match(SLOP_TIER_B);
  if (mB) E(`${label}.slop-b`, `${label} contains hype buzzword "${mB[0]}"`);
  if (domainId !== "finance" && /\bleverag(e|es|ed|ing)\b/i.test(s)) {
    E(`${label}.slop-leverage`, `${label} uses corporate buzzword "leverage"`);
  }
  const mC = s.match(SLOP_TIER_C);
  if (mC) E(`${label}.slop-c`, `${label} contains throat-clearing glue "${mC[0]}"`);

  if (ROBOT_RUNG_RE.test(s)) E(`${label}.robot-rung`, `${label} exposes internal schema jargon "Rung X/5" (use plain English instead)`);
  if (ROBOT_HEADER_RE.test(s)) E(`${label}.robot-header`, `${label} starts with robotic "DOMAIN · Source:" header instead of a human hook`);
  const mRob = s.match(ROBOT_JARGON_RE);
  if (mRob) E(`${label}.robot-jargon`, `${label} uses bureaucratic robot jargon "${mRob[0]}"`);

  if (NOT_X_ITS_Y.test(s)) E(`${label}.not-x-its-y`, `${label} uses banned "Not X, it's Y" rhetorical antithesis`);
  if (RHETORICAL_QA.test(s)) E(`${label}.rhetorical-qa`, `${label} uses rhetorical self-Q&A hook`);
  if (BANNED_OPENER.test(s.slice(0, 95))) E(`${label}.opener`, `${label} starts with a banned low-trust opener`);
  if (BANNED_CLOSER.test(s.slice(-160))) E(`${label}.closer`, `${label} ends with engagement-bait closer`);
  if (WITHHELD_TEASER.test(s)) E(`${label}.teaser`, `${label} withholds the catch behind a teaser`);

  if (s.includes("!")) E(`${label}.exclamation`, `${label} contains an exclamation mark (!)`);
  if (/\.\.\.|…/.test(s)) E(`${label}.ellipsis`, `${label} contains trailing ellipsis (... or …)`);
  if (EMOJI_RE.test(s)) E(`${label}.emoji`, `${label} contains an emoji (0 allowed)`);
  if (MATH_BOLD_RE.test(s)) E(`${label}.unicode-bold`, `${label} contains Unicode math-bold spam characters`);
  if (HASHTAG_RE.test(s)) E(`${label}.hashtag`, `${label} contains a hashtag (0 allowed)`);

  const emCount = (s.match(/—/g) || []).length;
  if (emCount > maxEmdash) W(`${label}.emdash`, `${label} uses ${emCount} em-dashes (max ${maxEmdash})`);

  if (!allowUrls && URL_RE.test(s)) {
    E(`${label}.url-forbidden`, `${label} must contain 0 URLs (put links in reply/provenance slot)`);
  }

  const shout = (s.match(/\b[A-Z][A-Z0-9-]{3,}\b/g) || []).filter(
    (w) => !ALLOWED_CAPS.has(w) && !/^[A-Z]{2,5}\d+$/.test(w)
  );
  if (shout.length) W(`${label}.allcaps`, `${label} has non-whitelisted ALL-CAPS token(s): ${shout.slice(0, 3).join(", ")}`);
}

export function lintBroadcastPackage(pkg, { ep, domainId = "", ledger = [] } = {}) {
  const errors = [];
  const warns = [];
  const E = (id, msg) => errors.push({ id, msg });
  const W = (id, msg) => warns.push({ id, msg });

  const shareUrl = `https://zephyrbrief.com/share/${domainId}/${ep?.id || ""}`;
  const primaryUrl = String(ep?.source?.url || "").trim();

  // 1. X (Twitter): Short casual friend-chat Root (no URLs, 110-360 chars) + Reply (<=275 chars, link + casual feedback ask)
  const x = pkg?.x || {};
  checkCommonProse("x.root", x.root, { maxEmdash: 3, allowUrls: false, domainId }, E, W);
  checkCasualBrevity("x.root", x.root, { maxParaChars: 210, maxSentenceWords: 23, requireLineBreaks: true }, E, W);
  const xLen = graphemes(x.root);
  if (xLen < 100 || xLen > 380) E("x.root-len", `x.root is ${xLen} chars (target 120–340 short casual lines)`);
  if (!FIRST_PERSON_RE.test(`${x.root || ""} ${x.reply || ""}`)) {
    E("x.first-person", "X thread must be narrated in first-person ('I' / 'my') as the builder, never dry 3rd-person news wire");
  }
  const xReply = String(x.reply || "").trim();
  if (!xReply) E("x.reply-empty", "x.reply is empty");
  else {
    checkCommonProse("x.reply", xReply, { maxEmdash: 2, allowUrls: true, domainId }, E, W);
    if (xWeightedLen(xReply) > 276) E("x.reply-len", `x.reply is ${xWeightedLen(xReply)} X-weighted chars (max 276)`);
    if (!xReply.includes(`/share/${domainId}/`)) E("x.reply-share", "x.reply missing zephyrbrief /share/ link");
    if (!PRODUCT_FEATURE_RE.test(`${x.root || ""} ${xReply}`)) {
      E("x.product-pitch", "X thread must highlight zephyrbrief's clickable diagrams / audio / 240+ languages");
    }
  }
  if (x.single) {
    checkCommonProse("x.single", x.single, { maxEmdash: 2, allowUrls: false, domainId }, E, W);
    if (graphemes(x.single) > 212) E("x.single-len", `x.single is ${graphemes(x.single)} chars (max 212 for 1-click 280-char X post)`);
  }

  // 2. Bluesky: 2-3 skeets in first-person builder voice, every skeet <= 295 graphemes & <= 3000 bytes
  const bsky = pkg?.bluesky || {};
  const skeets = Array.isArray(bsky.skeets) ? bsky.skeets : [];
  if (skeets.length < 2 || skeets.length > 3) {
    E("bsky.count", `bluesky.skeets must have 2–3 skeets (got ${skeets.length})`);
  } else {
    skeets.forEach((sk, idx) => {
      const isLast = idx === skeets.length - 1;
      const g = graphemes(sk);
      const b = utf8Bytes(sk);
      if (g > 275) E(`bsky.len-${idx + 1}`, `bluesky skeet ${idx + 1} is ${g} graphemes (keep breezy <= 275)`);
      if (b > 2950) E(`bsky.bytes-${idx + 1}`, `bluesky skeet ${idx + 1} exceeds UTF-8 byte cap`);
      checkCommonProse(`bsky.s${idx + 1}`, sk, { maxEmdash: 2, allowUrls: isLast, domainId }, E, W);
      checkCasualBrevity(`bsky.s${idx + 1}`, sk, { maxParaChars: 215, maxSentenceWords: 23 }, E, W);
    });
    const fullBsky = skeets.join(" ");
    if (!FIRST_PERSON_RE.test(fullBsky)) {
      E("bsky.first-person", "Bluesky thread must be narrated in first-person ('I' / 'my') as the builder");
    }
    if (!PRODUCT_FEATURE_RE.test(fullBsky)) {
      E("bsky.product-pitch", "Bluesky thread must highlight zephyrbrief's interactive diagrams / audio / 240+ languages");
    }
    const lastSk = String(skeets[skeets.length - 1] || "");
    if (!lastSk.includes(`/share/${domainId}/`)) {
      E("bsky.share-missing", "final bluesky skeet must include zephyrbrief /share/ URL");
    }
  }

  // 3. LinkedIn: 220–720 prose chars (excluding URLs), ultra-casual short-line friend chat ("how I feel" + short lines + zero brochure bullets)
  const li = String(pkg?.linkedin?.memo || "").trim();
  checkCommonProse("linkedin", li, { maxEmdash: 4, allowUrls: true, domainId }, E, W);
  checkCasualBrevity("linkedin", li, { maxParaChars: 225, maxSentenceWords: 23, requireLineBreaks: true }, E, W);
  const liProseLen = graphemes(li.replace(/https?:\/\/\S+/g, "").trim());
  if (liProseLen < 220 || liProseLen > 740) E("linkedin.len", `linkedin.memo prose is ${liProseLen} chars excluding URLs (target 260–680 short casual lines, never a long formal essay)`);
  if (LINKEDIN_COMMENT_BRIDGE.test(li)) {
    E("linkedin.comment-bridge", "linkedin.memo contains 'link in first comment' bridge phrase (triggers 80% NLP suppression)");
  }
  const firstLine = li.split("\n").find((l) => l.trim()) || "";
  if (graphemes(firstLine) > 210) {
    W("linkedin.fold", `linkedin line 1 is ${graphemes(firstLine)} chars (target <= 195 above '...more' fold)`);
  }
  if (!FIRST_PERSON_RE.test(firstLine) && !FIRST_PERSON_RE.test(li.slice(0, 260))) {
    E("linkedin.first-person-hook", "linkedin.memo opening must start in authentic first-person ('I' / 'my') sharing the builder's lived frustration or story");
  }
  if (!FEEDBACK_ASK_RE.test(li)) {
    E("linkedin.feedback-ask", "linkedin.memo must close with a genuine, humble builder ask for feedback, advice, or peer experience");
  }
  if (!li.includes(`/share/${domainId}/`)) {
    E("linkedin.share-missing", "linkedin.memo must include clickable zephyrbrief /share/ link");
  }
  if (!/zephyrbrief/i.test(li) || !PRODUCT_FEATURE_RE.test(li)) {
    E("linkedin.product-pitch", "linkedin.memo must naturally explain zephyrbrief.com's benefits (clickable diagrams, audio, 240+ languages)");
  }

  // 4. Threads: Short airy friend-chat Root <= 360 chars (0 URLs) + Reply <= 340 chars (/share/ link + casual feedback ask)
  if (pkg?.threads?.root) {
    checkCommonProse("threads.root", pkg.threads.root, { maxEmdash: 3, allowUrls: false, domainId }, E, W);
    checkCasualBrevity("threads.root", pkg.threads.root, { maxParaChars: 215, maxSentenceWords: 23, requireLineBreaks: true }, E, W);
    if (graphemes(pkg.threads.root) > 370) {
      E("threads.root-len", `threads.root is ${graphemes(pkg.threads.root)} chars (max 370 — keep it short & casual)`);
    }
    const thReply = String(pkg.threads?.reply || "").trim();
    if (!thReply) E("threads.reply-empty", "threads.reply is empty");
    else {
      checkCommonProse("threads.reply", thReply, { maxEmdash: 2, allowUrls: true, domainId }, E, W);
      if (graphemes(thReply) > 490) E("threads.reply-len", `threads.reply is ${graphemes(thReply)} chars (max 490)`);
      if (!thReply.includes(`/share/${domainId}/`)) E("threads.share-missing", "threads.reply missing zephyrbrief /share/ link");
      if (!FIRST_PERSON_RE.test(`${pkg.threads.root} ${thReply}`)) {
        E("threads.first-person", "Threads post must use first-person builder voice ('I' / 'my')");
      }
      if (!PRODUCT_FEATURE_RE.test(`${pkg.threads.root} ${thReply}`)) {
        E("threads.product-pitch", "Threads post+reply must highlight zephyrbrief's clickable diagram / audio / 240+ language benefits");
      }
    }
  }

  // 5. Reddit: Human-dispatched only, allowed subreddit, filter-safe wording, disclosure footer
  const rd = pkg?.reddit || {};
  const sub = String(rd.subreddit || "").trim().replace(/^\/?r\//i, "").toLowerCase();
  if (!sub) E("reddit.sub-empty", "reddit.subreddit is empty");
  if (BANNED_SUBREDDITS.has(sub)) {
    E("reddit.sub-banned", `r/${sub} bans AI-generated sites — never target this subreddit`);
  }
  const rdUrl = String(rd.linkUrl || "").trim();
  if (PRIMARY_SOURCE_ONLY_SUBS.has(sub) && rdUrl.includes("zephyrbrief.com")) {
    E("reddit.linkjack", `r/${sub} requires the primary paper/lab URL as linkUrl, never zephyrbrief.com`);
  }
  checkCommonProse("reddit.title", rd.title, { maxEmdash: 1, allowUrls: false, domainId }, E, W);
  const rdFilterHit = `${rd.title || ""} ${rdUrl}`.match(REDDIT_FILTER_TRIGGER_RE);
  if (rdFilterHit) {
    W("reddit.nsfw-false-positive", `Reddit title/URL contains "${rdFilterHit[0]}" which can trip Reddit's automated NSFW/safety filter`);
  }
  const rdBody = String(rd.starterComment || "").trim();
  checkCommonProse("reddit.comment", rdBody, { maxEmdash: 3, allowUrls: true, domainId }, E, W);
  checkCasualBrevity("reddit.comment", rdBody, { maxParaChars: 260, maxSentenceWords: 24, requireLineBreaks: true }, E, W);
  if (!/zephyrbrief\.com/i.test(rdBody)) {
    E("reddit.disclosure-missing", "reddit.starterComment must include zephyrbrief.com link & disclosure");
  }

  // 6. Discord Rich Embed: no @everyone/@here, PNG og image (never .svg!)
  const dc = pkg?.discord || {};
  const dcJson = JSON.stringify(dc);
  if (/@everyone|@here/i.test(dcJson)) E("discord.ping", "discord payload contains banned @everyone/@here ping");
  if (/\.svg(\?|"|$)/i.test(dcJson)) E("discord.svg-image", "discord embed image points to .svg (must use /api/og PNG or .jpg/.png)");

  // 7. Rolling Ledger Deduplication & Opening Frame Diversity
  const recent = Array.isArray(ledger) ? ledger.slice(0, 25) : [];
  if (x.root && recent.length) {
    const bg = openingBigram(x.root);
    const sameOpener = recent.filter((r) => openingBigram(r?.x?.root || "") === bg).length;
    if (bg && sameOpener >= 2) {
      E("diversity.opener-repeat", `Opening bigram "${bg}" already used ${sameOpener}x in recent ledger`);
    }
    for (const r of recent) {
      const sim = jaccard(x.root, r?.x?.root || "");
      if (sim >= 0.34) {
        E("diversity.jaccard", `x.root is too similar (Jaccard ${sim.toFixed(2)}) to prior post ${r.episodeId}`);
        break;
      }
    }
  }

  const score = Math.max(0, 100 - errors.length * 15 - warns.length * 3);
  return { ok: errors.length === 0, score, errors, warns, shareUrl, primaryUrl };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = process.argv[2] || "broadcast/queue.json";
  const raw = JSON.parse(await readFile(target, "utf8"));
  const items = Array.isArray(raw) ? raw : raw.items || [];
  for (const it of items) {
    const ep = JSON.parse(await readFile(`episodes/${it.domain}/${it.episodeId}.json`, "utf8"));
    const res = lintBroadcastPackage(it.package, { ep, domainId: it.domain });
    console.log(`${String(res.score).padStart(3)}/100 [${it.domain}/${it.episodeId}] errors=${res.errors.length} warns=${res.warns.length}`);
    for (const e of res.errors) console.log(`  ✗ [${e.id}] ${e.msg}`);
    for (const w of res.warns) console.log(`  · [${w.id}] ${w.msg}`);
  }
}
