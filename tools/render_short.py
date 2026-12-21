#!/usr/bin/env python3
"""Render 1080x1920 (9:16 vertical, 30fps) MP4 Shorts from zephyrbrief episodes at $0 cost.

Features:
  * Two-host neural dialogue (Ava & Brian) via Microsoft Edge Multilingual voices with exact WordBoundary timestamps
  * Ken Burns cover-art motion window + verified source stat chips + editorial serif headline
  * Animated vertical Phase timeline & mechanism cards synced to dialogue turns
  * Hype Check verdict stamp + maturity ladder + zephyrbrief.com CTA finale
  * Real PCM audio-reactive 18-bar waveform + word-by-word highlighted karaoke captions

Usage:
  uv run --python 3.13 --with "pillow>=11" --with edge-tts python tools/render_short.py robotics --out out/robotics.mp4
  uv run --python 3.13 --with "pillow>=11" --with edge-tts python tools/render_short.py --top 3 --outdir out/shorts
"""
from __future__ import annotations

import argparse
import array
import asyncio
import json
import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import edge_tts
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1920
FPS = 30
SR = 24000

VOICES = {
    "ava": [("en-US-AvaMultilingualNeural", "+5%"), ("en-US-EmmaMultilingualNeural", "+5%")],
    "brian": [("en-US-BrianMultilingualNeural", "+3%"), ("en-US-AndrewMultilingualNeural", "+3%")],
}

LEVEL_META = {
    "solid": ("SOLID EVIDENCE", (61, 139, 108), (22, 48, 38)),
    "promising": ("PROMISING", (218, 158, 52), (54, 40, 16)),
    "early": ("EARLY SIGNAL", (217, 122, 70), (56, 31, 19)),
    "shaky": ("SHAKY CLAIM", (186, 74, 74), (54, 22, 22)),
}
STAGE_LABELS = ["Idea", "Lab-tested", "Real-world", "Proven"]


def hex_rgb(h: str, default=(201, 100, 66)) -> tuple[int, int, int]:
    s = str(h or "").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            pass
    return default


def mix_rgb(a, b, t: float) -> tuple[int, int, int]:
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


