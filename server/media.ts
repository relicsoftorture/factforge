import { existsSync, mkdirSync, mkdtempSync, openAsBlob, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Word } from './moments.ts';
import type { Settings } from './settings.ts';
import {sceneChanges} from './vision.ts';
import { pieces, stitch, tidyWords } from './hearing.ts';
import { createSpeech, type Speech } from './speech.ts';
import { ffmpeg, loudness, pickWindow, probe, renderClip, renderLong, renderShort, wordCaptions, type Beat } from './render.ts';

export interface Chapter { heading: string; beats: { line: string; footage: string }[] }
export interface Media {
  short(o: { id: number; beats: { line: string; footage: string }[]; style: number; voice: string; out: string }): Promise<void>;
  /** Whether videos can have a spoken voice right now. */
  voiced(): boolean;
  /** A wide video in chapters. A thumbnail is saved beside it as a JPG. "starts" is where each chapter begins, in seconds. */
  long(o: { id: number; chapters: Chapter[]; thumbnail: string; style: number; voice: string; out: string }): Promise<{ starts: number[]; seconds: number }>;
  clip(o: { asset: string; length: number; used: number[]; headline: string; framing?: string; style: number; out: string }): Promise<{ start: number }>;
  /** Length of a recording and its loudness each second. Files are named from the data folder. */
  listen(file: string): Promise<{ seconds: number; levels: number[]; scenes?:number[]; scanFailed?:boolean }>;
  /** Spoken words with their times in the whole recording, or null when nothing is set up to listen. */
  transcribe(file: string, from: number, length: number): Promise<Word[] | null>;
  moment(o: { file: string; start: number; length: number; headline: string; framing: string; words: Word[]; style: number; out: string }): Promise<void>;
}

type Shape = 'portrait' | 'landscape';
interface Stock { id: string; url: string }
const DAY = 864e5;

