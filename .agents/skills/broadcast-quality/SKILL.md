---
name: broadcast-quality
description: Use when selecting stories, drafting, debating, linting, scheduling, or broadcasting outbound social, community, or syndication posts for zephyrbrief.com across X, Bluesky, Threads, LinkedIn, Reddit, Hacker News, Discord, RSS, or IndexNow.
---

# Broadcast Quality & Anti-Spam Constitution ("The Mechanism Desk")

`zephyrbrief.com` ("Frontier Research, Explained Visually") publishes 18 frontier domains every hour on the web (up to 432 updates/day). **Never mirror the raw web firehose onto social platforms.** Outbound broadcasting operates as **The Mechanism Desk**: an instrument-grade research wire that earns trust, bookmarks, and clicks by giving away the real step-by-step mechanism, verbatim metric, and methodological catch inside the feed before any URL appears.

Both human/agent workflows and `pipeline/broadcast.mjs` (`loadSkillSection("broadcast-quality", "<Heading>")`) read this file as the single source of truth.

## Brand identity

Speak as a composed, skeptical research cartographer—never as a growth marketer, cheerleader, or engagement farmer.

1. **Instrument, Not Promoter:** A barometer does not cheer for high pressure. State what causes what, how large the measured delta is, and where the study design or physical constraint breaks.
2. **The Zero-Click Value Triad (Mandatory Before Any URL):**
   - **Step-by-Step Mechanism (`scenes[0]`):** Walk `input -> ★ crux lever -> outcome`, naming the incumbent bottleneck it bypasses.
   - **Verbatim Anchor Metric or Formal Scope (`scenes[0].signals` / `scenes[1].claimCheck.shown`):** Exact cohort $n$, duration, percentage/step delta, silicon node, wattage, or formal theorem boundary from the source. Never invent numbers.
   - **Calibrated Catch (`scenes[1]`):** Explicit verdict (`Solid`, `Promising`, `Early signal`, or `Shaky`) + maturity rung (`Rung X/5: <label>`) + the concrete `inhibit`/`fault` constraint or unproven gap (`claimCheck.missing` + `caveat`). Vendor self-benchmarks, preprints, and animal/in-vitro studies are **never** `Solid`.
3. **Earned-Click CTA, Plain-Language Clarity & Global Native-Language Positioning:**
   - Never hide facts behind a teaser (*"Here's the catch ↓"* is forbidden). Point links strictly to interactive affordances feed text cannot render: **plain-language step-by-step visual System Map** (Plain / Intuition / Expert layers), hover glossary, counterfactual stress-test, 2-host conversational audio, and **English + 180+ native-language bilingual transcripts**.
   - **Core Marketing Hook (Global / Non-Native & General Readers):** Cutting-edge papers are locked behind dense, opaque academic English. When describing what `zephyrbrief.com` offers in replies, LinkedIn footers, Discord, or Reddit disclosures, naturally highlight that it **turns impenetrable frontier research across 18 domains into dead-simple, plain-language explanations—readable in English plus your own native language (180+ world languages) with visual maps and audio—so anyone worldwide can grasp the breakthrough in seconds instead of decoding jargon.**
   - **Write the Post Itself Clearly Too:** Keep technical accuracy and exact numbers, but translate dense academic jargon into crisp, intuitive everyday wording so non-specialists and non-native English readers immediately get what the paper conveys.
   - Always credit the primary journal, institution, or engineering lab by name, and include the primary source URL alongside `https://zephyrbrief.com/share/<domain>/<epId>` wherever link slots allow.

## Platform guardrails & timing

