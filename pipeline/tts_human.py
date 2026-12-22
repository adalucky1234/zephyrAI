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
    "ava": [("en-US-AvaMultilingualNeural", 5, "+1Hz"), ("en-US-EmmaMultilingualNeural", 5, "+1Hz"), ("en-US-AvaNeural", 5, "+1Hz")],
    "brian": [("en-US-BrianMultilingualNeural", 2, "-1Hz"), ("en-US-AndrewMultilingualNeural", 2, "-1Hz"), ("en-US-BrianNeural", 3, "-1Hz")],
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
    for voice, base, pitch in VOICES[speaker]:
        rate = base + jitter(seed, -2, 3)
        for _ in range(2):
            try:
                buf = bytearray()
                comm = edge_tts.Communicate(text, voice, rate=f"{rate:+d}%", pitch=pitch)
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


def parse_turns(text: str):
    """Split dialogue into (speaker, body) turns even when Ava:/Brian: appear inline on one line."""
    # Insert newlines before any inline speaker tag so single-line LLM output never collapses into 1 voice
    normalized = re.sub(r"(?<!^)(?<!\n)\s+(?=(?:Ava|Brian)\s*[:：])", "\n", text.strip(), flags=re.I)
    lines = [l.strip() for l in normalized.splitlines() if l.strip()]
    turns = []
    for idx, line in enumerate(lines):
        m = re.match(r"^(Ava|Brian)\s*[:：]\s*(.+)$", line, re.I)
        if m:
            turns.append((m.group(1).lower(), m.group(2).strip()))
        elif turns:
            # Continuation line belongs to previous speaker
            prev_spk, prev_body = turns[-1]
            turns[-1] = (prev_spk, f"{prev_body} {line}".strip())
        else:
            turns.append(("ava" if idx % 2 == 0 else "brian", line))

    # Safety fallback: if text had no speaker tags at all and only 1 turn, alternate sentences so it's never a single-voice drone
    if len(turns) == 1 and len(set(s for s, _ in turns)) == 1:
        sents = [s.strip() for s in re.findall(r"[^.!?]+[.!?]+[\"')\]]*(?:\s+|$)|[^.!?]+$", turns[0][1]) if s.strip()]
        if len(sents) >= 3:
            mid = max(1, len(sents) // 2)
            turns = [
                ("ava", " ".join(sents[:1])),
                ("brian", " ".join(sents[1:mid + 1])),
                ("ava", " ".join(sents[mid + 1:])) if mid + 1 < len(sents) else ("ava", sents[-1]),
            ]
    return turns


async def main():
    text, out = sys.argv[1], sys.argv[2]
    turns = parse_turns(text)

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
                    items.append(("s", 0.09))
                items.append(("f", p))
                await asyncio.sleep(0.2)
            if ti < len(turns) - 1:
                items.append(("s", 0.14 + jitter(f"gap:{out}:{ti}", 0, 10) / 100))
        if has_ffmpeg:
            try:
                mix(items, out)
                return
            except Exception as e:  # noqa: BLE001
                print("ffmpeg mix failed, falling back to raw concat:", e, file=sys.stderr)
        open(out, "wb").write(raw)


asyncio.run(main())