/** Free stock footage, with a voice and transcripts made on this computer. ElevenLabs only when paid services are allowed. */
export function createMedia(settings: () => Settings, dataDir: string, onHeard: (seconds: number) => void = () => {}, speech: Speech = createSpeech(dataDir)): Media {
  const workDir = join(dataDir, 'work'), assets = resolve(dataDir, 'assets');

  function inside(file: string): string {
    const root = resolve(dataDir), full = resolve(root, file);
    if (![resolve(root, 'assets'), resolve(root, 'vods')].some((d) => full.startsWith(d + sep))) throw new Error('Recordings must be inside the data folder.');
    return full;
  }
  async function download(url: string, init: RequestInit, file: string): Promise<string> {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`${new URL(url).hostname} answered with status ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    return file;
  }
  /* Search answers are kept for a day: both libraries limit requests, and Pixabay asks for it. */
  const answers = new Map<string, { at: number; found: Stock[] }>();
  async function pexels(query: string, shape: Shape): Promise<Stock[]> {
    const res = await fetch(`https://api.pexels.com/videos/search?${new URLSearchParams({ query, orientation: shape, per_page: '15' })}`, { headers: { authorization: settings().pexelsKey }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Pexels answered with status ${res.status}`);
    const { videos = [] } = await res.json() as { videos?: { id: number; video_files: { link: string; width: number; height: number; file_type: string }[] }[] };
    return videos.flatMap((v) => {
      const side = (f: { width: number; height: number }) => Math.min(f.width, f.height);
      const best = v.video_files.filter((f) => f.file_type === 'video/mp4' && side(f) >= 540 && side(f) <= 1220).sort((a, b) => side(a) - side(b)); // smallest that still looks sharp
      const pick = best.find((f) => side(f) >= 720) ?? best.at(-1);
      return pick ? [{ id: `pexels-${v.id}`, url: pick.link }] : [];
    });
  }
  async function pixabay(query: string): Promise<Stock[]> {
    const res = await fetch(`https://pixabay.com/api/videos/?${new URLSearchParams({ key: settings().pixabayKey, q: query.slice(0, 100), safesearch: 'true', per_page: '15' })}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Pixabay answered with status ${res.status}`);
    const { hits = [] } = await res.json() as { hits?: { id: number; videos: Record<string, { url: string; height: number } | undefined> }[] };
    return hits.flatMap((h) => { const f = [h.videos.small, h.videos.medium].find((x) => x?.url && x.height >= 720) ?? h.videos.medium; return f?.url ? [{ id: `pixabay-${h.id}`, url: f.url }] : []; });
  }
  /** Tries each library that has a key. Missing footage is not worth losing a video over, so the picture falls back to colour. */
  async function footage(query: string, shape: Shape, seen: Set<string>, file: string): Promise<string | null> {
    const slug=query.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,70);
    const own=join(dataDir,'library',slug+'.mp4');
    if(slug && existsSync(own)&&existsSync(own+'.license.txt')){seen.add('local-'+slug);return own;}
    const s = settings(), libraries = [...(s.pexelsKey ? [['pexels', pexels] as const] : []), ...(s.pixabayKey ? [['pixabay', pixabay] as const] : [])];
    for (const [name, search] of libraries) {
      try {
        const key = `${name} ${shape} ${query.toLowerCase()}`; let known = answers.get(key);
        if (!known || Date.now() - known.at > DAY) { known = { at: Date.now(), found: await search(query, shape) }; answers.set(key, known); if (answers.size > 2_000) answers.delete(answers.keys().next().value!); }
        const pick = known.found.find((v) => !seen.has(v.id));
        if (!pick) continue;
        seen.add(pick.id);
        return await download(pick.url, {}, file);
      } catch { /* try the next library */ }
    }
    return null;
  }
  const paid = () => { const s = settings(); return s.zeroCost ? '' : s.elevenLabsKey; };
  async function voice(text: string, name: string, file: string): Promise<string | null> {
    if (paid()) {
      return download(`https://api.elevenlabs.io/v1/text-to-speech/${settings().voiceId}`, {
        method: 'POST', headers: { 'xi-api-key': paid(), 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
      }, file);
    }
    if (!speech.installed()) return null;
    await speech.say(text, name, file);
    return file;
  }
  async function gather(beats: { line: string; footage: string }[], shape: Shape, name: string, dir: string, seen: Set<string>, prefix = ''): Promise<Beat[]> {
    const ready: Beat[] = [];
    for (const [i, b] of beats.entries()) ready.push({ line: b.line, footage: await footage(b.footage, shape, seen, join(dir, `${prefix}f${i}.mp4`)), audio: await voice(b.line, name, join(dir, `${prefix}v${i}.${paid() ? 'mp3' : 'wav'}`)) });
    return ready;
  }

  return {
    voiced: () => Boolean(paid()) || speech.installed(),
    async short({ id, beats, style, voice: name, out }) {
      const dir = join(workDir, `video-${id}`); mkdirSync(dir, { recursive: true });
      try {
        const seen=new Set<string>();
        const scenes=await gather(beats,'portrait',name,dir,seen);
        writeFileSync(out+'.assets.json',JSON.stringify({ids:[...seen],scenes:scenes.map((b,i)=>({query:beats[i].footage,visual:b.footage?'footage':'graphics',narration:!!b.audio}))}));
        await renderShort({ beats:scenes, style, out, workDir });
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
    async long({ id, chapters, thumbnail, style, voice: name, out }) {
      const dir = join(workDir, `video-${id}`); mkdirSync(dir, { recursive: true });
      try {
        const seen = new Set<string>(), ready: { heading: string; beats: Beat[] }[] = [];
        for (const [i, c] of chapters.entries()) ready.push({ heading: c.heading, beats: await gather(c.beats, 'landscape', name, dir, seen, `${i}-`) });
        return await renderLong({ chapters: ready, thumbnail, style, out, workDir });
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
    async clip({ asset, length, used, headline, framing, style, out }) {
      const source = resolve(assets, asset);
      if (!source.startsWith(assets + sep)) throw new Error('Footage must be inside the assets folder.');
      const start = pickWindow(await loudness(source), length, used);
      if (start === null) throw new Error('No unused stretch is left in this footage. Add another recording to the campaign.');
      await renderClip({ source, start, length, headline, framing, style, out, workDir });
      return { start };
    },
    async listen(file) {
      const full = inside(file), info = await probe(full);
      if (!info.width) throw new Error('That file has no picture.');
      let scenes:number[]|undefined,scanFailed=false;
      if(settings().visualScan){
        try{scenes=await sceneChanges(full,info.duration);}catch{scanFailed=true;}
      }
      return { scenes,scanFailed,seconds: info.duration, levels: info.hasAudio ? await loudness(full) : [] };
    },
    async transcribe(file, from, length) {
      const key = paid();
      if (!key && !speech.installed()) return null;
      const full = inside(file); mkdirSync(workDir, { recursive: true });
      const dir = mkdtempSync(join(workDir, 'listen-'));
      try {
        if (key) {
          const part = join(dir, 'part.mp3');
          await ffmpeg(['-ss', String(from), '-t', String(length), '-i', full, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', part]);
          const form = new FormData(); form.set('model_id', 'scribe_v2'); form.set('timestamps_granularity', 'word'); form.set('file', await openAsBlob(part), 'part.mp3');
          const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(180_000) });
          if (!res.ok) throw new Error(`ElevenLabs transcription answered with status ${res.status}`);
          const { words = [] } = await res.json() as { words?: { text: string; start: number; end: number; type?: string }[] };
          onHeard(length);
          return words.filter((w) => (w.type ?? 'word') === 'word' && w.text.trim()).map((w) => ({ text: w.text.trim(), start: w.start + from, end: w.end + from }));
        }
        const cut = pieces(length), heard: Word[][] = [];
        for (const [i, p] of cut.entries()) {
          const part = join(dir, `${i}.f32`);
          await ffmpeg(['-ss', String(from + p.from), '-t', String(p.to - p.from), '-i', full, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', part]);
          heard.push(await speech.hear(part));
        }
        return tidyWords(stitch(cut, heard)).map((w) => ({ text: w.text, start: w.start + from, end: w.end + from }));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
    async moment({ file, start, length, headline, framing, words, style, out }) {
      await renderClip({ source: inside(file), start, length, headline, framing, captions: wordCaptions(words, start, length), style, out, workDir });
    },
  };
}
