// One toast region (#1765): App and the overlay host each mounted a ToastRegion, both fixed bottom-right. At runtime, in the real build, on the
// project picker, Production, the Booth with its footer, two stacked toasts (one with Retry) and a toast raised while a dialog is open, there is exactly one
// region, it holds the raised toasts, it is on screen, and it does not cover the Booth's footer. Pictures: screenshots/toast-region/<theme>/<case>/<viewport>.png.
import { expect, test, type Page } from '@playwright/test';
import { VIEWPORTS, REFLOW_VIEWPORT } from './viewports';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';
import { raiseToast } from './helpers/raiseToast';
import { controlsUnderToasts } from './helpers/toastQuery';

const SIZES = [...VIEWPORTS, REFLOW_VIEWPORT];
const regions = (page: Page) => page.locator('[data-toast-region]');

type Case = { name: string; open: (page: Page) => Promise<void>; footer?: boolean; toasts: number; action?: 'Undo' | 'Retry' };
const CASES: Case[] = [
  {
    name: 'picker',
    toasts: 1,
    action: 'Undo',
    open: async (page) => {
      await page.goto('/?mockNoProject=1');
      await settlePage(page);
      await page.getByRole('button', { name: /^Remove Voltage and the Undercroft from recent projects/ }).click();
      await page.getByRole('button', { name: 'Undo' }).waitFor();
    },
  },
  {
    name: 'production',
    toasts: 1,
    open: async (page) => {
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Production');
      await raiseToast(page, 'The delivery profiles could not be read.');
    },
  },
  {
    // A sticky error that no page owns, raised in the Booth, whose footer the region must rise above. A page's own error leaves with its page (#4045).
    name: 'booth-footer',
    toasts: 1,
    footer: true,
    open: async (page) => {
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Booth');
      await raiseToast(page, 'The delivery profiles could not be read.');
    },
  },
  {
    name: 'stacked-with-retry',
    toasts: 2,
    action: 'Retry',
    open: async (page) => {
      // Two cards, each with a message of its own: the reads of one card share one (#3850).
      await page.addInitScript(() => {
        (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
          masteringProviders: () => Promise.reject(new Error('The project could not be read.')),
        };
      });
      await page.goto('/?mockProfileRead=fails');
      await settlePage(page);
      await goToPage(page, 'Master & QC');
      // Both errors show in the stack, each with Retry (#4227).
      await expect(page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' })).toHaveCount(2);
      await expect(page.getByRole('button', { name: 'Retry' }).first()).toBeVisible();
    },
  },
  {
    name: 'with-dialog',
    toasts: 1,
    action: 'Undo',
    open: async (page) => {
      await page.goto('/?mockNoProject=1');
      await settlePage(page);
      await page.getByRole('button', { name: /^Remove Voltage and the Undercroft from recent projects/ }).click();
      await page.getByRole('button', { name: 'Undo' }).waitFor();
      await page.getByRole('button', { name: 'New project' }).click();
      await page.getByRole('dialog').waitFor();
    },
  },
];

/** Waits for the layout to settle after a resize: two frames, then the region's box the same twice running. */
async function settleLayout(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await regions(page).boundingBox());
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

for (const theme of ['light', 'dark'] as const) {
  for (const c of CASES) {
    test(`one toast region, with its toasts, on screen and clear of the footer: ${c.name}, ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      let first = true;
      for (const size of SIZES) {
        await page.setViewportSize({ width: size.width, height: size.height });
        if (first) {
          await c.open(page);
          first = false;
        }
        await settleLayout(page);
        await expect(regions(page)).toHaveCount(1);
        // Not an empty wrapper: the raised toasts are in that one region, visible, with text.
        // Up to three are drawn, the rest wait with a count (#4227); a waiting toast is not drawn (its text is read out from a hidden line). Over a dialog one is drawn.
        const toasts = regions(page).locator('[data-tone]:not([hidden])');
        const drawn = c.name === 'with-dialog' ? 1 : Math.min(c.toasts, 3);
        await expect.poll(() => toasts.count(), `${size.name}: the toasts in the region`).toBe(drawn);
        if (c.toasts > drawn)
          await expect(regions(page).locator('[data-toast-more]'), `${size.name}: the rest are counted`).toHaveText(`${c.toasts - drawn} more`);
        for (let i = 0; i < (await toasts.count()); i += 1) {
          await expect(toasts.nth(i)).toBeVisible();
          expect(((await toasts.nth(i).textContent()) ?? '').trim().length, `${size.name}: toast ${i} has text`).toBeGreaterThan(0);
        }
        const region = (await regions(page).boundingBox())!;
        expect(region.x, `${size.name}: left edge on screen`).toBeGreaterThanOrEqual(0);
        expect(region.y, `${size.name}: top edge on screen`).toBeGreaterThanOrEqual(0);
        expect(region.x + region.width, `${size.name}: right edge on screen`).toBeLessThanOrEqual(size.width);
        expect(region.y + region.height, `${size.name}: bottom edge on screen`).toBeLessThanOrEqual(size.height);
        if (c.action) {
          const buttons = toasts.getByRole('button', { name: c.action });
          await expect(buttons.first()).toBeVisible();
          for (let i = 0; i < (await buttons.count()); i += 1) {
            const box = (await buttons.nth(i).boundingBox())!;
            expect(box.x, `${size.name}: ${c.action} ${i} left`).toBeGreaterThanOrEqual(0);
            expect(box.y, `${size.name}: ${c.action} ${i} top`).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, `${size.name}: ${c.action} ${i} right`).toBeLessThanOrEqual(size.width);
            expect(box.y + box.height, `${size.name}: ${c.action} ${i} bottom`).toBeLessThanOrEqual(size.height);
            // Reachable: the topmost element at its centre is the button (or inside it), not a scrim or a bar.
            const top = await buttons.nth(i).evaluate((b) => {
              const r = b.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return hit !== null && b.contains(hit);
            });
            expect(top, `${size.name}: ${c.action} ${i} is the topmost element at its centre`).toBe(true);
          }
        }
        if (c.footer) {
          await boothChapterReady(page);
          // The toasts float over the page and stand above the Booth's bars (`--toast-clear`), as high as the window lets them (#4227); nothing is reserved for them.
          const clear = await page.evaluate(() => Number.parseFloat(document.documentElement.style.getPropertyValue('--toast-clear')) || 0);
          expect(clear, `${size.name}: the Booth's bottom bars set the clearance`).toBeGreaterThan(0);
          expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--toast-h')), `${size.name}: no room is published`).toBe('');
          const placed = (await regions(page).boundingBox())!;
          const lift = size.height - (placed.y + placed.height);
          expect(lift, `${size.name}: the stack stands above the bars`).toBeGreaterThanOrEqual(Math.min(16 + clear, size.height - 16 - placed.height) - 1);
        }
        await page.screenshot({ path: `screenshots/toast-region/${theme}/${c.name}/${size.name}.png` });
      }
    });
  }
}

