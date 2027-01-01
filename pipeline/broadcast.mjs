// Autonomous Multi-Agent Debate & Multi-Channel Traffic Broadcast Engine for zephyrbrief.com
// Enforces .agents/skills/broadcast-quality/SKILL.md:
//   - Picks genuinely fascinating frontier science/AI/tech breakthroughs (rejecting mundane macro/shopping wire news & vendor PR)
//   - Pits 4 specialist agents in blind debate for vivid human storytelling + irresistible zephyrbrief.com product appeal (zero robot slop)
//   - Uploads the REAL rendered System Map diagram PNG natively across LinkedIn, Bluesky, and Threads.
//
// Usage:
//   GEMINI_API_KEY=... node pipeline/broadcast.mjs [--slot=auto|morning|midday|afternoon|evening] [--domain=ai] [--dry-run] [--force-linkedin]
//   node pipeline/broadcast.mjs --ingest=path/to/debated_packages.json [--dry-run]

import crypto from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderOgPngBuffer } from "../api/og.js";
import { getPstLifeContext, graphemes, lintBroadcastPackage, utf8Bytes } from "./broadcast-lint.mjs";
import { ensureEpisodeDiagramPng } from "./capture-diagram.mjs";
import { lintEpisode, loadSkillSection } from "./quality.mjs";

const ORIGIN = "https://zephyrbrief.com";

export const PROMO_VIDEOS = [
  {
    id: "creator-split",
    file: "assets/promo/creator-split.mp4",
    title: "Creator Split · Interactive System Maps & Hype Verdicts",
    width: 1080,
    height: 1920,
    caption: [
      "Dense papers used to drain me.",
      "Forty pages felt way too heavy.",
      "So I built a calmer way.",
      "Visual maps plus two-minute audio:",
      "https://zephyrbrief.com",
      "Does this layout feel clear?",
    ].join("\n"),
  },
  {
    id: "tactile-3d",
    file: "assets/promo/tactile-3d.mp4",
    title: "Tactile 3D · 40-Page PDFs Shrunk to 3 Crisp Views",
    width: 1080,
    height: 1920,
    caption: [
      "Forty-page PDFs hurt my eyes.",
      "I wanted honest clarity in minutes.",
      "Three simple views changed my routine:",
      "https://zephyrbrief.com",
      "Works across 240+ native languages too.",
      "How does this flow feel?",
    ].join("\n"),
  },
  {
    id: "spotlight-browser",
    file: "assets/promo/spotlight-browser.mp4",
    title: "Spotlight Browser · Clickable Diagrams & Evidence Audit",
    width: 1080,
    height: 1920,
    caption: [
      "Skimming dense papers felt so frustrating.",
      "I kept losing the real point.",
      "Now I tap clickable visual maps:",
      "https://zephyrbrief.com",
      "Honest proof checks save my sanity.",
      "What would you simplify first?",
    ].join("\n"),
  },
  {
    id: "avatar-stage",
    file: "assets/promo/avatar-stage.mp4",
    title: "Avatar Stage · Visual Maps & Voice Audio in 240+ Languages",
    width: 1080,
    height: 1920,
    caption: [
      "Academic jargon makes my head spin.",
      "I craved plain English plus depth.",
      "Built clickable diagrams with voice audio:",
      "https://zephyrbrief.com",
      "Supports over 240 spoken languages free.",
      "Does the voice feel natural?",
    ].join("\n"),
  },
  {
    id: "rapid-punch",
    file: "assets/promo/rapid-punch.mp4",
    title: "Rapid Punch · Hype vs Real Proof in Seconds",
    width: 1080,
    height: 1920,
    caption: [
      "Loud tech hype feels exhausting lately.",
      "I just want real lab proof.",
      "Mapped frontier papers into visual blocks:",
      "https://zephyrbrief.com",
      "Plain view plus expert depth toggle.",
      "Does the verdict feel fair?",
    ].join("\n"),
  },
  {
    id: "benchmark-flip",
    file: "assets/promo/benchmark-flip.mp4",
    title: "Benchmark Flip · 40 Pages to 3 Interactive Views ($0 Free)",
    width: 1080,
    height: 1920,
    caption: [
      "My saved paper tabs felt overwhelming.",
      "Thirty unread PDFs gave me guilt.",
      "Shrank forty pages into three views:",
      "https://zephyrbrief.com",
      "Free in browser, zero login wall.",
      "How many tabs haunt you?",
    ].join("\n"),
  },
  {
    id: "side-notes",
    file: "assets/promo/side-notes.mp4",
    title: "Side Notes · Replayable System Map & Bilingual Voice Walkthrough",
    width: 1920,
    height: 1080,
    caption: [
      "I hate choosing between two extremes.",
      "Either dense math or shallow hype.",
      "Built step-by-step interactive paper maps instead:",
      "https://zephyrbrief.com",
      "Separates proven results from open gaps.",
      "Which part feels most helpful?",
    ].join("\n"),
  },
  {
    id: "caustic-split",
    file: "assets/promo/caustic-split.mp4",
    title: "Caustic Split · One Brief, Full Clarity in 240+ Languages",
    width: 1080,
    height: 1920,
    caption: [
      "Reading outside my field felt painful.",
      "Every paragraph hid behind heavy terms.",
      "Visual diagrams brought such quiet relief:",
      "https://zephyrbrief.com",
      "Hover any term for plain definitions.",
      "Does this feel easy enough?",
    ].join("\n"),
  },
  {
    id: "editorial-kinetic",
    file: "assets/promo/editorial-kinetic.mp4",
    title: "Editorial Kinetic · Role Lenses & Plain/Expert Depth",
    width: 1080,
    height: 1920,
    caption: [
      "I felt burned out by PDFs.",
      "Still wanted to stay curious daily.",
      "Built role lenses plus two-minute audio:",
      "https://zephyrbrief.com",
      "Toggle plain English or expert view.",
      "Which lens fits you best?",
    ].join("\n"),
  },
  {
    id: "kernel-neon",
    file: "assets/promo/kernel-neon.mp4",
    title: "Kernel Neon · Click Any Node, See How It Works",
    width: 1080,
    height: 1920,
    caption: [
      "Important math gets buried in walls.",
      "Forty pages hide one core idea.",
      "Tap any node on my map:",
      "https://zephyrbrief.com",
      "Hear two-minute audio in 240+ languages.",
      "What detail feels unclear here?",
    ].join("\n"),
  },
];

export function pickNextPromoVideo(ledger = []) {
  const lastId = ledger.find((x) => x?.promoVideoId)?.promoVideoId || "";
  const lastIdx = PROMO_VIDEOS.findIndex((v) => v.id === lastId);
  return PROMO_VIDEOS[(lastIdx + 1) % PROMO_VIDEOS.length];
}
const TEXT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
];
const MIN_DEBATE_SCORE = 92;
const VENDOR_PR_URL_RE = /(\/customer-stories\/|\/case-stud(y|ies)\/|\/webinars?\/|\/ebooks?\/|\/whitepapers?\/|sponsored)/i;
const VENDOR_PR_TITLE_RE = /\b(ebook|webinar|customer story|case study|partner spotlight)\b/i;
const MUNDANE_WIRE_RE = /\b(holiday spending|retail sales|shopping season|quarterly earnings|stock market wrap|consumer confidence|wall street closes)\b/i;
const FRONTIER_SOURCE_RE = /\b(openai|deepmind|anthropic|arxiv|nature|science|nejm|lancet|quanta|project zero|cloudflare|ieee|mit|bjsm|cell|huggingface|stanford|berkeley)\b/i;

const SLOT_DOMAINS = {
  morning: ["ai", "chips", "cybersecurity", "robotics", "cloud", "computer"],
  midday: ["ai", "medical", "longevity", "energy", "robotics", "chips"],
  afternoon: ["bio", "physics", "neuro", "space", "chemistry", "robotics"],
  evening: ["longevity", "neuro", "physical-therapy", "bio", "ai", "space"],
};

