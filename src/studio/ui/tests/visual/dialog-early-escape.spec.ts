import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';

// #3500: the control that opens a dialog by keyboard shows its hint while it has focus, and the hint stays in the page for a moment after focus moves
// into the dialog. The dialog took that hint for the one Escape was meant for and ignored the key. A hint on something behind the dialog is not the dialog's to answer.
//
// #3509: the first version of this spec sent Escape "soon enough" and then asked whether the hint was still there, which is a time window: on a slow or a fast machine the hint
// had expired (or never drawn) and the spec failed on main. Now the precondition is made true by state and checked:
//  - before the key, the opener's hint is showing (asserted, so the test waits for it, however long that takes);
//  - the opener's blur starts a zero-delay timer that closes the hint (Base UI's focus handling), and the hint is removed from the page a little after that: it was still there
//    about 25 ms after focus moved at normal speed, and the gap is longer on a slow machine (the hint has no exit animation to hold). Escape is therefore sent from a microtask of
//    the first focus that lands in the dialog: after the effects of that React commit have run (the dialog is listening, which the passing runs show), before any timer can run,
//    so the hint is in the page whatever the machine's speed, and its presence is recorded at that moment.
// Not through `settlePage`, which changes the timing the page runs at. The same specs run with the CPU 20x slower, where the race showed in #3498.
const HINT = '[data-hint-popup]';

type Probe = { hintAtEscape?: boolean };

/** On the first focus that lands inside a dialog: records whether a hint is in the page, and sends Escape from that dialog element in a microtask (see above). */
async function sendEscapeWhenFocusLandsInADialog(page: Page): Promise<void> {
  await page.evaluate((hint) => {
    const probe: Probe = {};
    (window as unknown as { probe?: Probe }).probe = probe;
    document.addEventListener(
      'focusin',
      (event) => {
        const target = event.target as HTMLElement;
        if (!target.closest('[role="dialog"]')) return;
        queueMicrotask(() => {
          probe.hintAtEscape = document.querySelector(hint) !== null;
          target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
        });
      },
      { capture: true, once: true },
    );
  }, HINT);
}

async function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => (window as unknown as { probe: Probe }).probe);
}

async function throttleCpu(context: BrowserContext, page: Page, rate: number): Promise<void> {
  if (rate > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
}

for (const throttle of [1, 20]) {
  // The same waits as before at normal speed; the throttled run, where everything takes longer, gets a longer ceiling (they end as soon as the state is reached).
  const limit = throttle > 1 ? 20_000 : 5_000;
  for (const [name, key] of [
    ['the jump menu', 'Control+k'],
    ['the shortcut sheet', 'Shift+?'],
  ] as const) {
    test(`Escape sent as soon as ${name} has focus closes it, with the opener's hint still showing, with the CPU ${throttle}x slower`, async ({
      page,
      context,
    }) => {
      if (throttle > 1) test.setTimeout(120_000);
      await throttleCpu(context, page, throttle);
      await page.setViewportSize({ width: 1100, height: 700 });
      await page.goto('/');
      const opener = page.getByRole('button', { name: /Jump to or run/ }).first();
      await opener.waitFor({ timeout: 40_000 });
      // The page settling after load, before the first focus.
      await page.waitForTimeout(1500);
      await opener.focus();
      // The precondition, by state: the opener has focus and its hint is showing. The hint is read again in the handler at the moment Escape is sent.
      await expect(opener).toBeFocused();
      await expect(page.locator(HINT)).toHaveCount(1, { timeout: limit });
      await sendEscapeWhenFocusLandsInADialog(page);
      await page.keyboard.press(key);
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: limit });
      const result = await probe(page);
      expect(result.hintAtEscape, "the opener's hint was showing when Escape came").toBe(true);
    });
  }

  // This is also the guard for the `Tooltip` Escape listener's "pressed elsewhere" branch (#4014): the icon consumes an Escape pressed on it or in its note only, so a note left
  // showing by the mouse never keeps a dialog open. A jsdom test cannot hold it (Base UI consumes that Escape itself there).
  // The same early Escape with an info icon's note on the page behind the dialog, opened by resting the mouse on the icon. The note belongs to the icon, not to the dialog.
  test(`Escape sent as soon as the jump menu has focus closes it, with an info icon's note from the mouse still showing, with the CPU ${throttle}x slower`, async ({
    page,
    context,
  }) => {
    if (throttle > 1) test.setTimeout(120_000);
    await throttleCpu(context, page, throttle);
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.goto('/');
    await page
      .getByRole('button', { name: /Jump to or run/ })
      .first()
      .waitFor({ timeout: 40_000 });
    await page.waitForTimeout(1500);
    const info = page.getByRole('button', { name: 'About the Rec. column' }).first();
    await info.scrollIntoViewIfNeeded();
    const box = (await info.boundingBox())!;
    await page.mouse.move(box.x - 30, box.y - 30);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
    // The precondition, by state: the icon's note is showing.
    await expect(page.locator(HINT)).toHaveCount(1, { timeout: limit });
    await sendEscapeWhenFocusLandsInADialog(page);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: limit });
    const result = await probe(page);
    expect(result.hintAtEscape, "the icon's note was showing when Escape came").toBe(true);
  });
}