test('the project picker and Production each draw exactly one toast region at runtime', async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  await expect(regions(page)).toHaveCount(1);
  await page.goto('/');
  await settlePage(page);
  await page.getByRole('heading', { level: 1, name: 'Production' }).waitFor();
  await expect(regions(page)).toHaveCount(1);
});

// A toast raised before a modal opens stays pressable: it is portalled to <body> above the scrim, so the modal does not hide it from the pointer.
test('a toast raised before a dialog opens can still be pressed while the dialog is open', async ({ page }) => {
  await CASES.find((c) => c.name === 'with-dialog')!.open(page);
  await regions(page).getByRole('button', { name: 'Undo' }).click();
  await expect(regions(page).getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
});

// What the overlay queue changed, run in the real build: an information toast goes by itself, an error stays until dismissed.
test('an information toast expires on its own and an error stays until dismissed', async ({ page }) => {
  await CASES.find((c) => c.name === 'picker')!.open(page);
  await expect(regions(page).locator('[data-tone="info"]')).toHaveCount(1);
  await expect(regions(page).locator('[data-tone="info"]')).toHaveCount(0, { timeout: 9_000 });
  await page.goto('/?mockProfileRead=fails');
  await settlePage(page);
  await goToPage(page, 'Master & QC');
  const error = regions(page).locator('[data-tone="error"]').first();
  await error.waitFor();
  await page.waitForTimeout(6_500);
  await expect(error).toBeVisible();
  await error.getByRole('button', { name: 'Dismiss message' }).click();
  await expect(regions(page).locator('[data-tone="error"]').filter({ hasText: 'delivery profiles' })).toHaveCount(0);
});

test('the same error raised again is one toast, not two', async ({ page }) => {
  await page.goto('/?mockProfileRead=fails');
  await settlePage(page);
  await goToPage(page, 'Master & QC');
  const same = regions(page).locator('[data-tone="error"]').filter({ hasText: 'delivery profiles' });
  await same.waitFor();
  await same.getByRole('button', { name: 'Retry' }).click();
  await expect(same.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(same).toHaveCount(1);
});

// A toast raised while a modal is open (#2949) and Tab in a modal (#2948), at the smallest window.
test.describe('a modal with a toast showing, 320x300', () => {
  test.use({ viewport: { width: 320, height: 300 } });
  const inDialog = (page: Page) => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"], [data-toast-region]')));

  test('its buttons are hit-testable, Tab reaches the toast’s Undo, and 25 Tabs never leave the dialog and toast', async ({ page }) => {
    await CASES.find((c) => c.name === 'with-dialog')!.open(page);
    for (const button of await page.getByRole('dialog').getByRole('button').all()) {
      const box = (await button.boundingBox())!;
      // A button the dialog's own body has scrolled out of sight is not on screen to be hit.
      const popup = (await page.getByRole('dialog').boundingBox())!;
      if (box.y + box.height / 2 > popup.y + popup.height) continue;
      const hit = await page.evaluate(
        ([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest('[data-toast-region]')),
        [box.x + box.width / 2, box.y + box.height / 2],
      );
      expect(hit, await button.innerText()).toBe(false);
    }
    const seen = new Set<string>();
    for (let press = 0; press < 25; press++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(40);
      expect(await inDialog(page)).toBe(true);
      seen.add(await page.evaluate(() => (document.activeElement?.closest('[data-toast-region]') ? 'toast' : 'dialog')));
    }
    expect([...seen].sort()).toEqual(['dialog', 'toast']);
  });
});

// No room is kept for a toast, over a dialog or not (#4227): a dialog keeps its size while a toast shows over it, and the toast is placed off the dialog's buttons
// (`useToastPlacement`). It replaced the room a toast published (`--toast-h`) and the dialog that shrank to it in a window 400 px tall or less (#3605, #3601).
for (const size of [
  { width: 960, height: 400 },
  { width: 320, height: 290 },
]) {
  test(`a toast over a dialog changes no size and covers no dialog button, ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?mockNoProject=1');
    await settlePage(page);
    await page.getByRole('button', { name: 'New project' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const before = (await dialog.boundingBox())!;
    await raiseToast(page, 'Could not read the projects folder.');
    await page.locator('[data-toast-region] [data-tone]').first().waitFor();
    await page.waitForFunction(() => (document.querySelector<HTMLElement>('[data-toast-region]')?.style.transform ?? '') !== '');
    await page.waitForTimeout(100);
    expect(await dialog.boundingBox(), 'the dialog keeps its size and place').toEqual(before);
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--toast-h'))).toBe('');
    const covered = await page.evaluate(() => {
      const toast = document.querySelector('[data-toast-region] [data-tone]')!.getBoundingClientRect();
      const popup = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          // A control the dialog's body has scrolled out of sight is not on screen to be covered.
          const top = Math.max(r.top, popup.top);
          const bottom = Math.min(r.bottom, popup.bottom);
          return r.width > 0 && bottom > top && r.left < toast.right && r.right > toast.left && top < toast.bottom && bottom > toast.top;
        })
        .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName);
    });
    expect(covered, 'the toast covers no dialog control').toEqual([]);
  });
}

// A key held down on a toast's Retry presses it once and hands focus to nothing that would repeat (#4063): both recent projects stay.
test("holding Enter on a toast's Retry activates no other control", async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  const before = await page.getByRole('button', { name: /^Remove .* from recent projects/ }).count();
  await raiseToast(page, 'Hold me');
  const retry = page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' });
  await retry.focus();
  await page.keyboard.down('Enter');
  for (let n = 0; n < 12; n += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(300);
  expect(await page.getByRole('button', { name: /^Remove .* from recent projects/ }).count(), 'a repeat pressed a page control').toBe(before);
  await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(0);
});

// The toasts of a stack are one width, so each one's buttons stand at the right edge whatever the length of its text (#5143). A toast alone is only as wide as its text, so the check needs two.
for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 800 },
]) {
  test(`every toast's buttons stand at its right edge, whatever its text's length: ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/?mockNoProject=1');
    await settlePage(page);
    await raiseToast(page, 'Saved.', null, 'info');
    await raiseToast(page, 'Take saved.', 'Undo', 'info');
    await raiseToast(page, 'The chapter list could not be read, so the counts on this page may be out of date until it is read again.');
    const toasts = page.locator('[data-toast-region] [data-tone]');
    await expect(toasts).toHaveCount(3);
    const measured = await toasts.evaluateAll((nodes: HTMLElement[]) =>
      nodes.map((toast) => {
        const dismiss = toast.querySelector<HTMLElement>('[data-toast-dismiss]')!;
        return { width: toast.offsetWidth, spare: toast.offsetWidth - dismiss.offsetLeft - dismiss.offsetWidth };
      }),
    );
    expect(new Set(measured.map((m) => m.width)).size, 'the stack is one width').toBe(1);
    for (const m of measured) expect(m.spare, JSON.stringify(measured)).toBeLessThanOrEqual(8);
  });
}

// A double click on a toast's Retry or Dismiss acts on one toast: when the bottom toast goes, the one above slides down under the pointer between the clicks (#4063, #4227).
test('a double click on Dismiss dismisses one toast of a stack', async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  for (const text of ['Alpha failed', 'Beta failed', 'Gamma failed']) await raiseToast(page, text);
  const toast = page.locator('[data-toast-region] [data-tone]:not([hidden]) [data-toast-text]');
  // Newest on top: Alpha, the oldest, is the bottom toast.
  await expect(toast).toHaveText(['Gamma failed', 'Beta failed', 'Alpha failed']);
  await page.locator('[data-toast-region] [data-tone]', { hasText: 'Alpha failed' }).getByRole('button', { name: 'Dismiss message' }).dblclick();
  await expect(toast).toHaveText(['Gamma failed', 'Beta failed']);
  await page.waitForTimeout(600);
  await expect(toast).toHaveText(['Gamma failed', 'Beta failed']);
});

// An Undo moves focus onto what it restored (the picker's Remove button of the row that came back): the key's repeats must not press that (#4063), both recent projects stay.
test("holding Enter on a toast's Undo presses no Remove button the Undo focused", async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  const remove = page.getByRole('button', { name: /^Remove .* from recent projects/ });
  const before = await remove.count();
  expect(before).toBeGreaterThan(1);
  await remove.first().click();
  const undo = page.locator('[data-toast-region]').getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  await undo.focus();
  for (let n = 0; n < 15; n += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(40);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(400);
  expect(await remove.count(), 'a repeat pressed a Remove button').toBe(before);
});

// The project picker has no navigation shell: a keyboard Dismiss of the last toast with no control to go back to puts focus on the page's <main>, never <body> (#4063).
test('on the project picker, Dismiss of the last toast by keyboard puts focus on the main area', async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  await raiseToast(page, 'Only one.');
  await page.locator('[data-toast-region]').getByRole('button', { name: 'Dismiss message' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main-content');
});

// #4246 item 1 (qa-breaker B3): an error raised behind three information toasts waited behind them; it shows at once, on top.
test('an error raised behind three information toasts shows at once, above them', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  for (const text of ['Note one.', 'Note two.', 'Note three.']) await raiseToast(page, text, null, 'info');
  const drawn = page.locator('[data-toast-region] [data-tone] [data-toast-text]');
  await expect(drawn).toHaveCount(3);
  await raiseToast(page, 'The take could not be saved.', null);
  await expect(drawn.first()).toHaveText('The take could not be saved.');
  await expect(drawn).toHaveCount(3);
});

// #4246 (qa-breaker B1): a fifth toast took a showing one from under the pointer and slid the next one there.
test('the toast under the pointer stays when a fifth arrives', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  for (const text of ['Info one.', 'Info two.', 'Info three.', 'Info four.']) await raiseToast(page, text, null, 'info');
  const second = page.locator('[data-toast-region] [data-tone]').nth(1);
  const box = (await second.getByRole('button', { name: 'Dismiss message' }).boundingBox())!;
  const point = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.mouse.move(point[0], point[1]);
  const under = () =>
    page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent, point);
  const before = await under();
  expect(before).toBeTruthy();
  await raiseToast(page, 'Info five.', null, 'info');
  await page.waitForTimeout(300);
  expect(await under()).toBe(before);
});

