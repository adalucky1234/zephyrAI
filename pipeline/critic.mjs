// LLM "editor" pass: judges whether an episode conveys the source's real ideas and patches text-only fields.
// Dependency-injected (genJson / validate / lint) so it can be unit-tested without network access.
import { loadSkillSection, MINOR } from "./quality.mjs";

const ALLOWED = [
  /^headline$/,
  /^scenes\.[012]\.(title|hook|narration)$/,
  /^scenes\.0\.nodes\.\d+\.(label|plainName|plain|intuition|deep|mechanism|constraint|badge)$/,
  /^scenes\.0\.edges\.\d+\.(label|effect)$/,
  /^scenes\.0\.explain\.(oneLine|analogy|flowSummary|whyCare)$/,
  /^scenes\.0\.explain\.flowPhases\.\d+\.(title|detail)$/,
  /^scenes\.0\.glossary\.\d+\.def$/,
  /^scenes\.1\.caveat$/,
  /^scenes\.1\.verdict\.(headline|why|level|stage)$/,
  /^scenes\.1\.claimCheck\.(claim|shown|missing)$/,
  /^scenes\.1\.watch\.(up|down)$/,
  /^scenes\.2\.directions\.\d+\.diffExplainer$/,
  /^scenes\.2\.directions\.\d+\.(oldWay|newWay)\.(headline|friction|delta)$/,
  /^scenes\.2\.directions\.\d+\.(oldWay|newWay)\.steps\.\d$/,
  /^scenes\.2\.directions\.\d+\.blueprint\.(move|metric|guardrail)$/,
  /^faq\.\d+\.(q|a)$/,
];
const LEVELS = new Set(["solid", "promising", "early", "shaky"]);

export function applyPatch(ep, patch, { maxEdits = 28 } = {}) {
  const out = JSON.parse(JSON.stringify(ep));
  const applied = [];
  // glossary edits: "glossary-" removes terms by name, "glossary+" adds {term, def, aka?} entries (≤28 total)
  const sys = out.scenes?.[0];
  if (sys && patch && (Array.isArray(patch["glossary-"]) || Array.isArray(patch["glossary+"]))) {
    sys.glossary = Array.isArray(sys.glossary) ? sys.glossary : [];
    const drop = new Set((patch["glossary-"] || []).map((t) => String(t).trim().toLowerCase()));
    if (drop.size) { sys.glossary = sys.glossary.filter((g) => !drop.has(String(g.term).toLowerCase())); applied.push("glossary-"); }
    for (const g of (patch["glossary+"] || []).slice(0, 14)) {
      const term = String(g?.term || "").trim(), def = String(g?.def || "").trim();
      if (term.length < 3 || term.length > 60 || def.length < 12 || def.length > 260) continue;
      if (sys.glossary.some((x) => String(x.term).toLowerCase() === term.toLowerCase())) continue;
      const aka = Array.isArray(g.aka) ? g.aka.map((a) => String(a).trim()).filter((a) => a && a.length < 50).slice(0, 4) : [];
      sys.glossary.unshift({ term, def, ...(aka.length ? { aka } : {}) });
      applied.push(`glossary+${term}`);
    }
    sys.glossary = sys.glossary.slice(0, 28);
  }
  for (const [path, val] of Object.entries(patch || {}).slice(0, maxEdits)) {
    if (!ALLOWED.some((re) => re.test(path))) continue;
    const keys = path.split(".");
    let cur = out;
    for (const k of keys.slice(0, -1)) cur = cur?.[k];
    const last = keys[keys.length - 1];
    if (cur == null || !(last in cur)) continue;
    if (path.endsWith("verdict.stage")) {
      const n = Number(val);
      if (Number.isInteger(n) && n >= 0 && n <= 3) { cur[last] = n; applied.push(path); }
      continue;
    }
    if (typeof val !== "string" || typeof cur[last] !== "string") continue;
    const v = val.trim();
    const cap = path.endsWith("narration") ? 900 : path === "headline" ? 58 : 620;
    if (!v || v.length > cap) continue;
    if (path.endsWith("verdict.level") && !LEVELS.has(v)) continue;
    if (path.endsWith(".effect") && !["flow", "inhibit", "fault"].includes(v)) continue;
    cur[last] = v;
    if (path.endsWith("narration")) { const sc = out.scenes[Number(keys[1])]; if (sc?.i18n) delete sc.i18n["zh-CN"]; }
    applied.push(path);
  }
  return { ep: out, applied };
}

