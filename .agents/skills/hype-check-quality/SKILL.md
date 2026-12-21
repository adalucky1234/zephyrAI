---
name: hype-check-quality
description: >-
  Use when generating, reviewing or fixing a zephyrbrief Hype Check (Chapter 2,
  scenes[1]: verdict, maturity ladder, claimCheck, watch, caveat). Judges whether the
  verdict is calibrated to the evidence and understandable to a non-specialist.
---

# Hype Check quality

The Hype Check answers one question honestly: **how much should I believe this, and what
would change my mind?** It is a calibration device, not a summary and not a take-down.

## The one test

Show the card to a skeptical friend who never read the article. After 20 seconds they should be
able to say: what is claimed, what is actually proven, what is not, and what to watch next.

## Generation checklist
- `verdict.level` must agree with evidence: `solid` = independently confirmed or an official record; `promising` = good evidence but self-reported/small/early-phase; `early` = preprint, animal/cell work, theory, or launch-day claim; `shaky` = contradicted, cherry-picked or marketing-only.
- Consistency: `solid` requires `stage` ≥ 2; `promising` requires `stage` ≥ 1; `early` requires `stage` ≤ 2. A company announcing its own product with its own numbers is never `solid`.
- `verdict.headline` (≤80 chars) holds a contrast a 15-year-old understands ("Real and live — but the numbers are self-reported.").
- `claimCheck` keeps three things separate: `claim` (what the headline says), `shown` (who demonstrated what, how big, how — study size, deployment, filing) and `missing` (the specific gap: no human trial, one site, no independent replication).
- `watch.up` / `watch.down` are concrete, checkable future events with an actor ("an independent lab reproduces the 2× speed-up", "the FDA label excludes pediatric use"). Never "more research is needed".
- `caveat` is the strongest honest counter-argument or confounder (mouse-to-human gap, one-company data, lab-vs-factory scale).
- Banned in this chapter: equilibrium, invariant, regime, operating axis, Greek letters, equations, jargon without a plain gloss. Never invent numbers.
- Narration must say the same verdict the card shows (no hype in audio, no doom in text).

## Review rubric
Score each 0–5. Pass = total ≥ 20/30 and Calibration ≥ 3.

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Calibration | level + stage match the evidence type | "solid" for a press release |
| Separation | claim / shown / missing are distinct, specific sentences | `shown` just restates `claim` |
| Specificity | names who, how many, where, how | "studies show", "experts say" |
| Actionable watch | two checkable events with actors | generic "future research" |
| Plain language | no jargon, contrast headline | academic hedging, equations |
| Honest counter-argument | the real weak point, fairly stated | strawman or boilerplate |

## Anti-patterns
- Optimism drift: everything lands on `promising`.
- Verdict/stage contradiction (`solid` at "just an idea").
- `missing` = "long-term effects unknown" for every article regardless of topic.
- Watch items that cannot ever be observed.

## Fix playbook
Decide the evidence type first (official record / peer-reviewed human data / self-reported / preprint / animal-cell / theory / marketing). Derive level + stage from it, then rewrite headline, claimCheck, watch and caveat to match. Re-run `node pipeline/quality.mjs`.