| Platform | Automation Mode | Hard Cadence Cap | Link Placement & Technical Contract | Optimal Windows (UTC) |
|---|---|---|---|---|
| **X (Twitter)** | Official API v2 (`POST /2/tweets`) or Web Intent | **4–5/day max** (`>= 2.5h` gap; distinct domains) | **2-post thread:** Post 1 (`380–760` chars) has **ZERO URLs** (avoids reach penalty and `$0.200` link-tweet surcharge) + native `1200×630` PNG card. Post 2 (immediate self-reply, `<= 275` chars) carries primary source URL + `https://zephyrbrief.com/share/<d>/<ep>`. Enable X "Automated" label if running unattended. | `13:30`, `16:30`, `19:45`, `00:45` UTC (peak Tue–Thu) |
| **Bluesky** | Official AT Proto (`createRecord`) | **4–5/day max** (`>= 2.5h` gap; distinct domains) | **2–3 skeet thread:** Every skeet **strictly `<= 295` graphemes** (`Intl.Segmenter`) and `<= 3,000` UTF-8 bytes. Skeet 1: Delta + Mechanism. Skeet 2: Hype Check + Catch. Final skeet: Primary source + `/share/<d>/<ep>` with UTF-8 byte-offset `facets` and `app.bsky.embed.external` (`uploadBlob` PNG `<= 950 KB`). | `13:30`, `16:30`, `19:45`, `00:45` UTC |
| **Threads** | Official Graph API (`/{id}/threads`) | **3–4/day max** (`<= 500` chars/post) | **2-post thread:** Post 1 is 100% native text (zero URLs). Post 2 (self-reply after 30s container publish) holds primary source + `/share/<d>/<ep>` (`<= 5` unique URLs). | `13:30`, `17:00`, `00:45` UTC |
| **LinkedIn** | Official Posts API (`/rest/posts`, `w_member_social`) | **Max 1/day, 3–5/week** (Tue–Fri only; >1/day cuts reach ~26–45%) | **Single Mechanism Memo (`850–1,400` chars):** Real multi-sentence paragraphs (no single-line broetry). Line 1 (`<= 205` chars above `…more` fold) states `[DOMAIN] · [Source]: [mechanism + constraint]`. **NEVER write "link in first comment"** (flagged by LinkedIn NLP for up to 80% suppression). Place clean provenance footer at bottom of memo or attach native PNG card. | `13:30–15:30` UTC (`8:30–10:30 AM ET`) Tue–Thu |
| **Reddit** | **HUMAN-DISPATCHED ONLY (0 bot posts/day)** | **Max 2–3/week total** (`>= 48h` gap; `<= 10%` account self-promo ratio) | **NEVER auto-post via bot.** **NEVER post to `r/InternetIsBeautiful`** (AutoMod bans AI-generated sites and permabans reworded reposts). **NEVER submit `zephyrbrief.com` as top link on `r/science`, `r/neuroscience`, `r/medicine`, or `r/MachineLearning`** (submit primary DOI/arXiv/lab URL + 4-part standalone Markdown starter comment ending with explicit disclosure: `*(Disclosure: I maintain zephyrbrief.com...)*`). | `13:30–16:00` UTC (`9:30 AM–12:00 PM ET`) |
| **Hacker News** | **HUMAN-ONLY (0 bot posts/day)** | **1 `Show HN` launch total**; max 1 exceptional story per 2+ weeks | Official API is read-only; `newsguidelines.html` forbids automated posting, generated text, and upvote solicitation (voting-ring detector shadowbans domain). Factual title, blank text on URL submit, immediate personal maker comment. | Sun or Thu `15:00–16:00` UTC (`7–8 AM PT`) |
| **Discord** | Official Webhook (`DISCORD_WEBHOOK_URL`) | Curated `>= 92/100` dispatches (`4–5/day`) | Dark-mode Rich Embed (`author`, `title`, `url`, domain `color`, `Crux & Constraint`, `Hype Check`, `Practitioner Move`, dual `Links`, and `1200×630` **PNG** `image.url`—never `.svg`). **`0` `@everyone` / `@here` pings.** | With each 4x/day broadcast slot |
| **Search, RSS & AI** | Autonomous (`pipeline/syndicate.mjs`) | Hourly on new episodes only | Auto-rebuild `sitemap.xml` (all archived episodes), `feed.xml` + `feeds/<domain>.xml` (RSS 2.0 + audio enclosures), `atom.xml`, `llms.txt`, and batch `POST https://api.indexnow.org/indexnow` **only for newly created/modified URLs** (never re-ping unchanged URLs). Ensure `/share/:d/:ep` serves a raster **PNG/JPG** `og:image` (`/api/og`), never `.svg`. | Every hourly publish |

