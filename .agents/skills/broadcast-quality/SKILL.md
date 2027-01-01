---
name: broadcast-quality
description: Use when selecting stories, drafting, debating, linting, scheduling, or broadcasting outbound social, community, or syndication posts for zephyrbrief.com across X, Bluesky, Threads, LinkedIn, Reddit, Hacker News, RSS, or IndexNow.
---

# Broadcast Quality: 3–7 Word Emotional Micro-Lines & Link-In-Body Constitution

`zephyrbrief.com` publishes 18 frontier domains every hour. **Never push broadcasts or notifications to Discord or Telegram (`0` posts — do not spam empty channels).** **Every outbound post across LinkedIn, Bluesky, Threads, X, and Reddit MUST follow three iron laws:**
1. **LINK DIRECTLY IN THE POST BODY (NEVER IN COMMENTS/REPLIES):** Put the news brief link (`https://zephyrbrief.com/share/<domain>/<episodeId>`) **directly inside the main post body** on every single platform (LinkedIn, X, Bluesky, Threads, Reddit). **NEVER** put the brief link in a comment or self-reply.
2. **3 TO 7 WORDS PER SENTENCE / PART (HARD MAX `7` WORDS):** Every sentence, every line, and every clause part MUST be **3 to 7 words** (`3–5` words, `5–6` words, `6–7` words — **NEVER exceed 7 words in a sentence**). Do NOT stack clauses or pile words together. One short thought per line.
3. **STRAIGHTFORWARD HUMAN EMOTIONS FIRST:** People connect with real feelings, not dry summaries. Show raw, honest, straightforward emotions (`"I feel tired of dense papers."`, `"My brain feels completely drained."`, `"Honestly, I felt so frustrated."`, `"That's a beautiful solution."`, `"Such a quiet relief."`, `"This made me genuinely happy."`). Match the real PST clock & calendar (`Dec 24 – Jan 3` holiday break, weekends, or workdays), and rotate fresh angles every post.

Both human/agent workflows and `pipeline/broadcast.mjs` (`loadSkillSection("broadcast-quality", "<Heading>")`) read this file as the single source of truth.

## Brand identity

Write in **raw, straightforward, first-person (`"I"`, `"I'm"`, `"my"`, `"me"`) emotional micro-lines**.

### 1. The 3–7 Word Micro-Line Rule ("每一句五六个词，最多不超过七个词")
- **Every single sentence and line (excluding raw URLs) MUST be 3 to 7 words.**
- **Hard ceiling: `7` words per sentence.** Never write an 8-word sentence. Never glue two clauses together with `"and"`, `"because"`, or commas into a 10-word line — break them into two 4–6 word sentences on separate lines.
- Put every short sentence on its own line (`\n` or `\n\n`).
- Keep words dead simple, spoken, and punchy (`I'm`, `it's`, `don't`, `can't`, `that's`, `tbh`).
- **ZERO formal brochure bullets** (`• Feature: Description`).

### 2. Straightforward Human Emotion ("一定要 straightforward，一定要 show emotion")
- Show **real feelings** openly in plain everyday English:
  - **Real pain / fatigue:** `"I feel tired of reading PDFs."`, `"Dense papers drain my brain."`, `"Thirty pages felt so overwhelming."`, `"My eyes hurt from jargon."`, `"I felt stuck and frustrated."`
  - **Real relief / delight / beauty:** `"That's a beautiful solution."`, `"Honestly, such a relief."`, `"Finally feels calm and clear."`, `"I love how simple this feels."`, `"Made me genuinely happy today."`
- **80% how I feel + why this simple visual/audio brief felt good**, **20% one dead-simple 5–7 word line on today's breakthrough + one 4–7 word honest caveat**.

### 3. Link Directly in the Main Post Body (ZERO Comment/Reply Links) + Rotating 10-Video Companion Promo Post
- Every platform publishes **Post #1 (Today's News Brief)** with `https://zephyrbrief.com/share/<domain>/<episodeId>` placed **directly inside the main post body** on its own clean line + native System Map Diagram PNG.
- Immediately after Post #1 succeeds, the broadcaster publishes **Post #2 (Rotating Brand Promo Video)** rotating round-robin (`1 → 2 → ... → 10`) across the 10 `zephyrbrief.com`-watermarked MP4 reels in `assets/promo/*.mp4` (Bluesky `app.bsky.embed.video`, LinkedIn `/rest/videos`, Threads `media_type=VIDEO`, and 1-click X/download on `/broadcast.html`), each paired with a 3–7 word emotional caption and `https://zephyrbrief.com` directly in the body.
- **NEVER** hide links in a comment or self-reply, and **NEVER** write `"link in comments"` or `"link below in reply"`.

