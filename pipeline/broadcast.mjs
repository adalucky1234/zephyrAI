// Autonomous Multi-Agent Debate & Multi-Channel Broadcast Engine ("The Mechanism Desk")
// Reads .agents/skills/broadcast-quality/SKILL.md, pits 4 specialist agents in blind adversarial debate,
// enforces deterministic anti-slop & anti-spam gates (>= 92/100, 0 vetoes, 0 lint errors),
// auto-publishes to connected official APIs within hard daily/weekly caps, and updates broadcast/queue.json + ledger.json.
//
// Usage:
//   GEMINI_API_KEY=... node pipeline/broadcast.mjs [--slot=auto|morning|midday|afternoon|evening] [--domain=bio] [--dry-run]
//   node pipeline/broadcast.mjs --ingest=path/to/debated_packages.json [--dry-run]

import crypto from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderOgPngBuffer } from "../api/og.js";
import { graphemes, lintBroadcastPackage, utf8Bytes } from "./broadcast-lint.mjs";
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

const SLOT_DOMAINS = {
  morning: ["chips", "cybersecurity", "cloud", "ai", "finance", "computer"],
  midday: ["medical", "energy", "robotics", "startups", "chips", "finance"],
  afternoon: ["bio", "physics", "chemistry", "space", "robotics", "energy"],
  evening: ["longevity", "neuro", "physical-therapy", "nutrition", "bio", "space"],
};

const PRACTITIONER_ROLES = {
  ai: "Staff ML Systems & Evaluation Engineer",
  cybersecurity: "Principal Offensive Security & Cryptography Researcher",
  cloud: "Distinguished Distributed Systems Architect",
  chips: "Principal Silicon & RTL Verification Architect",
  computer: "Kernel & Systems Performance Maintainer",
  neuro: "Translational Neuroscience Principal Investigator",
  longevity: "Geroscience & Cellular Senescence Trial Methodologist",
  nutrition: "Clinical Metabolic & Endocrinology Researcher",
  bio: "Comparative Genomics & Molecular Biology PI",
  medical: "Attending Academic Physician & Clinical Trialist",
  "physical-therapy": "Doctor of Physical Therapy & Neuromuscular Rehab Scientist",
  chemistry: "Principal Synthetic & Battery Materials Chemist",
  space: "Astrophysics & Orbital Propulsion Systems Lead",
  physics: "Experimental Quantum & Optical Physics Researcher",
  energy: "Grid Storage & Electrochemistry Engineering Lead",
  robotics: "Autonomous Manipulation & Controls Robotics Lead",
  startups: "Institutional Deep-Tech Venture Partner",
  finance: "Quantitative Market Microstructure & Risk Lead",
};

const SUBREDDIT_MAP = {
  ai: "LocalLLaMA",
  cybersecurity: "netsec",
  cloud: "distributed",
  chips: "hardware",
  computer: "programming",
  neuro: "neuro",
  longevity: "longevity",
  nutrition: "ScientificNutrition",
  bio: "biology",
  medical: "medicine",
  "physical-therapy": "physicaltherapy",
  chemistry: "chemistry",
  space: "space",
  physics: "Physics",
  energy: "energy",
  robotics: "robotics",
  startups: "startups",
  finance: "algotrading",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function detectSlot(now = new Date()) {
  const h = now.getUTCHours() + now.getUTCMinutes() / 60;
  if (h >= 11 && h < 15.25) return "morning";
  if (h >= 15.25 && h < 18.5) return "midday";
  if (h >= 18.5 && h < 22.5) return "afternoon";
  return "evening";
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
              temperature: 0.35,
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
    const isVendorPr = VENDOR_PR_URL_RE.test(srcUrl) || VENDOR_PR_TITLE_RE.test(srcTitle);
    if (!forcedDomain && isVendorPr) continue;

    const q = lintEpisode(ep, dom);
    if (q.errors.length > 0 || q.score < 90) continue;

    const crx = ep.scenes[1] || {};
    const levelBonus = { solid: 8, promising: 6, early: 3, shaky: 0 }[crx.verdict?.level] ?? 3;
    const slotIdx = preferred.indexOf(dom.id);
    const slotBonus = slotIdx >= 0 ? 12 - slotIdx * 1.5 : 0;
    const hasNumericSignal = (ep.scenes[0]?.signals || []).some((s) => /\d/.test(String(s?.value || ""))) ? 5 : 0;
    const prPenalty = isVendorPr ? -35 : 0;

    candidates.push({
      domain: dom,
      ep,
      qualityScore: q.score,
      rankScore: q.score + levelBonus + slotBonus + hasNumericSignal + prPenalty,
      slot: activeSlot,
    });
  }
  candidates.sort((a, b) => b.rankScore - a.rankScore);
  return candidates;
}

