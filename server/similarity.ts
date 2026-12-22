/** Stops the channels from posting copies of each other, which YouTube's spam policy treats as a channel network. */

function shingles(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + 1 < words.length; i++) out.add(`${words[i]} ${words[i + 1]}`);
  return out;
}

/** Share of two-word phrases the texts have in common, from 0 to 1. */
export function similarity(a: string, b: string): number {
  const x = shingles(a), y = shingles(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const s of x) if (y.has(s)) shared++;
  return shared / (x.size + y.size - shared);
}

export const SIMILARITY_LIMIT = 0.3;

export function tooSimilar<T extends { text: string }>(script: string, others: T[], limit = SIMILARITY_LIMIT): (T & { score: number }) | null {
  let worst: (T & { score: number }) | null = null;
  for (const o of others) {
    const score = similarity(script, o.text);
    if (score >= limit && score > (worst?.score ?? 0)) worst = { ...o, score };
  }
  return worst;
}

const FILLER = new Set('the and but for with from not just can cannot will would does did have has had once when while then than there here even only back into out how what why which who all any each every more most some such very also this that these those your you they them their its are was were been because without about still again'.split(' '));
const meaning = (line: string) => new Set((line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !FILLER.has(w)).map((w) => w.replace(/(ing|ed|ly|es|s)$/, '')));
/** Positions of lines that mostly restate one said before. Small models circle back to the same point, and viewers leave. */
export function echoes(lines: string[], said: string[]): number[] {
  const before = said.map(meaning), out: number[] = [];
  lines.forEach((line, i) => {
    const words = meaning(line);
    if (words.size >= 3 && before.some((b) => { const shared = [...words].filter((w) => b.has(w)).length; return shared >= 3 && shared / Math.min(words.size, b.size) >= 0.5; })) out.push(i);
    else before.push(words);
  });
  return out;
}
