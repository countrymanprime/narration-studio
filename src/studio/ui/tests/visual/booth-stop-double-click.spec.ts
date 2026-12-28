// A stopped take never restarts by a double click on Stop (#3633): Stop and Record are one button, so the second click lands on the Record that takes Stop's
// place. Judged by the host calls and the DAW's state, with the exact sequence the owner's report gave (`?mockCallLog=1` records every host call).
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { pastStartGuard, slowPageClock } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const takeCalls = (page: Page) =>
  page.evaluate(() => (window.__hostCalls ?? []).map((call) => call.name).filter((name) => /^readAloudRecord(Start|Stop)$/.test(name)));
const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

// A double press is told by when its presses were made (#5027). A test that waits after the first press counts from when the page had handled it, which on a slow
// runner is over the double-press interval (#5031): a finger or a pedal does not wait for the page. So each press carries its own time.
type Press = (cdp: CDPSession, at: number) => Promise<void>;
const key =
  (name: 'Space' | 'Enter'): Press =>
  async (cdp, at) => {
    const shared = { code: name, key: name === 'Space' ? ' ' : 'Enter', windowsVirtualKeyCode: name === 'Space' ? 32 : 13 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...shared, text: name === 'Space' ? ' ' : '\r', timestamp: at / 1000 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...shared, timestamp: (at + 10) / 1000 });
  };
const tap =
  (x: number, y: number): Press =>
  async (cdp, at) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: at / 1000 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: (at + 10) / 1000 });
  };
/** Makes `count` presses `gap` ms apart by their own event times, however long the page takes over each. */
async function pressedApart(page: Page, press: Press, gap: number, count = 2): Promise<void> {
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

async function takeRunning(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
}

test('a double click on Stop stops the take once and does not start another', async ({ page }) => {
  await takeRunning(page);
  await stop(page).dblclick();
  await expect.poll(() => dawRecording(page)).toBe(false);
  await page.waitForTimeout(1500);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible();
  await expect(stop(page)).toHaveCount(0);
});

test('Enter pressed three times on Stop stops the take once and does not start another', async ({ page }) => {
  await takeRunning(page);
  await stop(page).focus();
  await pressedApart(page, key('Enter'), 100, 3);
  await page.waitForTimeout(1500);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
});

test('Enter held on Stop acts once: one stop, and no take is started by the key repeating', async ({ page }) => {
  await takeRunning(page);
  await stop(page).focus();
  // A held key repeats its keydown; the button turns each into a click. Six repeats over three seconds, past the guard's window more than once.
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(500);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(1200);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
});

test('Record works again a moment after a stop', async ({ page }) => {
  await slowPageClock(page); // so a wait in real time shorter than the guard fails here, not only in the nightly slowed-clock run (#4489)
  await takeRunning(page);
  await stop(page).click();
  await expect.poll(() => dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible(); // the guard counts from here at the latest: the button is Record again once the stop is marked
  await pastStartGuard(page); // a Record press inside STOP_GUARD_MS of the stop is ignored, on the page's clock
  await record(page).click();
  await expect.poll(() => dawRecording(page)).toBe(true);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop', 'readAloudRecordStart']);
});

// #4254: the toast's Undo stays up into the next take; a second Space just after the one that stopped it must not press it.
test("Space twice with focus on Take saved's Undo stops the take once and undoes nothing", async ({ page }) => {
  await takeRunning(page);
  await stop(page).click();
  await expect(record(page)).toBeVisible();
  await pastStartGuard(page);
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Undo/ }).focus();
  await pressedApart(page, key('Space'), 150);
  await page.waitForTimeout(1200);
  const calls = await page.evaluate(() => (window.__hostCalls ?? []).map((call) => call.name));
  expect(calls.filter((name) => name === 'dawUndoLast')).toEqual([]);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop', 'readAloudRecordStart', 'readAloudRecordStop']);
});

// #4265: the release of a Space held through the stop window must not press the focused Record button.
test('a Space held through the stop window on a focused Record starts no take when released', async ({ page }) => {
  await takeRunning(page);
  // Stopped with the key: a Space after a mouse stop is a new press, and starts a take (#5027). The key goes down again 300 ms after it, by its own time.
  const cdp = await page.context().newCDPSession(page);
  const stopped = Date.now();
  await key('Space')(cdp, stopped);
  await expect(record(page)).toBeVisible();
  await record(page).focus();
  const space = { code: 'Space', key: ' ', windowsVirtualKeyCode: 32 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...space, text: ' ', timestamp: (stopped + 300) / 1000 });
  for (let i = 0; i < 3; i += 1) {
    await page.waitForTimeout(500);
    // The same key still down: marked as repeating, as the system sends it.
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...space, text: ' ', autoRepeat: true });
  }
  await page.keyboard.up('Space');
  await page.waitForTimeout(1200);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
});