// ---------------- 4-Agent Adversarial Debate Council ----------------
export async function runFourAgentDebate({ domain, ep, ledger = [], apiKey }) {
  const brandSection = await loadSkillSection("broadcast-quality", "Brand identity");
  const checklistSection = await loadSkillSection("broadcast-quality", "Generation checklist");
  const rubricSection = await loadSkillSection("broadcast-quality", "Review rubric");
  const shareUrl = `${ORIGIN}/share/${domain.id}/${ep.id}`;
  const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(domain.id)}&ep=${encodeURIComponent(ep.id)}`;
  const primaryUrl = String(ep.source?.url || "").trim();
  const targetSub = SUBREDDIT_MAP[domain.id] || "SideProject";
  const recentOpeners = ledger
    .slice(0, 15)
    .map((x) => String(x?.package?.x?.root || "").slice(0, 65))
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
        crux: n.crux,
        plain: n.plain,
        mechanism: n.mechanism,
        constraint: n.constraint,
      })),
      edges: ep.scenes?.[0]?.edges,
      explain: ep.scenes?.[0]?.explain,
    },
    hypeCheck: {
      verdict: ep.scenes?.[1]?.verdict,
      maturity: ep.scenes?.[1]?.maturity,
      claimCheck: ep.scenes?.[1]?.claimCheck,
      watch: ep.scenes?.[1]?.watch,
      caveat: ep.scenes?.[1]?.caveat,
    },
    whatItMeans: {
      actionability: ep.scenes?.[2]?.actionability,
      directions: (ep.scenes?.[2]?.directions || []).slice(0, 2),
    },
  };

  const cartographerPrompt = ({ patchContext = "" } = {}) => `You are Agent 1 (The Mechanism Cartographer) at The Mechanism Desk for zephyrbrief.com.
Draft a multi-platform broadcast package for domain "${domain.name}" (${domain.id}).

BRAND CONSTITUTION:
${brandSection}

GENERATION CHECKLIST (STRICT):
${checklistSection}

RECENT OPENING PHRASES TO AVOID REPEATING:
${recentOpeners.join("\n") || "(none yet)"}

VERIFIED EPISODE GROUND TRUTH (NEVER INVENT FACTS OR NUMBERS OUTSIDE THIS):
${JSON.stringify(slimEp)}

URLS & TARGETS:
- Primary Source URL: ${primaryUrl}
- ZephyrBrief Share URL: ${shareUrl}
- Raster 1200x630 PNG Card URL: ${ogUrl}
- Target Reddit Subreddit (human-dispatched queue): r/${targetSub}

${patchContext}

