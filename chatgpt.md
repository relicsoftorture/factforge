> Archived 1.2.0 notes. For the current release follow START-HERE.md and RELEASE.md.

# Handoff: what is missing or needs refining

Read this before changing anything. The app works from end to end in tests and in the demo. **It has never talked to the real Google, Pexels, Pixabay, Twitch, Claude, ElevenLabs or notification services**, because no accounts were available while it was built. The free side was run for real: Ollama with Qwen 3.5 4B, Wikipedia, Kokoro and Whisper. One Short took 4 minutes and one long video of 9:31 took 47 minutes on 4 processor cores without a graphics card. Neither had footage, because that needs a key. Start with item 1.

## How it fits together

Node 22.18+, TypeScript run directly (no server build), built-in SQLite, Fastify, React and Vite, ffmpeg.

| File | Job |
|---|---|
| `server/main.ts` | Starts the app and the one-minute clock |
| `server/app.ts` | HTTP routes, Google sign-in, access checks |
| `server/engine.ts` | The autopilot: sync, learn, find trends, plan, make, post, campaigns |
| `server/learner.ts` | Scoring and choosing (Thompson sampling) |
| `server/choices.ts` | Everything the learner may vary. Add a format or hook here |
| `server/monetization.ts` | YouTube Partner Program rules by date, progress, forecast |
| `server/youtube.ts` | YouTube Data and Analytics APIs |
| `server/writer.ts` | Prompts and response shapes, for the local model and Claude |
| `server/ollama.ts` | Talks to Ollama, picks a model by memory. `NotReady` lives here |
| `server/speech.ts`, `speech-worker.ts`, `voices.ts` | Free voice (Kokoro) and listening (Whisper), in their own process |
| `server/hearing.ts` | Cuts sound into pieces for Whisper and joins the words again |
| `server/facts.ts` | Wikipedia lookups |
| `server/figures.ts` | Catches figures in a script that the facts don't contain |
| `server/earning.ts` | What to do next for money, and pay per 1,000 views |
| `server/finder.ts` | Reads streams, comments, chapters and Twitch clips |
| `server/moments.ts` | Turns those signals and loudness into key moments. No side effects |
| `server/vods.ts` | Streamers, recordings, listening, choosing cuts, permission |
| `server/media.ts`, `server/render.ts` | Stock footage, voice, transcripts, captions, MP4 output |
| `server/campaigns.ts` | Reads pasted campaigns and applies the rules |
| `server/similarity.ts` | Blocks scripts that are too alike, and lines that repeat inside one |
| `server/state.ts` | Builds the one JSON object the interface shows |
| `server/demo.ts` | Invented data for `npm run demo` |
| `web/src/pages/*` | One file per page |
| `extension/*` | Chrome extension. Plain JavaScript, no build |

A clip moves through: `sources` (a streamer), `vods` (a stream), `moments` (`found`, `picked` or `skipped`), then a normal video with `moment_id` set.

A video moves through: `planned`, `working`, `review` (only in review mode), `ready`, `uploading`, `published`. Side exits: `failed`, `rejected`, `needs_check`.

A long video is a normal video with `category = 'long'`, `parent_id` (the Short that earned it), `offer_id` and `related_at` (when the person linked the two in YouTube Studio). `planLong` and `makeLong` in `engine.ts` handle it.

Commands: `npm test`, `npm run typecheck`, `npm run build` (needed after any change in `web/`), `npm run demo`.

## Rules that must survive your changes

Each one protects money or the channels.

