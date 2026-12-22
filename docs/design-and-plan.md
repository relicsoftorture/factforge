# Master Control: design and plan

**Goal.** One local app that runs a lab channel plus five growth channels on YouTube Shorts: finds trends,
writes, renders and posts videos, tracks monetization and revenue, learns what earns, and handles
clipping campaigns from Whop and similar sites.

**Stack.** Node 22.18+ (built-in SQLite, native TypeScript), Fastify, React + Vite, ffmpeg, Claude for writing.

## Facts the design depends on (checked 22 Dec 2026)

| Fact | Consequence |
|---|---|
| Ads tier: 1,000 subs + 10M Shorts views/90d or 4,000 h. New applicants from 1 Feb 2027: 20M or 8,000 h | Rules are dated; forecasts switch rule mid-simulation |
| Fan funding tier: 500 subs + 3 uploads/90d + 3M Shorts views/90d or 3,000 h | Two stages on every channel |
| From Feb 2027 Shorts ad money needs 10M views in a rolling 90 days, checked monthly | Upkeep meter after monetization |
| Spam policy names automated/AI networks posting similar videos; termination spreads to linked channels | Channels share *lessons*, never scripts. Similarity guard, topic spacing, daily caps |
| Whop terms bar bots and scrapers; no public submission API found | Nothing logs in to Whop. Campaigns come in by paste or webhook; joining and submitting are one-tap to-dos |
| One Google API project per app; 100 uploads and 100 searches/day | Quota counters |
| OAuth apps left in "Testing" lose their tokens after 7 days | Called out in setup |

## Approaches considered

1. **Hosted SaaS**: easiest to reach, but holds channel tokens on someone else's server and needs Google verification.
2. **Local app with its own database (chosen)**: tokens stay with the owner, no per-seat cost; must be left running.
3. **No-code automations (n8n/Make)**: quick to start, but no real learning loop or cross-channel guardrails.

## Learning

Each video is a bundle of choices: format, hook, length, posting slot, topic. After 72 h it gets one value in
"view equivalents" (revenue + campaign payouts + a value per subscriber, over RPM). The score is the log of that value
minus the channel's own normal, so big and small channels compare fairly. Every choice has a posterior;
Thompson sampling picks the next one. The lab explores widely. Growth channels start from what all channels learned,
then adjust to their own audience, and skip choices that have been retired.

## Tasks (each test-first)

1. `monetization.ts`: `rulesOn(date)`, `progress(stats, date)`, `forecast(stats, daily, date)`
2. `learner.ts`: `videoValue`, `lifts`, `posterior`, `channelPosterior`, `verdict`, `choose`
3. `similarity.ts`: `similarity(a, b)`, `tooSimilar(script, others)`
4. `campaigns.ts`: `parseCampaigns`, `evaluate`, `scheduleSubmission`
5. `db.ts`, `settings.ts`: schema, encrypted secrets
6. `youtube.ts`: OAuth, sync, resumable upload (tested against a stub HTTP server)
7. `render.ts`, `clips.ts`: real MP4 output checked with ffmpeg
8. `engine.ts`: plan, produce, publish, learn; crash safety and circuit breaker
9. `api.ts`, `demo.ts`, UI

## Review focus

- Crash between upload and saving the result: must not post twice.
- A growth channel copying another channel's script: must be blocked.
- Revoked or expired Google access: that channel stops and asks to reconnect, the others carry on.
- A monetized channel whose revenue report is delayed: earnings must not drop to zero.
- Another website calling the local API: must be refused.
