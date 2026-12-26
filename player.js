// zephyrbrief scene player: Flowchart-first 3-scene interactive briefing
// (1. System & Mechanism Map -> 2. Hype Check -> 3. What It Means).
import { DOMAINS, domain, nextDomain, setActiveDomain, renderTabs } from "./domains.js?v=59";
import { LANGS, LANG_STORAGE, hasNeuralTts, langOptionsHtml as buildLangOptionsHtml, syncHeaderLangPill } from "./langs.js?v=62";
import { renderSponsorSlot, mountDigestSignup } from "./ads.js?v=64";
import { mountArticleBar } from "./social.js?v=33";
import { loadGlossary, termify, newScope, mountGlossaryTips } from "./glossary.js?v=35";
import "./auth.js?v=27";
import {
  isPinned,
  togglePin,
  getProgress,
  recordProgress,
  renderProgressBadgeHtml,
  renderHeroRingSvg,
  mountSavedDrawer,
  mountStreakChip,
} from "./reading.js?v=47";

const adoptedBoot = window.__zephyrAdoptedAudio || null;
window.__zephyrAdoptedAudio = null;
let sessionHandoff = null;
if (!adoptedBoot) {
  try {
    const raw = sessionStorage.getItem("zephyr_audio_handoff");
    if (raw) {
      sessionStorage.removeItem("zephyr_audio_handoff");
      const parsed = JSON.parse(raw);
      if (parsed && Date.now() - (parsed.ts || 0) < 45000) sessionHandoff = parsed;
    }
  } catch {}
}
let pendingAdopted = adoptedBoot;
let pendingSessionHandoff = sessionHandoff;

const spInit = new URLSearchParams(location.search);
let curDomain = DOMAINS.find((d) => d.id === (adoptedBoot?.d || spInit.get("d"))) || domain;
setActiveDomain(curDomain, "read.html");
const archInit = document.querySelector("#arch");
if (archInit) archInit.href = `archive.html?d=${curDomain.id}`;

const $ = (s) => document.querySelector(s);
const stage = $("#stage");
const isPhone = () => window.matchMedia("(max-width: 720px), (pointer: coarse)").matches;
let ep, idx = 0, playing = false, timer, timers = [], audioChoreo = null;

const el = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

// Filter out hallucinated "count-of-noun" stats, bare calendar years, journal volume/page numbers, or vague words
function isGenuineSignal(st) {
  if (!st || !st.value || !st.label) return false;
  const v = String(st.value).trim(), l = String(st.label).trim();
  if (!/\d/.test(v)) return false;
  if (/^[0-3]$/.test(v)) return false;
  if (/^(19|20)\d{2}$/.test(v) && !/deadline|target|sunset|ban|phase/i.test(l)) return false;
  if (/^\d{4}\.\d{4,5}$/.test(v)) return false;
  if (/\b(volume|issue|starting page|page number|firm name|arxiv|chapter|pillars|actors|dimensions|actions taken)\b/i.test(l)) return false;
  return true;
}

const LEGACY_TONE = { client: "input", service: "core", model: "lever", data: "outcome", external: "risk", infra: "guard" };

// Seamlessly upgrades legacy 4-scene [problem, hld, algorithm, apps] episodes into Flowchart-First 3-scene layout
function normalizeEpisode(raw) {
  if (!raw || !Array.isArray(raw.scenes)) return raw;
  const types = raw.scenes.map((s) => s.type).join(",");
  if (types === "problem,hld,algorithm,apps") {
    const [prob, hld, algo, apps] = raw.scenes;
    const signals = (prob.stats || []).filter(isGenuineSignal).slice(0, 3);
    const nodes = (hld.nodes || []).map((n, i) => ({
      ...n,
      badge: n.badge || (n.kind ? String(n.kind).toUpperCase() : "COMPONENT"),
      tone: n.tone || LEGACY_TONE[n.kind] || "core",
      crux: Boolean(n.crux || (i === Math.floor((hld.nodes.length || 1) / 2))),
      mechanism: n.mechanism || n.detail || n.tip || "Core processing stage in this workflow.",
      constraint: n.constraint || n.tradeoff || "Requires tight coordination across upstream and downstream boundaries.",
    }));
    const cruxNode = nodes.find((n) => n.crux) || nodes[0];
    const flow = hld.flow?.length ? hld.flow : nodes.map((n) => n.id);
    const cIdx = Math.max(0, flow.indexOf(cruxNode?.id));
    const stressPath = flow.slice(cIdx, Math.min(flow.length, cIdx + 3));
    const sysScene = {
      ...hld,
      type: "system",
      hook: hld.hook || prob.hook || "",
      signals,
      nodes,
      edges: (hld.edges || []).map((e) => ({ ...e, effect: e.effect || "flow" })),
      stress: hld.stress || (cruxNode ? {
        label: `What if ${cruxNode.label} hits its limit?`,
        targetNode: cruxNode.id,
        path: stressPath.length >= 2 ? stressPath : nodes.slice(0, 2).map((n) => n.id),
        outcome: "exposed",
        detail: `${cruxNode.constraint} Downstream stages (${stressPath.map((id) => nodes.find((x) => x.id === id)?.label).filter(Boolean).join(" → ")}) absorb the bottleneck.`,
      } : null),
    };
    const cruxScene = {
      ...algo,
      type: "legacy_crux",
    };
    const advScene = {
      ...apps,
      type: "legacy_advantage",
      hook: prob.bullets?.[0] || "",
    };
    return { ...raw, scenes: [sysScene, cruxScene, advScene] };
  }
  return raw;
}

const CHAPTER_LABELS = {
  system: "System Map",
  hld: "System Map",
  crux: "Hype Check",
  legacy_crux: "Mechanism & Caveat",
  algorithm: "Mechanism",
  advantage: "What It Means",
  legacy_advantage: "Real-World Leverage",
  apps: "Real-World Leverage",
  problem: "Context",
};

const ACTION_BADGES = {
  protocol: { cls: "act-protocol", text: "Ready to act on today" },
  engineering: { cls: "act-eng", text: "Worth a pilot or prototype" },
  watchlist: { cls: "act-watch", text: "Too early — just watch" },
};

function nodeHtml(n, i, stepNo) {
  const tone = n.tone || LEGACY_TONE[n.kind] || "core";
  return `<div class="node t-${esc(tone)}${n.crux ? " is-crux" : ""}" data-id="${esc(n.id)}" style="animation-delay:${i * 0.06}s" title="${esc(n.label)}" tabindex="0">` +
    (stepNo ? `<span class="step-no" aria-label="Step ${stepNo}">${stepNo}</span>` : "") +
    (n.crux ? `<span class="crux-pip" title="Key step">★</span>` : "") +
    `<span class="node-lbl">${esc(n.plainName || n.label)}</span>` +
    `</div>`;
}

function buildFallbackMapExplainer(s) {
  const lanes = (s.layers || []).map((l) => l.label).filter(Boolean);
  const crux = (s.nodes || []).find((n) => n.crux) || s.nodes?.[Math.floor((s.nodes?.length || 1) / 2)];
  const first = s.nodes?.[0], last = s.nodes?.[(s.nodes?.length || 1) - 1];
  const route = lanes.length >= 2 ? `${lanes[0]} → ${lanes[lanes.length - 1]}` : "input → outcome";
  const mainChar = crux ? `${crux.label}` : "the middle checkpoint";
  const catchBit = crux?.constraint ? ` The catch: ${crux.constraint.charAt(0).toLowerCase() + crux.constraint.slice(1)}` : "";
  return `TL;DR of this map — you're watching the whole ${route} pipeline move left to right, starting at ${first?.label || "the trigger"} and landing on ${last?.label || "the payoff"}. ${mainChar} (marked ★) is basically the main character doing the heavy lifting here.${catchBit}`;
}

function buildFallbackDiffExplainer(d) {
  const oldH = d.oldWay?.headline || "the old routine";
  const trap = d.oldWay?.steps?.[1] || "manual bottlenecks";
  const newH = d.newWay?.headline || "the new play";
  const lever = d.newWay?.steps?.[1] || "the ★ structural move";
  return `Real talk: "${oldH}" on the left is lowkey cooked because it gets hard-stuck at ${trap.toLowerCase()}. Flipping to "${newH}" on the right uses ${lever.toLowerCase()} as the cheat code—skipping the drag and locking in compounding gains.`;
}

const SM_LEGEND =
  `<div class="sm-legend" aria-label="How to read the map">` +
    `<span class="sm-legend-k">How to read it</span>` +
    `<span class="sm-lg"><b>→</b> follow the arrows from left to right</span>`+
    `<span class="sm-lg"><b>①</b> numbers show the order of the steps</span>` +
    `<span class="sm-lg"><b class="sm-star">★</b> the most important step</span>` +
    `<span class="sm-lg"><b>⊣</b> slows down or blocks</span>` +
    `<span class="sm-lg"><b class="sm-warn">⚡</b> where things can go wrong</span>` +
    `<span class="sm-lg"><b>👆</b> tap any box to see what it does</span>` +
  `</div>`;

function smFlowIds(s) {
  const ids = [];
  for (const id of s.flow || []) if (s.nodes.some((n) => n.id === id) && !ids.includes(id)) ids.push(id);
  return ids.length >= 3 ? ids : s.nodes.map((n) => n.id);
}
function smAllBoxIds(s) {
  const primary = smFlowIds(s);
  const rest = (s.nodes || []).map((n) => n.id).filter((id) => !primary.includes(id));
  return [...primary, ...rest];
}
const smName = (n) => n.plainName || n.label;
const smPlain = (n) => n.plain || n.mechanism || n.detail || n.tip || "";

function smIntroHtml(s) {
  const x = s.explain || {};
  const one = x.oneLine || s.hook || "";
  return (
    (one ? `<div class="sm-oneline"><span class="sm-k">The story in one line</span><p>${esc(one)}</p></div>` : "") +
    (x.analogy ? `<div class="sm-analogy"><span class="sm-k">💡 Think of it like…</span><p>${esc(String(x.analogy).replace(/^think of it like\s*(a|an|the)?\s*/i, (m, a) => (a ? a + " " : "")).replace(/^./, (c) => c.toUpperCase()))}</p></div>` : "")
  );
}

function deriveFlowOverview(s) {
  const x = s.explain || {};
  const byId = Object.fromEntries((s.nodes || []).map((n) => [n.id, n]));
  const flowIds = smFlowIds(s);
  const firstN = byId[flowIds[0]] || s.nodes?.[0];
  const lastN = byId[flowIds[flowIds.length - 1]] || s.nodes?.[(s.nodes?.length || 1) - 1];
  const cruxN = (s.nodes || []).find((n) => n.crux) || byId[flowIds[Math.floor(flowIds.length / 2)]];

  const fallbackSummary =
    firstN && lastN && cruxN
      ? `From left to right, the process begins at ${smName(firstN)}, pivots around ${smName(cruxN)}—the key turning point where the main trade-off sits—and culminates in ${smName(lastN)}.`
      : x.oneLine || s.hook || "";

  if (Array.isArray(x.flowPhases) && x.flowPhases.length >= 2) {
    return {
      summary: x.flowSummary || fallbackSummary,
      phases: x.flowPhases.map((p) => ({
        title: p.title || "Flow stage",
        nodeIds: (p.nodeIds || []).filter((id) => byId[id]),
        detail: p.detail || "",
      })).filter((p) => p.detail),
    };
  }

  // Fallback for older archived briefings: synthesize connected phases across the diagram's swimlane layers
  const phases = (s.layers || []).map((layer) => {
    const lNodes = (s.nodes || []).filter((n) => n.layer === layer.id);
    if (!lNodes.length) return null;
    const ids = lNodes.map((n) => n.id);
    const idSet = new Set(ids);
    const sentences = lNodes.map((n) => {
      const base = smPlain(n).replace(/\.*$/, ".");
      const cons = (n.constraint || n.tradeoff || "").trim();
      const outEdges = (s.edges || []).filter((e) => e.from === n.id && byId[e.to] && !idSet.has(e.to));
      const handoff = outEdges.length
        ? ` From here, it ${outEdges.map((e) => {
            const verb = e.effect === "inhibit" ? `gates ${smName(byId[e.to])}` : e.effect === "fault" ? `can strain ${smName(byId[e.to])}` : `feeds into ${smName(byId[e.to])}`;
            return e.label ? `${verb} (${e.label})` : verb;
          }).join(" and ")}.`
        : "";
      return `${smName(n)}: ${base}${cons ? ` ${cons.replace(/\.*$/, ".")}` : ""}${handoff}`;
    });
    return {
      title: layer.label,
      nodeIds: ids,
      detail: sentences.join(" "),
    };
  }).filter(Boolean);

  return { summary: x.flowSummary || fallbackSummary, phases };
}

function formatPhaseStepTag(nodeIds, order, byId) {
  const nums = nodeIds.map((id) => order[id]).filter(Boolean).sort((a, b) => a - b);
  const hasCrux = nodeIds.some((id) => byId[id]?.crux);
  const star = hasCrux ? " ★" : "";
  if (!nums.length) return star.trim();
  if (nums.length === 1) return `Box ${nums[0]}${star}`;
  const contiguous = nums.every((v, i) => i === 0 || v === nums[i - 1] + 1);
  return contiguous ? `Boxes ${nums[0]}–${nums[nums.length - 1]}${star}` : `Boxes ${nums.join(", ")}${star}`;
}

function buildDiagramPhases(s) {
  const { summary, phases: rawPhases } = deriveFlowOverview(s);
  const nodes = s.nodes || [];
  const layers = s.layers || [];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const layerIndex = Object.fromEntries(layers.map((l, idx) => [l.id, idx]));
  const boundaryLayers = new Set(layers.filter((l) => l.boundary).map((l) => l.id));
  const flowPos = Object.fromEntries(smFlowIds(s).map((id, idx) => [id, idx]));
  const nodePos = Object.fromEntries(nodes.map((n, idx) => [n.id, idx]));

  const seen = new Set();
  const buckets = (rawPhases.length ? rawPhases : [{ title: "Overall flow", nodeIds: [], detail: "" }]).map((p) => ({
    title: p.title || "Flow stage",
    detail: p.detail || "",
    nodeIds: (p.nodeIds || []).filter((id) => byId[id] && !seen.has(id) && (seen.add(id), true)),
  }));

  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    const lIdx = layerIndex[n.layer] ?? 0;
    const pIdx = Math.min(buckets.length - 1, Math.max(0, Math.floor((lIdx / Math.max(1, layers.length)) * buckets.length)));
    buckets[pIdx].nodeIds.push(n.id);
    seen.add(n.id);
  }

  const nonEmpty = buckets.filter((p) => p.nodeIds.length > 0);
  const order = {};
  const colOfNode = {};
  let boxNum = 1;
  nonEmpty.forEach((p, colIdx) => {
    p.nodeIds.sort((a, b) => (flowPos[a] ?? 999) - (flowPos[b] ?? 999) || (nodePos[a] ?? 999) - (nodePos[b] ?? 999));
    p.nodeIds.forEach((id) => {
      order[id] = boxNum++;
      colOfNode[id] = colIdx;
    });
  });

  const phases = nonEmpty.map((p, idx) => {
    const hasCrux = p.nodeIds.some((id) => byId[id]?.crux);
    const isBoundary = hasCrux || p.nodeIds.some((id) => boundaryLayers.has(byId[id]?.layer));
    return {
      idx,
      title: p.title,
      detail: p.detail,
      nodeIds: p.nodeIds,
      hasCrux,
      isBoundary,
      stepTag: formatPhaseStepTag(p.nodeIds, order, byId),
    };
  });

  return { summary, phases, order, colOfNode };
}

