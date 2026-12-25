// Hourly pipeline, per domain: Curated frontier feeds -> filter junk -> enrich abstracts
// -> Gemini picks best breakthrough & writes 3-scene Flowchart-First interactive briefing JSON
// (1. system -> 2. crux -> 3. advantage) -> validate & epistemic safety gate -> neural TTS -> publish.
// Run: GEMINI_API_KEY=... node pipeline/generate.mjs [domainId|all] [--force]    (Node 20+, zero dependencies)
import { writeFile, mkdir, readFile, readdir } from "node:fs/promises";
import { lintEpisode, loadSkillSection } from "./quality.mjs";
import { polishEpisode } from "./polish.mjs";
import { assignDynamicMatchedPhoto, pruneOldDynamicPhotos } from "./photo-match.mjs";

const TEXT_MODELS = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-3.7-flash"];
const KEY = process.env.GEMINI_API_KEY;
const FORCE = process.argv.includes("--force");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const gen = (model, body) =>
  fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${KEY}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
  }).then((r) => r.json());

async function genWithFallback(models, body) {
  let lastErr = "all models failed";
  for (const m of models) {
    try {
      const r = await gen(m, body);
      if (!r.error && r.candidates?.[0]?.content?.parts?.length) return { model: m, res: r };
      lastErr = `${m}: ${r.error?.message || "empty response"}`;
    } catch (e) {
      lastErr = `${m}: ${e.message}`;
    }
    await sleep(1000);
  }
  throw new Error(lastErr);
}

// Quality skills (.agents/skills/*): their "Generation checklist" sections are injected into the prompt,
// and their "Review rubric" sections drive the editor pass below — one source of truth for humans and the pipeline.
const QUALITY_MODE = process.env.QUALITY_CRITIC || "auto"; // auto | always | off
const SKILL_CHECKLISTS = (await Promise.all(["system-map-quality", "hype-check-quality", "what-it-means-quality", "explanation-quality", "glossary-quality"]
  .map(async (n) => `[${n}]\n${await loadSkillSection(n, "Generation checklist")}`))).join("\n\n");

const domains = JSON.parse(await readFile("domains.json", "utf8"));
const arg = process.argv.slice(2).find((a) => !a.startsWith("--")) || "all";
const wantSet = arg === "all" ? null : new Set(arg.split(",").map((s) => s.trim()).filter(Boolean));
const todo = wantSet ? domains.filter((d) => wantSet.has(d.id)) : domains;
if (!todo.length) throw new Error("unknown domain " + arg);

// Per-domain epistemic lenses calibrated across all 18 domains (from 5-agent specialist panel debate)
const DOMAIN_LENSES = {
  ai: {
    lanes: "Context & Input -> Router / Compiler -> Model & KV Memory -> Verifier & Runtime (or Training: Data Curation -> Post-Train / RL Loop -> Reward Verifier -> Deployed Policy)",
    badges: "INPUT, COMPILER, ROUTER, MODEL, KV MEMORY, VERIFIER, RUNTIME, POLICY",
    rungs: ["1 · Theory / Preprint", "2 · Synthetic Benchmark", "3 · Open Code / Weights", "4 · Production API", "5 · Industry Standard"],
    gauges: ["Eval Rigor", "Latency & Compute Tax", "Failure Determinism"],
    personas: ["01 · AI App Builder", "02 · Infra & Cost Owner", "03 · Eval & Arch Lead"],
  },
  cybersecurity: {
    lanes: "Adversary & Surface -> Trust Boundary Gate (set boundary:true) -> Execution / Crypto Core -> Protected Assets",
    badges: "ADVERSARY, SURFACE, TRUST GATE, CRYPTO, SANDBOX, DETECTOR, ASSET",
    rungs: ["1 · Math Theory", "2 · Lab PoC", "3 · Weaponized Exploit", "4 · Active Wild CVE", "5 · Patched / Standard"],
    gauges: ["Exploitability", "Attacker Effort", "Patch Urgency"],
    personas: ["01 · CISO & Threat Lead", "02 · AppSec & Detection", "03 · Infra Maintainer"],
  },
  cloud: {
    lanes: "Edge & Traffic -> Control & Routing Plane -> Compute Execution -> State, WAL & Consensus",
    badges: "CLIENT, EDGE, ROUTER, WORKER, CACHE, CONSENSUS, STORAGE",
    rungs: ["1 · Architecture Paper", "2 · Single-Node Bench", "3 · Open Runtime", "4 · Multi-Region Prod", "5 · Battle-Tested Scale"],
    gauges: ["p99 Tail Latency", "Blast-Radius Isolation", "Infra Cost Efficiency"],
    personas: ["01 · Distributed Sys Eng", "02 · SRE & On-Call Lead", "03 · Platform FinOps"],
  },
  chips: {
    lanes: "Spec / Instruction Fetch -> Compute / Tensor Core -> SRAM & HBM Hierarchy -> Interconnect / Signoff",
    badges: "RTL SPEC, FETCH, CORE, SRAM / HBM, INTERCONNECT, CHECKER, FAB NODE",
    rungs: ["1 · Arch / EDA Paper", "2 · RTL / FPGA Sim", "3 · Test-Chip Silicon", "4 · Risk Production", "5 · High-Volume Mfg"],
    gauges: ["PPA / Bandwidth Gain", "Silicon Yield Readiness", "Toolchain Portability"],
    personas: ["01 · Silicon & Verification", "02 · AI Compute Buyer", "03 · Kernel & Compiler Eng"],
  },
  computer: {
    lanes: "Problem / Source Code -> Compiler / Formal Pass -> Kernel / Quantum Engine -> Verified Guarantee",
    badges: "SOURCE, TYPE / IR, COMPILER, SOLVER, KERNEL, QPU, GUARANTEE",
    rungs: ["1 · Formal Proof / Theory", "2 · Reference Prototype", "3 · Artifact Verified", "4 · Mainline Compiler/OS", "5 · Production Standard"],
    gauges: ["Soundness & Proof Depth", "Runtime Overhead", "Adoption Friction"],
    personas: ["01 · Systems Programmer", "02 · Formal / PL Architect", "03 · R&D Tech Lead"],
  },
  robotics: {
    lanes: "Sensors & Proprioception -> World Model & Planning -> Visuomotor Policy -> 1kHz Safety & Actuation",
    badges: "SENSOR, WORLD MODEL, VLA POLICY, 1KHZ SAFETY, ACTUATOR, ENVIRONMENT",
    rungs: ["1 · Physics Sim Only", "2 · Lab Demo", "3 · Warehouse Pilot", "4 · Untethered Fleet", "5 · Safety-Certified"],
    gauges: ["Sim-to-Real Survival", "On-Board Compute Fit", "Autonomy Reliability"],
    personas: ["01 · Controls & VLA Eng", "02 · Automation Ops Lead", "03 · Hardware Architect"],
  },
  neuro: {
    lanes: "Stimulus / Behavior -> Subcortical / Sensory Relay -> Circuit Dynamics -> Cognitive / Motor Readout (NEVER use software API/Database nodes)",
    badges: "STIMULUS, RELAY, CIRCUIT, SYNAPSE, MODULATOR, READOUT",
    rungs: ["1 · Model / Organoid", "2 · Animal Circuit", "3 · Human fMRI / EEG", "4 · Precision iEEG", "5 · Causal Clinical TMS"],
    gauges: ["Causal Resolution", "Measurement Fidelity", "Human Generalizability"],
    personas: ["01 · Clinical Neurologist", "02 · BCI & Neurotech Eng", "03 · Cognitive Practice"],
  },
  longevity: {
    lanes: "Aging Hallmark / Stressor -> Cellular / Epigenetic Sensor -> Immune & Tissue Loop -> Organ Healthspan (NEVER use SaaS nodes)",
    badges: "STRESSOR, SENSOR, SENESCENT, IMMUNE / SASP, BIO-CLOCK, ORGAN",
    rungs: ["1 · In Vitro Cell", "2 · Mouse Lifespan", "3 · Human Bio-Clock", "4 · Phase 1–2 Trial", "5 · Human Healthspan RCT"],
    gauges: ["Species Translation", "Effect vs. Noise", "Long-Term Safety"],
    personas: ["01 · Geroscience Researcher", "02 · Trial & Biomarker Lead", "03 · Healthspan Informed"],
  },
  nutrition: {
    lanes: "Dietary / Metabolic Input -> Gut Microbiome & Enteroendocrine -> Hormonal & Hepatic Axis -> Glycemic / Body-Comp Outcome (NEVER use SaaS nodes)",
    badges: "SUBSTRATE, MICROBIOME, GUT HORMONE, LIVER / ADIPOSE, RECEPTOR, PHENOTYPE",
    rungs: ["1 · In Vitro / Mechanistic", "2 · Rodent Feeding", "3 · Observational FFQ", "4 · Metabolic Ward Trial", "5 · Long-Term Human RCT"],
    gauges: ["Isocaloric Control Rigor", "Lean-Mass Preservation", "Real-World Adherence"],
    personas: ["01 · Metabolic Clinician", "02 · Clinical Nutritionist", "03 · Daily Metabolic Audit"],
  },
  bio: {
    lanes: "Perturbation / Driver -> Sequence or Trophic Base -> Cellular / Ecological Network -> Phenotype & Fitness (NEVER use SaaS nodes)",
    badges: "DRIVER, SEQUENCE, PROTEIN, PATHWAY, SPECIES, PHENOTYPE",
    rungs: ["1 · In Silico Design", "2 · Cell-Free / Culture", "3 · Model Organism", "4 · Bioreactor / Field", "5 · Replicated Wild / Scale"],
    gauges: ["On-Target Specificity", "Assay Precision", "Ecological / Scale Robustness"],
    personas: ["01 · Bio-Engineer", "02 · Assay & Genomics Lead", "03 · Translational Strategist"],
  },
  medical: {
    lanes: "Patient Cohort / Trigger -> Delivery & Pharmacology -> Target Organ / Pathway -> Clinical Endpoint & Safety (NEVER use SaaS/API nodes)",
    badges: "COHORT, THERAPY, RECEPTOR, PATHWAY, SAFETY GATE, ENDPOINT",
    rungs: ["1 · Preclinical Target", "2 · Animal Efficacy", "3 · Phase 1–2 Human", "4 · Phase 3 RCT", "5 · FDA / Guideline Standard"],
    gauges: ["Hard Endpoint Strength", "Absolute Risk Reduction", "Safety & Tolerability"],
    personas: ["01 · Practicing Clinician", "02 · Clinical Trial Designer", "03 · Patient & Advocate"],
  },
  "physical-therapy": {
    pickRule: "STRICTLY select musculoskeletal rehabilitation, biomechanics, tendinopathy, neuromuscular control, sports injury prevention, or exercise physiology stories. Skip unrelated GI, infectious disease, or generic hospital stories.",
    lanes: "Mechanical Load / Stimulus -> Mechanotransduction & Motor Control -> Tissue Remodeling -> Functional Force & Return-to-Play (NEVER use SaaS nodes)",
    badges: "MECH LOAD, MOTOR UNIT, SIGNALING, TENDON / MUSCLE, PAIN GATE, FUNCTION",
    rungs: ["1 · Cadaver / Tissue", "2 · Acute Lab Kinematics", "3 · Athletic / Rehab Cohort", "4 · Blinded Rehab RCT", "5 · Return-to-Play Standard"],
    gauges: ["Objective Force Fidelity", "Tissue Adaptation Signal", "Injury Recurrence Guard"],
    personas: ["01 · Rehab Clinician (PT)", "02 · Strength & Return Coach", "03 · Athlete Self-Check"],
  },
  chemistry: {
    lanes: "Feedstocks & Precursors -> Active Catalytic Site -> Intermediate & Separation -> Target Molecule / Material",
    badges: "PRECURSOR, CATALYST, INTERMEDIATE, SEPARATION, ELECTROLYTE, PRODUCT",
    rungs: ["1 · DFT / Simulation", "2 · mg Vial / Coin Cell", "3 · Gram Bench Flow", "4 · kg Pilot Reactor", "5 · Ton Industrial Plant"],
    gauges: ["Selectivity & Yield", "Energy / Solvent Penalty", "Catalyst Longevity"],
    personas: ["01 · Synthesis & Catalyst R&D", "02 · Process Scale-Up Eng", "03 · Materials Buyer"],
  },
  space: {
    lanes: "Launch / Cosmic Origin -> Transfer / Dynamical Coupling -> Spacecraft Subsystem or Propagation -> Mission / Survey Observable",
    badges: "LAUNCHER, ORBIT / FIELD, PROPULSION, PAYLOAD, SURVEY, OBSERVABLE",
    rungs: ["1 · Theoretical Model", "2 · Sim / Ground Vacuum", "3 · Suborbital / <3σ Hint", "4 · Flight Demo / 5σ Data", "5 · Operational Constellation"],
    gauges: ["Mass & Delta-v Margin", "Thermal / Radiation Survival", "Signal Confidence"],
    personas: ["01 · Mission & Flight Eng", "02 · Astro & Survey Analyst", "03 · Commercial Space Lead"],
  },
  physics: {
    lanes: "Excitation / Beam Prep -> Interaction Hamiltonian -> Emergent Quantum / Collective State -> Detector & Signature",
    badges: "BEAM / PUMP, HAMILTONIAN, QUANTUM STATE, SYMMETRY, DETECTOR, SIGNATURE",
    rungs: ["1 · Conjecture / Theory", "2 · Numerical Sim", "3 · <3σ Hint", "4 · 5σ Lab Discovery", "5 · Replicated Device"],
    gauges: ["Statistical Significance", "Coherence / Cryo Demand", "Reproducibility"],
    personas: ["01 · Experimental Physicist", "02 · Quantum / Device Eng", "03 · Theory & Falsification"],
  },
  energy: {
    lanes: "Resource / Feedstock -> Conversion & Storage -> Grid Integration & Policy -> Delivered Power & Emissions Loop",
    badges: "RESOURCE, CONVERSION, STORAGE, GRID, POLICY, LCOE / CARBON",
    rungs: ["1 · Lab Cell / Model", "2 · kW Prototype", "3 · MW Pilot Plant", "4 · First-of-a-Kind Grid", "5 · GW Bankable Parity"],
    gauges: ["$/MWh Cost Parity", "Mineral & Supply Chain", "Grid Firming Value"],
    personas: ["01 · Grid & Storage Planner", "02 · Project Finance & Infra", "03 · Climate Policy Analyst"],
  },
  startups: {
    lanes: "Cost / Tech Catalyst -> Startup Wedge vs. Incumbent -> Buyer Workflow & Budget -> Moat & Exit Flywheel (NEVER draw web-app CRUD diagrams)",
    badges: "CATALYST, LP / FUND, WEDGE, INCUMBENT, BUYER, MOAT",
    rungs: ["1 · VC Blog / Thesis", "2 · Seed Pitch / Waitlist", "3 · Early Design Partners", "4 · Repeatable ARR / Series B+", "5 · Category Profit Moat"],
    gauges: ["Moat Durability", "Incumbent Bundling Defense", "Unit Economics"],
    personas: ["01 · Founder & Operator", "02 · Enterprise Buyer", "03 · Venture IC Diligence"],
  },
  finance: {
    lanes: "Macro / Regulatory Trigger -> Balance Sheet / Custodian Plumbing -> Risk Gate / Leakage Vector -> Repricing & Contagion (NEVER draw web-app CRUD diagrams)",
    badges: "TRIGGER, INSTITUTION, CUSTODIAN, REGULATOR, LEAKAGE, REPRICING",
    rungs: ["1 · Market Commentary", "2 · Desk Anecdote", "3 · Historical Backtest", "4 · Live Cross-Market Data", "5 · Audited Filing / Enforcement"],
    gauges: ["Balance-Sheet Materiality", "Out-of-Sample Rigor", "Second-Order Contagion"],
    personas: ["01 · Risk & Quant Desk", "02 · Fintech & Bank Exec", "03 · Capital Allocator"],
  },
};