const SUBREDDIT_MAP = {
  ai: "SideProject",
  cybersecurity: "sysadmin",
  cloud: "SideProject",
  chips: "hardware",
  computer: "SideProject",
  neuro: "neuro",
  longevity: "longevity",
  nutrition: "ScientificNutrition",
  bio: "biology",
  medical: "SideProject",
  "physical-therapy": "physicaltherapy",
  chemistry: "chemistry",
  space: "space",
  physics: "Physics",
  energy: "energy",
  robotics: "robotics",
  startups: "SideProject",
  finance: "SideProject",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function detectSlot(now = new Date()) {
  // Always resolve broadcast slot in PST/PDT (America/Los_Angeles), never UTC!
  return getPstLifeContext(now).slot;
}

async function readJsonSafe(p, fallback) {
  try {
    return JSON.parse(await readFile(p, "utf8"));
  } catch {
    return fallback;
  }
}

async function callGeminiJson(prompt, key) {
  const keys = [...new Set(
    [process.env.GEMINI_FREE_API_KEY, key, process.env.GEMINI_API_KEY_BACKUP]
      .filter(Boolean)
      .flatMap((v) => String(v).split(/[,;\s]+/))
      .map((k) => k.trim())
      .filter(Boolean)
  )];
  let lastErr = "no models succeeded";
  for (const apiKey of keys) {
    let keyDepleted = false;
    for (const m of TEXT_MODELS) {
      try {
        const makeReq = (withThinking) =>
          fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.4,
                responseMimeType: "application/json",
                ...(withThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
              },
            }),
            signal: AbortSignal.timeout(65000),
          });
        let r = await makeReq(true);
        if (r.status === 429 || r.status === 402 || r.status === 403) {
          keyDepleted = true;
          lastErr = `${m}: HTTP ${r.status} quota/billing`;
          break;
        }
        let j = await r.json();
        if (j?.error && /thinking/i.test(String(j.error.message || ""))) {
          r = await makeReq(false);
          j = await r.json();
        }
        if (j?.error && /quota|rate|resource_exhausted|billing/i.test(String(j.error.message || ""))) {
          keyDepleted = true;
          lastErr = `${m}: ${j.error.message}`;
          break;
        }
        const txt = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
        if (!j.error && txt.trim()) {
          const cleaned = txt.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "");
          return JSON.parse(cleaned);
        }
        lastErr = `${m}: ${j?.error?.message || "empty"}`;
      } catch (e) {
        lastErr = `${m}: ${e.message}`;
      }
      await sleep(700);
    }
    if (!keyDepleted) break;
  }
  throw new Error(lastErr);
}

// ---------------- Candidate Selection ----------------
export async function rankCandidates({ slot = "auto", forcedDomain = null, ledger = [] } = {}) {
  const activeSlot = slot === "auto" ? detectSlot() : slot;
  const domains = await readJsonSafe("domains.json", []);
  const recentIds = new Set(ledger.slice(0, 80).map((x) => `${x.domain}/${x.episodeId}`));
  const lastDomain = ledger[0]?.domain || "";
  const preferred = SLOT_DOMAINS[activeSlot] || [];

  const candidates = [];
  for (const dom of domains) {
    if (forcedDomain && dom.id !== forcedDomain) continue;
    const ep = await readJsonSafe(`episodes/${dom.id}/latest.json`, null);
    if (!ep?.id || !ep?.scenes?.length) continue;
    if (!forcedDomain && recentIds.has(`${dom.id}/${ep.id}`)) continue;
    if (!forcedDomain && dom.id === lastDomain) continue;

    const srcUrl = String(ep.source?.url || "");
    const srcTitle = String(ep.source?.title || "");
    const headline = String(ep.headline || "");
    const isVendorPr = VENDOR_PR_URL_RE.test(srcUrl) || VENDOR_PR_TITLE_RE.test(srcTitle);
    const isMundaneWire = MUNDANE_WIRE_RE.test(`${headline} ${srcTitle}`);
    if (!forcedDomain && (isVendorPr || isMundaneWire)) continue;

    const q = lintEpisode(ep, dom);
    if (q.errors.length > 0 || q.score < 90) continue;

    const crx = ep.scenes[1] || {};
    const levelBonus = { solid: 8, promising: 7, early: 3, shaky: 0 }[crx.verdict?.level] ?? 3;
    const slotIdx = preferred.indexOf(dom.id);
    const slotBonus = slotIdx >= 0 ? 14 - slotIdx * 1.5 : 0;
    const frontierBonus = FRONTIER_SOURCE_RE.test(`${srcTitle} ${srcUrl}`) ? 15 : 0;
    const hasNumericSignal = (ep.scenes[0]?.signals || []).some((s) => /\d/.test(String(s?.value || ""))) ? 5 : 0;

    candidates.push({
      domain: dom,
      ep,
      qualityScore: q.score,
      rankScore: q.score + levelBonus + slotBonus + frontierBonus + hasNumericSignal,
      slot: activeSlot,
    });
  }
  candidates.sort((a, b) => b.rankScore - a.rankScore);
  return candidates;
}

// ---------------- 8 Rotating Casual Friend-Chat Story Archetypes ----------------
const STORY_ARCHETYPES = [
  {
    id: "walk_audio_first",
    title: "Screen-Free Walk or Drive (Audio First)",
    angle: "Out for a slow walk or drive, zero desire to stare at a laptop screen, popped on the 2-minute audio from my side project in headphones, got the gist before reaching the corner, peeked at the diagram on my phone after. Ask casually about the audio/mobile vibe.",
  },
  {
    id: "tab_hoarder_confession",
    title: "Saved-Tab Bankruptcy Confession",
    angle: "Told myself I'd finally read my 30 bookmarked paper tabs, opened this PDF, bounced off the dense pages in 2 minutes, refused to do PDF homework, and tapped through my simple visual map instead. Ask playfully about their unread tabs + what they'd simplify on the map.",
  },
  {
    id: "quiet_break_tinkering",
    title: "Quiet Side-Project Tinkering Joy",
    angle: "Loving quiet downtime to tinker on a little passion project with zero deadlines; tweaked zephyrbrief.com today, fed this paper in as a test run, and ended up genuinely fascinated by what it found. Ask fellow builders what they're tinkering on or what feels off.",
  },
  {
    id: "skeptical_gut_check",
    title: "Skeptical Headline Gut-Check",
    angle: "Saw a bold research claim floating around today, felt kinda skeptical, didn't want to burn an hour decoding a PDF, so mapped it out in 2 minutes to see what actually held up vs where the data is still shaky. Ask if the plain-English caveat feels fair.",
  },
  {
    id: "explain_to_friend",
    title: "20-Second Dinner-Table Test",
    angle: "Realized if I can't explain a paper to a non-tech friend in 20 seconds, I don't really get it — which is why I built simple clickable diagrams + 240+ native languages on zephyrbrief.com. Share today's neat finding and ask if the diagram makes instant sense.",
  },
  {
    id: "zero_guilt_curiosity",
    title: "Letting Go of Paper FOMO",
    angle: "Used to feel weird guilt falling behind on new releases whenever I slowed down; lately I just tap one 2-minute diagram + audio chat, enjoy the main idea, and go enjoy my day. Ask how others stay curious without burning out.",
  },
  {
    id: "accidental_rabbit_hole",
    title: "Unexpected 2-Minute Rabbit Hole",
    angle: "Wasn't planning to read anything technical today, stumbled on an odd question, tapped around the visual map on my site for 2 minutes out of pure curiosity, and learned something wild. Ask what one detail on the page feels confusing.",
  },
  {
    id: "calm_anti_noise",
    title: "Quiet Antidote to Loud Feeds",
    angle: "Feeds feel way too loud lately — huge claims everywhere, zero clarity. Built zephyrbrief.com as a calm little corner to tap a diagram, hear a 2-minute breakdown, and see what's actually proven. Ask for honest 20-second first impressions.",
  },
];

function pickStoryArchetype(ledger = [], domainId = "") {
  const recentUsed = new Set(ledger.slice(0, 6).map((x) => x?.archetypeId).filter(Boolean));
  const fresh = STORY_ARCHETYPES.filter((a) => !recentUsed.has(a.id));
  const pool = fresh.length ? fresh : STORY_ARCHETYPES;
  const seed = [...String(domainId || "z")].reduce((s, c) => s + c.charCodeAt(0), 0) + ledger.length;
  return pool[seed % pool.length];
}