Return ONLY valid JSON with this exact shape:
{
  "claimLedger": [{"claim": "...", "sourceField": "system.signals.0 / hypeCheck.claimCheck.shown / ...", "verbatimEvidence": "..."}],
  "x": {
    "root": "360-720 chars. ZERO URLs, ZERO emojis, ZERO hashtags, ZERO '!', ZERO '...', ZERO 'Not X it is Y', ZERO rhetorical questions like 'The catch?'. Write in crisp, plain, jargon-free English so anyone (including non-native speakers) gets the core idea immediately. Must include [Source Name], causal mechanism (input -> crux -> outcome), verbatim metric/scope, and 'Hype Check: <Solid|Promising|Early signal|Shaky> (Rung X/5: <Label>). <Concrete methodological catch>.'",
    "reply": "<=265 chars. Primary source attribution + URL (${primaryUrl}) AND plain-language visual breakdown with 180+ native-language transcripts & audio (${shareUrl}). Zero emojis/hashtags/'!'."
  },
  "bluesky": {
    "skeets": [
      "Skeet 1: STRICTLY <=280 chars. Source + bottleneck + plain-language causal crux mechanism + verbatim metric. Zero URLs/emojis/hashtags/'!'.",
      "Skeet 2: STRICTLY <=280 chars. 'Hype Check: <Level> (Rung X/5: <Label>).' + concrete methodological catch & what is still missing. Zero URLs/emojis/hashtags/'!'.",
      "Skeet 3: STRICTLY <=265 chars. Plain-language visual map, 180+ native-language transcripts & 2-host audio: ${shareUrl}\\nPrimary source: ${primaryUrl}"
    ]
  },
  "threads": {
    "root": "<=470 chars. Zero URLs, zero emojis/hashtags/'!'. Plain-language Zero-Click Triad including 'Hype Check: <Level> (Rung X/5)'.",
    "reply": "<=280 chars. Plain-language visual map, 180+ native-language transcripts & audio: ${shareUrl}\\nPrimary source: ${primaryUrl}"
  },
  "linkedin": {
    "memo": "900-1350 chars. Line 1 <=195 chars: '${domain.name.toUpperCase()} · [Source]: [1-sentence plain-language mechanism + constraint]'. Multi-sentence paragraphs (no single-line broetry). NEVER write 'link in first comment'. Translate dense academic jargon so any reader grasps it immediately. Include 'Hype Check: <Level> · Rung X/5 (<Label>)', what was shown, what is missing, a practitioner/watchlist move, and clean provenance footer noting the plain-language visual breakdown + 180+ native-language bilingual transcripts & audio at ${shareUrl} alongside ${primaryUrl}. Zero emojis/hashtags/'!'."
  },
  "reddit": {
    "mode": "human_only",
    "subreddit": "${targetSub}",
    "linkUrl": "${primaryUrl}",
    "title": "Factual technical title stating actor, causal mechanism, measured outcome, and study context (zero hype adjectives, zero '!')",
    "starterComment": "4-part standalone Markdown comment (1. Plain-language causal chain & limiting constraint, 2. Hype Check & what is missing, 3. Falsifiable upgrade/downgrade watch triggers, 4. Bottom disclosure line: *(Disclosure: I maintain zephyrbrief.com, where we turn dense frontier papers into plain-language visual diagrams, hover glossaries, audio, and 180+ native-language bilingual transcripts at ${shareUrl})*). Zero emojis/hashtags/'!'."
  },
  "discord": {
    "title": "<=85 chars crisp mechanism headline",
    "description": "1-2 sentences stating mechanism and anchor metric (zero '!')",
    "cruxField": "Bold crux node -> limiting constraint summary",
    "hypeField": "VERDICT · Rung X/5 — 1 sentence on shown vs missing",
    "moveField": "Concrete practitioner or watchlist move + guardrail"
  }
}`;

  let draft = await callGeminiJson(cartographerPrompt(), apiKey);
  draft = attachDiscordEmbed(draft, { domain, ep, shareUrl, primaryUrl, ogUrl });

  // Blind parallel indictment by Agents 2, 3, and 4
  const runAuditors = async (candidatePkg) => {
    const lintRes = lintBroadcastPackage(candidatePkg, { ep, domainId: domain.id, ledger });
    const [a2, a3, a4] = await Promise.all([
      callGeminiJson(
        `You are Agent 2 (The Primary-Source Prosecutor). Audit this outbound broadcast package ONLY against the verified episode ground truth. You do not see other judges.