1. **Never post twice.** `uploading` is saved before the upload starts. After a crash or a dropped connection the video becomes `needs_check`, and `sync` looks on YouTube before any retry.
2. **Channels share lessons, never scripts.** Keep the similarity check, the rule that two growth channels can't use one trend within a week, the two-hour gap and the daily caps.
3. **Autopilot off means nothing is planned, made or posted.**
4. **Three refusals in a row pause the channel.** Do not add automatic retries for refusals.
5. **Secrets never reach the browser.** They are encrypted on disk, and the state only says whether each is set.
6. **Keep the Host and Origin checks in `app.ts`.** Without them any website you visit could control the app.
7. **A zero never overwrites recorded revenue.** YouTube reports revenue late.
8. **Text from YouTube and campaigns is untrusted.** It goes to the writer inside `<data>` tags, Wikipedia text included. Keep it there.
9. **Paid clips keep #ad and the paid promotion flag. AI videos keep the synthetic media flag.**
10. **No bots on Whop or similar sites, and no extra Google projects to get more quota.** Both break the sites' rules and put the accounts at risk.

11. **No stream downloader, and no hook for one.** YouTube's developer policy bars apps from downloading its videos or helping others to. People supply their own recordings.
12. **No permission, no clip.** `USABLE` in `vods.ts` is the only gate. If permission came with a campaign, it ends with the campaign.
13. **A moment is used once in the whole network.**
14. **`/api/intake` and `/api/moments` skip the Origin and password checks, so they must keep requiring the token.** Add no other route to that list.
15. **Never delete a recording without being asked.**
16. **New columns go in `upgrade()` in `db.ts`** and need a case in `test/upgrade.test.ts`. People have live data.

17. **Zero cost is a promise.** While `zeroCost` is on, no paid service is called, even with a saved key. New services must be free by default and allow commercial use. ElevenLabs' free plan does not.
18. **`NotReady` is not a failure.** The video goes back to `planned` and the person is told once.
19. **Affiliate links say "Paid link" right beside them**, go only under long videos, and set the paid promotion flag.
20. **Long videos wait for a person by default** (`reviewLong`). The small model gave harmful advice in a real run.
21. **No figure without a source.** `figures.ts` sends invented numbers back to the writer and cuts them if they stay. Without this, the small model claimed "seventy percent of people" in a real run. A long video without any facts is not made.
22. **A long video needs a Short that won first**, and a topic gets one long video in the whole network.

Write a failing test before fixing a bug.

## To do first

**1. Test with real accounts.** Use a throwaway channel in Review mode.
- Link a channel, refresh, and compare subscribers, 90-day Shorts views and revenue with YouTube Studio.
- Approve one video and check that it is public, is treated as a Short and has the AI label. The app warns you if YouTube makes it private; that would mean the Google project needs an API audit.
- Check footage from Pixabay and Pexels, and one notification. Pixabay's response shape was written from memory and excerpts.
- Let it make one long video. Check the thumbnail (it needs a verified phone number), the chapter times, the link and the paid promotion flag.
- If you use Claude or ElevenLabs, check a script, a voice and the cost.
- Follow a YouTube channel that uploads full streams, and a Twitch one. Check the moments against the video.
- Add one real recording of several hours. Check the transcript times, how good Claude's cuts are, the captions, and the time and cost.
- Click the extension's toolbar button and shortcut on real YouTube and Twitch pages. They were tested in Chromium on a stand-in page, with page access granted in advance instead of by a click.
- The tests use stand-in servers written from documentation, so expect small differences in field names or report limits.

