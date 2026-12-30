// Quality loop for one generated episode: deterministic repairs → narration expansion → editor rounds, until the lint score reaches the target.
import { lintEpisode } from "./quality.mjs";
import { repairEpisode } from "./repair.mjs";
import { reviseWithCritic } from "./critic.mjs";

const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause|短暂的?停顿|长停顿|停顿|轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气|深呼吸|清嗓)>/gi;
const NARRATION_CLICHE_RE = /^(?:Ava|Brian)\s*:\s*(?:<[a-z ]+>\s*)*(?:Wait,\s*hold on|Wait\s*(?:\.{2,}|--|—)|Hold on,|Okay,\s*hear me out)\b|\b(?:take off (?:the|your) (?:[a-z-]+\s+)?spacesuit|from first principles|i am your navigator|i'm your navigator|welcome back to)\b|(?:我是你的导航员|脱掉(?:你的|企业)?宇航服)/i;
const wc = (s) => String(s || "").replace(VOCAL_TAG_RE, " ").trim().split(/\s+/).filter(Boolean).length;
const speakers = (n) => String(n || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => (l.match(/^(Ava|Brian)\s*:/i) || [])[1]?.toLowerCase()).join();
const narrationOk = (n) => {
  const norm = String(n || "").replace(/([^\n])\s+(?=(?:Ava|Brian)\s*[:：])/gi, "$1\n");
  const sp = speakers(norm);
  const w = wc(norm.replace(/^(Ava|Brian)\s*:/gim, ""));
  const laughs = (norm.match(/<(?:laugh|laughter|giggle|cackle|chuckle|chuckles)>/gi) || []).length;
  const hasCliche = NARRATION_CLICHE_RE.test(norm) || laughs > 4;
  return (sp === "ava,brian,ava" || sp === "ava,brian,ava,brian") && w >= 60 && w <= 130 && !hasCliche;
};

function sceneFacts(ep, i) {
  const s = ep.scenes[i];
  if (i === 0) {
    const x = s.explain || {};
    return `What happens (the diagram): ${x.oneLine || ""} ${x.flowSummary || ""}\nWhy care: ${x.whyCare || ""}`;
  }
  if (i === 1) {
    const v = s.verdict || {}, c = s.claimCheck || {}, w = s.watch || {};
    return `Verdict (${v.level}): ${v.headline || ""} ${v.why || ""}\nClaim: ${c.claim || ""}\nActually shown: ${c.shown || ""}\nStill unproven: ${c.missing || ""}\nWatch for: ${w.up || ""} / ${w.down || ""}\nCaveat: ${s.caveat || ""}`;
  }
  const dirs = (s.directions || []).map((q) => `${q.persona}: ${q.blueprint?.move || ""}`).join("\n");
  return `Takeaway: ${s.tldr || ""}\nWhat each audience should do:\n${dirs}`;
}

export async function expandNarrations(ep, genJson) {
  let fixed = 0;
  for (const [i, s] of ep.scenes.entries()) {
    if (narrationOk(s.narration)) continue;
    const prompt = `Rewrite one chapter of an addictive, high-chemistry two-host frontier podcast:
- Ava = Sweet, playful, cheeky 22-year-old reality-check host who hates PR hype, drops vivid everyday metaphors, and playfully teases Brian.
- Brian = Animated, hyper-curious tech & science geek who lights up unpacking the clever mechanism under the hood in crisp everyday words.
Headline: ${ep.headline}
Chapter ${i + 1}: ${s.title || ""}
FACTS YOU MAY USE (nothing else):
${sceneFacts(ep, i)}

CURRENT NARRATION (needs rewrite):
${s.narration || ""}

Write 4 lively, unscripted NotebookLM-style podcast banter turns in strict newline order: Ava, Brian, Ava, Brian. Total 80-115 spoken words (each turn 16-30 words).
STRICT ANTI-NEWSREADER, ANTI-CLICHÉ & VOCAL ACTING RULES:
- NEVER sound like two TV news anchors reading a report! Give them real push-and-pull reactions ("Come on, Brian--", "Oh please,", "Fair point, but...", "Here's the sneaky part--").
- NEVER start with "Wait, hold on..." and NEVER use stock catchphrases ("Take off the spacesuit", "from first principles", "I am your navigator", "Welcome to").
- Include 2-3 inline vocal tags (<chuckle>, <laugh>, <sigh>, <short pause>, <breath>) for warm two-host podcast banter and light chuckles/laughs (skip laughter tags only on grim tragedy/cancer/fatality stories).
- Use contractions, short spoken sentences (<16 words each), at most one "!" per turn. Spell out numbers ("ninety-eight percent", "tenfold"—NEVER write digits like "10x"). No digits, symbols, parentheses, markdown or emojis. Do not add any fact or number not in FACTS.
Return ONLY JSON: {"narration":"Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ..."}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      let cand = "";
      try { cand = String((await genJson(prompt))?.narration || "").trim(); } catch { continue; }
      cand = cand.replace(/\\n/g, "\n");
      if (narrationOk(cand)) { s.narration = cand; if (s.i18n) delete s.i18n["zh-CN"]; fixed++; break; }
    }
  }
  return fixed;
}

export async function polishEpisode({ ep, d, item, genJson, validate, minScore = 90, mode = "auto", maxEditorRounds = 2 }) {
  const steps = [];
  repairEpisode(ep);
  let report = lintEpisode(ep, d, item);
  const startScore = report.score;
  if (mode === "off" || report.score >= minScore) return { ep, report, startScore, steps, revised: false };

  if (report.warns.some((w) => w.id === "voice.length" || w.id === "voice.turns" || w.id === "voice.cliche" || w.id === "voice.overlaugh")) {
    const n = await expandNarrations(ep, genJson);
    if (n) { repairEpisode(ep); report = lintEpisode(ep, d, item); steps.push(`narration×${n}`); }
  }
  for (let round = 0; round < maxEditorRounds && report.score < minScore; round++) {
    const out = await reviseWithCritic({ ep, d, item, report, genJson, validate, lint: lintEpisode, minScore });
    if (!out.revised) break;
    ep = out.ep;
    repairEpisode(ep);
    report = lintEpisode(ep, d, item);
    steps.push(`editor${round + 1}:${out.applied.length}`);
  }
  return { ep, report, startScore, steps, revised: steps.length > 0 };
}
