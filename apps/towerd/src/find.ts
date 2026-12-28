// Finding a word in what's been said on a floor (GET /find/<story>?q=...): the comments that have every word that was
// typed, in the order they were written, each with a few words from round the first of them. Pure: the caller knows whose
// comments these are, and which of them may be shown.

/** as many as are sent; and how much of a comment (letters) goes with each */
export const MOST = 40;
const ROUND = 96;

export interface Said { id: number; text: string; low: string }
export const said = (id: number, text: string): Said => { const t = text.replace(/\s+/g, ' ').trim(); return { id, text: t, low: t.toLowerCase() }; };

/** what was typed, as words to look for (at most six: a page of them would be a page of looking) */
export const wordsOf = (q: string) => [...new Set(q.toLowerCase().slice(0, 60).split(/\s+/).filter(Boolean))].slice(0, 6);

export function find(list: readonly Said[], q: string): { hits: [number, string][]; all: number } {
  const words = wordsOf(q), hits: [number, string][] = [];
  let all = 0;
  if (words.join('').length < 2) return { hits, all };
  for (const c of list) {
    if (!words.every((w) => c.low.includes(w))) continue;
    if (++all > MOST) continue;
    hits.push([c.id, round(c.text, Math.min(...words.map((w) => c.low.indexOf(w))))]);
  }
  return { hits, all };
}

/** the words round letter `at` of a comment, cut between words */
function round(text: string, at: number) {
  if (text.length <= ROUND) return text;
  let a = Math.max(0, Math.min(at - 28, text.length - ROUND)), b = Math.min(text.length, a + ROUND);
  if (a > 0) { const s = text.indexOf(' ', a); if (s >= 0 && s < at) a = s + 1; }
  if (b < text.length) { const s = text.lastIndexOf(' ', b); if (s > at + 12) b = s; }
  return `${a > 0 ? '…' : ''}${text.slice(a, b)}${b < text.length ? '…' : ''}`;
}
