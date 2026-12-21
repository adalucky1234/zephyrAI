---
name: glossary-quality
description: >-
  Use when generating, reviewing or fixing the hover glossary of a zephyrbrief episode
  (scenes[0].glossary and glossary/<domain>.json). Judges whether the highlighted terms are the
  ones a newcomer actually needs, that each concept is highlighted once per reading section, and
  that the article's own coined or named mechanisms are never missed.
---

# Glossary quality

The glossary exists so a curious non-expert can read the expert text and the phase walkthrough
**without leaving the page**. Highlights are a promise: "this word is worth a pause". Break that
promise (generic words, repeats, missing the key idea) and readers stop hovering.

## The one test

Read only the highlighted words of the phase walkthrough. Do they name the article's key moving
parts in order? Then read the un-highlighted text: is there any phrase a newcomer would stumble on
that is NOT highlighted (e.g. "dynamic memory exchange")? Both answers must be good.

## Generation checklist
- Pick 8–12 terms for THIS article. Priority order: (1) the article's **named or coined mechanisms and components** — the phrases the text itself introduces ("dynamic memory exchange", "prompted classifier", "human oversight runtime", "Codex design engine"); (2) acronyms and jargon that gate understanding; (3) domain concepts the argument depends on; (4) measures/metrics the claim rests on.
- **Cover every phase**: each phase `detail` must contain at least one glossary term, and the box labels (node `label`) that carry the idea should be explained (term or `aka`).
- **Coined phrases beat single words.** Prefer "context window store" or "dynamic memory exchange" over "agent", "model", "system", "data", "network", "process", "tool". Only define a generic word if the article gives it a special meaning, and then define it in that sense.
- **One entry per concept.** Never list "context window" and "context windows", or "agent" and "agents", twice. Put variants in `aka`. Never list a term and its own abbreviation as two entries.
- Terms must appear **verbatim** (case-insensitive) in the node `deep` texts, `flowSummary` or phase `detail`s — that is what the highlighter matches.
- Definition ≤30 words, says what the thing **is/does in this article's sense**, plain English, never circular, no unexplained second jargon term.
- Skip terms the same sentence already explains, and skip company/product names unless the product itself is the concept.

## How the page uses the glossary (so you write for it)
- Matching is case-insensitive on whole words; plural/inflected forms match; longest phrase wins.
- A concept is highlighted **once per reading section**: the whole "Overall flow, phase by phase" block is one section, and each box's expert panel is another. So the first mention is highlighted, repeats are plain text.
- Article terms override the domain list (`glossary/<domain>.json`, ~40 evergreen terms) for the same concept. The domain list may contain generic words like "Agent"; that is fine because of once-per-section, but the article list must not rely on it for the article's key ideas.

## Review rubric
Score each 0–5. Pass = total ≥ 20/25 and Salience ≥ 3.

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Salience | every key coined/named mechanism is defined | misses the idea the phase is about |
| Coverage | each phase has ≥1 term; crux box explained | one phase has no highlight at all |
| Non-redundancy | one entry per concept, generic words absent | "agent", "model", "windows"/"window" duplicates |
| Definition quality | ≤30 words, article-specific, non-circular | dictionary definition, restates the term |
| Fit with text | terms verbatim in text, each appears where it matters | terms that never appear |

## Anti-patterns (seen on this site)
- "context window" highlighted in phase 2 and again as "context windows" in phase 3 (fixed in the UI by once-per-section dedupe; do not create two entries).
- "agent" highlighted in two phase cards.
- The phrase **"dynamic memory exchange"** — the article's name for what the cached-memory step does — had no entry, while a generic word did.
- Glossary built only from words that "sound technical" instead of from the box labels and the phrases the phases introduce.

## Fix playbook
1. List candidates: every node `label`/`plainName`, every phrase after "This/These/Such …" in the phase texts, every acronym, every repeated 2–3 word noun phrase.
2. Cross out generic single words and anything the text already explains in place.
3. Add the coined/named mechanisms first, then fill remaining slots by gating-importance. Ensure each phase has ≥1.
4. Merge duplicates into one entry with `aka`.
5. Re-run `node pipeline/quality.mjs <episode.json>` and fix every `gloss.*` finding. Edit both `latest.json` and the archived `<id>.json`.
