// Maintenance helper for editing a published episode safely.
//   node tools/fix-episode.mjs <domain> [--audio] [--no-translate]
// - applies deterministic narration repairs (numbers → words, contractions, one "!" per turn, no parentheses)
// - re-translates any missing zh-CN narration (Google gtx endpoint, same as the pipeline)
// - with --audio: regenerates the three mp3 files with pipeline/tts_human.py and updates scene.audio
// - mirrors the result into the archived <id>.json, stamps ep.quality, prints the lint report
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lintEpisode } from "../pipeline/quality.mjs";
import { repairEpisode } from "../pipeline/repair.mjs";
const run = promisify(execFile);
const TTS = new URL("../pipeline/tts_human.py", import.meta.url).pathname;

const [domain, ...flags] = process.argv.slice(2);
if (!domain) throw new Error("usage: node tools/fix-episode.mjs <domain> [--audio] [--no-translate]");
const latestPath = `episodes/${domain}/latest.json`;
const ep = JSON.parse(await readFile(latestPath, "utf8"));
const scoreBefore = ep.quality?.scoreBefore ?? lintEpisode(JSON.parse(await readFile(latestPath, "utf8")), { id: domain }).score;

const changed = repairEpisode(ep);
if (changed) console.log(`repaired narration in ${changed} scene(s)`);

if (!flags.includes("--no-translate")) {
  for (const s of ep.scenes) {
    const en = String(s.narration || "").trim();
    s.i18n = s.i18n || {};
    if (!en || String(s.i18n["zh-CN"] || "").trim().length >= en.length * 0.21) continue;
    try {
      const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(en)}`;
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
      const out = ((await r.json())?.[0] || []).map((x) => x?.[0] || "").join("").trim();
      if (out.length >= en.length * 0.2) s.i18n["zh-CN"] = out;
    } catch (e) { console.warn("translate failed:", e.message); }
  }
}

if (flags.includes("--audio")) {
  await mkdir(`episodes/${domain}/audio/${ep.id}`, { recursive: true });
  for (const [i, s] of ep.scenes.entries()) {
    const out = `episodes/${domain}/audio/${ep.id}/${i}_v3.mp3`;
    await run("python3", [TTS, s.narration, out], { timeout: 240000 });
    s.audio = out;
    console.log("audio", out);
  }
}

const report = lintEpisode(ep, { id: domain });
ep.quality = { score: report.score, scoreBefore, revised: true, steps: ["manual-review"], errors: report.errors.map((e) => e.id), warnings: report.warns.map((w) => w.id).slice(0, 12) };
const text = JSON.stringify(ep, null, 2) + "\n";
await writeFile(latestPath, text);
try { await writeFile(`episodes/${domain}/${ep.id}.json`, text); } catch {}

console.log(`\n${report.score}/100  ${domain} — ${ep.headline}`);
for (const e of report.errors) console.log(`  ✗ [${e.id}] ${e.msg}`);
for (const w of report.warns) console.log(`  · [${w.id}] ${w.msg}`);
