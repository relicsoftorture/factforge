import type { Word } from './moments.ts';

/* A speech model takes about 30 seconds at a time. Its own way of joining longer sound repeated words in testing, so the cutting and joining happens here. */

const PIECE = 28, STEP = 24, EDGE = (PIECE - STEP) / 2;

export function pieces(seconds: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; ; from += STEP) {
    out.push({ from, to: Math.min(seconds, from + PIECE) });
    if (from + PIECE >= seconds) return out;
  }
}
/** Neighbouring pieces overlap. Each word is taken from the piece where it sits further from the edge. */
export function stitch(cut: { from: number; to: number }[], heard: Word[][]): Word[] {
  return cut.flatMap((p, i) => {
    const lo = i ? p.from + EDGE : 0, hi = i < cut.length - 1 ? cut[i + 1].from + EDGE : Infinity;
    return heard[i].map((w) => ({ text: w.text, start: w.start + p.from, end: w.end + p.from })).filter((w) => w.start >= lo && w.start < hi);
  });
}
/** Drops sound labels, empty words and the loops these models fall into over music. */
export function tidyWords(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const w of words) {
    const text = w.text.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || /^[[(].*[\])]$/.test(text)) continue;
    if (out.length >= 4 && out.slice(-4).every((x) => x.text.toLowerCase() === text.toLowerCase())) continue;
    out.push({ ...w, text });
  }
  return out;
}
