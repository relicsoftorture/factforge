import { spawn } from 'node:child_process';
import {existsSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const FONT = resolve(import.meta.dirname, '../assets/fonts/NationalPark_800ExtraBold.ttf');
const WORDS_PER_SECOND = 2.7;
const VIDEO = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', '30'];
const AUDIO = ['-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2'];

/** One look per channel, so the channels don't read as clones. Colours are background pairs plus an ASS highlight (BGR). */
const STYLES = [
  { bg: ['0x0b3a5b', '0x1f7a8c'], mark: '&H0057D1FF', y: 960 },
  { bg: ['0x5b1a18', '0xc8553d'], mark: '&H00A8F0FF', y: 1180 },
  { bg: ['0x16302b', '0x4f9d69'], mark: '&H0066E0FF', y: 760 },
  { bg: ['0x3d2c5e', '0xa05195'], mark: '&H00B5FFC8', y: 1080 },
  { bg: ['0x4a3000', '0xd58936'], mark: '&H00FFE9A8', y: 860 },
  { bg: ['0x20232a', '0x6b7a8f'], mark: '&H007DB3FF', y: 1260 },
];

export interface Beat { line: string; footage: string | null; audio: string | null }
interface Timed { line: string; start: number; duration: number }

let binary: string | undefined;
function ffmpegPath(): string {
  if (binary) return binary;
  if (process.env.FFMPEG_PATH) return (binary = process.env.FFMPEG_PATH);
  try { binary = createRequire(import.meta.url)('ffmpeg-static') as string; } catch { /* optional package */ }
  if(binary&&!existsSync(binary))binary=undefined; return (binary ||= 'ffmpeg');
}

function exec(args: string[], cwd?: string, keep = 4_000_000): Promise<{ code: number; log: string }> {
  return new Promise((done, fail) => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', ...args], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    p.stderr.setEncoding('utf8').on('data', (d: string) => { log = (log + d).slice(-keep); });
    p.on('error', (e) => fail(new Error(`Could not start ffmpeg: ${e.message}. Install it or set FFMPEG_PATH.`)));
    p.on('close', (code) => done({ code: code ?? 1, log }));
  });
}
export async function ffmpeg(args: string[], cwd?: string, keep?: number): Promise<string> {
  const { code, log } = await exec(args, cwd, keep);
  if (code !== 0) throw new Error(`ffmpeg failed: ${log.trim().split('\n').slice(-3).join(' ')}`);
  return log;
}
export async function probe(file: string) {
  const { log } = await exec(['-i', file]);
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/), s = log.match(/Video:.*?(\d{2,5})x(\d{2,5})/);
  if (!d) throw new Error('That file is not a video or sound ffmpeg can read.');
  return { duration: +d[1] * 3600 + +d[2] * 60 + +d[3], width: s ? +s[1] : 0, height: s ? +s[2] : 0, hasAudio: /Audio:/.test(log) };
}

export function captions(beats: Timed[]): { text: string; start: number; end: number }[] {
  return beats.flatMap(({ line, start, duration }) => {
    const words = line.split(/\s+/).filter(Boolean), out: { text: string; start: number; end: number }[] = [];
    const chars = words.reduce((n, w) => n + w.length + 1, 0);
    const chunks = Math.ceil(words.length / 4), size = Math.ceil(words.length / chunks);
    let at = start;
    for (let i = 0; i < words.length; i += size) {
      const part = words.slice(i, i + size), len = (duration * part.reduce((n, w) => n + w.length + 1, 0)) / chars;
      out.push({ text: part.join(' '), start: at, end: at + len });
      at += len;
    }
    return out;
  });
}

