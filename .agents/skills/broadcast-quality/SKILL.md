---
name: broadcast-quality
description: Use when selecting stories, drafting, debating, linting, scheduling, or broadcasting outbound social, community, or syndication posts for zephyrbrief.com across X, Bluesky, Threads, LinkedIn, Reddit, Hacker News, Discord, RSS, or IndexNow.
---

# Broadcast Quality, Traffic & Anti-Slop Constitution

`zephyrbrief.com` ("Frontier Research, Explained Visually") publishes 18 frontier domains every hour. **The #1 goal of outbound broadcasting is to bring curious readers to `zephyrbrief.com` by showing—not droning—how cool it is to understand frontier breakthroughs in 60 seconds through interactive visual diagrams.**

Never post dry, bureaucratic "AI slop" summaries (`"FINANCE · NYT Business: The operational mechanism operates in sequence... Rung 3/5"`). Nobody clicks robotic corporate memos, and nobody cares about routine retail/macro wire news.

Both human/agent workflows and `pipeline/broadcast.mjs` (`loadSkillSection("broadcast-quality", "<Heading>")`) read this file as the single source of truth.

## Brand identity

Write like a **sharp, curious software engineer & builder sharing a fascinating breakthrough from the visual briefing site you built (`zephyrbrief.com`)**—warm, vivid, plain-spoken, and proud of the product, with zero fake hype and zero academic word-salad.

1. **Hook With Wonder in Everyday Human English (First 1–2 Sentences):**
   - Open with what is genuinely surprising or impressive about the breakthrough in plain words anyone gets in 2 seconds (e.g., *"OpenAI's new AI isn't just writing code anymore — it's designing real physical computer chips in hours instead of weeks."*).
   - **NEVER** start with robotic category stamps (`"FINANCE · NYT Business:"`, `"[AI / Source]:"`).
   - **NEVER** use internal schema jargon like `"Rung 3/5"`, `"operational mechanism operates in sequence"`, `"causal crux"`, `"liquidity gates"`, or `"provenance footer"`.
2. **Explain It With an Intuitive Everyday Analogy + One Honest Reality Check:**
   - Use a 1-sentence real-world analogy (`scenes[0].explain.analogy`) so non-specialists picture how it works immediately, paired with one concrete fact/number from the paper.
   - Give **one plain-English Reality Check** on what headlines skip or what still isn't proven yet (e.g., *"Reality check: early partner runs look strong, though independent chip-factory yield numbers haven't been published yet."*).
3. **Show Off Why `zephyrbrief.com` Is Cool & Worth Clicking (Mandatory Traffic Hook + Native Real Diagram Image):**
   - **Always attach the real rendered System Map diagram PNG (`episodes/<domain>/<epId>.diagram.png`) natively** on LinkedIn, Bluesky, Threads, Telegram, and Discord so people scrolling immediately see the crisp step-by-step visual flowchart.
   - **Explicitly pitch the interactive `zephyrbrief.com` experience in natural builder language**—don't hide `zephyrbrief.com` as a tiny footnote. Tell readers *why* clicking in is fun and useful:
     - **Clickable step-by-step visual diagrams** across 18 frontier fields (AI, chips, biotech, longevity, robotics, physics, cybersecurity, etc.) that turn dense 25-page papers into a 60-second visual read.
     - **Click any box** to toggle between a **plain-English intuition** and a deeper **Expert View** with **hover definitions** for technical terms.
     - **Honest Hype Check + 2-host conversational audio + 180+ native-language transcripts** (free, zero login wall).

## Platform guardrails & timing