function smFlowOverviewHtml(s, plan) {
  const x = s.explain || {};
  const { summary, phases } = plan || buildDiagramPhases(s);
  const leadScope = newScope();   // overview paragraph gets its own scope so it never steals highlights from Phase 1..N
  const phasesScope = newScope(); // one highlight per concept across the stacked Phase 1..N cards
  return (
    `<div class="sm-flow-wrap">` +
      `<div class="sm-flow-head">` +
        `<span class="sm-k">Overall flow, phase by phase</span>` +
        (summary ? `<p class="sm-flow-lead">${termify(summary, leadScope)}</p>` : "") +
      `</div>` +
      `<div class="sm-phases" role="list">` +
        phases.map((ph, i) => (
          `<article class="sm-phase${ph.hasCrux ? " has-crux" : ""}" role="listitem" tabindex="0" data-phase="${i}" data-nodes="${esc(ph.nodeIds.join(","))}">` +
            `<div class="sm-ph-rail" aria-hidden="true">` +
              `<span class="sm-ph-num">0${i + 1}</span>` +
              (i < phases.length - 1 ? `<span class="sm-ph-line"></span>` : "") +
            `</div>` +
            `<div class="sm-ph-card">` +
              `<div class="sm-ph-top">` +
                `<span class="sm-ph-pill">Phase ${i + 1}</span>` +
                `<h3 class="sm-ph-title">${esc(ph.title)}</h3>` +
                (ph.stepTag ? `<span class="sm-ph-steps">${esc(ph.stepTag)}</span>` : "") +
              `</div>` +
              `<p class="sm-ph-detail">${termify(ph.detail, phasesScope)}</p>` +
            `</div>` +
          `</article>`
        )).join("") +
      `</div>` +
    `</div>` +
    (x.whyCare ? `<div class="sm-why"><span class="sm-k">Why you might care</span><p>${esc(x.whyCare)}</p></div>` : "")
  );
}

function renderSystem(s) {
  const plan = buildDiagramPhases(s);
  const { phases, order } = plan;
  const byId = Object.fromEntries((s.nodes || []).map((n) => [n.id, n]));
  const sigs = (s.signals || s.stats || []).filter(isGenuineSignal).slice(0, 3);
  const sigHtml = sigs.length
    ? `<div class="signals-strip">${sigs.map((x) =>
        `<button type="button" class="signal-pill" data-ask="${esc(`${x.value} — ${x.label}`)}">` +
        `<b>${esc(x.value)}</b><span>${esc(x.label)}</span></button>`
      ).join("")}</div>`
    : "";
  return (
    smIntroHtml(s) +
    sigHtml +
    `<div class="sm-chart"><div class="hld-wrap">` +
      `<div class="phase-tl" style="--cols:${phases.length}" role="list" aria-label="Diagram phase timeline">` +
        phases.map((ph, i) =>
          `<button type="button" class="tl-stop${ph.hasCrux ? " has-crux" : ""}" role="listitem" data-phase="${i}" data-nodes="${esc(ph.nodeIds.join(","))}">` +
            `<span class="tl-track" aria-hidden="true">` +
              `<span class="tl-seg tl-seg-l"></span>` +
              `<span class="tl-dot">0${i + 1}</span>` +
              `<span class="tl-seg tl-seg-r"></span>` +
            `</span>` +
            `<span class="tl-kicker">Phase ${i + 1}${ph.hasCrux ? " · ★ Key pivot" : ""}</span>` +
            `<span class="tl-title">${esc(ph.title)}</span>` +
            `<span class="tl-stem" aria-hidden="true"></span>` +
          `</button>`
        ).join("") +
      `</div>` +
      `<div class="hld" style="--cols:${phases.length}"><svg class="wires"></svg>` +
        phases.map((ph, i) =>
          `<div class="lane${ph.isBoundary ? " is-boundary" : ""}" data-phase="${i}" data-nodes="${esc(ph.nodeIds.join(","))}">` +
            `<div class="lane-h"><span class="lane-ph-lbl">Phase ${i + 1}</span><span class="lane-ph-boxes">${esc(ph.stepTag || "")}</span></div>` +
            `<div class="lane-nodes">${ph.nodeIds.map((id, k) => nodeHtml(byId[id], k, order[id])).join("")}</div>` +
          `</div>`
        ).join("") +
      `<svg class="wire-labels"></svg></div>` +
    `</div>` +
    `<div class="hld-hint" hidden>↔ Scroll the map sideways to see every phase</div>` +
    `<div class="sm-dock" hidden></div></div>` +
    `<div id="flowbar"><div class="flow-btns"><button type="button" id="replay">↻ Replay flow</button></div><span id="flowtxt"></span></div>` +
    SM_LEGEND +
    smFlowOverviewHtml(s, plan)
  );
}

const HC_LEVELS = {
  solid: { icon: "🟢", label: "Solid" },
  promising: { icon: "🟡", label: "Promising" },
  early: { icon: "🟠", label: "Early signal" },
  shaky: { icon: "🔴", label: "Shaky" },
};
const HC_STAGES = [
  { icon: "💡", label: "Idea", sub: "Theory or concept" },
  { icon: "🧪", label: "Lab-tested", sub: "Works in controlled tests" },
  { icon: "🚀", label: "Real-world use", sub: "Running outside the lab" },
  { icon: "🏆", label: "Proven at scale", sub: "Confirmed independently" },
];
const HC_FALLBACK_HEAD = ["Still just an idea.", "Works in the lab — not proven outside it yet.", "Being used for real — evidence still building.", "Proven at scale."];

// Builds the plain-English Hype Check model; legacy episodes are derived from their old maturity/caveat fields.
function deriveHypeCheck(s) {
  const m = s.maturity || {};
  const rung = Math.min(Math.max(Number(m.activeRung) || 2, 1), 5);
  const v = s.verdict || {};
  const stageRaw = Number.isInteger(Number(v.stage)) && v.stage !== undefined && v.stage !== null ? Number(v.stage) : [0, 1, 2, 2, 3][rung - 1];
  const stage = Math.min(3, Math.max(0, stageRaw));
  const level = HC_LEVELS[v.level] ? v.level : rung >= 5 ? "solid" : rung >= 3 ? "promising" : "early";
  const cc = s.claimCheck || {};
  const first = ep?.scenes?.[0];
  return {
    level,
    stage,
    headline: v.headline || HC_FALLBACK_HEAD[stage],
    why: v.why || "",
    claim: cc.claim || first?.hook || ep?.headline || "",
    shown: cc.shown || m.evidenceNote || "",
    missing: cc.missing || "",
    up: s.watch?.up || "",
    down: s.watch?.down || "",
    note: m.evidenceNote || "",
  };
}

function renderCrux(s) {
  const h = deriveHypeCheck(s);
  const lv = HC_LEVELS[h.level];
  const ladder = HC_STAGES.map((st, i) => {
    const cls = i < h.stage ? "done" : i === h.stage ? "now" : "todo";
    return `<div class="hc-step ${cls}" role="listitem">` +
      `<span class="hc-step-ic">${st.icon}</span>` +
      `<span class="hc-step-lbl">${esc(st.label)}</span>` +
      `<span class="hc-step-sub">${esc(st.sub)}</span>` +
      (cls === "now" ? `<span class="hc-here">You are here</span>` : "") +
    `</div>`;
  }).join("");

  const card = (cls, kicker, text) => text
    ? `<div class="hc-card ${cls} hc-seq"><span class="hc-k">${kicker}</span><p>${esc(text)}</p></div>`
    : "";
  const watchCard = (cls, kicker, text) => text
    ? `<div class="hc-watch ${cls} hc-seq"><span class="hc-k">${kicker}</span><p>${esc(text)}</p></div>`
    : "";

  const caveatText = s.caveat || s.gotcha || "";
  const caveatHtml = caveatText
    ? `<div class="caveat-box hc-seq"><div class="caveat-body"><b>Biggest catch —</b> ${esc(caveatText)}</div>` +
      `<button type="button" class="ghost-btn caveat-ask" data-ask="${esc(`What could invalidate this or go wrong: ${caveatText}`)}">Challenge this →</button></div>`
    : "";

  return (
    `<div class="hc">` +
      `<div class="hc-verdict lvl-${h.level} hc-seq">` +
        `<span class="hc-chip"><span class="hc-chip-ic" aria-hidden="true">${lv.icon}</span><span>Verdict: ${lv.label}</span></span>` +
        `<h3 class="hc-vh">${esc(h.headline)}</h3>` +
        (h.why ? `<p class="hc-why">${esc(h.why)}</p>` : "") +
        `<button type="button" class="ghost-btn hc-ask" data-ask="${esc(`Why is this rated "${lv.label}"? What evidence would change that rating?`)}">Why this rating? →</button>` +
      `</div>` +
      `<div class="hc-ladder-wrap hc-seq">` +
        `<span class="hc-k">Where it stands</span>` +
        `<div class="hc-ladder" role="list">${ladder}</div>` +
        (h.note ? `<p class="hc-based"><b>Based on:</b> ${esc(h.note)}</p>` : "") +
      `</div>` +
      `<div class="hc-grid">` +
        card("hc-claim", "📣 The claim", h.claim) +
        card("hc-shown", "🔬 What's actually shown", h.shown) +
        card("hc-missing", "❓ Still unproven", h.missing) +
      `</div>` +
      (h.up || h.down
        ? `<div class="hc-watch-row"><span class="hc-k hc-k-block">What to watch next</span><div class="hc-watch-grid">` +
            watchCard("hc-up", "👍 Gets stronger if…", h.up) +
            watchCard("hc-down", "👎 Falls apart if…", h.down) +
          `</div></div>`
        : "") +
      caveatHtml +
    `</div>`
  );
}

function renderLegacyCrux(s) {
  return (
    (s.analogy ? `<p class="hook">${esc(s.analogy)}</p>` : "") +
    (s.formula ? `<div class="gov-spec"><span class="gov-lbl">Governing relation</span><code>${esc(s.formula)}</code></div>` : "") +
    `<div class="legacy-steps">${(s.steps || []).map((x, i) =>
      `<div class="l-step"><span class="l-num">0${i + 1}</span><div><b>${esc(x.t)}</b><p>${esc(x.d)}</p></div></div>`
    ).join("")}</div>` +
    (s.code && ["ai", "cybersecurity", "cloud", "chips", "computer", "robotics"].includes(curDomain.id) ? `<pre class="code">${esc(s.code)}</pre>` : "") +
    (s.gotcha ? `<div class="caveat-box"><div class="caveat-body"><b>Sharpest caveat —</b> ${esc(s.gotcha)}</div><button type="button" class="ghost-btn caveat-ask" data-ask="${esc(`Explain the caveat: ${s.gotcha}`)}">Challenge this →</button></div>` : "")
  );
}

const cleanPersona = (p) => String(p || "").replace(/^\s*\d+\s*[·.:-]\s*/, "");
const displayTitle = (s) => (s.type === "advantage" || /unfair|playbook/i.test(s.title || "") || !s.title ? "What this means for you" : s.title);

// Splits "Apply when: X · Skip/Watch out when: Y" into plain fit / skip parts.
function guardrailParts(g) {
  const raw = String(g || "").trim();
  const m = raw.match(/^\s*Apply when:?\s*([\s\S]*?)\s*[·.;]?\s*(?:Skip\/Watch out when|Skip when|Watch out when|Skip)\s*:?\s*([\s\S]*)$/i);
  const trim = (x) => String(x || "").replace(/^[\s·.;:]+|[\s·.;]+$/g, "").replace(/^when\s+/i, "");
  if (!m || !trim(m[1]) || !trim(m[2])) return { raw: raw.replace(/^\s*Apply when:?\s*/i, "") };
  return { fit: trim(m[1]), skip: trim(m[2]) };
}
function guardrailText(g) {
  const p = guardrailParts(g);
  return p.raw !== undefined ? `Keep in mind: ${p.raw}` : `Good fit when: ${p.fit}. Skip it when: ${p.skip}.`;
}
function guardrailCells(g) {
  const p = guardrailParts(g);
  if (p.raw !== undefined) {
    return `<div class="bp-cell bp-fit"><span class="bp-lbl">⚠ Keep in mind</span><p>${esc(p.raw)}</p></div>`;
  }
  return `<div class="bp-cell bp-fit"><span class="bp-lbl">✅ Good fit when</span><p>${esc(p.fit)}</p></div>` +
    `<div class="bp-cell bp-skip"><span class="bp-lbl">⛔ Skip it when</span><p>${esc(p.skip)}</p></div>`;
}

function renderAdvantage(s) {
  const dirs = Array.isArray(s.directions) ? s.directions : [];
  const act = ACTION_BADGES[s.actionability] || ACTION_BADGES.protocol;
  return (
    `<div class="adv-header">` +
      `<span class="adv-kicker">Pick your lens</span><div class="adv-tabs" role="tablist" aria-label="Who this matters to">` +
        dirs.map((d, i) => `<button type="button" role="tab" class="adv-tab${i === 0 ? " on" : ""}" data-d="${i}" aria-selected="${i === 0}">${esc(cleanPersona(d.persona))}</button>`).join("") +
      `</div>` +
      `<span class="act-badge ${act.cls}">${esc(act.text)}</span>` +
    `</div>` +
    `<div id="adv-stage"></div>` +
    (s.tldr ? `<div class="tldr"><b>Bottom line —</b> ${esc(s.tldr)}</div>` : "")
  );
}

function renderLegacyAdvantage(s) {
  const cards = s.cards || [];
  return (
    `<div class="legacy-cards">` +
      cards.map((c) =>
        `<article class="l-card">` +
          `<h3>${esc(c.title)}</h3>` +
          `<p>${esc(c.text)}</p>` +
        `</article>`
      ).join("") +
    `</div>` +
    (s.tldr ? `<div class="tldr"><b>Bottom line —</b> ${esc(s.tldr)}</div>` : "")
  );
}

const renderers = {
  system: renderSystem,
  hld: renderSystem,
  crux: renderCrux,
  legacy_crux: renderLegacyCrux,
  algorithm: renderLegacyCrux,
  advantage: renderAdvantage,
  legacy_advantage: renderLegacyAdvantage,
  apps: renderLegacyAdvantage,
  problem: (s) => `<p class="hook">${esc(s.hook || "")}</p><ul class="bullets">${(s.bullets || []).map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`,
};