FONT_CANDIDATES = {
    "serif": [
        "/System/Library/Fonts/NewYork.ttf",
        "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
        "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    ],
    "sans_bold": [
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/HelveticaNeue.ttc",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ],
    "sans": [
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/SFNS.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ],
    "mono": [
        "/System/Library/Fonts/SFNSMono.ttf",
        "/System/Library/Fonts/Menlo.ttc",
        "/System/Library/Fonts/Supplemental/Courier New Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
    ],
}
_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(kind: str, size: int) -> ImageFont.FreeTypeFont:
    key = (kind, size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for p in FONT_CANDIDATES.get(kind, []):
        if os.path.exists(p):
            try:
                f = ImageFont.truetype(p, size)
                _FONT_CACHE[key] = f
                return f
            except Exception:
                continue
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


def clean_ascii_symbols(text: str) -> str:
    """Replace any emoji or rare glyphs that standard system fonts cannot draw."""
    t = str(text or "")
    t = t.replace("−", "–").replace("’", "'").replace("‘", "'")
    t = t.replace("“", '"').replace("”", '"').replace("…", "...").replace("×", "x")
    t = re.sub(r"[\U00010000-\U0010ffff]", "", t)
    return re.sub(r"\s{2,}", " ", t).strip()


def wrap_lines(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: int, max_lines: int = 3) -> list[str]:
    words = clean_ascii_symbols(text).split()
    if not words:
        return []
    lines: list[str] = []
    cur = words[0]
    for w in words[1:]:
        cand = f"{cur} {w}"
        if draw.textlength(cand, font=fnt) <= max_w:
            cur = cand
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)
    if len(lines) > max_lines:
        kept = lines[:max_lines]
        while kept[-1] and draw.textlength(kept[-1] + "...", font=fnt) > max_w:
            kept[-1] = " ".join(kept[-1].split()[:-1])
        kept[-1] = (kept[-1] + "...").strip()
        return kept
    return lines


def spoken_clean(text: str) -> str:
    t = re.sub(r"[*_`#]+", "", str(text or ""))
    t = re.sub(r"\s*[—–]\s*", ", ", t)
    t = t.replace("%", " percent").replace("&", " and ").replace("×", " times ")
    t = re.sub(r"[\U00010000-\U0010ffff]", "", t)
    return re.sub(r"\s{2,}", " ", t).strip()


async def synth_turn_with_words(text: str, speaker: str) -> tuple[bytes, list[dict]]:
    last_err = None
    for voice, rate in VOICES[speaker]:
        for _ in range(2):
            try:
                audio = bytearray()
                words: list[dict] = []
                comm = edge_tts.Communicate(spoken_clean(text), voice, rate=rate, pitch="+0Hz", boundary="WordBoundary")
                async for msg in comm.stream():
                    if msg["type"] == "audio":
                        audio.extend(msg["data"])
                    elif msg["type"] == "WordBoundary":
                        off = float(msg.get("offset", 0)) / 10_000_000.0
                        dur = max(0.06, float(msg.get("duration", 0)) / 10_000_000.0)
                        wtxt = str(msg.get("text", "")).strip()
                        if wtxt:
                            words.append({"start": off, "end": off + dur, "text": wtxt})
                if len(audio) > 1024:
                    return bytes(audio), words
            except Exception as e:
                last_err = e
                await asyncio.sleep(0.7)
    raise last_err or RuntimeError("edge_tts synthesis failed")


def decode_mp3_to_pcm(mp3_bytes: bytes) -> array.array:
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", str(SR), "pipe:1"],
        input=mp3_bytes,
        capture_output=True,
        check=True,
    )
    samples = array.array("h")
    samples.frombytes(proc.stdout)
    # Trim leading/trailing near-silence so turns feel snappy while keeping exact offset shift
    thresh = 260
    n = len(samples)
    i0 = 0
    while i0 < n and abs(samples[i0]) < thresh:
        i0 += 1
    i0 = max(0, i0 - int(0.02 * SR))
    i1 = n
    while i1 > i0 and abs(samples[i1 - 1]) < thresh:
        i1 -= 1
    i1 = min(n, i1 + int(0.03 * SR))
    return samples[i0:i1], i0 / SR


def extract_phases(sys_scene: dict) -> list[dict]:
    nodes = sys_scene.get("nodes") or []
    by_id = {n["id"]: n for n in nodes if "id" in n}
    raw_phases = (sys_scene.get("explain") or {}).get("flowPhases") or []
    out = []
    seen = set()
    for p in raw_phases[:4]:
        nids = [nid for nid in (p.get("nodeIds") or []) if nid in by_id and nid not in seen]
        seen.update(nids)
        if not nids:
            continue
        p_nodes = [by_id[nid] for nid in nids]
        out.append({
            "title": clean_ascii_symbols(p.get("title") or "Stage"),
            "nodes": [clean_ascii_symbols(n.get("plainName") or n.get("label") or "") for n in p_nodes],
            "crux": any(bool(n.get("crux")) for n in p_nodes),
        })
    if not out:
        for lyr in (sys_scene.get("layers") or [])[:4]:
            p_nodes = [n for n in nodes if n.get("layer") == lyr.get("id")]
            if p_nodes:
                out.append({
                    "title": clean_ascii_symbols(lyr.get("label") or "Stage"),
                    "nodes": [clean_ascii_symbols(n.get("plainName") or n.get("label") or "") for n in p_nodes],
                    "crux": any(bool(n.get("crux")) for n in p_nodes),
                })
    return out[:4]


def build_short_turns(ep: dict) -> list[tuple[str, str]]:
    s0 = ep["scenes"][0]
    s1 = ep["scenes"][1]
    raw_lines = [ln.strip() for ln in str(s0.get("narration") or "").splitlines() if ln.strip()]
    turns: list[tuple[str, str]] = []
    for idx, ln in enumerate(raw_lines[:3]):
        m = re.match(r"^(Ava|Brian)\s*[:：]\s*(.+)$", ln, re.I)
        if m:
            turns.append((m.group(1).lower(), m.group(2).strip()))
        else:
            turns.append(("ava" if idx % 2 == 0 else "brian", ln))
    verdict = s1.get("verdict") or {}
    lvl = str(verdict.get("level") or "promising").lower()
    lvl_word = {"solid": "solid", "promising": "promising", "early": "an early signal", "shaky": "shaky"}.get(lvl, "promising")
    vh = clean_ascii_symbols(verdict.get("headline") or "")
    vh_spoken = re.sub(r"\s*-\s*", ", ", vh).rstrip(".")
    closing_spk = "brian" if (not turns or turns[-1][0] == "ava") else "ava"
    turns.append((
        closing_spk,
        f"Hype check rates this {lvl_word}: {vh_spoken}. Tap every step on the full interactive diagram at zephyrbrief dot com.",
    ))
    return turns


def attach_display_chunks(words: list[dict], speaker: str, turn_idx: int) -> list[dict]:
    """Group words into crisp 6-8 word caption chunks for karaoke display."""
    chunks = []
    buf: list[dict] = []
    for w in words:
        buf.append(w)
        ends_punct = bool(re.search(r"[.!?,;:]$", w["text"]))
        if len(buf) >= 7 or (len(buf) >= 4 and ends_punct):
            chunks.append({"speaker": speaker, "turn": turn_idx, "words": buf, "start": buf[0]["start"], "end": buf[-1]["end"]})
            buf = []
    if buf:
        chunks.append({"speaker": speaker, "turn": turn_idx, "words": buf, "start": buf[0]["start"], "end": buf[-1]["end"]})
    return chunks


def make_base_canvas(accent: tuple[int, int, int], dom_name: str) -> Image.Image:
    base = Image.new("RGB", (W, H), (17, 17, 15))
    # Subtle warm top radial glow in domain accent
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(520, 40, -30):
        alpha = int(22 * (1 - r / 520.0))
        gd.ellipse((W // 2 - r, 220 - r, W // 2 + r, 220 + r), fill=(*accent, alpha))
    base = Image.alpha_composite(base.convert("RGBA"), glow).convert("RGB")

    d = ImageDraw.Draw(base)
    # Brand wordmark + domain pill
    f_logo = font("serif", 42)
    d.text((54, 78), "zephyrbrief", font=f_logo, fill=(244, 241, 234))

    pill_txt = clean_ascii_symbols(dom_name).upper()
    f_pill = font("mono", 22)
    tw = int(d.textlength(pill_txt, font=f_pill))
    pw = tw + 56
    px = W - 54 - pw
    py = 80
    d.rounded_rectangle((px, py, px + pw, py + 46), radius=23, fill=(32, 32, 28), outline=(*accent, ), width=2)
    d.ellipse((px + 18, py + 16, px + 32, py + 30), fill=accent)
    d.text((px + 42, py + 10), pill_txt, font=f_pill, fill=(244, 241, 234))
    return base


def prepare_cover(ep: dict, root: Path, accent: tuple[int, int, int]) -> tuple[Image.Image, Image.Image]:
    """Return (oversized source cover for Ken Burns crop, static RGBA overlay with vignette + headline + signal pill)."""
    cw, ch = 972, 464
    img_rel = ep.get("image") or ""
    img_path = root / img_rel if img_rel else None
    if img_path and img_path.exists():
        src = Image.open(img_path).convert("RGB")
    else:
        src = Image.new("RGB", (1280, 720), mix_rgb((24, 24, 22), accent, 0.25))
    # Scale to 1.18x of target (cw, ch) preserving aspect ratio
    tw, th = int(cw * 1.18), int(ch * 1.18)
    scale = max(tw / src.width, th / src.height)
    resized = src.resize((int(src.width * scale) + 2, int(src.height * scale) + 2), Image.Resampling.LANCZOS)

    overlay = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    # Smooth dark gradient over lower 65% for legible editorial headline
    for y in range(int(ch * 0.25), ch):
        k = (y - ch * 0.25) / (ch * 0.75)
        a = int(232 * (k ** 1.25))
        od.line([(0, y), (cw, y)], fill=(15, 15, 13, a))

    # Optional verified signal badge in top-left of cover
    sigs = (ep["scenes"][0].get("signals") or [])[:2]
    sx = 26
    f_sig_v = font("mono", 22)
    f_sig_l = font("sans", 20)
    for sg in sigs:
        val = clean_ascii_symbols(sg.get("value") or "")
        lbl = clean_ascii_symbols(sg.get("label") or "")
        if not val:
            continue
        if len(lbl) > 26:
            lbl = lbl[:24].rstrip() + "..."
        vw = int(od.textlength(val, font=f_sig_v))
        lw = int(od.textlength(lbl, font=f_sig_l))
        bw = vw + lw + 46
        if sx + bw > cw - 24:
            break
        od.rounded_rectangle((sx, 22, sx + bw, 66), radius=22, fill=(18, 18, 16, 214), outline=(*accent, 210), width=2)
        od.text((sx + 16, 31), val, font=f_sig_v, fill=mix_rgb(accent, (255, 255, 255), 0.28))
        od.text((sx + 26 + vw, 32), lbl, font=f_sig_l, fill=(232, 229, 220, 245))
        sx += bw + 12

    # Editorial serif headline at bottom of cover card
    f_h = font("serif", 42)
    h_lines = wrap_lines(od, ep.get("headline") or "", f_h, cw - 56, max_lines=3)
    line_h = 50
    y0 = ch - 26 - len(h_lines) * line_h
    for i, ln in enumerate(h_lines):
        od.text((28, y0 + i * line_h), ln, font=f_h, fill=(250, 248, 242, 255))

    # Rounded mask border
    od.rounded_rectangle((1, 1, cw - 2, ch - 2), radius=28, outline=(72, 70, 63, 210), width=2)
    return resized, overlay


def render_phase_card(idx: int, ph: dict, state: str, card_h: int, accent: tuple[int, int, int], box_start: int) -> Image.Image:
    """state in {'upcoming', 'active', 'done'}."""
    cw = 972
    im = Image.new("RGBA", (cw, card_h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    if state == "active":
        bg = (*mix_rgb((31, 31, 27), accent, 0.14), 248)
        border = (*accent, 255)
        bw = 3
    elif state == "done":
        bg = (30, 30, 27, 238)
        border = (96, 94, 86, 220)
        bw = 2
    else:
        bg = (24, 24, 22, 200)
        border = (54, 53, 48, 190)
        bw = 2

    d.rounded_rectangle((2, 2, cw - 3, card_h - 3), radius=22, fill=bg, outline=border, width=bw)

    # Number circle on left
    cx, cy, cr = 48, 44, 22
    if state == "active":
        dot_fill, num_fill = accent, (255, 255, 255)
    elif state == "done":
        dot_fill, num_fill = (236, 233, 225), (20, 20, 18)
    else:
        dot_fill, num_fill = (42, 42, 38), (156, 153, 143)
    d.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=dot_fill)
    f_num = font("mono", 20)
    num_s = f"0{idx + 1}"
    nw = d.textlength(num_s, font=f_num)
    d.text((cx - nw / 2, cy - 12), num_s, font=f_num, fill=num_fill)

    # Kicker + Title
    kicker = f"PHASE {idx + 1}" + ("  |  KEY PIVOT" if ph.get("crux") else "")
    f_k = font("mono", 18)
    k_col = mix_rgb(accent, (255, 255, 255), 0.22) if (state == "active" or ph.get("crux")) else (154, 150, 140)
    d.text((88, 18), kicker, font=f_k, fill=k_col)

    f_t = font("serif", 30 if card_h >= 152 else 27)
    t_lines = wrap_lines(d, ph["title"], f_t, cw - 116, max_lines=1)
    t_col = (248, 246, 240) if state != "upcoming" else (188, 184, 174)
    if t_lines:
        d.text((88, 44), t_lines[0], font=f_t, fill=t_col)

    # Step chips row along bottom of phase card
    f_chip = font("sans_bold", 20)
    chip_x = 88
    chip_y = card_h - 48
    for j, nname in enumerate(ph["nodes"][:3]):
        label = f"{box_start + j}. {nname}"
        if len(label) > 28:
            label = label[:26].rstrip() + ".."
        lw = int(d.textlength(label, font=f_chip))
        pw = lw + 28
        if chip_x + pw > cw - 22:
            break
        c_bg = (*mix_rgb((38, 38, 34), accent, 0.22), 245) if state == "active" else (38, 38, 34, 220)
        c_bd = (*accent, 210) if state == "active" else (72, 70, 64, 190)
        d.rounded_rectangle((chip_x, chip_y, chip_x + pw, chip_y + 36), radius=12, fill=c_bg, outline=c_bd, width=1)
        d.text((chip_x + 14, chip_y + 7), label, font=f_chip, fill=(240, 237, 229) if state != "upcoming" else (165, 162, 152))
        chip_x += pw + 10
    return im


def render_hype_card(ep: dict, accent: tuple[int, int, int], zone_h: int) -> Image.Image:
    cw = 972
    im = Image.new("RGBA", (cw, zone_h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s1 = ep["scenes"][1]
    verdict = s1.get("verdict") or {}
    lvl = str(verdict.get("level") or "promising").lower()
    badge_txt, v_col, v_bg = LEVEL_META.get(lvl, LEVEL_META["promising"])
    stage = max(0, min(3, int(verdict.get("stage") or 1)))

    d.rounded_rectangle((2, 2, cw - 3, zone_h - 3), radius=28, fill=(26, 26, 23, 248), outline=(*v_col, 255), width=3)

    # Top kicker + verdict pill
    f_k = font("mono", 21)
    d.text((38, 32), "CHAPTER 02  |  HYPE CHECK VERDICT", font=f_k, fill=(168, 164, 154))

    f_b = font("mono", 24)
    bw = int(d.textlength(badge_txt, font=f_b)) + 58
    d.rounded_rectangle((38, 72, 38 + bw, 124), radius=26, fill=(*v_bg, 255), outline=(*v_col, 255), width=2)
    d.ellipse((58, 89, 76, 107), fill=v_col)
    d.text((88, 84), badge_txt, font=f_b, fill=(250, 248, 242))

    # Verdict headline
    f_vh = font("serif", 40)
    vh_lines = wrap_lines(d, verdict.get("headline") or "", f_vh, cw - 76, max_lines=3)
    y = 148
    for ln in vh_lines:
        d.text((38, y), ln, font=f_vh, fill=(250, 248, 242))
        y += 48

    # 4-step maturity ladder
    y += 18
    step_w = (cw - 76 - 30) // 4
    f_st = font("sans_bold", 21)
    f_here = font("mono", 16)
    for i, slbl in enumerate(STAGE_LABELS):
        sx = 38 + i * (step_w + 10)
        is_now = i == stage
        is_done = i < stage
        s_bg = (*v_col, 245) if is_now else ((44, 44, 39, 240) if is_done else (32, 32, 28, 210))
        s_bd = (*v_col, 255) if is_now else (70, 68, 62, 210)
        d.rounded_rectangle((sx, y, sx + step_w, y + 74), radius=16, fill=s_bg, outline=s_bd, width=2)
        if is_now:
            d.text((sx + 14, y + 10), "YOU ARE HERE", font=f_here, fill=(255, 255, 255))
            d.text((sx + 14, y + 36), slbl, font=f_st, fill=(255, 255, 255))
        else:
            d.text((sx + 14, y + 25), slbl, font=f_st, fill=(224, 220, 210) if is_done else (130, 127, 118))

    # Still unproven / catch box
    y += 98
    missing = (s1.get("claimCheck") or {}).get("missing") or s1.get("caveat") or ""
    d.rounded_rectangle((38, y, cw - 38, y + 132), radius=18, fill=(34, 33, 29, 245), outline=(74, 72, 65, 220), width=1)
    d.text((58, y + 16), "STILL UNPROVEN", font=font("mono", 18), fill=mix_rgb(v_col, (255, 255, 255), 0.25))
    f_m = font("sans", 24)
    for j, ln in enumerate(wrap_lines(d, missing, f_m, cw - 116, max_lines=2)):
        d.text((58, y + 48 + j * 32), ln, font=f_m, fill=(232, 229, 220))

    # Bottom CTA banner
    cta_y = zone_h - 96
    d.rounded_rectangle((38, cta_y, cw - 38, zone_h - 28), radius=20, fill=(*accent, 255))
    f_cta = font("sans_bold", 26)
    cta_txt = "Interactive diagram & full brief  ->  zephyrbrief.com"
    ctw = d.textlength(cta_txt, font=f_cta)
    d.text(((cw - ctw) / 2, cta_y + 19), cta_txt, font=f_cta, fill=(255, 255, 255))
    return im


def render_caption_box(chunk: dict | None, active_w_idx: int, accent: tuple[int, int, int]) -> Image.Image:
    cw, ch = 972, 196
    im = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=26, fill=(25, 25, 22, 242), outline=(68, 66, 60, 220), width=2)
    if not chunk:
        return im

    f_cap = font("sans_bold", 42)
    words = [clean_ascii_symbols(w["text"]) for w in chunk["words"]]
    # Lay out words into <= 2 centered lines
    max_w = cw - 72
    lines: list[list[tuple[int, str]]] = [[]]
    cur_w = 0.0
    space_w = d.textlength(" ", font=f_cap)
    for idx, wtxt in enumerate(words):
        ww = d.textlength(wtxt, font=f_cap)
        if lines[-1] and cur_w + space_w + ww > max_w and len(lines) < 2:
            lines.append([(idx, wtxt)])
            cur_w = ww
        else:
            lines[-1].append((idx, wtxt))
            cur_w += (space_w if len(lines[-1]) > 1 else 0) + ww

    line_h = 62
    total_h = len(lines) * line_h
    y0 = (ch - total_h) // 2 + 4
    for li, line in enumerate(lines):
        lw = sum(d.textlength(w, font=f_cap) for _, w in line) + space_w * max(0, len(line) - 1)
        x = (cw - lw) / 2
        y = y0 + li * line_h
        for wi, wtxt in line:
            ww = d.textlength(wtxt, font=f_cap)
            if wi == active_w_idx:
                d.rounded_rectangle((x - 10, y - 6, x + ww + 10, y + 50), radius=14, fill=(*accent, 255))
                d.text((x, y), wtxt, font=f_cap, fill=(255, 255, 255))
            elif wi < active_w_idx:
                d.text((x, y), wtxt, font=f_cap, fill=(246, 243, 236))
            else:
                d.text((x, y), wtxt, font=f_cap, fill=(168, 164, 154))
            x += ww + space_w
    return im


def compute_wave_bars(pcm: array.array, t: float, n_bars: int = 18) -> list[float]:
    center = int(t * SR)
    win = int(0.045 * SR)
    lo = max(0, center - win)
    hi = min(len(pcm), center + win)
    if hi - lo < n_bars * 4:
        return [0.12] * n_bars
    step = max(1, (hi - lo) // n_bars)
    bars = []
    for b in range(n_bars):
        seg = pcm[lo + b * step : lo + (b + 1) * step]
        if not seg:
            bars.append(0.12)
            continue
        rms = math.sqrt(sum(int(s) * int(s) for s in seg[::2]) / max(1, len(seg[::2])))
        lvl = min(1.0, (rms / 7200.0) ** 0.65)
        bars.append(max(0.12, lvl))
    return bars


async def render_episode_short(domain_meta: dict, ep: dict, root: Path, out_mp4: Path) -> dict:
    accent = hex_rgb(domain_meta.get("color"), (201, 100, 66))
    turns = build_short_turns(ep)

    # 1. Synthesize turns with exact WordBoundary timestamps & stitch 24kHz PCM
    full_pcm = array.array("h")
    all_chunks: list[dict] = []
    turn_spans: list[tuple[float, float, str]] = []
    lead_pad = int(0.18 * SR)
    full_pcm.extend([0] * lead_pad)

    for ti, (spk, body) in enumerate(turns):
        mp3_bytes, raw_words = await synth_turn_with_words(body, spk)
        pcm, trimmed_sec = decode_mp3_to_pcm(mp3_bytes)
        t_start = len(full_pcm) / SR
        adj_words = []
        for w in raw_words:
            ws = max(0.0, w["start"] - trimmed_sec) + t_start
            we = max(ws + 0.05, w["end"] - trimmed_sec + t_start)
            adj_words.append({"start": ws, "end": we, "text": w["text"]})
        full_pcm.extend(pcm)
        t_end = len(full_pcm) / SR
        turn_spans.append((t_start, t_end, spk))
        all_chunks.extend(attach_display_chunks(adj_words, spk, ti))
        gap = 0.24 if ti < len(turns) - 1 else 0.45
        full_pcm.extend([0] * int(gap * SR))

    duration = len(full_pcm) / SR
    total_frames = int(math.ceil(duration * FPS))

    # 2. Pre-render reusable visual layers
    base_canvas = make_base_canvas(accent, domain_meta.get("name") or domain_meta["id"])
    cover_big, cover_overlay = prepare_cover(ep, root, accent)
    rounded_mask = Image.new("L", (972, 464), 0)
    ImageDraw.Draw(rounded_mask).rounded_rectangle((0, 0, 971, 463), radius=28, fill=255)

    phases = extract_phases(ep["scenes"][0])
    n_ph = max(1, len(phases))
    zone_y, zone_h = 668, 704
    gap_y = 22 if n_ph <= 3 else 14
    card_h = (zone_h - gap_y * (n_ph - 1)) // n_ph

    box_cursor = 1
    phase_cards: list[dict[str, Image.Image]] = []
    for i, ph in enumerate(phases):
        phase_cards.append({
            st: render_phase_card(i, ph, st, card_h, accent, box_cursor)
            for st in ("upcoming", "active", "done")
        })
        box_cursor += len(ph["nodes"])

    hype_card = render_hype_card(ep, accent, zone_h)
    caption_cache: dict[tuple[int, int], Image.Image] = {}

    hype_start = turn_spans[3][0] - 0.12 if len(turn_spans) >= 4 else duration * 0.78
    diag_end = hype_start

    # 3. Write audio PCM to temp WAV, then stream raw RGB video frames directly into ffmpeg
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        pcm_path = Path(td) / "voice.pcm"
        with open(pcm_path, "wb") as f:
            f.write(full_pcm.tobytes())

        cmd = [
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
            "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", str(pcm_path),
            "-filter_complex", "[1:a]loudnorm=I=-16:TP=-1.5:LRA=9[aout]",
            "-map", "0:v:0", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-c:a", "aac", "-b:a", "128k",
            "-shortest", str(out_mp4),
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        assert proc.stdin is not None

        f_spk = font("mono", 21)
        for fn in range(total_frames):
            t = fn / FPS
            frame = base_canvas.copy().convert("RGBA")
            fd = ImageDraw.Draw(frame)

            # Top 4-beat story progress bar (y=44)
            seg_gap = 10
            seg_w = (W - 108 - seg_gap * (len(turn_spans) - 1)) / max(1, len(turn_spans))
            for bi, (bs, be, _) in enumerate(turn_spans):
                sx = 54 + bi * (seg_w + seg_gap)
                fd.rounded_rectangle((sx, 42, sx + seg_w, 48), radius=3, fill=(48, 47, 42, 255))
                prog = 1.0 if t >= be else (0.0 if t <= bs else (t - bs) / max(0.01, be - bs))
                if prog > 0:
                    fd.rounded_rectangle((sx, 42, sx + seg_w * prog, 48), radius=3, fill=(*accent, 255))

            # Cover card with smooth Ken Burns zoom/pan (y=164..628)
            kb = 0.5 - 0.5 * math.cos(min(1.0, t / max(1.0, duration)) * math.pi)
            crop_w = int(972 * (1.14 - 0.10 * kb))
            crop_h = int(464 * (1.14 - 0.10 * kb))
            cx0 = int((cover_big.width - crop_w) * (0.35 + 0.30 * kb))
            cy0 = int((cover_big.height - crop_h) * (0.30 + 0.35 * kb))
            cropped = cover_big.crop((cx0, cy0, cx0 + crop_w, cy0 + crop_h)).resize((972, 464), Image.Resampling.BILINEAR)
            cover_rgba = Image.new("RGBA", (972, 464), (0, 0, 0, 0))
            cover_rgba.paste(cropped.convert("RGBA"), (0, 0), rounded_mask)
            cover_rgba = Image.alpha_composite(cover_rgba, cover_overlay)
            frame.alpha_composite(cover_rgba, (54, 164))

            # Middle stage (y=668..1372): Animated Phase Cards -> cross-fade to Hype Check Stamp
            if t < hype_start + 0.32:
                active_ph = min(n_ph - 1, int((t / max(0.1, diag_end)) * n_ph))
                diag_layer = Image.new("RGBA", (972, zone_h), (0, 0, 0, 0))
                dd = ImageDraw.Draw(diag_layer)
                for pi in range(n_ph):
                    py = pi * (card_h + gap_y)
                    st = "active" if pi == active_ph else ("done" if pi < active_ph else "upcoming")
                    diag_layer.alpha_composite(phase_cards[pi][st], (0, py))
                    if pi < n_ph - 1:
                        mid_x = 48
                        y1, y2 = py + card_h - 1, py + card_h + gap_y + 1
                        c_line = (*accent, 240) if pi <= active_ph else (74, 72, 65, 200)
                        dd.line([(mid_x, y1), (mid_x, y2)], fill=c_line, width=3)
                        if pi == active_ph:
                            pulse = (t * 1.8) % 1.0
                            py_dot = y1 + (y2 - y1) * pulse
                            dd.ellipse((mid_x - 5, py_dot - 5, mid_x + 5, py_dot + 5), fill=(255, 255, 255, 255))
                if t > hype_start:
                    fade = max(0.0, min(1.0, (t - hype_start) / 0.32))
                    blended = Image.blend(diag_layer, hype_card, fade)
                    frame.alpha_composite(blended, (54, zone_y))
                else:
                    frame.alpha_composite(diag_layer, (54, zone_y))
            else:
                frame.alpha_composite(hype_card, (54, zone_y))

            # Active speaker badge + real-time 18-bar audio waveform (y=1408)
            cur_spk = turn_spans[0][2] if turn_spans else "ava"
            for bs, be, spk in turn_spans:
                if t >= bs - 0.08:
                    cur_spk = spk
            spk_col = accent if cur_spk == "ava" else (86, 168, 166)
            spk_name = "AVA  |  LEAD HOST" if cur_spk == "ava" else "BRIAN  |  CO-HOST"
            fd.rounded_rectangle((54, 1406, 334, 1456), radius=25, fill=(28, 28, 25, 245), outline=(*spk_col, 240), width=2)
            fd.ellipse((74, 1422, 92, 1440), fill=spk_col)
            fd.text((106, 1419), spk_name, font=f_spk, fill=(245, 242, 235))

            bars = compute_wave_bars(full_pcm, t, 18)
            wx0 = 366
            for bi, bl in enumerate(bars):
                bx = wx0 + bi * 18
                bh = int(8 + bl * 38)
                by_mid = 1431
                fd.rounded_rectangle((bx, by_mid - bh // 2, bx + 10, by_mid + bh // 2), radius=5, fill=(*spk_col, 235))

            # Karaoke word-by-word caption card (y=1476..1672)
            active_ci = -1
            for ci, ch_obj in enumerate(all_chunks):
                if ch_obj["start"] - 0.08 <= t <= ch_obj["end"] + 0.18:
                    active_ci = ci
                    break
            if active_ci < 0 and all_chunks:
                # Hold most recent chunk during brief breath between chunks
                for ci, ch_obj in enumerate(all_chunks):
                    if ch_obj["end"] <= t and t - ch_obj["end"] < 0.35:
                        active_ci = ci
            if active_ci >= 0:
                ch_obj = all_chunks[active_ci]
                w_idx = len(ch_obj["words"]) - 1
                for wi, w in enumerate(ch_obj["words"]):
                    if t <= w["end"] + 0.03:
                        w_idx = wi
                        break
                ck = (active_ci, w_idx)
                if ck not in caption_cache:
                    caption_cache[ck] = render_caption_box(ch_obj, w_idx, spk_col)
                frame.alpha_composite(caption_cache[ck], (54, 1478))
            else:
                if (-1, -1) not in caption_cache:
                    caption_cache[(-1, -1)] = render_caption_box(None, -1, accent)
                frame.alpha_composite(caption_cache[(-1, -1)], (54, 1478))

            # Footer url watermark (safe zone above bottom edge)
            fd.text((54, 1712), "zephyrbrief.com  |  18 frontier domains, updated hourly", font=font("mono", 20), fill=(134, 130, 120, 230))

            proc.stdin.write(frame.convert("RGB").tobytes())

        proc.stdin.close()
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg exited with code {rc}")

    return {"domain": domain_meta["id"], "id": ep["id"], "headline": ep["headline"], "duration": round(duration, 2), "path": str(out_mp4)}


def pick_top_domains(root: Path, count: int) -> list[dict]:
    domains = json.loads((root / "domains.json").read_text("utf8"))
    scored = []
    for d in domains:
        p = root / "episodes" / d["id"] / "latest.json"
        if not p.exists():
            continue
        ep = json.loads(p.read_text("utf8"))
        q_score = (ep.get("quality") or {}).get("score") or 90
        has_img = 1 if (ep.get("image") and (root / ep["image"]).exists()) else 0
        has_sigs = min(2, len(ep.get("scenes", [{}])[0].get("signals") or []))
        gen_ts = ep.get("generatedAt") or ""
        scored.append(((has_img, q_score + has_sigs * 1.5, gen_ts), d, ep))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [(d, ep) for _, d, ep in scored[:count]]


async def amain():
    ap = argparse.ArgumentParser()
    ap.add_argument("domain", nargs="?", help="Domain id to render (e.g. startups, robotics, physical-therapy)")
    ap.add_argument("--top", type=int, default=0, help="Auto-pick and render top N breakthroughs across all 18 domains")
    ap.add_argument("--out", help="Exact output .mp4 path (for single domain)")
    ap.add_argument("--outdir", default="out/shorts", help="Output directory when using --top")
    args = ap.parse_args()

    root = Path(__file__).resolve().parent.parent
    domains = {d["id"]: d for d in json.loads((root / "domains.json").read_text("utf8"))}

    if args.top > 0:
        picks = pick_top_domains(root, args.top)
        outdir = Path(args.outdir)
        results = []
        for rank, (d, ep) in enumerate(picks, 1):
            out_p = outdir / f"{rank:02d}_{d['id']}_{ep['id']}.mp4"
            print(f"[{rank}/{len(picks)}] Rendering {d['id']}: {ep['headline']} -> {out_p}")
            res = await render_episode_short(d, ep, root, out_p)
            results.append(res)
        (outdir / "manifest.json").write_text(json.dumps(results, indent=2) + "\n", "utf8")
        print("Rendered", len(results), "Shorts:", json.dumps(results, indent=2))
        return

    dom_id = args.domain or "startups"
    if dom_id not in domains:
        raise SystemExit(f"Unknown domain '{dom_id}'. Choose from: {', '.join(domains)}")
    ep = json.loads((root / "episodes" / dom_id / "latest.json").read_text("utf8"))
    out_p = Path(args.out) if args.out else (Path(args.outdir) / f"{dom_id}_{ep['id']}.mp4")
    res = await render_episode_short(domains[dom_id], ep, root, out_p)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    asyncio.run(amain())