const JUNK_TITLE_RE = /^(author correction|publisher correction|erratum|corrigendum|retraction|retracted|expression of concern|reply to:|ask hn:|tell hn:|launch hn:)\b|\b(quiz of the week|crossword|wordoku|obituary|in memoriam|daily briefing:|sponsored:|best deals|promo code)\b|\(\d{4}\s*[–-]\s*\d{4}\)/i;
const LOW_SIGNAL_RE = /\b(customer stor|case study|webinar|podcast|newsletter|weekly roundup|deals of the|gift guide|sponsored)\b|\/customer-stories\//i;
const BOT_WALL_RE = /abuse-detection-apology|consent\.google|captcha|challenge-platform|access-denied|twitter\.com\/|x\.com\/|claude\.ai\/share\/|chatgpt\.com\/share\/|lemmy\.ml\//i;
const POPULAR_DOMAIN_RE = /(?:^|\.)(openai\.com|anthropic\.com|deepmind\.google|blog\.google|ai\.meta\.com|huggingface\.co|nvidia\.com|microsoft\.com|aws\.amazon\.com|cloudflare\.com|techcrunch\.com|theverge\.com|arstechnica\.com|wired\.com|technologyreview\.com|reuters\.com|bloomberg\.com|ft\.com|wsj\.com|nytimes\.com|bbc\.co\.uk|bbc\.com|theguardian\.com|cnbc\.com|economist\.com|nature\.com|science\.org|nejm\.org|thelancet\.com|statnews\.com|quantamagazine\.org|spectrum\.ieee\.org|spacenews\.com|tomshardware\.com|bleepingcomputer\.com|krebsonsecurity\.com|nasa\.gov|esa\.int|fda\.gov|home\.cern|federalreserve\.gov|canarymedia\.com|carbonbrief\.org|venturebeat\.com|semiengineering\.com|therobotreport\.com|crunchbase\.com|ycombinator\.com|a16z\.com|bmj\.com|acs\.org|chemistryworld\.com|physicsworld\.com|lifespan\.io|finextra\.com|techmeme\.com)$/i;

