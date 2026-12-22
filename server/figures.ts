/** Finds figures in a script that the looked-up facts don't contain. Small models invent statistics however firmly they are told not to. */

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const VALUE = new Map<string, number>([...UNITS.map((w, i) => [w, i] as const), ...TENS.map((w, i) => [w, 20 + i * 10] as const)]);
const SCALE = new Map([['hundred', 100], ['thousand', 1e3], ['million', 1e6], ['billion', 1e9], ['trillion', 1e12]]);
const WORD = [...VALUE.keys(), ...SCALE.keys()].sort((a, b) => b.length - a.length).join('|');
const NUMBER = String.raw`(?:\d[\d,]*(?:\.\d+)?(?:\s(?:hundred|thousand|million|billion|trillion)\b)?|\b(?:(?:${WORD})(?:[\s-]and[\s-]a[\s-]half)?(?:[\s-](?:and[\s-])?(?=(?:${WORD})\b)|\b))+)`;
const CLAIM = new RegExp(`(${NUMBER})(?:(\\s?%|\\spercent\\b|\\sper cent\\b|\\stimes\\b)|\\s(?:out of|in)(?:\\severy)?\\s(${NUMBER})(?!\\s?(?:%|percent)))?`, 'gi');
const SMALL = 12;

function valueOf(text: string): number {
  let total = 0, part = 0;
  for (const w of text.toLowerCase().replace(/,(?=\d)/g, '').split(/[\s-]+/)) {
    if (/^\d/.test(w)) part += Number(w);
    else if (w === 'half') part += 0.5;
    else if (VALUE.has(w)) part += VALUE.get(w)!;
    else if (w === 'hundred') part = (part || 1) * 100;
    else if (SCALE.has(w)) { total += (part || 1) * SCALE.get(w)!; part = 0; }
  }
  return Math.round((total + part) * 1e6) / 1e6;
}
const ALL = new RegExp(NUMBER, 'gi');

/** Counts up to twelve are everyday language ("two reasons"), unless they are a share or a multiple. */
export function unsupported(text: string, known: string): string[] {
  const facts = new Set([...known.matchAll(ALL)].map((m) => valueOf(m[0]))), out: string[] = [];
  for (const m of text.matchAll(CLAIM)) {
    const figures = [valueOf(m[1]), ...(m[3] ? [valueOf(m[3])] : [])], claim = Boolean(m[2] || m[3]) || figures[0] > SMALL;
    if (claim && figures.some((f) => !facts.has(f))) out.push(m[0].trim().toLowerCase());
  }
  return [...new Set(out)];
}
