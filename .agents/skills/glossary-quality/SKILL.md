---
name: glossary-quality
description: >-
  Use when generating, reviewing or fixing the hover glossary of a zephyrbrief episode
  (scenes[0].glossary and glossary/<domain>.json). Judges whether EVERY diagram box's Expert view
  and EVERY phase walkthrough card highlights at least 2 meaningful domain terms, each concept is
  highlighted once per reading section, and the article's own coined mechanisms are never missed.
---

# Glossary quality

The glossary exists so a curious non-expert can open **any diagram box's Expert view** OR read
**Overall flow, phase by phase** without leaving the page. Highlights are a promise: every section
the reader opens has helpful hover definitions on the real terminology, with zero empty boxes and
zero repetitive noise.

## The one test

1. Click **every single box (1..N)** in the diagram and open `🔬 Go deeper — expert view`: does
   EVERY box highlight **at least 2 meaningful domain terms** (`deep` + `From the source`), with no
   box left at 0 or 1?
2. Read **Overall flow, phase by phase**: does the overview lead have ≥1 highlight, and does
   **every Phase card (Phase 1..N)** render **≥2 distinct highlighted terms** without repeating the
   same concept across phases?
3. Read the un-highlighted text in every section: is any coined mechanism or technical term left
   unexplained (e.g. "dynamic memory exchange", "transporter-mediated process", "systemic bioavailability")?

## Generation checklist
- Emit **14–24 entries** in `scenes[0].glossary` for THIS article so there are enough terms to cover **every diagram box's Expert view AND every phase card**.
- **Priority order**:
  1. The article's **named or coined mechanisms and components** — the phrases the text itself introduces ("dynamic memory exchange", "prompted classifier", "transporter-mediated process", "phosphocreatine pool");
  2. Technical terms and acronyms in **each node's `deep` and `mechanism`** ("gastrointestinal tolerance", "systemic bioavailability", "intramuscular", "heterogeneity");
  3. Domain concepts and measures/metrics the argument depends on.
- **Every-Section Coverage (MANDATORY — enforced by automated lint)**:
  - **Every diagram box (`nodes[0..N-1]`)**: its Expert view (`deep` + `mechanism`) MUST render **≥ 2 distinct highlighted terms**! Never leave Box 1 (intake/setup) or the final outcome box with 0 or 1 highlight.
  - **Every Phase card (`explain.flowPhases[0..K-1]`)**: MUST render **≥ 2 distinct highlighted terms AFTER shared-scope deduplication across Phase 1..K** (if Phase 1 already highlighted a concept, Phase 2 and Phase 3 need at least 2 OTHER terms of their own!).
  - **Overview lead (`explain.flowSummary`)**: MUST render **≥ 1 highlighted term** (it uses its own scope so it does not consume Phase 1..K's highlights).
- **Coined phrases beat generic single words.** Never define generic prose words (`agent`, `model`, `system`, `data`, `network`, `process`, `tool`, `method`, `study`, `result`, `output`, `input`).
- **One entry per concept.** Never list `"context window"` and `"context windows"` twice; put variants/plurals/abbreviations in `aka`.
- Terms (or an `aka` variant) must appear **verbatim** (case-insensitive) in the node `deep`/`mechanism` texts, `flowSummary`, or phase `detail`s.
- Definition ≤30 words, plain English, says what the thing **is/does in this article's sense**, non-circular, no unexplained second jargon term.

## How the page uses the glossary
- Matching is case-insensitive on whole words (except short ALL-CAPS acronyms ≤6 chars like `OS`, `ATP`, `C2PA`), plural-tolerant, longest phrase wins.
- Scopes:
  1. Each diagram box's **Expert view** (`deep` + `From the source`) has its own `dockScope` (each concept highlighted once inside that box).
  2. `.sm-flow-lead` (`flowSummary`) has its own `leadScope`.
  3. All stacked Phase cards (`Phase 1..N`) share one `phasesScope` so a concept highlighted in Phase 1 is not underlined again in Phase 2 or Phase 3.

## Review rubric
Score each 0–5. Pass = total ≥ 22/25, Per-box coverage ≥ 4, Per-phase coverage ≥ 4.

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Per-box Expert view coverage | every box (1..N) renders ≥ 2 distinct highlights | any box's Expert view has 0 highlights |
| Per-phase walkthrough coverage | every phase card renders ≥ 2 distinct highlights (no repeats) | any phase card renders 0 highlights |
| Salience | every coined mechanism & technical barrier is defined | misses "dynamic memory exchange" or "systemic bioavailability" |
| Non-redundancy | one entry per concept, zero generic words | "agent", "model", or singular/plural duplicates |
| Definition quality | ≤30 words, article-specific, plain English, non-circular | dictionary boilerplate or restates the term |

## Anti-patterns (seen on this site)
- Box 1's Expert view (`Oral Creatine Load`: "transporter-mediated process", "gastrointestinal tolerance", "heterogeneity", "systemic bioavailability") had **zero** glossary highlights because all 12 glossary slots were spent on downstream steps.
- `flowSummary` sharing a scope with `Phase 1..N` and stealing Phase 1's only term, leaving Phase 1 with 0 highlights.
- `"context window"` highlighted twice across Phase 2 and Phase 3, or generic `"agent"` underlined in ordinary prose.

## Fix playbook
1. Run `node pipeline/quality.mjs episodes/<domain>/latest.json` — inspect every `gloss.box-empty`, `gloss.box-thin`, `gloss.phase-empty`, `gloss.phase-thin`, and `gloss.missing-concept` line.
2. Walk **box by box (`nodes[0]` through `nodes[N-1]`)**: read its `deep` and `mechanism` text, and ensure at least 2 concrete technical terms/phrases appearing verbatim in that box are in `scenes[0].glossary` (or `glossary/<domain>.json`).
3. Walk **phase by phase (`flowPhases[0]` through `flowPhases[K-1]`)** in order, tracking already-used concepts, and ensure each phase has at least 2 NEW terms appearing verbatim in its `detail`.
4. Keep 14–24 clean, non-redundant entries with crisp ≤30-word plain-English definitions.
5. Run `node tools/fix-episode.mjs <domain> --no-translate` and verify 0 `gloss.*` errors or warnings remain.
