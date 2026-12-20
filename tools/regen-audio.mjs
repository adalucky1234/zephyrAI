// One-off / maintenance: re-synthesise the audio of each domain's latest briefing with pipeline/tts_human.py.
// Usage: node tools/regen-audio.mjs [domainId ...]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
const TTS = new URL("../pipeline/tts_human.py", import.meta.url).pathname;

const domains = JSON.parse(await readFile("domains.json", "utf8")).map((d) => d.id);
const only = process.argv.slice(2);
const todo = (only.length ? domains.filter((d) => only.includes(d)) : domains);

async function one(d) {
  const latestPath = `episodes/${d}/latest.json`;
  const ep = JSON.parse(await readFile(latestPath, "utf8"));
  await mkdir(`episodes/${d}/audio/${ep.id}`, { recursive: true });
  const audio = [];
  for (const [i, s] of ep.scenes.entries()) {
    const out = `episodes/${d}/audio/${ep.id}/${i}_v3.mp3`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await run("python3", [TTS, s.narration, out], { timeout: 180000 }); audio[i] = out; break; }
      catch (e) { if (attempt === 2) console.warn(`  ✗ ${d} scene ${i}: ${String(e.message).slice(0, 120)}`); }
    }
  }
  if (audio.filter(Boolean).length !== ep.scenes.length) return console.warn(`  skipped JSON update for ${d} (incomplete audio)`);
  for (const p of [latestPath, `episodes/${d}/${ep.id}.json`]) {
    let j; try { j = JSON.parse(await readFile(p, "utf8")); } catch { continue; }
    if (j.id !== ep.id) continue;
    j.scenes.forEach((s, i) => { s.audio = audio[i]; });
    await writeFile(p, JSON.stringify(j, null, 2) + "\n");
  }
  console.log(`  ✓ ${d} ${ep.id}`);
}

const queue = [...todo];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await one(queue.shift()); }));
console.log("done");