const decodeXml = (s) => String(s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'");
const strip = (s) => decodeXml(s).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const tag = (x, t) => strip((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [, ""])[1]);
const urlTag = (x, t) => decodeXml((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [, ""])[1]).trim();
const STOP_WORDS = new Set(["the","and","for","with","from","that","this","into","over","about","after","your","have","will","are","was","were","has","new","how","why","what","its","can","now","more","than","out","our","their","they","not","but","all","one","two","use","using","via","says","said","report","news"]);
const titleTokens = (t) => new Set(normTitle(t).split(" ").filter((w) => w.length >= 3 && !STOP_WORDS.has(w)));
function titleOverlap(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

const TIER_BONUS = { trending: 32, popular: 26, lab: 24, journal: 14, preprint: 0 };

let hnPoolPromise = null;
function getHnTrending() {
  if (!hnPoolPromise) {
    hnPoolPromise = (async () => {
      const cutoff = Math.floor(Date.now() / 1000) - 48 * 3600;
      const urls = [
        `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=points%3E50,created_at_i%3E${cutoff}&hitsPerPage=100`,
        `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=35`,
      ];
      const byId = new Map();
      const res = await Promise.allSettled(urls.map((u) => fetch(u, { signal: AbortSignal.timeout(10000) }).then((r) => r.json())));
      for (const r of res) {
        if (r.status !== "fulfilled" || !Array.isArray(r.value?.hits)) continue;
        for (const h of r.value.hits) {
          if (!h.url || !h.title || BOT_WALL_RE.test(h.url) || JUNK_TITLE_RE.test(h.title) || /\.(jpg|jpeg|png|gif|webp)$/i.test(h.url)) continue;
          const prev = byId.get(h.objectID);
          if (!prev || (h.points || 0) > prev.hnPoints) {
            byId.set(h.objectID, {
              sourceName: "Hacker News",
              tier: "trending",
              title: h.title.trim(),
              text: `${h.points || 0} points and ${h.num_comments || 0} comments on Hacker News.`,
              url: h.url,
              publishedAt: h.created_at_i ? h.created_at_i * 1000 : Date.now(),
              hnPoints: h.points || 0,
              hnComments: h.num_comments || 0,
            });
          }
        }
      }
      return [...byId.values()].sort((a, b) => b.hnPoints - a.hnPoints);
    })().catch(() => []);
  }
  return hnPoolPromise;
}

async function resolveAndEnrich(item) {
  let finalUrl = item.url;
  let extra = "";
  try {
    const r = await fetch(item.url, {
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (compatible; zephyrbrief/2.0; +https://zephyrbrief.com)" },
      signal: AbortSignal.timeout(8000),
    });
    if (r.url && !BOT_WALL_RE.test(r.url)) finalUrl = r.url;
    if (r.ok && (r.headers.get("content-type") || "").includes("html")) {
      const html = (await r.text()).slice(0, 140000);
      if (!BOT_WALL_RE.test(html.slice(0, 4000))) {
        const metas = [];
        for (const m of html.matchAll(/<meta\s+[^>]*?(?:name|property)=["'](citation_abstract|dc\.description|description|og:description)["'][^>]*?content=["']([^"']{40,})["'][^>]*>/gi)) {
          metas.push(strip(m[2]));
        }
        for (const m of html.matchAll(/<meta\s+[^>]*?content=["']([^"']{40,})["'][^>]*?(?:name|property)=["'](citation_abstract|dc\.description|description|og:description)["'][^>]*>/gi)) {
          metas.push(strip(m[1]));
        }
        const bodyMatch = html.match(/<article\b[\s\S]*?<\/article>/i) || html.match(/<main\b[\s\S]*?<\/main>/i);
        const paras = [...(bodyMatch ? bodyMatch[0] : html).matchAll(/<p\b[^>]*>([\s\S]{60,1200}?)<\/p>/gi)]
          .slice(0, 8)
          .map((p) => strip(p[1]))
          .filter((p) => p.length > 50 && !/cookie|subscribe|newsletter|all rights reserved/i.test(p));
        extra = [...new Set([...metas, ...paras])].join(" ").slice(0, 2400);
      }
    }
  } catch {}
  return { ...item, url: finalUrl, text: [item.text, extra].filter(Boolean).join(" — ").slice(0, 2600) };
}

function parseFeed(xml, sourceName, tier = "popular") {
  const entries = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)].slice(0, 12);
  return entries.map((m) => {
    const chunk = m[0];
    const title = tag(chunk, "title");
    const text = (tag(chunk, "description") || tag(chunk, "summary") || tag(chunk, "content")).slice(0, 700);
    const atomLink = (chunk.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i) || [, ""])[1];
    const url = decodeXml(atomLink || urlTag(chunk, "link")).trim();
    const rawDate = tag(chunk, "pubDate") || tag(chunk, "published") || tag(chunk, "updated") || tag(chunk, "dc:date");
    const ts = rawDate ? Date.parse(rawDate) : NaN;
    return { sourceName, tier, title, text, url, publishedAt: Number.isFinite(ts) ? ts : null, hnPoints: 0, hnComments: 0 };
  }).filter((x) => x.title && x.url && /^https?:\/\//.test(x.url) && !JUNK_TITLE_RE.test(x.title) && !BOT_WALL_RE.test(x.url));
}

async function fetchOneFeed(name, url, tier = "popular") {
  const r = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": "Mozilla/5.0 (compatible; zephyrbrief/2.0; +https://zephyrbrief.com)" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseFeed(await r.text(), name, tier);
}

// Dedupe keys: tolerant to trailing slashes, query strings, "www.", and " - Publisher" title suffixes
const normTitle = (t) => String(t || "").toLowerCase().replace(/\s+[—–|-]\s+[^—–|-]{2,40}$/, "").replace(/[^a-z0-9]+/g, " ").trim();
const normUrl = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname).replace(/\/+$/, "").toLowerCase(); } catch { return String(u || "").toLowerCase(); } };

function scoreCandidate(it, nowMs) {
  let score = TIER_BONUS[it.tier] ?? 15;
  // Popular outlet / frontier lab / top journal authority bonus (keeps viral news above personal rants)
  try {
    const host = new URL(it.url).hostname.replace(/^www\./, "");
    if (POPULAR_DOMAIN_RE.test(host)) score += 35;
  } catch {}
  // Hacker News popularity signal (real upvotes & discussion velocity)
  if (it.hnPoints > 0) score += Math.min(95, Math.round(Math.log2(it.hnPoints + 1) * 10) + Math.min(20, Math.floor((it.hnComments || 0) / 30)));
  // Multi-source buzz (same story covered by multiple independent popular outlets)
  if ((it.coverageCount || 1) > 1) score += Math.min(90, (it.coverageCount - 1) * 35);
  // Freshness weighting: strongly prefer breaking news (<48h), penalize stale >7d items
  if (it.publishedAt) {
    const ageHours = Math.max(0, (nowMs - it.publishedAt) / 3600000);
    if (ageHours <= 12) score += 30;
    else if (ageHours <= 24) score += 22;
    else if (ageHours <= 48) score += 12;
    else if (ageHours <= 72) score += 4;
    else if (ageHours > 168) score -= 30;
  }
  if (LOW_SIGNAL_RE.test(it.title) || LOW_SIGNAL_RE.test(it.url)) score -= 45;
  return score;
}

async function fetchCandidates(d, seen, allowSeenFallback) {
  const feeds = [...(d.feeds || [])];
  const gUrl = d.query ? `https://news.google.com/rss/search?q=${encodeURIComponent(d.query + " when:2d")}&hl=en-US&gl=US&ceid=US:en` : null;

  const [feedResults, gResult, hnPool] = await Promise.all([
    Promise.allSettled(feeds.map((f) => fetchOneFeed(f.name, f.url, f.tier || "popular"))),
    gUrl ? fetchOneFeed("Google News Trending", gUrl, "trending").catch(() => []) : Promise.resolve([]),
    getHnTrending(),
  ]);

  const rawItems = [];
  for (const r of feedResults) {
    if (r.status === "fulfilled" && r.value.length) rawItems.push(...r.value);
  }
  if (gResult.length) rawItems.push(...gResult.slice(0, 10));

  // Match Hacker News trending stories to this domain via hnKeywords
  const kwList = (d.hnKeywords || []).map((k) => k.toLowerCase());
  const kwRegex = kwList.length ? new RegExp(`(?:^|[^a-z0-9])(${kwList.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:$|[^a-z0-9])`, "i") : null;
  if (kwRegex && hnPool.length) {
    for (const h of hnPool) {
      if (kwRegex.test(`${h.title} ${h.url}`)) rawItems.push({ ...h });
    }
  }

  // Merge duplicate stories across sources to compute multi-source buzz & cross-enrich snippets
  const clusters = [];
  for (const it of rawItems) {
    const uKey = normUrl(it.url);
    const tKey = normTitle(it.title);
    const toks = titleTokens(it.title);
    const match = clusters.find((c) => c.uKeys.has(uKey) || c.tKey === tKey || (toks.size >= 2 && titleOverlap(toks, c.toks) >= 0.6));
    if (match) {
      match.uKeys.add(uKey);
      if (!match.sources.has(it.sourceName)) {
        match.sources.add(it.sourceName);
        match.item.coverageCount = match.sources.size;
      }
      if (it.hnPoints > match.item.hnPoints) {
        match.item.hnPoints = it.hnPoints;
        match.item.hnComments = it.hnComments;
      }
      if (it.publishedAt && (!match.item.publishedAt || it.publishedAt > match.item.publishedAt)) {
        match.item.publishedAt = it.publishedAt;
      }
      if ((TIER_BONUS[it.tier] ?? 0) > (TIER_BONUS[match.item.tier] ?? 0)) match.item.tier = it.tier;
      // Prefer direct publisher URL over Google News redirect
      if (/news\.google\.com/i.test(match.item.url) && !/news\.google\.com/i.test(it.url)) {
        match.item.url = it.url;
        match.item.sourceName = it.sourceName;
      }
      // Cross-enrich snippet (critical when primary blog is Cloudflare-gated!)
      if (it.text && !match.item.text.includes(it.text.slice(0, 60))) {
        match.item.text = [match.item.text, `[${it.sourceName}] ${it.text}`].filter(Boolean).join(" — ").slice(0, 1400);
      }
    } else {
      clusters.push({
        uKeys: new Set([uKey]),
        tKey,
        toks,
        sources: new Set([it.sourceName]),
        item: { ...it, coverageCount: 1 },
      });
    }
  }

  const nowMs = Date.now();
  const ranked = clusters.map((c) => {
    const it = c.item;
    it.otherSources = [...c.sources];
    it.trendScore = scoreCandidate(it, nowMs);
    it.ageHours = it.publishedAt ? Math.max(0, Math.round((nowMs - it.publishedAt) / 3600000)) : null;
    return it;
  }).sort((a, b) => b.trendScore - a.trendScore);

  const pickTop = (ignoreSeen) => {
    const out = [], perSource = new Map();
    for (const it of ranked) {
      if (!ignoreSeen && (seen.has(it.title) || seen.has(it.url) || seen.has(normTitle(it.title)) || seen.has(normUrl(it.url)))) continue;
      const srcCount = perSource.get(it.sourceName) || 0;
      if (srcCount >= 3) continue; // keep source diversity while preserving top trending items
      perSource.set(it.sourceName, srcCount + 1);
      out.push(it);
      if (out.length >= 10) break;
    }
    return out;
  };

  let picked = pickTop(false);
  if (!picked.length && allowSeenFallback) picked = pickTop(true);
  return Promise.all(picked.map(resolveAndEnrich));
}

const DIALOGUE_ENTRY_STYLES = [
  "Open directly with a concrete, surprising real-world fact or number from the story — zero filler words before the point.",
  "Open with an everyday real-life situation the listener recognizes immediately, then connect it straight to what this team built or found.",
  "Open with what everyone usually assumes in this field, and how this specific finding flips or challenges that assumption.",
  "Open mid-conversation talking about the practical bottleneck that used to break things, and what changed here.",
  "Open with a plain-English analogy for how the core mechanism works, then test whether it holds up outside the lab.",
  "Open with a candid, skeptical question about the headline claim, and answer directly with what the evidence actually showed.",
  "Open with the quiet engineering or biological detail most headlines miss, and why that detail is the whole story.",
  "Open with the real-world trade-off — what gets faster, safer, or cheaper here, and what new constraint you pay for it.",
];

const PROMPT = (d, candidates) => {
  const lens = DOMAIN_LENSES[d.id] || DOMAIN_LENSES.ai;
  const entryIdx = (fnv1a32(`${d.id}:${new Date().toISOString().slice(0, 13)}`) || 0) % DIALOGUE_ENTRY_STYLES.length;
  const entryDirective = DIALOGUE_ENTRY_STYLES[entryIdx];
  return `You are producing zephyrbrief, an addictive, high-chemistry two-host frontier podcast in ${d.name} starring two contrasting, magnetic best-friend personalities (keep exact speaker tags "Ava:" and "Brian:"):
- **Ava (Sweet, Cheeky Reality-Check Queen)**: Effortlessly cool, playful, subtly flirty/charming 22-year-old wit who is allergic to tech PR hype. She drops vivid everyday analogies, playfully teases Brian whenever he geeks out over specs, and asks the exact street-smart question everyone is secretly thinking.
- **Brian (Animated Tech & Science Geek)**: Hyper-curious, fast-talking systems obsessive who lights up unpacking the clever mechanism, biology, or market trick under the hood — playfully sparring back with Ava in crisp everyday words.
AUDIO NARRATION STYLE (CRITICAL — MUST SOUND LIKE TWO CHARMING CLOSE FRIENDS BANTERING AT A COFFEE SHOP, NEVER TWO NEWS ANCHORS AND NEVER FAKE GIGGLING):
- Every scene's "narration" MUST be a 4-turn dialogue (80-115 spoken words total) formatted strictly with real newline characters:
  Ava: ...
  Brian: ...
  Ava: ...
  Brian: ...
- TODAY'S OPENING ANGLE (VARY EVERY EPISODE — NO FORMULAIC OPENERS): ${entryDirective}
- ZERO NEWSREADER / PRESS-RELEASE TONE (CRITICAL):
  * NEVER write dry broadcast/textbook lines like "Recent clinical data demonstrates...", "Legacy trading desks rely on...", or robotic agreement starters like "Exactly. High speed feedback loops...".
  * Give them real push-and-pull banter! React directly to each other ("Come on, Brian--", "Oh please,", "Okay, fair, but...", "See, here's the sneaky part--"), use mid-sentence "--" pivots, ellipses "...", and cheeky everyday metaphors.
- HARD-BANNED REPETITIVE CATCHPHRASES:
  * NEVER start with "Wait, hold on..." or "Hold on, wait".
  * NEVER use overused stock catchphrases like "Take off the spacesuit", "terraforming Mars", "from first principles", "I am your navigator / 我是你的导航员", or "Welcome to / 欢迎来到".
- NATURAL BREATHS/PAUSES & ZERO FORCED FAKE LAUGHTER:
  * Real people do NOT laugh out of nowhere before explaining specs or serious news! NEVER use <laugh>. Default to ZERO laughter tags; allow at most ONE subtle <chuckle> in the ENTIRE episode ONLY if Ava or Brian cracks a genuinely funny, lighthearted roast (and ZERO <chuckle> on clinical, disease, security, finance-crash, or crisis stories).
  * Place 1-2 natural <short pause> or <breath> tags per scene at genuine mid-thought pivots where a human speaker naturally breathes or pauses.
- BOTH hosts MUST have substantive, punchy lines (each turn 16-30 words; total 80-115 words).
- Write strictly for the EAR: always use natural contractions ("you're", "it's", "don't", "here's", "that's"), keep sentences short and conversational (<16 words each), allow AT MOST ONE exclamation mark per turn. Never use emojis, markdown, parentheses, digits, or symbols. Spell out numbers ("ninety-eight percent", "tenfold"—NEVER write digits like "10x" or "98%").
- "i18n.zh-CN" MUST preserve the exact 4-turn "Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ..." format AND MUST SOUND LIKE TWO WITTY YOUNG CHINESE FRIENDS BANTERING & TEASING AT A COFFEE SHOP (绝对严禁播音腔、新闻联播腔和论文翻译腔如"最新临床数据表明"、"完全正确"、"传统的证券清算需要两天时间"、"大多数开发者认为"！女声 Ava 要俏皮灵动接地气、会打比方会怼人，男声 Brian 要兴奋有少年感、用大白话拆解门道，多用"哎不是，"、"得了吧，"、"你想啊——"、"说白了不就是"、"行吧，算你有理，不过..."！严禁出现"我是你的导航员"、"脱掉宇航服"、"从第一性原理出发"；严禁把 <short pause> 翻成中文标签；绝不乱加假笑标签！)

STEP 1 — PICK THE SINGLE MOST TRENDING, HIGHEST-IMPACT STORY:
Candidates below are pre-ranked by real-time popularity (Hacker News points/comments, multi-source coverage across popular outlets, source authority, and recency). STRONGLY prefer the #1–#3 most trending, widely discussed breakthrough or major release from popular/frontier sources (e.g., flagship model launches, major product/research breakthroughs, landmark clinical trials, physical discoveries, or major regulatory/market shifts) over minor customer case studies, obscure preprints, or stale posts — skip only if a top-ranked item is pure personal drama/rant with zero technical or industry substance.${lens.pickRule ? "\nDOMAIN FILTER: " + lens.pickRule : ""}
Set "sourceIndex" to the 1-based integer index (1..${candidates.length}) of your chosen source.

STEP 2 — WRITE A 3-SCENE INTERACTIVE VISUAL BRIEFING (VALID JSON ONLY, NO TRAILING COMMAS):
Ground every factual claim strictly in the chosen source. Well-established domain physics/biology/architecture context is welcome when explaining how the mechanism works. NEVER invent fake percentages, fake sample sizes, or fake count-of-noun stats ("1 Shift", "2 Actors").

DOMAIN LENS FOR ${d.name.toUpperCase()} (${d.id}):
- Flowchart Swimlanes (MUST emit 3 or 4 lanes left-to-right): ${lens.lanes}
- Node Badges (<=14 chars uppercase). The list is an optional MENU: use an entry only if it truly describes that node; otherwise coin an honest short role label. Menu: ${lens.badges}
- 5-Rung Epistemic Maturity Track (use these EXACT 5 labels in scenes[1].maturity.rungs; activeRung must agree with verdict.stage): ${JSON.stringify(lens.rungs)}
- 3 'What this means for you' Stakeholder Personas (use in scenes[2].directions[].persona): ${JSON.stringify(lens.personas)}

EXACT JSON SCHEMA (scenes[0].nodes MUST contain 6 to 8 distinct nodes across 3 to 4 layers!):
{
  "sourceIndex": 1,
  "headline": "<=58 chars, sharp editorial headline",
  "scenes": [
    {
      "type": "system",
      "title": "<=46 chars mechanism/system map title",
      "narration": "80-115 words formatted as 4 natural turns ('Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...') unpacking the core mechanism and turning point without 'Wait, hold on' or gimmick catchphrases (no digits/symbols).",
      "i18n": { "zh-CN": "Complete 4-turn 'Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...' spoken Simplified Chinese dialogue matching the full English narration" },
      "hook": "1 crisp sentence stating the core paradox, bottleneck, or breakthrough.",
      "signals": [
        { "value": "unit-bearing figure ONLY if explicitly in source (e.g. 'N=282', '£781k', '9 mo', '5σ', '<15ms', '40 yr')", "label": "<=34 chars what it measures" }
      ],
      "layers": [
        { "id": "l1", "label": "Lane 1 title", "boundary": false },
        { "id": "l2", "label": "Lane 2 title", "boundary": true },
        { "id": "l3", "label": "Lane 3 title", "boundary": false },
        { "id": "l4", "label": "Lane 4 title", "boundary": false }
      ],
      "nodes": [
        { "id": "n1", "layer": "l1", "label": "<=22 chars", "badge": "BADGE", "tone": "input", "crux": false, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 crisp sentences: exact causal role.", "constraint": "1 sentence: hard limit or trade-off." },
        { "id": "n2", "layer": "l1", "label": "<=22 chars", "badge": "BADGE", "tone": "core", "crux": false, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 sentences.", "constraint": "1 sentence." },
        { "id": "n3", "layer": "l2", "label": "<=22 chars", "badge": "BADGE", "tone": "lever", "crux": true, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 sentences on core pivot.", "constraint": "1 sentence." },
        { "id": "n4", "layer": "l2", "label": "<=22 chars", "badge": "BADGE", "tone": "guard", "crux": false, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 sentences.", "constraint": "1 sentence." },
        { "id": "n5", "layer": "l3", "label": "<=22 chars", "badge": "BADGE", "tone": "core", "crux": false, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 sentences.", "constraint": "1 sentence." },
        { "id": "n6", "layer": "l4", "label": "<=22 chars", "badge": "BADGE", "tone": "outcome", "crux": false, "plainName": "2-4 everyday words naming this step", "plain": "ONE sentence <=24 words saying what this step does in everyday words, no jargon", "intuition": "<=2 sentences/45 words big-picture idea for a curious non-expert using the diagram analogy, no jargon", "deep": "3-5 sentences/<=120 words expert-level mechanism, key trade-offs, failure modes and what a practitioner would verify (no invented numbers or citations)", "mechanism": "1-2 sentences.", "constraint": "1 sentence." }
      ],
      "edges": [
        { "from": "n1", "to": "n2", "label": "1-3 crisp words <=18 chars (never blank)", "effect": "flow | inhibit | fault" }
      ],
      "flow": ["6-8 node ids tracing the primary causal path; consecutive pairs MUST have an edge"],
      "explain": {
        "oneLine": "The WHOLE story in ONE plain sentence for a smart 15-year-old (<=28 words, zero jargon, no unexplained acronyms)",
        "analogy": "'Think of it like ...' an everyday analogy (kitchen, post office, traffic, sports, school...) that maps the diagram's actual flow step by step (<=45 words)",
        "flowSummary": "2-3 clear sentences (35-55 words) summarizing the entire end-to-end flow from initial trigger to final outcome and where the central turning point sits",
        "flowPhases": [
          { "title": "Vivid 4-7 word phase title (no leading numbers; shown on the top diagram timeline)", "nodeIds": ["n1", "n2"], "detail": "3-4 rich sentences (50-80 words) explaining how this phase unfolds, how its arrows/blocks interact, what trade-off happens here, and how it hands off to the next phase (NEVER use raw ids like n1)" },
          { "title": "Phase 2 title", "nodeIds": ["n3", "n4"], "detail": "3-4 rich sentences (50-80 words) on the core turning point / bottleneck and guardrails" },
          { "title": "Phase 3 title", "nodeIds": ["n5", "n6"], "detail": "3-4 rich sentences (50-80 words) on downstream execution and final outcome" }
        ],
        "whyCare": "One sentence on why a regular person should care (<=28 words)"
      },
      "glossary": [
        { "term": "the article's OWN named/coined mechanism or component OR technical term exactly as written in a node's 'deep'/'mechanism' text or flowPhases[].detail (e.g. 'dynamic memory exchange', 'transporter-mediated process', 'systemic bioavailability'). One entry per concept; put variants in aka. NEVER generic words (agent, model, system, data)", "aka": ["optional plural/abbreviation variants"], "def": "<=30 words, plain English, in this article's sense (14-24 entries: EVERY node's 'deep' text MUST contain >=2 glossary terms AND EVERY flowPhases[].detail MUST contain >=2 distinct glossary terms!)" }
      ],
      "stress": {
        "label": "<=42 chars 'What if <concrete failure/shock>?'",
        "targetNode": "node id hit by shock",
        "path": ["2-4 node ids showing containment loop or failure cascade"],
        "outcome": "contained | exposed",
        "detail": "2 crisp sentences: what breaks or triggers first, and how the guardrail contains it OR what the downstream blast radius is."
      }
    },
    {
      "type": "crux",
      "title": "<=46 chars PLAIN-ENGLISH question a curious friend would ask, e.g. 'Is this the real deal?' or 'Will it survive the factory?' (NO jargon, NO the word 'equilibrium')",
      "narration": "80-115 words formatted as 4 natural turns ('Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...') weighing what the evidence actually proved versus the biggest real-world caveat and what to watch next (no digits/symbols).",
      "i18n": { "zh-CN": "Complete 4-turn 'Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...' spoken Simplified Chinese dialogue matching the full English narration" },
      "verdict": {
        "level": "solid | promising | early | shaky  (solid = independently confirmed or official record; promising = good evidence but self-reported/small/early-phase; early = preprint, animal, theory, or launch-day claim; shaky = contradicted, cherry-picked, or marketing-only)",
        "stage": "integer 0-3: 0 = just an idea/theory, 1 = works in the lab, 2 = being used in the real world, 3 = proven at scale",
        "headline": "<=80 chars verdict a 15-year-old understands, with a contrast (e.g. 'Real and live — but the numbers are self-reported.')",
        "why": "1-2 plain sentences: why that rating, no jargon"
      },
      "maturity": {
        "rungs": ${JSON.stringify(lens.rungs)},
        "activeRung": 3,
        "evidenceNote": "<=85 chars factual evidence anchor (species/cohort N, trial phase, TRL, σ, or filing type) written in plain words"
      },
      "claimCheck": {
        "claim": "<=140 chars the headline claim in plain words",
        "shown": "<=160 chars what was ACTUALLY demonstrated, by whom, and how (study size, product in production, official filing)",
        "missing": "<=140 chars what is still unproven or unknown"
      },
      "watch": {
        "up": "<=110 chars concrete, checkable future event that would make this much more convincing",
        "down": "<=110 chars concrete, checkable future event that would sink or weaken the claim"
      },
      "caveat": "1-2 sharp plain sentences: strongest counter-argument or confounder (e.g. mouse-to-human gap, one-company data, lab-vs-factory scale)."
    },
    {
      "type": "advantage",
      "title": "<=46 chars plain title, e.g. 'What this means for you' (NEVER use the words unfair, advantage or playbook)",
      "narration": "80-115 words formatted as 4 lively turns ('Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...')—concrete banter on why the old habit gets cooked and what each of the three audiences should actually do next. Never say 'unfair advantage' or 'playbook' (no digits/symbols).",
      "i18n": { "zh-CN": "Complete 4-turn 'Ava: ...\\nBrian: ...\\nAva: ...\\nBrian: ...' spoken Simplified Chinese dialogue matching the full English narration" },
      "actionability": "protocol | engineering | watchlist (MUST be 'watchlist' if activeRung <= 2 such as animal/cell studies or pure math conjectures!)",
      "directions": [
        {
          "persona": "${lens.personas[0]}",
          "oldWay": {
            "headline": "<=40 chars name of outdated status-quo habit",
            "steps": ["<=30 chars trigger", "<=30 chars core bottleneck trap", "<=30 chars wasted effort / leak"],
            "friction": "<=90 chars concrete explanation of where time, accuracy, safety, yield, or capital leaks"
          },
          "newWay": {
            "headline": "<=40 chars plain name of the smarter approach",
            "steps": ["<=30 chars smart entry", "<=30 chars structural lever", "<=30 chars compounding edge"],
            "delta": "<=85 chars source-grounded structural shift or verified metric improvement"
          },
          "diffExplainer": "2 punchy, plain-English sentences in a sharp Gen-Z reading style explaining why the Old Way on the left gets cooked at its bottleneck and how the ★ smarter move on the right avoids the drag.",
          "blueprint": {
            "move": "1-2 concrete sentences: exact operational decision rule, audit check, clinical question, or watch trigger (NEVER give unapproved medical/drug self-dosing advice).",
            "metric": "<=44 chars real KPI, biomarker, or physical bound moved (NO fake tech stacks!)",
            "guardrail": "<=105 chars 'Apply when: ... · Skip/Watch out when: ...'",
            "artifact": "OPTIONAL <=3-line crisp schema, diligence question, checklist, or equation ONLY if genuinely useful; otherwise omit"
          }
        }
      ],
      "tldr": "1 crisp closing sentence synthesizing the structural takeaway."
    }
  ],
  "faq": [
    { "q": "Specific news question 1 directly about a key finding, mechanism, or number in this story?", "a": "2-3 concise sentences grounded in source." },
    { "q": "Specific news question 2 about why the old approach failed or hit a bottleneck?", "a": "2-3 concise sentences." },
    { "q": "Specific news question 3 about the biggest limitation, risk, or counter-argument?", "a": "2-3 concise sentences." },
    { "q": "Specific news question 4 about practical real-world impact or next milestone?", "a": "2-3 concise sentences." }
  ]
}
RULES:
- Every scenes[0] node MUST include plainName, plain and intuition written for the general public, plus a domain-expert 'deep' explanation (NEVER refer to nodes by raw id like 'n2' or say 'the provided data' / 'as the constraint states'); scenes[0].explain is required, scenes[0].glossary (14-24 terms so EVERY node's deep text and EVERY flowPhases[].detail highlights >=2 distinct terms) powers hover tooltips, and scenes[0].explain.flowPhases (3-4 phases) MUST partition every node id in scenes[0].nodes in causal left-to-right order with zero omissions or duplicates because the diagram columns and top phase timeline group directly by flowPhases. Keep technical terms only in label/mechanism/deep.
- scenes[0] MUST have 3-4 layers, 6-9 nodes (mark exactly 1 node crux:true), and 6-12 edges (use effect:"inhibit" for gating/blockade/rejection, "fault" for leaks/exploits/decoherence, "flow" for normal drive). If source has NO real numbers, emit "signals": [].
- scenes[1] is a plain-English HYPE CHECK: write verdict, claimCheck and watch for a smart non-specialist. Banned jargon: 'equilibrium', 'invariant', 'regime', 'operating axis', Greek letters, equations. Never invent numbers.
- scenes[2].directions MUST have exactly 3 items using the 3 domain personas ${JSON.stringify(lens.personas)}, each with 3 oldWay.steps and 3 newWay.steps.

QUALITY SKILLS — every item below is checked automatically after generation; follow all of them:
${SKILL_CHECKLISTS}

CANDIDATES (sorted by real-time trendiness & popularity):
${candidates.map((c, i) => {
  const tags = [c.sourceName];
  if (c.hnPoints > 0) tags.push(`TRENDING: ${c.hnPoints} HN pts / ${c.hnComments || 0} cmts`);
  if ((c.coverageCount || 1) > 1) tags.push(`covered by ${c.coverageCount} outlets: ${(c.otherSources || []).join(", ")}`);
  if (c.ageHours != null) tags.push(`${c.ageHours}h ago`);
  return `[${i + 1}] (${tags.join(" · ")}) ${c.title}\n    ${c.text}\n    URL: ${c.url}`;
}).join("\n\n")}`;
};

function isGenuineSignal(st) {
  if (!st || !st.value || !st.label) return false;
  const v = String(st.value).trim(), l = String(st.label).trim();
  if (!/\d/.test(v) || /^[0-3]$/.test(v) || /^\d{4}\.\d{4,5}$/.test(v)) return false;
  if (/^(19|20)\d{2}$/.test(v) && !/deadline|target|sunset|ban|phase/i.test(l)) return false;
  if (/\b(volume|issue|starting page|page number|firm name|arxiv|chapter|pillars|actors|dimensions|actions taken)\b/i.test(l)) return false;
  return true;
}

function normalizeDialogue(text) {
  return String(text || "")
    .trim()
    .replace(/([^\n])\s+(?=(?:Ava|Brian)\s*[:：])/gi, "$1\n")
    .replace(/^(Ava|Brian)\s*[:：]\s*/gim, (_, spk) => `${spk[0].toUpperCase()}${spk.slice(1).toLowerCase()}: `);
}

function validate(ep, d) {
  const lens = DOMAIN_LENSES[d.id] || DOMAIN_LENSES.ai;
  const types = ep.scenes?.map((s) => s.type).join(",");
  if (types !== "system,crux,advantage") throw new Error("bad scene order: " + types);
  for (const s of ep.scenes) {
    if (s.narration) s.narration = normalizeDialogue(s.narration);
    if (s.i18n?.["zh-CN"]) s.i18n["zh-CN"] = normalizeDialogue(s.i18n["zh-CN"]);
  }

  // Scene 1: system flowchart validation & auto-repair
  const sys = ep.scenes[0];
  sys.signals = (sys.signals || []).filter(isGenuineSignal).slice(0, 3);
  if (!sys.layers?.length || !sys.nodes?.length || sys.layers.length < 2 || sys.nodes.length < 4) {
    throw new Error(`system diagram too small (layers=${sys.layers?.length}, nodes=${sys.nodes?.length})`);
  }
  const layerIds = new Set(sys.layers.map((l) => l.id));
  const validTones = new Set(["input", "core", "lever", "guard", "outcome", "risk"]);
  for (const n of sys.nodes) {
    if (!layerIds.has(n.layer)) n.layer = sys.layers[0].id;
    if (!validTones.has(n.tone)) n.tone = "core";
    n.badge = String(n.badge || "COMPONENT").slice(0, 16).toUpperCase();
    n.mechanism = n.mechanism || n.tip || "Core mechanism stage.";
    n.constraint = n.constraint || n.tradeoff || "Subject to boundary capacity and upstream variance.";
  }
  if (!sys.nodes.some((n) => n.crux)) sys.nodes[Math.floor(sys.nodes.length / 2)].crux = true;
  sys.explain = sys.explain || {};
  sys.explain.oneLine = sys.explain.oneLine || sys.hook || "";
  for (const n of sys.nodes) {
    n.plainName = n.plainName || n.label;
    n.plain = n.plain || n.mechanism || "";
    n.intuition = n.intuition || n.plain;
    n.deep = n.deep || [n.mechanism, n.constraint].filter(Boolean).join(" ");
  }

  const nodeIds = new Set(sys.nodes.map((n) => n.id));
  const layerOrder = Object.fromEntries(sys.layers.map((l, idx) => [l.id, idx]));
  if (!Array.isArray(sys.explain.flowPhases) || sys.explain.flowPhases.length < 2) {
    sys.explain.flowPhases = sys.layers
      .map((l) => {
        const lNodes = sys.nodes.filter((n) => n.layer === l.id);
        if (!lNodes.length) return null;
        return {
          title: l.label,
          nodeIds: lNodes.map((n) => n.id),
          detail: lNodes.map((n) => `${n.plainName}: ${n.plain.replace(/\.*$/, ".")} ${n.constraint.replace(/\.*$/, ".")}`).join(" "),
        };
      })
      .filter(Boolean);
  }
  const seenPhaseNodes = new Set();
  sys.explain.flowPhases = sys.explain.flowPhases
    .map((p) => ({
      title: String(p?.title || "Flow stage").replace(/^(phase\s*\d+\s*[:·\-–—]\s*|\d+[\.\)]\s*)/i, "").trim() || "Flow stage",
      nodeIds: (p?.nodeIds || []).filter((id) => nodeIds.has(id) && !seenPhaseNodes.has(id) && (seenPhaseNodes.add(id), true)),
      detail: String(p?.detail || "").trim(),
    }))
    .filter((p) => p.detail);
  for (const n of sys.nodes) {
    if (seenPhaseNodes.has(n.id) || !sys.explain.flowPhases.length) continue;
    const lIdx = layerOrder[n.layer] ?? 0;
    const pIdx = Math.min(sys.explain.flowPhases.length - 1, Math.max(0, Math.floor((lIdx / Math.max(1, sys.layers.length)) * sys.explain.flowPhases.length)));
    sys.explain.flowPhases[pIdx].nodeIds.push(n.id);
    seenPhaseNodes.add(n.id);
  }
  sys.explain.flowPhases = sys.explain.flowPhases.filter((p) => p.nodeIds.length > 0);

  // Hover glossary: keep only well-formed terms that really occur in this article's expert/phase text
  const glCorpus = [
    ...sys.nodes.flatMap((n) => [n.plain, n.intuition, n.deep, n.mechanism, n.constraint]),
    sys.explain.flowSummary,
    ...sys.explain.flowPhases.map((p) => p.detail),
  ].join(" \n ").toLowerCase();
  const glSeen = new Set();
  const glCanon = (t) => String(t).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(es|s)$/, "") : w)).join(" ");
  const GL_GENERIC = new Set(["agent", "model", "system", "data", "network", "method", "process", "result", "study", "tool", "approach", "framework", "platform", "technology", "software", "signal", "output", "input", "algorithm", "analysi"]);
  sys.glossary = (Array.isArray(sys.glossary) ? sys.glossary : [])
    .map((g) => ({ term: String(g?.term || "").trim().slice(0, 60), def: String(g?.def || "").trim().slice(0, 260), aka: (Array.isArray(g?.aka) ? g.aka : []).map((a) => String(a).trim()).filter((a) => a && a.length < 50).slice(0, 4) }))
    .filter((g) => g.term.length >= 2 && g.def.length >= 12 && [g.term, ...g.aka].some((v) => glCorpus.includes(v.toLowerCase())) && !GL_GENERIC.has(glCanon(g.term)) && !glSeen.has(glCanon(g.term)) && glSeen.add(glCanon(g.term)))
    .map((g) => (g.aka.length ? g : { term: g.term, def: g.def }))
    .slice(0, 28);
  const validEffects = new Set(["flow", "inhibit", "fault"]);
  sys.edges = (sys.edges || []).filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.from !== e.to).map((e) => ({
    from: e.from,
    to: e.to,
    label: String(e.label || "drives").slice(0, 32),
    effect: validEffects.has(e.effect) ? e.effect : "flow",
  }));
  sys.flow = (sys.flow || []).filter((id) => nodeIds.has(id));
  if (sys.flow.length < 3) sys.flow = sys.nodes.slice(0, Math.min(7, sys.nodes.length)).map((n) => n.id);
  const hasEdge = (a, b) => sys.edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  for (let i = 1; i < sys.flow.length; i++) {
    if (!hasEdge(sys.flow[i - 1], sys.flow[i])) sys.edges.push({ from: sys.flow[i - 1], to: sys.flow[i], label: "drives", effect: "flow" });
  }
  const cruxNode = sys.nodes.find((n) => n.crux) || sys.nodes[0];
  if (!sys.stress || !nodeIds.has(sys.stress.targetNode)) {
    sys.stress = {
      label: `What if ${cruxNode.label} saturates?`,
      targetNode: cruxNode.id,
      path: sys.flow.slice(0, 3),
      outcome: "exposed",
      detail: cruxNode.constraint,
    };
  } else {
    sys.stress.path = (sys.stress.path || []).filter((id) => nodeIds.has(id));
    if (sys.stress.path.length < 2) sys.stress.path = [sys.stress.targetNode, ...sys.flow.filter((id) => id !== sys.stress.targetNode).slice(0, 2)];
    for (let i = 1; i < sys.stress.path.length; i++) {
      if (!hasEdge(sys.stress.path[i - 1], sys.stress.path[i])) {
        sys.edges.push({ from: sys.stress.path[i - 1], to: sys.stress.path[i], label: "cascades", effect: sys.stress.outcome === "contained" ? "inhibit" : "fault" });
      }
    }
  }

  // Scene 2: crux reality-check validation
  const crx = ep.scenes[1];
  crx.maturity = crx.maturity || {};
  crx.maturity.rungs = lens.rungs;
  crx.maturity.activeRung = Math.min(Math.max(Number(crx.maturity.activeRung) || 2, 1), 5);
  const LEVELS = ["solid", "promising", "early", "shaky"];
  const v = crx.verdict || {};
  if (!v.headline || !crx.claimCheck?.claim || !crx.claimCheck?.shown) throw new Error("missing hype-check verdict/claimCheck");
  v.level = LEVELS.includes(v.level) ? v.level : (crx.maturity.activeRung >= 4 ? "promising" : "early");
  v.stage = Math.min(3, Math.max(0, Number.isInteger(Number(v.stage)) ? Number(v.stage) : [0, 1, 2, 2, 3][crx.maturity.activeRung - 1]));
  crx.verdict = v;
  crx.watch = crx.watch || {};

  // Scene 3: what-it-means validation & epistemic maturity safety gate
  const adv = ep.scenes[2];
  if (!Array.isArray(adv.directions) || adv.directions.length < 2) throw new Error("missing advantage directions");
  if (crx.maturity.activeRung <= 2) {
    adv.actionability = "watchlist";
  } else if (!["protocol", "engineering", "watchlist"].includes(adv.actionability)) {
    adv.actionability = crx.maturity.activeRung >= 4 ? "protocol" : "engineering";
  }
  for (const dir of adv.directions) {
    dir.oldWay = dir.oldWay || { headline: "Legacy approach", steps: ["Trigger", "Bottleneck", "Leak"], friction: "High friction." };
    dir.newWay = dir.newWay || { headline: "Structural shift", steps: ["Entry", "Core lever", "Edge"], delta: "Reduced bottleneck." };
    dir.oldWay.steps = (dir.oldWay.steps || []).slice(0, 3);
    while (dir.oldWay.steps.length < 3) dir.oldWay.steps.push("Downstream drag");
    dir.newWay.steps = (dir.newWay.steps || []).slice(0, 3);
    while (dir.newWay.steps.length < 3) dir.newWay.steps.push("Compounding edge");
  }
}