// #3502: a hint that shows because the mouse rests on a control inside the layer came by itself, so Escape is the layer's: it closes at once, the hint goes with
// it (not left on the page behind) and the keyboard is back on what opened the layer. The keyboard case, where the hint takes the first Escape, is
// the second loop below; a `ConfirmDialog` is held in its own unit test (none in the app has a hinted control to rest on).
async function openEnginePanel(page: Page) {
  await page.goto('/?mockVoiceFolders=1');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  const opener = page.getByRole('button', { name: /^Recording setup/ });
  // By click: Enter on the Booth is the take key.
  await opener.click();
  return { opener, panel: page.getByRole('dialog', { name: 'Audio engine' }) };
}

const RESTING_MOUSE = [
  {
    layer: 'a slide-over',
    async open(page: Page) {
      const { opener, panel } = await openEnginePanel(page);
      return { opener, closing: panel, hovered: panel.getByRole('button', { name: 'Open the cleanup tools', exact: true }) };
    },
  },
  {
    layer: 'a dialog',
    async open(page: Page) {
      const { panel } = await openEnginePanel(page);
      const opener = panel.getByRole('button', { name: 'Link chapters to tracks', exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Link chapters to REAPER' });
      return { opener, closing: dialog, hovered: dialog.getByRole('button', { name: 'Read the tracks from REAPER again', exact: true }) };
    },
  },
];

for (const { layer, open } of RESTING_MOUSE) {
  test(`one Escape closes ${layer} whose hint shows under a resting mouse, and the hint goes with it`, async ({ page }) => {
    const { opener, closing, hovered } = await open(page);
    await expect(hovered).toBeVisible();
    // The layer has slid or faded in, so the mouse lands on the control where it stays.
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
    const box = (await hovered.boundingBox())!;
    await page.mouse.move(box.x - 30, box.y + box.height + 30);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
    await expect(page.locator(HINT)).toHaveCount(1, { timeout: 5_000 });
    const hint = await page.locator(HINT).innerText();
    // The keyboard is elsewhere in the layer: the hint is the mouse's.
    await expect(hovered).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(closing).toHaveCount(0);
    await expect(opener).toBeFocused();
    // The mouse has not moved: the hint is not left on what is behind, and none comes back.
    await page.waitForTimeout(1500);
    await expect(page.locator(HINT).filter({ hasText: hint })).toHaveCount(0);
  });
}

// The other half of the rule: with the keyboard on the control, its hint is what the narrator is on, so it takes the first Escape.
for (const { layer, open } of RESTING_MOUSE) {
  test(`with the keyboard on a hinted control in ${layer}, the first Escape closes the hint and the second closes ${layer}`, async ({ page }) => {
    const { closing, hovered } = await open(page);
    await expect(hovered).toBeVisible();
    // Tab, so the focus is a keyboard's and the hint comes with it.
    await hovered.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(hovered).toBeFocused();
    await expect(page.locator(HINT)).toHaveCount(1, { timeout: 5_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator(HINT)).toHaveCount(0);
    await expect(closing).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(closing).toHaveCount(0);
  });
}
