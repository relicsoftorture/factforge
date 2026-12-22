# Version 1.2: no running costs, and more ways to earn

Written 22 December 2026.

## Goal

Run the whole network for nothing beyond electricity and the computer it is on, and earn as much as YouTube allows without spending.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Who writes? | An open model through Ollama, chosen by the computer's memory | No bill, no quota, no data leaves the computer. Hosted free tiers were rejected: Google's lets people read what you send, limits use without notice and excludes European apps |
| Who speaks? | Kokoro, on this computer | ElevenLabs' free plan doesn't allow commercial use, so it can't be used on videos meant to earn |
| Who listens to streams? | Whisper small, on this computer | Free, with word times good enough for captions |
| Where does footage come from? | Pexels, then Pixabay | Both allow commercial use without payment. Two sources, because Pexels has paused new keys |
| Where do facts come from? | Wikipedia, looked up under article names the writer suggests | A small model invents statistics when it has nothing to go on. Searching for a catchy topic finds nothing |
| What if it still invents a number? | Any figure not in the facts is sent back, then cut | Told not to, the model did it anyway in a real run |
| What happens to paid services? | Off by default. While `zeroCost` is on, saved keys are ignored | "Free" should be a guarantee, not a habit |

## What earns

Shorts bring viewers but pay very little per view. Long videos pay many times more, open ads by watch hours, and are the only place an affiliate link can be clicked. So:

1. Shorts test topics, as before.
2. When a Short reaches 1.5 times its channel's normal views, or the lab proves a topic, the channel makes one long video on it, at most once a week.
3. The long video carries one affiliate offer that fits the channel's niche, labelled as a paid link.
4. It waits for your approval, even on an autopilot channel, unless you turn that off.
5. The app asks you to link the Short to the long video. Only YouTube Studio can do that.

Long videos are left out of the Shorts learner, because their views can't be compared with Shorts.

The Money page shows what 1,000 views are worth from each source, then ranks what to do next. Figures are marked as assumed until 10,000 paid views have been measured.

## When something local is not running

`NotReady` means the writer or voice is not running or not downloaded. The video goes back to `planned` and you are told once. It never counts as a failed video.
