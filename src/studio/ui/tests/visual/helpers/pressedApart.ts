import type { CDPSession, Page } from '@playwright/test';

// A double press is told by when its presses were made (#5027). A test that waits after the first press counts from when the page had handled it, which on a slow
// runner is over the double-press interval (#5031): a finger or a pedal does not wait for the page. So each press carries its own time.
export type Press = (cdp: CDPSession, at: number) => Promise<void>;
export const key =
  (name: 'Space' | 'Enter'): Press =>
  async (cdp, at) => {
    const shared = { code: name, key: name === 'Space' ? ' ' : 'Enter', windowsVirtualKeyCode: name === 'Space' ? 32 : 13 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...shared, text: name === 'Space' ? ' ' : '\r', timestamp: at / 1000 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...shared, timestamp: (at + 10) / 1000 });
  };
export const tap =
  (x: number, y: number): Press =>
  async (cdp, at) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: at / 1000 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: (at + 10) / 1000 });
  };
/** Makes `count` presses `gap` ms apart by their own event times, however long the page takes over each. */
export async function pressedApart(page: Page, press: Press, gap: number, count = 2): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const first = Date.now();
  for (let i = 0; i < count; i += 1) {
    const at = first + i * gap;
    // Never sent before the time it says it was made.
    await new Promise((done) => setTimeout(done, Math.max(0, at + 20 - Date.now())));
    await press(cdp, at);
  }
  await cdp.detach();
}
