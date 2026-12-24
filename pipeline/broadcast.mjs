// Autonomous Multi-Agent Debate & Multi-Channel Traffic Broadcast Engine for zephyrbrief.com
// Enforces .agents/skills/broadcast-quality/SKILL.md:
//   - Picks genuinely fascinating frontier science/AI/tech breakthroughs (rejecting mundane macro/shopping wire news & vendor PR)
//   - Pits 4 specialist agents in blind debate for vivid human storytelling + irresistible zephyrbrief.com product appeal (zero robot slop)
//   - Uploads the REAL rendered System Map diagram PNG natively across LinkedIn, Bluesky, Threads, Telegram, and Discord.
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
const TEXT_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.5-flash-lite",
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
  let lastErr = "no models succeeded";
  for (const m of TEXT_MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.4,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(65000),
        }
      );
      const j = await r.json();
      const txt = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      if (!j.error && txt.trim()) {
        const cleaned = txt.trim().replace(/^```json\s*/i, "").replace(/```\s*$/, "");
        return JSON.parse(cleaned);
      }
      lastErr = `${m}: ${j?.error?.message || "empty"}`;
    } catch (e) {
      lastErr = `${m}: ${e.message}`;
    }
    await sleep(900);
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

  const builderPrompt = ({ patchContext = "" } = {}) => `You are Agent 1 (A Tired, Curious Engineer Texting a Close Friend) for zephyrbrief.com.
Write an ultra-casual, short-line social post package for "${domain.name}" (${domain.id}) that reads 100% like you're texting a close friend about HOW YOU FEEL today.

BRAND CONSTITUTION (READ THE REFERENCE VIBE CAREFULLY):
${brandSection}

GENERATION CHECKLIST (STRICT):
${checklistSection}

TODAY'S REAL CALENDAR & LIFE CONTEXT (MANDATORY — MATCH THIS MOOD):
- Current Context: ${lifeCtx.label}
- Rule: ${lifeCtx.guidance}

TODAY'S ASSIGNED STORY ARCHETYPE (MAKE THIS POST FEEL COMPLETELY UNIQUE, NOT A TEMPLATE):
- Archetype: "${archetype.title}" (${archetype.id})
- Narrative Angle to Improvise Around: ${archetype.angle}

RECENT POSTS — DO NOT REUSE THEIR OPENING WORDS, MIDDLE TRANSITIONS, OR CLOSING QUESTIONS:
${recentSnippets.join("\n") || "(none yet)"}
(Specifically: DO NOT repeat stock lines like "Honestly, I...", "Two minutes with coffee", "eyes glazed over on page two", "Still kinda rough tbh", or "tell me what feels clunky?" if they appeared recently — invent fresh, natural friend-chat phrasing!)

EPISODE CONTEXT (ONLY FOR 1 CASUAL EVERYDAY LINE — DO NOT DUMP JARGON):
${JSON.stringify(slimEp)}

URLS & TARGETS:
- Primary Source URL: ${primaryUrl}
- ZephyrBrief Link: ${shareUrl}
- Diagram PNG URL: ${ogUrl}
- Target Reddit Subreddit: r/${targetSub}

NON-NEGOTIABLE FRIEND-CHAT RULES:
1. WRITE LIKE YOU TEXT A FRIEND:
   - Super short sentences. Super short fragments ("28 pages.", "Nope.", "Out for a walk.", "Zero desire to stare at a screen.").
   - Put almost every sentence on its own line ("\\n" or "\\n\\n").
   - EVERY paragraph block MUST be <= 200 chars, and EVERY sentence MUST be <= 20 words!
   - NEVER write formal paragraphs. NEVER write formal "• Title: Description" bullets. NEVER lecture like a professor or science journalist.
2. 80% HOW I FEEL (MATCHING ${lifeCtx.label}), 20% THE PAPER:
   - Focus on your real mood right now (${lifeCtx.guidance}) and improvise around "${archetype.title}" (${archetype.angle}).
   - Mention today's paper in JUST ONE casual, everyday sentence a friend gets instantly + a quick casual caveat ("though it's still early / small sample"). Zero scientific jargon!
   - Casually mention tapping the diagram, listening to the 2-minute audio, or 240+ languages in normal spoken words — never like an ad.
   - End with a fresh, unforced question to a friend (vary how you ask for advice, first impressions, or their own habits — NEVER repeat the same closing line across posts!).
3. ZERO emojis, ZERO hashtags, ZERO "!", ZERO "...", ZERO "Reality check:", ZERO "Rung X/5", ZERO "Not X, it's Y", ZERO "link in first comment".

${patchContext}

Return ONLY valid JSON with this exact shape:
{
  "claimLedger": [{"claim": "...", "sourceField": "...", "verbatimEvidence": "..."}],
  "x": {
    "single": "STRICTLY <=170 chars, ZERO URLs. 2-3 super short spoken sentences ('I' / 'my') matching ${lifeCtx.label} & ${archetype.title} + the 10-word gist of today's ${domain.name.toLowerCase()} paper.",
    "root": "130-310 chars, ZERO URLs, MUST have '\\n' line breaks between short lines (3-14 words per line, max 20 words/sentence). My casual mood (${lifeCtx.label}, ${archetype.title}) + 1 dead-simple line on today's ${domain.name.toLowerCase()} paper (and why it's still early).",
    "reply": "<=235 chars. Casual friend note sharing my diagram / 2-min audio / 240+ languages link + a fresh, humble friend question asking for advice or impressions: ${shareUrl}\\nPaper: ${primaryUrl}"
  },
  "bluesky": {
    "skeets": [
      "Skeet 1: 110-230 chars, ZERO URLs, short '\\n' lines. My mood right now (${lifeCtx.label}, ${archetype.title}) + stumbling on today's ${domain.name.toLowerCase()} paper and getting the simple gist.",
      "Skeet 2: 110-230 chars, ZERO URLs, short '\\n' lines. Quick honest caveat + how tapping the diagram or listening to the 2-min audio (240+ languages) on zephyrbrief.com fit my day.",
      "Skeet 3: <=240 chars. Fresh, warm friend question inviting honest advice or impressions + ${shareUrl}\\nPaper: ${primaryUrl}"
    ]
  },
  "threads": {
    "root": "140-300 chars, ZERO URLs, short '\\n' lines (3-13 words per line). My mood right now (${lifeCtx.label}, ${archetype.title}) + the 1-line everyday takeaway (and quick caveat) from today's ${domain.name.toLowerCase()} paper.",
    "reply": "<=260 chars. Casual note on why I built zephyrbrief.com (simple diagram + 2-min audio in 240+ languages) + a fresh friend question inviting feedback: ${shareUrl}\\nPaper: ${primaryUrl}"
  },
  "linkedin": {
    "memo": "320-720 chars TOTAL (SHORT!). 8 to 13 breezy, short '\\n' / '\\n\\n' lines (3-15 words per line, ZERO bullets, ZERO dense paragraphs >200 chars, ZERO sentences >20 words). Follow TODAY'S ASSIGNED STORY ARCHETYPE (${archetype.title}) and TODAY'S REAL CALENDAR CONTEXT (${lifeCtx.label}) so it reads like a fresh, one-of-a-kind casual message to a friend — NEVER a repeated fill-in-the-blank template. Include ${shareUrl}, 1 dead-simple everyday sentence on today's paper + 1 casual honest caveat, a natural nod to the diagram / audio / 240+ languages, a fresh closing friend question, and '(Paper: ${primaryUrl})'."
  },
  "reddit": {
    "mode": "human_only",
    "subreddit": "${targetSub}",
    "linkUrl": "${primaryUrl}",
    "title": "Simple, conversational human title on what the paper found (zero ALL-CAPS, zero '!')",
    "starterComment": "3-4 short, casual paragraphs (each <=230 chars, every sentence <=20 words, like chatting in comments, matching ${lifeCtx.label}): (1) Why I opened this paper + 2 simple sentences on how it works, (2) Quick honest caveat on what's still unproven, (3) Casual dev note sharing the interactive diagram + 2-min audio page I built on https://zephyrbrief.com (${shareUrl}, 240+ languages, paper: ${primaryUrl}) and asking for honest advice on what to simplify."
  },
  "discord": {
    "title": "<=75 chars casual everyday title",
    "description": "1-2 short casual sentences on my mood (${lifeCtx.label}) opening this paper",
    "cruxField": "1-2 short casual sentences explaining the gist like telling a friend",
    "hypeField": "1 short casual sentence on why it is still early or limited",
    "moveField": "Tap around the diagram + 2-min audio (240+ languages) and share honest advice"
  }
}`;

  let draft = await callGeminiJson(builderPrompt(), apiKey);
  draft = attachDiscordEmbed(draft, { domain, ep, shareUrl, primaryUrl, ogUrl });

  const runAuditors = async (candidatePkg) => {
    const lintRes = lintBroadcastPackage(candidatePkg, { ep, domainId: domain.id, ledger, now });
    const [a2, a3, a4, a5] = await Promise.all([
      callGeminiJson(
        `You are Agent 2 (Light-Touch Fact Checker). Verify ONLY that the casual 1-line paper gist & casual caveat do not invent fake numbers or contradict the episode ground truth. IMPORTANT: We WANT ultra-short, casual, jargon-free friend-chat — NEVER penalize a post for omitting technical details or academic terms.
RUBRIC:
${rubricSection}
EPISODE GROUND TRUTH:
${JSON.stringify(slimEp)}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score epistemic_fidelity (0-25). Trigger "VETO-1" ONLY if a stated fact/number directly contradicts the source; trigger "VETO-2" if personal medical/financial advice appears.
Return ONLY JSON: {"epistemic_fidelity": 0, "veto": null, "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
      callGeminiJson(
        `You are Agent 3 (Casual Friend-Chat Rhythm & Anti-Template Judge).
Check two things ruthlessly:
1. Does it read like casually texting a close friend (3-14 words per line, lots of line breaks, 80% how I feel, ZERO formal paragraphs or bullets)?
2. Is it FRESH compared to recent posts (${JSON.stringify(recentSnippets.slice(0, 4))}) rather than a copy-paste template?
RUBRIC:
${rubricSection}
DETERMINISTIC LINT REPORT:
${JSON.stringify({ errors: lintRes.errors, warns: lintRes.warns })}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score builder_story_and_empathy (0-25) and platform_fit (0-10). Trigger "VETO-3" if ANY post sounds formal or copies stock template lines from recent posts.
Return ONLY JSON: {"builder_story_and_empathy": 0, "platform_fit": 0, "veto": null, "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
      callGeminiJson(
        `You are Agent 4 (Warm Vibe & Honest Feedback-Ask Judge). Ensure the post feels genuinely endearing and relatable — my little diagram + audio project (zephyrbrief.com, 240+ languages) comes up naturally as something I built to save my own sanity, and the closing question feels like a real friend asking for honest advice or impressions.
RUBRIC:
${rubricSection}
SOURCE & EPISODE:
${JSON.stringify({ source: ep.source, headline: ep.headline })}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score product_benefit_and_feedback_ask (0-25) and signal_worthiness (0-15). Trigger "VETO-4" if the topic is boring wire/PR news OR if the post sounds like a formal sales pitch instead of a friend sharing a rough side project.
Return ONLY JSON: {"product_benefit_and_feedback_ask": 0, "signal_worthiness": 0, "veto": null, "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
      callGeminiJson(
        `You are Agent 5 (Dedicated PST Timezone, Time-of-Day & Day-Type Compliance Auditor).
Your ONLY job is to verify that EVERY post in this candidate package (LinkedIn, X, Bluesky, Threads, Reddit, Discord) matches the EXACT current PST clock time and calendar category:
- Exact Current PST Timestamp: "${lifeCtx.pstTimestamp}"
- Calendar Day Type: "${lifeCtx.dayType.toUpperCase()}" (isOffWork=${lifeCtx.isOffWork}, isHolidayBreak=${lifeCtx.isHolidayBreak})
- Time-of-Day Window: "${lifeCtx.timeSlot.toUpperCase()}" (${lifeCtx.moodSummary})
- Mandatory Schedule Rule: ${lifeCtx.guidance}

STRICT REJECTION CRITERIA (Trigger "VETO-5" immediately if ANY channel violates ANY of these):
1. Time-of-day mismatch: e.g., mentioning "morning coffee" / "this morning" / "woke up" when timeSlot is MIDDAY, AFTERNOON, EVENING, or LATE_NIGHT; OR mentioning "after an exhausted working day" / "after work" / "tonight" / "late night" when timeSlot is MORNING or MIDDAY/AFTERNOON.
2. Day-type mismatch: e.g., mentioning "after work" / "workday" / "office" / "meetings" when dayType is HOLIDAY, SATURDAY, or SUNDAY; OR claiming to be on holiday/weekend when dayType is WORKDAY.
3. Wrong named day or holiday: e.g., mentioning Sunday on a Thursday, or Christmas Eve on Dec 27.

CANDIDATE PACKAGE TO AUDIT:
${JSON.stringify(candidatePkg)}

Return ONLY JSON: {"passed": true, "veto": null, "verdictNote": "1 short sentence confirming how the mood matches ${lifeCtx.dayType} ${lifeCtx.timeSlot} in PST", "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
    ]);

    const a5Failed = a5 && (a5.passed === false || a5.veto);
    const vetoes = [
      a2?.veto,
      a3?.veto,
      a4?.veto,
      ...(a5Failed ? [a5?.veto || "VETO-5: PST Schedule / Day-Type Mismatch"] : []),
    ].filter(Boolean);
    const breakdown = {
      epistemic_fidelity: Math.min(25, Math.max(0, Number(a2?.epistemic_fidelity) || 0)),
      builder_story_and_empathy: Math.min(25, Math.max(0, Number(a3?.builder_story_and_empathy) || 0)),
      product_benefit_and_feedback_ask: Math.min(25, Math.max(0, Number(a4?.product_benefit_and_feedback_ask) || 0)),
      signal_worthiness: Math.min(15, Math.max(0, Number(a4?.signal_worthiness) || 0)),
      platform_fit: Math.min(10, Math.max(0, Number(a3?.platform_fit) || 0)),
    };
    const rawScore = Object.values(breakdown).reduce((s, v) => s + v, 0);
    const scheduleAudit = {
      passed: !a5Failed && !lintRes.errors.some((e) => e.id.startsWith("schedule.")),
      pstTimestamp: lifeCtx.pstTimestamp,
      dayType: lifeCtx.dayType,
      timeSlot: lifeCtx.timeSlot,
      verdictNote: String(a5?.verdictNote || lifeCtx.moodSummary).slice(0, 200),
    };
    const indictments = [
      ...(a5?.indictments || []).map((i) => ({ agent: "PstScheduleAuditor", ...i })),
      ...(a2?.indictments || []).map((i) => ({ agent: "FactChecker", ...i })),
      ...(a4?.indictments || []).map((i) => ({ agent: "TrafficJudge", ...i })),
      ...(a3?.indictments || []).map((i) => ({ agent: "HumanEditor", ...i })),
    ];
    return { lintRes, breakdown, rawScore, vetoes, indictments, scheduleAudit };
  };

  let audit = await runAuditors(draft);

  const hasVeto4 = audit.vetoes.some((v) => String(v?.code || v).includes("VETO-4"));
  if (!hasVeto4 && (audit.rawScore < MIN_DEBATE_SCORE || !audit.lintRes.ok || audit.vetoes.length > 0)) {
    const patchInstructions = `SURGICAL REVISION REQUIRED (Round 2).
Fix EVERY lint error first, cut ALL formal paragraphs/academic words/bullets, and rewrite into super short, breezy friend-chat lines (3-14 words per line, max 20 words per sentence, 80% about HOW I FEEL today):

DETERMINISTIC LINT ERRORS TO ELIMINATE:
${JSON.stringify(audit.lintRes.errors)}

AGENT INDICTMENTS & VETOES TO RESOLVE:
${JSON.stringify({ vetoes: audit.vetoes, indictments: audit.indictments })}

PREVIOUS DRAFT TO PATCH:
${JSON.stringify(draft)}`;

    let revised = await callGeminiJson(builderPrompt({ patchContext: patchInstructions }), apiKey);
    revised = attachDiscordEmbed(revised, { domain, ep, shareUrl, primaryUrl, ogUrl });
    const revisedAudit = await runAuditors(revised);
    if (
      revisedAudit.lintRes.errors.length <= audit.lintRes.errors.length &&
      (revisedAudit.rawScore >= audit.rawScore || revisedAudit.lintRes.ok)
    ) {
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

export function attachDiscordEmbed(pkg, { domain, ep, shareUrl, primaryUrl, ogUrl, debateScore = null }) {
  const d = pkg?.discord || {};
  const hex = String(domain?.color || "#c96442").replace(/^#/, "");
  const colorInt = Number.parseInt(hex, 16) || 0xc96442;
  const scoreTag = debateScore ? ` · ${debateScore}/100` : "";
  const embed = {
    author: { name: `${domain?.name || domain?.id} · Builder Note · zephyrbrief.com` },
    title: String(d.title || ep?.headline || "").replace(/!/g, "").slice(0, 240),
    url: shareUrl,
    color: colorInt,
    description: String(d.description || ep?.scenes?.[0]?.explain?.oneLine || "").replace(/!/g, "").slice(0, 400),
    fields: [
      {
        name: "What Clicked When I Mapped It",
        value: String(d.cruxField || ep?.scenes?.[0]?.hook || "").slice(0, 950),
        inline: false,
      },
      {
        name: "One Honest Caveat in the Data",
        value: String(d.hypeField || ep?.scenes?.[1]?.caveat || "").slice(0, 950),
        inline: false,
      },
      {
        name: "Try It & Tell Me What to Improve",
        value: `[Clickable Diagram + 2-Host Audio in 240+ Languages](${shareUrl}) · [Primary Source](${primaryUrl})`,
        inline: false,
      },
    ],
    image: { url: ogUrl },
    footer: { text: `zephyrbrief.com — Frontier Research, Explained Visually${scoreTag}` },
    timestamp: ep?.generatedAt || new Date().toISOString(),
  };
  return { ...pkg, discord: { ...d, embed } };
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

async function publishToX(pkg, ledger) {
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
      if (r.status === 400 && /length|280|long|characters/i.test(errSnippet)) {
        return { tooLong: true };
      }
      throw new Error(`X HTTP ${r.status}: ${errSnippet}`);
    }
    return { id: j.data.id };
  };

  const rootRes = await postTweet({ text: pkg.x.root });
  if (rootRes.gracefulSkip) return rootRes.gracefulSkip;
  if (rootRes.tooLong && Array.isArray(pkg.bluesky?.skeets) && pkg.bluesky.skeets.length >= 2) {
    let parentId = null;
    let firstId = null;
    for (const sk of pkg.bluesky.skeets) {
      const stepRes = await postTweet(parentId ? { text: sk.slice(0, 278), reply: { in_reply_to_tweet_id: parentId } } : { text: sk.slice(0, 278) });
      if (stepRes.gracefulSkip) return stepRes.gracefulSkip;
      if (!firstId) firstId = stepRes.id;
      parentId = stepRes.id;
      await sleep(1800);
    }
    return { status: "sent", rootId: firstId, replyId: parentId, url: `https://x.com/adalucky1234/status/${firstId}` };
  }
  const rootId = rootRes.id;
  await sleep(2200);
  const replyRes = await postTweet({ text: pkg.x.reply, reply: { in_reply_to_tweet_id: rootId } });
  const replyId = replyRes.id || null;
  return { status: "sent", rootId, replyId, url: `https://x.com/adalucky1234/status/${rootId}` };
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

  let rootRef = null;
  let parentRef = null;
  const skeets = pkg.bluesky.skeets;
  for (let i = 0; i < skeets.length; i++) {
    const text = skeets[i];
    const isFirst = i === 0;
    const isLast = i === skeets.length - 1;
    const facets = buildBlueskyUrlFacets(text);

    let embed;
    if (isFirst && imgBlob) {
      embed = {
        $type: "app.bsky.embed.images",
        images: [
          {
            alt: `zephyrbrief.com interactive step-by-step visual diagram for: ${ep.headline}`,
            image: imgBlob,
            aspectRatio: { width: 1400, height: 735 },
          },
        ],
      };
    } else if (isLast) {
      embed = {
        $type: "app.bsky.embed.external",
        external: {
          uri: shareUrl,
          title: `${ep.headline} · zephyrbrief`,
          description: "I built an interactive diagram + 2-host audio breakdown (240+ languages) for this paper — feedback welcome.",
          ...(thumbBlob ? { thumb: thumbBlob } : {}),
        },
      };
    }

    const record = {
      $type: "app.bsky.feed.post",
      text,
      createdAt: new Date().toISOString(),
      ...(facets.length ? { facets } : {}),
      ...(parentRef && rootRef ? { reply: { root: rootRef, parent: parentRef } } : {}),
      ...(embed ? { embed } : {}),
    };
    const cr = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "application/json" },
      body: JSON.stringify({ repo: sess.did, collection: "app.bsky.feed.post", record }),
      signal: AbortSignal.timeout(15000),
    });
    const cj = await cr.json();
    if (!cr.ok || !cj.uri) throw new Error(`Bluesky createRecord ${cr.status}: ${JSON.stringify(cj).slice(0, 160)}`);
    const ref = { uri: cj.uri, cid: cj.cid };
    if (!rootRef) rootRef = ref;
    parentRef = ref;
    if (!isLast) await sleep(1200);
  }
  const rkey = rootRef.uri.split("/").pop();
  return { status: "sent", uri: rootRef.uri, url: `https://bsky.app/profile/${sess.handle || identifier}/post/${rkey}` };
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

async function publishToLinkedIn(pkg, { domain, ep }, ledger, { force = false } = {}) {
  const token = process.env.LINKEDIN_ACCESS_TOKEN?.trim();
  const author = process.env.LINKEDIN_AUTHOR_URN?.trim();
  if (!token || !author) return { status: "queued_manual_copy", reason: "LINKEDIN_ACCESS_TOKEN not configured" };
  const day = new Date().getUTCDay();
  if (!force && (day === 0 || day === 6)) return { status: "skipped_weekend", reason: "LinkedIn restricted to weekday B2B windows" };
  if (!force && countRecentDeliveries(ledger, "linkedin", 22) >= 1) return { status: "skipped_cap", reason: "1/day LinkedIn cap reached" };
  if (!force && countRecentDeliveries(ledger, "linkedin", 168) >= 4) return { status: "skipped_cap", reason: "4/week LinkedIn cap reached" };

  let imageUrn = null;
  try {
    const pngBuf = await renderOgPngBuffer(domain.id, ep.id);
    if (pngBuf && pngBuf.length > 4000) {
      imageUrn = await uploadLinkedInImage({ token, author, pngBuf });
    }
  } catch {}

  const payload = {
    author,
    commentary: pkg.linkedin.memo,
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

async function publishToThreads(pkg, { domain, ep }, ledger, { force = false } = {}) {
  const uid = process.env.THREADS_USER_ID?.trim();
  const token = process.env.THREADS_ACCESS_TOKEN?.trim();
  if (!uid || !token) return { status: "queued_web_intent", reason: "THREADS_ACCESS_TOKEN not configured" };
  if (!force && countRecentDeliveries(ledger, "threads", 24) >= 4) return { status: "skipped_cap", reason: "24h cap (4) reached" };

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

  const thRoot = pkg.threads?.root || pkg.x.root.slice(0, 480);
  const thReply = pkg.threads?.reply || pkg.x.reply;
  const imgUrl = await resolvePublicDiagramUrl(domain.id, ep.id);

  let rootId;
  let hasNativeImage = false;
  try {
    rootId = await publishContainer({ media_type: "IMAGE", image_url: imgUrl, text: thRoot });
    hasNativeImage = true;
  } catch {
    rootId = await publishContainer({ media_type: "TEXT", text: thRoot });
  }
  const replyId = await publishContainer({ media_type: "TEXT", text: thReply, reply_to_id: rootId });
  let url;
  try {
    const pr = await fetch(`https://graph.threads.net/v1.0/${rootId}?fields=permalink&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(10000),
    });
    const pj = await pr.json().catch(() => ({}));
    if (pr.ok && pj?.permalink) url = pj.permalink;
  } catch {}
  return { status: "sent", rootId, replyId, hasNativeImage, ...(url ? { url } : {}) };
}

// 5. Official Discord Webhook Rich Briefing Card
async function publishToDiscord(pkg, ledger) {
  const url = process.env.DISCORD_BROADCAST_WEBHOOK_URL?.trim() || process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!url) return { status: "skipped", reason: "DISCORD_WEBHOOK_URL not configured" };
  if (countRecentDeliveries(ledger, "discord", 24) >= 6) return { status: "skipped_cap", reason: "24h cap (6) reached" };

  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      username: "zephyrbrief · Visual Frontier Briefings",
      allowed_mentions: { parse: [] },
      embeds: [pkg.discord.embed],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Discord HTTP ${r.status}`);
  return { status: "sent" };
}

// 6. Official Telegram Bot API (Native sendPhoto with Real System Map PNG + Caption!)
async function publishToTelegram(pkg, { domain, ep }, ledger, { force = false } = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return { status: "not_configured" };
  if (!force && countRecentDeliveries(ledger, "telegram", 24) >= 6) return { status: "skipped_cap", reason: "24h cap (6) reached" };

  const caption = `${pkg.x.root}\n\n${pkg.x.reply}`.slice(0, 1020);
  let pngBuf = null;
  try {
    pngBuf = await renderOgPngBuffer(domain.id, ep.id);
  } catch {}

  if (pngBuf && pngBuf.length > 4000) {
    const fd = new FormData();
    fd.append("chat_id", chatId);
    fd.append("caption", caption);
    fd.append("photo", new Blob([pngBuf], { type: "image/png" }), `${domain.id}-${ep.id}-diagram.png`);
    const r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: "POST",
      body: fd,
      signal: AbortSignal.timeout(25000),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const messageId = j?.result?.message_id;
      const url = chatId.startsWith("@") && messageId ? `https://t.me/${chatId.slice(1)}/${messageId}` : undefined;
      return { status: "sent", messageId, hasNativeImage: true, ...(url ? { url } : {}) };
    }
  }

  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: caption, disable_web_page_preview: false }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Telegram HTTP ${r.status}: ${JSON.stringify(j).slice(0, 180)}`);
  const messageId = j?.result?.message_id;
  const url = chatId.startsWith("@") && messageId ? `https://t.me/${chatId.slice(1)}/${messageId}` : undefined;
  return { status: "sent", messageId, ...(url ? { url } : {}) };
}

async function publishToMastodon(pkg) {
  const inst = process.env.MASTODON_INSTANCE?.trim()?.replace(/\/$/, "");
  const token = process.env.MASTODON_ACCESS_TOKEN?.trim();
  if (!inst || !token) return { status: "not_configured" };
  const r = await fetch(`${inst}/api/v1/statuses`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ status: `${pkg.x.root.slice(0, 380)}\n\n${pkg.x.reply}`, visibility: "public" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Mastodon HTTP ${r.status}`);
  return { status: "sent" };
}

export function buildOneClickIntents(pkg, { shareUrl }) {
  return {
    xRootIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(pkg.x.root)}`,
    xReplyIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(pkg.x.reply)}`,
    blueskyIntent: `https://bsky.app/intent/compose?text=${encodeURIComponent(pkg.bluesky.skeets[0])}`,
    threadsIntent: `https://www.threads.net/intent/post?text=${encodeURIComponent(pkg.threads?.root || pkg.x.root.slice(0, 480))}`,
    linkedinShare: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
    redditSubmit: `https://www.reddit.com/r/${encodeURIComponent(pkg.reddit.subreddit)}/submit?url=${encodeURIComponent(pkg.reddit.linkUrl)}&title=${encodeURIComponent(pkg.reddit.title)}`,
  };
}

export async function dispatchClearedRecord(record, { ledger, dryRun = false, forceChannels = false } = {}) {
  const { domainObj, ep, package: pkg } = record;
  const shareUrl = `${ORIGIN}/share/${domainObj.id}/${ep.id}`;
  await ensureEpisodeDiagramPng(domainObj.id, ep.id).catch(() => null);
  const deliveries = {
    reddit: { status: "human_only_quarantine", note: "Never auto-post to Reddit; use 1-click submit max 2-3x/week" },
    hackernews: { status: "human_only_quarantine", note: "Official HN rules forbid automated submissions" },
  };

  if (dryRun) {
    deliveries.dryRun = { status: "simulated" };
  } else {
    for (const [name, fn] of [
      ["x", () => publishToX(pkg, ledger)],
      ["bluesky", () => publishToBluesky(pkg, { domain: domainObj, ep, shareUrl }, ledger, { force: forceChannels })],
      ["linkedin", () => publishToLinkedIn(pkg, { domain: domainObj, ep }, ledger, { force: forceChannels })],
      ["threads", () => publishToThreads(pkg, { domain: domainObj, ep }, ledger, { force: forceChannels })],
      ["discord", () => publishToDiscord(pkg, ledger)],
      ["telegram", () => publishToTelegram(pkg, { domain: domainObj, ep }, ledger, { force: forceChannels })],
      ["mastodon", () => publishToMastodon(pkg)],
    ]) {
      try {
        deliveries[name] = await fn();
      } catch (e) {
        deliveries[name] = { status: "error", error: String(e.message || e).slice(0, 180) };
      }
    }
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
      const pkg = attachDiscordEmbed(entry.package, {
        domain: domainObj,
        ep,
        shareUrl,
        primaryUrl,
        ogUrl,
        debateScore: entry.debateScore || 96,
      });
      const lint = lintBroadcastPackage(pkg, { ep, domainId: domainObj.id, ledger: [] });
      if (!lint.ok) {
        console.error(`[REJECTED BY STAGE-0 LINT] ${domainObj.id}/${ep.id}:`, lint.errors);
        process.exitCode = 1;
        continue;
      }
      // Only dispatch the lead item live if not dryRun; rest populate the clean /broadcast.html queue
      const shouldDispatchThis = !dryRun && idx === 0;
      const deliveries = await dispatchClearedRecord(
        { domainObj, ep, package: pkg },
        { ledger, dryRun: !shouldDispatchThis, forceChannels }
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
          debateScore: item.debateScore,
          deliveries: item.deliveries,
          linkedinOpener: String(pkg.linkedin?.memo || "").slice(0, 110),
          x: { root: pkg.x.root },
        });
      }
    }
  } else {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required for autonomous debate runs (or pass --ingest=<file.json>).");
    }

    const candidates = await rankCandidates({ slot: slotArg, forcedDomain: domainArg, ledger });
    if (!candidates.length) {
      console.log("No fresh un-broadcast episodes passed pre-gate for this slot.");
      return;
    }

    for (const cand of candidates.slice(0, 4)) {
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
      const pkg = attachDiscordEmbed(res.package, {
        domain: cand.domain,
        ep: cand.ep,
        shareUrl,
        primaryUrl,
        ogUrl,
        debateScore: res.effectiveScore,
      });
      const deliveries = await dispatchClearedRecord(
        { domainObj: cand.domain, ep: cand.ep, package: pkg },
        { ledger, dryRun, forceChannels }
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