// #4242: a double click on a chapter arrow moves one chapter.
test('a double click on Next chapter or Previous chapter moves one chapter', async ({ page }) => {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  const picker = page.getByRole('button', { name: /^Chapter: / });
  const first = (await picker.getAttribute('aria-label')) ?? '';
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expect(picker).not.toHaveAttribute('aria-label', first);
  const second = (await picker.getAttribute('aria-label')) ?? '';
  await page.getByRole('button', { name: 'Previous chapter' }).click();
  await expect(picker).toHaveAttribute('aria-label', first);
  await page.getByRole('button', { name: 'Next chapter' }).dblclick();
  await page.waitForTimeout(800);
  await expect(picker).toHaveAttribute('aria-label', second);
  await page.getByRole('button', { name: 'Previous chapter' }).dblclick();
  await page.waitForTimeout(800);
  await expect(picker).toHaveAttribute('aria-label', first);
});

// #4276: the second click of the double click that opens the Booth lands on its text, and must change nothing there.
test("the second click of a double click on the nav's Booth item selects no word and moves no start point", async ({ page }) => {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Script');
  const item = (await page
    .getByRole('link', { name: 'Booth' })
    .or(page.getByRole('button', { name: 'Booth', exact: true }))
    .first()
    .boundingBox())!;
  await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
  // As soon as the text is drawn: a real second click comes 150 to 300 ms after the first.
  await page.locator('[data-booth-text] [data-state="cur"]').waitFor();
  // A sentence on screen that is not the one the take would start at.
  const text = await page.evaluate(() => {
    for (const unit of document.querySelectorAll('[data-booth-text] [data-unit]:not([data-state="cur"])')) {
      const box = unit.getClientRects()[0];
      if (!box || box.top < 200 || box.bottom > window.innerHeight - 200) continue;
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    }
    throw new Error('no other sentence on screen');
  });
  const start = () => page.locator('[data-state="cur"]').first().getAttribute('data-unit');
  const before = await start();
  const selected = () => page.evaluate(() => window.getSelection()?.toString());
  const selectedBefore = await selected();
  await page.mouse.move(text.x + text.width / 2, text.y + text.height / 2);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(300);
  expect(await start()).toBe(before);
  expect(await selected()).toBe(selectedBefore);
});