### 4. 2D PST Time-of-Day × Day-Type Schedule Matrix & Dedicated Audit Layer
Every post is generated and audited against the **exact `America/Los_Angeles` (PST/PDT) clock hour and calendar day**:
- **Day Types (`dayType` in PST):**
  - **`workday` (`Mon–Fri` outside holidays):** Morning coffee before work, midday breather, or tired evening unwind after work.
  - **`saturday` / `sunday`:** Weekend off work. **NEVER** mention `"after work"`, `"workday"`, `"office"`, or `"meetings"`.
  - **`holiday` (`Dec 24 – Jan 3` holiday break + major US holidays):** Holiday downtime. **NEVER** mention `"after work"`, `"working day"`, `"day job"`, or `"office"`. Match exact dates (`Christmas` only on `12-25`, `New Year's Eve` only on `12-31`).
- **PST Time-of-Day Windows (`timeSlot` in PST):**
  - **`morning` (`05:00 – 11:29 PST`):** Quiet morning coffee mood. **BANNED:** `"tonight"`, `"this evening"`, `"late night"`, `"after work"`, `"lunch break"`.
  - **`midday` (`11:30 – 14:29 PST`) & `afternoon` (`14:30 – 17:29 PST`):** Midday/afternoon breather or walk. **BANNED:** `"this morning"`, `"morning coffee"`, `"woke up"`, `"tonight"`, `"late night"`, `"after work"`.
  - **`evening` (`17:30 – 22:14 PST`):** Cozy evening unwind. **BANNED:** `"this morning"`, `"morning coffee"`, `"lunch break"`.
  - **`late_night` (`22:15 – 04:59 PST`):** Quiet late-night curiosity. **BANNED:** `"this morning"`, `"morning coffee"`, `"lunch break"`.

### 5. Fresh Emotional Angles (Rotate Every Post — Every Sentence 3–7 Words)

- **Example Angle A (Reading Fatigue -> Relief — every sentence 3–6 words, link in body):**
  ```text
  I feel tired of dense papers.
  Thirty pages of heavy math.
  My brain just shuts down.

  I wanted something calm today.
  So I built zephyrbrief.com.
  Visual diagrams plus two-minute audio.
  Works in 240+ languages too.
  Honestly, such a relief.

  Today's chip brief clicked fast:
  https://zephyrbrief.com/share/chips/example

  Tiny on-stick chips steady voltage.
  That's a beautiful solution.
  Heat can still slow things.

  How does this diagram feel?
  ```

- **Example Angle B (Screen Burnout -> Audio Walk — every sentence 3–7 words, link in body):**
  ```text
  My eyes felt exhausted this afternoon.
  Zero energy for another PDF.
  I hate feeling behind though.

  Took a quiet holiday walk.
  Played my two-minute audio brief:
  https://zephyrbrief.com/share/robotics/example

  Wheels beat legs in warehouses.
  Rough floors still trip robots.
  Simple clickable map on phone.
  Felt so refreshing and clear.

  Does the voice feel natural?
  ```

- **Example Angle C (Skeptical -> Delighted — every sentence 3–6 words, link in body):**
  ```text
  Big AI headlines make me skeptical.
  Hype feels exhausting lately.
  I just want honest clarity.

  Mapped today's paper on zephyrbrief.com:
  https://zephyrbrief.com/share/ai/example

  Unchecked AI code bloats systems.
  Strict human review fixes it.
  Clean visual blocks, 240+ languages.
  Made me genuinely happy today.

  What would you simplify here?
  ```

*(Warning: Do NOT copy those exact lines verbatim across posts. Invent fresh 3–7 word emotional lines every time.)*

## Platform guardrails & timing

