import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderShort, renderClip, probe, pickWindow, captions, ffmpeg, loudness, wordCaptions } from '../server/render.ts';

const dir = mkdtempSync(join(tmpdir(), 'mc-'));

test('captions break into short chunks that fill the line exactly', () => {
  const c = captions([{ line: 'One two three four five six seven', start: 1, duration: 2 }]);
  assert.equal(c.map((x) => x.text).join(' '), 'One two three four five six seven');
  assert.ok(c.every((x) => x.text.split(' ').length <= 4));
  assert.equal(c[0].start, 1);
  assert.ok(Math.abs(c.at(-1)!.end - 3) < 1e-9);
});
test('the loudest unused stretch of a long recording is chosen', () => {
  const levels = [...Array(60).fill(-40), ...Array(30).fill(-10), ...Array(60).fill(-40), ...Array(30).fill(-20), ...Array(20).fill(-40)];
  const first = pickWindow(levels, 30, [])!;
  assert.equal(first, 60);
  assert.equal(pickWindow(levels, 30, [first]), 150);
  assert.equal(pickWindow([-10, -10], 30, []), null);
});
test('renders a real vertical MP4 with sound even without any media keys', { timeout: 180_000 }, async () => {
  const out = join(dir, 'short.mp4');
  await renderShort({ beats: [{ line: "It's 100% real: cold\\hot {test}, right?", footage: null, audio: null }, { line: 'Second beat here', footage: null, audio: null }], style: 1, out, workDir: dir });
  const p = await probe(out);
  assert.equal(p.width, 1080); assert.equal(p.height, 1920); assert.equal(p.hasAudio, true);
  assert.ok(p.duration > 3 && p.duration < 12, String(p.duration));
});
test('cuts a wide recording into a vertical clip with a headline', { timeout: 180_000 }, async () => {
  const src = join(dir, 'wide.mp4'), out = join(dir, 'clip.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=12', '-f', 'lavfi', '-i', 'sine=duration=12', '-shortest', '-pix_fmt', 'yuv420p', src]);
  await renderClip({ source: src, start: 2, length: 6, headline: 'Wait for the ending', style: 0, out, workDir: dir });
  const p = await probe(out);
  assert.equal(p.width, 1080); assert.equal(p.height, 1920); assert.ok(Math.abs(p.duration - 6) < 0.3);
  assert.ok(existsSync(out));
});

test('spoken captions follow the real words and never overlap', () => {
  const w = (text: string, start: number) => ({ text, start, end: start + 0.25 });
  const c = wordCaptions([w('before', 98), w('No', 100), w('way', 100.3), w('he', 100.6), w('did', 100.9), w('that!', 101.2), w('Chat', 104), w('after', 131)], 100, 30);
  assert.deepEqual(c.map((x) => x.text), ['No way he did', 'that!', 'Chat']);
  assert.ok(c[0].start === 0 && c.every((x, i) => x.end <= (c[i + 1]?.start ?? 30)));
});
test('a clip with spoken captions renders in both framings', { timeout: 180_000 }, async () => {
  const src = join(dir, 'wide2.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=12', '-f', 'lavfi', '-i', 'sine=duration=12', '-pix_fmt', 'yuv420p', src]);
  await Promise.all(['Whole picture', 'Zoomed in'].map(async (framing) => {
    const out = join(dir, `${framing}.mp4`);
    await renderClip({ source: src, start: 2, length: 5, headline: 'He said it', framing, captions: [{ text: 'No way', start: 0.5, end: 2 }], style: 2, out, workDir: dir });
    const p = await probe(out); assert.equal(p.height, 1920); assert.ok(Math.abs(p.duration - 5) < 0.3);
  }));
});
test('loudness is measured for every second', { timeout: 60_000 }, async () => {
  const src = join(dir, 'tone.mp3'); await ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=40', src]);
  assert.ok(Math.abs((await loudness(src)).length - 40) <= 1);
});
