import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect, fromClips, fromComments, fromLoudness, parseTimestamps, transcriptLines, trim } from '../server/moments.ts';
import { parseLink } from '../server/finder.ts';

test('timestamps are read in every common form, with their notes', () => {
  assert.deepEqual(parseTimestamps('1:02:33 he finally wins\n12:45 - the chair breaks'), [{ at: 3753, note: 'he finally wins' }, { at: 765, note: 'the chair breaks' }]);
  assert.deepEqual(parseTimestamps('best part 3:07 lol').map((t) => t.at), [187]);
  assert.deepEqual(parseTimestamps('score was 10:75, room 1:2:3:4, 2026-12-22'), []);
});
test('comments with more likes count for more, and a time past the end is ignored', () => {
  const hits = fromComments([{ text: '10:00 insane', likes: 500 }, { text: '20:00 nice', likes: 0 }, { text: '99:00:00 fake', likes: 9 }], 7200);
  assert.deepEqual(hits.map((h) => h.start), [600, 1200]); assert.ok(hits[0].weight > hits[1].weight);
});
test('signals that agree beat a single louder one, and moments never overlap', () => {
  const hits = [...fromComments([{ text: '10:05 WHAT', likes: 40 }, { text: '10:10 this', likes: 12 }], 7200), ...fromClips([{ offset: 600, seconds: 30, views: 9000, title: 'he said it' }, { offset: 3000, seconds: 30, views: 12000, title: 'other' }], 7200)];
  const m = detect(hits, 7200, 10);
  assert.equal(m.length, 2);
  assert.ok(m[0].start <= 605 && m[0].end >= 625, JSON.stringify(m[0])); assert.deepEqual([...m[0].signals].sort(), ['clips', 'comments']); assert.ok(m[0].score > m[1].score);
  const many = detect(Array.from({ length: 300 }, (_, i) => ({ start: i * 11, end: i * 11 + 30, weight: 1 + (i % 7), signal: 'loud' as const, note: '' })), 3600, 50).sort((a, b) => a.start - b.start);
  for (let i = 1; i < many.length; i++) assert.ok(many[i].start >= many[i - 1].end);
  assert.ok(many.every((x) => x.end - x.start >= 15 && x.end - x.start <= 59 && x.start >= 0 && x.end <= 3600));
});
test('a shout stands out against its own part of the stream, not the loudest scene', () => {
  const levels = [...Array(1200).fill(-45), ...Array(1200).fill(-15)]; for (let i = 500; i < 505; i++) levels[i] = -20;
  const hits = fromLoudness(levels);
  assert.ok(hits.some((h) => h.start <= 500 && h.end >= 505)); assert.ok(!hits.some((h) => h.start > 1260));
});
test('a day-long stream is handled quickly', () => {
  const levels = Array.from({ length: 86_400 }, (_, i) => -40 + (i % 997 === 0 ? 25 : (i * 7) % 5)), t = performance.now();
  assert.ok(detect(fromLoudness(levels), 86_400, 30).length === 30); assert.ok(performance.now() - t < 2000);
});
test("Claude's cut is kept only when it makes sense", () => {
  const found = { start: 100, peak: 110, end: 130, score: 1, signals: [], note: '' }, window = { from: 80, to: 180 };
  assert.deepEqual(trim({ start: 95, end: 140 }, found, window), { start: 95, end: 140 });
  assert.deepEqual(trim({ start: 95, end: 99 }, found, window), { start: 100, end: 130 });
  assert.deepEqual(trim({ start: 10, end: 175 }, found, window), { start: 100, end: 130 });
  assert.deepEqual(trim({ start: NaN, end: 1e9 }, found, window), { start: 100, end: 130 });
});
test('transcript lines break at pauses and carry their time', () => {
  const w = (text: string, start: number) => ({ text, start, end: start + 0.3 });
  assert.deepEqual(transcriptLines([w('No', 10), w('way.', 10.4), w('Chat', 14), w('look', 14.4)]), ['[10] No way.', '[14] Chat look']);
});
test('links to streamers and streams are understood, and other sites are refused', () => {
  assert.deepEqual(parseLink('https://www.youtube.com/@SomeStreamer/videos'), { kind: 'youtube', type: 'channel', ref: '@SomeStreamer' });
  assert.deepEqual(parseLink('@SomeStreamer'), { kind: 'youtube', type: 'channel', ref: '@SomeStreamer' });
  assert.deepEqual(parseLink('youtube.com/channel/UCabcdefghijklmnopqrstuv'), { kind: 'youtube', type: 'channel', ref: 'UCabcdefghijklmnopqrstuv' });
  for (const u of ['https://youtu.be/dQw4w9WgXcQ?t=3', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3s', 'https://www.youtube.com/live/dQw4w9WgXcQ']) assert.deepEqual(parseLink(u), { kind: 'youtube', type: 'video', ref: 'dQw4w9WgXcQ' });
  assert.deepEqual(parseLink('https://www.twitch.tv/somebody'), { kind: 'twitch', type: 'channel', ref: 'somebody' });
  assert.deepEqual(parseLink('https://www.twitch.tv/videos/2345678901?t=1h'), { kind: 'twitch', type: 'video', ref: '2345678901' });
  for (const bad of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.example/@x', 'hello there', 'https://www.twitch.tv/']) assert.throws(() => parseLink(bad), /YouTube or Twitch/);
});