/** Captions from real word times, in seconds from the start of the clip. */
export function wordCaptions(words: { text: string; start: number; end: number }[], from: number, length: number): { text: string; start: number; end: number }[] {
  const groups: { text: string; start: number; end: number }[][] = [];
  for (const w of words.filter((x) => x.start >= from && x.start < from + length)) {
    const last = groups.at(-1), before = last?.at(-1);
    if (!last || !before || last.length >= 4 || w.start - before.end > 0.6 || /[.!?]$/.test(before.text) || last.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length > 20) groups.push([w]); else last.push(w);
  }
  return groups.map((g, i) => ({ text: g.map((w) => w.text).join(' '), start: g[0].start - from, end: Math.min(length, g.at(-1)!.end - from + 0.35, (groups[i + 1]?.[0].start ?? Infinity) - from) }));
}

const stamp = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const safe = (s: string) => s.replaceAll('\\', '/').replaceAll('{', '(').replaceAll('}', ')').replace(/\s+/g, ' ');

/** An ASS subtitle file. Text is placed on a canvas of the given size. */
const script = (width: number, height: number, styles: string[], body: string[]) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
${styles.join('\n')}
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${body.join('\n')}
`;

function subtitles(lines: { text: string; start: number; end: number }[], style: number, headline?: string, total = 0, y?: number): string {
  const s = { ...STYLES[style % STYLES.length], ...(y ? { y } : {}) };
  const body = lines.map((l, i) =>
    `Dialogue: 0,${stamp(l.start)},${stamp(l.end)},Main,,0,0,0,,{\\an5\\pos(540,${s.y})\\fscx88\\fscy88\\t(0,110,\\fscx100\\fscy100)${i % 3 === 1 ? `\\c${s.mark}` : ''}}${safe(l.text)}`);
  if (headline) body.push(`Dialogue: 1,${stamp(0)},${stamp(total)},Head,,0,0,0,,{\\an8\\pos(540,230)}${safe(headline)}`);
  return script(1080, 1920, ['Style: Main,National Park ExtraBold,148,&H00FFFFFF,&H00101010,&H80000000,0,1,9,0,5,90,90,0', 'Style: Head,National Park ExtraBold,92,&H00101010,&H00FFFFFF,&H00FFFFFF,0,3,22,0,8,110,110,0'], body);
}

/** Work in a throwaway folder with plain file names, which avoids ffmpeg's path escaping rules on Windows. */
async function inScratch<T>(workDir: string, fn: (dir: string) => Promise<T>): Promise<T> {
  mkdirSync(workDir, { recursive: true });
  const dir = mkdtempSync(join(workDir, 'render-'));
  copyFileSync(FONT, join(dir, 'font.ttf'));
  try { return await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** One file per beat, each lasting as long as its voice, plus the list ffmpeg needs to join them. */
async function renderBeats(beats: Beat[], style: number, width: number, height: number, dir: string): Promise<Timed[]> {
  const bg = STYLES[style % STYLES.length].bg, timed: Timed[] = [];
  let at = 0;
  for (const [i, b] of beats.entries()) {
    const words = b.line.split(/\s+/).filter(Boolean).length;
    const duration = b.audio ? (await probe(resolve(b.audio))).duration + 0.15 : Math.max(1.4, words / WORDS_PER_SECOND);
    const picture = b.footage ? ['-stream_loop', '-1', '-i', resolve(b.footage)]
      : ['-f', 'lavfi', '-i', `gradients=s=${width}x${height}:r=30:c0=${bg[i % 2]}:c1=${bg[(i + 1) % 2]}:speed=0.02:seed=${i + 1}`];
    const sound = b.audio ? ['-i', resolve(b.audio)] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];
    await ffmpeg([...picture, ...sound, '-t', duration.toFixed(3), '-map', '0:v', '-map', '1:a',
      '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1${width===1080?',drawbox=x=80:y=260:w=880:h=7:color=white@0.22:t=fill,drawbox=x=80:y=260:w='+Math.round(880*(i+1)/beats.length)+':h=7:color=white@0.85:t=fill':''}`, '-af', 'apad', ...VIDEO, ...AUDIO, `beat${i}.mp4`], dir);
    timed.push({ line: b.line, start: at, duration: (await probe(join(dir, `beat${i}.mp4`))).duration });
    at += timed[i].duration;
  }
  writeFileSync(join(dir, 'list.txt'), timed.map((_, i) => `file beat${i}.mp4`).join('\n'));
  return timed;
}
const joinBeats = (dir: string, out: string) => ffmpeg(['-f', 'concat', '-i', 'list.txt', '-vf', 'ass=text.ass:fontsdir=.', ...VIDEO, ...AUDIO, '-movflags', '+faststart', resolve(out)], dir);