// #4246 item 3: light and dark placed the same toast in different spots. The spot is a function of the layout, so the theme cannot change it.
for (const where of [
  { name: 'Production', size: { width: 960, height: 400 } },
  { name: 'Master & QC', size: { width: 1100, height: 700 } },
] as const) {
  test(`the same layout gives the same spot in light and dark: ${where.name} ${where.size.width}x${where.size.height}`, async ({ page }) => {
    const spots: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize(where.size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, where.name);
      await raiseToast(page, 'The take could not be saved. Try again.');
      await page.waitForFunction(() => (document.querySelector<HTMLElement>('[data-toast-region]')?.style.transform ?? '') !== '');
      await page.mouse.move(where.size.width - 2, 2);
      await page.waitForTimeout(300);
      spots.push(await page.evaluate(() => document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform));
    }
    expect(spots[1], `light ${spots[0]}, dark ${spots[1]}`).toBe(spots[0]);
  });
}

// Screen-reader walkthrough of #4253: focus on one toast held only that toast, so "Take saved" and its Undo went after 5 s while focus was on the next one down.
test('focus on one toast holds every toast in the stack', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Take saved.', 'Undo', 'info');
  await raiseToast(page, 'Bookmark added.', null, 'info');
  const toasts = page.locator('[data-toast-region] [data-tone]');
  await expect(toasts).toHaveCount(2);
  await toasts.filter({ hasText: 'Bookmark added.' }).getByRole('button', { name: 'Dismiss message' }).focus();
  await page.waitForTimeout(6_500);
  await expect(toasts.filter({ hasText: 'Take saved.' })).toHaveCount(1);
  // Shift+F6 goes to the toast above (Take saved, an Undo, stands above the notice), then out (screen-reader walkthrough of 63f4f82c4, E).
  await page.keyboard.press('Shift+F6');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent))
    .toBe('Take saved.');
  await page.keyboard.press('Shift+F6');
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-toast-region]')))).toBe(false);
});