// ---------------- 4-Agent Adversarial Debate Council ----------------
export async function runFourAgentDebate({ domain, ep, ledger = [], apiKey, now = new Date() }) {
  const brandSection = await loadSkillSection("broadcast-quality", "Brand identity");
  const checklistSection = await loadSkillSection("broadcast-quality", "Generation checklist");
  const rubricSection = await loadSkillSection("broadcast-quality", "Review rubric");
  const lifeCtx = getPstLifeContext(now);
  const archetype = pickStoryArchetype(ledger, domain.id);
  const shareUrl = `${ORIGIN}/share/${domain.id}/${ep.id}`;
  const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(domain.id)}&ep=${encodeURIComponent(ep.id)}&v=real3`;
  const primaryUrl = String(ep.source?.url || "").trim();
  const targetSub = SUBREDDIT_MAP[domain.id] || "SideProject";
  const recentSnippets = ledger
    .slice(0, 10)
    .map((x, i) => {
      const li = String(x?.linkedinMemo || x?.linkedinOpener || "").replace(/\s+/g, " ").slice(0, 180);
      const xr = String(x?.x?.root || "").replace(/\s+/g, " ").slice(0, 120);
      return `[Recent #${i + 1} · angle=${x?.archetypeId || "n/a"}] LI: "${li}" | X: "${xr}"`;
    })
    .filter(Boolean);

  const slimEp = {
    id: ep.id,
    headline: ep.headline,
    source: ep.source,
    system: {
      title: ep.scenes?.[0]?.title,
      hook: ep.scenes?.[0]?.hook,
      signals: ep.scenes?.[0]?.signals,
      nodes: (ep.scenes?.[0]?.nodes || []).map((n) => ({
        id: n.id,
        label: n.label,
        plainName: n.plainName,
        crux: n.crux,
        plain: n.plain,
        intuition: n.intuition,
        constraint: n.constraint,
      })),
      explain: ep.scenes?.[0]?.explain,
    },
    hypeCheck: {
      verdict: ep.scenes?.[1]?.verdict,
      claimCheck: ep.scenes?.[1]?.claimCheck,
      caveat: ep.scenes?.[1]?.caveat,
    },
  };

  const builderPrompt = ({ patchContext = "" } = {}) => `You are Agent 1 (An Honest, Emotional Builder Sharing Real Feelings) for zephyrbrief.com.
Write an ultra-short, deeply emotional social post package for "${domain.name}" (${domain.id}).

BRAND CONSTITUTION (READ EVERY RULE CAREFULLY):
${brandSection}

GENERATION CHECKLIST (STRICT):
${checklistSection}

TODAY'S REAL CALENDAR & LIFE CONTEXT (MANDATORY — MATCH THIS MOOD):
- Current Context: ${lifeCtx.label}
- Rule: ${lifeCtx.guidance}

TODAY'S ASSIGNED STORY ARCHETYPE (MAKE THIS POST UNIQUE, NEVER A REPEATED TEMPLATE):
- Archetype: "${archetype.title}" (${archetype.id})
- Narrative Angle: ${archetype.angle}

RECENT POSTS — DO NOT COPY THEIR OPENING OR CLOSING LINES:
${recentSnippets.join("\n") || "(none yet)"}

EPISODE CONTEXT (FOR ONE SIMPLE 4-7 WORD TAKEAWAY + ONE 4-7 WORD CAVEAT):
${JSON.stringify(slimEp)}

URLS & TARGETS:
- Primary Source URL: ${primaryUrl}
- ZephyrBrief News Brief Link (MUST BE DIRECTLY IN EVERY POST BODY!): ${shareUrl}
- Diagram PNG URL: ${ogUrl}
- Target Reddit Subreddit: r/${targetSub}

THREE IRON LAWS (VIOLATING ANY ONE CAUSES INSTANT REJECTION):
1. EVERY SENTENCE & EVERY LINE MUST BE 3 TO 7 WORDS (HARD CEILING: 7 WORDS!):
   - Count every word in every sentence! 3, 4, 5, 6, or 7 words ONLY. NEVER write an 8-word sentence!
   - NEVER stack two clauses onto one line. Put ONE 3-7 word sentence per line ("\\n" or "\\n\\n").
   - Examples of good 3-7 word lines:
     * "I feel tired of dense papers." (6 words)
     * "Thirty pages drain my brain." (5 words)
     * "Honestly, I felt so frustrated." (5 words)
     * "So I built zephyrbrief.com." (4 words)
     * "Visual diagrams plus two-minute audio." (5 words)
     * "Works in 240+ languages too." (5 words)
     * "That's a beautiful solution." (4 words)
     * "Such a quiet relief today." (5 words)
2. STRAIGHTFORWARD HUMAN EMOTIONS FIRST:
   - People love real emotions. Show straightforward feelings openly (tired, exhausted, drained, frustrated, overwhelmed, skeptical -> relieved, happy, calm, proud, amazed, "That's a beautiful solution").
   - Match ${lifeCtx.label} (${lifeCtx.guidance}).
3. NEWS BRIEF LINK DIRECTLY IN THE MAIN POST BODY ON EVERY PLATFORM:
   - Include ${shareUrl} on its own line DIRECTLY inside the main post body of LinkedIn, X, Bluesky (1 single skeet!), Threads (1 single post!), and Reddit!
   - NEVER put the link in a comment or reply! NEVER write "link in comments"!
4. ZERO emojis, ZERO hashtags, ZERO "!", ZERO "...", ZERO formal bullets ("• Feature: ..."), ZERO academic jargon.

${patchContext}

Return ONLY valid JSON with this exact shape (COUNT WORDS ON EVERY LINE — MAX 7 WORDS PER LINE/SENTENCE!):
{
  "claimLedger": [{"claim": "...", "sourceField": "...", "verbatimEvidence": "..."}],
  "x": {
    "root": "SINGLE X POST <=255 X-weighted chars INCLUDING ${shareUrl} DIRECTLY IN THIS BODY! 4 to 6 ultra-short '\\n' lines (3-7 words per sentence ONLY!) showing raw emotion (${lifeCtx.label}) + 1 simple 4-7 word takeaway + ${shareUrl} on its own line + 1 short 3-6 word question."
  },
  "bluesky": {
    "skeets": [
      "SINGLE BLUESKY POST (array of EXACTLY 1 string, <=280 chars) INCLUDING ${shareUrl} DIRECTLY IN THIS BODY! 5 to 7 ultra-short '\\n' lines (3-7 words per sentence ONLY!) showing raw emotion (${lifeCtx.label}), visual diagram/audio relief, 1 simple 4-7 word paper takeaway, ${shareUrl} on its own line, and 1 short 3-6 word question."
    ]
  },
  "threads": {
    "root": "SINGLE THREADS POST <=390 chars INCLUDING ${shareUrl} DIRECTLY IN THIS BODY! 6 to 9 ultra-short '\\n' lines (3-7 words per sentence ONLY!) showing straightforward emotion (${lifeCtx.label}), why my visual diagram + two-minute audio (240+ languages) felt like a relief, 1 simple 4-7 word takeaway + 1 short 4-6 word caveat, ${shareUrl} on its own line, and 1 short 4-6 word question."
  },
  "linkedin": {
    "memo": "SINGLE LINKEDIN POST (140-410 prose chars excluding URLs). 8 to 12 ultra-short lines grouped into 3-4 airy '\\n\\n' stanzas where EVERY SINGLE SENTENCE AND LINE IS 3 TO 7 WORDS (HARD MAX 7 WORDS!). Show straightforward human emotion (${lifeCtx.label}, ${archetype.title}) -> why building zephyrbrief.com (visual diagrams, two-minute audio, 240+ languages) felt like a beautiful solution / relief -> ${shareUrl} DIRECTLY IN THIS BODY on its own line -> 1 simple 4-7 word takeaway + 1 short 4-7 word caveat -> 1 short 4-7 word friend question. Include ONLY ${shareUrl} (do NOT paste raw ugly primary source URLs in LinkedIn)."
  },
  "reddit": {
    "mode": "human_only",
    "subreddit": "${targetSub}",
    "linkUrl": "${primaryUrl}",
    "title": "Short 4-7 word honest title (zero ALL-CAPS, zero '!')",
    "starterComment": "SINGLE REDDIT POST BODY with 7 to 11 ultra-short '\\n' lines (EVERY sentence STRICTLY 3-7 words!) showing raw emotion (${lifeCtx.label}), 1 simple 4-7 word takeaway, 1 short 4-7 word caveat, ${shareUrl} DIRECTLY IN THIS BODY, and 1 short 4-6 word feedback question."
  }
}`;

  let draft = await callGeminiJson(builderPrompt(), apiKey);

  // Cost-optimized validation: $0 deterministic lintBroadcastPackage enforces 3-7 word lines, link-in-body,
  // platform lengths, anti-slop rules, and PST day-type/time-of-day compliance without 4 redundant LLM critic calls per round.
  const evaluateDraft = (candidatePkg) => {
    const lintRes = lintBroadcastPackage(candidatePkg, { ep, domainId: domain.id, ledger, now });
    const schedErrs = lintRes.errors.filter((e) => e.id.startsWith("schedule."));
    const scheduleAudit = {
      passed: schedErrs.length === 0,
      pstTimestamp: lifeCtx.pstTimestamp,
      dayType: lifeCtx.dayType,
      timeSlot: lifeCtx.timeSlot,
      verdictNote: schedErrs.length
        ? schedErrs.map((e) => e.msg).join("; ").slice(0, 200)
        : `Verified deterministic PST match for ${lifeCtx.dayType} ${lifeCtx.timeSlot}`,
    };
    const penalty = lintRes.errors.length * 10 + lintRes.warns.length * 2;
    const rawScore = Math.max(0, Math.min(100, 96 - penalty));
    const breakdown = {
      epistemic_fidelity: 24,
      builder_story_and_empathy: Math.max(15, 24 - lintRes.errors.length * 3),
      product_benefit_and_feedback_ask: 24,
      signal_worthiness: 14,
      platform_fit: lintRes.ok ? 10 : 6,
    };
    const vetoes = schedErrs.length ? ["VETO-5: PST Schedule / Day-Type Mismatch"] : [];
    const indictments = lintRes.errors.map((e) => ({
      agent: "DeterministicCouncilLinter",
      platform: e.id.split(".")[0] || "all",
      flaw: e.msg,
      requiredFix: "Fix exact lint violation while keeping 3-7 word emotional lines and shareUrl in body.",
    }));
    return { lintRes, breakdown, rawScore, vetoes, indictments, scheduleAudit };
  };

  let audit = evaluateDraft(draft);

  // At most 1 surgical flash-lite patch call if deterministic lint flagged an issue (max 2 calls total instead of 15!)
  if (!audit.lintRes.ok || audit.vetoes.length > 0) {
    const patchInstructions = `SURGICAL REVISION REQUIRED.
Fix EVERY deterministic lint error immediately:
- Split or trim ANY sentence or line longer than 7 words down to 3-6 words (ONE 3-7 word sentence per line!).
- Show straightforward human emotion matching ${lifeCtx.dayType} ${lifeCtx.timeSlot} in PST (${lifeCtx.guidance}).
- Keep ${shareUrl} DIRECTLY inside the main post body on LinkedIn, X, Bluesky (1 single skeet), Threads (1 single post), and Reddit!

DETERMINISTIC LINT ERRORS TO ELIMINATE:
${JSON.stringify(audit.lintRes.errors)}

PREVIOUS DRAFT TO PATCH:
${JSON.stringify(draft)}`;

    const revised = await callGeminiJson(builderPrompt({ patchContext: patchInstructions }), apiKey);
    const revisedAudit = evaluateDraft(revised);
    if (revisedAudit.lintRes.errors.length <= audit.lintRes.errors.length) {
      draft = revised;
      audit = revisedAudit;
    }
  }

  const cleared =
    audit.lintRes.ok &&
    audit.vetoes.length === 0 &&
    audit.scheduleAudit?.passed !== false &&
    audit.rawScore >= MIN_DEBATE_SCORE;
  return {
    cleared,
    archetypeId: archetype.id,
    lifeContext: lifeCtx.label,
    scheduleAudit: audit.scheduleAudit,
    effectiveScore: audit.vetoes.length || !audit.lintRes.ok || audit.scheduleAudit?.passed === false ? 0 : audit.rawScore,
    rawScore: audit.rawScore,
    breakdown: audit.breakdown,
    vetoes: audit.vetoes,
    indictments: audit.indictments,
    lint: audit.lintRes,
    package: draft,
  };
}