export async function renderShort(o: { beats: Beat[]; style: number; out: string; workDir: string }): Promise<void> {
  await inScratch(resolve(o.workDir), async (dir) => {
    writeFileSync(join(dir, 'text.ass'), subtitles(captions(await renderBeats(o.beats, o.style, 1080, 1920, dir)), o.style));
    await joinBeats(dir, o.out);
  });
}

const CARD_SECONDS = 3.5;
/** A wide video. Each chapter opens with a card, and lines without footage or a voice are shown as text so the screen is never empty. */
export async function renderLong(o: { chapters: { heading: string; beats: Beat[] }[]; thumbnail: string; style: number; out: string; workDir: string }): Promise<{ starts: number[]; seconds: number }> {
  return inScratch(resolve(o.workDir), async (dir) => {
    const beats = o.chapters.flatMap((c) => c.beats), timed = await renderBeats(beats, o.style, 1920, 1080, dir), mark = STYLES[o.style % STYLES.length].mark;
    let n = 0; const starts = o.chapters.map((c) => { const at = timed[n].start; n += c.beats.length; return at; });
    const cards = o.chapters.map((c, i) => `Dialogue: 1,${stamp(starts[i])},${stamp(starts[i] + CARD_SECONDS)},Card,,0,0,0,,{\\an1\\pos(110,960)\\fad(200,250)}${safe(c.heading)}`);
    const bare = captions(timed.filter((_, i) => !beats[i].footage || !beats[i].audio)).map((l) => `Dialogue: 0,${stamp(l.start)},${stamp(l.end)},Main,,0,0,0,,{\\an5\\pos(960,540)}${safe(l.text)}`);
    writeFileSync(join(dir, 'text.ass'), script(1920, 1080, ['Style: Main,National Park ExtraBold,96,&H00FFFFFF,&H00101010,&H80000000,0,1,6,0,5,160,160,0', 'Style: Card,National Park ExtraBold,76,&H00101010,&H00FFFFFF,&H00FFFFFF,0,3,18,0,1,110,110,0'], [...cards, ...bare]));
    await joinBeats(dir, o.out);

    // The still comes from a beat without the card, so no words show through behind the thumbnail text.
    const still = Math.max(0, beats.findIndex((b, i) => b.footage && timed[i].start > starts[0] + CARD_SECONDS));
    writeFileSync(join(dir, 'thumb.ass'), script(1280, 720, [`Style: T,National Park ExtraBold,170,${mark},&H00101010,&H00000000,0,1,12,0,1,60,420,50`], [`Dialogue: 0,0:00:00.00,0:00:05.00,T,,0,0,0,,${safe(o.thumbnail)}`]));
    await ffmpeg(['-ss', String(Math.min(0.5, timed[still].duration / 2)), '-i', `beat${still}.mp4`, '-frames:v', '1', '-vf', 'scale=1280:720,eq=contrast=1.12:saturation=1.3:brightness=-0.06,setpts=0,ass=thumb.ass:fontsdir=.', '-q:v', '3', '-update', '1', resolve(o.out.replace(/\.mp4$/, '.jpg'))], dir);
    const last = timed.at(-1)!;
    return { starts, seconds: last.start + last.duration };
  });
}