// qa-breaker B12 on #4253: a toast arriving while the pointer rested on the stack moved the toast under it.
test('a toast arriving while the pointer rests on the stack moves no shown toast', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Info one.', null, 'info');
  const first = page.locator('[data-toast-region] [data-tone]').first();
  await first.waitFor();
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  await raiseToast(page, 'Info two, with a longer sentence than the first.', null, 'info');
  await page.waitForTimeout(400);
  expect(await first.boundingBox()).toEqual(box);
});

// Small-window walkthrough of #4253 (N1): when only one toast fits, an error waiting behind information takes the spot.
test('at 960x400 in the Booth an error raised after a notice takes the one spot', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 400 });
  await page.goto('/?mockNoDevices=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await raiseToast(page, 'A notice.', null, 'info');
  await raiseToast(page, 'The take could not be saved.', null);
  await expect(page.locator('[data-toast-region] [data-tone]').first()).toHaveAttribute('data-tone', 'error');
});

// Keyboard walkthrough of #4253: F6 did nothing with a menu open. It reaches the toasts from a menu too.
test('F6 reaches a toast with a menu open', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Removed a word.', 'Undo', 'info');
  await page.locator('[data-toast-region] [data-tone]').first().waitFor();
  await page.locator('main').click({ button: 'right', position: { x: 300, y: 200 } });
  await page.locator('[role="menu"]:visible').first().waitFor();
  await page.keyboard.press('F6');
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-toast-region]')))).toBe(true);
});

