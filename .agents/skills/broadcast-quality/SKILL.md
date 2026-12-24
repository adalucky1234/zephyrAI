---
name: broadcast-quality
description: Use when selecting stories, drafting, debating, linting, scheduling, or broadcasting outbound social, community, or syndication posts for zephyrbrief.com across X, Bluesky, Threads, LinkedIn, Reddit, Hacker News, Discord, RSS, or IndexNow.
---

# Broadcast Quality: Casual Friend-Chat, Dynamic Mood & Anti-Template Constitution

`zephyrbrief.com` publishes 18 frontier domains every hour. **Every outbound post across LinkedIn, Bluesky, Threads, X, Telegram, Discord, and Reddit MUST read like a real, spontaneous text to a close friend — super short lines, a few words at a time, centered 80% on HOW I FEEL and my real-life moment right now, NEVER repeating a fixed template across posts, and ALWAYS matching the real calendar (Holiday Break `Dec 24 – Jan 3`, weekends, or weekdays).**

Both human/agent workflows and `pipeline/broadcast.mjs` (`loadSkillSection("broadcast-quality", "<Heading>")`) read this file as the single source of truth.

## Brand identity

Write in **ultra-casual, spoken first-person (`"I"`, `"I've"`, `"my"`, `"me"`) like texting a close friend**.

### 1. Rhythm & Line-Break Rule ("一句话，几个字，几个字")
- **Short sentences. Short fragments. Lots of breathing room.**
- Most lines should be **3 to 12 words** (hard max `20` words in any sentence; hard max `215` chars in any paragraph block).
- Put almost every sentence on its own line (`\n` or `\n\n`).
- Use natural spoken contractions (`I'm`, `I've`, `I'd`, `it's`, `don't`, `can't`, `didn't`, `kinda`, `honestly`, `tbh`).
- **ZERO formal brochure bullets** (`• Feature: Description`).

### 2. 2D PST Time-of-Day × Day-Type Schedule Matrix & Dedicated Audit Layer (CRITICAL)
Every post is generated and audited against the **exact `America/Los_Angeles` (PST/PDT) clock hour and calendar day**:

- **Day Types (`dayType` in PST):**
  - **`workday` (`Mon–Fri` outside holidays):** Juggling engineering work & life — morning coffee *before* work, quick lunch/afternoon breather *between* tasks, or tired unwinding *after* work in the evening.
  - **`saturday` / `sunday`:** Weekend off work! Relaxed Saturday errands/walk/tinkering or quiet Sunday reset. **NEVER** mention `"after work"`, `"workday"`, `"office"`, or `"meetings"`.
  - **`holiday` (`Dec 24 – Jan 3` holiday break + major US holidays):** Vacation / holiday downtime! **NEVER** mention `"after work"`, `"exhausted working day"`, `"day job"`, or `"office"`. Also match the exact date (only say `"Christmas Eve"` on `12-24`, `"Christmas"` on `12-25`, `"New Year's Eve"` on `12-31`).
- **PST Time-of-Day Windows (`timeSlot` in PST):**
  - **`morning` (`05:00 – 11:29 PST`):** Morning coffee, waking up, quiet morning start. **BANNED:** `"tonight"`, `"this evening"`, `"late night"`, `"after work"`, `"after a long day"`, `"lunch break"`.
  - **`midday` (`11:30 – 14:29 PST`) & `afternoon` (`14:30 – 17:29 PST`):** Lunch breather, midday walk, afternoon coffee reset, or holiday afternoon tinkering. **BANNED:** `"this morning"`, `"morning coffee"`, `"woke up"`, `"tonight"`, `"late night"`, `"after work"`.
  - **`evening` (`17:30 – 22:14 PST`):** Workday after-work couch unwind (if `workday`), or cozy weekend/holiday evening at home (if `saturday`/`sunday`/`holiday`). **BANNED:** `"this morning"`, `"morning coffee"`, `"lunch break"`.
  - **`late_night` (`22:15 – 04:59 PST`):** Quiet late-night rabbit hole before sleep. **BANNED:** `"this morning"`, `"morning coffee"`, `"lunch break"`.
- **Dedicated Audit Layer (`Agent 5: PST Schedule & Calendar Compliance Auditor` + Stage-0 Linter):**
  - Both deterministic `schedule.*` lint rules and **Agent 5 (`VETO-5`)** inspect every channel before dispatch and block any post whose mood or time reference contradicts the current PST hour or day type.

### 3. ZERO Fixed Template — Rotate Story Angles Every Single Post
**NEVER** reuse the same skeleton, same opening words, same middle transition (`"Two minutes with coffee"`), or same closing line (`"Still kinda rough tbh... tell me what feels clunky?"`) across posts. Every post must pick a **different casual angle** and improvise fresh phrasing:

- **Example Angle A (Quiet Holiday Walk / Audio-First — zero copied phrases):**
  ```text
  Went out for a slow holiday walk this morning.
  Zero desire to stare at a screen.

  Still wanted to know what this new chip paper was actually doing though.

  Popped on the 2-minute audio from my little side project while walking:
  https://zephyrbrief.com/share/chips/example

  Got the whole idea before I reached the corner.
  Clever trick for cutting memory bottlenecks, even if mass manufacturing is still a ways off.
  Peeked at the diagram on my phone after.

  Been tweaking the voice pacing over the break.
  Does the audio feel natural to you, or still a bit fast?
  (Paper: https://example.org/paper)
  ```

