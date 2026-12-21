---
name: briefing-review
description: >-
  Use to audit or repair a published zephyrbrief episode end to end: runs the automated quality
  lint, reads the source article, scores the System Map, Hype Check, What It Means and
  explanations with the four quality skills, then patches the JSON. Also the review rubric the
  hourly pipeline's critic pass uses.
---

# Briefing review runbook

Companion skills (read the ones you need): `system-map-quality`, `hype-check-quality`,
`what-it-means-quality`, `explanation-quality`.

## Steps
1. **Lint** — `node pipeline/quality.mjs episodes/<domain>/latest.json` (or `--all`). Fix every `error`; weigh the `warn`s.
2. **Read the source** — open `source.url`; list the 4–6 facts that carry the story (who, what, how big, what's new, the catch).
3. **Idea check** — does the System Map show those facts as boxes/arrows? Do Hype Check and What It Means respect the evidence level?
4. **Score** — apply the rubrics (0–5 per dimension). Record scores + one-line reasons.
5. **Patch** — edit text fields only; keep ids, flow, layers and counts stable unless the diagram itself fails. Apply to BOTH `latest.json` and the archived `<id>.json` (same content).
6. **Regenerate audio** if any `narration` changed: `node tools/regen-audio.mjs <domain>`.
7. **Re-lint** and confirm the score did not drop.

## Review rubric
Return, for the critic pass:
- `scores`: `{ fidelity, causality, crux, plain, expert, calibration, actionability }` each 0–5.
- `missing_ideas`: key facts from the source the episode fails to convey.
- `invented`: statements/numbers not supported by the source.
- `patch`: minimal text-only edits (dotted paths → new string).

Priorities when trading off: **truth > key-idea coverage > plain clarity > expert depth > style**.

## Report format
```
<domain> · <headline>
Lint 87/100 · errors 0 · warnings 3
Map 27/35 · Hype 22/30 · Means 23/30 · Explanations 26/35
Missing idea: <fact the diagram omits>
Fixed: <what changed>
```