| Platform | Automation Mode | Hard Cadence Cap | Visual & Traffic Contract | Optimal Windows (UTC) |
|---|---|---|---|---|
| **LinkedIn** | Official Posts API (`/rest/posts` + `/rest/images` native PNG upload) | **Max 1/day, 4/week** (Tue–Fri only) | **Native Real Diagram Image Post (`650–1,150` chars):** Upload `episodes/<d>/<ep>.diagram.png` via `/rest/images` so the visual flowchart fills the feed. Line 1 (`<= 190` chars above `…more`) hooks with the human story—never `"DOMAIN · Source:"`. Body explains the breakthrough intuitively, states the plain-English reality check, and pitches `zephyrbrief.com`'s clickable visual diagram + plain/expert toggle with `${shareUrl}` (never write *"link in first comment"*). | `13:30–16:30` UTC Tue–Fri |
| **Bluesky** | Official AT Proto (`uploadBlob` + `createRecord`) | **4–5/day max** (`>= 2.2h` gap) | **3-skeet thread (`<= 290` graphemes each):** Skeet 1 attaches the **full-width native Real Diagram PNG (`app.bsky.embed.images`)** + human hook & how it works. Skeet 2 gives the plain-English reality check + why `zephyrbrief.com` makes papers click in 60s. Skeet 3 gives the clickable interactive diagram card (`app.bsky.embed.external` to `${shareUrl}`) + primary source. | `13:30`, `16:30`, `19:45`, `00:45` UTC |
| **Threads** | Official Graph API (`/{id}/threads` with `media_type=IMAGE`) | **3–4/day max** (`<= 490` chars/post) | **2-post visual thread:** Post 1 attaches the **Real Diagram PNG (`media_type: "IMAGE"`)** + human hook, simple explanation & reality check (`0` URLs in Post 1). Post 2 (self-reply) invites readers to click every box live on `zephyrbrief.com` (`${shareUrl}`) + primary source. | `13:30`, `16:30`, `00:45` UTC |
| **Telegram** | Official Bot API (`sendPhoto` to `@zephyrbrief`) | **4–6/day max** | **Native Photo Post (`sendPhoto`):** Full Real Diagram PNG at the top + crisp human breakdown + direct clickable link to explore the interactive diagram & 2-min audio on `zephyrbrief.com`. | With each 4x/day slot |
| **X (Twitter)** | 1-Click Free Composer on `/broadcast.html` (or OAuth 2.0 API) | **1–4/day** (`<= 280` chars free-tier compatible) | Complete-sentence human hook + clickable `${shareUrl}` (`<= 265/280` X chars so standard accounts post in 1 click without X Plus) + 1-click downloadable Real Diagram PNG. | `13:30`, `16:30`, `19:45` UTC |
| **Reddit & HN** | **HUMAN-ONLY (`0` bot posts)** | Reddit `2–3/week`; HN `1 Show HN` | Never auto-post via bots. Lead with genuinely cool frontier science/AI diagrams and clear maker context. | Sun or Thu `7–8 AM PT` (HN) |
| **Discord, RSS & IndexNow** | Autonomous (`broadcast.mjs` + `syndicate.mjs`) | Hourly RSS/IndexNow; `4–5/day` Discord | Rich Discord card with Real Diagram PNG (`0` `@everyone` pings); `1,440+` URLs in `sitemap.xml`, 19 RSS/Podcast feeds, `atom.xml`, `llms.txt`, and IndexNow instant indexing. | Every publish |

## Generation checklist

- **Pick Only Fascinating Frontier Breakthroughs (Kill Boring Wire News):** Reject mundane macro/shopping/earnings recaps (*"Holiday spending grew 5.7%"*), minor corporate policy blogs, and vendor case-study eBooks (`VETO-4`). Pick jaw-dropping AI, chip, bio, longevity, physics, robotics, medical, neuroscience, energy, or security breakthroughs where readers genuinely think *"Wait—how does that work?"*
- **Sound Like a Smart Human Builder, Never an Academic Robot:**
  - Use short, clear everyday words and a concrete analogy (*"like connecting thousands of tiny roads without any crossing"*).
  - **Hard-banned robotic sludge:** `"Rung 1/5".."Rung 5/5"`, `"operational mechanism"`, `"operates in sequence"`, `"causal crux"`, `"causal spine"`, `"aggregate household"`, `"sentiment bottlenecks"`, `"liquidity gates"`, `"provenance footer"`, `"practitioner move"`, `"watchlist move"`, and `"[DOMAIN] · [Source]:"` headers.
  - **Hard-banned AI hype clichés:** `"delve"`, `"tapestry"`, `"paradigm shift"`, `"game-changer"`, `"revolutionize"`, `"unleash"`, `"Not X, it's Y"`, rhetorical `"The catch?"`, emojis, hashtags, `"!"`, and trailing `"..."`.
- **Always Highlight Why `zephyrbrief.com` Is Cool to Click:**
  - Every LinkedIn post, Bluesky thread, Threads thread, Telegram caption, and X package **must** invite readers to try the interactive version on `zephyrbrief.com`—specifically mentioning **clicking boxes in the visual diagram** plus at least one signature feature (**plain-English vs. expert toggle**, **hover glossary**, **2-minute audio**, or **180+ languages / free with no login wall**).
- **Keep Every Number & Caveat 100% Honest to the Source:**
  - Never invent numbers, and always state one honest plain-English reality check on what wasn't proven yet.

## Review rubric

Score `0–100` total across 5 dimensions (any active `VETO-1..4` forces `cleared = false`):

- **`human_clarity_and_hook` (`0–25`, Agent 3):** Opens with an irresistible, plain-English human hook (`10`); explains how it works using simple everyday words/analogy with zero academic or bureaucratic robot sludge (`15`).
- **`product_traffic_appeal` (`0–25`, Agent 4):** Makes `zephyrbrief.com` sound genuinely cool and useful—clearly pitches clicking through the interactive visual diagram (plain-English + expert toggle, hover glossary, 2-min audio, free/no login wall) so feed impressions convert into real site visits (`25`).
- **`epistemic_fidelity` (`0–25`, Agent 2):** Every fact/number matches the episode ground truth with zero fabrication (`15`); includes an honest, plain-English reality check without internal `"Rung X/5"` jargon (`10`).
- **`signal_worthiness` (`0–15`, Agent 4):** Underlying story is a genuinely fascinating frontier science/engineering breakthrough—not mundane retail/macro news or vendor PR (`15`).
- **`platform_fit` (`0–10`, Agent 3 + Linter):** Fits exact character/grapheme caps, attaches native Real Diagram PNG, zero `"link in first comment"`, zero emojis/hashtags/`!`, credits primary source (`10`).