// Small-window walkthrough of ebc0c6ecb on #4253 (M1): on Proof at 960x400 no message was ever seen, the startup update notice included. A message is drawn within a second:
// full where a spot is clear, else compact (one line) in a gap.
for (const kind of ['an error', 'the startup update notice'] as const) {
  test(`Proof at 960x400: ${kind} is visible within a second`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 400 });
    // The update notice is raised as the app starts (`found` tells it at once), so the app starts on Proof.
    await page.goto(kind === 'an error' ? '/proof' : '/proof?mockUpdate=found');
    await settlePage(page);
    if (kind === 'an error') await raiseToast(page, 'The take could not be saved.');
    await expect(page.locator('[data-toast-region] [data-tone]').first()).toBeVisible({ timeout: 1000 });
    expect(await page.evaluate(controlsUnderToasts), 'no control under a toast').toEqual([]);
    // Its buttons are whole, the action's label not cut (designer review of 2145a9bfe: a compact Retry read "R…").
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-toast-region] [data-tone] button')]
        .filter((b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().width < 24)
        .map((b) => b.textContent || b.getAttribute('aria-label')),
    );
    expect(clipped).toEqual([]);
  });
}

// qa-breaker B21 on ebc0c6ecb: Ctrl+K with the pointer resting on a toast stopped every toast for the session; the stack stayed held with nothing in it.
test('the jump menu opened with the pointer on the stack gives the toasts back when it closes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/schedule');
  await settlePage(page);
  await raiseToast(page, 'Info A.', null, 'info');
  await raiseToast(page, 'Err C.');
  const first = page.locator('[data-toast-region] [data-tone]').first();
  await first.waitFor();
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  await page.keyboard.press('Control+k');
  await page.locator('[data-toasts-wait]').waitFor();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-toasts-wait]')).toHaveCount(0);
  await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(2, { timeout: 1000 });
  await page.mouse.move(5, 450);
  await expect(page.locator('[data-toast-region]')).not.toHaveAttribute('data-toast-held', '');
  await raiseToast(page, 'Err D.');
  await expect(page.locator('[data-toast-region] [data-toast-text]', { hasText: 'Err D.' })).toBeVisible();
});

