// A finger presses a button by leaving it. Safari on a phone looks, after a tap, whether anything else that can be pressed has come
// into view meanwhile; if so it takes the finger for a mouse passing over, and no click comes: here signs and names come and
// go all the time. Nor does one for a quick tap while the phone is busy, as it is when the door opens. And no browser has a click
// for a second finger: with a thumb on the walking stick, nothing could be pressed.
// (Links, the boxes to write in, and what opens Hacker News, the sheet you answer in and the notes, keep the browser's own click)
const PRESSED = 'button:not(#reply *), #map, #focus, #subs .who';
export function fingersPress(page: Document = document) {
  page.addEventListener('touchstart', (e) => {
    for (const { identifier, clientX, clientY, target } of e.changedTouches) {
      const on = (target as Element).closest<HTMLElement>(`a, ${PRESSED}`), alone = e.touches.length < 2, lifted = new AbortController(); if (!on || on.matches('a')) continue;
      const up = (e: TouchEvent) => {
        const t = [...e.changedTouches].find((t) => t.identifier === identifier); if (!t) return;
        lifted.abort();
        // (a drag, or a scroll; or a finger by itself that the browser has already taken for its own: its click will come)
        if (e.type === 'touchcancel' || Math.hypot(t.clientX - clientX, t.clientY - clientY) > 15 || (alone && !e.cancelable)) return;
        if (e.cancelable) e.preventDefault();             // (or its click, where it does come, would be a second)
        if (!(on as HTMLButtonElement).disabled) on.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY }));
      };
      // (heard from what the finger came down on: a sign is written again when somebody speaks, and the page hears nothing of a
      // finger leaving words that aren't on it any more)
      for (const k of ['touchend', 'touchcancel'] as const) (target as HTMLElement).addEventListener(k, up, { passive: false, signal: lifted.signal });
    }
  }, { capture: true, passive: true });
  // (an iPhone settles as a finger comes down whether its click can be held back when it goes: only if somebody is listening by then)
  page.addEventListener('touchend', () => {}, { passive: false });
}