## Generation checklist

- **Source Substance Pre-Check:** Reject thin vendor customer-story promos, webinar/eBook landing pages, or secondary wire rehashes with no testable mechanism or primary evidence (`VETO-4`). Pick hard empirical trials, systems benchmarks, architecture papers, or primary security/market analyses.
- **Open With the Bottleneck or Anomaly:** Lead sentence names `[Primary Source / Journal / Lab]` + the concrete physical/technical bottleneck or counter-intuitive measurement—never *"Scientists just discovered"* or *"New breakthrough in AI"*.
- **Include the Full Zero-Click Triad Before Any Link:** Readers who never click still learn (1) the core step-by-step mechanism (`input -> ★ crux -> outcome`), (2) at least one verbatim source metric or formal scope boundary, and (3) `Hype Check: <Level> (Rung <X>/5: <Label>)` plus the concrete limiting constraint.
- **Obey Strict Typography & Zero-Slop Hygiene:**
  - `0` exclamation marks (`!`)
  - `0` trailing ellipses (`...` or `…`)
  - `0` emojis (`🚀`, `🧵`, `👇`, `🚨`, `🔥`, `💡`, `✨` are hard-banned everywhere)
  - `0` hashtags (`#AI`, `#Science` depress senior practitioner trust and trip spam classifiers)
  - `0` rhetorical questions (*"The catch?"*, *"Why does this matter?"*, *"Thoughts?"*, *"Agree?"*)
  - `0` `"Not X, it's Y"` antithesis clichés (*"It's not just a supplement—it's..."*)
  - Max `1` em-dash (`—`) on X/Bluesky/Discord; max `2` on LinkedIn/Reddit (`0` in sentence 1)
- **Respect Platform Byte, Grapheme & Link Boundaries:**
  - X: `root` `380–760` chars with `0` URLs; `reply` `<= 275` chars with primary source URL + `https://zephyrbrief.com/share/<domain>/<epId>`.
  - Bluesky: 2–3 skeets, **every single skeet `<= 295` graphemes**; link + `embed` metadata in final skeet only.
  - LinkedIn: `850–1,400` chars, multi-sentence paragraphs, line 1 `<= 205` chars, zero *"link in first comment"* phrases, provenance URLs cleanly in footer.
  - Reddit: `mode: "human_only"`, primary source URL as link target, domain-appropriate subreddit (never `r/InternetIsBeautiful`; never secondary URL to `r/science`), 4-part Markdown starter comment + explicit bottom affiliation disclosure.
- **Plain-Language & Global Native-Language Positioning:** Write the mechanism so a curious non-specialist or non-native English reader understands the core idea immediately—avoid untranslated walls of academic jargon. In the link/CTA slot (X reply, Bluesky final skeet, Threads reply, LinkedIn footer, Reddit disclosure), highlight `zephyrbrief.com`'s core value: **plain-language visual breakdown + English & 180+ native-language bilingual transcripts & audio so anyone can grasp dense frontier papers in seconds.**
- **Vary Opening Frames Across Rolling History:** Never reuse the opening 2-word bigram (after stripping `[Source]:`) or duplicate phrasing (`Jaccard >= 0.28`) from the trailing 20 broadcasts in `broadcast/ledger.json`.

## Anti-patterns

