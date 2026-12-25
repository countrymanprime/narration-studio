// #4469, #3930: `goToPage` called straight after `load` reaches the page even when the app has not drawn its shell yet, as on a loaded runner. Below `md` the
// navigation is behind a button, and a driver that looked for the button at that moment took the window for a wide one and waited for a rail until the timeout.
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';

for (const width of [700, 1100]) {
  test(`the drivers wait for the shell before choosing how to navigate, at ${width}`, async ({ page }) => {
    // Holds React's scheduler (it runs on MessagePort messages) until released, so the first render has not happened when the driver starts.
    await page.addInitScript(() => {
      const post = MessagePort.prototype.postMessage;
      const held: Array<() => void> = [];
      let holding = true;
      MessagePort.prototype.postMessage = function (this: MessagePort, message: unknown) {
        if (holding) held.push(() => post.call(this, message));
        else post.call(this, message);
      } as typeof post;
      (window as unknown as { releaseRender: () => void }).releaseRender = () => {
        holding = false;
        held.splice(0).forEach((send) => send());
      };
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('button')).toHaveCount(0);
    // The driver's first question is sent before the release, so it is answered by the empty page.
    const arrived = goToPage(page, 'Script');
    await page.evaluate(() => (window as unknown as { releaseRender: () => void }).releaseRender());
    await arrived;
  });
}