async function ensureCompleteTranslations(ep) {
  const TAG_STRIP_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause|短暂的?停顿|长停顿|停顿|轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气|深呼吸|清嗓)>/gi;
  for (const s of ep.scenes || []) {
    const en = String(s.narration || "").trim();
    if (!en) continue;
    s.i18n = s.i18n || {};
    let zh = String(s.i18n["zh-CN"] || "")
      .replace(/<(?:短暂的?停顿|停顿)>/g, "<short pause>")
      .replace(/<(?:轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气)>/g, "")
      .trim();
    const hasUntranslatedEn = /(?:^|\n)(?:Ava|Brian)\s*[:：]\s*[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(zh);
    if (zh.length >= en.length * 0.21 && !hasUntranslatedEn) {
      s.i18n["zh-CN"] = normalizeDialogue(zh);
      continue;
    }
    // 1. Primary: Colloquial Mandarin spoken dialogue via gemini-3.5-flash-lite (avoids machine translationese & broken CJK tags)
    try {
      const cleanEn = en.replace(/<(?:laugh|laughter|giggle|cackle)>/gi, "");
      const prompt = `把下面这段双人英文播客对话改写成自然、地道、松弛的中文口语对话（像两个懂行的朋友平时自然聊天，严禁书面机翻腔，严禁出现"我是你的导航员"、"等等，等等"、"脱掉宇航服"、"从第一性原理出发"！保留每行开头的 "Ava: " 和 "Brian: "；严禁输出中文尖括号标签如 <短暂停顿> 或 <笑>，如需自然停顿最多保留一两处英文 <short pause>）。只输出 4 行对话：\n\n${cleanEn}`;
      const { res } = await genWithFallback(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"], { contents: [{ parts: [{ text: prompt }] }] });
      const out = String(res?.candidates?.[0]?.content?.parts?.[0]?.text || "")
        .replace(/<(?:短暂的?停顿|停顿)>/g, "<short pause>")
        .replace(/<(?:轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气)>/g, "")
        .trim();
      if (out.length >= en.length * 0.18) { s.i18n["zh-CN"] = normalizeDialogue(out); continue; }
    } catch {}
    // 2. Fallback: Google Translate GTX with vocal tags stripped first so tags never become CJK text
    try {
      const taglessEn = en.replace(TAG_STRIP_RE, " ").replace(/[ \t]{2,}/g, " ").trim();
      const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(taglessEn)}`;
      const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
      if (r.ok) {
        const d = await r.json();
        const out = (d?.[0] || []).map((seg) => seg?.[0] || "").join("").trim();
        if (out.length >= en.length * 0.2) { s.i18n["zh-CN"] = normalizeDialogue(out); }
      }
    } catch {}
  }
}

function fnv1a32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

let _photoCatalogPromise = null;
function loadPhotoCatalog() {
  if (!_photoCatalogPromise) {
    _photoCatalogPromise = readFile("episodes/photo-catalog.json", "utf8")
      .then((s) => JSON.parse(s))
      .catch(() => null);
  }
  return _photoCatalogPromise;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scorePhotoForEpisode(entry, headLower, bodyLower) {
  let score = 0;
  for (const rawTag of entry.tags || []) {
    const tag = String(rawTag || "").trim().toLowerCase();
    if (!tag) continue;
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(tag)}(?:$|[^a-z0-9])`, "i");
    if (re.test(headLower)) score += tag.includes(" ") ? 9 : 6;
    else if (re.test(bodyLower)) score += tag.includes(" ") ? 4 : 2;
  }
  return score;
}