**2. Settle the YouTube developer policy questions.** Read from search excerpts of the [policies](https://developers.google.com/youtube/terms/developer-policies) and [guide](https://developers.google.com/youtube/terms/developer-policies-guide), not the full pages.
- Public data about other people's videos may be kept for 30 days. `tidy()` clears trend examples, moment notes and unused streams after that. Transcripts come from the user's own recording and are kept.
- The guide discourages derived metrics and mixing YouTube data with other data. The learner's scores do both. For private use this may be fine, but it is a real risk before an API audit or before offering the app to others.

**3. Keep it running.** There is no installer, background service or Docker image. Add one with a persistent `data` volume, HTTPS, `MC_PASSWORD`, `PUBLIC_URL` and backups. It was only run on Linux, so test Windows and macOS too, especially caption rendering.

## Biggest gains in video quality

**4. Make clips more than clips.** They now have transcripts, chosen cuts and captions, but no original input, which is the main reason YouTube refuses ads to clip channels. Add a spoken intro or commentary per clip, or before-and-after context. This is the biggest lever on clip earnings.

**4b. Follow the face.** "Zoomed in" crops the middle of the picture, so a webcam in the corner is cut off. Detect the webcam, then stack it above the game.

**4c. Fetch Twitch clips hands-free.** The one permitted automatic route I found: Twitch's [Get Clips Download](https://dev.twitch.tv/docs/api/reference/clips/) for channels where the user is an editor. It needs Twitch sign-in with a clip-management scope. Let `sources` with that access make clips without a recording.

**4d. More signals.** Chat speed is the best missing one. Twitch and YouTube have no public API for old chat, so it means recording chat while the stream is live. I found no official API for YouTube's "most replayed" graph, and scraping it would break the rules. Extensions that show it work through Paste timestamps.

**4e. Campaign footage from a link.** People must upload files. Accept a direct file link or a shared Drive file.

**5. Fact-check scripts.** The writer now gets Wikipedia text and figures that aren't in it are caught (`figures.ts`), but nothing checks the other claims. In one trial the small model described a battery as "frozen solid". Add a second step that lists each claim, compares it with the facts and rewrites or blocks what it can't support. This matters more with small models.

**5b. Better free writing.** Prompts were tried on Qwen 3.5 4B, and on 9B for one outline and two chapters. 9B was clearly better but often writes too short and has to be asked again, which costs minutes: try asking for more beats instead of more words. Try writing three hooks and choosing one, and giving the model two or three of the channel's best scripts as examples. Compare by results in Learning, not by taste.

**6. More voices.** Each channel now has its own Kokoro voice, in English only. ElevenLabs, if switched on, still uses one voice for all. Best of all would be the owner's own recorded voice, which also helps when YouTube reviews the channel.

**7. Music and sound effects.** There are none. Use only tracks licensed for monetized videos.

**8. Better visuals.** Each line gets one stock clip. Try more cuts, on-screen numbers and simple diagrams.

## Learning

**9. Learn clip length and moment type.** Clips have their own learner, but cut length and the kind of moment (funny, skill, argument) are not varied or recorded. Claude's score for a moment is also never compared with how the clip did.

**10. More choices to learn.** Title style, voice and caption style are not varied yet. Add them one at a time: each needs at least six videos per option.

**11. Compare topics more fairly.** The lab judges a topic from one video against its recent median. Older videos have had longer to collect views, so this is biased against new topics. Compare views at the same age instead.

**12. Old results never fade.** Weight recent videos more, so the app notices when a format stops working.

## Money and accounts

**13. Revenue history.** The app reads 90 days of history when a channel is linked, then keeps adding. For a channel that earned before that, "Ad revenue recorded here" is lower than its lifetime total. Import older months on first link.

**14. Costs and profit.** The default setup costs nothing but electricity. If paid services are on, only the estimated Claude spend is tracked. Turn ElevenLabs use into money too and show profit for each channel.

**15. Automatic income.** Affiliate, fan funding and sponsor income is typed in by hand. Affiliate programmes' reports could be imported as files. Pay per view for affiliate links divides all income tied to an offer by the views of videos carrying it, so an offer also used elsewhere looks better than it is.

**16. Strikes.** I found no API for policy strikes, so the app only notices refused uploads. Consider a weekly to-do to check YouTube Studio.

**17. Other platforms.** Only YouTube is supported. TikTok and Instagram need their own approved developer apps. TikTok's Creator Rewards pays only for videos of a minute or more, on accounts with 10,000 followers, in some countries. A first step is a button that saves finished videos for uploading by hand.

**17b. Long videos.** They are narrated stock footage. The small model tends to circle back to its main point. Each chapter now sees what was already said, and `echoes` in `similarity.ts` sends restated lines back and then cuts them, but it compares words, so a full rewording slips through. Work is also lost if Ollama stops halfway: save finished chapters and continue from there. Add charts, maps and simple diagrams, and let the learner vary titles and thumbnails. Try joining a channel's best Shorts into one long video, with new commentary between them. YouTube Studio's free automatic dubbing is only a suggestion on the Money page. Campaigns that exclude YouTube are not useful yet.

## Smaller things

- **After a long break**, turning autopilot back on can post videos planned days ago. Drop planned videos whose topic has gone stale.
- **Quota days.** Counters reset at midnight UTC, but Google's reset at midnight Pacific. The app stops at 95 uploads to leave room.
- **Time zones.** Posting slots use the computer's clock. Add a time zone for each channel's audience.
- **Campaign budgets** are read once, when pasted. The app does not notice when a budget runs out, so press Finish.
- **Campaign parser.** It uses patterns, not AI. Collect real pasted campaigns and add the ones it misreads to `test/campaigns.test.ts`.
- **Ad pay.** `$0.05` per 1,000 Shorts views and `$2.50` for long videos come from marketing blogs, not from YouTube.
- **Different recordings.** If a recording's length differs from the stream by over 2%, viewer timestamps are ignored. Let people enter an offset instead.
- **Same stream on two sites.** Repeats are caught by comparing words, so a clip without a transcript can slip through.
- **Files copied slowly** are picked up a minute after they stop changing. A paused copy could be picked up early.
- **The extension** is Chrome only and not in the store.
- **Reminders** go to one Discord webhook or ntfy address.

## Facts to recheck

Looked up on 22 December 2026 through search results, not by opening the official pages.

| Fact | Where to check |
|---|---|
| Ads: 1,000 subscribers and 10M Shorts views in 90 days, or 4,000 watch hours. New applicants from 1 Feb 2027: 20M or 8,000 | support.google.com/youtube/answer/72851 |
| Fan funding: 500 subscribers, 3 uploads in 90 days, and 3M Shorts views or 3,000 hours | support.google.com/youtube/answer/72851 |
| From 1 Feb 2027, Shorts ad money needs 10M views in the last 90 days, checked monthly | blog.youtube |
| 100 uploads and 100 searches a day per Google project | developers.google.com/youtube/v3 |
| Uploads from unaudited projects are no longer forced to private. Older pages say otherwise | developers.google.com/youtube/data/revision_history |
| Sign-ins expire after seven days while the Google app is in Testing | support.google.com/cloud/answer/15549945 |
| ElevenLabs' free plan bars commercial use | elevenlabs.io help, "Can I publish the content I generate" |
| Pexels has paused new API keys | pexels.com/api |
| Pixabay: free commercial use, no reselling of files as they are | pixabay.com/service/license-summary |
| Ads in the middle need 8 minutes | support.google.com/youtube/answer/6175006 |
| Links under Shorts can't be clicked; long video descriptions can | support.google.com/youtube/answer/13748639 |
| YouTube Shopping affiliate: 500 subscribers, some countries | support.google.com/youtube/answer/13376398 |
| "Paid link" beside a link is enough disclosure in the US | ftc.gov, Endorsement Guides FAQ |
| Long video ads are not affected by the 10M Shorts views rule | blog.youtube, Partner Program updates 2027 |
| Reused content can be refused ads even with permission | support.google.com/youtube/answer/1311392 |
| Kai Cenat: no official clipping permission found. One third-party page lists a paid pool that closed on 24 Nov 2026 | contentrewards.com/blog/kai-cenat-clipping-campaign |
| Whop bars bots and automated access | whop.com/tos |
| "Submit within 30 minutes" comes from third-party guides | Each campaign's own rules |