// #4598: the arrows come before the chapter's name, so neither moves as the name changes and repeated presses stay on them.
for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const name of ['Booth', 'Proof'] as const) {
    test(`both chapter arrows stay put while stepping on ${name} at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      const arrows = [page.getByRole('button', { name: 'Previous chapter' }), page.getByRole('button', { name: 'Next chapter' })];
      const left = async () => Promise.all(arrows.map(async (arrow) => (await arrow.boundingBox())!.x));
      const picker = page.getByRole('button', { name: /^Chapter: / });
      const label = () => picker.getAttribute('aria-label');
      // Proof opens on All chapters: its first step lands on a chapter.
      if (name === 'Proof') await arrows[1].click();
      await expect(picker).toBeVisible();
      const start = await left();
      for (let step = 0; step < 4; step += 1) {
        const before = await label();
        const next = (await arrows[1].boundingBox())!;
        await page.mouse.click(next.x + next.width / 2, next.y + next.height / 2);
        await expect(picker).not.toHaveAttribute('aria-label', before!);
        await expect(arrows[1]).toBeVisible();
        expect(await left()).toEqual(start);
      }
    });
  }
}

// #4598: below 1360 px the rail opens over the page on hover; choosing a page in it closes it, so it does not cover the arrows.
test('a chapter arrow is reached straight after choosing its page in the side navigation at 960', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  for (const [name, arrow] of [
    ['Proof', 'Next chapter'],
    ['Editing', 'Previous chapter'],
  ] as const) {
    await page.mouse.move(600, 500);
    const item = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name });
    await item.hover();
    await item.click();
    const picker = page.getByRole('button', { name: /^Chapter: / });
    // The page before has a picker too: this one is read only once the new page is drawn (#4704).
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(picker).toBeVisible();
    // Editing steps back from a later chapter.
    if (arrow === 'Previous chapter') {
      const first = (await picker.getAttribute('aria-label'))!;
      await page.keyboard.press('Alt+ArrowDown');
      await expect(picker).not.toHaveAttribute('aria-label', first);
    }
    const button = page.getByRole('button', { name: arrow });
    // The bar is drawn again with the chapter: measure it once it is back.
    await expect(button).toBeVisible();
    const before = await picker.getAttribute('aria-label');
    const box = (await button.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(picker).not.toHaveAttribute('aria-label', before!);
  }
});

// #5027: only the second half of a double press is ignored, told by the input itself; a press the narrator means starts a take, however soon after a Stop.
for (const engine of ['REAPER', 'the built-in recorder'] as const) {
  test.describe(`right after a Stop, with ${engine}`, () => {
    const url = engine === 'REAPER' ? '/?mockCallLog=1' : '/?mockCallLog=1&mockEngine=builtin';
    const running = async (page: Page) => {
      await page.goto(url);
      await settlePage(page);
      await goToPage(page, 'Booth');
      await expect(record(page)).toBeEnabled();
      await record(page).click();
      await expect(stop(page)).toBeVisible();
      await pastStartGuard(page);
    };
    const starts = async (page: Page) => (await takeCalls(page)).filter((name) => name === 'readAloudRecordStart').length;

    test('a new click starts a take', async ({ page }) => {
      await running(page);
      await stop(page).click();
      await expect(record(page)).toBeVisible();
      // Clicked at once: a locator click would wait for a button that only looks off, and hide that the press is ignored.
      await record(page).click({ force: true });
      await expect(stop(page)).toBeVisible();
      expect(await starts(page)).toBe(2);
    });

    test('a take key pressed again after the double-press interval starts a take', async ({ page }) => {
      await running(page);
      await page.keyboard.press('Space');
      await expect(record(page)).toBeVisible();
      await page.waitForTimeout(650);
      await page.keyboard.press('Space');
      await expect(stop(page)).toBeVisible();
      expect(await starts(page)).toBe(2);
    });

    for (const [name, restop] of [
      ['a double click', async (page: Page) => stop(page).dblclick()],
      ['a triple click', async (page: Page) => stop(page).click({ clickCount: 3 })],
      ['two fast take keys', async (page: Page) => pressedApart(page, key('Space'), 150)],
      [
        'a held take key',
        async (page: Page) => {
          for (let i = 0; i < 5; i += 1) {
            await page.keyboard.down('Space');
            await page.waitForTimeout(400);
          }
          await page.keyboard.up('Space');
        },
      ],
    ] as const) {
      test(`${name} on Stop stops once and starts nothing`, async ({ page }) => {
        await running(page);
        await restop(page);
        await page.waitForTimeout(1500);
        expect(await starts(page)).toBe(1);
        await expect(record(page)).toBeVisible();
      });
    }
  });
}

// #5027: a chapter change or Esc in the first moments after Record dropped the press with no message.
for (const [name, away, said] of [
  ['Next chapter', (page: Page) => page.getByRole('button', { name: 'Next chapter' }).click(), 'the chapter changed first'],
  ['Esc', (page: Page) => page.keyboard.press('Escape'), 'you left the Booth first'],
] as const) {
  test(`${name} just after Record says that no take started, and none starts`, async ({ page }) => {
    await page.goto('/?mockCallLog=1&mockDawLatency=delay=4s');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await expect(record(page)).toBeEnabled({ timeout: 30_000 });
    await record(page).click();
    await page.waitForTimeout(500);
    await away(page);
    await expect(page.locator('[data-toast-text]', { hasText: said })).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(12_000);
    expect(await takeCalls(page)).toEqual([]);
  });
}

// #5027: a tap reaches the page as a first click every time, so a double tap is told by its time, as two key presses are.
test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  // Chromium folds taps closer than about 420 ms into its own double tap and sends no second click, so these are the gaps at which the app's rule is what holds.
  for (const gap of [440, 480]) {
    test(`a double tap ${gap} ms apart on Stop stops once and starts nothing`, async ({ page }) => {
      await takeRunning(page);
      await page.evaluate(() => {
        const taps = ((window as unknown as { __taps: number[] }).__taps = [] as number[]);
        window.addEventListener('click', (event) => taps.push(event.timeStamp), true);
      });
      const box = (await stop(page).boundingBox())!;
      await pressedApart(page, tap(box.x + 10, box.y + box.height / 2), gap);
      await page.waitForTimeout(1500);
      // Both taps reached the page as clicks, as far apart as they were made: without that the test proves nothing.
      const taps = await page.evaluate(() => (window as unknown as { __taps: number[] }).__taps);
      expect(taps).toHaveLength(2);
      expect(Math.round(taps[1]! - taps[0]!)).toBeLessThan(500);
      expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
      expect(await dawRecording(page)).toBe(false);
    });
  }
  test('a tap after the double-press interval starts a take', async ({ page }) => {
    await takeRunning(page);
    await stop(page).tap();
    await expect(record(page)).toBeVisible();
    await page.waitForTimeout(650);
    await record(page).tap();
    await expect(stop(page)).toBeVisible();
  });
});