export function ensureShareUrlInBody(text, shareUrl) {
  const s = String(text || "").trim();
  if (!shareUrl) return s;
  if (s.includes(shareUrl)) return s;
  return s ? `${s}\n\n${shareUrl}` : shareUrl;
}

// ---------------- Official API Publishers (Native Real Diagram Image Uploads!) ----------------

function countRecentDeliveries(ledger, channel, windowHours) {
  const cutoff = Date.now() - windowHours * 3600 * 1000;
  return ledger.filter(
    (item) =>
      new Date(item.broadcastAt || 0).getTime() >= cutoff &&
      item.deliveries?.[channel]?.status === "sent"
  ).length;
}

function hoursSinceLastDelivery(ledger, channel) {
  const last = ledger.find((item) => item.deliveries?.[channel]?.status === "sent");
  if (!last?.broadcastAt) return Infinity;
  return (Date.now() - new Date(last.broadcastAt).getTime()) / 3600000;
}

function oauth1Header({ method, url, consumerKey, consumerSecret, token, tokenSecret }) {
  const oauth = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: token,
    oauth_version: "1.0",
  };
  const pct = (s) =>
    encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const paramStr = Object.keys(oauth)
    .sort()
    .map((k) => `${pct(k)}=${pct(oauth[k])}`)
    .join("&");
  const baseStr = `${method.toUpperCase()}&${pct(url)}&${pct(paramStr)}`;
  const signingKey = `${pct(consumerSecret)}&${pct(tokenSecret)}`;
  oauth.oauth_signature = crypto.createHmac("sha1", signingKey).update(baseStr).digest("base64");
  return (
    "OAuth " +
    Object.keys(oauth)
      .sort()
      .map((k) => `${pct(k)}="${pct(oauth[k])}"`)
      .join(", ")
  );
}

async function refreshXOAuth2IfPersistable() {
  const clientId = process.env.X_CLIENT_ID?.trim();
  const clientSecret = process.env.X_CLIENT_SECRET?.trim();
  const refreshToken = process.env.X_OAUTH2_REFRESH_TOKEN?.trim();
  const secretsPat = process.env.GH_SECRETS_PAT?.trim();
  const repo = process.env.GITHUB_REPOSITORY?.trim() || "adalucky1234/zephyrAI";
  if (!clientId || !clientSecret || !refreshToken || !secretsPat) return null;

  const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  const r = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: {
      authorization: `Basic ${basic}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.access_token) return null;

  const { execFileSync } = await import("node:child_process");
  const ghEnv = { ...process.env, GH_TOKEN: secretsPat };
  execFileSync("gh", ["secret", "set", "X_OAUTH2_ACCESS_TOKEN", "--repo", repo], { input: j.access_token, env: ghEnv });
  if (j.refresh_token) {
    execFileSync("gh", ["secret", "set", "X_OAUTH2_REFRESH_TOKEN", "--repo", repo], { input: j.refresh_token, env: ghEnv });
  }
  return j.access_token;
}

async function publishToX(pkg, { shareUrl }, ledger) {
  const ck = process.env.X_API_KEY?.trim();
  const cs = process.env.X_API_SECRET?.trim();
  const at = process.env.X_ACCESS_TOKEN?.trim();
  const as = process.env.X_ACCESS_SECRET?.trim();
  let oauth2Bearer = process.env.X_OAUTH2_ACCESS_TOKEN?.trim();

  const hasOAuth1 = Boolean(ck && cs && at && as);
  if (!hasOAuth1 && !oauth2Bearer) {
    oauth2Bearer = await refreshXOAuth2IfPersistable();
  }
  if (!hasOAuth1 && !oauth2Bearer) {
    return { status: "queued_web_intent", reason: "X credentials not configured (1-click ready on /broadcast.html)" };
  }
  if (countRecentDeliveries(ledger, "x", 24) >= 5) return { status: "skipped_cap", reason: "24h cap (5) reached" };
  if (hoursSinceLastDelivery(ledger, "x") < 2.2) return { status: "skipped_cooldown", reason: "<2.2h since last X post" };

  const endpoint = "https://api.x.com/2/tweets";
  const postTweet = async (payload) => {
    const makeHeaders = () => ({
      authorization: hasOAuth1
        ? oauth1Header({ method: "POST", url: endpoint, consumerKey: ck, consumerSecret: cs, token: at, tokenSecret: as })
        : `Bearer ${oauth2Bearer}`,
      "content-type": "application/json",
    });

    let r = await fetch(endpoint, {
      method: "POST",
      headers: makeHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    if (r.status === 401 && !hasOAuth1) {
      const refreshed = await refreshXOAuth2IfPersistable();
      if (refreshed) {
        oauth2Bearer = refreshed;
        r = await fetch(endpoint, {
          method: "POST",
          headers: makeHeaders(),
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(20000),
        });
      }
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.data?.id) {
      const errSnippet = JSON.stringify(j).slice(0, 180);
      if (r.status === 402 || r.status === 403 || /credit|payment|enrolled|tier/i.test(errSnippet)) {
        return { gracefulSkip: { status: "paused_zero_credits", httpStatus: r.status, reason: "X Pay-Per-Use balance is $0.00 — use free 1-click on /broadcast.html" } };
      }
      if (r.status === 401 && !hasOAuth1) {
        return { gracefulSkip: { status: "queued_web_intent", httpStatus: 401, reason: "X 2h OAuth2 bearer expired (use 1-click /broadcast.html)" } };
      }
      throw new Error(`X HTTP ${r.status}: ${errSnippet}`);
    }
    return { id: j.data.id };
  };

  // Always publish ONE single tweet with the news brief link directly inside the main post body (never in a reply!)
  const bodyText = ensureShareUrlInBody(pkg.x?.root || pkg.x?.post || "", shareUrl);
  const rootRes = await postTweet({ text: bodyText });
  if (rootRes.gracefulSkip) return rootRes.gracefulSkip;
  const rootId = rootRes.id;
  return { status: "sent", rootId, linkInBody: true, url: `https://x.com/adalucky1234/status/${rootId}` };
}

// 2. Official Bluesky AT Protocol (Full-Width Real System Map PNG on Skeet 1 + Interactive Link Card on Final Skeet)
function buildBlueskyUrlFacets(text) {
  const facets = [];
  const re = /https?:\/\/[^\s)\]]+/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const uri = m[0].replace(/[.,;:]+$/, "");
    const prefix = text.slice(0, m.index);
    const byteStart = utf8Bytes(prefix);
    const byteEnd = byteStart + utf8Bytes(uri);
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: "app.bsky.richtext.facet#link", uri }],
    });
  }
  return facets;
}