// Keyboard walkthrough of 63f4f82c4 on #4253 (1): a toast hidden by the jump menu came back under the resting pointer with its time running; (2) focus that went from a
// toast into the menu fell to <main> when it closed.
test("the jump menu keeps a resting pointer's hold, and hands focus back to the toast it came from", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/schedule');
  await settlePage(page);
  await raiseToast(page, 'Removed a word.', 'Undo', 'info');
  const toast = page.locator('[data-toast-region] [data-tone]').first();
  await toast.waitFor();
  const box = (await toast.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  await page.keyboard.press('Control+k');
  await page.locator('[data-toasts-wait]').waitFor();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-toasts-wait]')).toHaveCount(0);
  // An information toast lives 5 s: held, it is still there well after.
  await page.waitForTimeout(7000);
  await expect(page.locator('[data-toast-region] [data-toast-text]', { hasText: 'Removed a word.' })).toBeVisible();
  // Focus: F6 to the toast, the jump menu, Escape: focus is on the toast again.
  await page.keyboard.press('F6');
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Undo');
  await page.keyboard.press('Control+k');
  await page.locator('[data-toasts-wait]').waitFor();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-toast-region]')))).toBe(true);
});

// qa-breaker B23 on 63f4f82c4: the toast under a resting pointer was dismissed with F6 and Escape; no leave came, and the stack stayed held after the pointer left.
test('a toast dismissed by key from under the pointer does not leave the stack held', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/schedule');
  await settlePage(page);
  await raiseToast(page, 'Info A.', null, 'info');
  await raiseToast(page, 'Err C.');
  const top = page.locator('[data-toast-region] [data-tone]').first();
  await top.waitFor();
  const box = (await top.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  await page.keyboard.press('F6');
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 450);
  await page.mouse.click(5, 450);
  await expect(page.locator('[data-toast-region]')).not.toHaveAttribute('data-toast-held', '');
});

