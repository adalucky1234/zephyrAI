# zephyrAI

Hourly multi-domain research briefings with interactive architecture diagrams, editorial illustrations, human-like neural narration, worldwide bilingual transcripts, and follow-up Q&A. Zero paid services.

## 24/7 Cloud Setup (GitHub Actions + GitHub Pages, $0)

1. Create a new empty repository on GitHub (e.g. `zephyrAI`).
2. Push this directory to GitHub:
   ```bash
   git remote add origin https://github.com/<your-username>/zephyrAI.git
   git push -u origin main
   ```
3. Get a free Gemini API key at [aistudio.google.com](https://aistudio.google.com).
4. In your GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `GEMINI_API_KEY`
   - Secret: your Gemini key
5. Enable **GitHub Pages**: go to **Settings → Pages**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, then click **Save**.
6. Test immediately: open the **Actions** tab, select **hourly-episode**, and click **Run workflow**. From then on, it runs automatically every hour at `:07` past the hour and publishes directly to your GitHub Pages URL.

## Local preview

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Quality skills (diagrams & explanations)

Each published briefing is shaped and checked by five skill files in `.agents/skills/` (single source of truth for humans, Antigravity agents and the hourly pipeline):

| Skill | Governs |
|---|---|
| `system-map-quality` | Chapter 1 diagram: faithfulness, causality, crux, phases, labels |
| `hype-check-quality` | Chapter 2: verdict calibration, claim vs shown vs missing, watch items |
| `what-it-means-quality` | Chapter 3: concrete, honest, safe next moves for three audiences |
| `explanation-quality` | plain / intuition / expert text, phase walkthroughs, glossary, narration, FAQ |
| `briefing-review` | runbook + rubric to audit or repair an episode against its source |

How they are used:
- `## Generation checklist` sections are injected into the Gemini prompt (`pipeline/generate.mjs`).
- `pipeline/quality.mjs` lints every generated episode (structure, plain-language, numbers vs source, verdict consistency, safety, spoken-narration rules). Run it yourself: `node pipeline/quality.mjs --all`.
- If the lint finds errors or the score is below 82, `pipeline/critic.mjs` runs an LLM editor pass using the `## Review rubric` sections: it checks the briefing against the source text and returns text-only patches, which are applied only if validation passes and the lint score does not get worse. Set `QUALITY_CRITIC=always|off` to change this. Each episode stores its result in `ep.quality`.
