---
name: explanation-quality
description: >-
  Use when writing, reviewing or fixing any explanatory text in a zephyrbrief episode: the
  one-line story, analogy, per-box plain/intuition/expert text, phase walkthroughs, hover
  glossary, spoken narration and FAQ. Judges clarity for the public and rigor for experts.
---

# Explanation quality

Every box and phase is explained at **two depths for two readers**: a curious non-expert
(plain + intuition) and a domain expert (deep). Both must be true, and neither may be filler.

## The one test

Give the text to someone outside the field: can they repeat the idea in their own words?
Give the expert text to a practitioner: would they learn something or at least find it correct?

## Generation checklist
**Ladder (each layer has its own job — never repeat across layers):**
- `explain.oneLine` ≤28 words, zero jargon, tells the whole story. `analogy` ("Think of it like…", ≤45 words) maps the diagram stage by stage; reuse the same analogy in node `intuition`.
- Per node: `plainName` (2–4 everyday words) → `plain` (ONE sentence ≤24 words: what it does) → `intuition` (≤2 sentences/45 words: the big-picture idea via the analogy) → `deep` (3–5 sentences/≤120 words for experts: mechanism, trade-offs, failure modes, what to verify) → `constraint` (the catch, one sentence).
- `deep` adds information beyond `mechanism`; it never invents numbers, citations or study names.
- Phase `detail` (50–80 words): names its boxes in plain words, says how arrows interact, the trade-off, and the hand-off. `flowSummary` (35–55 words) walks start → pivot → outcome.

**Plain-language rules:**
- Define or avoid every acronym on first use. Short sentences. Active voice. Concrete nouns, everyday verbs.
- Banned in plain layers: leverage, paradigm, synergy, orthogonal, holistic, ecosystem (unless literal), utilize, operationalize, stakeholder, unfair advantage, playbook.
- Never refer to nodes by id ("n2"), or say "the provided data", "as the constraint states", "the source says".

**Glossary (hover tooltips):** 8–12 domain terms that literally appear in `deep` or phase text; each definition ≤30 words, says what the term *does/is* in this context and is not circular.

**Narration (spoken):** 4 turns `Ava:` / `Brian:` / `Ava:` / `Brian:`, 80–115 words. Jump straight into the substance of the story — never open with `"Wait, hold on..."` or `"Okay, hear me out"`, and never use recurring gimmick catchphrases (`"Take off the spacesuit"`, `"from first principles"`, `"I am your navigator"` / `"我是你的导航员"`). Include 2–3 natural inline Gemini 3.8 vocal tags (`<chuckle>`, `<laugh>`, `<sigh>`, `<short pause>`, `<breath>`) for lively NotebookLM-style podcast banter and light chuckles/laughs (skip laughter tags only on grim tragedy/fatality stories). Contractions, short spoken sentences, numbers spelled out as spoken, no symbols/digits/emoji/markdown/parentheses.

**FAQ:** 4 questions specific to this article (a finding, a bottleneck, the biggest limitation, a real-world next step) with 2–3 sentence answers grounded in the source. Open questions get open answers — never "Yes."

## Review rubric
Score each 0–5. Pass = total ≥ 24/35 and Accuracy ≥ 4.

| Dimension | 5 looks like | 0–1 looks like |
|---|---|---|
| Accuracy | every claim true to source/standard knowledge | plausible-sounding errors, invented figures |
| Plain clarity | grade ≤ 9 reading level, no unexplained terms | jargon walls |
| Layering | plain / intuition / deep / catch each add something | same sentence four ways |
| Analogy | one consistent, mappable picture | analogy that breaks at box 3 |
| Expert value | trade-offs + failure modes + what to verify | paraphrase of the plain text |
| Flow | phases read as one story with hand-offs | list of unrelated paragraphs |
| Voice | spoken audio sounds like two people thinking aloud | read-aloud abstract |

## Anti-patterns
- `plain` and `intuition` nearly identical.
- `deep` = `mechanism` + `constraint` pasted together.
- Glossary of generic words ("system", "model") or circular definitions ("A transformer is a transformer model").
- Narration containing "98%" or "(see Fig. 2)".

## Fix playbook
Rewrite from the outside in: oneLine → analogy → plain → intuition → catch → deep → phase details → glossary → narration. After editing narration, regenerate audio (`node tools/regen-audio.mjs <domain>`). Re-run `node pipeline/quality.mjs`.