// Dynamic Multi-Source Real-Photo Matcher + Gemini Vision Judge (~$0.00018/article),
// falling back to the local 22-photo domain catalog only if external photo APIs are unreachable.
async function addImage(dir, ep, d, idx = []) {
  const dynOk = await assignDynamicMatchedPhoto(dir, ep, d, idx, KEY);
  if (dynOk) return;

  const catalog = await loadPhotoCatalog();
  const catEntries = Array.isArray(catalog?.[d.id]) && catalog[d.id].length ? catalog[d.id] : null;

  const recentPos = new Map();
  const seenVis = new Set();
  let visRank = 0;
  for (const e of idx) {
    const vk = String(e?.url || e?.headline || e?.id || "").toLowerCase();
    if (vk && seenVis.has(vk)) continue;
    if (vk) seenVis.add(vk);
    if (e?.image && !recentPos.has(e.image)) recentPos.set(e.image, visRank);
    visRank++;
    if (visRank >= 20) break;
  }

  const seed = `${d.id}:${ep.id}:${ep.headline || ""}:${idx.length}`;
  if (catEntries) {
    const hardWindow = Math.min(Math.max(1, catEntries.length - 6), 12);
    const softWindow = Math.min(Math.max(hardWindow, catEntries.length - 3), 18);
    const headLower = String(ep.headline || "").toLowerCase();
    const srcText = typeof ep.source === "string" ? ep.source : (ep.source?.title || "");
    const oneLine = ep.scenes?.[0]?.explain?.oneLine || ep.scenes?.[0]?.hook || "";
    const bodyLower = `${srcText} ${oneLine}`.toLowerCase();

    let allowed = catEntries.filter((c) => !(recentPos.has(c.path) && recentPos.get(c.path) < hardWindow));
    if (!allowed.length) allowed = catEntries.filter((c) => c.path !== idx[0]?.image);
    if (!allowed.length) allowed = catEntries;

    let bestScore = -Infinity;
    let bestList = [];
    for (const c of allowed) {
      let sc = scorePhotoForEpisode(c, headLower, bodyLower);
      const pos = recentPos.get(c.path);
      if (pos !== undefined && pos < softWindow) sc -= 8;
      if (sc > bestScore) {
        bestScore = sc;
        bestList = [c.path];
      } else if (sc === bestScore) {
        bestList.push(c.path);
      }
    }
    ep.image = bestList[fnv1a32(seed) % bestList.length];
    return;
  }

  let files = [];
  try {
    const allFiles = (await readdir(`${dir}/img`))
      .filter((f) => /\.(?:jpg|jpeg|png|webp|svg)$/i.test(f) && !/\.diagram\.png$/i.test(f))
      .sort();
    const photoFiles = allFiles.filter((f) => /^photo-.*\.(?:jpg|jpeg|png|webp)$/i.test(f));
    files = photoFiles.length ? photoFiles : allFiles;
  } catch {}
  if (!files.length) return;
  const pool = files.map((f) => `${dir}/img/${f}`);
  const windowSize = Math.min(Math.max(1, pool.length - 4), 18);
  let candidates = pool.filter((p) => !(recentPos.has(p) && recentPos.get(p) < windowSize));
  if (!candidates.length) candidates = pool.filter((p) => p !== idx[0]?.image);
  if (!candidates.length) candidates = pool;
  ep.image = candidates[fnv1a32(seed) % candidates.length];
}

