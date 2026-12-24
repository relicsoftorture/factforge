# 1.3.0 release candidate

The original Node, Fastify, React and SQLite app remains in place. The archive includes a compiled dashboard, source, tests and lockfile. It excludes dependencies, user data and model weights.

- Studio adds sourced local drafts, scripts, persistent job timers and run history. The queue exports MP4s and evidence reports. New profiles start in local review mode.
- RSS discovery uses US and UK trends, NASA and BBC technology as leads. Local editorial checks score hooks, compare generated claims to source excerpts and allow one rewrite. A matching quote alone cannot prove the interpretation. User scripts rely on editorial review.
- Quality checks inspect decoding, dimensions, sound, black frames and duplicate file hashes. The upload worker checks file integrity and channel identity. Interrupted uploads stay on hold. Private and unlisted videos have a separate queue section.
- The database upgrade adds research, audit, schedule, script and observation records. Performance sampling depends on the app running during the measurement windows. No new fees are required.
- Remaining validation includes Windows launch and backup, real Ollama generation with current feeds, external media, OAuth, private upload, analytics and long-running multi-channel tests. Review API policy for derived metrics and data retention before production deployment. The existing learner is experimental. No live credentials are bundled.

## 1.4.0

- Ranked live feeds with search demand, headline relevance, freshness, corroborating headline domains and a conservative editorial suitability heuristic. Reported search volume is a Google Trends signal, not YouTube views.
- Reject unrelated Google headlines, decode entities safely, update existing observations, report partial outages and fail explicitly on total feed failure.
- Match topics across compatible channel profiles, cool down failed RSS productions and fix daily planning boundaries across daylight saving transitions.
- Keep feed-discovered videos in review because headlines and general background research do not independently verify current events. This applies even when unattended release is enabled.
- Reproduce the isolated live discovery and planning test with `node scripts/trends-smoke.mjs`. No accounts, model or upload required. On 22 December 2026 the app reached all four feeds and stored 32 topics after filtering. Its one-video lab planned Dune; other high-scoring topics included the December full moon and an ISS maintenance spacewalk. These are unverified leads, not published claims.

## 1.5.0 — Gaming clips

- New dashboard profiles default to Gaming with streamer clips selected; existing profiles and the facts workflow remain unchanged.
- Steam weekly most-played chart provides game names, player peaks and week-over-week rank movement. The game priority score is a heuristic, not YouTube search demand. Steam-only coverage excludes games without a Steam chart.
- Gaming profiles prioritize the highest-ranked game among unused moments from permitted recordings, then the moment score. Titles must identify the game; common names such as CS2 and PUBG are recognized.
- No footage is downloaded by this feature. Use original or commercially authorized recordings and retain the publisher/creator rights documentation. A valid license does not guarantee monetization of reused footage. Movie excerpts are not automatically sourced.
- The live chart test is `node scripts/games-smoke.mjs`. No credentials required.

## 2.0.0 — Format Lab preview release

- Standalone unassigned preview records, real vertical FFmpeg rendering, original block-world offline demo, user-authorized recording intake, optional local-AI captions and five format templates including situational memes.
- Reference discovery uses official YouTube search and classifies title patterns. Requires an API key; no media is downloaded and no exact audio or visual analysis is claimed.
- Approve/reject before assignment; explicit destination, visibility and audience, SHA-256 integrity and duplicate checks, separate queue entry only after approval. Rejection never generates an upload.
- New channel profiles have no automatic categories enabled. Existing profiles preserve their categories.

## 2.1.0 — Format Radar and streamer previews

- Scheduled recent-reference radar plus manual keyword searches, cached raw observations and seven-day expiry. The title clusters are leads, not verified trend rankings. No derived velocity score is added.
- Memes and authorized screen commentary have independent categories; previous Format Lab uploads are migrated from clips to memes.
- The highest-scoring permitted stream moment is selected across creators. New automatic streamer jobs generate unassigned previews (one pending at a time); manual previews are also available. Existing campaign jobs remain separate. Existing queued clips require review when rendered.
- Preview assignment rechecks rights and overlap, preserves creator credit, and stays private by default. Local recordings are required. No external video capture or new paid services.
- See [the production roadmap](docs/production-roadmap.md) for further milestones, limitations and validation goals.

## 2.2.0 — Learning and local visual inspection

- Format Lab suggests a meme or screen format from the last 300 explicit editorial decisions on recordings. Approval followed by rejection replaces the vote. Failed renders, rights withdrawal and procedural demos supply no votes. A bounded preference adjustment breaks close streamer choices. Reset these preferences in Learning.
- When connected, sync requests engaged views, average view duration and shares for up to 200 leading videos. Observations at 24, 72 and 168 hours require a sync in the following four hours. Missing windows remain empty. Snapshots expire after 28 days. Reporting delays can affect comparisons.
- Pick an audience in Format Lab and click Suggest a format. After at least four public examples across two formats within the same category, a clear leader at the 72-hour observation suggests which format to retry. Otherwise the app falls back to local editorial decisions. This is a small experiment, not evidence that the format caused the outcome. Selecting an audience does not assign an upload.
- Clips has an optional visual scan. FFmpeg checks keyframe changes and the configured local vision model describes selected cuts. A cut alone cannot approve publication. Format Lab can draft captions from four ordered stills of an authorized asset. Select footage, start and length, then use Suggest format and render preview for the combined workflow. The output stays unassigned. Local inference needs a compatible installed Ollama vision model on loopback. Review the draft for errors. Frame sampling can miss brief events.
- The scheduler runs resource-intensive jobs sequentially so background rendering cannot continually block VOD analysis. Hardware throughput, model quality and live YouTube data require validation on the target system.

## 2.3.0 — Account setup and reconnection

- Channels shows the OAuth redirect URI, account identity and local-export status. Check connection reads the channel and Analytics totals without uploading. A successful check leaves upload access unverified.
- Starting another sign-in, changing Google credentials, removing or unlinking a profile invalidates older callbacks. Late analytics responses are discarded when the connection changes.
- Unlinking pauses the profile, clears its learning snapshots and returns ready uploads to private review. Other history remains local. Finish active uploads before unlinking.
- The Windows launcher refreshes the dashboard on the first launch of this release. For a first upload choose a private test and check the result in Studio.
