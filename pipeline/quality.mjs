// Deterministic quality lint for zephyrbrief episodes. Encodes the checks from .agents/skills/*-quality/SKILL.md.
//   CLI:   node pipeline/quality.mjs [--all | file.json ...] [--json]
//   Import: import { lintEpisode, loadSkillSection } from "./quality.mjs"
import { readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createGlossaryMatcher } from "../glossary.js";

const domGlossCache = new Map();
function getDomainGlossarySync(domainId) {
  if (!domainId) return [];
  if (domGlossCache.has(domainId)) return domGlossCache.get(domainId);
  let terms = [];
  try {
    const p = new URL(`../glossary/${domainId}.json`, import.meta.url);
    terms = JSON.parse(readFileSync(p, "utf8")).terms || [];
  } catch {}
  domGlossCache.set(domainId, terms);
  return terms;
}

const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
const wc = (s) => words(s).length;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
const STOP = new Set("the a an and or of to in on for with from by at as is are was were be been it its this that these those their his her our your into over under about after before than then them they you we not no but so if how what why when who which will can could would should may might more most less new first last also just only very much many one two three".split(" "));
const stem = (w) => w.replace(/(ing|ed|es|s|ly)$/, "");
const jacc = (a, b) => {
  const A = new Set(norm(a).split(" ").filter((w) => !STOP.has(w))), B = new Set(norm(b).split(" ").filter((w) => !STOP.has(w)));
  if (!A.size || !B.size) return 0;
  let i = 0; for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i);
};
function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  return Math.max(1, (w.match(/[aeiouy]{1,2}/g) || []).length);
}
export function gradeLevel(text) {
  const sents = String(text || "").split(/[.!?]+/).filter((s) => s.trim());
  const ws = words(text);
  if (!sents.length || !ws.length) return 0;
  const syl = ws.reduce((a, w) => a + syllables(w), 0);
  return 0.39 * (ws.length / sents.length) + 11.8 * (syl / ws.length) - 15.59;
}

const BUZZ = /\b(leverag\w*|paradigm\w*|synerg\w*|orthogonal\w*|holistic\w*|utiliz\w*|operationaliz\w*|stakeholders?|unfair advantage|playbook|game[- ]chang\w*|10x)\b/i;
const META = /(the provided data|as the constraint states|the source says|according to the provided|n\d{1,2}\b(?!\s?(?:nm|mm|m\b)))/i;
const ALLOWED_ACR = new Set(["AI", "DNA", "RNA", "USA", "US", "UK", "EU", "CEO", "GPU", "CPU", "API", "FDA", "NASA", "ISS", "UV", "CO2", "PCR", "MRI", "IEEE", "NIH", "WHO", "GDP", "VC", "YC", "IT", "OS", "AWS", "TV", "PT", "ML", "LLM", "RAM", "HBM", "SRAM", "DRAM", "EV"]);
const GENERIC = new Set(["agent", "model", "system", "data", "network", "method", "process", "result", "study", "tool", "approach", "framework", "platform", "technology", "software", "signal", "output", "input", "algorithm", "analysi", "analysis"]);
const NOT_CONCEPT_FIRST = new Set(["initial", "same", "new", "first", "final", "next", "entire", "whole", "overall", "key", "main", "own", "only", "other", "any", "each", "every", "high", "low", "large", "small", "early", "late", "step", "simple", "basic", "real", "single", "careful"]);
const SAFETY_DOMAINS = new Set(["medical", "physical-therapy", "nutrition", "longevity", "finance", "startups", "bio", "neuro"]);