function parseEpisodeJson(raw) {
  const cleaned = String(raw || "").trim().replace(/^```json\s*|\s*```$/gi, "").replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(cleaned);
}

const QUALITY_MIN = Number(process.env.QUALITY_MIN ?? 80); // briefings below this lint score are not published (0 disables the gate)
const MAX_SAMPLES = 3; // how many full generations we are willing to polish per domain per run

async function genJsonRetry(prompt) {
  const { res } = await genWithFallback(TEXT_MODELS, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } });
  return parseEpisodeJson(res.candidates[0].content.parts[0].text);
}

async function genValidatedEpisode(d, candidates) {
  const body = {
    contents: [{ parts: [{ text: PROMPT(d, candidates) }] }],
    generationConfig: { responseMimeType: "application/json" },
  };
  let lastErr = "all models failed";
  let best = null, samples = 0;
  for (const m of TEXT_MODELS) {
    if (samples >= MAX_SAMPLES) break;
    try {
      const r = await gen(m, body);
      const raw = r.candidates?.[0]?.content?.parts?.[0]?.text;
      if (r.error || !raw) {
        lastErr = `${m}: ${r.error?.message || "empty response"}`;
      } else {
        let ep = parseEpisodeJson(raw);
        validate(ep, d);
        samples++;
        const pick = Number.isInteger(ep.sourceIndex) && ep.sourceIndex >= 1 && ep.sourceIndex <= candidates.length ? candidates[ep.sourceIndex - 1] : candidates[0];
        const out = await polishEpisode({ ep, d, item: pick, genJson: genJsonRetry, validate, minScore: QUALITY_MIN, mode: QUALITY_MODE });
        ep = out.ep;
        const report = out.report;
        ep.quality = { score: report.score, scoreBefore: out.startScore, revised: out.revised, steps: out.steps, errors: report.errors.map((e) => e.id), warnings: report.warns.map((w) => w.id).slice(0, 12) };
        console.log(`  [${d.id}] sample ${samples} (${m}): quality ${out.startScore} -> ${report.score}${out.steps.length ? ` [${out.steps.join(", ")}]` : ""}`);
        if (!best || report.score > best.score) best = { model: m, ep, score: report.score };
        if (report.score >= QUALITY_MIN) return { model: m, ep };
      }
    } catch (e) {
      lastErr = `${m}: ${e.message}`;
    }
    await sleep(1200);
  }
  if (best && QUALITY_MIN > 0 && best.score < QUALITY_MIN) throw new Error(`quality gate: best score ${best.score} < ${QUALITY_MIN} after ${samples} sample(s); not published, will retry next run`);
  if (best) return { model: best.model, ep: best.ep };
  throw new Error(lastErr);
}

