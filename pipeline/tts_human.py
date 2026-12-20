#!/usr/bin/env python3
"""Two-host conversational TTS for zephyrbrief briefings (free: Microsoft Edge neural voices + ffmpeg).

Why this is less "robotic" than plain per-chunk synthesis:
  * newest HD-style *Multilingual* neural voices (far more natural prosody than the classic Neural ones)
  * each speaker turn is synthesised whole (not chopped into 250-char pieces) so intonation carries across sentences
  * text is prepared for speech (symbols/abbreviations spelled out, dashes -> breaths)
  * small per-turn pace jitter so the delivery isn't metronomic
  * turns are stitched with human-length gaps, edges trimmed, and loudness-normalised like a real podcast mix

usage: tts_human.py "<narration with 'Ava: ..' / 'Brian: ..' turns>" out.mp3
"""
import asyncio, hashlib, os, re, subprocess, sys, tempfile

import edge_tts

VOICES = {
    "ava": [("en-US-AvaMultilingualNeural", 4), ("en-US-EmmaMultilingualNeural", 4), ("en-US-AvaNeural", 5)],
    "brian": [("en-US-BrianMultilingualNeural", 2), ("en-US-AndrewMultilingualNeural", 2), ("en-US-BrianNeural", 4)],
}
SR = 24000


def spoken(text: str) -> str:
    t = text
    t = re.sub(r"[*_`#]+", "", t)
    t = re.sub(r"\s*[—–]\s*", ", ", t)           # dashes become natural breaths
    t = t.replace("…", "...")
    t = re.sub(r"\bvs\.?\b", "versus", t, flags=re.I)
    t = re.sub(r"\be\.g\.,?", "for example,", t, flags=re.I)
    t = re.sub(r"\bi\.e\.,?", "that is,", t, flags=re.I)
    t = re.sub(r"\betc\.", "and so on.", t, flags=re.I)
    t = t.replace("&", " and ").replace("≈", " about ").replace("×", " times ").replace("→", " to ").replace("%", " percent")
    t = re.sub(r"\s{2,}", " ", t).strip()
    return t


def split_sentences(text: str, limit: int = 720):
    sents = [s.strip() for s in re.findall(r"[^.!?]+[.!?]+[\"')\]]*(?:\s+|$)|[^.!?]+$", text) if s.strip()]
    chunks, cur = [], ""
    for s in sents:
        if len(cur) + len(s) + 1 <= limit:
            cur = f"{cur} {s}".strip()
        else:
            if cur:
                chunks.append(cur)
            cur = s
    if cur:
        chunks.append(cur)
    return chunks or [text]


def jitter(seed: str, lo: int, hi: int) -> int:
    h = int(hashlib.md5(seed.encode()).hexdigest()[:6], 16)
    return lo + h % (hi - lo + 1)


async def synth(text: str, speaker: str, seed: str) -> bytes:
    last = None
    for voice, base in VOICES[speaker]:
        rate = base + jitter(seed, -2, 3)
        for _ in range(2):
            try:
                buf = bytearray()
                comm = edge_tts.Communicate(text, voice, rate=f"{rate:+d}%", pitch="+0Hz")
                async for msg in comm.stream():
                    if msg["type"] == "audio":
                        buf.extend(msg["data"])
                if len(buf) > 1024:
                    return bytes(buf)
            except Exception as e:  # noqa: BLE001
                last = e
                await asyncio.sleep(0.8)
    raise last or RuntimeError("tts failed")


def mix(items, out):
    """items: [("f", path) | ("s", seconds)] -> trimmed, gapped, loudness-normalised mono mp3."""
    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    chains, labels = [], ""
    for i, (kind, val) in enumerate(items):
        if kind == "f":
            cmd += ["-i", val]
            chains.append(
                f"[{i}:a]aresample={SR},aformat=channel_layouts=mono,"
                "silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.015,areverse,"
                f"silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.015,areverse[a{i}]"
            )
        else:
            cmd += ["-f", "lavfi", "-t", f"{val:.3f}", "-i", f"anullsrc=r={SR}:cl=mono"]
            chains.append(f"[{i}:a]aresample={SR},aformat=channel_layouts=mono[a{i}]")
        labels += f"[a{i}]"
    chains.append(f"{labels}concat=n={len(items)}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=9,aresample={SR}[out]")
    cmd += ["-filter_complex", ";".join(chains), "-map", "[out]", "-ac", "1", "-ar", str(SR), "-c:a", "libmp3lame", "-b:a", "56k", out]
    subprocess.run(cmd, check=True, timeout=120)


async def main():
    text, out = sys.argv[1], sys.argv[2]
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    turns = []
    for idx, line in enumerate(lines):
        m = re.match(r"^(Ava|Brian)\s*[:：]\s*(.+)$", line, re.I)
        if m:
            turns.append((m.group(1).lower(), m.group(2).strip()))
        else:
            turns.append(("ava" if idx % 2 == 0 else "brian", line))

    has_ffmpeg = subprocess.run(["ffmpeg", "-version"], capture_output=True).returncode == 0
    with tempfile.TemporaryDirectory() as td:
        items, raw = [], bytearray()
        for ti, (spk, body) in enumerate(turns):
            chunks = split_sentences(spoken(body))
            for ci, ch in enumerate(chunks):
                audio = await synth(ch, spk, f"{out}:{ti}:{ci}")
                raw.extend(audio)
                p = os.path.join(td, f"t{ti}_{ci}.mp3")
                open(p, "wb").write(audio)
                if ci > 0:
                    items.append(("s", 0.11))
                items.append(("f", p))
                await asyncio.sleep(0.2)
            if ti < len(turns) - 1:
                items.append(("s", 0.20 + jitter(f"gap:{out}:{ti}", 0, 14) / 100))
        if has_ffmpeg:
            try:
                mix(items, out)
                return
            except Exception as e:  # noqa: BLE001
                print("ffmpeg mix failed, falling back to raw concat:", e, file=sys.stderr)
        open(out, "wb").write(raw)


asyncio.run(main())