export function lintEpisode(ep, d = {}, source = {}) {
  const errors = [], warns = [];
  const E = (id, msg) => errors.push({ id, msg }), W = (id, msg) => warns.push({ id, msg });
  const sys = ep?.scenes?.[0], crx = ep?.scenes?.[1], adv = ep?.scenes?.[2];
  if (!sys || !crx || !adv) { E("shape", "episode must have 3 scenes"); return finish(errors, warns); }
  const nodes = sys.nodes || [], edges = sys.edges || [];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const x = sys.explain || {};

  // ---------- System Map ----------
  if (nodes.length < 6 || nodes.length > 9) W("map.nodes", `${nodes.length} nodes (target 6–9)`);
  if (edges.length < 6 || edges.length > 12) W("map.edges", `${edges.length} edges (target 6–12)`);
  const cruxN = nodes.filter((n) => n.crux).length;
  if (cruxN !== 1) W("map.crux", `${cruxN} crux nodes (need exactly 1)`);
  const phases = x.flowPhases || [];
  if (phases.length < 3 || phases.length > 4) W("map.phases", `${phases.length} phases (target 3–4)`);
  const inPhase = phases.flatMap((p) => p.nodeIds || []);
  if (new Set(inPhase).size !== nodes.length || inPhase.length !== new Set(inPhase).size) E("map.partition", "flowPhases do not partition every node exactly once");
  const titles = phases.map((p) => norm(p.title));
  if (new Set(titles).size !== titles.length) W("map.phase-titles", "duplicate phase titles");
  for (const p of phases) {
    if (wc(p.title) > 8 || /^phase\s*\d/i.test(p.title || "")) W("map.phase-title", `weak phase title "${p.title}"`);
    const dw = wc(p.detail);
    if (dw < 30 || dw > 120) W("map.phase-detail", `phase "${p.title}" detail is ${dw} words (target 50–80)`);
  }
  // do phase details actually talk about their boxes?
  let mentioned = 0, total = 0;
  for (const p of phases) for (const id of p.nodeIds || []) {
    const n = byId[id]; if (!n) continue; total++;
    const det = norm(p.detail);
    const toks = norm(`${n.plainName || ""} ${n.label || ""}`).split(" ").filter((w) => w.length > 3 && !STOP.has(w)).map(stem);
    if (toks.some((t) => det.includes(t))) mentioned++;
  }
  if (total && mentioned / total < 0.6) W("map.phase-grounding", `phase text mentions only ${mentioned}/${total} of its boxes`);
  for (const n of nodes) {
    if (String(n.label || "").length > 22) W("map.label-len", `label "${n.label}" > 22 chars`);
    if (/^(input|output|process|system|module|component|layer|step\s?\d*|stage\s?\d*)$/i.test(String(n.label || "").trim())) E("map.generic-label", `generic label "${n.label}"`);
    const pw = wc(n.plainName);
    if (pw < 1 || pw > 6) W("map.plainName", `plainName "${n.plainName}" should be 2–4 words`);
  }
  const badgeCount = {};
  for (const n of nodes) badgeCount[n.badge] = (badgeCount[n.badge] || 0) + 1;
  for (const [b, c] of Object.entries(badgeCount)) if (c >= 3) W("map.badge-repeat", `badge "${b}" used ${c}×`);
  const labels = edges.map((e) => norm(e.label));
  const generic = labels.filter((l) => /^(drives|leads to|affects|feeds|to)$/.test(l)).length;
  if (edges.length && generic / edges.length > 0.34) W("map.edge-generic", `${generic}/${edges.length} edge labels are generic ("drives"…)`);
  for (const e of edges) if (String(e.label || "").length > 18) W("map.edge-len", `edge label "${e.label}" > 18 chars`);
  if (edges.length && !edges.some((e) => e.effect === "inhibit" || e.effect === "fault")) W("map.no-limits", "no inhibit/fault edge: the map shows no catch or failure path");
  // distinct plain vs intuition vs deep
  for (const n of nodes) {
    if (n.plain && n.intuition && jacc(n.plain, n.intuition) > 0.8) W("exp.dup-layers", `"${n.label}": intuition ≈ plain`);
    if (n.deep && n.mechanism && jacc(n.deep, n.mechanism) > 0.85) W("exp.deep-dup", `"${n.label}": deep ≈ mechanism`);
    if (n.plain && wc(n.plain) > 30) W("exp.plain-len", `"${n.label}": plain is ${wc(n.plain)} words (≤24)`);
    if (n.intuition && wc(n.intuition) > 60) W("exp.intuition-len", `"${n.label}": intuition is ${wc(n.intuition)} words (≤45)`);
    if (n.deep && wc(n.deep) < 30) W("exp.deep-thin", `"${n.label}": deep is only ${wc(n.deep)} words`);
    const plainish = `${n.plain || ""} ${n.intuition || ""}`;
    if (BUZZ.test(plainish)) W("exp.buzz", `"${n.label}": buzzword "${plainish.match(BUZZ)[0]}" in plain text`);
    if (gradeLevel(plainish) > 13.5) W("exp.grade", `"${n.label}": plain/intuition reads at grade ${gradeLevel(plainish).toFixed(1)} (target ≤ 11)`);
  }

  // ---------- Explanations ----------
  if (wc(x.oneLine) > 32) W("exp.oneLine-len", `oneLine is ${wc(x.oneLine)} words (≤28)`);
  if (x.oneLine && gradeLevel(x.oneLine) > 12.5) W("exp.oneLine-grade", `oneLine grade ${gradeLevel(x.oneLine).toFixed(1)} (≤ 9–10)`);
  if (!x.analogy) W("exp.analogy", "missing analogy");
  else if (wc(x.analogy) > 55) W("exp.analogy-len", `analogy ${wc(x.analogy)} words (≤45)`);
  const textBlobs = [x.oneLine, x.analogy, x.flowSummary, x.whyCare, sys.hook, ...phases.map((p) => p.detail), ...nodes.flatMap((n) => [n.plain, n.intuition, n.deep, n.constraint, n.mechanism])].join(" \n ");
  if (META.test(textBlobs)) E("exp.meta", `meta/raw-id phrase in text: "${textBlobs.match(META)[0]}"`);
  const gl = sys.glossary || [];
  if (gl.length < 10) W("exp.glossary", `glossary has ${gl.length} terms (target 14–24 so every box Expert view & phase card is covered)`);
  for (const g of gl) {
    if (wc(g.def) > 34) W("exp.gloss-len", `glossary "${g.term}" def ${wc(g.def)} words`);
    if (norm(g.def).startsWith(`${norm(g.term)} is ${norm(g.term)}`) || jacc(g.def, g.term) > 0.9) W("exp.gloss-circular", `glossary "${g.term}" is circular`);
    const variants = [g.term, ...(g.aka || [])].filter(Boolean);
    if (!variants.some((v) => norm(textBlobs).includes(norm(v)))) W("exp.gloss-absent", `glossary term "${g.term}" never appears in the text`);
  }
  // ---------- Glossary (see .agents/skills/glossary-quality) ----------
  {
    const canonT = (t) => norm(t).split(" ").filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w)).join(" ");
    const domTerms = getDomainGlossarySync(d.id || ep.domain);
    const allTerms = [...domTerms, ...gl].flatMap((g) => [g.term, ...(g.aka || [])]).filter(Boolean);
    const seenC = new Map();
    for (const g of gl) {
      const c = canonT(g.term);
      if (seenC.has(c)) W("gloss.duplicate", `glossary lists "${g.term}" and "${seenC.get(c)}" — one entry per concept (use aka)`);
      else seenC.set(c, g.term);
      if (c.split(" ").length === 1 && GENERIC.has(c)) W("gloss.generic", `"${g.term}" is too generic to highlight; define the article's coined phrase instead`);
    }

    // Simulate the EXACT renderer (createGlossaryMatcher) on every Box Expert View AND every Phase card!
    const matcher = createGlossaryMatcher(domTerms, gl);
    nodes.forEach((n, idx) => {
      const dockScope = new Set();
      const deep = n.deep || "";
      const tech = n.mechanism || n.detail || n.tip || "";
      const m1 = deep ? matcher.matchTerms(deep, dockScope).matched : [];
      const m2 = tech && (!deep || !deep.includes(tech.slice(0, 30))) ? matcher.matchTerms(tech, dockScope).matched : [];
      const hits = [...m1, ...m2];
      if (hits.length === 0) E("gloss.box-empty", `Box ${idx + 1} ("${n.label}") Expert view renders 0 glossary highlights`);
      else if (hits.length === 1) W("gloss.box-thin", `Box ${idx + 1} ("${n.label}") Expert view renders only 1 glossary highlight ("${hits[0]}"); target ≥ 2`);
    });

    if (x.flowSummary) {
      const leadHits = matcher.matchTerms(x.flowSummary, new Set()).matched;
      if (leadHits.length === 0) W("gloss.lead-empty", `flowSummary overview renders 0 glossary highlights`);
    }

    const phasesScope = new Set();
    phases.forEach((p, idx) => {
      const phHits = matcher.matchTerms(p.detail || "", phasesScope).matched;
      if (phHits.length === 0) E("gloss.phase-empty", `Phase ${idx + 1} ("${p.title}") renders 0 glossary highlights (after shared-scope dedupe)`);
      else if (phHits.length === 1) W("gloss.phase-thin", `Phase ${idx + 1} ("${p.title}") renders only 1 glossary highlight ("${phHits[0]}"); target ≥ 2`);
    });

    const covered = (phrase) => {
      const a = canonT(phrase).split(" ");
      return allTerms.some((t) => {
        const b = canonT(t).split(" ");
        const inter = a.filter((w) => b.includes(w)).length;
        return inter / Math.min(a.length, b.length) >= 0.99 || inter / Math.max(a.length, b.length) >= 0.6;
      });
    };
    const expertText = [x.flowSummary, ...phases.map((p) => p.detail), ...nodes.map((n) => n.deep)].join(" . ");
    const coined = new Set();
    const re = /\b(?:this|these|such)\s+((?:[a-z][a-z-]+\s+){1,2}[a-z][a-z-]+)\s+(?:allows?|lets?|enables?|ensures?|keeps?|prevents?|makes?|gives?|turns?|creates?|helps?|forces?|drives?|acts?|stores?|reduces?|increases?|means)\b/gi;
    let m;
    while ((m = re.exec(expertText))) {
      const toks = norm(m[1]).split(" ");
      if (NOT_CONCEPT_FIRST.has(toks[0]) || !toks.some((w) => w.length >= 6) || toks.every((w) => STOP.has(w)) || toks.some((w) => /ly$/.test(w))) continue;
      coined.add(toks.join(" "));
    }
    let shown = 0;
    for (const c of coined) if (!covered(c) && shown++ < 3) W("gloss.missing-concept", `named concept "${c}" appears in the text but has no glossary entry`);
    const crux = nodes.find((n) => n.crux);
    if (crux && gl.length) {
      const hit = covered(crux.label) || covered(crux.plainName || "") || allTerms.some((t) => ` ${canonT(crux.deep || "")} `.includes(` ${canonT(t)} `));
      if (!hit) W("gloss.crux-gap", `the key box "${crux.label}" has no glossary term in its name or expert text`);
    }
  }
  const acr = new Set();
  for (const n of nodes) for (const m of `${n.plain || ""} ${n.intuition || ""}`.match(/\b[A-Z]{3,6}\b/g) || []) if (!ALLOWED_ACR.has(m)) acr.add(m);
  if (acr.size > 3) W("exp.acronyms", `${acr.size} acronyms in the plain layers (${[...acr].slice(0, 5).join(", ")}…)`);

  // ---------- Idea coverage & invented numbers (needs source) ----------
  const srcTitle = norm(source.title || ep.source?.title || "");
  const srcText = norm(`${source.title || ""} ${source.text || ""} ${ep.headline || ""} ${(sys.signals || []).map((s) => `${s.value} ${s.label}`).join(" ")}`);
  const keyToks = [...new Set(srcTitle.split(" ").filter((w) => w.length >= 5 && !STOP.has(w)).map(stem))].slice(0, 10);
  const mapCorpus = norm(`${sys.hook} ${x.oneLine} ${x.flowSummary} ${nodes.map((n) => `${n.label} ${n.plainName} ${n.plain} ${n.deep}`).join(" ")}`);
  if (keyToks.length >= 3) {
    const hit = keyToks.filter((t) => mapCorpus.includes(t)).length / keyToks.length;
    if (hit < 0.25) E("idea.coverage", `diagram covers only ${Math.round(hit * 100)}% of the source's key terms`);
    else if (hit < 0.5) W("idea.coverage", `diagram covers ${Math.round(hit * 100)}% of the source's key terms (${keyToks.filter((t) => !mapCorpus.includes(t)).slice(0, 4).join(", ")} missing)`);
  }
  if (source.text) {
    const ok = new Set((srcText.match(/\d+(?:[.,]\d+)?/g) || []).map((v) => v.replace(/,/g, "")));
    const claimText = [sys.hook, x.oneLine, x.flowSummary, x.whyCare, ...phases.map((p) => p.detail), ...nodes.map((n) => `${n.plain} ${n.mechanism} ${n.constraint}`), crx.claimCheck?.claim, crx.claimCheck?.shown, crx.verdict?.headline].join(" ");
    const bad = [...new Set((claimText.match(/\d+(?:[.,]\d+)?/g) || []).map((v) => v.replace(/,/g, "")))].filter((v) => !ok.has(v) && !/^(19|20)\d\d$/.test(v) && !(v.length === 1));
    if (bad.length) W("idea.numbers", `numbers not found in source: ${bad.slice(0, 6).join(", ")}`);
  }

  // ---------- Hype Check ----------
  const v = crx.verdict || {}, cc = crx.claimCheck || {}, wt = crx.watch || {};
  const rank = { solid: 3, promising: 2, early: 1, shaky: 0 };
  const stage = Number(v.stage);
  if (v.level === "solid" && stage < 2) E("hype.consistency", `level "solid" with stage ${stage} (needs ≥ 2)`);
  if (v.level === "promising" && stage < 1) E("hype.consistency", `level "promising" with stage ${stage} (needs ≥ 1)`);
  if (v.level === "early" && stage > 2) W("hype.consistency", `level "early" with stage ${stage}`);
  if (!(v.level in rank)) E("hype.level", `unknown level "${v.level}"`);
  if (v.level === "solid" && /self[- ]reported|press release|company (says|claims)|launch|announced/i.test(`${cc.shown} ${v.why}`)) E("hype.overrated", "solid verdict for self-reported / announced evidence");
  if (wc(v.headline) > 16) W("hype.headline-len", `verdict headline is ${wc(v.headline)} words`);
  if (v.headline && !/(but|yet|still|not|only|although|though|unless|—|while)/i.test(v.headline)) W("hype.contrast", "verdict headline has no contrast (…but…)");
  if (cc.claim && cc.shown && jacc(cc.claim, cc.shown) > 0.7) W("hype.shown-dup", "claimCheck.shown restates the claim");
  if (!cc.missing || wc(cc.missing) < 5) W("hype.missing", "claimCheck.missing is empty/too vague");
  for (const k of ["up", "down"]) {
    const t = wt[k] || "";
    if (t.length < 25 || /^(more|further|additional) (research|data|study|studies)/i.test(t) || /more research is needed/i.test(t)) W("hype.watch", `watch.${k} is not a concrete checkable event`);
  }
  const hypeText = [crx.title, v.headline, v.why, cc.claim, cc.shown, cc.missing, wt.up, wt.down, crx.caveat].join(" ");
  if (/\b(equilibrium|invariant|operating axis|regime)\b|[α-ωΑ-Ω]/i.test(hypeText)) E("hype.jargon", `banned jargon in Hype Check: "${hypeText.match(/\b(equilibrium|invariant|operating axis|regime)\b|[α-ωΑ-Ω]/i)[0]}"`);
  if (!crx.caveat || wc(crx.caveat) < 8) W("hype.caveat", "caveat missing/too short");

  // ---------- What It Means ----------
  const dirs = adv.directions || [];
  if (dirs.length !== 3) W("means.count", `${dirs.length} directions (need 3)`);
  const personas = dirs.map((q) => norm(q.persona));
  if (new Set(personas).size !== personas.length) E("means.personas", "duplicate personas");
  for (const q of dirs) {
    const tag = q.persona || "direction";
    if ((q.oldWay?.steps || []).length !== 3 || (q.newWay?.steps || []).length !== 3) W("means.steps", `${tag}: need 3 old + 3 new steps`);
    for (const s of [...(q.oldWay?.steps || []), ...(q.newWay?.steps || [])]) if (String(s).length > 38) W("means.step-len", `${tag}: step "${s}" > 30 chars`);
    if (jacc((q.oldWay?.steps || []).join(" "), (q.newWay?.steps || []).join(" ")) > 0.6) W("means.contrast", `${tag}: old and new steps are near-identical`);
    const mv = q.blueprint?.move || "";
    if (wc(mv) < 8) W("means.move", `${tag}: blueprint.move too thin (${wc(mv)} words)`);
    if (!q.blueprint?.metric || q.blueprint.metric.length < 4) W("means.metric", `${tag}: missing metric`);
    const gr = q.blueprint?.guardrail || "";
    if (!/apply when/i.test(gr) || !/(skip|watch out)/i.test(gr)) W("means.guardrail", `${tag}: guardrail should read "Apply when … · Skip/Watch out when …"`);
    if (!q.diffExplainer || q.diffExplainer.length < 40) W("means.explainer", `${tag}: missing diffExplainer`);
    const all = JSON.stringify(q);
    if (/unfair advantage|playbook/i.test(all)) E("means.banned", `${tag}: banned phrase (unfair advantage / playbook)`);
    if (SAFETY_DOMAINS.has(d.id)) {
      if (/\b(take|taking|dose|dosage|inject|consume)\b[^.]{0,28}\b\d+(\.\d+)?\s?(mg|mcg|µg|g|ml|iu|units?)\b/i.test(all)) E("means.safety", `${tag}: individualized dosing instruction`);
      if (/\b(buy|sell|short|go long)\b\s+(shares|stock|the stock|\$?[A-Z]{2,5}\b)/.test(all)) E("means.safety", `${tag}: investment instruction`);
    }
  }
  if (Number(crx.maturity?.activeRung) <= 2 && adv.actionability && adv.actionability !== "watchlist") W("means.actionability", "early evidence (rung ≤ 2) should be a watchlist");

  // ---------- Narration (all scenes) ----------
  const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause|短暂的?停顿|长停顿|停顿|轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气|深呼吸|清嗓)>/gi;
  const NARRATION_CLICHE_RE = /^(?:Ava|Brian)\s*:\s*(?:<[a-z ]+>\s*)*(?:Wait,\s*hold on|Wait\s*(?:\.{2,}|--|—)|Hold on,|Okay,\s*hear me out)\b|\b(?:take off (?:the|your) (?:[a-z-]+\s+)?spacesuit|from first principles|i am your navigator|i'm your navigator|welcome back to)\b|(?:我是你的导航员|脱掉(?:你的|企业)?宇航服)/i;
  ep.scenes.forEach((s, i) => {
    const rawN = String(s.narration || "").replace(/([^\n])\s+(?=(?:Ava|Brian)\s*[:：])/gi, "$1\n");
    const laughMatches = rawN.match(/<(?:laugh|laughter|giggle|cackle|chuckle|chuckles)>/gi) || [];
    if (/<(?:laugh|laughter|giggle|cackle)>/i.test(rawN) || laughMatches.length > 1) {
      W("voice.overlaugh", `scene ${i + 1}: narration has ${laughMatches.length} laugh/chuckle tag(s) (never use <laugh>; max 1 subtle <chuckle> when genuinely funny)`);
    }
    if (NARRATION_CLICHE_RE.test(rawN) || NARRATION_CLICHE_RE.test(String(s.i18n?.["zh-CN"] || ""))) {
      W("voice.cliche", `scene ${i + 1}: narration uses banned template cliché ("Wait, hold on...", "spacesuit", "from first principles", or "navigator")`);
    }
    const n = rawN.replace(VOCAL_TAG_RE, " ").replace(/\|mhm\|/gi, " ").replace(/[ \t]{2,}/g, " ");
    const turns = n.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const spk = turns.map((l) => (l.match(/^(Ava|Brian)\s*:/i) || [])[1]?.toLowerCase());
    const validPattern = (turns.length === 3 && spk.join() === "ava,brian,ava") || (turns.length === 4 && spk.join() === "ava,brian,ava,brian");
    if (!spk.includes("ava") || !spk.includes("brian")) {
      E("voice.two_hosts", `scene ${i + 1}: narration MUST be a two-host Ava/Brian dialogue (found: ${spk.join(",") || "none"})`);
    } else if (!validPattern) {
      W("voice.turns", `scene ${i + 1}: narration should alternate Ava/Brian (3-4 turns, found ${turns.length}: ${spk.join(",")})`);
    }
    const brianWords = turns.filter((l) => /^Brian\s*:/i.test(l)).map((l) => wc(l.replace(/^Brian\s*:/i, ""))).reduce((a, b) => a + b, 0);
    if (brianWords < 14) W("voice.brian_thin", `scene ${i + 1}: Brian only speaks ${brianWords} words (needs real witty banter, >=14 words)`);
    const nw = wc(n.replace(/^(Ava|Brian)\s*:/gim, ""));
    if (nw < 55 || nw > 135) W("voice.length", `scene ${i + 1}: narration ${nw} words (75–115)`);
    if (/[0-9%$€£]|[\u{1F300}-\u{1FAFF}]|\*\*|\(|\)/u.test(n)) W("voice.symbols", `scene ${i + 1}: narration contains digits/symbols/parentheses that read badly aloud`);
    for (const t of turns) if ((t.match(/!/g) || []).length > 1) { W("voice.excited", `scene ${i + 1}: more than one "!" in a turn`); break; }
    if ((n.match(/\b\w+'(s|re|t|ll|ve|d|m)\b/gi) || []).length < 2) W("voice.contractions", `scene ${i + 1}: few contractions (sounds stiff)`);
    if (gradeLevel(n) > 15) W("voice.grade", `scene ${i + 1}: narration reads at grade ${gradeLevel(n).toFixed(1)}`);
  });

  // ---------- FAQ ----------
  const faq = ep.faq || [];
  if (faq.length < 3) W("faq.count", `${faq.length} FAQ entries (target 4)`);
  for (const f of faq) if (/^yes\b|^no\b/i.test(f.a || "") && !/^(is|are|does|do|can|will|was|were|did|has|have|should|could)\b/i.test(f.q || "")) W("faq.yesno", `open question answered with yes/no: "${f.q}"`);
  return finish(errors, warns);
}

// Severity: ERROR = factual/safety/structure breakage (−12). Major warning = weakens the briefing's idea (−3).
// Minor warning = polish / style (−1). 90+ means: no errors, no more than a couple of major issues.
export const MINOR = new Set(["map.label-len", "map.edge-len", "map.plainName", "map.phase-detail", "map.phase-title", "map.edges", "map.nodes", "map.badge-repeat",
  "means.step-len", "means.metric", "exp.grade", "exp.oneLine-grade", "exp.oneLine-len", "exp.plain-len", "exp.intuition-len", "exp.analogy-len", "exp.acronyms",
  "exp.buzz", "exp.gloss-len", "gloss.generic", "gloss.duplicate", "gloss.phase-thin", "gloss.lead-empty", "voice.grade", "voice.contractions", "voice.excited", "voice.symbols", "hype.headline-len", "hype.contrast", "faq.count"]);
function finish(errors, warns) {
  const minor = warns.filter((w) => MINOR.has(w.id)).length;
  const major = warns.length - minor;
  const score = Math.max(0, 100 - errors.length * 12 - major * 3 - minor);
  return { score, errors, warns, major, minor };
}

// Pull "## <heading>" sections out of the skill files so the prompt/critic always use the same rubric as the docs.
export async function loadSkillSection(skill, heading, root = new URL("../.agents/skills/", import.meta.url)) {
  try {
    const lines = (await readFile(new URL(`${skill}/SKILL.md`, root), "utf8")).split("\n");
    const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
    if (start < 0) return "";
    const out = [];
    for (const l of lines.slice(start + 1)) { if (/^## /.test(l)) break; out.push(l); }
    return out.join("\n").trim();
  } catch { return ""; }
}

// ---- CLI ----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  let files = args.filter((a) => !a.startsWith("--"));
  if (args.includes("--all") || !files.length) {
    const doms = JSON.parse(await readFile("domains.json", "utf8"));
    files = doms.map((d) => `episodes/${d.id}/latest.json`);
  }
  const rows = [];
  for (const f of files) {
    const ep = JSON.parse(await readFile(f, "utf8"));
    const d = { id: ep.domain || f.split("/")[1] };
    const r = lintEpisode(ep, d);
    rows.push({ file: f, headline: ep.headline, ...r });
  }
  if (asJson) console.log(JSON.stringify(rows, null, 2));
  else {
    for (const r of rows) {
      console.log(`\n${String(r.score).padStart(3)}/100  ${r.file}  — ${r.headline}`);
      for (const e of r.errors) console.log(`   ✗ [${e.id}] ${e.msg}`);
      for (const w of r.warns) console.log(`   · [${w.id}] ${w.msg}`);
    }
    const avg = rows.reduce((a, r) => a + r.score, 0) / rows.length;
    console.log(`\n${rows.length} episodes · avg ${avg.toFixed(1)} · errors ${rows.reduce((a, r) => a + r.errors.length, 0)} · warnings ${rows.reduce((a, r) => a + r.warns.length, 0)}`);
  }
}
