// A message raised on the Editing page rises above the bar at the foot of the script and never covers Play or the bar's other buttons (owner rule:
// no toast covers a button; #4043's Retry toast is taller than an information toast, which at 360x500 reached over Play). The bar registers with the
// shared toast clearance (`useToastClearance`), as the Booth's footer does, and the stack is placed off any control (`useToastPlacement`, #4227).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

const SIZES = [
  { width: 360, height: 500 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
] as const;

/** A two-line error toast with a button, raised by the mock build's hook: the tallest a message over this bar gets. */
async function raiseRetryToast(page: Page): Promise<void> {
  await page.goto('/editing/chapter-1');
  await settlePage(page);
  await page.getByRole('toolbar', { name: 'Playback and selection' }).waitFor();
  await page.evaluate(() =>
    (window as unknown as { __raiseToast: (text: string) => void }).__raiseToast(
      'The audio could not be played. Check the file and the output device, then try again.',
    ),
  );
  await page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' }).waitFor();
}

for (const theme of ['light', 'dark'] as const) {
  for (const size of SIZES) {
    test(`Editing: the Retry toast covers no button of the bar or the waveform (${theme}, ${size.width}x${size.height})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize(size);
      await raiseRetryToast(page);
      // Every button of the bar and of the waveform dock, at every size, and the buttons above the script (read below).
      const result = await page.evaluate(() => {
        const toast = document.querySelector('[data-toast-region] [data-toast-edge]')?.parentElement ?? document.querySelector('[data-toast-region]');
        const t = toast!.getBoundingClientRect();
        const buttons = [
          ...document.querySelectorAll('[role="toolbar"][aria-label="Playback and selection"] button, #wavedock button'),
          // The buttons above the script (the chapter stepper, the page's tools) must stay clear too: raised too far, the toast covers them.
          ...[...document.querySelectorAll('button')].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.top >= 0 && r.bottom <= 130 && !b.closest('[data-toast-region]');
          }),
        ].map((b) => {
          const r = b.getBoundingClientRect();
          return {
            name: b.getAttribute('aria-label') ?? b.textContent ?? '',
            overlap: r.width > 0 && r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top,
          };
        });
        return {
          toast: { top: t.top, bottom: t.bottom, left: t.left, right: t.right },
          covered: buttons.filter((b) => b.overlap).map((b) => b.name),
          count: buttons.length,
        };
      });
      expect(result.count, 'the bar has buttons').toBeGreaterThan(0);
      expect(
        result.covered,
        `the toast (${JSON.stringify(result.toast)}) covers no button of the bar or the waveform: ${JSON.stringify(result.covered)}`,
      ).toEqual([]);
    });
  }
}
