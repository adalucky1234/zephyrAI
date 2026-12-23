// Quality loop for one generated episode: deterministic repairs → narration expansion → editor rounds, until the lint score reaches the target.
import { lintEpisode } from "./quality.mjs";
import { repairEpisode } from "./repair.mjs";
import { reviseWithCritic } from "./critic.mjs";

const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause)>/gi;
const wc = (s) => String(s || "").replace(VOCAL_TAG_RE, " ").trim().split(/\s+/).filter(Boolean).length;
const speakers = (n) => String(n || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => (l.match(/^(Ava|Brian)\s*:/i) || [])[1]?.toLowerCase()).join();
const narrationOk = (n) => {
  const norm = String(n || "").replace(/([^\n])\s+(?=(?:Ava|Brian)\s*[:：])/gi, "$1\n");
  const sp = speakers(norm);
  const w = wc(norm.replace(/^(Ava|Brian)\s*:/gim, ""));
  return (sp === "ava,brian,ava" || sp === "ava,brian,ava,brian") && w >= 60 && w <= 130;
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
    const prompt = `Rewrite one chapter of a two-host frontier podcast:
- Ava = Sharp Pop-Culture & Reality-Check Queen (razor-witted, grounded in real life, playfully roasts Silicon Valley/Mars hype with vivid everyday metaphors).
- Brian = First-Principles Mars Geek (obsessed with physics limits, orders of magnitude, rockets, and scaling bottlenecks).
Headline: ${ep.headline}
Chapter ${i + 1}: ${s.title || ""}
FACTS YOU MAY USE (nothing else):
${sceneFacts(ep, i)}

CURRENT NARRATION (too short/long or wrong shape):
${s.narration || ""}

Write 4 unscripted-sounding, coffee-table conversational turns in strict newline order: Ava, Brian, Ava, Brian. Total 80-115 spoken words (each turn 16-30 words). ZERO textbook/newsreader phrasing: start with natural spoken reactions ("Wait, hold on...", "Okay, hear me out--", "Honestly?"), include 2-3 inline vocal tags (<chuckle>, <laugh>, <sigh>, <short pause>), use contractions, short sentences (<16 words each), at most one "!" per turn. Spell out numbers and scaling words ("ninety-eight percent", "tenfold"—NEVER write digits like "10x"). No digits, symbols, parentheses, markdown or emojis. Do not add any fact or number that is not in the FACTS.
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

  if (report.warns.some((w) => w.id === "voice.length" || w.id === "voice.turns")) {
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