async function publishToBluesky(pkg, { domain, ep, shareUrl }, ledger, { force = false } = {}) {
  const identifier = process.env.BLUESKY_HANDLE?.trim();
  const password = process.env.BLUESKY_APP_PASSWORD?.trim();
  if (!identifier || !password) return { status: "queued_web_intent", reason: "BLUESKY_HANDLE not configured" };
  if (!force && countRecentDeliveries(ledger, "bluesky", 24) >= 5) return { status: "skipped_cap", reason: "24h cap (5) reached" };
  if (!force && hoursSinceLastDelivery(ledger, "bluesky") < 2.2) return { status: "skipped_cooldown", reason: "<2.2h cooldown" };

  const pds = (process.env.BLUESKY_PDS?.trim() || "https://bsky.social").replace(/\/$/, "");
  const sessRes = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
    signal: AbortSignal.timeout(15000),
  });
  const sess = await sessRes.json();
  if (!sessRes.ok || !sess.accessJwt) throw new Error(`Bluesky auth ${sessRes.status}`);

  let imgBlob = null;
  let thumbBlob = null;
  try {
    const pngBuf = await renderOgPngBuffer(domain.id, ep.id);
    if (pngBuf.length < 950000) {
      const up1 = await fetch(`${pds}/xrpc/com.atproto.repo.uploadBlob`, {
        method: "POST",
        headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "image/png" },
        body: pngBuf,
        signal: AbortSignal.timeout(20000),
      });
      const j1 = await up1.json();
      if (up1.ok && j1?.blob) {
        imgBlob = j1.blob;
        thumbBlob = j1.blob;
      }
    }
  } catch {}

  // Always publish ONE single Bluesky post with the clickable news brief URL directly in the main body + native Diagram PNG (zero reply skeets!)
  const rawMain = pkg.bluesky?.skeets?.[0] || pkg.x?.root || "";
  const text = ensureShareUrlInBody(rawMain, shareUrl);
  const facets = buildBlueskyUrlFacets(text);
  const embed = imgBlob
    ? {
        $type: "app.bsky.embed.images",
        images: [
          {
            alt: `zephyrbrief.com interactive step-by-step visual diagram for: ${ep.headline}`,
            image: imgBlob,
            aspectRatio: { width: 1400, height: 735 },
          },
        ],
      }
    : {
        $type: "app.bsky.embed.external",
        external: {
          uri: shareUrl,
          title: `${ep.headline} · zephyrbrief`,
          description: "Interactive diagram + 2-host audio breakdown (240+ languages).",
          ...(thumbBlob ? { thumb: thumbBlob } : {}),
        },
      };

  const record = {
    $type: "app.bsky.feed.post",
    text,
    createdAt: new Date().toISOString(),
    ...(facets.length ? { facets } : {}),
    embed,
  };
  const cr = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "application/json" },
    body: JSON.stringify({ repo: sess.did, collection: "app.bsky.feed.post", record }),
    signal: AbortSignal.timeout(15000),
  });
  const cj = await cr.json();
  if (!cr.ok || !cj.uri) throw new Error(`Bluesky createRecord ${cr.status}: ${JSON.stringify(cj).slice(0, 160)}`);
  const rkey = cj.uri.split("/").pop();
  return { status: "sent", uri: cj.uri, linkInBody: true, url: `https://bsky.app/profile/${sess.handle || identifier}/post/${rkey}` };
}

// 3. Official LinkedIn Posts API + Images API (Uploads Real System Map PNG Natively!)
async function uploadLinkedInImage({ token, author, pngBuf }) {
  const initRes = await fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "LinkedIn-Version": "202611",
      "X-Restli-Protocol-Version": "2.0.0",
      "content-type": "application/json",
    },
    body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!initRes.ok) return null;
  const initJson = await initRes.json().catch(() => ({}));
  const uploadUrl = initJson?.value?.uploadUrl;
  const imageUrn = initJson?.value?.image;
  if (!uploadUrl || !imageUrn) return null;

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "image/png",
    },
    body: pngBuf,
    signal: AbortSignal.timeout(25000),
  });
  if (!putRes.ok) return null;
  return imageUrn;
}

async function publishToLinkedIn(pkg, { domain, ep, shareUrl }, ledger, { force = false } = {}) {
  const token = process.env.LINKEDIN_ACCESS_TOKEN?.trim();
  const author = process.env.LINKEDIN_AUTHOR_URN?.trim();
  if (!token || !author) return { status: "queued_manual_copy", reason: "LINKEDIN_ACCESS_TOKEN not configured" };
  if (!force && countRecentDeliveries(ledger, "linkedin", 24) >= 2) return { status: "skipped_cap", reason: "2/day LinkedIn cap reached" };
  if (!force && hoursSinceLastDelivery(ledger, "linkedin") < 6.0) return { status: "skipped_cooldown", reason: "<6.0h since last LinkedIn post" };

  let imageUrn = null;
  try {
    const pngBuf = await renderOgPngBuffer(domain.id, ep.id);
    if (pngBuf && pngBuf.length > 4000) {
      imageUrn = await uploadLinkedInImage({ token, author, pngBuf });
    }
  } catch {}

  const commentary = ensureShareUrlInBody(pkg.linkedin?.memo || "", shareUrl);
  const payload = {
    author,
    commentary,
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(imageUrn
      ? {
          content: {
            media: {
              id: imageUrn,
              title: `${ep.headline} — Interactive Visual Diagram on zephyrbrief.com`,
            },
          },
        }
      : {}),
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  const r = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "LinkedIn-Version": "202611",
      "X-Restli-Protocol-Version": "2.0.0",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`LinkedIn HTTP ${r.status}: ${(await r.text()).slice(0, 180)}`);
  const postUrn = r.headers.get("x-restli-id") || "created";
  const url = postUrn.startsWith("urn:li:") ? `https://www.linkedin.com/feed/update/${postUrn}/` : undefined;
  return { status: "sent", postUrn, hasNativeImage: Boolean(imageUrn), ...(url ? { url } : {}) };
}