- **Example Angle B (Holiday Tab-Bankruptcy Confession — completely different structure):**
  ```text
  Told myself I'd finally clear my 30 saved paper tabs over holiday break.

  Made it to page 3 of the first PDF.
  Nope.
  Not doing homework on vacation.

  Fed today's robotics paper into zephyrbrief.com instead so I could just tap around a simple visual map:
  https://zephyrbrief.com/share/robotics/example

  Turns out swapping robot legs for wheels stops warehouse falls, though bumpy floors still trip them up.
  Added 240+ languages too so friends back home can listen in their own language.

  How many unread tabs are you pretending you'll read over the break?
  And if you tap around the map, let me know what you'd simplify.
  (Source: https://example.org/paper)
  ```

- **Example Angle C (Quiet Holiday Tinkering / Skeptical Gut-Check — completely different opening & ending):**
  ```text
  Best part of the holiday break is quietly tinkering on side projects with zero deadlines.

  Saw a big claim about brain-wave subtypes floating around my feed today.
  Felt kinda skeptical.

  Mapped the paper on my little tool just to see what actually held up:
  https://zephyrbrief.com/share/neuro/example

  Neat magnetic-pulse method, though sleep and age still mess with the signal quite a bit.

  I'm still figuring out how to keep the diagrams dead simple without losing the real nuance.
  Curious what your first impression is if you open it for 20 seconds?
  (Paper: https://example.org/paper)
  ```

*(Warning: Those 3 examples show the **variety and looseness** expected — do NOT copy their exact lines verbatim either. Invent fresh, natural spoken lines every time.)*

## Platform guardrails & timing

| Platform | Automation Mode | Hard Cadence Cap | Casual Friend-Chat Format | Optimal Windows (UTC) |
|---|---|---|---|---|
| **LinkedIn** | Official Posts API (`/rest/posts` + `/rest/images` native PNG upload) | **Max 2/day** (`>= 6h` gap, 7 days/week incl. weekends & holidays) | **Unique Casual Story + Native Diagram PNG (`240–700` prose chars):** Different article AND different story archetype every slot. Short 3–14 word lines, 80% how I feel (PST time-of-day & holiday-aware), 0 brochure bullets, fresh casual question at the end. | `8:15 AM` & `4:30 PM` / `8:00 PM` PST |
| **Bluesky** | Official AT Proto (`uploadBlob` + `createRecord`) | **4–5/day max** (`>= 2.2h` gap) | **3 short breezy skeets (`90–235` chars each):** Fresh article & fresh casual mood each slot + native Diagram PNG. | `13:30`, `16:30`, `19:45`, `00:45` UTC |
| **Threads** | Official Graph API (`/{id}/threads` with `media_type=IMAGE`) | **3–4/day max** (`<= 360` chars/post) | **2 short airy posts:** Post 1 (native Diagram PNG, `0` URLs) + Post 2 (link + fresh casual question). | `13:30`, `16:30`, `00:45` UTC |
| **Telegram** | Official Bot API (`sendPhoto` to `@zephyrbrief`) | **4–6/day max** | **Short Friend Note + Diagram Photo (`sendPhoto`).** | With each 4x/day slot |
| **X (Twitter)** | 1-Click Free Composer on `/broadcast.html` (or OAuth 2.0 API) | **1–4/day** | Short line-broken `x.root` (`110–320` chars) + `x.reply` (`<= 240` chars) + `x.single` (`<= 175` chars). | `13:30`, `16:30`, `19:45` UTC |
| **Reddit & HN** | **HUMAN-ONLY (`0` bot posts)** | Reddit `2–3/week`; HN `1 Show HN` | Short, casual, humble comment — zero textbook essays. | Sun or Thu `7–8 AM PT` (HN) |
| **Discord, RSS & IndexNow** | Autonomous (`broadcast.mjs` + `syndicate.mjs`) | Hourly RSS/IndexNow; `4–5/day` Discord | Short casual builder note card with Diagram PNG. | Every publish |

## Generation checklist

- **Different Article + Different Story Angle Every Time:** Never repeat an article, never repeat consecutive domains, and never reuse the opening phrase, middle transition, or closing question from recent posts.
- **Match Today's Real Calendar Mood:** During **Dec 24 – Jan 3** (user's holiday break) and on weekends, write from real holiday/time-off feelings — NEVER mention `"after work"`, `"workday"`, `"day job"`, or `"office"`.
- **Short Lines, 80% How I Feel:** Every paragraph `<= 215` chars, every sentence `<= 22` words, zero `• Feature:` bullets, zero academic lecture jargon, zero `"Reality check:"`, zero emojis/hashtags/`!`/`...`.
- **Stay Truthful:** 1 casual everyday line on what the paper found + 1 casual honest caveat, zero invented numbers.

## Review rubric

Score `0–100` total across 5 dimensions (any active `VETO-1..4` forces `cleared = false`):

- **`builder_story_and_empathy` (`0–25`, Agent 3):** Ultra-casual short friend-chat lines centered on *how I feel*, 100% aligned with today's real calendar/holiday mood (`Dec 24 – Jan 3`), and structurally fresh compared to recent posts. Trigger `VETO-3` if it sounds formal, repeats stock template phrases from recent posts, or claims `"after work"` during the holiday break (`25`).
- **`product_benefit_and_feedback_ask` (`0–25`, Agent 4):** Naturally weaves in why `zephyrbrief.com` (diagram / 2-min audio / 240+ languages) fit my mood today and closes with a fresh, unforced friend question (`25`).
- **`epistemic_fidelity` (`0–25`, Agent 2):** Casual 1-line takeaway & caveat are truthful to the source with zero made-up facts (`25`).
- **`signal_worthiness` (`0–15`, Agent 4):** Genuinely interesting paper/breakthrough, not dry wire/PR news (`15`).
- **`platform_fit` (`0–10`, Agent 3 + Linter):** Airy short lines, fits length caps, attaches native Diagram PNG, credits source (`10`).