export async function buildCriticPrompt(ep, item, report, minScore = 90) {
  const slim = JSON.parse(JSON.stringify(ep));
  delete slim.sourceIndex;
  for (const s of slim.scenes || []) { delete s.i18n; delete s.audio; delete s.stress; }
  const rubric = [
    ["system-map-quality", "Review rubric"], ["hype-check-quality", "Review rubric"],
    ["what-it-means-quality", "Review rubric"], ["explanation-quality", "Review rubric"], ["glossary-quality", "Review rubric"],
  ];
  let rub = "";
  for (const [skill, h] of rubric) rub += `\n[${skill}]\n${await loadSkillSection(skill, h)}\n`;
  const sysAvoid = await loadSkillSection("system-map-quality", "Anti-patterns (seen on this site)");
  return `You are the editor-in-chief of zephyrbrief. Audit ONE finished briefing against its SOURCE and fix what is weak.

SOURCE (the only ground truth; sourceName: ${item?.sourceName || "n/a"}):
Title: ${item?.title || ""}
Text: ${String(item?.text || "").slice(0, 3500)}

EPISODE JSON (audio/translations removed):
${JSON.stringify(slim)}

AUTOMATED LINT FINDINGS. GOAL: after your patch the lint score must be >= ${minScore} (errors cost 12 points, MAJOR warnings 3, minor 1). Fix every ERROR first, then every MAJOR warning, then cheap minor ones:
${[...report.errors.map((e) => `ERROR [${e.id}] ${e.msg}`), ...report.warns.filter((w) => !MINOR.has(w.id)).map((w) => `MAJOR [${w.id}] ${w.msg}`), ...report.warns.filter((w) => MINOR.has(w.id)).map((w) => `minor [${w.id}] ${w.msg}`)].slice(0, 45).join("\n") || "none"}
Hints: "map.no-limits" = set the effect of 1-2 edges that represent a limit/gate/failure to "inhibit" or "fault" (path scenes.0.edges.N.effect) and make their labels say what is limited; "exp.deep-thin" = rewrite that node's deep to 3-5 expert sentences (>=40 words); "voice.length" = rewrite narration to 80-115 words in 4 turns (Ava/Brian/Ava/Brian); "gloss.box-empty" / "gloss.box-thin" / "gloss.phase-empty" / "gloss.phase-thin" / "gloss.missing-concept" / "gloss.crux-gap" = ADD terms that appear verbatim inside those specific empty/thin node 'deep'/'mechanism' texts or phase 'detail' texts using top-level patch key "glossary+": [{"term":"transporter-mediated process","def":"<=30 words, plain English, in this article's sense","aka":["optional variants"]}] so every box Expert view and every phase card renders >= 2 highlights; "gloss.duplicate"/"gloss.generic" = remove with "glossary-": ["agent"].

RUBRICS (score each dimension 0-5):
${rub}
KNOWN ANTI-PATTERNS:
${sysAvoid}

JOB
1. Does the System Map let a reader rebuild the source's key ideas? List key facts the episode MISSES and any statement/number NOT supported by the source.
2. Check Hype Check calibration (level/stage vs evidence type) and What It Means honesty/safety.
3. Return ONLY valid JSON:
{"scores":{"fidelity":0,"causality":0,"crux":0,"plain":0,"expert":0,"calibration":0,"actionability":0,"glossary":0},"missing_ideas":["..."],"invented":["..."],"patch":{"scenes.0.nodes.2.plain":"new text", "scenes.0.explain.flowPhases.1.detail":"new text", "glossary+":[{"term":"...","def":"..."}], "glossary-":["..."]}}

PATCH RULES
- Text-only edits as dotted paths into the episode JSON (arrays by index). Allowed: headline; scenes.N.title/hook/narration; node label/plainName/plain/intuition/deep/mechanism/constraint/badge; edge label; explain.oneLine/analogy/flowSummary/whyCare; flowPhases title/detail; glossary def; Hype Check verdict.headline/why/level/stage, claimCheck, watch, caveat; What It Means headline/friction/delta/steps/diffExplainer/blueprint move/metric/guardrail; faq q/a.
- Max 24 edits. Prefer the smallest edits that fix real problems. Keep every length limit from the original schema (labels ≤22 chars, edge labels ≤18, plain ≤24 words, narration = 4 turns "Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ..." of 80-115 words, spoken style, no digits/symbols).
- NEVER add facts, numbers or names that are not in the source. If something cannot be supported, soften or remove it.
- Do not change node ids, flow, layers, effects, counts or flowPhases.nodeIds.
- Allowed structural tweak: scenes.0.edges.N.effect may be changed to flow|inhibit|fault.
- If the briefing is already good, return an empty patch.`;
}

// returns { ep, revised, report, before, applied, critic } — never throws, never returns something worse than the input.
export async function reviseWithCritic({ ep, d, item, report, genJson, validate, lint, minScore = 90 }) {
  try {
    const prompt = await buildCriticPrompt(ep, item, report, minScore);
    const critic = await genJson(prompt);
    const { ep: patched, applied } = applyPatch(ep, critic?.patch);
    if (!applied.length) return { ep, revised: false, report, before: report.score, applied, critic };
    validate(patched, d);
    const after = lint(patched, d, item);
    const better = after.errors.length <= report.errors.length && after.score >= report.score;
    return better
      ? { ep: patched, revised: true, report: after, before: report.score, applied, critic }
      : { ep, revised: false, report, before: report.score, applied: [], critic, rejected: { score: after.score, errors: after.errors.length } };
  } catch (e) {
    return { ep, revised: false, report, before: report.score, applied: [], error: String(e.message || e).slice(0, 160) };
  }
}