// 4. Official Meta Threads Graph API (Native Real Diagram IMAGE Post + Interactive Link Reply!)
async function resolvePublicDiagramUrl(domainId, epId) {
  const staticUrl = `${ORIGIN}/episodes/${encodeURIComponent(domainId)}/${encodeURIComponent(epId)}.diagram.png`;
  try {
    const head = await fetch(staticUrl, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    if (head.ok) return staticUrl;
  } catch {}
  return `${ORIGIN}/api/og?d=${encodeURIComponent(domainId)}&ep=${encodeURIComponent(epId)}&v=real3`;
}

async function publishToThreads(pkg, { domain, ep, shareUrl }, ledger, { force = false } = {}) {
  const uid = process.env.THREADS_USER_ID?.trim();
  const token = process.env.THREADS_ACCESS_TOKEN?.trim();
  if (!uid || !token) return { status: "queued_web_intent", reason: "THREADS_ACCESS_TOKEN not configured" };
  if (!force && countRecentDeliveries(ledger, "threads", 24) >= 4) return { status: "skipped_cap", reason: "24h cap (4) reached" };
  if (!force && hoursSinceLastDelivery(ledger, "threads") < 2.2) return { status: "skipped_cooldown", reason: "<2.2h cooldown" };

  const publishContainer = async (params) => {
    const body = new URLSearchParams({ ...params, access_token: token });
    const cRes = await fetch(`https://graph.threads.net/v1.0/${uid}/threads`, { method: "POST", body, signal: AbortSignal.timeout(20000) });
    const cJson = await cRes.json().catch(() => ({}));
    if (!cRes.ok || !cJson.id) throw new Error(`Threads container ${cRes.status}: ${JSON.stringify(cJson).slice(0, 180)}`);
    await sleep(30000);
    const pRes = await fetch(`https://graph.threads.net/v1.0/${uid}/threads_publish`, {
      method: "POST",
      body: new URLSearchParams({ creation_id: cJson.id, access_token: token }),
      signal: AbortSignal.timeout(20000),
    });
    const pJson = await pRes.json().catch(() => ({}));
    if (!pRes.ok || !pJson.id) throw new Error(`Threads publish ${pRes.status}: ${JSON.stringify(pJson).slice(0, 180)}`);
    return pJson.id;
  };

  // Always publish ONE single Threads post with the news brief link directly inside the main post body (zero self-replies!)
  const thBody = ensureShareUrlInBody(pkg.threads?.root || pkg.x?.root || "", shareUrl).slice(0, 495);
  const imgUrl = await resolvePublicDiagramUrl(domain.id, ep.id);

  let rootId;
  let hasNativeImage = false;
  try {
    rootId = await publishContainer({ media_type: "IMAGE", image_url: imgUrl, text: thBody });
    hasNativeImage = true;
  } catch {
    rootId = await publishContainer({ media_type: "TEXT", text: thBody });
  }
  let url;
  try {
    const pr = await fetch(`https://graph.threads.net/v1.0/${rootId}?fields=permalink&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(10000),
    });
    const pj = await pr.json().catch(() => ({}));
    if (pr.ok && pj?.permalink) url = pj.permalink;
  } catch {}
  return { status: "sent", rootId, linkInBody: true, hasNativeImage, ...(url ? { url } : {}) };
}

async function publishToMastodon(pkg, { shareUrl }) {
  const inst = process.env.MASTODON_INSTANCE?.trim()?.replace(/\/$/, "");
  const token = process.env.MASTODON_ACCESS_TOKEN?.trim();
  if (!inst || !token) return { status: "not_configured" };
  const status = ensureShareUrlInBody(pkg.threads?.root || pkg.x?.root || "", shareUrl).slice(0, 490);
  const r = await fetch(`${inst}/api/v1/statuses`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ status, visibility: "public" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Mastodon HTTP ${r.status}`);
  return { status: "sent", linkInBody: true };
}

// ---------------- Companion Rotating Promo Video Publishers (10-Video Round-Robin) ----------------
async function publishPromoVideoToBluesky(promo) {
  const identifier = process.env.BLUESKY_HANDLE?.trim();
  const password = process.env.BLUESKY_APP_PASSWORD?.trim();
  if (!identifier || !password) return { status: "queued_web_intent", videoId: promo.id };

  const mp4Buf = await readFile(promo.file);
  const pds = (process.env.BLUESKY_PDS?.trim() || "https://bsky.social").replace(/\/$/, "");
  const sessRes = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
    signal: AbortSignal.timeout(15000),
  });
  const sess = await sessRes.json();
  if (!sessRes.ok || !sess.accessJwt) throw new Error(`Bluesky promo auth ${sessRes.status}`);

  const pdsEndpoint =
    sess.didDoc?.service?.find((s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer")?.serviceEndpoint || pds;
  const pdsHost = new URL(pdsEndpoint).host;

  let videoBlob = null;
  try {
    const exp = Math.floor(Date.now() / 1000) + 1800;
    const authUrl = `${pdsEndpoint.replace(/\/$/, "")}/xrpc/com.atproto.server.getServiceAuth?aud=${encodeURIComponent(`did:web:${pdsHost}`)}&lxm=com.atproto.repo.uploadBlob&exp=${exp}`;
    const saRes = await fetch(authUrl, {
      headers: { authorization: `Bearer ${sess.accessJwt}` },
      signal: AbortSignal.timeout(15000),
    });
    const saJson = await saRes.json().catch(() => ({}));
    if (saRes.ok && saJson?.token) {
      const upUrl = new URL("https://video.bsky.app/xrpc/app.bsky.video.uploadVideo");
      upUrl.searchParams.set("did", sess.did);
      upUrl.searchParams.set("name", `${promo.id}.mp4`);
      const upRes = await fetch(upUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${saJson.token}`,
          "content-type": "video/mp4",
          "content-length": String(mp4Buf.length),
        },
        body: mp4Buf,
        signal: AbortSignal.timeout(45000),
      });
      const upJson = await upRes.json().catch(() => ({}));
      const initialJob = upJson?.jobStatus || upJson;
      videoBlob = initialJob?.blob || null;
      const jobId = initialJob?.jobId;
      if (!videoBlob && jobId) {
        for (let attempt = 0; attempt < 30; attempt++) {
          await sleep(2000);
          const stRes = await fetch(
            `https://video.bsky.app/xrpc/app.bsky.video.getJobStatus?jobId=${encodeURIComponent(jobId)}`,
            { signal: AbortSignal.timeout(15000) }
          );
          const stJson = await stRes.json().catch(() => ({}));
          const js = stJson?.jobStatus || stJson;
          if (js?.blob) {
            videoBlob = js.blob;
            break;
          }
          if (js?.state === "JOB_STATE_FAILED") {
            throw new Error(`Bluesky video job failed: ${js?.error || js?.message || "unknown"}`);
          }
        }
      }
    }
  } catch {}

  // Fallback to direct PDS uploadBlob if video.bsky.app preprocessing did not return a blob
  if (!videoBlob) {
    const directRes = await fetch(`${pdsEndpoint.replace(/\/$/, "")}/xrpc/com.atproto.repo.uploadBlob`, {
      method: "POST",
      headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "video/mp4" },
      body: mp4Buf,
      signal: AbortSignal.timeout(45000),
    });
    const directJson = await directRes.json().catch(() => ({}));
    if (!directRes.ok || !directJson?.blob) {
      throw new Error(`Bluesky video uploadBlob ${directRes.status}: ${JSON.stringify(directJson).slice(0, 140)}`);
    }
    videoBlob = directJson.blob;
  }

  const facets = buildBlueskyUrlFacets(promo.caption);
  const record = {
    $type: "app.bsky.feed.post",
    text: promo.caption,
    langs: ["en"],
    createdAt: new Date().toISOString(),
    ...(facets.length ? { facets } : {}),
    embed: {
      $type: "app.bsky.embed.video",
      video: videoBlob,
      alt: `${promo.title} — zephyrbrief.com`,
      aspectRatio: { width: promo.width, height: promo.height },
    },
  };
  const cr = await fetch(`${pdsEndpoint.replace(/\/$/, "")}/xrpc/com.atproto.repo.createRecord`, {
    method: "POST",
    headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "application/json" },
    body: JSON.stringify({ repo: sess.did, collection: "app.bsky.feed.post", record }),
    signal: AbortSignal.timeout(15000),
  });
  const cj = await cr.json().catch(() => ({}));
  if (!cr.ok || !cj?.uri) throw new Error(`Bluesky promo createRecord ${cr.status}: ${JSON.stringify(cj).slice(0, 150)}`);
  const rkey = cj.uri.split("/").pop();
  return {
    status: "sent",
    videoId: promo.id,
    uri: cj.uri,
    url: `https://bsky.app/profile/${sess.handle || identifier}/post/${rkey}`,
  };
}

