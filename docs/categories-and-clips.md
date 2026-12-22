# Categories and streamer clips: design

**Goal.** Connect each account to one or more categories (Trends, Streamer clips, Campaigns), and turn long streams into Shorts: watch chosen channels, find key moments, cut and caption them, and learn what works.

## Constraints found on 22 Dec 2026 (search results over official pages)

| Fact | Consequence |
|---|---|
| YouTube's Developer Policies bar API apps from downloading videos, or enabling others to | The app never downloads a VOD and has no hook for a downloader. Recordings arrive by upload or a watched folder |
| The same policies limit storing other people's data to 30 days | `tidy` clears it |
| No official source of the "most replayed" graph was found, and scraping is barred | Our extension never reads the page's graph. It sends moments you mark, and text you select from any other extension |
| `commentThreads.list` works with an API key; OAuth would need the broad `youtube.force-ssl` scope | Separate Google API key, read-only |
| Twitch `Get Clips` returns `view_count` and `vod_offset` | Viewers' own clips are the strongest signal for Twitch VODs |
| Twitch can hand over clip files only to a broadcaster or their editor | Listed in chatgpt.md |
| YouTube can refuse ads for clip channels even with the creator's permission | Shown on the Categories page |
| No official Kai Cenat clipping permission was found | Each streamer needs "I have permission" ticked before anything is posted |

## Approaches considered

1. **Download and analyse everything.** Fully hands-off, but breaks the policy on the Google project that runs every channel. Rejected.
2. **Moments only.** Safe, but leaves all cutting to a person. Too little.
3. **Official signals first, then the recording (chosen).** Moments are found within minutes from comments, chapters and Twitch clips. When a recording arrives, loudness, a transcript of just the promising windows, and Claude choose exact cuts.

## Flow

`source` (streamer) → `vod` → `moment` → `video`. Campaign footage uses the same path, with a source of kind `campaign`.

Jobs: `watch` (30 min: new VODs, fresh signals), `folder` (1 min: match recordings by the video ID in the file name), `dig` (1 min: one recording at a time).

## Rules

- A moment is used once across the whole network.
- Nothing is cut from a streamer without permission ticked. If permission comes from a campaign, it ends when the campaign does.
- Channels with several categories take at most one paid clip in three. Between trends and clips, the learner decides by money earned.
- Clips have their own learner: framing, lead-in, headline, time of day and streamer.

## Review focus

- 24-hour streams: loudness log size, seeking, only transcribing windows.
- A recording still being copied into the folder must not be read.
- Upgrading an existing database must keep channels, videos and settings.
- Comments off, API key missing, transcription failing: moments still work with what is left.
- Hostile comment text reaching Claude or a file path.
