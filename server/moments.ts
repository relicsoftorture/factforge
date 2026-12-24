/** Finds the moments worth clipping in a long stream. Everything here is plain arithmetic, so it can be tested without a video. */

export type Signal = 'marked' | 'clips' | 'comments' | 'chapters' | 'loud' | 'scene';
export interface Hit { start: number; end: number; weight: number; signal: Signal; note: string }
export interface Found { start: number; peak: number; end: number; score: number; signals: Signal[]; note: string }
export interface Word { text: string; start: number; end: number }

const MIN_CLIP = 15, MAX_CLIP = 59, SHORTEST_CUT = 8;

/** "1:02:33 he wins" or "12:45 - the bet". The note is the rest of that line. */
export function parseTimestamps(text: string): { at: number; note: string }[] {
  return text.slice(0, 20_000).split('\n').flatMap((line) =>
    [...line.matchAll(/(?<![\d:.,-])(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?![\d:])/g)].filter((m) => !m[1] || Number(m[2]) < 60).map((m) => ({
      at: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]),
      note: line.replace(m[0], '').replace(/^[\s\-–—:|•*.)\]]+/, '').trim().slice(0, 140),
    })));
}
export function fromComments(comments: { text: string; likes: number }[], seconds: number): Hit[] {
  return comments.flatMap((c) => {
    const times = parseTimestamps(c.text).filter((t) => t.at < seconds).slice(0, 60);
    const weight = (1 + Math.log2(1 + c.likes)) / (times.length > 5 ? 2 : 1);
    return times.map((t) => ({ start: t.at, end: Math.min(seconds, t.at + 30), weight, signal: 'comments' as const, note: t.note }));
  });
}
export function fromChapters(description: string, seconds: number): Hit[] {
  const times = parseTimestamps(description).filter((t) => t.at > 0 && t.at < seconds);
  return times.map((t) => ({ start: t.at, end: Math.min(seconds, t.at + 30), weight: 0.6, signal: 'chapters', note: t.note }));
}
export function fromClips(clips: { offset: number; seconds: number; views: number; title: string }[], seconds: number): Hit[] {
  return clips.filter((c) => c.offset < seconds).map((c) => ({ start: c.offset, end: Math.min(seconds, c.offset + c.seconds), weight: 1 + Math.log2(1 + c.views) / 1.5, signal: 'clips', note: c.title.slice(0, 140) }));
}
/** People press the button just after the moment happens. */
export const fromMark = (at: number, note: string): Hit => ({ start: Math.max(0, at - 25), end: at + 5, weight: 20, signal: 'marked', note: note.slice(0, 140) });

/** Sudden noise compared with the ten minutes around it, so a loud game doesn't hide a quiet stream's best reaction. */
export function fromLoudness(levels: number[]): Hit[] {
  const BLOCK = 600, normal: number[] = [];
  for (let i = 0; i < levels.length; i += BLOCK) { const s = levels.slice(i, i + BLOCK).sort((a, b) => a - b); normal.push(s[s.length >> 1]); }
  const out: Hit[] = [];
  for (let i = 0; i < levels.length; i++) {
    const over = levels[i] - normal[Math.floor(i / BLOCK)];
    if (over < 6 || levels[i] < -60) continue;
    let peak = i;
    for (let j = i; j < Math.min(levels.length, i + 20); j++) if (levels[j] > levels[peak]) peak = j;
    const strongest = levels[peak] - normal[Math.floor(peak / BLOCK)];
    out.push({ start: Math.max(0, peak - 12), end: Math.min(levels.length, peak + 15), weight: Math.min(4, strongest / 5), signal: 'loud', note: '' });
    i = peak + 30;
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 200);
}

/** Builds each moment around its strongest hit, lets overlapping hits add to it, and never lets two moments overlap. */
export function detect(hits: Hit[], seconds: number, max: number): Found[] {
  const sorted = [...hits].sort((a, b) => a.start - b.start);
  const near = (h: Hit) => sorted.filter((o) => o.start < h.end + 10 && o.end > h.start - 10);
  const strength = (group: Hit[]) => {
    // Repeats of one signal add less and less; different signals agreeing add in full.
    const by = new Map<Signal, number[]>();
    for (const g of group) by.set(g.signal, [...(by.get(g.signal) ?? []), g.weight]);
    return [...by.values()].reduce((n, w) => n + w.sort((a, b) => b - a).reduce((s, x, i) => s + x / (i + 1) ** 1.3, 0), 0);
  };
  const ranked = sorted.map((h) => { const group = near(h); return { h, group, score: strength(group) }; }).sort((a, b) => b.score - a.score || b.h.weight - a.h.weight);
  const out: Found[] = [];
  for (const { h, group, score } of ranked) {
    if (out.length >= max) break;
    const lead = [...group].sort((a, b) => b.weight - a.weight)[0];
    let start = lead.start - 3, end = Math.max(lead.end, start + MIN_CLIP);
    for (const g of group) { if (g.start - 3 < start && end - g.start + 3 <= MAX_CLIP) start = g.start - 3; if (g.end > end && g.end - start <= MAX_CLIP) end = g.end; }
    start = Math.max(0, start); end = Math.min(seconds, Math.max(end, start + MIN_CLIP)); start = Math.max(0, Math.min(start, end - MIN_CLIP));
    if (end - start < MIN_CLIP || out.some((o) => o.start < end && o.end > start)) continue;
    out.push({ start, peak: Math.min(end, Math.max(start, h.start)), end, score: Math.round(score * 10) / 10, signals: [...new Set(group.map((g) => g.signal))], note: group.filter((g) => g.note).sort((a, b) => b.weight - a.weight)[0]?.note ?? '' });
  }
  return out;
}

/** Accept a suggested cut only if it is a sensible length and inside what was actually listened to. */
export function trim(cut: { start: number; end: number }, found: Found, window: { from: number; to: number }): { start: number; end: number } {
  const length = cut.end - cut.start;
  return cut.start >= window.from && cut.end <= window.to && length >= SHORTEST_CUT && length <= MAX_CLIP ? { start: cut.start, end: cut.end } : { start: found.start, end: found.end };
}

export function transcriptLines(words: Word[]): string[] {
  const lines: Word[][] = [];
  for (const w of words) {
    const last = lines.at(-1), before = last?.at(-1);
    if (!last || !before || w.start - before.end > 0.8 || last.length >= 14 || /[.!?]$/.test(before.text)) lines.push([w]); else last.push(w);
  }
  return lines.map((l) => `[${Math.round(l[0].start)}] ${l.map((w) => w.text).join(' ')}`);
}