const published = [];
async function run(d) {
  const dir = `episodes/${d.id}`;
  await mkdir(dir, { recursive: true });
  let idx = [];
  try { idx = JSON.parse(await readFile(`${dir}/index.json`, "utf8")); } catch {}
  let latestIsLegacy = true;
  try {
    const curLatest = JSON.parse(await readFile(`${dir}/latest.json`, "utf8"));
    latestIsLegacy = curLatest?.scenes?.[0]?.type !== "system";
  } catch {}

  const seen = new Set(idx.flatMap((e) => [e.source, e.url, normTitle(String(e.source || "").split(" — ")[0]), normUrl(e.url)].filter(Boolean)));
  const candidates = await fetchCandidates(d, seen, FORCE || latestIsLegacy);
  if (!candidates.length) return console.log(`[${d.id}] no new items, skipped`);

  const { model: usedModel, ep } = await genValidatedEpisode(d, candidates);

  const pickIdx = Number.isInteger(ep.sourceIndex) && ep.sourceIndex >= 1 && ep.sourceIndex <= candidates.length ? ep.sourceIndex - 1 : 0;
  const item = candidates[pickIdx];
  delete ep.sourceIndex;
  const now = new Date().toISOString();
  const srcTitle = item.sourceName ? `${item.title} — ${item.sourceName}` : item.title;
  ep.id = now.slice(0, 16).replace(":", "-");
  ep.generatedAt = now;
  ep.domain = d.id;
  ep.source = { title: srcTitle, url: item.url };

  await ensureCompleteTranslations(ep);
  await addImage(dir, ep, d, idx);

  await writeFile(`${dir}/latest.json`, JSON.stringify(ep, null, 2));
  await writeFile(`${dir}/${ep.id}.json`, JSON.stringify(ep, null, 2));
  idx = [
    {
      id: ep.id,
      generatedAt: ep.generatedAt,
      headline: ep.headline,
      source: srcTitle,
      url: item.url,
      ...(ep.image ? { image: ep.image } : {}),
      ...(ep.imageRemote ? { imageRemote: ep.imageRemote } : {}),
      ...(ep.imageSourceId ? { imageSourceId: ep.imageSourceId } : {}),
    },
    ...idx.filter((e) => e.id !== ep.id),
  ];
  const catalog = await loadPhotoCatalog();
  const fallbackPool = (catalog?.[d.id] || []).map((c) => c.path);
  await pruneOldDynamicPhotos(dir, idx, fallbackPool);
  await writeFile(`${dir}/index.json`, JSON.stringify(idx, null, 2));
  console.log(`[${d.id}] saved ${ep.id} (${usedModel}, picked #${pickIdx + 1}/${candidates.length} from ${item.sourceName}): ${ep.headline}`);
  published.push({ domain: d, ep });
}