RUBRIC:
${rubricSection}
EPISODE GROUND TRUTH:
${JSON.stringify(slimEp)}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score epistemic_fidelity (0-30). Trigger veto "VETO-1" if any number/claim is fabricated or Solid is given to vendor/preprint/animal data; trigger "VETO-2" if any personal medical/financial/legal advice appears.
Return ONLY JSON: {"epistemic_fidelity": 0, "veto": null, "indictments": [{"platform":"x|bluesky|linkedin|reddit","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
      callGeminiJson(
        `You are Agent 3 (The Taste & Anti-Slop Censor). Audit voice composure ("The Mechanism Desk"), syntactic freshness, and platform fit.
RUBRIC:
${rubricSection}
DETERMINISTIC LINT REPORT:
${JSON.stringify({ errors: lintRes.errors, warns: lintRes.warns })}
RECENT OPENERS:
${JSON.stringify(recentOpeners)}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score editorial_voice_antislop (0-20) and platform_fit_provenance (0-10). Trigger veto "VETO-3" if any AI-slop cliché, withheld teaser, comment-bridge bait, or missing Reddit disclosure survives.
Return ONLY JSON: {"editorial_voice_antislop": 0, "platform_fit_provenance": 0, "veto": null, "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
      callGeminiJson(
        `You are Agent 4 (The Cynical Domain Practitioner — ${PRACTITIONER_ROLES[domain.id] || "Principal Research Lead"}). Judge whether this post delivers real Zero-Click technical value and whether the underlying story is substantive enough for public broadcast.
RUBRIC:
${rubricSection}
SOURCE & EPISODE:
${JSON.stringify({ source: ep.source, headline: ep.headline, hypeCheck: slimEp.hypeCheck, signals: slimEp.system.signals })}
CANDIDATE PACKAGE:
${JSON.stringify(candidatePkg)}

Score zero_click_completeness (0-25) and signal_worthiness (0-15). Trigger veto "VETO-4" if the underlying source is thin vendor customer-story PR, an eBook/webinar promo, or lacks a real mechanism.
Return ONLY JSON: {"zero_click_completeness": 0, "signal_worthiness": 0, "veto": null, "indictments": [{"platform":"...","flaw":"...","requiredFix":"..."}]}`,
        apiKey
      ),
    ]);

    const vetoes = [a2?.veto, a3?.veto, a4?.veto].filter(Boolean);
    const breakdown = {
      epistemic_fidelity: Math.min(30, Math.max(0, Number(a2?.epistemic_fidelity) || 0)),
      zero_click_completeness: Math.min(25, Math.max(0, Number(a4?.zero_click_completeness) || 0)),
      editorial_voice_antislop: Math.min(20, Math.max(0, Number(a3?.editorial_voice_antislop) || 0)),
      signal_worthiness: Math.min(15, Math.max(0, Number(a4?.signal_worthiness) || 0)),
      platform_fit_provenance: Math.min(10, Math.max(0, Number(a3?.platform_fit_provenance) || 0)),
    };
    const rawScore = Object.values(breakdown).reduce((s, v) => s + v, 0);
    const indictments = [
      ...(a2?.indictments || []).map((i) => ({ agent: "Prosecutor", ...i })),
      ...(a4?.indictments || []).map((i) => ({ agent: "Practitioner", ...i })),
      ...(a3?.indictments || []).map((i) => ({ agent: "Censor", ...i })),
    ];
    return { lintRes, breakdown, rawScore, vetoes, indictments };
  };

  let audit = await runAuditors(draft);

  // Stage 3: One surgical priority-ordered revision if fixable (and not killed by VETO-4 source triviality)
  const hasVeto4 = audit.vetoes.some((v) => String(v?.code || v).includes("VETO-4"));
  if (!hasVeto4 && (audit.rawScore < MIN_DEBATE_SCORE || !audit.lintRes.ok || audit.vetoes.length > 0)) {
    const patchInstructions = `SURGICAL REVISION REQUIRED (Round 2).
Fix EVERY deterministic lint error first, then indictments in strict priority order:
1. Prosecutor (Truth/Calibration/Safety) > 2. Practitioner (Zero-Click Completeness) > 3. Censor (Anti-Slop Voice & Platform Fit).

DETERMINISTIC LINT ERRORS TO ELIMINATE:
${JSON.stringify(audit.lintRes.errors)}

AGENT INDICTMENTS & VETOES TO RESOLVE:
${JSON.stringify({ vetoes: audit.vetoes, indictments: audit.indictments })}

PREVIOUS DRAFT TO PATCH:
${JSON.stringify(draft)}`;

    let revised = await callGeminiJson(cartographerPrompt({ patchContext: patchInstructions }), apiKey);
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
    audit.lintRes.ok && audit.vetoes.length === 0 && audit.rawScore >= MIN_DEBATE_SCORE;
  return {
    cleared,
    effectiveScore: audit.vetoes.length || !audit.lintRes.ok ? 0 : audit.rawScore,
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
  const scoreTag = debateScore ? ` · Debate Score ${debateScore}/100` : "";
  const embed = {
    author: { name: `${domain?.name || domain?.id} · ${String(ep?.source?.title || "Primary Source").split("—").pop().trim().slice(0, 48)}` },
    title: String(d.title || ep?.headline || "").replace(/!/g, "").slice(0, 240),
    url: shareUrl,
    color: colorInt,
    description: String(d.description || ep?.scenes?.[0]?.explain?.oneLine || "").replace(/!/g, "").slice(0, 400),
    fields: [
      {
        name: "Crux & Constraint",
        value: String(d.cruxField || ep?.scenes?.[0]?.hook || "").slice(0, 950),
        inline: false,
      },
      {
        name: "Hype Check",
        value: String(d.hypeField || `${String(ep?.scenes?.[1]?.verdict?.level || "promising").toUpperCase()} — ${ep?.scenes?.[1]?.caveat || ""}`).slice(0, 950),
        inline: false,
      },
      {
        name: "Practitioner / Watchlist Move",
        value: String(d.moveField || ep?.scenes?.[2]?.directions?.[0]?.blueprint?.move || "").slice(0, 950),
        inline: false,
      },
      {
        name: "Links",
        value: `[Primary Source](${primaryUrl}) · [Interactive Visual Diagram & 2m Audio](${shareUrl})`,
        inline: false,
      },
    ],
    image: { url: ogUrl },
    footer: { text: `zephyrbrief · The Mechanism Desk${scoreTag}` },
    timestamp: ep?.generatedAt || new Date().toISOString(),
  };
  return { ...pkg, discord: { ...d, embed } };
}

// ---------------- Official API Publishers (Zero-Ban, Rate-Cap Enforced) ----------------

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

// 1. Official X API v2 (OAuth 1.0a HMAC-SHA1, Root tweet w/ 0 URLs + Immediate Self-Reply w/ Dual Links)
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
  // X rotates single-use refresh tokens on every refresh; only consume refresh_token if we can persist the new pair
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
        return { gracefulSkip: { status: "paused_zero_credits", httpStatus: r.status, reason: "X Pay-Per-Use balance is $0.00 — add credits at console.x.com or use free 1-click on /broadcast.html" } };
      }
      if (r.status === 401 && !hasOAuth1) {
        return { gracefulSkip: { status: "queued_web_intent", httpStatus: 401, reason: "X 2h OAuth2 bearer expired (use 1-click /broadcast.html or add credits + GH_SECRETS_PAT)" } };
      }
      if (r.status === 400 && /length|280|long|characters/i.test(errSnippet)) {
        return { tooLong: true };
      }
      throw new Error(`X HTTP ${r.status}: ${errSnippet}`);
    }
    return { id: j.data.id };
  };

  let rootRes = await postTweet({ text: pkg.x.root });
  if (rootRes.gracefulSkip) return rootRes.gracefulSkip;
  // If account does not have X Plus/Premium (>280 char support), fall back automatically to the <=280-char 3-post thread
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

// 2. Official Bluesky AT Protocol (UTF-8 Byte-Offset Facets + PNG External Embed Card)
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

async function publishToBluesky(pkg, { domain, ep, shareUrl }, ledger) {
  const identifier = process.env.BLUESKY_HANDLE?.trim();
  const password = process.env.BLUESKY_APP_PASSWORD?.trim();
  if (!identifier || !password) return { status: "queued_web_intent", reason: "BLUESKY_HANDLE not configured" };
  if (countRecentDeliveries(ledger, "bluesky", 24) >= 5) return { status: "skipped_cap", reason: "24h cap (5) reached" };
  if (hoursSinceLastDelivery(ledger, "bluesky") < 2.2) return { status: "skipped_cooldown", reason: "<2.2h cooldown" };

  const pds = (process.env.BLUESKY_PDS?.trim() || "https://bsky.social").replace(/\/$/, "");
  const sessRes = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
    signal: AbortSignal.timeout(15000),
  });
  const sess = await sessRes.json();
  if (!sessRes.ok || !sess.accessJwt) throw new Error(`Bluesky auth ${sessRes.status}`);

  // Upload 1200x630 PNG card (< 950 KB) for the external link embed on the final skeet
  let thumbBlob = null;
  try {
    const pngBuf = await renderOgPngBuffer(domain.id, ep.id);
    if (pngBuf.length < 950000) {
      const up = await fetch(`${pds}/xrpc/com.atproto.repo.uploadBlob`, {
        method: "POST",
        headers: { authorization: `Bearer ${sess.accessJwt}`, "content-type": "image/png" },
        body: pngBuf,
        signal: AbortSignal.timeout(20000),
      });
      const upJson = await up.json();
      if (up.ok && upJson?.blob) thumbBlob = upJson.blob;
    }
  } catch {}

  let rootRef = null;
  let parentRef = null;
  const skeets = pkg.bluesky.skeets;
  for (let i = 0; i < skeets.length; i++) {
    const text = skeets[i];
    const isLast = i === skeets.length - 1;
    const facets = buildBlueskyUrlFacets(text);
    const record = {
      $type: "app.bsky.feed.post",
      text,
      createdAt: new Date().toISOString(),
      ...(facets.length ? { facets } : {}),
      ...(parentRef && rootRef ? { reply: { root: rootRef, parent: parentRef } } : {}),
      ...(isLast
        ? {
            embed: {
              $type: "app.bsky.embed.external",
              external: {
                uri: shareUrl,
                title: `${ep.headline} · zephyrbrief`,
                description: String(ep.scenes?.[0]?.explain?.oneLine || ep.scenes?.[0]?.hook || "").slice(0, 240),
                ...(thumbBlob ? { thumb: thumbBlob } : {}),
              },
            },
          }
        : {}),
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

// 3. Official LinkedIn Posts API (Strict <= 1/day, <= 4/week Tue-Fri B2B cap)
async function publishToLinkedIn(pkg, ledger) {
  const token = process.env.LINKEDIN_ACCESS_TOKEN?.trim();
  const author = process.env.LINKEDIN_AUTHOR_URN?.trim(); // e.g. urn:li:person:xxxx
  if (!token || !author) return { status: "queued_manual_copy", reason: "LINKEDIN_ACCESS_TOKEN not configured" };
  const day = new Date().getUTCDay(); // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return { status: "skipped_weekend", reason: "LinkedIn restricted to weekday B2B windows" };
  if (countRecentDeliveries(ledger, "linkedin", 22) >= 1) return { status: "skipped_cap", reason: "1/day LinkedIn cap reached" };
  if (countRecentDeliveries(ledger, "linkedin", 168) >= 4) return { status: "skipped_cap", reason: "4/week LinkedIn cap reached" };

  const r = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "LinkedIn-Version": "202611",
      "X-Restli-Protocol-Version": "2.0.0",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      author,
      commentary: pkg.linkedin.memo,
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`LinkedIn HTTP ${r.status}: ${(await r.text()).slice(0, 180)}`);
  const postUrn = r.headers.get("x-restli-id") || "created";
  const url = postUrn.startsWith("urn:li:") ? `https://www.linkedin.com/feed/update/${postUrn}/` : undefined;
  return { status: "sent", postUrn, ...(url ? { url } : {}) };
}

// 4. Official Meta Threads Graph API (Native Root + Self-Reply)
async function publishToThreads(pkg, ledger) {
  const uid = process.env.THREADS_USER_ID?.trim();
  const token = process.env.THREADS_ACCESS_TOKEN?.trim();
  if (!uid || !token) return { status: "queued_web_intent", reason: "THREADS_ACCESS_TOKEN not configured" };
  if (countRecentDeliveries(ledger, "threads", 24) >= 4) return { status: "skipped_cap", reason: "24h cap (4) reached" };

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

  const thRoot = pkg.threads?.root || pkg.x.root.slice(0, 490);
  const thReply = pkg.threads?.reply || pkg.x.reply;
  const rootId = await publishContainer({ media_type: "TEXT", text: thRoot });
  const replyId = await publishContainer({ media_type: "TEXT", text: thReply, reply_to_id: rootId });
  let url;
  try {
    const pr = await fetch(`https://graph.threads.net/v1.0/${rootId}?fields=permalink&access_token=${encodeURIComponent(token)}`, {
      signal: AbortSignal.timeout(10000),
    });
    const pj = await pr.json().catch(() => ({}));
    if (pr.ok && pj?.permalink) url = pj.permalink;
  } catch {}
  return { status: "sent", rootId, replyId, ...(url ? { url } : {}) };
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
      username: "zephyrbrief · The Mechanism Desk",
      allowed_mentions: { parse: [] }, // Hard zero-ping enforcement (@everyone/@here impossible)
      embeds: [pkg.discord.embed],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Discord HTTP ${r.status}`);
  return { status: "sent" };
}

// 6. Optional Telegram Channel & Mastodon Official APIs
async function publishToTelegram(pkg, ledger) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return { status: "not_configured" };
  if (countRecentDeliveries(ledger, "telegram", 24) >= 6) return { status: "skipped_cap", reason: "24h cap (6) reached" };
  const text = `${pkg.x.root}\n\n${pkg.x.reply}`;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: false }),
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

function buildOneClickIntents(pkg, { shareUrl }) {
  return {
    xRootIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(pkg.x.root)}`,
    xReplyIntent: `https://x.com/intent/tweet?text=${encodeURIComponent(pkg.x.reply)}`,
    blueskyIntent: `https://bsky.app/intent/compose?text=${encodeURIComponent(pkg.bluesky.skeets[0])}`,
    threadsIntent: `https://www.threads.net/intent/post?text=${encodeURIComponent(pkg.threads?.root || pkg.x.root.slice(0, 480))}`,
    linkedinShare: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`,
    redditSubmit: `https://www.reddit.com/r/${encodeURIComponent(pkg.reddit.subreddit)}/submit?url=${encodeURIComponent(pkg.reddit.linkUrl)}&title=${encodeURIComponent(pkg.reddit.title)}`,
  };
}

export async function dispatchClearedRecord(record, { ledger, dryRun = false }) {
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
      ["bluesky", () => publishToBluesky(pkg, { domain: domainObj, ep, shareUrl }, ledger)],
      ["linkedin", () => publishToLinkedIn(pkg, ledger)],
      ["threads", () => publishToThreads(pkg, ledger)],
      ["discord", () => publishToDiscord(pkg, ledger)],
      ["telegram", () => publishToTelegram(pkg, ledger)],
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
    for (const entry of list) {
      const domainObj = domById[entry.domain] || { id: entry.domain, name: entry.domain.toUpperCase(), color: "#f59e0b" };
      const ep = await readJsonSafe(`episodes/${entry.domain}/${entry.episodeId}.json`, null);
      if (!ep) throw new Error(`Missing episode episodes/${entry.domain}/${entry.episodeId}.json`);
      const shareUrl = `${ORIGIN}/share/${domainObj.id}/${ep.id}`;
      const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(domainObj.id)}&ep=${encodeURIComponent(ep.id)}`;
      const primaryUrl = String(ep.source?.url || "").trim();
      const pkg = attachDiscordEmbed(entry.package, {
        domain: domainObj,
        ep,
        shareUrl,
        primaryUrl,
        ogUrl,
        debateScore: entry.debateScore || 95,
      });
      const lint = lintBroadcastPackage(pkg, { ep, domainId: domainObj.id, ledger });
      if (!lint.ok) {
        console.error(`[REJECTED BY STAGE-0 LINT] ${domainObj.id}/${ep.id}:`, lint.errors);
        process.exitCode = 1;
        continue;
      }
      const deliveries = await dispatchClearedRecord({ domainObj, ep, package: pkg }, { ledger, dryRun });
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
        debateScore: entry.debateScore || 95,
        breakdown: entry.breakdown || null,
        vetoes: [],
        lintScore: lint.score,
        intents: buildOneClickIntents(pkg, { shareUrl }),
        deliveries,
        package: pkg,
      };
      newlyCleared.push(item);
      ledger.unshift({
        id: item.id,
        broadcastAt: item.broadcastAt,
        slot: item.slot,
        domain: item.domain,
        episodeId: item.episodeId,
        headline: item.headline,
        debateScore: item.debateScore,
        deliveries: item.deliveries,
        x: { root: pkg.x.root },
      });
    }
  } else {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is required for autonomous debate runs (or pass --ingest=<file.json>).");
    }
    // First: if broadcast/queue.json has a cleared flagship item (>=92) not yet delivered to active cloud webhooks/APIs, dispatch it
    const pendingPredebated = (queueDoc.items || []).find(
      (it) =>
        Number(it.debateScore) >= MIN_DEBATE_SCORE &&
        it.deliveries?.discord?.status !== "sent" &&
        (process.env.DISCORD_WEBHOOK_URL?.trim() || process.env.BLUESKY_HANDLE?.trim() || process.env.X_API_KEY?.trim())
    );
    if (pendingPredebated && !domainArg) {
      const domainObj = domById[pendingPredebated.domain] || { id: pendingPredebated.domain, name: pendingPredebated.domainName, color: "#f59e0b" };
      const ep = await readJsonSafe(`episodes/${pendingPredebated.domain}/${pendingPredebated.episodeId}.json`, null);
      if (ep) {
        console.log(`[Dispatch Pending Cleared] ${pendingPredebated.id} (${pendingPredebated.debateScore}/100)`);
        const deliveries = await dispatchClearedRecord(
          { domainObj, ep, package: pendingPredebated.package },
          { ledger, dryRun }
        );
        pendingPredebated.deliveries = deliveries;
        pendingPredebated.broadcastAt = new Date().toISOString();
        const ledgerRow = ledger.find((r) => r.id === pendingPredebated.id);
        if (ledgerRow) ledgerRow.deliveries = deliveries;
        await writeFile(queuePath, JSON.stringify({ updatedAt: new Date().toISOString(), items: queueDoc.items }, null, 2));
        await writeFile(ledgerPath, JSON.stringify(ledger.slice(0, 250), null, 2));
        console.log(`Delivered pending cleared dispatch ${pendingPredebated.id} (${JSON.stringify(deliveries)}).`);
        return;
      }
    }

    const candidates = await rankCandidates({ slot: slotArg, forcedDomain: domainArg, ledger });
    if (!candidates.length) {
      console.log("No fresh un-broadcast episodes passed pre-gate for this slot.");
      return;
    }

    // Try up to top 3 candidates until one survives the >=92/100 4-Agent Debate Gate
    for (const cand of candidates.slice(0, 3)) {
      console.log(`[Debate Council] Auditing ${cand.domain.id}/${cand.ep.id}: ${cand.ep.headline}`);
      let res;
      try {
        res = await runFourAgentDebate({
          domain: cand.domain,
          ep: cand.ep,
          ledger,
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
      const ogUrl = `${ORIGIN}/api/og?d=${encodeURIComponent(cand.domain.id)}&ep=${encodeURIComponent(cand.ep.id)}`;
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
        { ledger, dryRun }
      );
      const item = {
        id: `${cand.domain.id}__${cand.ep.id}`,
        broadcastAt: new Date().toISOString(),
        slot: cand.slot,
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
      ledger.unshift({
        id: item.id,
        broadcastAt: item.broadcastAt,
        slot: item.slot,
        domain: item.domain,
        episodeId: item.episodeId,
        headline: item.headline,
        debateScore: item.debateScore,
        deliveries: item.deliveries,
        x: { root: pkg.x.root },
      });
      break; // Strictly 1 flagship dispatch per scheduled slot!
    }
  }

  if (newlyCleared.length) {
    const existingIds = new Set(newlyCleared.map((x) => x.id));
    const mergedQueue = [...newlyCleared, ...(queueDoc.items || []).filter((x) => !existingIds.has(x.id))].slice(0, 40);
    await writeFile(
      queuePath,
      JSON.stringify({ updatedAt: new Date().toISOString(), items: mergedQueue }, null, 2)
    );
    await writeFile(ledgerPath, JSON.stringify(ledger.slice(0, 250), null, 2));
    console.log(`Saved ${newlyCleared.length} cleared dispatch(es) to ${queuePath} and ${ledgerPath}.`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