/** Scrolls the page under the pointer by `steps` wheel steps, then lets the stack settle. */
async function wheel(page: Page, steps: number): Promise<void> {
  await page.mouse.move(500, 300);
  for (let n = 0; n < steps; n += 1) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(300);
}

// Small-window walkthrough of 2145a9bfe (P2): on Proof at 960x400 scrolled, no message showed for 12 s. Designer, TypeScript and qa-breaker reviews of f49600f8e (B-1,
// Q1): the fallback that followed stood the toast over controls where clear spots existed. Owner rule: from 960 wide no toast covers a control. A message shows within a
// second where a spot is clear, and covers no control; where none is, it waits, counted and read out.
for (const where of [
  { name: 'Proof', steps: 3 },
  { name: 'Proof', steps: 8 },
  { name: 'Story Bible', steps: 2 },
] as const) {
  test(`${where.name} at 960x400 scrolled ${where.steps} wheel steps: a message covers no control, and shows within a second or waits`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 400 });
    if (where.name === 'Proof') await page.goto('/proof');
    else {
      await page.goto('/');
      await goToPage(page, 'Story Bible');
    }
    await settlePage(page);
    await wheel(page, where.steps);
    await raiseToast(page, 'Saved the note.', null, 'info');
    await raiseToast(page, 'The take could not be saved.');
    // Within a second, either drawn or counted as waiting.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.querySelectorAll('[data-toast-region] [data-tone]').length > 0 || document.querySelector('[data-toasts-waiting]') !== null,
          ),
        {
          timeout: 1000,
        },
      )
      .toBe(true);
    await page.waitForTimeout(400);
    expect(await page.evaluate(controlsUnderToasts), 'no control under a toast').toEqual([]);
    if ((await page.locator('[data-toast-region] [data-tone]').count()) === 0)
      await expect(page.locator('[data-toast-waiting]'), 'a toast that waits is counted for a screen reader').toHaveText(/waiting/);
  });
}

// Small-window walkthrough of f49600f8e (B1, B2): a toast already showing stayed over Script's Chapters panel and the navigation drawer as they opened.
test("a toast showing when Script's Chapters panel opens at 960x400 moves off its controls at once", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 400 });
  await page.goto('/');
  await goToPage(page, 'Script');
  await settlePage(page);
  await raiseToast(page, 'Saved the note.', null, 'info');
  await page.locator('[data-toast-region] [data-tone]').first().waitFor();
  await page
    .getByRole('button', { name: /Chapters/ })
    .first()
    .click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(controlsUnderToasts), 'no control under a toast').toEqual([]);
});

test('a toast showing when the navigation drawer opens at 800x500 moves off its controls at once', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Saved the note.', null, 'info');
  await page.locator('[data-toast-region] [data-tone]').first().waitFor();
  await page
    .getByRole('button', { name: /navigation|menu/i })
    .first()
    .click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(controlsUnderToasts), 'no control under a toast').toEqual([]);
});

