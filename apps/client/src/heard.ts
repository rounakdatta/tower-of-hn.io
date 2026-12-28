// Who you've heard, and on which floors (kept in this browser). Everybody has one voice wherever they speak, and a good many
// speak on more than one floor: the second time you come across somebody you've heard before, the caption says where that was.
//
// Pure, but for the store it's given.

/** names kept, the latest heard; and floors kept for each */
const NAMES = 1500, FLOORS = 4, KEY = 'tohn-heard';

export class Heard {
  private by = new Map<string, number[]>();
  private store: Pick<Storage, 'getItem' | 'setItem'> | null;
  constructor(store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.store = store;
    try { for (const [name, ...floors] of JSON.parse(store?.getItem(KEY) ?? '[]') as [string, ...number[]][]) this.by.set(name, floors); } catch { /* nothing we wrote: start again */ }
  }
  /** `name` is heard on floor `story`. The first time there: the floor you heard them on last, if you ever did (0: a stranger,
   *  or you've heard them here before). */
  hear(name: string, story: number): number {
    const had = this.by.get(name) ?? [];
    if (!name || had.includes(story)) return 0;
    this.by.delete(name);                                  // (the latest heard goes last)
    this.by.set(name, [story, ...had].slice(0, FLOORS));
    if (this.by.size > NAMES) this.by.delete(this.by.keys().next().value!);
    try { this.store?.setItem(KEY, JSON.stringify([...this.by].map(([n, f]) => [n, ...f]))); } catch { /* full, or a private window: for this visit, then */ }
    return had[0] ?? 0;
  }
}
