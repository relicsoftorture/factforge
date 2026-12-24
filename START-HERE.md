# FactForge · Master Control 2.3.0

## Windows 11

1. Extract the entire folder to a writable location. Install [Node.js 24 LTS](https://nodejs.org/) and double-click **Start.cmd**. The first run downloads npm dependencies. Keep the console open while scheduling work. The dashboard opens at http://localhost:4600.
2. Keep Zero cost enabled. In Channels choose Add a channel, leave Local export only checked, and create one Global lab profile if testing facts, or keep the new Gaming profile for clips. Dashboard profiles start in Review mode with automatic categories off. Use separate editorial identities for additional channels.
3. For an isolated test, open a terminal in this folder after setup and run `node scripts/smoke.mjs`. It creates an independent test database, renders a math story, checks the video and prints its path. The first narration downloads Kokoro weights. No Google account or writer is required.
4. To render your own story, enable the master autopilot switch, open Studio and enter the topic, angle, HTTPS source, verified notes and finished script. Use one sentence per line, up to 32 lines of 300 characters each. Check the production timer in Studio. In Queue preview the result, inspect the evidence report and save the export. Studio briefs stay local even if a channel is later linked.
5. For automatic writing, install [Ollama](https://ollama.com/download), open it and choose qwen3.5:4b in Settings for the 3060 Ti. Download the model there or run `ollama pull qwen3.5:4b`. Keep discovery, planning and production enabled. The computer must be awake. Network access is needed for feeds, research and model downloads.
6. Without footage the renderer uses colour backgrounds and captions. Add your own footage in data/live/library. For the query "night sky" use night-sky.mp4 and night-sky.mp4.license.txt containing owner, source and usage rights. Alternatively configure optional stock sources. Review each asset and factual claim before publication.

## Uploads

Use README.md for Google configuration. Start with one authorized channel in Review mode. Disable Local export only for that profile, link it and use Check connection to verify its identity and Analytics access. This check does not try an upload. New scheduled productions can now be released. Reviewed uploads default to private. Confirm visibility, audience and synthetic media choices. Inspect the result in YouTube Studio before allowing public posts.

Unattended public trend uploads require the master switch, a linked non-local Autopilot profile, the release timer and the public posting checkbox in Settings under Limits. Use only for general audiences. This path declares synthetic media. Warnings and RSS-discovered stories require review. The separate legacy clip and long-form options have independent rules. Leave those categories off for a Shorts-only channel. Disable autopilot before changing accounts. In-flight uploads cannot be recalled.

An ambiguous upload stays on hold. Inspect YouTube Studio before closing the hold. Avoid manually re-uploading a video that already exists. The app cannot guarantee eligibility, audience growth, ad revenue or independent verification of every claim. Use Studio for authoritative eligibility and earnings. Have a parent or guardian handle any required adult payment setup.

## Maintenance

- Stop the server with Ctrl+C before Backup.cmd. It copies data to a dated folder under %LOCALAPPDATA%\FactForge-Backups. Keep backups private. They contain credentials and the decryption key. Restore the complete data folder while stopped. Back up existing installations before migration. Check saved settings before restarting an older installation.
- If FFmpeg fails, install an FFmpeg build with libx264 and AAC, set FFMPEG_PATH to the full executable path and reopen Start.cmd. To reinstall dependencies delete node_modules only and reopen Start.cmd.
- For development use npm ci, npm run typecheck, npm test and npm run build. A fresh Git checkout needs the build step before npm start. Start the server with npm start. Use npm run demo separately for sample data. Keep the server on localhost and run only one instance per data folder.

## Gaming clips

Create or edit a profile with niche **Gaming** and only **Clips** enabled. Keep Review and Local export only checked for the first test. Enable autopilot, open Clips and refresh the game chart. Add a creator source only with permission to edit and monetize its recordings. Supply a recording through the documented local intake, with the game name in the stream title. Clip selection uses moment quality and your editorial preferences. Steam rankings measure players on Steam, not viewers across all platforms; there is no automated acquisition of third-party footage.

## Format Lab — preview-first Shorts

1. Open Format Lab (the default page). Click Generate preview to render the original animated demonstration offline, without Google or Ollama. A preview is not a queued upload.
2. For your real content, add an owned or commercially authorized video with license details. Pick a format, create the setup and payoff captions, or optionally describe the scene and draft captions using local Ollama. Source audio is muted by default to avoid unlicensed music. Inspect the result.
3. With a free Google API key you can search recent YouTube video titles and view examples of recurring formats. Title matches do not establish the video's visual/audio style or future performance. Review examples manually. The local templates work without any API key.
4. Approve or reject. Approval preserves the MP4 without creating a YouTube job. Select one linked channel, audience and visibility, then explicitly queue the upload. The default visibility is private. Enable the master autopilot switch and release timer to allow uploads. The Queue shows release status. Exact file duplicates cannot be assigned twice.
5. Use Clips to follow Twitch/YouTube creators and add permitted recordings to the watched folder. After a recording is evaluated, click Generate best streamer clip in Format Lab or generate a specific moment in Clips. With autopilot and a Clips profile enabled, the worker creates one unassigned streamer preview at a time; it does not select a destination for you.
6. Radar automatically rotates recent title searches with autopilot and a Google API key. Stored counts and previous observations are raw public data, not a prediction of virality. Use manual search for a particular meme.
7. For licensed film/TV commentary select Screen commentary in Format Lab; add your permitted footage and original analysis. Reused content can still be ineligible for monetization.
8. New dashboard channels start with no automatic production categories. Disable Trends, Campaigns and Long videos if you want only the preview workflow.

Original demo visuals are deliberately simple. This version does not automatically obtain third-party clips, analyze their actual images/music, or invent footage from a live trend. Reuse format ideas while creating unique entertaining videos. YouTube can refuse monetization for repetitive or minimally altered clips even with permission.