/** Cuts one stretch of a longer recording to vertical: whole over a blurred copy of itself, or zoomed in to fill the screen. */
export async function renderClip(o: { source: string; start: number; length: number; headline: string; framing?: string; captions?: { text: string; start: number; end: number }[]; style: number; out: string; workDir: string }): Promise<void> {
  await inScratch(resolve(o.workDir), async (dir) => {
    writeFileSync(join(dir, 'text.ass'), subtitles(o.captions ?? [], o.style, o.headline, o.length, 1430));
    await ffmpeg(['-ss', String(o.start), '-t', String(o.length), '-i', resolve(o.source), '-filter_complex',
      o.framing === 'Zoomed in' ? '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,ass=text.ass:fontsdir=.[v]'
        : '[0:v]split[a][b];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=12,scale=1080:1920[bg];' +
          '[b]scale=1080:1500:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,ass=text.ass:fontsdir=.[v]',
      '-map', '[v]', '-map', '0:a?', ...VIDEO, ...AUDIO, '-movflags', '+faststart', resolve(o.out)], dir);
  });
}

/** Loudness once per second, in decibels. */
export async function loudness(file: string): Promise<number[]> {
  const log = await ffmpeg(['-i', resolve(file), '-vn', '-af', 'aresample=8000,asetnsamples=8000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-'], undefined, 60_000_000); // about 100 bytes a second, and streams can run past 24 hours
  return [...log.matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map((m) => (m[1] === '-inf' ? -90 : Number(m[1])));
}

/** Start second of the liveliest stretch that doesn't overlap one already used. */
export function pickWindow(levels: number[], length: number, used: number[]): number | null {
  let best: number | null = null, bestLevel = -Infinity;
  for (let s = 0; s + length <= levels.length; s++) {
    if (used.some((u) => Math.abs(u - s) < length)) continue;
    const level = levels.slice(s, s + length).reduce((a, b) => a + b, 0) / length;
    if (level > bestLevel) { bestLevel = level; best = s; }
  }
  return best;
}

/** Original block-world gag for offline preview. No third-party game graphics, dialogue or music. */
async function originalScene(dir:string,seconds:number){
  const boxes=[
    'drawbox=x=0:y=350:w=540:h=610:color=0x456253:t=fill',
    'drawbox=x=0:y=660:w=540:h=300:color=0x29433C:t=fill',
    'drawbox=x=105:y=360:w=330:h=600:color=0x82929B:t=fill',
    'drawbox=x=105:y=360:w=8:h=600:color=0xC5D6D9:t=fill',
    'drawbox=x=427:y=360:w=8:h=600:color=0xC5D6D9:t=fill',
    ...Array.from({length:5},(_,i)=>'drawbox=x=262:y='+String(410+i*105)+':w=16:h=52:color=0xD6E6DF:t=fill'),
    'drawbox=x=20:y=210:w=100:h=180:color=0x536F8A:t=fill',
    'drawbox=x=420:y=180:w=99:h=211:color=0x746B88:t=fill',
    'drawbox=x=20:y=210:w=100:h=12:color=0xB6CFD7:t=fill',
    'drawbox=x=420:y=180:w=99:h=12:color=0xD6B9DD:t=fill',
    ...Array.from({length:3},(_,i)=>'drawbox=x=34:y='+String(238+45*i)+':w=72:h=21:color=0xC5E5FA:t=fill'),
    ...Array.from({length:3},(_,i)=>'drawbox=x=435:y='+String(210+45*i)+':w=67:h=21:color=0xFFE0B1:t=fill'),
    'drawbox=x=184:y=334:w=172:h=22:color=0x66E5AD:t=fill',
    'drawbox=x=184:y=356:w=15:h=145:color=0x3D9D80:t=fill',
    'drawbox=x=341:y=356:w=15:h=145:color=0x3D9D80:t=fill',
    'drawbox=x=200:y=483:w=140:h=24:color=0x75EFB6:t=fill',
    "drawbox=x=184:y=334:w=172:h=22:color=0xFF596B:t=fill:enable='gte(t,7)'",
    "drawbox=x=200:y=483:w=140:h=24:color=0xFF596B:t=fill:enable='gte(t,7)'",
  ];
  const avatar='format=rgba,drawbox=x=25:y=2:w=42:h=42:color=0xFFD8B2:t=fill,drawbox=x=15:y=44:w=62:h=50:color=0x50B9FF:t=fill,drawbox=x=0:y=48:w=14:h=43:color=0xFFD8B2:t=fill,drawbox=x=78:y=48:w=14:h=43:color=0xFFD8B2:t=fill,drawbox=x=20:y=94:w=23:h=39:color=0x243D60:t=fill,drawbox=x=49:y=94:w=23:h=39:color=0x243D60:t=fill,drawbox=x=25:y=2:w=42:h=10:color=0x6B4638:t=fill,drawbox=x=35:y=19:w=5:h=7:color=0x213044:t=fill,drawbox=x=53:y=19:w=5:h=7:color=0x213044:t=fill,drawbox=x=43:y=30:w=7:h=3:color=0xB37765:t=fill,colorkey=0xFF00FF:0.12:0.0';
  const sound="aevalsrc='0.11*sin(2*PI*440*t)*lt(mod(t,0.5),0.10)+0.21*sin(2*PI*180*t)*between(t,7,7.23)+0.15*sin(2*PI*660*t)*between(t,10,10.18)':s=44100";
  await ffmpeg(['-f','lavfi','-i','color=c=0xB8D7E8:s=540x960:r=30','-f','lavfi','-i','color=c=0xFF00FF:s=92x136:r=30,format=rgba','-f','lavfi','-i',sound,
    '-filter_complex',`[0:v]${boxes.join(',')}[world];[1:v]${avatar}[avatar];[world][avatar]overlay=x='224+5*sin(t*9)':y='if(lt(t,7),760-50*t,if(lt(t,7.35),410,760))-4*abs(sin(t*12))':shortest=1,setsar=1[v]`,
    '-map','[v]','-map','2:a','-t',String(seconds),...VIDEO,...AUDIO,'original.mp4'],dir);
}
export async function renderFormat(o:{source?:string;start:number;length:number;hook:string;payoff:string;mute:boolean;out:string;workDir:string}){
 await inScratch(resolve(o.workDir),async dir=>{
   const duration=o.source?o.length:12;
   if(!o.source)await originalScene(dir,duration);
   const source=o.source?resolve(o.source):join(dir,'original.mp4'),info=await probe(source);
   const middle=duration*(o.source?.length?0.65:7/12);
   const body=[
     `Dialogue: 0,${stamp(0)},${stamp(middle)},Top,,0,0,0,,{\\an8\\pos(540,175)}${safe(o.hook)}`,
     `Dialogue: 1,${stamp(middle)},${stamp(duration)},Punch,,0,0,0,,{\\an8\\pos(540,175)\\fscx92\\fscy92\\t(0,150,\\fscx100\\fscy100)}${safe(o.payoff)}`,
   ];
   writeFileSync(join(dir,'format.ass'),script(1080,1920,[
      'Style: Top,National Park ExtraBold,98,&H00FFFFFF,&H00131C28,&H00131C28,0,1,7,0,8,90,90,0',
      'Style: Punch,National Park ExtraBold,105,&H0069E8FF,&H00131C28,&H00131C28,0,1,8,0,8,90,90,0',
   ],body).replace('WrapStyle: 0','WrapStyle: 0'));
   const sound=o.mute||!info.hasAudio;
   // Original synthetic click bed when there is no licensed source audio.
   const inputs=sound?['-f','lavfi','-i','aevalsrc=0.08*sin(2*PI*440*t)*lt(mod(t\\,0.5)\\,0.08):s=44100']:[];
   await ffmpeg(['-ss',String(o.source?o.start:0),'-i',source,...inputs,'-t',String(duration),'-filter_complex',
    '[0:v]split[a][b];[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,gblur=sigma=12,scale=1080:1920[bg];[b]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,ass=format.ass:fontsdir=.[v]',
    '-map','[v]','-map',sound?'1:a':'0:a',...VIDEO,...AUDIO,'-movflags','+faststart',resolve(o.out)],dir);
 });
}