// Keyboard walkthrough of f49600f8e: Tab past the last toast went back to the control F6 came from, so Tab looped between the page's last control and the toasts and the
// sidebar, the project switcher and Jump were never reached again. With toasts up, 60 Tabs reach all three, and the toasts. The Booth draws no sidebar, switcher or Jump
// (it is a full-window page): there Tab goes round to its first control, the chapter picker.
for (const name of ['Editing', 'Production', 'Booth'] as const) {
  test(`with toasts up, 60 Tabs on ${name} go round the whole page: the sidebar, the project switcher and Jump where drawn, and the toasts`, async ({
    page,
  }) => {
    await page.goto('/');
    await goToPage(page, name);
    await settlePage(page);
    await raiseToast(page, 'Saved the note.', null, 'info');
    await raiseToast(page, 'The take could not be saved.');
    await page.locator('[data-toast-region] [data-tone]').first().waitFor();
    // Close a dialog that opened by itself on arrival, if any.
    if (await page.getByRole('dialog').isVisible()) await page.keyboard.press('Escape');
    const reached: string[] = [];
    for (let n = 0; n < 60; n += 1) {
      await page.keyboard.press('Tab');
      reached.push(
        await page.evaluate(() => {
          const el = document.activeElement;
          if (!el) return '';
          if (el.closest('nav')) return 'sidebar';
          if (el.closest('[data-toast-region]')) return 'toast';
          const name = `${el.getAttribute('aria-label') ?? ''} ${el.textContent ?? ''}`;
          if (/jump/i.test(name)) return 'jump';
          if (el.closest('[data-project-switcher]') || /project/i.test(el.getAttribute('aria-label') ?? '')) return 'project switcher';
          if (el.getAttribute('aria-label') === 'Previous chapter') return 'first control';
          return 'page';
        }),
      );
    }
    // After the toasts, Tab goes on round the page: what stands before the toasts in the page is reached again.
    const wanted = name === 'Booth' ? ['first control'] : ['jump', 'project switcher', 'sidebar'];
    const afterToasts = reached.slice(reached.indexOf('toast'));
    expect(reached, 'the toasts are reached').toContain('toast');
    expect([...new Set(afterToasts)].filter((r) => wanted.includes(r)).sort()).toEqual(wanted);
  });
}

// qa-breaker B35 on 2145a9bfe: a compact toast with a 63-character action label drew no text and pushed Dismiss outside the toast.
test('a compact toast keeps its text and Dismiss inside it with a long action label', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 400 });
  await page.goto('/proof');
  await settlePage(page);
  await raiseToast(page, 'Saved.', 'Open the chapter in the DAW and check every take that was recorded', 'error');
  const toast = page.locator('[data-toast-region] [data-tone]').first();
  await expect(toast).toBeVisible({ timeout: 1000 });
  const shape = await toast.evaluate((t) => {
    const box = t.getBoundingClientRect();
    const text = t.querySelector('[data-toast-text]')!.getBoundingClientRect();
    const dismiss = t.querySelector('[data-toast-dismiss]')!.getBoundingClientRect();
    return {
      text: text.width,
      dismissInside: dismiss.left >= box.left - 0.5 && dismiss.right <= box.right + 0.5,
      scroll: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  expect(shape.text).toBeGreaterThanOrEqual(40);
  expect(shape.dismissInside).toBe(true);
  expect(shape.scroll).toBe(true);
});

// #4246 item 5: Escape with focus in a toast left the Booth for Script and dropped every toast; over a dialog it closed the dialog the error was about.
test('Escape on a focused toast dismisses that toast and leaves the Booth where it is', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  const url = page.url();
  await raiseToast(page, 'Keep me.', null, 'info');
  await raiseToast(page, 'The take could not be saved.');
  await page.locator('[data-toast-region] [data-tone="error"]').getByRole('button', { name: 'Retry' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-toast-region] [data-tone="error"]')).toHaveCount(0);
  await expect(page.locator('[data-toast-region] [data-tone="info"]')).toHaveCount(1);
  expect(page.url()).toBe(url);
});

test('Escape on a toast over a dialog dismisses the toast and keeps the dialog open', async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('dialog').waitFor();
  await raiseToast(page, 'Could not read the projects folder.');
  await page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toBeVisible();
});

// #4246 item 6: an Undo was 16 to 26 Tab presses away and gone before a keyboard got there. F6 (Ctrl+F6 from a field or over a dialog) goes to the newest toast.
test('F6 puts focus on the newest toast, and Ctrl+F6 does from a text field', async ({ page }) => {
  await page.goto('/?mockNoProject=1');
  await settlePage(page);
  await raiseToast(page, 'Removed a word.', 'Undo', 'info');
  await page.keyboard.press('F6');
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Undo');
  // From a dialog's text field (the toasts show over it, one at a time), Ctrl+F6: a plain F6 there is the field's.
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('dialog').getByRole('textbox').first().focus();
  await raiseToast(page, 'Could not read the projects folder.');
  await page.locator('[data-toast-region] [data-tone]').first().waitFor();
  await page.keyboard.press('Control+F6');
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-toast-region]')))).toBe(true);
});
