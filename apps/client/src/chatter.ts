// The hall's other tables. While one voice is being heard, people elsewhere go on talking among themselves: you never
// make out a word of it (it's the murmur: hallsound.ts), you see it. Someone has the word, their hands going, and the rest
// of their table turned to them; then someone else does. Only people who are in the room at the floor's moment, only at
// tables somebody wrote at not long ago. Numbers only, no three.js: audience.ts draws it.

export interface Chat {
  /** who has the word (an index into the floor's people; -1: nobody), and who had it before them */
  who: number; before: number;
  /** when they began and when they're done (scene clock, s), and when the next one starts */
  since: number; until: number; next: number;
  /** the table has turned to the voice the floor is hearing (or back to its own talk), and when */
  listen: boolean; turned: number;
}
export const silence = (): Chat => ({ who: -1, before: -1, since: -100, until: -100, next: -100, listen: false, turned: -100 });

/** a voice trails off over this long (s): whoever is cut short gets this much */
export const TRAIL = 0.3;

/**
 * A table's conversation moved on to `now`. `people`: whose places are at this table; `can`: which of them could speak
 * (in the room, not called away); `talking`: is it in conversation at all; `listen`: is it hearing the floor's voice
 * instead. True if there's something new to draw.
 */
export function chat(c: Chat, now: number, people: readonly number[], can: (i: number) => boolean, talking: boolean, listen: boolean, rnd: () => number = Math.random): boolean {
  let changed = false;
  if (listen !== c.listen) { c.listen = listen; c.turned = now; changed = true; }
  const on = talking && !listen;
  if (c.who >= 0 && c.until > now + TRAIL && (!on || !can(c.who))) { c.until = now + TRAIL; c.next = c.until; changed = true; }
  if (now < c.next) return changed;
  const here = on ? people.filter(can) : [];
  if (here.length < 2) {                                 // nobody to talk to: look again in a while
    c.next = now + (on ? 1 : 0.25);
    if (c.who < 0) return changed;
    c.before = c.who; c.who = -1; c.since = now;
    return true;
  }
  // an answer comes from whoever was being answered, more often than not; otherwise from anyone else here
  let who = c.before >= 0 && c.before !== c.who && here.includes(c.before) && rnd() < 0.55 ? c.before : here[Math.floor(rnd() * here.length)];
  if (who === c.who) who = here[(here.indexOf(who) + 1) % here.length];
  if (c.who >= 0) c.before = c.who;
  c.who = who; c.since = now;
  c.until = now + 1.3 + rnd() * rnd() * 5.5;
  c.next = c.until + rnd() * rnd() * 1.1;
  return true;
}