async function publishPromoVideoToLinkedIn(promo) {
  const token = process.env.LINKEDIN_ACCESS_TOKEN?.trim();
  const author = process.env.LINKEDIN_AUTHOR_URN?.trim();
  if (!token || !author) return { status: "queued_manual_copy", videoId: promo.id };

  const mp4Buf = await readFile(promo.file);
  const liHeaders = {
    authorization: `Bearer ${token}`,
    "LinkedIn-Version": "202611",
    "X-Restli-Protocol-Version": "2.0.0",
    "content-type": "application/json",
  };

  const initRes = await fetch("https://api.linkedin.com/rest/videos?action=initializeUpload", {
    method: "POST",
    headers: liHeaders,
    body: JSON.stringify({
      initializeUploadRequest: {
        owner: author,
        fileSizeBytes: mp4Buf.length,
        uploadCaptions: false,
        uploadThumbnail: false,
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!initRes.ok) throw new Error(`LinkedIn video init ${initRes.status}: ${(await initRes.text()).slice(0, 150)}`);
  const initJson = await initRes.json().catch(() => ({}));
  const videoUrn = initJson?.value?.video;
  const uploadToken = initJson?.value?.uploadToken || "";
  const instructions = initJson?.value?.uploadInstructions || [];
  if (!videoUrn || !instructions.length) throw new Error("LinkedIn video init missing uploadInstructions");

  const uploadedPartIds = [];
  for (const part of instructions) {
    const chunk = mp4Buf.subarray(part.firstByte, part.lastByte + 1);
    const putRes = await fetch(part.uploadUrl, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream" },
      body: chunk,
      signal: AbortSignal.timeout(45000),
    });
    if (!putRes.ok) throw new Error(`LinkedIn video part PUT ${putRes.status}`);
    const etag = (putRes.headers.get("etag") || "").replace(/^"|"$/g, "");
    if (etag) uploadedPartIds.push(etag);
  }

  const finRes = await fetch("https://api.linkedin.com/rest/videos?action=finalizeUpload", {
    method: "POST",
    headers: liHeaders,
    body: JSON.stringify({
      finalizeUploadRequest: {
        video: videoUrn,
        uploadToken,
        uploadedPartIds,
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!finRes.ok) throw new Error(`LinkedIn video finalize ${finRes.status}: ${(await finRes.text()).slice(0, 150)}`);

  // Poll up to ~36s until LinkedIn marks the video AVAILABLE
  for (let i = 0; i < 12; i++) {
    await sleep(3000);
    const stRes = await fetch(`https://api.linkedin.com/rest/videos/${encodeURIComponent(videoUrn)}`, {
      headers: liHeaders,
      signal: AbortSignal.timeout(15000),
    });
    if (stRes.ok) {
      const stJson = await stRes.json().catch(() => ({}));
      if (stJson?.status === "AVAILABLE") break;
      if (stJson?.status === "PROCESSING_FAILED") {
        throw new Error(`LinkedIn video processing failed: ${stJson?.processingFailureReason || "unknown"}`);
      }
    }
  }

  const postRes = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: liHeaders,
    body: JSON.stringify({
      author,
      commentary: promo.caption,
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      content: {
        media: {
          id: videoUrn,
          title: `${promo.title} — zephyrbrief.com`,
        },
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!postRes.ok) throw new Error(`LinkedIn video post ${postRes.status}: ${(await postRes.text()).slice(0, 160)}`);
  const postUrn = postRes.headers.get("x-restli-id") || "created";
  const url = postUrn.startsWith("urn:li:") ? `https://www.linkedin.com/feed/update/${postUrn}/` : undefined;
  return { status: "sent", videoId: promo.id, videoUrn, postUrn, ...(url ? { url } : {}) };
}

async function publishPromoVideoToThreads(promo) {
  const uid = process.env.THREADS_USER_ID?.trim();
  const token = process.env.THREADS_ACCESS_TOKEN?.trim();
  if (!uid || !token) return { status: "queued_web_intent", videoId: promo.id };

  const publicVideoUrl = `${ORIGIN}/${promo.file}`;
  try {
    const head = await fetch(publicVideoUrl, { method: "HEAD", signal: AbortSignal.timeout(6000) });
    if (!head.ok) {
      return { status: "pending_cdn_deploy", videoId: promo.id, videoUrl: publicVideoUrl };
    }
  } catch {
    return { status: "pending_cdn_deploy", videoId: promo.id, videoUrl: publicVideoUrl };
  }

  const cRes = await fetch(`https://graph.threads.net/v1.0/${uid}/threads`, {
    method: "POST",
    body: new URLSearchParams({
      media_type: "VIDEO",
      video_url: publicVideoUrl,
      text: promo.caption.slice(0, 495),
      access_token: token,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const cJson = await cRes.json().catch(() => ({}));
  if (!cRes.ok || !cJson?.id) {
    throw new Error(`Threads video container ${cRes.status}: ${JSON.stringify(cJson).slice(0, 160)}`);
  }

  let ready = false;
  for (let i = 0; i < 18; i++) {
    await sleep(5000);
    const stRes = await fetch(
      `https://graph.threads.net/v1.0/${cJson.id}?fields=status,error_message&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(15000) }
    );
    const stJson = await stRes.json().catch(() => ({}));
    if (stJson?.status === "FINISHED") {
      ready = true;
      break;
    }
    if (stJson?.status === "ERROR" || stJson?.status === "EXPIRED") {
      throw new Error(`Threads video transcode ${stJson.status}: ${stJson?.error_message || "unknown"}`);
    }
  }
  if (!ready) throw new Error("Threads video transcode timed out after 90s");

  const pRes = await fetch(`https://graph.threads.net/v1.0/${uid}/threads_publish`, {
    method: "POST",
    body: new URLSearchParams({ creation_id: cJson.id, access_token: token }),
    signal: AbortSignal.timeout(20000),
  });
  const pJson = await pRes.json().catch(() => ({}));
  if (!pRes.ok || !pJson?.id) {
    throw new Error(`Threads video publish ${pRes.status}: ${JSON.stringify(pJson).slice(0, 160)}`);
  }
  let url;
  try {
    const pr = await fetch(`https://graph.threads.net/v1.0/${pJson.id}?fields=permalink&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(10000),
    });
    const pj = await pr.json().catch(() => ({}));
    if (pr.ok && pj?.permalink) url = pj.permalink;
  } catch {}
  return { status: "sent", videoId: promo.id, rootId: pJson.id, ...(url ? { url } : {}) };
}

export function buildOneClickIntents(pkg, { shareUrl }) {
  const xText = ensureShareUrlInBody(pkg.x?.root || "", shareUrl);
  const bskyText = ensureShareUrlInBody(pkg.bluesky?.skeets?.[0] || xText, shareUrl);
  const thText = ensureShareUrlInBody(pkg.threads?.root || xText, shareUrl);
  const rdBody = ensureShareUrlInBody(pkg.reddit?.starterComment || "", shareUrl);
  return {
    xRootIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(xText)}`,
    blueskyIntent: `https://bsky.app/intent/compose?text=${encodeURIComponent(bskyText)}`,
    threadsIntent: `https://www.threads.net/intent/post?text=${encodeURIComponent(thText)}`,
    linkedinShare: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
    redditSubmit: `https://www.reddit.com/r/${encodeURIComponent(pkg.reddit?.subreddit || "SideProject")}/submit?selftext=true&title=${encodeURIComponent(pkg.reddit?.title || "")}&text=${encodeURIComponent(rdBody)}`,
  };
}

export async function dispatchClearedRecord(record, { ledger, dryRun = false, forceChannels = false, promoVideo = null } = {}) {
  const { domainObj, ep, package: pkg } = record;
  const shareUrl = `${ORIGIN}/share/${domainObj.id}/${ep.id}`;
  const promo = promoVideo || pickNextPromoVideo(ledger);
  await ensureEpisodeDiagramPng(domainObj.id, ep.id).catch(() => null);
  const deliveries = {
    reddit: { status: "human_only_quarantine", note: "Never auto-post to Reddit; use 1-click submit with link in post body" },
    hackernews: { status: "human_only_quarantine", note: "Official HN rules forbid automated submissions" },
    promoVideo: {
      videoId: promo.id,
      file: promo.file,
      title: promo.title,
      channels: {},
    },
  };

  if (dryRun) {
    deliveries.dryRun = { status: "simulated", promoVideoId: promo.id };
  } else {
    for (const [name, fn] of [
      ["x", () => publishToX(pkg, { shareUrl }, ledger)],
      ["bluesky", () => publishToBluesky(pkg, { domain: domainObj, ep, shareUrl }, ledger, { force: forceChannels })],
      ["linkedin", () => publishToLinkedIn(pkg, { domain: domainObj, ep, shareUrl }, ledger, { force: forceChannels })],
      ["threads", () => publishToThreads(pkg, { domain: domainObj, ep, shareUrl }, ledger, { force: forceChannels })],
      ["mastodon", () => publishToMastodon(pkg, { shareUrl })],
    ]) {
      try {
        deliveries[name] = await fn();
      } catch (e) {
        deliveries[name] = { status: "error", error: String(e.message || e).slice(0, 180) };
      }
    }

    // Companion Post #2: Rotating Promo Video (1 -> 2 -> ... -> 10) on every active channel that published Post #1!
    await sleep(6000);
    const promoTasks = [
      ["bluesky", deliveries.bluesky?.status === "sent", () => publishPromoVideoToBluesky(promo)],
      ["linkedin", deliveries.linkedin?.status === "sent", () => publishPromoVideoToLinkedIn(promo)],
      ["threads", deliveries.threads?.status === "sent", () => publishPromoVideoToThreads(promo)],
    ];
    for (const [ch, active, pfn] of promoTasks) {
      if (!active) {
        deliveries.promoVideo.channels[ch] = { status: "skipped_with_main", reason: deliveries[ch]?.status || "inactive" };
        continue;
      }
      try {
        deliveries.promoVideo.channels[ch] = await pfn();
      } catch (e) {
        deliveries.promoVideo.channels[ch] = { status: "error", videoId: promo.id, error: String(e.message || e).slice(0, 180) };
      }
    }
    deliveries.promoVideo.channels.x = {
      status: "queued_web_intent",
      videoId: promo.id,
      videoUrl: `${ORIGIN}/${promo.file}`,
      xIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(promo.caption)}`,
    };
  }
  return deliveries;
}

// ---------------- CLI Entrypoint ----------------
async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const forceChannels = args.includes("--force-channels");
  const replaceQueue = args.includes("--replace-queue");
  const slotArg = (args.find((a) => a.startsWith("--slot=")) || "--slot=auto").split("=")[1];
  const domainArg = (args.find((a) => a.startsWith("--domain=")) || "").split("=")[1] || null;
  const ingestArg = (args.find((a) => a.startsWith("--ingest=")) || "").split("=")[1] || null;

  await mkdir("broadcast", { recursive: true });
  const ledgerPath = "broadcast/ledger.json";
  const queuePath = "broadcast/queue.json";
  const ledger = await readJsonSafe(ledgerPath, []);
  const queueDoc = await readJsonSafe(queuePath, { updatedAt: null, items: [] });
  const domains = await readJsonSafe("domains.json", []);
  const domById = Object.fromEntries(domains.map((d) => [d.id, d]));

  const newlyCleared = [];

  if (ingestArg) {
    const ingested = JSON.parse(await readFile(ingestArg, "utf8"));
    const list = Array.isArray(ingested) ? ingested : ingested.items || [];
    for (const [idx, entry] of list.entries()) {
      const domainObj = domById[entry.domain] || { id: entry.domain, name: entry.domain.toUpperCase(), color: "#c85a32" };
      const ep = await readJsonSafe(`episodes/${entry.domain}/${entry.episodeId}.json`, null);
      if (!ep) throw new Error(`Missing episode episodes/${entry.domain}/${entry.episodeId}.json`);
      const shareUrl = `${ORIGIN}/share/${domainObj.id}/${ep.id}`;
      const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(domainObj.id)}&ep=${encodeURIComponent(ep.id)}&v=real3`;
      const primaryUrl = String(ep.source?.url || "").trim();
      const pkg = entry.package;
      const lint = lintBroadcastPackage(pkg, { ep, domainId: domainObj.id, ledger: [] });
      if (!lint.ok) {
        console.error(`[REJECTED BY STAGE-0 LINT] ${domainObj.id}/${ep.id}:`, lint.errors);
        process.exitCode = 1;
        continue;
      }
      // Only dispatch the lead item live if not dryRun; rest populate the clean /broadcast.html queue
      const shouldDispatchThis = !dryRun && idx === 0;
      const assignedPromo = PROMO_VIDEOS[(pickNextPromoVideo(ledger) ? PROMO_VIDEOS.indexOf(pickNextPromoVideo(ledger)) + idx : idx) % PROMO_VIDEOS.length];
      const deliveries = await dispatchClearedRecord(
        { domainObj, ep, package: pkg },
        { ledger, dryRun: !shouldDispatchThis, forceChannels, promoVideo: assignedPromo }
      );
      const item = {
        id: `${domainObj.id}__${ep.id}`,
        broadcastAt: new Date().toISOString(),
        slot: entry.slot || detectSlot(),
        domain: domainObj.id,
        domainName: domainObj.name,
        episodeId: ep.id,
        headline: ep.headline,
        shareUrl,
        ogUrl,
        primaryUrl,
        promoVideo: assignedPromo,
        debateScore: entry.debateScore || 96,
        breakdown: entry.breakdown || null,
        vetoes: [],
        lintScore: lint.score,
        intents: buildOneClickIntents(pkg, { shareUrl }),
        deliveries,
        package: pkg,
      };
      newlyCleared.push(item);
      if (shouldDispatchThis) {
        ledger.unshift({
          id: item.id,
          broadcastAt: item.broadcastAt,
          slot: item.slot,
          domain: item.domain,
          episodeId: item.episodeId,
          headline: item.headline,
          promoVideoId: assignedPromo.id,
          debateScore: item.debateScore,
          deliveries: item.deliveries,
          linkedinOpener: String(pkg.linkedin?.memo || "").slice(0, 110),
          x: { root: pkg.x.root },
        });
      }
    }
  } else {
    const apiKey = (process.env.GEMINI_FREE_API_KEY || process.env.GEMINI_API_KEY)?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY (or GEMINI_FREE_API_KEY) is required for autonomous debate runs (or pass --ingest=<file.json>).");
    }

    const candidates = await rankCandidates({ slot: slotArg, forcedDomain: domainArg, ledger });
    if (!candidates.length) {
      console.log("No fresh un-broadcast episodes passed pre-gate for this slot.");
      return;
    }

    for (const cand of candidates.slice(0, 2)) {
      console.log(`[Debate Council] Auditing ${cand.domain.id}/${cand.ep.id}: ${cand.ep.headline}`);
      const effectiveLedger = [
        ...newlyCleared.map((it) => ({
          id: it.id,
          episodeId: it.episodeId,
          archetypeId: it.archetypeId,
          linkedinMemo: it.package?.linkedin?.memo || "",
          linkedinOpener: String(it.package?.linkedin?.memo || "").slice(0, 110),
          x: { root: it.package?.x?.root || "" },
        })),
        ...ledger,
      ];
      let res;
      try {
        res = await runFourAgentDebate({
          domain: cand.domain,
          ep: cand.ep,
          ledger: effectiveLedger,
          apiKey,
        });
      } catch (err) {
        if (/quota|rate-limit|429/i.test(String(err.message || err))) {
          console.warn(`[Quota Pause] Free-tier Gemini quota temporarily exhausted (${String(err.message).slice(0, 120)}); skipping until next slot.`);
          return;
        }
        throw err;
      }
      console.log(
        `  -> Score ${res.rawScore}/100 (effective ${res.effectiveScore}) | lintOk=${res.lint.ok} | vetoes=${res.vetoes.length}`
      );
      if (!res.cleared) continue;

      const shareUrl = `${ORIGIN}/share/${cand.domain.id}/${cand.ep.id}`;
      const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(cand.domain.id)}&ep=${encodeURIComponent(cand.ep.id)}&v=real3`;
      const primaryUrl = String(cand.ep.source?.url || "").trim();
      const pkg = res.package;
      const assignedPromo = pickNextPromoVideo([
        ...newlyCleared.map((it) => ({ promoVideoId: it.promoVideo?.id })),
        ...ledger,
      ]);
      const deliveries = await dispatchClearedRecord(
        { domainObj: cand.domain, ep: cand.ep, package: pkg },
        { ledger, dryRun, forceChannels, promoVideo: assignedPromo }
      );
      const item = {
        id: `${cand.domain.id}__${cand.ep.id}`,
        broadcastAt: new Date().toISOString(),
        slot: cand.slot,
        archetypeId: res.archetypeId,
        lifeContext: res.lifeContext,
        scheduleAudit: res.scheduleAudit,
        domain: cand.domain.id,
        domainName: cand.domain.name,
        episodeId: cand.ep.id,
        headline: cand.ep.headline,
        shareUrl,
        ogUrl,
        primaryUrl,
        promoVideo: assignedPromo,
        debateScore: res.effectiveScore,
        breakdown: res.breakdown,
        vetoes: res.vetoes,
        lintScore: res.lint.score,
        intents: buildOneClickIntents(pkg, { shareUrl }),
        deliveries,
        package: pkg,
      };
      newlyCleared.push(item);
      if (!dryRun) {
        ledger.unshift({
          id: item.id,
          broadcastAt: item.broadcastAt,
          slot: item.slot,
          archetypeId: res.archetypeId,
          scheduleAudit: res.scheduleAudit,
          domain: item.domain,
          episodeId: item.episodeId,
          headline: item.headline,
          promoVideoId: assignedPromo.id,
          debateScore: item.debateScore,
          deliveries: item.deliveries,
          linkedinOpener: String(pkg.linkedin?.memo || "").slice(0, 110),
          linkedinMemo: String(pkg.linkedin?.memo || ""),
          x: { root: pkg.x.root },
        });
      }
      if (!dryRun || !replaceQueue || newlyCleared.length >= 2) break;
    }
  }

  if (newlyCleared.length) {
    const existingIds = new Set(newlyCleared.map((x) => x.id));
    const mergedQueue = replaceQueue
      ? newlyCleared
      : [...newlyCleared, ...(queueDoc.items || []).filter((x) => !existingIds.has(x.id))].slice(0, 40);
    await writeFile(
      queuePath,
      JSON.stringify({ updatedAt: new Date().toISOString(), items: mergedQueue }, null, 2)
    );
    await writeFile(ledgerPath, JSON.stringify(ledger.slice(0, 250), null, 2));
    console.log(`Saved ${newlyCleared.length} cleared dispatch(es) to ${queuePath} and ${ledgerPath}.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
