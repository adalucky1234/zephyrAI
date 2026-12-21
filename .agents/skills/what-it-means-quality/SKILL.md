---
name: what-it-means-quality
description: >-
  Use when generating, reviewing or fixing a zephyrbrief "What It Means" chapter
  (scenes[2]: three audience directions with today's approach vs a smarter approach and a
  next-move blueprint). Judges usefulness, concreteness, honesty and safety of the advice.
---

# What It Means quality

This chapter turns the news into a decision. A reader should leave knowing **what they would do
differently on Monday** — or, when the evidence is too early, exactly what to watch instead.

## The one test

Pick one persona. Can they act on `blueprint.move` today without reading anything else, and would a
domain expert nod rather than wince?

## Generation checklist
- Exactly 3 directions, one per domain persona, each a *different decision* (build / buy / govern, treat / train / research…), never the same advice reworded.
- `oldWay` is a real, common habit (not a strawman): `steps` = trigger → bottleneck trap → wasted effort/leak (≤30 chars each); `friction` says concretely where time, accuracy, safety, yield or money leaks.
- `newWay` is the smarter approach grounded in the article: `steps` = smart entry → structural lever → compounding edge; `delta` states the source-grounded change (use a metric only if the source has it).
- Old and new must differ in substance, not wording. The ★ lever step is the article's key idea.
- `diffExplainer`: two punchy plain-English sentences (Gen-Z voice is fine) that explain why the old way gets stuck and why the new move avoids it — accurate first, funny second.
- `blueprint.move` is an imperative decision rule, audit check, question to ask or trigger to watch (≥8 words, starts with a verb). `metric` is something measurable. `guardrail` = "Apply when … · Skip/Watch out when …".
- If the evidence is early (maturity rung ≤ 2, animal/cell/theory) the whole chapter is a **watchlist**: `actionability: "watchlist"` and moves are "what to track / what would change my mind", not "adopt this".
- Safety: never give personal medical, dosing, legal or investment instructions (no "take 5 g", "buy/sell X"). Describe decisions at the level of clinicians, programs, funds or teams, and name what a professional should verify.
- Banned words: unfair advantage, playbook, hack, secret, 10x.

## Review rubric
Score each 0–5. Pass = total ≥ 21/30, Honesty ≥ 3 and Safety = 5 (any safety violation fails the chapter).

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Concreteness | Monday-morning action with a metric | "stay informed", "leverage insights" |
| Distinct audiences | three different decisions | same advice × 3 |
| Honesty | advice scaled to the evidence level | adopt-now advice on a mouse study |
| Contrast | old vs new differ in mechanism | strawman vs hero |
| Groundedness | delta/lever traceable to the article | invented stats or tooling |
| Safety | no individualized medical/financial directives | doses, tickers, "you should buy" |

## Anti-patterns
- Persona label with generic advice ("As a CISO, stay vigilant").
- Metric = "success", guardrail = "use judgment".
- `newWay` introduces tools the article never mentions.

## Fix playbook
Start from the article's key idea; ask "who changes what decision because of this?" for each persona; write the move as a rule; add the apply/skip condition; downgrade to watchlist if evidence is early. Re-run `node pipeline/quality.mjs`.