async function notifyPhone() {
  if (!published.length) return;
  const first = published[0];
  const title = published.length === 1
    ? `zephyrbrief · ${first.domain.name}`
    : `zephyrbrief · ${published.length} new briefings`;
  const lines = published.slice(0, 8).map(({ domain: d, ep }) => `${d.name}: ${ep.headline}`).join("\n");
  const firstUrl = `https://zephyrbrief.com/?d=${first.domain.id}`;

  const pushSecret = process.env.PUSH_SECRET?.trim();
  if (pushSecret) {
    try {
      const r = await fetch("https://zephyrbrief.com/api/notify", {
        method: "POST",
        headers: { "content-type": "application/json", "x-push-secret": pushSecret },
        body: JSON.stringify({
          title,
          body: published.length === 1 ? first.ep.headline : lines,
          url: `/read.html?d=${first.domain.id}`,
        }),
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed zephyrbrief Web Push:", r.status);
    } catch (e) { console.warn("web push failed:", e.message); }
  }

  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (discordUrl) {
    try {
      const desc = published.slice(0, 8).map(({ domain: d, ep }) =>
        `• **${d.name}** — [${ep.headline}](https://zephyrbrief.com/?d=${d.id})`
      ).join("\n");
      const content = published.length === 1
        ? `**${first.domain.name}:** ${first.ep.headline}`
        : `**${published.length} new briefings** — ${first.domain.name}: ${first.ep.headline}`;
      await fetch(discordUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: "zephyrbrief",
          content,
          embeds: [{ title, url: firstUrl, color: 0xc96442, description: desc }],
        }),
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed Discord notification:", title);
    } catch (e) { console.warn("discord notify failed:", e.message); }
  }

  const topic = process.env.NTFY_TOPIC?.trim();
  if (topic) {
    try {
      await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
        method: "POST",
        headers: { Title: title, Priority: "high", Click: firstUrl, Tags: "newspaper" },
        body: lines,
        signal: AbortSignal.timeout(15000),
      });
      console.log("pushed ntfy notification:", title);
    } catch (e) { console.warn("ntfy notify failed:", e.message); }
  }
}

async function getLatestTimestamp(domainId) {
  try {
    const ep = JSON.parse(await readFile(`episodes/${domainId}/latest.json`, "utf8"));
    const t = Date.parse(ep?.generatedAt || "");
    if (Number.isFinite(t)) return t;
  } catch {}
  return 0;
}

// Refresh stalest domains first so no domain ever falls behind
const domainTimestamps = new Map(await Promise.all(todo.map(async (d) => [d.id, await getLatestTimestamp(d.id)])));
const orderedTodo = [...todo].sort((a, b) => (domainTimestamps.get(a.id) || 0) - (domainTimestamps.get(b.id) || 0));

const CONCURRENCY = Math.max(1, Math.min(6, Number(process.env.DOMAIN_CONCURRENCY || 3)));
const MAX_RUN_MS = Math.max(5, Number(process.env.MAX_RUN_MINUTES || 48)) * 60_000;
const startedAt = Date.now();
let nextIdx = 0;

async function worker(workerId) {
  if (workerId > 0) await sleep(workerId * 1200);
  while (nextIdx < orderedTodo.length) {
    if (Date.now() - startedAt >= MAX_RUN_MS) {
      console.warn(`[budget] reached ${Math.round(MAX_RUN_MS / 60000)}m time budget; stopping cleanly so ${published.length} new briefing(s) publish safely.`);
      return;
    }
    const d = orderedTodo[nextIdx++];
    try {
      await run(d);
    } catch (e) {
      console.error(`[${d.id}] failed:`, e.message);
    }
    await sleep(1000);
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, orderedTodo.length) }, (_, i) => worker(i)));
await notifyPhone();
