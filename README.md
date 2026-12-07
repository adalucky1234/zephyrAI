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
