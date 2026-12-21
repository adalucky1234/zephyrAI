---
name: system-map-quality
description: >-
  Use when generating, reviewing or fixing a zephyrbrief System Map (Chapter 1,
  scenes[0]: layers / nodes / edges / flow / explain.flowPhases). Judges whether the
  diagram conveys the article's real mechanism and key idea instead of a generic template.
---

# System Map quality

The System Map is the first thing a reader sees. Its job: **let someone rebuild the article's
core idea from the picture alone** — what causes what, where the catch is, what comes out.

## The one test

Cover the headline. Read only box names, arrows and arrow labels left to right.
Can you say what the article found/announced and *why it matters*? If not, the diagram is decoration.

## Generation checklist
- Build the map from THIS article's cause-and-effect chain, not from a domain template. The lane/badge lists in the domain lens are a menu of ideas, never a mold.
- 6–9 nodes, 3–4 phases (`explain.flowPhases` must partition every node id exactly once, left to right in causal order), 6–12 edges, exactly ONE `crux:true` node.
- The crux is the node where the article's claim, trade-off or surprise lives — not simply "the middle box".
- Every node is something the source states (or a standard mechanism it relies on, explained in `deep`). Never invent numbers, names or results. `signals` only for figures literally in the source; otherwise `[]`.
- Node `label` ≤22 chars, concrete and specific ("Dual IO die split", not "Core module"). `plainName` = 2–4 everyday words. No two nodes may be synonyms.
- Edge labels are 1–3 verbs/short phrases (≤18 chars) that say what flows or why ("saturates", "caps output"). Never leave "drives" as the default on more than a third of the edges. Use `inhibit` for gating/limits/blocks and `fault` for leaks/failure paths so the picture shows what *limits* the claim, not only the happy path.
- Badge = honest ≤14-char role label of THAT node. Use a lens badge only if it truly fits; otherwise coin a plain one. Never stamp "RTL SPEC" on a memory-channel box just because the lens listed it.
- Phase titles are verb-led stories of ≤7 words ("Loading muscles up to their storage ceiling"), never category names or "Phase 1". Each phase `detail` (50–80 words) names its boxes in plain words, explains how they interact, the trade-off, and hands off to the next phase.
- Not every article is a mechanism (profile, retirement, policy, funding round). Then map the story's cause chain (actors → decision → mechanism of influence → consequence). Do not fabricate technical internals to fill a template.

## Review rubric
Score each 0–5. Pass = total ≥ 24/35 **and** Fidelity ≥ 3.

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Fidelity | every box/arrow traceable to the source or flagged standard background | invented facts/numbers, boxes the article never implies |
| Causality | arrows are real causes, directions right, limits (`inhibit`/`fault`) shown | arrows just mean "next", loops/duplicates, orphans |
| Crux | the article's surprise/trade-off is the starred box and the catch is explained | star on an arbitrary node |
| Plain clarity | a smart 15-year-old can follow box names + arrow labels | acronyms, jargon labels, vague nouns ("Module", "Layer") |
| Expert depth | `deep` states mechanism, trade-offs, failure modes, what to verify | `deep` repeats `mechanism` |
| Label craft | short, specific, parallel; badges honest; edges varied | "drives" everywhere, template badges, 30-char labels |
| Layout friendliness | ≤9 nodes, ≤12 edges, no phase with 0 or 4+ boxes | dense spaghetti |

## Anti-patterns (seen on this site)
- Template badge leakage: a chips node about DIMM channels badged `RTL SPEC`, a retirement-profile article drawn with `SRAM / HBM`.
- Phase = swimlane category ("Edge & Traffic") instead of a story step.
- Crux = box #3 because it is in the middle.
- Edge labels that restate the box names ("model → output : produces").
- Every edge `flow`; no gate, no failure path, so the map says "it works" with no catch.

## Fix playbook
1. Re-read the source title/abstract; list the 4–6 facts that carry the story.
2. Rename/merge boxes until each fact has exactly one home; delete boxes with none.
3. Re-label edges with the actual relationship; mark limits as `inhibit`/`fault`.
4. Move the star to the trade-off. Rewrite its `constraint` as the catch.
5. Re-partition `flowPhases`, retitle as short stories, rewrite `detail`.
6. Run `node pipeline/quality.mjs <episode.json>` and fix every error.