// ---- Scene 1: Interactive Swimlane SVG Flowchart + Directed Causal Edges + Stress-Test + Audio Sync ----
function wireSystem(s) {
  const hld = stage.querySelector(".hld");
  if (!hld) return;
  const svg = hld.querySelector(".wires"), lsvg = hld.querySelector(".wire-labels");
  const byId = Object.fromEntries(s.nodes.map((n) => [n.id, n]));
  const els = Object.fromEntries([...hld.querySelectorAll(".node")].map((e) => [e.dataset.id, e]));
  let paths = [], stressActive = false, userPinned = false;

  const findEdgeIdx = (a, b) => {
    const dir = s.edges.findIndex((e) => e.from === a && e.to === b);
    return dir >= 0 ? dir : s.edges.findIndex((e) => e.from === b && e.to === a);
  };

  const { phases: diagPhases, order: stepOrder, colOfNode } = buildDiagramPhases(s);
  const numCols = Math.max(1, diagPhases.length);
  const pop = stage.querySelector(".sm-dock");
  const wrapElD = hld.closest(".hld-wrap");
  let popFor = null, skipDockScroll = false;
  function closePop() {
    pop.hidden = true;
    popFor = null;
    hld.querySelectorAll(".node.sel").forEach((n) => n.classList.remove("sel"));
    stage.querySelectorAll(".sm-phase.is-sel, .tl-stop.is-sel, .lane.is-sel").forEach((el) => el.classList.remove("is-sel"));
  }
  window.__closePop = closePop;

  // Keep the clicked box in view, then point the dock's caret at it.
  function placePop(nodeEl) {
    let wr = wrapElD.getBoundingClientRect(), nr = nodeEl.getBoundingClientRect();
    if (nr.left < wr.left + 8) wrapElD.scrollBy({ left: nr.left - wr.left - 24 });
    else if (nr.right > wr.right - 8) wrapElD.scrollBy({ left: nr.right - wr.right + 24 });
    wr = wrapElD.getBoundingClientRect(); nr = nodeEl.getBoundingClientRect();
    const dr = pop.getBoundingClientRect();
    const cx = Math.min(Math.max(nr.left + nr.width / 2, wr.left + 18), wr.right - 18);
    pop.style.setProperty("--caret", `${cx - dr.left}px`);
    if (!skipDockScroll) pop.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function showNodeDetail(n, nodeEl) {
    if (!n) return;
    const tech = n.mechanism || n.detail || n.tip || "";
    const plain = smPlain(n);
    const intuition = n.intuition && n.intuition !== plain ? n.intuition : "";
    const cons = n.constraint || n.tradeoff || "";
    const sameName = !n.plainName || n.plainName.toLowerCase() === String(n.label).toLowerCase();
    const deep = n.deep || "";
    const srcUrl = ep?.source?.url || ep?.url || "";
    const srcTitle = ep?.source?.title || "Primary source";
    const wantDeep = (() => { try { return localStorage.getItem("zephyr_depth") === "expert"; } catch { return false; } })();
    const fromSourceLabel = srcUrl
      ? `<b>From the <a class="np-src-link" href="${esc(srcUrl)}" target="_blank" rel="noopener">source ↗</a>:</b>`
      : `<b>From the source:</b>`;
    const sourceRow = srcUrl
      ? `<div class="np-source-row"><span class="np-source-k">📄 Primary source:</span> <a class="np-src-link" href="${esc(srcUrl)}" target="_blank" rel="noopener">${esc(srcTitle)} ↗</a></div>`
      : "";
    const aiNote = srcUrl
      ? `<p class="np-ai-note">Explanations are written by AI from the source article and general domain knowledge — <a class="np-src-link" href="${esc(srcUrl)}" target="_blank" rel="noopener">check the primary source ↗</a> before relying on them.</p>`
      : `<p class="np-ai-note">Explanations are written by AI from the source article and general domain knowledge — check the primary source before relying on them.</p>`;
    const dockScope = newScope();
    pop.innerHTML =
      `<div class="np-top">` +
        `<div class="np-title">${stepOrder[n.id] ? `<span class="np-step">${stepOrder[n.id]}</span>` : ""}<b>${esc(smName(n))}</b>${n.crux ? `<span class="chip chip-crux">★ Key step</span>` : ""}</div>` +
        `<button type="button" class="np-x" aria-label="Close">✕</button>` +
      `</div>` +
      `<div class="np-cols">` +
        `<div class="np-sec"><span class="d-kicker">In plain English</span><p class="np-lead">${esc(plain)}</p>${intuition ? `<p>${esc(intuition)}</p>` : ""}</div>` +
        (cons ? `<div class="np-sec np-cons"><span class="d-kicker">The catch</span><p>${esc(cons)}</p></div>` : "") +
      `</div>` +
      `<button type="button" class="np-more" aria-expanded="${wantDeep}" aria-controls="np-deep">` +
        `<span class="np-more-ic">🔬</span><span class="np-more-t">${wantDeep ? "Hide expert view" : "Go deeper — expert view"}</span><span class="np-more-car">${wantDeep ? "▴" : "▾"}</span>` +
      `</button>` +
      `<div id="np-deep" class="np-deep"${wantDeep ? "" : " hidden"}>` +
        `<span class="d-kicker">Expert view${sameName ? "" : ` · ${esc(n.label)}`}</span>` +
        (deep ? `<p class="np-deep-p">${termify(deep, dockScope)}</p>` : "") +
        (tech && (!deep || !deep.includes(tech.slice(0, 30))) ? `<p class="np-src">${fromSourceLabel} ${termify(tech, dockScope)}</p>` : "") +
        sourceRow +
        aiNote +
      `</div>` +
      `<div class="np-actions">` +
        `<button type="button" class="ghost-btn detail-ask" data-ask="${esc(`Explain "${n.label}" in simple terms: what does it do here, and what could go wrong?`)}">Ask a follow-up →</button>` +
        (srcUrl ? `<a class="ghost-btn np-src-btn" href="${esc(srcUrl)}" target="_blank" rel="noopener">Original source ↗</a>` : "") +
      `</div>`;
    pop.hidden = false;
    pop.querySelector(".np-x").onclick = (e) => { e.stopPropagation(); closePop(); };
    pop.querySelector(".detail-ask").onclick = (ev) => askQuestion(ev.currentTarget.dataset.ask, true);
    const more = pop.querySelector(".np-more"), deepEl = pop.querySelector(".np-deep");
    more.onclick = () => {
      const open = deepEl.hidden;
      deepEl.hidden = !open;
      more.setAttribute("aria-expanded", String(open));
      more.querySelector(".np-more-t").textContent = open ? "Hide expert view" : "Go deeper — expert view";
      more.querySelector(".np-more-car").textContent = open ? "▴" : "▾";
      try { localStorage.setItem("zephyr_depth", open ? "expert" : "simple"); } catch {}
      if (open) pop.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    placePop(nodeEl);
  }
  pop.onclick = (e) => e.stopPropagation();
  hld.addEventListener("click", (e) => { if (!e.target.closest(".node")) closePop(); });

  function wrapEdgeLabel(str, maxChars = 15) {
    const clean = String(str || "").trim();
    if (clean.length <= maxChars || !clean.includes(" ")) return [clean];
    const words = clean.split(/\s+/);
    if (words.length === 2) return words;
    const mid = clean.length / 2;
    let bestSplit = 1, bestDiff = Infinity;
    for (let k = 1; k < words.length; k++) {
      const l1 = words.slice(0, k).join(" ").length;
      const diff = Math.abs(l1 - mid);
      if (diff < bestDiff) { bestDiff = diff; bestSplit = k; }
    }
    return [words.slice(0, bestSplit).join(" "), words.slice(bestSplit).join(" ")];
  }

  function overlapArea(a, b) {
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return w > 0 && h > 0 ? w * h : 0;
  }

  function layout() {
    const colOf = colOfNode;
    const isSkip = (e) => byId[e.from] && byId[e.to] && Math.abs(colOf[e.to] - colOf[e.from]) > 1;
    const skipTotal = s.edges.filter(isSkip).length;
    const baseBottomPad = skipTotal ? 34 + skipTotal * 38 : 16;
    hld.style.paddingBottom = `${baseBottomPad}px`;
    const R = hld.getBoundingClientRect();
    if (!R.width || !R.height) return;
    svg.setAttribute("viewBox", `0 0 ${R.width} ${R.height}`);
    lsvg.setAttribute("viewBox", `0 0 ${R.width} ${R.height}`);
    const boxes = Object.fromEntries(Object.entries(els).map(([id, elNode]) => {
      const r = elNode.getBoundingClientRect();
      return [id, { l: r.left - R.left, r: r.right - R.left, t: r.top - R.top, b: r.bottom - R.top, cx: r.left - R.left + r.width / 2, cy: r.top - R.top + r.height / 2 }];
    }));
    const headerBoxes = [...hld.querySelectorAll(".lane-h")].map((hEl) => {
      const r = hEl.getBoundingClientRect();
      return { l: r.left - R.left - 4, r: r.right - R.left + 4, t: r.top - R.top - 4, b: r.bottom - R.top + 6 };
    });
    const laneBottom = Math.max(...[...hld.querySelectorAll(".lane")].map((l) => l.getBoundingClientRect().bottom - R.top));
    svg.innerHTML =
      `<defs>` +
        `<marker id="arr-flow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0L7,3.5L0,7z" fill="currentColor"/></marker>` +
        `<marker id="arr-inhibit" markerWidth="8" markerHeight="10" refX="5" refY="5" orient="auto"><path d="M5,1L5,9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></marker>` +
        `<marker id="arr-fault" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0L7,3.5L0,7z" fill="#9b3b3b"/></marker>` +
      `</defs>`;
    lsvg.innerHTML = "";
    paths = [];
    const ns = "http://www.w3.org/2000/svg";
    const obstacles = [
      ...Object.values(boxes).map((b) => ({ l: b.l - 7, r: b.r + 7, t: b.t - 7, b: b.b + 7 })),
      ...headerBoxes,
    ];
    const placed = [];

    // Pre-compute staggered side ports when multiple adjacent-lane edges share a source or target side
    const rightOutGroups = {}, leftInGroups = {}, rightInGroups = {}, leftOutGroups = {};
    s.edges.forEach((e, i) => {
      const A = boxes[e.from], B = boxes[e.to];
      if (!A || !B) return;
      const colA = colOf[e.from], colB = colOf[e.to];
      if (colB - colA === 1) {
        (rightOutGroups[e.from] ||= []).push({ i, oppY: B.cy });
        (leftInGroups[e.to] ||= []).push({ i, oppY: A.cy });
      } else if (colA - colB === 1) {
        (leftOutGroups[e.from] ||= []).push({ i, oppY: B.cy });
        (rightInGroups[e.to] ||= []).push({ i, oppY: A.cy });
      }
    });
    const portOffset = (groups, edgeIndex, box) => {
      const list = groups;
      if (!list || list.length <= 1) return 0;
      const sorted = [...list].sort((a, b) => a.oppY - b.oppY || a.i - b.i);
      const pos = sorted.findIndex((x) => x.i === edgeIndex);
      const maxSpan = Math.max(8, (box.b - box.t) / 2 - 11);
      const step = Math.min(16, (maxSpan * 2) / Math.max(1, sorted.length - 1));
      return (pos - (sorted.length - 1) / 2) * step;
    };

    let skipIdx = 0;
    let maxLabelBottom = R.height;

    s.edges.forEach((e, i) => {
      const A = boxes[e.from], B = boxes[e.to];
      if (!A || !B) return;
      const hasReverse = s.edges.some((o, j) => j !== i && o.from === e.to && o.to === e.from);
      const colA = colOf[e.from], colB = colOf[e.to];
      let d, kind = "adj", corridorMidX = (A.cx + B.cx) / 2, busY = 0;

      if (Math.abs(colB - colA) > 1) {
        kind = "skip";
        busY = laneBottom + 22 + skipIdx++ * 38;
        const dir = B.cx > A.cx ? 1 : -1, r = 12;
        const xStart = A.cx + (hasReverse ? -8 : 0);
        const xEnd = B.cx + (hasReverse ? -8 : 0);
        d = `M${xStart},${A.b} L${xStart},${busY - r} Q${xStart},${busY} ${xStart + dir * r},${busY} L${xEnd - dir * r},${busY} Q${xEnd},${busY} ${xEnd},${busY - r} L${xEnd},${B.b}`;
        corridorMidX = (xStart + xEnd) / 2;
      } else if (colB > colA) {
        const y1 = A.cy + (hasReverse ? -11 : portOffset(rightOutGroups[e.from], i, A));
        const y2 = B.cy + (hasReverse ? -11 : portOffset(leftInGroups[e.to], i, B));
        const x1 = A.r, x2 = B.l, dx = (x2 - x1) / 2;
        corridorMidX = (x1 + x2) / 2;
        d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
      } else if (colA > colB) {
        const y1 = A.cy + (hasReverse ? 11 : portOffset(leftOutGroups[e.from], i, A));
        const y2 = B.cy + (hasReverse ? 11 : portOffset(rightInGroups[e.to], i, B));
        const x1 = A.l, x2 = B.r, dx = (x1 - x2) / 2;
        corridorMidX = (x1 + x2) / 2;
        d = `M${x1},${y1} C${x1 - dx},${y1} ${x2 + dx},${y2} ${x2},${y2}`;
      } else {
        const hasParallelDup = s.edges.some((o, j) => j < i && o.from === e.from && o.to === e.to);
        kind = "same";
        const down = B.cy > A.cy, minY = Math.min(A.b, B.b), maxY = Math.max(A.t, B.t);
        const blocked = Object.entries(boxes).some(([id, o]) => id !== e.from && id !== e.to && colOf[id] === colA && o.cy > minY && o.cy < maxY);
        if (blocked || hasReverse || hasParallelDup) {
          kind = "arc";
          const goRight = colA === 0 ? true : colA >= numCols - 1 ? false : (hasParallelDup ? true : down);
          const sameSidePrior = (colA === 0 || colA >= numCols - 1)
            ? s.edges.slice(0, i).filter((o) => (o.from === e.from && o.to === e.to) || (o.from === e.to && o.to === e.from)).length
            : 0;
          const arcOut = 34 + sameSidePrior * 16;
          const adjCol = goRight ? colA + 1 : colA - 1;
          const adjNodes = Object.entries(boxes).filter(([id]) => colOf[id] === adjCol).map(([, b]) => b);
          const xArc = goRight ? Math.max(A.r, B.r) + arcOut : Math.min(A.l, B.l) - arcOut;
          const xStart = goRight ? A.r : A.l, xEnd = goRight ? B.r : B.l;
          if (adjNodes.length) {
            corridorMidX = goRight
              ? (Math.max(A.r, B.r) + Math.min(...adjNodes.map((b) => b.l))) / 2
              : (Math.min(A.l, B.l) + Math.max(...adjNodes.map((b) => b.r))) / 2;
          } else {
            corridorMidX = xArc;
          }
          d = `M${xStart},${A.cy} C${xArc},${A.cy} ${xArc},${B.cy} ${xEnd},${B.cy}`;
        } else {
          const x1 = A.cx, y1 = down ? A.b : A.t, x2 = B.cx, y2 = down ? B.t : B.b;
          corridorMidX = (x1 + x2) / 2;
          d = `M${x1},${y1} L${x2},${y2}`;
        }
      }

      const eff = e.effect === "inhibit" ? "inhibit" : e.effect === "fault" ? "fault" : "flow";
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      p.setAttribute("class", `wire eff-${eff}`);
      p.setAttribute("marker-end", `url(#arr-${eff})`);
      p.dataset.i = i;
      svg.append(p);
      paths[i] = p;

      if (e.label) {
        const prefix = eff === "inhibit" ? "⊣ " : eff === "fault" ? "⚡ " : "";
        const lines = wrapEdgeLabel(prefix + e.label, 15);
        const g = document.createElementNS(ns, "g");
        const t = document.createElementNS(ns, "text");
        t.setAttribute("class", `wlabel wl-${eff}`);
        const lineH = 11.5;
        lines.forEach((ln, li) => {
          const ts = document.createElementNS(ns, "tspan");
          ts.textContent = ln;
          ts.setAttribute("x", "0");
          ts.setAttribute("dy", li === 0 ? `${-((lines.length - 1) * lineH) / 2}` : `${lineH}`);
          t.append(ts);
        });
        g.append(t);
        lsvg.append(g);

        const bb = t.getBBox();
        const pw = Math.ceil(bb.width + 12), ph = Math.ceil(lines.length * lineH + 7);
        const L = p.getTotalLength();

        // Build candidate centers prioritized to stay inside clean inter-node corridors
        const cands = [];
        if (kind === "skip") {
          const anchor = { x: corridorMidX, y: busY };
          for (const dx of [0, -44, 44, -88, 88, -132, 132]) {
            for (const dy of [0, -16, 16, 30]) cands.push({ cx: anchor.x + dx, cy: busY + dy, ax: anchor.x, ay: busY });
          }
        } else if (kind === "same") {
          const midPt = p.getPointAtLength(L * 0.5);
          for (const dy of [0, -10, 10, -22, 22]) {
            for (const dx of [0, 22, -22, 48, -48, 88, -88, 128, -128, 158, -158, 186, -186]) cands.push({ cx: midPt.x + dx, cy: midPt.y + dy, ax: midPt.x, ay: midPt.y });
          }
        } else {
          const midPt = p.getPointAtLength(L * 0.5);
          // First try exact corridor center X across vertical offsets so pills sit squarely between lanes
          for (const dy of [0, -18, 18, -36, 36, -54, 54, -74, 74, -96, 96, -120, 120, -146, 146, -174, 174, 204]) {
            cands.push({ cx: corridorMidX, cy: midPt.y + dy, ax: midPt.x, ay: midPt.y });
          }
          for (const f of [0.5, 0.42, 0.58, 0.34, 0.66]) {
            const pt = p.getPointAtLength(L * f);
            for (const dy of [0, -20, 20, -40, 40, -62, 62, -86, 86, -112, 112, -140, 140]) {
              for (const dx of [0, -16, 16]) {
                cands.push({ cx: pt.x + dx, cy: pt.y + dy, ax: pt.x, ay: pt.y });
              }
            }
          }
        }

        let best = null, bestScore = Infinity;
        for (const c of cands) {
          const cx = Math.min(R.width - pw / 2 - 3, Math.max(pw / 2 + 3, c.cx));
          const cy = Math.max(ph / 2 + 4, c.cy);
          const rect = { l: cx - pw / 2 - 3, r: cx + pw / 2 + 3, t: cy - ph / 2 - 3, b: cy + ph / 2 + 3 };

          let nodeHits = 0, nodeArea = 0;
          for (const obs of obstacles) {
            const a = overlapArea(rect, obs);
            if (a > 0) { nodeHits++; nodeArea += a; }
          }
          let pillHits = 0, pillArea = 0;
          for (const pl of placed) {
            const a = overlapArea(rect, pl);
            if (a > 0) { pillHits++; pillArea += a; }
          }
          const dist = Math.hypot(cx - c.ax, cy - c.ay);
          const corrDrift = Math.abs(cx - corridorMidX);
          const score = nodeHits * 500000 + nodeArea * 10000 + pillHits * 200000 + pillArea * 5000 + dist * 0.45 + corrDrift * 0.25;
          if (score < bestScore) {
            bestScore = score;
            best = { cx, cy, ax: c.ax, ay: c.ay, rect, dist };
            if (nodeHits === 0 && pillHits === 0 && dist < 3) break;
          }
        }

        if (best) {
          t.setAttribute("x", best.cx);
          t.setAttribute("y", best.cy);
          [...t.querySelectorAll("tspan")].forEach((ts) => ts.setAttribute("x", best.cx));
          if (best.dist > 20) {
            const tick = document.createElementNS(ns, "line");
            tick.setAttribute("x1", best.ax); tick.setAttribute("y1", best.ay);
            tick.setAttribute("x2", best.cx); tick.setAttribute("y2", best.cy);
            tick.setAttribute("class", "wlabel-leader");
            g.insertBefore(tick, t);
          }
          const bg = document.createElementNS(ns, "rect");
          bg.setAttribute("x", best.cx - pw / 2); bg.setAttribute("y", best.cy - ph / 2);
          bg.setAttribute("width", pw); bg.setAttribute("height", ph); bg.setAttribute("rx", 5);
          bg.setAttribute("class", `wlabel-bg wl-bg-${eff}`);
          g.insertBefore(bg, t);
          placed.push(best.rect);
          if (best.rect.b + 8 > maxLabelBottom) maxLabelBottom = best.rect.b + 8;
        }
      }
    });

    if (maxLabelBottom > R.height + 2) {
      const extra = Math.ceil(maxLabelBottom - R.height);
      hld.style.paddingBottom = `${baseBottomPad + extra}px`;
      const newH = R.height + extra;
      svg.setAttribute("viewBox", `0 0 ${R.width} ${newH}`);
      lsvg.setAttribute("viewBox", `0 0 ${R.width} ${newH}`);
    }
  }

  layout();
  const wrapEl0 = hld.closest(".hld-wrap"), hint0 = stage.querySelector(".hld-hint");
  const updateHint = () => {
    if (!wrapEl0 || !hint0) return;
    const more = wrapEl0.scrollWidth > wrapEl0.clientWidth + 4;
    hint0.hidden = !more;
    wrapEl0.classList.toggle("has-more", more && wrapEl0.scrollLeft + wrapEl0.clientWidth < wrapEl0.scrollWidth - 8);
  };
  wrapEl0?.addEventListener("scroll", updateHint, { passive: true });
  updateHint();
  setTimeout(updateHint, 300);
  document.fonts?.ready?.then(() => { if (window.__relayout === layout) layout(); }).catch(() => {});
  window.__relayout = layout;

  function packet(p, cls = "packet") {
    if (!p) return;
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    c.setAttribute("r", 4.5); c.setAttribute("class", cls); svg.append(c);
    const L = p.getTotalLength(), t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / 950), pt = p.getPointAtLength(L * k);
      c.setAttribute("cx", pt.x); c.setAttribute("cy", pt.y);
      k < 1 ? requestAnimationFrame(step) : c.remove();
    })(t0);
  }

  function clearBoard() {
    timers.forEach(clearTimeout); timers = [];
    hld.classList.remove("stress-mode");
    hld.querySelectorAll(".node").forEach((n) => n.classList.remove("lit", "now", "dim", "stress-hit", "stress-safe"));
    stage.querySelectorAll(".sm-phase, .tl-stop, .lane").forEach((ph) => ph.classList.remove("is-done", "is-now"));
    svg.querySelectorAll(".wire").forEach((p) => p.classList.remove("flow", "done", "dim", "stress-wire", "stress-ok"));
  }

  function syncPhaseForNode(nodeId) {
    const activeIdx = colOfNode[nodeId] ?? -1;
    const syncGroup = (selector) => {
      stage.querySelectorAll(selector).forEach((el, i) => {
        el.classList.toggle("is-now", i === activeIdx);
        if (activeIdx >= 0 && i < activeIdx) el.classList.add("is-done");
      });
    };
    syncGroup(".sm-phase");
    syncGroup(".tl-stop");
    syncGroup(".lane");
  }

  function stepFlowTo(k) {
    const f = s.flow || [];
    if (!f[k] || !els[f[k]]) return;
    els[f[k]].classList.add("lit");
    hld.querySelectorAll(".node.now").forEach((n) => n.classList.remove("now"));
    els[f[k]].classList.add("now");
    const wrapEl = hld.closest(".hld-wrap");
    if (wrapEl && wrapEl.scrollWidth > wrapEl.clientWidth + 4) {
      const nr = els[f[k]].getBoundingClientRect(), wr = wrapEl.getBoundingClientRect();
      wrapEl.scrollBy({ left: nr.left - wr.left - (wrapEl.clientWidth - nr.width) / 2, behavior: "smooth" });
    }
    syncPhaseForNode(f[k]);
    if (k > 0) {
      const i = findEdgeIdx(f[k - 1], f[k]), e = s.edges[i];
      paths.forEach((p) => { if (p?.classList.contains("flow")) p.classList.replace("flow", "done"); });
      if (paths[i]) { paths[i].classList.add("flow"); packet(paths[i]); }
      $("#flowtxt").textContent = `Step ${k + 1} of ${f.length} · ${smName(byId[f[k - 1]])} → ${smName(byId[f[k]])}`;
    } else {
      $("#flowtxt").textContent = `Step 1 of ${f.length} · ${smName(byId[f[0]])}`;
    }
  }

  function play() {
    clearBoard();
    const f = s.flow || [];
    $("#flowtxt").textContent = "";
    f.forEach((_, k) => { timers.push(setTimeout(() => stepFlowTo(k), k * 1300)); });
  }

  $("#replay").onclick = () => { userPinned = false; closePop(); play(); };

  Object.entries(els).forEach(([id, nodeEl]) => {
    const open = () => {
      if (popFor === id && !pop.hidden) { closePop(); return; }
      userPinned = true;
      hld.querySelectorAll(".node").forEach((o) => o.classList.remove("sel"));
      nodeEl.classList.add("sel");
      const selCol = colOfNode[id] ?? -1;
      stage.querySelectorAll(".sm-phase, .tl-stop, .lane").forEach((ph) => {
        ph.classList.toggle("is-sel", Number(ph.dataset.phase) === selCol);
      });
      popFor = id;
      showNodeDetail(byId[id], nodeEl);
    };
    nodeEl.onclick = open;
    nodeEl.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
  function focusPhaseTrigger(el, scrollChart) {
    const ids = (el.dataset.nodes || "").split(",").filter((id) => els[id]);
    if (!ids.length) return;
    const targetId = ids.find((id) => byId[id]?.crux) || ids[0];
    skipDockScroll = Boolean(scrollChart);
    if (popFor !== targetId || pop.hidden) els[targetId]?.click();
    skipDockScroll = false;
    if (scrollChart) stage.querySelector(".sm-chart")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  stage.querySelectorAll(".tl-stop").forEach((tl) => {
    tl.onclick = () => focusPhaseTrigger(tl, false);
  });
  stage.querySelectorAll(".sm-phase").forEach((ph) => {
    const go = () => focusPhaseTrigger(ph, true);
    ph.onclick = go;
    ph.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
  });

  // Sync diagram steps to neural audio narration while playing
  let lastAudioStep = -1;
  audioChoreo = (frac) => {
    if (!s.flow?.length) return;
    const step = Math.min(s.flow.length - 1, Math.floor(frac * s.flow.length));
    if (step !== lastAudioStep) {
      if (step === 0) clearBoard();
      lastAudioStep = step;
      stepFlowTo(step);
    }
  };

  setTimeout(() => { if (!playing) play(); }, 450);
}

// ---- Scene 2: Plain-English Hype Check (verdict, stage ladder, claim vs reality, what to watch) ----
function wireCrux(s) {
  stage.querySelectorAll(".caveat-ask, .hc-ask").forEach((b) => {
    b.onclick = () => askQuestion(b.dataset.ask, true);
  });
  const seq = [...stage.querySelectorAll(".hc-seq")];
  if (!seq.length) return;
  let last = -1;
  audioChoreo = (frac) => {
    const k = Math.min(seq.length - 1, Math.floor(frac * seq.length));
    if (k === last) return;
    last = k;
    seq.forEach((el, i) => el.classList.toggle("hc-lit", i === k));
  };
}

// ---- Scene 3: "Today vs. Smarter Approach" Dual-Track Workflow Diff + Next-Move Card ----
function wireAdvantage(s) {
  const dirs = Array.isArray(s.directions) ? s.directions : [];
  const host = stage.querySelector("#adv-stage");
  if (!host || !dirs.length) return;

  let curDir = 0, bypassOn = false, userPinned = false;

  function renderDir(dIdx, manual = false) {
    if (manual) userPinned = true;
    curDir = Math.min(Math.max(dIdx, 0), dirs.length - 1);
    stage.querySelectorAll(".adv-tab").forEach((b, i) => {
      const on = i === curDir;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    });

    const d = dirs[curDir];
    const oldS = (d.oldWay?.steps || []).slice(0, 3);
    const newS = (d.newWay?.steps || []).slice(0, 3);
    const bp = d.blueprint || {};

    const stepConnector = (dashed) =>
      `<div class="wf-conn" aria-hidden="true"><svg viewBox="0 0 24 26" width="20" height="22">` +
      `<path d="M12 2v19M7 16l5 6 5-6" fill="none" stroke="currentColor" stroke-width="1.6" ${dashed ? 'stroke-dasharray="3 3"' : ""} stroke-linecap="round" stroke-linejoin="round"/>` +
      `</svg></div>`;

    host.innerHTML =
      `<div class="adv-diff${bypassOn ? " bypass-on" : ""}">` +
        `<div class="wf-track wf-old">` +
          `<div class="wf-head">` +
            `<span class="wf-tag wf-tag-old">Today's typical approach</span>` +
            `<h3 class="wf-title">${esc(d.oldWay?.headline || "Conventional approach")}</h3>` +
          `</div>` +
          `<div class="wf-chain">` +
            oldS.map((txt, i) => {
              const roleCls = i === 1 ? "wf-node-trap" : i === 2 ? "wf-node-leak" : "wf-node-entry";
              const icon = i === 1 ? "⚠" : i === 2 ? "✕" : "01";
              return (i > 0 ? stepConnector(true) : "") +
                `<div class="wf-node ${roleCls}"><span class="wf-badge">${icon}</span><span class="wf-txt">${esc(txt)}</span></div>`;
            }).join("") +
          `</div>` +
          `<div class="wf-foot wf-foot-old"><b>The problem:</b> ${esc(d.oldWay?.friction || "")}</div>` +
        `</div>` +

        `<div class="wf-track wf-new">` +
          `<div class="wf-head">` +
            `<div class="wf-head-row">` +
              `<span class="wf-tag wf-tag-new">A smarter approach</span>` +
              `</div>` +
            `<h3 class="wf-title">${esc(d.newWay?.headline || "Breakthrough workflow")}</h3>` +
          `</div>` +
          `<div class="wf-chain">` +
            newS.map((txt, i) => {
              const roleCls = i === 1 ? "wf-node-lever" : i === 2 ? "wf-node-win" : "wf-node-smart";
              const icon = i === 1 ? "★" : i === 2 ? "✓" : "01";
              return (i > 0 ? stepConnector(false) : "") +
                `<div class="wf-node ${roleCls}"><span class="wf-badge">${icon}</span><span class="wf-txt">${esc(txt)}</span></div>`;
            }).join("") +
          `</div>` +
          `<div class="wf-foot wf-foot-new"><b>What changes:</b> ${esc(d.newWay?.delta || "")}</div>` +
        `</div>` +
      `</div>` +

      `<div class="diag-explainer diag-explainer-adv"><span class="dex-tag">✦ The quick take</span><p class="dex-txt">${esc(d.diffExplainer || s.advExplainer || buildFallbackDiffExplainer(d))}</p></div>` +

      `<div class="blueprint-card">` +
        `<div class="bp-top">` +
          `<span class="sec-kicker">Your next move · for <b>${esc(cleanPersona(d.persona))}</b></span>` +
          `<div class="bp-actions">` +
            `<button type="button" class="ghost-btn" id="bp-copy">Copy checklist</button>` +
            `<button type="button" class="ghost-btn" id="bp-adapt">Ask how to apply this →</button>` +
          `</div>` +
        `</div>` +
        `<div class="bp-grid">` +
          `<div class="bp-row"><span class="bp-lbl">Do this</span><p>${esc(bp.move || "")}</p></div>` +
          `<div class="bp-meta">` +
            `<div class="bp-cell"><span class="bp-lbl">Track this</span><code>${esc(bp.metric || "")}</code></div>` +
            guardrailCells(bp.guardrail) +
          `</div>` +
        `</div>` +
        (bp.artifact ? `<pre class="bp-artifact">${esc(bp.artifact)}</pre>` : "") +
      `</div>`;


    host.querySelector("#bp-copy").onclick = async () => {
      const md = [
        `### ${ep.headline} — for ${cleanPersona(d.persona)}`,
        `- **Today (${d.oldWay?.headline}):** ${(d.oldWay?.steps || []).join(" → ")} (${d.oldWay?.friction})`,
        `- **Smarter approach (${d.newWay?.headline}):** ${(d.newWay?.steps || []).join(" → ")} (${d.newWay?.delta})`,
        `- **Do this:** ${bp.move}`,
        `- **Track this:** ${bp.metric}`,
        `- **${guardrailText(bp.guardrail)}**`,
        bp.artifact ? `\n\`\`\`\n${bp.artifact}\n\`\`\`` : "",
        `Source: ${ep.source?.url || location.href}`,
      ].filter(Boolean).join("\n");
      try {
        await navigator.clipboard.writeText(md);
        showJumpToast("Checklist copied to clipboard ✓");
      } catch {
        showJumpToast("Could not access clipboard");
      }
    };

    host.querySelector("#bp-adapt").onclick = () => {
      askQuestion(`How would I apply "${d.newWay?.headline}" as a ${cleanPersona(d.persona)}, and when should I skip it?`, true);
    };
  }

  stage.querySelectorAll(".adv-tab").forEach((btn) => {
    btn.onclick = () => renderDir(Number(btn.dataset.d), true);
  });
  renderDir(0, false);

  audioChoreo = (frac) => {
    if (userPinned || dirs.length < 2) return;
    const target = Math.min(dirs.length - 1, Math.floor(frac * dirs.length));
    if (target !== curDir) renderDir(target, false);
  };
}

addEventListener("resize", () => { window.__closePop?.(); if (typeof window.__relayout === "function") window.__relayout(); });

// Keyboard shortcuts: Left/Right for chapters, 1/2/3 for active visualizer tabs
document.addEventListener("keydown", (e) => {
  if (!ep || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  if (e.key === "ArrowRight") show(idx + 1);
  else if (e.key === "ArrowLeft") show(idx - 1);
  else if (["1", "2", "3"].includes(e.key)) {
    const k = Number(e.key) - 1;
    const tab = stage.querySelectorAll(".regime-tab, .adv-tab")[k];
    if (tab) tab.click();
  }
});

// Voice: 1) Studio neural audio on a single DOM-mounted reused Audio element (adopts live homepage audio seamlessly when transitioning), 2) browser voice.
const audioEl = adoptedBoot?.audioEl || document.createElement("audio");
audioEl.preload = "auto";
audioEl.playsInline = true;
audioEl.setAttribute("playsinline", "");
audioEl.setAttribute("webkit-playsinline", "");
audioEl.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-99px;top:-99px;";
if (!audioEl.parentNode) document.body.appendChild(audioEl);

const R_SVG_PLAY = `<svg class="btn-ico-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 5.5c0-.76.84-1.22 1.48-.81l9.05 5.72c.6.38.6 1.26 0 1.64l-9.05 5.72c-.64.41-1.48-.05-1.48-.81V5.5Z" fill="currentColor"/></svg>`;
const R_SVG_PAUSE = `<svg class="btn-ico-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="7.1" y="5.3" width="3.1" height="13.4" rx="1.4" fill="currentColor"/><rect x="13.8" y="5.3" width="3.1" height="13.4" rx="1.4" fill="currentColor"/></svg>`;
const R_SVG_SPIN = `<svg class="btn-ico-svg ico-spin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="32 20"/></svg>`;
function setPlayBtn(mode, label) {
  const btn = $("#play");
  if (!btn) return;
  const svg = mode === "pause" ? R_SVG_PAUSE : mode === "spin" ? R_SVG_SPIN : R_SVG_PLAY;
  btn.innerHTML = `${svg}<span>${label}</span>`;
}
setPlayBtn("play", "Listen");

const readerBlobCache = new Map();
let readerAbortCtrl = null;
let readerKeepAliveUri = "";
function getReaderKeepAliveWavUri() {
  if (readerKeepAliveUri) return readerKeepAliveUri;
  // 1.0s 24 kHz 16-bit mono WAV with ±2 LSB (-84 dBFS) inaudible dither, looped during /api/tts fetch
  // so iOS Safari WebKit never drops HTMLAudioElement user-gesture authorization across 10-15s synthesis.
  const sr = 24000, samples = 24000;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const putStr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  putStr(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); putStr(8, "WAVE"); putStr(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  putStr(36, "data"); v.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    v.setInt16(44 + i * 2, (i & 1) ? 2 : -2, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  readerKeepAliveUri = `data:audio/wav;base64,${btoa(bin)}`;
  return readerKeepAliveUri;
}

function startReaderSilentKeepAlive() {
  audioEl.onplaying = null;
  audioEl.onended = null;
  audioEl.onerror = null;
  audioEl.loop = true;
  audioEl.src = getReaderKeepAliveWavUri();
  audioEl.play().catch(() => {});
}

function activateReaderAudioSession() {
  if ("audioSession" in navigator) {
    try { navigator.audioSession.type = "playback"; } catch {}
  }
  audioEl.muted = false;
  audioEl.volume = 1;
}

audioEl.ontimeupdate = () => {
  if (audioEl.loop || String(audioEl.src || "").startsWith("data:")) return;
  if (audioEl.duration > 0.5) {
    const frac = audioEl.currentTime / audioEl.duration;
    if (audioChoreo) audioChoreo(frac);
    if (ep) bumpReadingProgress(Math.max(0.48, frac));
  }
};
let activeUtterance = null, speakTimer = null, pausedKey = null, speakReqId = 0;
const prewarmedTtsUrls = new Set();

function curSceneKey() { return ep ? `${ep.id}:${idx}:${curLang}` : ""; }

function voicesForLang(lang) {
  const vs = ("speechSynthesis" in window) ? speechSynthesis.getVoices() : [];
  const code = String(lang || "en").toLowerCase();
  const base = code.split("-")[0];
  const exact = vs.filter((v) => String(v.lang || "").toLowerCase().replace("_", "-") === code);
  const pool = exact.length ? exact : vs.filter((v) => String(v.lang || "").toLowerCase().startsWith(base));
  const rank = (v) => (/natural|neural|online/i.test(v.name) ? 100 : 0) + (/premium|enhanced/i.test(v.name) ? 80 : 0) + (/google/i.test(v.name) ? 40 : 0);
  return [...pool].sort((a, b) => rank(b) - rank(a));
}
speechSynthesis.onvoiceschanged = () => {};

function stopVoice({ keepUnlockedAudio = false } = {}) {
  speakReqId++;
  pausedKey = null;
  clearTimeout(speakTimer);
  clearTimeout(timer);
  if (readerAbortCtrl) {
    try { readerAbortCtrl.abort(); } catch {}
    readerAbortCtrl = null;
  }
  try { speechSynthesis.cancel(); } catch {}
  audioEl.onplaying = null;
  audioEl.onended = null;
  audioEl.onerror = null;
  if (!keepUnlockedAudio) {
    audioEl.loop = false;
    audioEl.pause();
  }
  activeUtterance = null;
  if ($("#play") && !playing) setPlayBtn("play", "Listen");
}
function pauseVoice() {
  speakReqId++;
  clearTimeout(speakTimer);
  clearTimeout(timer);
  if (readerAbortCtrl) {
    try { readerAbortCtrl.abort(); } catch {}
    readerAbortCtrl = null;
  }
  if (audioEl.src && !audioEl.src.startsWith("data:") && !audioEl.ended && audioEl.currentTime > 0) {
    audioEl.loop = false;
    audioEl.pause();
    pausedKey = curSceneKey();
    return true;
  }
  if (activeUtterance && "speechSynthesis" in window && speechSynthesis.speaking) {
    speechSynthesis.pause();
    pausedKey = curSceneKey();
    return true;
  }
  stopVoice();
  return false;
}
const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause|短暂的?停顿|长停顿|停顿|轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气|深呼吸|清嗓)>/gi;
const stripVocalTags = (s) => String(s || "").replace(VOCAL_TAG_RE, " ").replace(/\|mhm\|/gi, " ").replace(/[ \t]{2,}/g, " ").trim();

function stripSpeakerTags(text) {
  return stripVocalTags(String(text || "").replace(/^\s*(Ava|Brian|艾娃|布莱恩)\s*[:：]\s*/gim, ""));
}

function formatTranscriptHtml(text) {
  const cleanedText = String(text || "").replace(VOCAL_TAG_RE, "").replace(/\|mhm\|/gi, "").replace(/[ \t]{2,}/g, " ");
  const lines = cleanedText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const hasSpeakers = lines.some((l) => /^(Ava|Brian|艾娃|布莱恩)\s*[:：]/i.test(l));
  if (!hasSpeakers) return `<p class="tr-plain">${esc(cleanedText.trim())}</p>`;
  return `<div class="dlg-list">` + lines.map((line) => {
    const m = line.match(/^(Ava|Brian|艾娃|布莱恩)\s*[:：]\s*([\s\S]*)$/i);
    if (!m) return `<div class="dlg-turn"><span class="dlg-txt">${esc(line)}</span></div>`;
    const rawSpk = m[1];
    const isAva = /^(ava|艾娃)$/i.test(rawSpk);
    const label = isAva ? "Ava" : "Brian";
    const roleTip = isAva ? "Ava · Grounded Reality-Check Host" : "Brian · Systems & Engineering Host";
    return `<div class="dlg-turn"><span class="dlg-spk ${isAva ? "spk-ava" : "spk-brian"}" title="${roleTip}">${label}</span><span class="dlg-txt">${esc(m[2].trim())}</span></div>`;
  }).join("") + `</div>`;
}

function buildTtsUrl(lang, dialogueText) {
  const clean = String(dialogueText || "").trim().slice(0, 3200);
  return `/api/tts?v=6&lang=${encodeURIComponent(lang || "en")}&text=${encodeURIComponent(clean)}`;
}

function buildSceneTtsUrl(sceneIdx, lang) {
  if (curDomain?.id && ep?.id) {
    return `/api/tts?v=6&lang=${encodeURIComponent(lang || "en")}&d=${encodeURIComponent(curDomain.id)}&ep=${encodeURIComponent(ep.id)}&scene=${sceneIdx}`;
  }
  const dlg = getCachedDialogue(ep?.scenes?.[sceneIdx], sceneIdx, lang) || String(ep?.scenes?.[sceneIdx]?.narration || "");
  return buildTtsUrl(lang, dlg);
}

function getCachedDialogue(scene, sceneIdx, lang) {
  if (!scene) return "";
  if (!lang || lang === "en") return String(scene.narration || "").trim();
  const pre = scene.i18n?.[lang];
  if (pre && isCompleteTranslation(scene.narration, pre, lang)) return String(pre).trim();
  if (ep?.id) {
    try {
      const cached = localStorage.getItem(`zephyr_tr_v4_${lang}_${ep.id}_${sceneIdx}`);
      if (cached && isCompleteTranslation(scene.narration, cached, lang)) return cached.trim();
    } catch {}
  }
  return "";
}

function prewarmSceneAudio(sceneIdx, lang = curLang) {
  if (!ep?.scenes?.[sceneIdx] || !hasNeuralTts(lang)) return;
  const url = buildSceneTtsUrl(sceneIdx, lang);
  if (!url || prewarmedTtsUrls.has(url) || readerBlobCache.has(url)) return;
  if (prewarmedTtsUrls.size > 60) prewarmedTtsUrls.clear();
  prewarmedTtsUrls.add(url);
  fetch(url, { priority: "low" })
    .then((r) => (r.ok ? r.blob() : null))
    .then((b) => {
      if (b && b.size >= 512 && !readerBlobCache.has(url)) {
        readerBlobCache.set(url, URL.createObjectURL(b));
      }
    })
    .catch(() => {});
}

// Multi-turn browser speechSynthesis fallback for ~160 ultra-rare dialects (or offline mode)
function speakBrowserDualHost(dialogueText, lang, done, myReqId) {
  audioEl.loop = false;
  try { audioEl.pause(); } catch {}
  const plain = stripSpeakerTags(dialogueText);
  if (!("speechSynthesis" in window)) {
    timer = setTimeout(done, Math.max(4000, plain.length * 60));
    return;
  }
  const lines = String(dialogueText || "")
    .replace(/([^\n])\s+(?=(?:Ava|Brian|艾娃|布莱恩)\s*[:：])/gi, "$1\n")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const turns = lines.map((line, i) => {
    const m = line.match(/^(Ava|Brian|艾娃|布莱恩)\s*[:：]\s*([\s\S]*)$/i);
    if (m) return { isAva: /^(ava|艾娃)$/i.test(m[1]), body: stripVocalTags(m[2]) };
    return { isAva: i % 2 === 0, body: stripVocalTags(line) };
  }).filter((t) => t.body);

  const pool = voicesForLang(lang);
  const femVoice = pool[0] || null;
  const maleVoice = pool.find((v) => v !== femVoice) || femVoice;
  let tIdx = 0;

  const nextTurn = () => {
    if (myReqId !== speakReqId || !playing) return;
    if (tIdx >= turns.length) {
      activeUtterance = null;
      if ($("#play") && playing) setPlayBtn("pause", "Pause");
      done();
      return;
    }
    const turn = turns[tIdx++];
    const u = new SpeechSynthesisUtterance(turn.body);
    u.lang = lang || "en-US";
    const chosen = turn.isAva ? femVoice : maleVoice;
    if (chosen) u.voice = chosen;
    u.rate = turn.isAva ? 1.05 : 1.03;
    u.pitch = turn.isAva ? 1.08 : 0.90;
    u.onend = () => { speakTimer = setTimeout(nextTurn, 140); };
    u.onerror = () => { activeUtterance = null; done(); };
    activeUtterance = u;
    if ($("#play") && playing) setPlayBtn("pause", "Pause");
    speechSynthesis.resume();
    speechSynthesis.speak(u);
  };
  speakTimer = setTimeout(nextTurn, 40);
}

function playNeuralAudioUrl(url, fallbackDialogue, lang, done, myReqId, allowApiRetry = false, startOffsetSec = 0, autoPlay = true) {
  activateReaderAudioSession();
  if ($("#play") && playing) setPlayBtn("spin", "Studio voices…");
  if (ep?.scenes?.length > 1) {
    prewarmSceneAudio((idx + 1) % ep.scenes.length, lang);
  }

  const startBlobPlayback = (blobUrl) => {
    audioEl.loop = false;
    let didSeek = !(startOffsetSec > 0.25);
    const applyInitialSeek = () => {
      if (didSeek) return;
      if (audioEl.readyState >= 1 && Number.isFinite(audioEl.duration) && audioEl.duration > 0.5) {
        const target = Math.min(Math.max(0, startOffsetSec - 0.15), Math.max(0, audioEl.duration - 0.35));
        try {
          audioEl.currentTime = target;
          didSeek = Math.abs(audioEl.currentTime - target) < 1.0;
        } catch {}
      }
    };
    if (!didSeek) {
      audioEl.addEventListener("loadedmetadata", applyInitialSeek, { once: true });
      audioEl.addEventListener("canplay", applyInitialSeek, { once: true });
    }
    audioEl.onplaying = () => {
      applyInitialSeek();
      if (myReqId === speakReqId && $("#play") && playing) setPlayBtn("pause", "Pause");
    };
    audioEl.onended = () => {
      if (myReqId !== speakReqId) return;
      done();
    };
    audioEl.onerror = () => {
      if (myReqId !== speakReqId) return;
      if (allowApiRetry && hasNeuralTts(lang)) {
        playNeuralAudioUrl(buildTtsUrl(lang, fallbackDialogue), fallbackDialogue, lang, done, myReqId, false);
        return;
      }
      speakBrowserDualHost(fallbackDialogue, lang, done, myReqId);
    };
    audioEl.src = blobUrl;
    if (!autoPlay) {
      audioEl.load();
      playing = false;
      pausedKey = curSceneKey();
      setPlayBtn("play", "Resume");
      return;
    }
    audioEl.play().catch((err) => {
      if (myReqId !== speakReqId || err?.name === "AbortError") return;
      console.warn("audio play blocked:", err?.name || err);
      playing = false;
      pausedKey = curSceneKey();
      setPlayBtn("play", "Resume");
    });
  };

  if (readerBlobCache.has(url)) {
    startBlobPlayback(readerBlobCache.get(url));
    return;
  }

  const t0 = Date.now();
  const ac = new AbortController();
  readerAbortCtrl = ac;
  (async () => {
    try {
      const res = await fetch(url, { signal: ac.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (!blob || blob.size < 512) throw new Error("Empty audio");
      if (readerBlobCache.size >= 18) {
        const k0 = readerBlobCache.keys().next().value;
        const u0 = readerBlobCache.get(k0);
        readerBlobCache.delete(k0);
        try { URL.revokeObjectURL(u0); } catch {}
      }
      const blobUrl = URL.createObjectURL(blob);
      readerBlobCache.set(url, blobUrl);
      if (myReqId !== speakReqId || (!playing && autoPlay)) return;
      startBlobPlayback(blobUrl);
    } catch (err) {
      if (myReqId !== speakReqId || err?.name === "AbortError") return;
      audioEl.loop = false;
      if (allowApiRetry && hasNeuralTts(lang)) {
        playNeuralAudioUrl(buildTtsUrl(lang, fallbackDialogue), fallbackDialogue, lang, done, myReqId, false);
        return;
      }
      speakBrowserDualHost(fallbackDialogue, lang, done, myReqId);
    }
  })();
}

function speak(text, done, legacyAudio, { keepUnlockedAudio = false } = {}) {
  stopVoice({ keepUnlockedAudio });
  const myReqId = ++speakReqId;
  const scene = ep?.scenes?.[idx];
  const lang = curLang || "en";
  const baseText = stripSpeakerTags(text);
  if (!$("#voice").checked) return void (timer = setTimeout(done, Math.max(4000, baseText.length * 60)));

  if (hasNeuralTts(lang)) {
    const useLegacy = Boolean(lang === "en" && legacyAudio);
    const url = useLegacy ? legacyAudio : buildSceneTtsUrl(idx, lang);
    const fallbackDlg = getCachedDialogue(scene, idx, lang) || text;
    return void playNeuralAudioUrl(url, fallbackDlg, lang, done, myReqId, useLegacy);
  }

  const cachedDlg = getCachedDialogue(scene, idx, lang);
  if (cachedDlg) {
    return void speakBrowserDualHost(cachedDlg, lang, done, myReqId);
  }

  // Translation for `lang` is not cached yet: translate first, then speak in native language
  if ($("#play") && playing) setPlayBtn("spin", "Translating…");
  translateText(text, lang).then((translated) => {
    if (myReqId !== speakReqId || !playing) return;
    const dlg = translated || text;
    if (hasNeuralTts(lang)) {
      playNeuralAudioUrl(buildTtsUrl(lang, dlg), dlg, lang, done, myReqId);
    } else {
      speakBrowserDualHost(dlg, lang, done, myReqId);
    }
  }).catch(() => {
    if (myReqId !== speakReqId || !playing) return;
    speakBrowserDualHost(text, "en", done, myReqId);
  });
}

let curLang = adoptedBoot?.lang || sessionHandoff?.lang || localStorage.getItem(LANG_STORAGE) || "en";
let trReqId = 0;

function langOptionsHtml() {
  return buildLangOptionsHtml(curLang);
}

function isCompleteTranslation(src, tr, tl) {
  if (!src || !tr) return false;
  const sLen = String(src).trim().length;
  const tLen = String(tr).trim().length;
  const isCjk = /^(zh|ja|ko)/i.test(tl);
  return tLen >= sLen * (isCjk ? 0.21 : 0.52);
}

async function translateOneTurn(text, tl) {
  try {
    const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const r = await fetch(u);
    if (r.ok) {
      const d = await r.json();
      const out = (d?.[0] || []).map((seg) => seg?.[0] || "").join("").trim();
      if (out) return out;
    }
  } catch {}
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [text];
  const parts = [];
  for (const sent of sentences) {
    const clean = sent.trim();
    if (!clean) continue;
    const r2 = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=${encodeURIComponent("en|" + tl)}`);
    if (!r2.ok) throw new Error("Translation unavailable");
    const d2 = await r2.json();
    const piece = d2?.responseData?.translatedText?.trim();
    if (piece) parts.push(piece);
  }
  return parts.join(" ").trim();
}

async function translateText(text, tl) {
  if (!text || tl === "en") return "";
  const cacheKey = `zephyr_tr_v4_${tl}_${ep.id}_${idx}`;
  const cached = localStorage.getItem(cacheKey);
  if (cached && isCompleteTranslation(text, cached, tl)) return cached;

  // Fast server-cached conversational translation (avoids browser CORS / HTTP 429 rate-limits on iOS Safari)
  if (curDomain?.id && ep?.id) {
    try {
      const srvUrl = `/api/tts?v=6&mode=translate&lang=${encodeURIComponent(tl)}&d=${encodeURIComponent(curDomain.id)}&ep=${encodeURIComponent(ep.id)}&scene=${idx}`;
      const sr = await fetch(srvUrl);
      if (sr.ok) {
        const sj = await sr.json();
        if (sj?.text && isCompleteTranslation(text, sj.text, tl)) {
          try { localStorage.setItem(cacheKey, sj.text); } catch {}
          return sj.text;
        }
      }
    } catch {}
  }

  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const hasSpeakers = lines.some((l) => /^(Ava|Brian)\s*[:：]/i.test(l));
  let full = "";
  if (hasSpeakers) {
    const outLines = [];
    for (const line of lines) {
      const m = line.match(/^(Ava|Brian)\s*[:：]\s*([\s\S]*)$/i);
      if (m) {
        const tr = await translateOneTurn(stripVocalTags(m[2]), tl);
        outLines.push(`${m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()}: ${tr}`);
      } else {
        outLines.push(await translateOneTurn(stripVocalTags(line), tl));
      }
    }
    full = outLines.join("\n");
  } else {
    full = await translateOneTurn(text, tl);
  }

  if (full) {
    try { localStorage.setItem(cacheKey, full); } catch {}
    return full;
  }
  throw new Error("Translation unavailable");
}

async function renderTranscript(s) {
  const box = stage.querySelector(".tr-sub");
  if (!box) return;
  document.querySelectorAll(".lang-select, #header-lang").forEach((sel) => { sel.value = curLang; });
  syncHeaderLangPill(curLang);
  if (curLang === "en") {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  const prebaked = s.i18n?.[curLang];
  if (prebaked && isCompleteTranslation(s.narration, prebaked, curLang)) {
    box.innerHTML = formatTranscriptHtml(prebaked);
    return;
  }
  const reqId = ++trReqId;
  box.innerHTML = `<span class="tr-loading">Translating…</span>`;
  try {
    const translated = await translateText(s.narration, curLang);
    if (reqId !== trReqId) return;
    box.innerHTML = formatTranscriptHtml(translated);
  } catch {
    if (reqId !== trReqId) return;
    box.innerHTML = prebaked ? formatTranscriptHtml(prebaked) : `<span class="tr-loading">Could not load translation right now.</span>`;
  }
}

function setLang(code) {
  curLang = code;
  localStorage.setItem(LANG_STORAGE, code);
  document.querySelectorAll(".lang-select, #header-lang").forEach((sel) => { sel.value = curLang; });
  syncHeaderLangPill(curLang);
  if (ep) {
    renderTranscript(ep.scenes[idx]);
    if (playing) speak(ep.scenes[idx].narration, onSceneAudioDone, ep.scenes[idx].audio);
  }
}

function syncHeroStatusUi() {
  const bar = $("#hero-actions"), pinBtn = $("#pin-btn"), statBtn = $("#read-status-btn"), meterFill = $("#read-meter-fill");
  if (!bar || !ep) return;
  bar.hidden = false;
  const pinned = isPinned(curDomain.id, ep.id);
  if (pinBtn) {
    pinBtn.classList.toggle("on", pinned);
    pinBtn.setAttribute("aria-pressed", String(pinned));
    pinBtn.innerHTML = pinned ? `★ Pinned` : `☆ Pin article`;
  }
  const { pct, status } = getProgress(curDomain.id, ep.id);
  if (statBtn) {
    statBtn.className = `read-status-btn ${pct >= 100 ? "is-done" : pct > 0 ? "is-active" : ""}`;
    statBtn.innerHTML = `${renderHeroRingSvg(pct)}<span>${esc(status)} · <b>${pct}%</b></span>`;
  }
  if (meterFill) meterFill.style.width = `${pct}%`;
}

function bumpReadingProgress(depth = 0.45, forcePct = null) {
  if (!ep) return;
  recordProgress(curDomain.id, ep.id, {
    chapterIdx: idx,
    totalChapters: ep.scenes?.length || 3,
    chapterDepth: depth,
    forcePct,
  });
  syncHeroStatusUi();
}

function computeScrollDepth() {
  if (!stage) return 0.45;
  const r = stage.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;
  if (r.height <= 0) return 0.45;
  const seenPx = Math.min(r.height, Math.max(0, vh - r.top));
  return Math.min(1, Math.max(0.45, seenPx / Math.max(1, r.height * 0.88)));
}

window.addEventListener("scroll", () => {
  if (ep) bumpReadingProgress(computeScrollDepth());
}, { passive: true });

window.addEventListener("zephyr:pins", () => {
  syncHeroStatusUi();
  renderMoreStories();
});
window.addEventListener("zephyr:progress", () => {
  syncHeroStatusUi();
});

function onSceneAudioDone() {
  pausedKey = null;
  bumpReadingProgress(1);
  if (!playing) return;
  if (idx < ep.scenes.length - 1) show(idx + 1);
  else if (isPhone()) advanceToNextDomain();
  else show(0);
}

function show(i) {
  const matchAdopted = Boolean(
    pendingAdopted && i === 0 && pendingAdopted.d === curDomain.id && pendingAdopted.ep === ep?.id
  );
  const adoptInfo = matchAdopted ? pendingAdopted : null;
  if (matchAdopted) pendingAdopted = null;
  const keepLiveAudio = Boolean(
    adoptInfo?.hasRealAudio && audioEl.src && !audioEl.src.startsWith("data:") && !audioEl.ended
  );

  const matchSession = Boolean(
    !adoptInfo && pendingSessionHandoff && i === 0 &&
    pendingSessionHandoff.d === curDomain.id && pendingSessionHandoff.ep === ep?.id
  );
  const sessInfo = matchSession ? pendingSessionHandoff : null;
  if (matchSession) pendingSessionHandoff = null;

  if (!keepLiveAudio) {
    stopVoice();
  }
  idx = (i + ep.scenes.length) % ep.scenes.length;
  const s = ep.scenes[idx];
  audioChoreo = null;
  window.__relayout = null;
  window.__closePop = null;
  timers.forEach(clearTimeout); timers = [];

  const chapterBar =
    `<nav class="chapter-tabs" aria-label="Briefing chapters">` +
      ep.scenes.map((sc, k) => {
        const lbl = CHAPTER_LABELS[sc.type] || sc.title;
        return `<button type="button" class="ch-tab${k === idx ? " on" : ""}" data-ch="${k}"><span class="ch-idx">${k + 1}</span><span>${esc(lbl)}</span></button>`;
      }).join("") +
    `</nav>`;

  stage.innerHTML = "";
  stage.append(el(
    `<div class="scene">` +
      chapterBar +
      `<div class="scene-head"><h2>${esc(displayTitle(s))}</h2><span class="scene-num">${idx + 1} / ${ep.scenes.length}</span></div>` +
      `${(renderers[s.type] || renderers.problem)(s)}` +
      `<div class="caption">` +
        `<div class="tr-head"><span class="tr-label">Audio transcript</span><select class="lang-select scene-lang" aria-label="Transcript language">${langOptionsHtml()}</select></div>` +
        `<div class="tr-en">${formatTranscriptHtml(s.narration || "")}</div>` +
        `<div class="tr-sub" dir="auto" hidden></div>` +
      `</div>` +
    `</div>`
  ));

  stage.querySelectorAll(".ch-tab").forEach((b) => { b.onclick = () => show(Number(b.dataset.ch)); });
  stage.querySelector(".scene-lang").onchange = (ev) => setLang(ev.target.value);
  renderTranscript(s);
  document.querySelectorAll(".dot").forEach((d, k) => d.classList.toggle("on", k === idx));

  if (s.type === "system" || s.type === "hld") wireSystem(s);
  else if (s.type === "crux") wireCrux(s);
  else if (s.type === "legacy_crux" || s.type === "algorithm") {
    stage.querySelectorAll(".caveat-ask").forEach((b) => { b.onclick = () => askQuestion(b.dataset.ask, true); });
  } else if (s.type === "advantage") {
    wireAdvantage(s);
  }

  stage.querySelectorAll(".signal-pill[data-ask]").forEach((b) => {
    b.onclick = () => askQuestion(`Explain the significance of: ${b.dataset.ask}`, true);
  });

  bumpReadingProgress(computeScrollDepth());

  if (keepLiveAudio && adoptInfo) {
    if (adoptInfo.state === "playing" && !audioEl.paused) {
      playing = true;
      pausedKey = null;
      setPlayBtn("pause", "Pause");
      audioEl.onplaying = () => { if (playing) setPlayBtn("pause", "Pause"); };
      audioEl.onended = onSceneAudioDone;
      audioEl.onerror = () => onSceneAudioDone();
      if (audioEl.duration > 0.5 && audioChoreo) {
        audioChoreo(audioEl.currentTime / audioEl.duration);
      }
      if (ep?.scenes?.length > 1) prewarmSceneAudio(1, curLang);
    } else {
      playing = false;
      pausedKey = curSceneKey();
      setPlayBtn("play", "Resume");
      audioEl.onended = onSceneAudioDone;
    }
    return;
  }

  if (adoptInfo && !adoptInfo.hasRealAudio && adoptInfo.state === "playing") {
    playing = true;
    playNeuralAudioUrl(adoptInfo.ttsUrl, s.narration, curLang, onSceneAudioDone, ++speakReqId, true);
    return;
  }

  if (sessInfo && sessInfo.ttsUrl) {
    playing = Boolean(sessInfo.wasPlaying);
    playNeuralAudioUrl(
      sessInfo.ttsUrl, s.narration, curLang, onSceneAudioDone, ++speakReqId, true,
      Number(sessInfo.currentTime) || 0, Boolean(sessInfo.wasPlaying)
    );
    return;
  }

  if (playing) {
    speak(s.narration, onSceneAudioDone, s.audio);
  }
}

function setPlaying(p) {
  playing = p;
  if (!p) {
    const canResume = pauseVoice();
    setPlayBtn("play", canResume ? "Resume" : "Listen");
    return;
  }
  activateReaderAudioSession();
  setPlayBtn("pause", "Pause");
  const s = ep?.scenes?.[idx];
  if (!s) return;
  if (pausedKey === curSceneKey() && $("#voice").checked) {
    if (audioEl.src && !audioEl.src.startsWith("data:") && audioEl.paused && !audioEl.ended && audioEl.currentTime > 0) {
      audioEl.onended = onSceneAudioDone;
      audioEl.play().catch(() => speak(s.narration, onSceneAudioDone, s.audio));
      return;
    }
    if (activeUtterance && "speechSynthesis" in window && speechSynthesis.paused) {
      speechSynthesis.resume();
      return;
    }
  }
  // First stop any prior timers/utterances BEFORE starting the keep-alive loop,
  // so speak() does NOT synchronously call audioEl.pause() and kill iOS user-gesture unlock!
  stopVoice({ keepUnlockedAudio: false });
  if ($("#voice").checked) {
    startReaderSilentKeepAlive();
  }
  speak(s.narration, onSceneAudioDone, s.audio, { keepUnlockedAudio: true });
}

function updateMediaSession() {
  if (!("mediaSession" in navigator) || !ep) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: ep.headline,
      artist: `zephyrbrief · ${curDomain.name}`,
      ...(ep.image ? { artwork: [{ src: new URL(ep.image, location.href).href }] } : {}),
    });
  } catch {}
}

function showJumpToast(text) {
  let toast = $("#jump-toast");
  if (toast) toast.remove();
  toast = el(`<div id="jump-toast" class="jump-toast" role="status">${esc(text)}</div>`);
  document.body.append(toast);
  setTimeout(() => toast.classList.add("out"), 2400);
  setTimeout(() => toast.remove(), 2800);
}
window.__zbToast = showJumpToast;

async function switchDomain(next, { push = true, toast = false } = {}) {
  curDomain = next;
  setActiveDomain(next, "read.html");
  $("#arch").href = `archive.html?d=${curDomain.id}`;
  if (push) history.pushState({ d: curDomain.id }, "", `?d=${curDomain.id}`);
  if (toast) showJumpToast(`Up next · ${curDomain.name}`);
  await loadEpisode(null);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function advanceToNextDomain() {
  await switchDomain(nextDomain(curDomain), { push: true, toast: true });
}

function parseEpDate(item) {
  const t = Date.parse(item?.generatedAt || "");
  if (!Number.isNaN(t)) return new Date(t);
  const m = String(item?.id || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2})(?:-(\d{2}))?/);
  if (m) return new Date(`${m[1]}T${m[2]}:${m[3] || "00"}:00Z`);
  return null;
}

function formatPtStamp(item) {
  const dt = parseEpDate(item);
  if (!dt || Number.isNaN(dt.getTime())) return String(item?.id || "");
  return dt.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

async function loadEpisode(want) {
  const epUrl = `episodes/${curDomain.id}/${want ? encodeURIComponent(want) : "latest"}.json`;
  const r = await fetch(epUrl, { cache: "no-store" });
  if (!r.ok) {
    if (playing && isPhone()) return advanceToNextDomain();
    $("#headline").textContent = curDomain.name;
    $("#meta").textContent = "Pending";
    stage.innerHTML = '<div class="scene"><p class="caption">No briefing has been published for this topic yet. Check back at the top of the hour.</p></div>';
    return;
  }
  ep = normalizeEpisode(await r.json());
  await loadGlossary(curDomain.id, ep.scenes?.[0]?.glossary);
  document.title = `${curDomain.name} — ${ep.headline} · zephyrbrief`;
  $("#headline").textContent = ep.headline;
  const srcLink = ep.source?.url ? `<a href="${esc(ep.source.url)}" target="_blank" rel="noopener">${esc(ep.source.title)}</a>` : esc(ep.source?.title || "");
  $("#meta").innerHTML = `${esc(curDomain.name)} · ${esc(formatPtStamp(ep))} · ${srcLink}`;
  const cover = $("#cover");
  if (cover) {
    if (ep.image) {
      cover.hidden = false;
      cover.innerHTML = `<img src="${esc(ep.image)}" alt="${esc(ep.headline)}" loading="eager" referrerpolicy="no-referrer">`;
      $("#hero").classList.add("has-art");
    } else {
      cover.hidden = true;
      cover.innerHTML = "";
      $("#hero").classList.remove("has-art");
    }
  }
  const dots = $("#dots");
  dots.innerHTML = "";
  dots.append(...ep.scenes.map((sc, i) => {
    const d = el(`<div class="dot" title="${esc(CHAPTER_LABELS[sc.type] || sc.title)}"></div>`);
    d.onclick = () => show(i);
    return d;
  }));
  $("#ask-thread").innerHTML = "";
  initAsk();
  updateMediaSession();
  const pinBtn = $("#pin-btn"), statBtn = $("#read-status-btn");
  if (pinBtn) {
    pinBtn.onclick = () => {
      const nowPinned = togglePin({
        domainId: curDomain.id,
        domainName: curDomain.name,
        domainColor: curDomain.color,
        epId: ep.id,
        headline: ep.headline,
        source: ep.source?.title || "",
        image: ep.image || "",
      });
      showJumpToast(nowPinned ? "Pinned to Saved articles ★" : "Removed from Saved");
    };
  }
  if (statBtn) {
    statBtn.onclick = () => {
      const { pct } = getProgress(curDomain.id, ep.id);
      if (pct >= 100) {
        showJumpToast("Reading status reset to active chapter");
        bumpReadingProgress(0.45, Math.round(((idx + 0.5) / Math.max(1, ep.scenes.length)) * 100));
      } else {
        showJumpToast("Marked 100% read ✓");
        bumpReadingProgress(1, 100);
      }
    };
  }
  const shareBtn = $("#share-btn");
  if (shareBtn) {
    shareBtn.onclick = () => {
      const bar = $("#article-bar");
      bar?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => bar?.querySelector(".ab-share")?.click(), 380);
    };
  }
  mountArticleBar($("#article-bar"), { domain: curDomain, ep, hook: ep.scenes?.[0]?.explain?.oneLine || ep.scenes?.[0]?.hook || "" });
  show(0);
  setTimeout(() => prewarmSceneAudio(0, curLang), 500);
  mountDigestSignup("#digest-slot", { topic: curDomain.id, domainName: curDomain.name, variant: "inline", source: "reader" });
  renderSponsorSlot("#sponsor-slot", { domainId: curDomain.id });
  renderMoreStories();
}

// ---- Domain Archive Feed ("Earlier in <Domain>") with Medium-style thumbnails ----
const archiveCache = new Map();

function formatEpTimestamp(id) {
  const dPart = String(id || "").slice(0, 10);
  const tPart = String(id || "").slice(11);
  const time = tPart ? (tPart.includes("-") ? tPart.replace("-", ":") : `${tPart}:00`) : "";
  const dt = new Date(`${dPart}T00:00:00Z`);
  const mon = Number.isNaN(dt.getTime()) ? dPart : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return time ? `${mon} · ${time} UTC` : mon;
}

async function renderMoreStories() {
  const wrap = $("#more-stories"), grid = $("#story-grid"), titleEl = $("#more-title"), allLink = $("#more-all");
  if (!wrap || !grid) return;
  const dom = curDomain;
  if (titleEl) titleEl.textContent = `Earlier in ${dom.name}`;
  if (allLink) allLink.href = `archive.html?d=${encodeURIComponent(dom.id)}`;

  let list = archiveCache.get(dom.id);
  if (!list) {
    try {
      const r = await fetch(`episodes/${dom.id}/index.json`, { cache: "no-store" });
      list = r.ok ? await r.json() : [];
    } catch {
      list = [];
    }
    archiveCache.set(dom.id, list);
  }
  if (curDomain.id !== dom.id) return;

  // Deduplicate by URL & headline, and exclude the currently open episode
  const seenKeys = new Set([
    (ep?.url || ep?.source?.url || "").toLowerCase(),
    (ep?.headline || "").toLowerCase(),
  ].filter(Boolean));
  const uniquePast = [];
  for (const item of [...list].sort((a, b) => String(b.id).localeCompare(String(a.id)))) {
    if (!item || item.id === ep?.id) continue;
    const uKey = String(item.url || "").toLowerCase();
    const hKey = String(item.headline || "").toLowerCase();
    if ((uKey && seenKeys.has(uKey)) || (hKey && seenKeys.has(hKey))) continue;
    if (uKey) seenKeys.add(uKey);
    if (hKey) seenKeys.add(hKey);
    uniquePast.push(item);
  }

  if (allLink) {
    allLink.textContent = uniquePast.length > 8 ? `View all ${uniquePast.length + 1} in ${dom.name} →` : `Full ${dom.name} archive →`;
  }
  if (!uniquePast.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  grid.innerHTML = uniquePast.slice(0, 8).map((item) => {
    const parts = String(item.source || "").split(" — ");
    const pub = parts.length > 1 ? parts[parts.length - 1] : dom.name;
    const srcHeadline = parts.length > 1 ? parts.slice(0, -1).join(" — ") : (item.source || "");
    const thumb = item.image
      ? `<div class="story-thumb"><img src="${esc(item.image)}" alt="${esc(item.headline)}" loading="lazy" referrerpolicy="no-referrer"></div>`
      : "";
    const pinned = isPinned(dom.id, item.id);
    const { pct } = getProgress(dom.id, item.id);
    return (
      `<div class="story-card-wrap">` +
        `<a class="story-card" href="read.html?d=${esc(dom.id)}&ep=${encodeURIComponent(item.id)}" data-ep="${esc(item.id)}">` +
          `<div class="story-copy">` +
            `<div class="story-meta"><span class="t-dot" style="--c:${esc(dom.color)}"></span><b>${esc(formatPtStamp(item))}</b><span>· ${esc(pub)}</span></div>` +
            `<h3 class="story-h">${esc(item.headline)}</h3>` +
            (srcHeadline && srcHeadline.toLowerCase() !== String(item.headline).toLowerCase() ? `<p class="story-p">${esc(srcHeadline)}</p>` : "") +
            `<div class="story-foot">${renderProgressBadgeHtml(pct)}<span>· Audio</span></div>` +
          `</div>` +
          thumb +
        `</a>` +
        `<button type="button" class="card-pin-btn story-pin-btn${pinned ? " on" : ""}" data-ep="${esc(item.id)}" aria-label="${pinned ? "Unpin article" : "Pin article"}" title="${pinned ? "Pinned" : "Pin to favorites"}">${pinned ? "★" : "☆"}</button>` +
      `</div>`
    );
  }).join("");

  grid.querySelectorAll(".story-pin-btn").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hit = uniquePast.find((x) => x.id === btn.dataset.ep);
      if (!hit) return;
      const nowPinned = togglePin({
        domainId: dom.id,
        domainName: dom.name,
        domainColor: dom.color,
        epId: hit.id,
        headline: hit.headline,
        source: hit.source || "",
        image: hit.image || "",
      });
      showJumpToast(nowPinned ? "Pinned to Saved articles ★" : "Removed from Saved");
    };
  });

  grid.querySelectorAll(".story-card").forEach((card) => {
    card.onclick = async (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const targetEp = card.dataset.ep;
      history.pushState({ d: dom.id, ep: targetEp }, "", `?d=${encodeURIComponent(dom.id)}&ep=${encodeURIComponent(targetEp)}`);
      await loadEpisode(targetEp);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  });
}

(async () => {
  const want = new URLSearchParams(location.search).get("ep");
  $("#prev").onclick = () => show(idx - 1);
  $("#next").onclick = () => show(idx + 1);
  $("#play").onclick = () => setPlaying(!playing);
  const fl = $("#footer-lang");
  if (fl) { fl.innerHTML = langOptionsHtml(); fl.onchange = (ev) => setLang(ev.target.value); }
  const hl = $("#header-lang");
  if (hl) {
    if (!hl.options.length) hl.innerHTML = langOptionsHtml();
    hl.value = curLang;
    syncHeaderLangPill(curLang);
    hl.onchange = (ev) => setLang(ev.target.value);
  }
  window.addEventListener("popstate", async () => {
    if (!/read\.html$/i.test(location.pathname)) {
      stopVoice();
      location.reload();
      return;
    }
    const sp = new URLSearchParams(location.search);
    const id = sp.get("d");
    const wantEp = sp.get("ep");
    const target = DOMAINS.find((d) => d.id === id) || DOMAINS[0];
    if (target.id !== curDomain.id) {
      curDomain = target;
      setActiveDomain(target, "read.html");
      $("#arch").href = `archive.html?d=${curDomain.id}`;
    }
    await loadEpisode(wantEp);
  });
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", () => setPlaying(true));
      navigator.mediaSession.setActionHandler("pause", () => setPlaying(false));
      navigator.mediaSession.setActionHandler("nexttrack", () => advanceToNextDomain());
    } catch {}
  }
  mountStreakChip();
  mountGlossaryTips();
  window.addEventListener("zephyr:streak", (e) => { if (e.detail?.first) showJumpToast(`🔥 ${e.detail.streak}-day streak${e.detail.milestone ? " — milestone!" : ""} Come back tomorrow to keep it going`); });
  mountSavedDrawer({
    onSelectArticle: async (dId, epId) => {
      const target = DOMAINS.find((d) => d.id === dId) || curDomain;
      if (target.id !== curDomain.id) {
        curDomain = target;
        setActiveDomain(target, "read.html");
        $("#arch").href = `archive.html?d=${curDomain.id}`;
      }
      history.pushState({ d: curDomain.id, ep: epId }, "", `?d=${encodeURIComponent(curDomain.id)}&ep=${encodeURIComponent(epId)}`);
      await loadEpisode(epId);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });
  await loadEpisode(want);
  initPushAlerts();

  if (!want) {
    setInterval(async () => {
      try {
        const res = await fetch(`episodes/${curDomain.id}/latest.json`, { cache: "no-store" });
        if (!res.ok) return;
        const fresh = await res.json();
        if (fresh?.id && fresh.id !== ep.id && !$("#fresh-bar")) {
          const bar = el(`<div id="fresh-bar" class="fresh-bar"><span>New hourly briefing available: <b>${esc(fresh.headline)}</b></span><button type="button" class="primary">Refresh</button></div>`);
          bar.querySelector("button").onclick = () => location.reload();
          $("#hero").before(bar);
        }
      } catch {}
    }, 5 * 60 * 1000);
  }
})();

// ---- News-Specific Follow-up Q&A (zero API keys, instant story-grounded synthesis + live Wikipedia & primary source context) ----
function initAsk() {
  const chips = [];
  const s0 = ep.scenes[0], s1 = ep.scenes[1], s2 = ep.scenes[2];

  // 1) Prioritize genuine news-specific questions from ep.faq
  for (const fq of ep.faq || []) {
    if (fq?.q && chips.length < 3) chips.push(fq.q);
  }
  // 2) Add the story's concrete counterfactual stress-test question
  if (s0?.stress?.label && !chips.includes(s0.stress.label) && chips.length < 4) {
    chips.push(s0.stress.label);
  }
  // 3) Add a story-specific caveat or direction question if room remains
  if (chips.length < 4 && (s1?.caveat || s1?.gotcha)) {
    chips.push(`What is the biggest limitation or risk in "${ep.headline}"?`);
  }
  if (chips.length < 4 && s2?.directions?.[0]?.newWay?.headline) {
    chips.push(`How does "${s2.directions[0].newWay.headline}" work in practice?`);
  }

  const input = $("#ask-input");
  if (input) {
    input.placeholder = chips[0] ? `e.g. ${chips[0]}` : `Ask anything about "${ep.headline}"…`;
  }

  $("#ask-chips").innerHTML = chips.slice(0, 4).map((c) => `<button type="button" class="ask-chip" data-q="${esc(c)}">${esc(c)}</button>`).join("");
  $("#ask-chips").querySelectorAll(".ask-chip").forEach((b) => b.onclick = () => askQuestion(b.dataset.q, false));

  $("#ask-form").onsubmit = (e) => {
    e.preventDefault();
    const q = $("#ask-input").value.trim();
    if (!q) return;
    $("#ask-input").value = "";
    askQuestion(q, false);
  };
}

function stripYesNoPrefixIfOpenQuestion(question, answer) {
  const isOpen = /^\s*(what|why|how|where|when|who|which|explain|describe|tell|compare|walk)\b/i.test(question);
  if (!isOpen) return answer;
  const cleaned = String(answer || "").replace(/^\s*(?:yes|no|yep|nope)\s*[.,!—:-]+\s*/i, "");
  return cleaned ? cleaned[0].toUpperCase() + cleaned.slice(1) : String(answer || "");
}

function localAnswer(q) {
  const ql = q.toLowerCase().trim();

  // 1) Diagram box button: Explain "<node>" in simple terms: what does it do here, and what could go wrong?
  const nodeMatch = q.match(/^explain\s+"([^"]+)"\s+in simple terms/i);
  if (nodeMatch) {
    const wantLabel = nodeMatch[1].toLowerCase().trim();
    const s0 = ep.scenes.find((x) => x.type === "system" || x.type === "hld") || ep.scenes[0];
    const nodes = s0?.nodes || [];
    const hit = nodes.find((n) => String(n.label || "").toLowerCase() === wantLabel || String(n.plainName || "").toLowerCase() === wantLabel);
    if (hit) {
      const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
      const outEdges = (s0.edges || []).filter((e) => e.from === hit.id && byId[e.to]);
      const inEdges = (s0.edges || []).filter((e) => e.to === hit.id && byId[e.from]);
      const plain = smPlain(hit);
      const intuition = hit.intuition && hit.intuition !== plain ? ` ${hit.intuition}` : "";
      const linkBits = [];
      if (inEdges.length) linkBits.push(`receives input from ${inEdges.map((e) => smName(byId[e.from])).join(" & ")}`);
      if (outEdges.length) linkBits.push(`drives ${outEdges.map((e) => `${smName(byId[e.to])}${e.label ? ` (${e.label})` : ""}`).join(", ")}`);
      const flowNote = linkBits.length ? ` In the diagram, this step ${linkBits.join(" and ")}.` : "";
      const parts = [`What it does — ${smName(hit)} (${hit.label}): ${plain}${intuition}${flowNote}`];
      const catchTxt = hit.constraint || hit.tradeoff || "";
      if (catchTxt) parts.push(`What could go wrong — ${catchTxt}`);
      if (hit.deep) parts.push(`Under the hood — ${hit.deep}`);
      return parts.join("\n\n");
    }
  }

  // 2) Hype Check button: Why is this rated "<level>"?
  if (/^why is this rated/i.test(q)) {
    const cx = ep.scenes.find((x) => x.type === "crux");
    if (cx) {
      const h = deriveHypeCheck(cx);
      const parts = [`${HC_LEVELS[h.level].label}: ${h.headline} ${h.why}`.trim()];
      if (h.shown) parts.push(`What's shown: ${h.shown}`);
      if (h.missing) parts.push(`Still unproven: ${h.missing}`);
      if (h.up) parts.push(`It gets stronger if: ${h.up}`);
      if (h.down) parts.push(`It falls apart if: ${h.down}`);
      return parts.join("\n\n");
    }
  }

  // 3) Hype Check "Challenge this →" button
  if (/^(what could invalidate this or go wrong:|explain the caveat:)/i.test(q)) {
    const cx = ep.scenes.find((x) => x.type === "crux" || x.type === "legacy_crux" || x.type === "algorithm");
    if (cx) {
      const parts = [];
      if (cx.caveat || cx.gotcha) parts.push(`Biggest catch — ${cx.caveat || cx.gotcha}`);
      if (cx.type === "crux") {
        const h = deriveHypeCheck(cx);
        if (h.missing) parts.push(`What's still unproven — ${h.missing}`);
        if (h.down) parts.push(`How this claim could fall apart — ${h.down}`);
      }
      if (parts.length) return parts.join("\n\n");
    }
  }

  // 4) What It Means "Ask how to apply this →" button
  const applyMatch = q.match(/^how would i apply\s+"([^"]+)"/i);
  if (applyMatch) {
    const wantHead = applyMatch[1].toLowerCase().trim();
    const adv = ep.scenes.find((x) => x.type === "advantage");
    const dir = (adv?.directions || []).find((d) => String(d.newWay?.headline || "").toLowerCase() === wantHead);
    if (dir) {
      const bp = dir.blueprint || {};
      const parts = [];
      if (bp.move) parts.push(`Do this (${cleanPersona(dir.persona)}): ${bp.move}${dir.newWay?.delta ? ` ${dir.newWay.delta}` : ""}`);
      if (dir.diffExplainer) parts.push(`Why it beats "${dir.oldWay?.headline || "the typical routine"}": ${dir.diffExplainer}`);
      if (bp.metric) parts.push(`What to track: ${bp.metric}`);
      if (bp.guardrail) parts.push(guardrailText(bp.guardrail));
      if (parts.length) return parts.join("\n\n");
    }
  }

  // 5) Signal pill click: Explain the significance of: <value> — <label>
  const sigMatch = q.match(/^explain the significance of:\s*([\s\S]+)$/i);
  if (sigMatch) {
    const rawSig = sigMatch[1].trim();
    const s0 = ep.scenes[0];
    const cx = ep.scenes.find((x) => x.type === "crux");
    const parts = [`Key figure (${rawSig}): ${s0?.explain?.oneLine || s0?.hook || ep.headline}`];
    if (cx) {
      const h = deriveHypeCheck(cx);
      if (h.shown) parts.push(`Evidence context: ${h.shown}`);
      if (h.missing) parts.push(`Keep in mind: ${h.missing}`);
    }
    return parts.join("\n\n");
  }

  // 6) Exact or near-exact FAQ match
  if (ep.faq?.length) {
    const exact = ep.faq.find((f) => f.q && (f.q.toLowerCase() === ql || ql.includes(f.q.toLowerCase().slice(0, 28))));
    if (exact) return stripYesNoPrefixIfOpenQuestion(q, exact.a);
  }

  const STOP = new Set(["tell", "more", "about", "what", "why", "how", "does", "the", "and", "for", "this", "with", "explain", "significance", "from", "that", "into", "when", "where", "could", "would", "biggest", "limitation", "work", "practice", "simple", "terms", "here", "wrong"]);
  const words = ql.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
  const score = (txt) => {
    const t = String(txt || "").toLowerCase();
    return words.reduce((acc, w) => acc + (t.includes(w) ? (w.length > 5 ? 2 : 1) : 0), 0);
  };

  const candidates = [];
  for (const f of ep.faq || []) {
    candidates.push({ sc: score(f.q) * 1.6 + score(f.a), text: stripYesNoPrefixIfOpenQuestion(q, f.a) });
  }
  for (const s of ep.scenes) {
    if (s.stress) {
      const boost = /what if|stress|fail|break|saturate|shock/i.test(ql) ? 3 : 0;
      candidates.push({ sc: score(s.stress.label + " " + s.stress.detail) + boost, text: `${s.stress.label} — ${s.stress.detail}` });
    }
    if (s.caveat || s.gotcha) {
      const boost = /limit|risk|caveat|wrong|invalidate|catch|downside|weakness/i.test(ql) ? 4 : 0;
      candidates.push({ sc: score(s.caveat || s.gotcha) + boost, text: `Biggest catch: ${s.caveat || s.gotcha}` });
    }
    if (s.maturity?.evidenceNote) {
      const boost = /evidence|trial|study|sample|prove|mature|stage|human|mouse/i.test(ql) ? 3 : 0;
      candidates.push({ sc: score(s.maturity.evidenceNote) + boost, text: `Evidence basis: ${s.maturity.evidenceNote}` });
    }
    for (const x of s.signals || []) {
      candidates.push({ sc: score(x.value + " " + x.label) * 1.4, text: `${x.value} (${x.label}): ${s.explain?.oneLine || s.hook || s.narration}` });
    }
    for (const n of s.nodes || []) {
      const labelHit = ql.includes(String(n.label || "").toLowerCase()) || (n.plainName && ql.includes(String(n.plainName).toLowerCase())) ? 8 : 0;
      candidates.push({ sc: score(n.label + " " + (n.plainName || "") + " " + (n.plain || "") + " " + (n.mechanism || n.tip || "")) + labelHit, text: `${n.plainName || n.label} (${n.label}): ${n.plain || n.mechanism || n.tip} The catch: ${n.constraint || n.tradeoff || ""}` });
    }
    for (const d of s.directions || []) {
      candidates.push({ sc: score(d.persona + " " + d.newWay?.headline + " " + d.blueprint?.move), text: `For ${cleanPersona(d.persona)} (${d.newWay?.headline}): ${d.blueprint?.move} (${d.newWay?.delta}) ${guardrailText(d.blueprint?.guardrail)}` });
    }
  }

  const ranked = candidates.filter((c) => c.sc > 0 && c.text).sort((a, b) => b.sc - a.sc);
  const picked = [];
  for (const r of ranked) {
    if (!picked.some((p) => p.slice(0, 40) === r.text.slice(0, 40))) picked.push(r.text);
    if (picked.length >= 2) break;
  }
  if (picked.length) return picked.join("\n\n");
  return `${ep.scenes[0]?.explain?.oneLine || ep.scenes[0]?.hook || ep.headline} ${ep.scenes[1]?.caveat || ep.scenes[2]?.tldr || ""}`.trim();
}

async function wikiLookup(q) {
  const clean = q.replace(/^(tell me more about|explain the significance of|what is the biggest limitation or risk in):\s*/i, "").replace(/[—"?]/g, " ").trim();
  const query = `${clean} ${curDomain.name}`.slice(0, 110);
  const url = `https://en.wikipedia.org/w/api.php?origin=*&action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json`;
  const r = await fetch(url);
  if (!r.ok) return [];
  const d = await r.json();
  return (d.query?.search || []).map((x) => ({
    title: x.title,
    snippet: x.snippet.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, "_"))}`,
  }));
}

async function askQuestion(q, scroll) {
  const thread = $("#ask-thread");
  const item = el(`<article class="qa-item"><div class="qa-q">${esc(q)}</div><div class="qa-a"><span class="qa-loading">Analyzing briefing…</span></div></article>`);
  thread.prepend(item);
  if (scroll) $("#ask").scrollIntoView({ behavior: "smooth", block: "start" });

  const searchTerm = `${q.replace(/^(tell me more about|explain the significance of):\s*/i, "")} ${ep.headline}`.trim();
  const srcBtn = ep.source?.url ? `<a href="${esc(ep.source.url)}" target="_blank" rel="noopener">Primary source →</a>` : "";
  const quickLinks = `<div class="qa-links">` +
    srcBtn +
    `<a href="https://scholar.google.com/scholar?q=${encodeURIComponent(searchTerm)}" target="_blank" rel="noopener">Google Scholar →</a>` +
    `<a href="https://www.google.com/search?q=${encodeURIComponent(searchTerm)}" target="_blank" rel="noopener">Web Search →</a>` +
    `</div>`;

  const body = item.querySelector(".qa-a");
  const base = localAnswer(q);
  let wiki = [];
  if (!/^(why is this rated|explain "|what could invalidate this|explain the caveat:|how would i apply "|explain the significance of:)/i.test(q)) {
    try { wiki = await wikiLookup(q); } catch {}
  }
  const wikiHtml = wiki.length ? `<div class="qa-wiki"><b>Related reference context</b>${wiki.map((w) => `<a href="${esc(w.url)}" target="_blank" rel="noopener"><span>${esc(w.title)}</span> — ${esc(w.snippet)}…</a>`).join("")}</div>` : "";
  body.innerHTML = base.split(/\n\n+/).map((p) => `<p>${esc(p)}</p>`).join("") + wikiHtml + quickLinks;
}

// ---- Native Web Push Alerts (tapping notification opens zephyrbrief directly) ----
function urlBase64ToUint8Array(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function initPushAlerts() {
  const btn = $("#alerts-btn");
  if (!btn) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isIos && !window.matchMedia("(display-mode: standalone)").matches) {
      btn.textContent = "Add to Home for alerts";
      btn.onclick = () => showJumpToast("Tap Share → Add to Home Screen, then open zephyrbrief to enable alerts");
    } else {
      btn.hidden = true;
    }
    return;
  }
  async function openFromPushUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, location.href);
      const id = u.searchParams.get("d");
      const target = DOMAINS.find((d) => d.id === id);
      if (target && target.id !== curDomain.id) await switchDomain(target, { push: true, toast: true });
    } catch {}
  }

  async function checkPendingNav() {
    if ("caches" in window) {
      try {
        const c = await caches.open("zephyr-nav");
        const hit = await c.match("/__pending_nav");
        if (hit) {
          const data = await hit.json();
          await c.delete("/__pending_nav");
          if (data?.url && Date.now() - (data.ts || 0) < 300_000) return openFromPushUrl(data.url);
        }
      } catch {}
    }
    try {
      const r = await fetch("/api/subscribe", { cache: "no-store" });
      if (!r.ok) return;
      const { lastPush } = await r.json();
      const seenTs = Number(localStorage.getItem("zephyr_last_push_ts") || 0);
      if (lastPush?.url && lastPush.ts > seenTs && Date.now() - lastPush.ts < 10 * 60_000) {
        localStorage.setItem("zephyr_last_push_ts", String(lastPush.ts));
        await openFromPushUrl(lastPush.url);
      }
    } catch {}
  }

  const scheduleNavCheck = () => { checkPendingNav(); setTimeout(checkPendingNav, 350); setTimeout(checkPendingNav, 1000); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleNavCheck(); });
  window.addEventListener("focus", scheduleNavCheck);
  scheduleNavCheck();

  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    reg.update().catch(() => {});
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "open-url" && e.data.url) openFromPushUrl(e.data.url);
    });
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      btn.textContent = "Alerts on ✓";
      btn.classList.add("active");
      fetch("/api/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(existing.toJSON()),
      }).catch(() => {});
    }
    btn.onclick = async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return showJumpToast("Please allow notifications in phone Settings");
        const { publicKey } = await (await fetch("/api/subscribe")).json();
        if (!publicKey) return showJumpToast("Alerts not configured on this host");
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
        const r = await fetch("/api/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
        if (!r.ok) throw new Error("save failed");
        btn.textContent = "Alerts on ✓";
        btn.classList.add("active");
        showJumpToast("Direct zephyrbrief alerts enabled!");
      } catch (e) {
        showJumpToast("Could not enable alerts: " + e.message);
      }
    };
  } catch {}
}