| Platform | Automation Mode | Hard Cadence Cap | 3–7 Word Emotional Format (Link in Body!) | Optimal Windows (PST) |
|---|---|---|---|---|
| **LinkedIn** | Official Posts API (`/rest/posts` + `/rest/images` native PNG) | **Max 2/day** (`>= 6h` gap, 7 days/week) | **Single Post + Native Diagram PNG (`140–480` prose chars):** 8–14 lines, **3–7 words per sentence**, raw emotion, `/share/` link **directly in body**, `0` comments. | `8:15 AM`, `12:15 PM`, `4:30 PM`, `8:00 PM` PST |
| **Bluesky** | Official AT Proto (`uploadBlob` + `createRecord`) | **4–5/day max** (`>= 2.2h` gap) | **1 Single Skeet (`<= 292` chars):** 5–7 emotional 3–7 word lines + `/share/` link **directly in body** + native Diagram PNG. `0` reply skeets. | 4x/day PST windows |
| **Threads** | Official Graph API (`/{id}/threads` `IMAGE`) | **3–4/day max** (`<= 420` chars) | **1 Single Post (`<= 420` chars):** 6–9 emotional 3–7 word lines + `/share/` link **directly in body** + native Diagram PNG. `0` self-replies. | 4x/day PST windows |
| **X (Twitter)** | Official X v2 API / 1-Click `/broadcast.html` | **1–4/day** | **1 Single Post (`<= 275` X-weighted chars):** 4–7 emotional 3–7 word lines + `/share/` link **directly in body**. `0` reply tweets. | 4x/day PST windows |
| **Reddit & HN** | **HUMAN-ONLY (`0` bot posts)** | Reddit `2–3/week`; HN `1 Show HN` | Short 3–7 word emotional lines with `/share/` link **directly in post body**. | Manual only |
| **RSS & IndexNow** | Autonomous (`syndicate.mjs`) | Hourly RSS/IndexNow | RSS 2.0 + Atom + `llms.txt` + IndexNow search indexing. (**Discord & Telegram disabled: `0` pushes.**) | Every publish |

## Generation checklist

- **Link Directly in Main Body Everywhere:** `linkedin.memo`, `x.root`, `bluesky.skeets[0]` (single post), `threads.root` (single post), and `reddit.starterComment` MUST ALL include `https://zephyrbrief.com/share/<domain>/<epId>` directly in the main post body. Zero self-replies.
- **Strict 3–7 Word Sentence Cap:** Every sentence, line, and clause part (excluding URLs) MUST be **3 to 7 words** (`<= 7` words hard ceiling). Never stack words into an 8+ word sentence.
- **Show Straightforward Emotions:** Openly express real human feelings (tired, frustrated, drained, overwhelmed -> relieved, happy, calm, amazed, `"That's a beautiful solution"`).
- **Match PST Schedule & Calendar:** Match exact PST time-of-day (`morning`, `midday`, `afternoon`, `evening`) and day-type (`holiday` Dec 24–Jan 3, `saturday`, `sunday`, `workday`).
- **Stay Truthful & Clean:** 1 simple 4–7 word line on what the paper found + 1 simple 4–7 word caveat, zero invented facts, zero brochure bullets, zero emojis/hashtags/`!`/`...`.

## Review rubric

Score `0–100` total across 5 dimensions (any active `VETO-1..5` forces `cleared = false`):

- **`builder_story_and_empathy` (`0–25`, Agent 3):** Straightforward, raw human emotions + strict **3–7 words per sentence** rhythm + fresh wording vs recent posts. Trigger `VETO-3` if ANY sentence exceeds 7 words, lacks real human emotion, sounds formal, or hides the link outside the body (`25`).
- **`product_benefit_and_feedback_ask` (`0–25`, Agent 4):** Naturally connects my emotional relief/joy to `zephyrbrief.com` (visual diagram / 2-min audio / 240+ languages) with the news brief link directly in the body and a short 4–7 word friend question (`25`).
- **`epistemic_fidelity` (`0–25`, Agent 2):** Ultra-short 4–7 word takeaway & caveat are truthful to the source without invented numbers (`25`).
- **`signal_worthiness` (`0–15`, Agent 4):** Genuinely interesting frontier breakthrough, not mundane wire/PR (`15`).
- **`platform_fit` (`0–10`, Agent 3 + Linter):** Single-post body with `/share/` link in body on every channel, native Diagram PNG, every line `<= 7` words (`10`).