| Failure / Rationalization | Why It Gets Flagged or Muted | Required Fix |
|---|---|---|
| *"Put `zephyrbrief.com` in the main X/Threads post so people see the link immediately"* | Triggers algorithmic reach suppression, costs 13× more on X Pay-Per-Use API (`$0.200` vs `$0.015`), and looks like an ad bot. | Keep Post 1 100% link-free with full Zero-Click Triad; put primary source + `/share/` URL in immediate self-reply. |
| *"Write 'Link in the first comment 👇' on LinkedIn"* | LinkedIn's 2025–2026 NLP classifiers explicitly detect comment-bridge phrases and suppress post reach up to 80%. | Deliver a complete 900–1,350 char Mechanism Memo with provenance footer (or native PNG visual), zero bridge bait, zero emojis. |
| *"Auto-post 5x/day to Reddit and Hacker News for maximum traffic"* | Instant account shadowban (`[dead]` / low CQS) and permanent sitewide domain blacklisting of `zephyrbrief.com`. | Hard-code Reddit and HN to `0` unattended bot posts; generate max 2–3/week human-dispatched Reddit drafts with primary-source URLs and mandatory disclosure. |
| *"Submit `zephyrbrief.com` to `r/InternetIsBeautiful` or `r/science`"* | `r/InternetIsBeautiful` bans AI-generated content sites (permaban on retry); `r/science` bans all non-peer-reviewed/aggregator domains. | Route only to permissive maker subs (`r/SideProject` for tool milestones) or submit the **primary paper URL** with a disclosed starter comment in discussion subs. |
| *"Withhold the catch ('Here's the catch ↓') to force clicks"* | High-IQ readers mute curiosity-gap accounts; pogo-stick bounces tank feed ranking. | State `Hype Check: <Level> (Rung X/5)` and the exact methodological catch inside Post 1. |
| *"Fit the whole Bluesky summary into one 350-char post"* | AT Protocol hard-rejects `> 300` graphemes (`HTTP 400`) and does not auto-scrape OG cards without `app.bsky.embed.external`. | Split cleanly into 2–3 skeets, each verified `<= 295` graphemes, with explicit `embed` + UTF-8 byte-offset `facets`. |
| *"Serve `.svg` in `og:image` on `/share/:d/:ep`"* | X, LinkedIn, Bluesky, and Discord crawlers reject SVG thumbnails, rendering blank broken link cards. | Always point `og:image`, `twitter:image`, Discord `image.url`, and Bluesky `thumb` to raster PNG/JPG (`/api/og?d=<d>&ep=<ep>` or `.jpg`/`.png`). |
| *"Pick a vendor customer-story blog (e.g., 'Customer X cuts steps 40% with Model Y') as flagship lead"* | Senior engineers recognize thin vendor PR immediately and mute the feed (`VETO-4`). | Reject vendor case-study promos for flagship social slots; pick primary empirical papers, systems benchmarks, or disclosures with real mechanisms. |

## Multi-agent debate protocol

Every broadcast batch runs a 5-stage adversarial pipeline before anything clears for public posting:

1. **Stage 0 — Deterministic Pre-Gate (`pipeline/broadcast-lint.mjs`):**
   - Episode must pass `lintEpisode >= 90` with `0` errors and not appear in `broadcast/ledger.json` within 14 days (nor repeat the most recent broadcast's domain).
   - Every platform draft must pass deterministic checks: lexical blacklist (Tiers A/B/C), `"Not X, it's Y"` regex, rhetorical self-Q&A regex, banned openers/closers, `0` `!`, `0` `...`, `0` emojis, `0` hashtags, LinkedIn broetry & comment-bridge check, X zero-URL root check, Bluesky `<= 295` grapheme check, Reddit primary-URL + disclosure + banned-subreddit check, and `< 0.28` Jaccard overlap against trailing 30 posts.
2. **Stage 1 — Claim-Ledger Draft (`Agent 1: The Mechanism Cartographer`):**
   - Selects the highest-substance candidate episode for the current UTC audience window (rejecting thin vendor PR/eBooks) and drafts the multi-platform package + a `claimLedger` mapping every number and causal claim to verbatim source fields.
3. **Stage 2 — Blind Parallel Indictment (`Agents 2, 3, and 4` in isolated calls):**
   - **`Agent 2: Primary-Source Prosecutor` (30 pts):** Audits verbatim numbers, causal verb strength vs. study design, `Hype Check` rung calibration, and regulated-domain safety (`medical`, `physical-therapy`, `nutrition`, `longevity`, `bio`, `neuro`, `finance`, `startups`). Owns `VETO-1` (Fabrication/Overclaim) and `VETO-2` (Safety Directive).
   - **`Agent 3: Taste & Anti-Slop Censor` (30 pts):** Audits voice composure (*The Mechanism Desk*), sentence rhythm, opening-frame freshness vs. trailing ledger, and platform structural compliance. Owns `VETO-3` (Slop/Clickbait/Undisclosed Promo).
   - **`Agent 4: Cynical Domain Practitioner` (40 pts):** Role-instantiated senior veteran of that specific domain. Audits Zero-Click Triad sufficiency and whether the underlying source has real frontier signal worth interrupting a practitioner's feed. Owns `VETO-4` (Thin Vendor PR / Triviality).
4. **Stage 3 — Priority-Ordered Surgical Revision (Max 1 Round):**
   - If `VETO-4` fires, quarantine immediately and fall back to the next-ranked domain candidate.
   - If score `< 92` or fixable indictments exist, Agent 1 patches once under strict priority: **`1. Truth & Safety (Agent 2) > 2. Zero-Click Substance (Agent 4) > 3. Anti-Slop Voice (Agent 3) > 4. Compression`**, then re-runs Stage 0 deterministic lint (`0` errors required).
5. **Stage 4 — Clearance Gate (`>= 92/100` + `0` Vetoes + `0` Lint Errors):**
   - **`92–100` (`0` vetoes, `0` lint errors):** Cleared for automated dispatch on connected official APIs (X, Bluesky, Threads, LinkedIn within daily/weekly cap, Discord `#top-dispatches`) and written to `broadcast/queue.json` (with Reddit kept strictly `human_only`).
   - **`< 92` or any veto:** Suppressed from public social broadcast and logged with full indictment receipts.

## Review rubric

Score `0–100` total across 5 dimensions (any active `VETO-1..4` forces `cleared = false`):

- **`epistemic_fidelity` (`0–30`, Agent 2):** Every metric, entity, and causal verb matches the episode/source without extrapolation (`12`); `Hype Check` level and maturity rung match evidence design (`10`); caveat names the specific confounder, sample boundary, or failure gate rather than *"more research needed"* (`8`).
- **`zero_click_completeness` (`0–25`, Agent 4):** Reader can reconstruct `input -> ★ crux -> outcome` from the root post alone (`10`); verbatim anchor number or formal scope is present before any link (`8`); methodological catch appears inside the root post (`7`).
- **`editorial_voice_antislop` (`0–20`, Agent 3):** Concrete physical/technical nouns and active causal verbs with dry authority (`10`); zero LLM clichés, varied clause cadence, and distinct opening frame vs. recent ledger (`10`).
- **`signal_worthiness` (`0–15`, Agent 4):** Underlying source reports a genuine mechanism, empirical measurement, or architectural shift rather than vendor PR (`8`); domain veteran gets an actionable failure mode, benchmark boundary, or watch trigger (`7`).
- **`platform_fit_provenance` (`0–10`, Agent 3 + Linter):** Exact platform slot anatomy (X zero-URL root + dual-link reply; Bluesky `<= 295` graphemes/skeet + external embed; LinkedIn `<= 205`-char fold lead + zero comment-bridge bait; Reddit primary-source link + bottom disclosure; Discord rich fields + PNG card) (`6`); primary source explicitly credited (`4`).
