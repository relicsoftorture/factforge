# Master Control

**2.2** — [Learning, visual inspection and setup](RELEASE.md#220--learning-and-local-visual-inspection). Open Format Lab to suggest a format, analyze an owned recording and review the result. Enable optional scene scanning in Clips.

See [START-HERE.md](START-HERE.md) for Windows setup, the free local workflow and release controls. Version 2.2.0 supports up to 20 profiles. This reference also describes the optional legacy workflows.

It runs on your own computer. Your keys and data stay there, apart from the requests it sends to the services you connect.

## Start

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install
npm run demo     # invented data, to look around
npm start        # the real app
```

**Updating from an earlier version?** Stop the app, copy your old `data` folder into this one, run `npm install`, then `npm start`. Your channels, keys and history carry over. Paid services stay off until you turn them on again in Settings.

Open http://localhost:4600. The demo and the real app keep separate data, so one never affects the other.

ffmpeg is installed by `npm install`. If that download fails, install ffmpeg yourself, or set `FFMPEG_PATH`.

## Set up

Follow the steps in **Settings**. In short:

1. **Google.** Make one Google Cloud project. Turn on YouTube Data API v3 and YouTube Analytics API. Create a "Web application" OAuth client with the redirect address shown in Settings. Set the app to **In production**, or every channel is signed out after seven days. Google will show an "unverified app" warning when you sign in.
2. **The free writer.** Install [Ollama](https://ollama.com/download), open it, then press **Download the writer** in Settings. It is a 3 to 7 GB download, once.
3. **Channels.** Add the lab first, then growth channels, each with its own niche and voice.
4. **Footage.** Add a free Pixabay or Pexels key. Long videos need one. Pexels has paused new keys for now, so start with Pixabay.
5. **Optional.** A Google API key (free) lets the app watch streamers' channels.
6. Turn on the red **Autopilot** switch. It is off until you do.

**Start with the lab and one growth channel, both set to Review.** Move them to Autopilot once you have approved a couple of dozen videos and would have changed nothing. See "Risks" for why.

## What it needs

Everything runs on your computer, so its speed matters.

| Job | Tool | Measured on 4 processor cores, no graphics card |
|---|---|---|
| Scripts | Ollama with Qwen 3.5, sized to your memory | 3 to 4 minutes a Short with the 4B model, corrections and rendering included |
| A long video, all steps | All of these | 47 minutes for 9 and a half minutes of video with the 4B model. About an hour and a half with 9B, estimated from its first two chapters |
| Voice | Kokoro | 7 seconds of speech in 4 seconds |
| Listening to streams | Whisper small | 28 seconds of sound in 7 seconds |

The app picks the 9B model on computers with 16 GB of memory. In tests it was clearly better than 4B: it got right the battery advice 4B got wrong. Plan for 8 GB of memory at least, 16 GB to be comfortable, and about 10 GB of disk for the models. A graphics card makes the writer many times faster.

The free writer is weaker than Claude. It follows instructions and sticks to the looked-up facts most of the time, but its lines are plainer and it still makes mistakes. **Settings, Paid upgrades** can switch on Claude and ElevenLabs if the channels ever pay for them.

## How it earns

The **Money** page compares what 1,000 views are worth from each source and lists what to do next, best first.

- **Paid campaigns** pay by the view from day one, with no subscriber minimum.
- **Long videos.** When a Short reaches 1.5 times its channel's normal views, the app makes one video of about nine minutes on the same topic, at most one a week for each channel. It waits for your approval, even on autopilot, unless you switch that off in Settings. They pay far more per view than Shorts, and their watch hours count towards ads.
- **Affiliate links.** Join a programme that suits a channel's niche, such as [Amazon Associates](https://affiliate-program.amazon.com), and add the link under Money. The app puts it in matching long videos, labelled "Paid link". Links under Shorts can't be clicked, so it leaves them out.
- **Fan funding and YouTube Shopping** open at 500 subscribers, long before ads.
- **Automatic dubbing** in YouTube Studio is free and opens the same videos to other languages.

Three jobs stay yours, because YouTube gives apps no way to do them: applying for monetization, linking a Short to its long video, and tagging Shopping products. The app reminds you about the first two.

YouTube ads and campaign payouts are counted for you. Type in the rest under **Other income**.

## It has to stay running

Nothing is made, posted or refreshed while the app is closed or the computer sleeps. For full autonomy, run it on a computer that stays on.

| Setting | What it does |
|---|---|
| `PORT` | Port to use. Default 4600. |
| `DATA_DIR` | Where data is kept. Default `data`. |
| `HOST` | Set to `0.0.0.0` to reach it from other devices. Needs `MC_PASSWORD`. |
| `MC_PASSWORD` | Password for the app. Any username works. |
| `PUBLIC_URL` | Address of the app when it is behind HTTPS on a server. The Google redirect address uses it. |

Never put it on the internet without HTTPS. Back up the `data` folder: `data/live/key` unlocks your saved keys, so keep the folder private.

## How it learns

- Every video is a set of choices: format, opening line, length, time of day and topic.
- Three days after posting, each video gets a score from its ad revenue and new subscribers. Until a channel earns, views stand in for revenue.
- The score is compared with that channel's usual result, so a small channel's hit counts as much as a big one's.
- The lab tries everything. Growth channels start from what all channels learned, favour winners and drop choices that keep losing. A choice needs at least six videos before it can win or be retired.
- If a topic does 1.5 times the lab's usual views, growth channels are pushed towards it. If it does half, they skip it.
- Once a day, the writer rewrites a short playbook from the best and worst videos.

Clips have their own learner, covering streamer, framing, start of the clip, headline and time of day. Channels in several categories also learn which category earns them more, campaign payouts included.

## Categories

On the **Categories** page, connect each channel to what it should make: trends, long videos, streamer clips, paid campaigns, or a mix. A mixed channel posts at most one paid video in three.

Keep clips on their own channel. YouTube can refuse ads to channels built on other people's footage, [even with permission](https://support.google.com/youtube/answer/1311392), and that decision covers the whole channel. Paid campaigns are the realistic income for clips.

## Streamer clips

1. In Settings, add a Google API key (YouTube) or a Twitch client (Twitch).
2. On **Clips**, follow the channel where the full streams are uploaded. Tick the permission box only if the streamer or their campaign allows clipping, and note where they said so.
3. The app checks every half hour. It marks moments from timestamps in comments, chapters and clips viewers made on Twitch.
4. **Add the recording.** This is the one manual step: YouTube bars apps from downloading videos, so the app has no downloader. Put the file in the folder shown on the Clips page, with the video ID in its name, and it is matched for you.
5. The app listens for loud reactions, transcribes only the promising parts, and lets the writer choose the cuts. Clips are captioned, credited to the streamer, and posted. Each moment is used once across all channels.

### Browser extension

The `extension` folder is a small Chrome extension. In Settings, save a connection token. Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, pick the folder, and paste the same token into its options.

- Press **Alt+Shift+M** while watching a stream to mark what just happened. Marked moments are always kept.
- Select timestamps on a stream's page, right-click, and send them. This is also how to use clip finders such as [Hi-Hops](https://chromewebstore.google.com/detail/ififkcocdlcaijaipmjhkhgikjnmmnbh) or [ClipIt Chat Analyzer](https://addons.mozilla.org/firefox/addon/clipit-chat-analyzer/): copy their timestamps into **Paste timestamps** on the stream.
- Select a campaign on any page, right-click, and send it to your rules.

## Campaigns from Whop and similar sites

Paste a campaign and your rules accept or refuse it at once. After that:

1. You join it on the site and press **I've joined**.
2. You add the footage they supply. The app finds the best moments, cuts and posts clips, marked as paid promotion with #ad.
3. You get a reminder to submit each link, then record the payout.

Joining and submitting stay manual. Whop's terms bar bots and automated access, and I found no public API for submissions. A tool you are allowed to use can send campaigns in:

```
curl -X POST http://localhost:4600/api/intake \
  -H "Authorization: Bearer YOUR_CONNECTION_TOKEN" -H "Content-Type: application/json" \
  -d '{"text":"Podcast clips\n$2.50 per 1,000 views\nYouTube Shorts\nBudget left: $4,200"}'
```

## Risks

- **Losing the channels.** YouTube's rules target networks that use automation or AI to post lots of similar videos, and mass-produced content can lose ad money. A termination applies to all of a person's channels. The app limits this (different niches and voices, a similarity check, spacing, daily caps, AI labels) but cannot remove it.
- **Being refused ads.** YouTube allows AI in videos but [refuses ads to mass-produced or repetitive ones](https://support.google.com/youtube/answer/1311392). A person looks at the channel when you apply. Add something of your own: a point of view, your own footage, or your own voice.
- **Low ad pay on Shorts.** At the app's assumed $0.05 per 1,000 Shorts views, 10 million views earn about $500. That rate is a guess until your own revenue replaces it.
- **Wrong facts.** Scripts are written from Wikipedia and list their sources. Numbers that aren't in the source are removed. Other mistakes do get through: in one real test the 4B model advised keeping a cold phone plugged in, which harms the battery. Read every long video's script before you approve it.
- **Clip rights.** Only post footage you have permission to use. Copyright strikes can end a channel, and the app can't check a permission you say you have.

If you turn Claude on: Claude Opus 5.6 requires 30-day data retention on your Anthropic account. If it declines a request, the API may answer with a fallback model; the app has this turned on.

## For developers

`npm test`, `npm run typecheck`, `npm run build` (after changing `web/`). The design is in `docs/`; open work is in `chatgpt.md`.

National Park and Instrument Sans are used under the SIL Open Font License. Qwen 3.5, Kokoro and Whisper are Apache 2.0. Kokoro's text step uses espeak-ng, which is GPL 3.
