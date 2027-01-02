// A toast follows the narrator (#3706, #3857, #3850, #4295): it goes with the page whose read it is about, a stack under the narrator's pointer stays, and a key held on its
// button presses nothing behind it.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';
import { raiseToast } from './helpers/raiseToast';
import { settlePage } from './helpers/settle';
import { projectDrivers } from './drivers/project';

const region = (page: Page) => page.locator('[data-toast-region]');
const drawn = (page: Page, text: string | RegExp) => region(page).locator('[data-toast-text]', { hasText: text });

/** Puts the pointer on a button of a toast with a move, as a hand does. */
async function restOn(page: Page, button: ReturnType<Page['locator']>): Promise<void> {
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 3, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

test('the same message raised again under a resting pointer is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await restOn(page, drawn(page, 'Said twice.').locator('xpath=..').getByRole('button', { name: 'Undo' }));
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'Said twice.')).toBeVisible();
});

test('the toast that slides under a resting pointer when the one there goes is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'The one below.', null, 'info');
  await raiseToast(page, 'The one above.', null, 'info');
  // The stack stands on its bottom edge, so the toast above comes down to where the pointer is.
  const dismiss = drawn(page, 'The one below.').locator('xpath=..').getByRole('button', { name: 'Dismiss message' });
  await restOn(page, dismiss);
  await page.mouse.down();
  await page.mouse.up();
  await expect(drawn(page, 'The one below.')).toHaveCount(0);
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'The one above.')).toBeVisible();
});

test("Enter held on a toast's Undo undoes once and presses nothing else (#3706)", async ({ page }) => {
  await projectDrivers['picker-removed']!(page);
  await region(page).getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(50);
    // A second down of a key that is already down is its auto-repeat.
    await page.keyboard.down('Enter');
  }
  await page.keyboard.up('Enter');
  await expect(page.getByRole('button', { name: /^Remove .* from recent projects/ })).toHaveCount(2);
  await expect(page.getByText('No recent projects yet.')).toHaveCount(0);
});

test('the same message said again keeps its button, so a press that began before it still lands (#4295)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Said twice.');
  await restOn(page, region(page).getByRole('button', { name: 'Retry' }));
  await page.mouse.down();
  await raiseToast(page, 'Said twice.');
  await page.mouse.up();
  // The press ran the action, which takes the toast away; a lost press leaves it.
  await expect(drawn(page, 'Said twice.')).toHaveCount(0);
});

test('the same message said again comes in again, so a second press is answered (#4295)', async ({ page }) => {
  // Not `settlePage`: it takes every animation away, and this is about one.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await raiseToast(page, 'Said twice.');
  // The animations of the stack that start from here on, by name.
  await page.evaluate(() => {
    const w = window as unknown as { __started: string[] };
    w.__started = [];
    document.addEventListener('animationstart', (event) => w.__started.push(event.animationName));
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => ((window as unknown as { __started: string[] }).__started.length = 0));
  await raiseToast(page, 'Said twice.');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __started: string[] }).__started)).toContain('toast-in');
});

for (const [start, sentence] of [
  ['/master?mockProfileRead=fails', /delivery profile/],
  ['/script?mockCuesRead=fails', /speaks|cues/],
] as const) {
  test(`${start}: the failed read's toast goes with its page (#3857)`, async ({ page }) => {
    await page.goto(start);
    // Master & QC says a failed read once the app has read again by itself (#5046), about 12 s in.
    await expect(drawn(page, sentence)).toBeVisible({ timeout: 20_000 });
    await goToPage(page, 'Production');
    await expect(drawn(page, sentence)).toHaveCount(0);
  });
}

const READ_AGAIN = 'Read again what could not be read';

for (const [start, sentence] of [
  ['/master?mockProfileRead=fails', /delivery profile/],
  ['/script?mockCuesRead=fails', /speaks|cues/],
] as const) {
  test(`${start}: the message goes after its 20 s and the page keeps a way to read again (#3850)`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 700 });
    test.setTimeout(60_000);
    await page.goto(start);
    await expect(drawn(page, sentence)).toBeVisible({ timeout: 20_000 });
    await expect(drawn(page, sentence)).toHaveCount(0, { timeout: 25_000 });
    await page.getByRole('button', { name: READ_AGAIN }).click();
    await expect(drawn(page, sentence)).toBeVisible();
    // The way to read again is on screen and whole in a narrow window.
    await expect(page.getByRole('button', { name: READ_AGAIN })).toBeInViewport({ ratio: 1 });
  });
}

/** Makes one read of the mock host refuse, 500 ms after it is asked. */
async function refuseSlowly(page: Page, read: string): Promise<void> {
  await page.addInitScript((read) => {
    (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
      [read]: () => new Promise((_, reject) => setTimeout(() => reject(new Error('It could not be read from this project.')), 500)),
    };
  }, read);
}

// In the Booth Enter is the take's, and Shift+Enter presses the focused control.
for (const [start, read, key, name] of [
  ['/master', 'deliveryProfiles', 'Enter', READ_AGAIN],
  ['/script', 'guideDialogueCuesIn', 'Enter', READ_AGAIN],
  ['/booth', 'guideEntities', 'Shift+Enter', READ_AGAIN],
  ['/booth?chapter=credits-opening', 'creditsTemplates', 'Enter', 'Retry'],
] as const) {
  test(`${start}: ${key} on the page's Retry keeps the keyboard on it while the read is out and once it fails again (#3850)`, async ({ page }) => {
    await refuseSlowly(page, read);
    await page.goto(start);
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press(key);
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    // The button that was pressed is the one there now, and it reads again.
    await page.keyboard.press(key);
    await expect(button).toHaveAttribute('aria-busy', 'true');
  });
}

test("Script at 960: the page's Retry moves no other button of the toolbar (#3850)", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  const places = async () => {
    const boxes = [];
    for (const name of ['Chapters', 'Words, Story Bible and marks', 'Find who speaks each line'])
      boxes.push(await page.getByRole('button', { name, exact: true }).boundingBox());
    return boxes;
  };
  await page.goto('/script');
  await settlePage(page);
  const before = await places();
  await page.goto('/script?mockCuesRead=fails');
  await expect(page.getByRole('button', { name: READ_AGAIN })).toBeVisible();
  await settlePage(page);
  expect(await places()).toEqual(before);
});

/** Where everything in the Booth's top bar and text stands, the Retry and the words apart. */
const boothPlaces = (page: Page) =>
  page.evaluate(() =>
    ['[aria-label="Previous chapter"]', '[aria-label="Next chapter"]', '[aria-label="Text settings"]', '#brailbtn', '[data-booth-text]', '#booth-side'].map(
      (selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        return box ? [selector, box.x, box.y, box.width, box.height] : [selector];
      },
    ),
  );

for (const width of [1440, 960, 640])
  test(`the Booth at ${width}: the page's Retry moves nothing else (#4879)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto('/booth');
    await boothChapterReady(page);
    await settlePage(page);
    const before = await boothPlaces(page);
    await refuseSlowly(page, 'guideTypes');
    await page.goto('/booth');
    await boothChapterReady(page);
    await expect(page.getByRole('button', { name: READ_AGAIN })).toBeInViewport({ ratio: 1 });
    await settlePage(page);
    expect(await boothPlaces(page)).toEqual(before);
  });

test('the Booth: what is read during a take is drawn when it ends, and nothing moves until then (#4879)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: Record<string, () => unknown> };
    w.__NARRATION_MOCK_OVERRIDES__ = Object.fromEntries(
      ['guideEntities', 'guideTypes', 'guideDialogueCues'].map((read) => [
        read,
        () => {
          if (!w.__READS_WORK__) return Promise.reject(new Error('It could not be read from this project.'));
          w.__ANSWERED__ = ((w.__ANSWERED__ as number | undefined) ?? 0) + 1;
          return w.__NARRATION_MOCK_BASE__![read]();
        },
      ]),
    );
  });
  await page.goto('/booth');
  await boothChapterReady(page);
  const again = page.getByRole('button', { name: READ_AGAIN });
  await expect(again).toBeVisible();
  await expect(page.locator('[data-speaker-chip]')).toHaveCount(0);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: /^Stop$/ }).waitFor();
  // What is drawn, and where the paragraphs in view stand. Not the text's scroll height: a paragraph far from the view holds an estimated height until it is
  // painted (`content-visibility`), so the height changes with no read drawn.
  const text = () =>
    page.locator('[data-booth-text]').evaluate((el) => {
      const view = el.getBoundingClientRect();
      const inView = [...el.querySelectorAll('[data-paragraph]')].flatMap((paragraph) => {
        const box = paragraph.getBoundingClientRect();
        return box.bottom > view.top && box.top < view.bottom ? [[paragraph.getAttribute('data-paragraph'), box.x, box.y, box.width, box.height]] : [];
      });
      return [el.textContent, el.querySelectorAll('[data-word][style]').length, el.querySelectorAll('[data-speaker-chip]').length, inView];
    });
  // The take's start brings the reading into place: measured once it stands still.
  await expect
    .poll(async () => {
      const first = JSON.stringify(await text());
      await page.waitForTimeout(250);
      return JSON.stringify(await text()) === first;
    })
    .toBe(true);
  const before = await text();
  await page.evaluate(() => ((window as unknown as Record<string, unknown>).__READS_WORK__ = true));
  // The app reads again by itself, here as the window comes back to the front (#5046); what it reads waits for the take to end.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __ANSWERED__?: number }).__ANSWERED__)).toBe(3);
  await expect(drawn(page, /The Story Bible could not be read/)).toHaveCount(0);
  expect(await text()).toEqual(before);
  await expect(again).toBeVisible();
  await expect(again).toHaveAttribute('aria-disabled', 'true');
  // Past the second in which a stop is held back.
  await page.waitForTimeout(1_200);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-speaker-chip]').first()).toBeAttached();
  await expect(again).toHaveCount(0);
});

test('the Booth at 960: a read that fails during a take says so behind "Take saved" (#4879)', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__NARRATION_MOCK_OVERRIDES__ = {
      // The first read waits to be refused; the app's own reads after it fail at once.
      guideEntities: () => {
        const refused = new Error('It could not be read from this project.');
        if (w.__REFUSED__) return Promise.reject(refused);
        return new Promise((_, reject) => ((w.__REFUSE__ as (() => void)[]) ??= []).push(() => reject(refused)));
      },
    };
  });
  await page.goto('/booth');
  await boothChapterReady(page);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: /^Stop$/ }).waitFor();
  await page.evaluate(() => {
    const w = window as unknown as { __REFUSE__: (() => void)[]; __REFUSED__?: boolean };
    w.__REFUSED__ = true;
    w.__REFUSE__.forEach((refuse) => refuse());
  });
  // Past the second in which a stop is held back.
  await page.waitForTimeout(1_500);
  await expect(drawn(page, /The Story Bible could not be read/)).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: READ_AGAIN })).toBeVisible();
  const saved = drawn(page, /^Take saved/);
  await expect(saved).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(saved).toBeInViewport({ ratio: 1 });
  await expect(saved.locator('xpath=..').getByRole('button', { name: /^Undo/ })).toBeVisible();
  await expect(drawn(page, /The Story Bible could not be read/)).toHaveCount(0);
  // Once "Take saved" has gone it has its turn.
  await expect(drawn(page, /The Story Bible could not be read/)).toBeVisible({ timeout: 25_000 });
});

// Production's reads say their own failure, each with its Retry in the title of the card that misses something.
for (const [read, card, name] of [
  ['pickupsList', 'Next up', 'Read the pickups again'],
  ['pickupsList', 'Chapter pipeline', 'Read again what could not be read'],
  ['chapterTrackMapList', 'Chapter pipeline', 'Read again what could not be read'],
  ['chapterTrackLinks', 'Chapter pipeline', 'Read again what could not be read'],
  ['findingsSummary', 'Chapter pipeline', 'Read again what could not be read'],
  ['measureState', 'Chapter pipeline', 'Read again what could not be read'],
  ['scriptPrepList', 'Chapter pipeline', 'Read again what could not be read'],
] as const) {
  test(`Production, ${read} in ${card}: the Retry outlasts the message, keeps the keyboard and moves no control (#3850)`, async ({ page }) => {
    await refuseSlowly(page, read);
    await page.goto('/');
    const button = page.getByRole('region', { name: card }).getByRole('button', { name });
    await expect(button).toBeVisible();
    // The app reads again by itself, so the message waits for the third failure and is not said again (#5046).
    // A press of the track links' Retry that fails is said at once.
    const saidOnPress = read.startsWith('chapterTrack');
    // 12 s until it is said and 20 s until it leaves.
    test.setTimeout(60_000);
    const said = drawn(page, /could not be read\. The app keeps trying/);
    await expect(said).toBeVisible({ timeout: 20_000 });
    await expect(said).toHaveCount(0, { timeout: 25_000 });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    if (saidOnPress) await expect(drawn(page, /track links could not be read: It could not be read from this project/)).toBeVisible();

    await settlePage(page);
    for (const width of [960, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      // Where every other control of the page is, with the Retry drawn and with it taken out.
      const places = (without: boolean) =>
        button.evaluate((el, without) => {
          const slot = el.parentElement!.parentElement!;
          slot.style.display = without ? 'none' : '';
          const boxes = [...document.querySelectorAll('main button, main a')]
            .filter((other) => other !== el)
            .map((other) => {
              const { x, y, width, height } = other.getBoundingClientRect();
              return [other.getAttribute('aria-label') ?? other.textContent, x, y, width, height].join(' ');
            });
          slot.style.display = '';
          return boxes;
        }, without);
      expect(await places(false)).toEqual(await places(true));
    }
  });
}

test('Production, the credits: the panel keeps a Retry in their place, with the keyboard on it (#3850)', async ({ page }) => {
  await refuseSlowly(page, 'creditsStatuses');
  await page.goto('/');
  // Said once the app has read them again twice by itself (#5046).
  await expect(drawn(page, /The credits could not be read\. The app keeps trying/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('row', { name: /Opening credits/ }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Credits…' }).click();
  const panel = page.getByRole('dialog', { name: 'Opening credits' });
  await expect(panel.getByText('The credits could not be read.')).toBeVisible();
  const button = panel.getByRole('button', { name: 'Retry' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await expect(button).toBeFocused();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  await expect(button).toBeFocused();
});

test('Production, credit templates that cannot be read: the rows are gone and the pipeline keeps the Retry (#3850)', async ({ page }) => {
  await page.goto('/?mockCreditsRead=fails');
  // Said once the app has read them again twice by itself (#5046).
  await expect(drawn(page, /The credits could not be read\. The app keeps trying/)).toBeVisible({ timeout: 20_000 });
  const pipeline = page.getByRole('region', { name: 'Chapter pipeline' });
  await expect(pipeline.getByRole('row', { name: /credits/ })).toHaveCount(0);
  await expect(pipeline.getByRole('button', { name: READ_AGAIN })).toBeVisible();
});

test('Production, the notes, the measured files and the prep: one Retry fills every cell that said "Not read" (#4906)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, Record<string, () => Promise<unknown>> | boolean>;
    w.__FAILING__ = true;
    const read = (name: string) => () =>
      w.__FAILING__ ? Promise.reject(new Error('It could not be read.')) : (w.__NARRATION_MOCK_BASE__ as Record<string, () => Promise<unknown>>)[name]!();
    w.__NARRATION_MOCK_OVERRIDES__ = Object.fromEntries(['findingsSummary', 'measureState', 'scriptPrepList'].map((name) => [name, read(name)]));
  });
  await page.goto('/');
  const pipeline = page.getByRole('region', { name: 'Chapter pipeline' });
  await expect(drawn(page, /^Parts of the chapter pipeline could not be read/)).toBeVisible({ timeout: 20_000 });
  const unread = pipeline.getByRole('button', { name: /: (Prep|Proof|Master|QC) .*not read$/ });
  await expect(unread.first()).toBeVisible();
  await unread.first().hover();
  await expect(page.getByRole('tooltip').getByText(/^Not read/)).toBeVisible();
  await page.evaluate(() => ((window as unknown as Record<string, boolean>).__FAILING__ = false));
  await pipeline.getByRole('button', { name: READ_AGAIN }).focus();
  await page.keyboard.press('Enter');
  await expect(unread).toHaveCount(0);
  await expect(pipeline.getByRole('button', { name: READ_AGAIN })).toHaveCount(0);
  await expect(drawn(page, /could not be read/)).toHaveCount(0);
  await expect(pipeline.locator('tbody').locator('a[href], button').first()).toBeFocused();
});

test('Production at 960: after a Retry that works the keyboard is on the first control of the same card (#3850)', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, Record<string, () => Promise<unknown>> | boolean>;
    w.__FAILING__ = true;
    const read = (name: string) => () =>
      w.__FAILING__ ? Promise.reject(new Error('It could not be read.')) : (w.__NARRATION_MOCK_BASE__ as Record<string, () => Promise<unknown>>)[name]!();
    w.__NARRATION_MOCK_OVERRIDES__ = { pickupsList: read('pickupsList'), chapterTrackLinks: read('chapterTrackLinks') };
  });
  await page.goto('/');
  const pickups = page.getByRole('button', { name: 'Read the pickups again' });
  const links = page.getByRole('region', { name: 'Chapter pipeline' }).getByRole('button', { name: READ_AGAIN });
  await expect(pickups).toBeVisible();
  await expect(links).toBeVisible();
  await page.evaluate(() => ((window as unknown as Record<string, boolean>).__FAILING__ = false));
  await pickups.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Next up' }).getByRole('button').first()).toBeFocused();
  await links.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('table', { name: 'Chapter pipeline' }).locator('tbody').locator('a[href], button').first()).toBeFocused();
});

// Master & QC's reads: each failure is said, and its card keeps a Retry until it works (#3850).
for (const [read, card, name, sentence] of [
  ['pickupsList', 'Per-file checks', READ_AGAIN, /^The pickups could not be read\./],
  ['measureState', 'Per-file checks', READ_AGAIN, /^The last check could not be read\./],
  ['exportState', 'Master to spec', 'Read the export again', /^The export could not be read\./],
] as const) {
  test(`Master & QC, ${read}: the Retry moves no control, keeps the keyboard, and hands it to its card once the read works (#3850)`, async ({ page }) => {
    await page.addInitScript((read) => {
      const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: Record<string, () => unknown> };
      w.__NARRATION_MOCK_OVERRIDES__ = {
        [read]: () =>
          w.__READS_WORK__
            ? w.__NARRATION_MOCK_BASE__![read]!()
            : new Promise((_, reject) => setTimeout(() => reject(new Error('It could not be read from this project.')), 300)),
      };
    }, read);
    await page.setViewportSize({ width: 960, height: 640 });
    await page.goto('/master');
    const region = page.getByRole('region', { name: card });
    const button = region.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await expect(drawn(page, sentence)).toBeVisible({ timeout: 20_000 });
    await settlePage(page);
    for (const width of [960, 1440]) {
      await page.setViewportSize({ width, height: 640 });
      const places = (without: boolean) =>
        button.evaluate((el, without) => {
          const slot = el.parentElement!;
          slot.style.display = without ? 'none' : '';
          const boxes = [...document.querySelectorAll('main button, main input')]
            .filter((other) => other !== el)
            .map((other) => {
              const { x, y, width, height } = other.getBoundingClientRect();
              return [other.getAttribute('aria-label') ?? other.textContent, x, y, width, height].join(' ');
            });
          slot.style.display = '';
          return boxes;
        }, without);
      expect(await places(false)).toEqual(await places(true));
    }
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    await expect(drawn(page, sentence)).toBeVisible();
    await page.evaluate(() => ((window as unknown as Record<string, unknown>).__READS_WORK__ = true));
    await page.keyboard.press('Enter');
    await expect(button).toHaveCount(0);
    await expect(drawn(page, sentence)).toHaveCount(0);
    await expect.poll(() => region.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });
}

test('Master & QC, the chapters: Read again moves nothing on the page while it reads (#3850)', async ({ page }) => {
  await refuseSlowly(page, 'manuscriptChapters');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/master?mockMeasure=spread');
  const button = page.getByRole('button', { name: READ_AGAIN });
  await expect(button).toBeVisible();
  await settlePage(page);
  const cards = () => page.evaluate(() => [...document.querySelectorAll('main section')].map((card) => card.getBoundingClientRect().toJSON()));
  const before = await cards();
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  expect(await cards()).toEqual(before);
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  expect(await cards()).toEqual(before);
});

test('Master & QC: a profile the host could not read, so it judges by the default, is said and keeps a Retry (#3850)', async ({ page }) => {
  await page.goto('/master?mockProfileRead=unreadable');
  await expect(drawn(page, /^The delivery profile could not be read\..*Your custom delivery profiles/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: READ_AGAIN })).toBeVisible();
});

// The Story Bible's reads: one Retry in the entries panel, before Filter and Sort, for whichever could not be read.
for (const read of ['extractionList', 'extractionSources', 'extractionScanState'] as const) {
  test(`Story Bible, ${read}: the Retry outlasts the message, keeps the keyboard and moves no button (#3850)`, async ({ page }) => {
    await refuseSlowly(page, read);
    await page.goto('/story-bible');
    const button = page.getByRole('region', { name: 'Entries' }).getByRole('button', { name: READ_AGAIN });
    await expect(button).toBeVisible();
    // The app reads again by itself, so the message waits for the third failure and is not said again (#5046): 12 s until it is said, 20 s until it leaves.
    test.setTimeout(60_000);
    const said = drawn(page, /could not be read\. The app keeps trying/);
    await expect(said).toBeVisible({ timeout: 20_000 });
    await expect(said).toHaveCount(0, { timeout: 25_000 });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();

    await settlePage(page);
    for (const width of [960, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(button).toBeInViewport({ ratio: 1 });
      const places = (without: boolean) =>
        button.evaluate((el, without) => {
          el.style.display = without ? 'none' : '';
          const boxes = [...document.querySelectorAll('main button, main a, main tr')]
            .filter((other) => other !== el)
            .map((other) => {
              const { x, y, width, height } = other.getBoundingClientRect();
              return [other.getAttribute('aria-label') ?? other.textContent, x, y, width, height].join(' ');
            });
          el.style.display = '';
          return boxes;
        }, without);
      expect(await places(false)).toEqual(await places(true));
    }
  });
}

test('Story Bible at 960: with every read failed there is one Retry, and once they work the keyboard is on the first row (#3850)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, Record<string, () => Promise<unknown>> | boolean>;
    w.__FAILING__ = true;
    const read = (name: string) => () =>
      w.__FAILING__ ? Promise.reject(new Error('It could not be read.')) : (w.__NARRATION_MOCK_BASE__ as Record<string, () => Promise<unknown>>)[name]!();
    w.__NARRATION_MOCK_OVERRIDES__ = Object.fromEntries(
      ['extractionList', 'extractionSources', 'extractionScanState', 'guideTypes'].map((name) => [name, read(name)]),
    );
  });
  await page.goto('/story-bible');
  const entries = page.getByRole('region', { name: 'Entries' });
  const button = entries.getByRole('button', { name: READ_AGAIN });
  await expect(button).toBeVisible();
  await expect(entries.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(drawn(page, 'Parts of the Story Bible could not be read. The app keeps trying.')).toHaveCount(1, { timeout: 20_000 });
  await expect(drawn(page, /could not be read/)).toHaveCount(1);
  expect(await page.getByRole('textbox', { name: 'Search entries' }).evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  await page.evaluate(() => ((window as unknown as Record<string, boolean>).__FAILING__ = false));
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveCount(0);
  await expect(entries.locator('tbody :focus')).toHaveCount(1);
  await expect(drawn(page, /could not be read/)).toHaveCount(0);
});

test('Story Bible, a later read of the entries fails: the rows stay, and so does the Retry (#3850)', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/story-bible?mockBibleReads=entries');
  const entries = page.getByRole('region', { name: 'Entries' });
  await expect(entries.getByRole('row').nth(1)).toBeVisible();
  await entries.locator('[data-entry-id]').filter({ hasText: 'White Rabbit' }).first().click();
  // A decision on a suggestion reads the entries again.
  await page.getByRole('button', { name: 'Reject this suggestion', exact: true }).first().click();
  await expect(drawn(page, 'The Story Bible entries could not be read. The app keeps trying.')).toBeVisible({ timeout: 20_000 });
  await expect(entries.getByRole('button', { name: READ_AGAIN })).toBeVisible();
  await expect(entries.getByRole('row').nth(1)).toBeVisible();
});

for (const width of [960, 1440]) {
  test(`Import entries at ${width}: the prompts' Retry moves no button and keeps the keyboard (#3850)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await refuseSlowly(page, 'extractionImportPrompt');
    await page.goto('/story-bible');
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Import entries' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import entries' });
    const places = async () => {
      const boxes = [];
      for (const name of ['Choose a file…', 'Copy prompt', 'Show example']) boxes.push(await dialog.getByRole('button', { name }).boundingBox());
      return boxes;
    };
    await settlePage(page);
    // By its label, which still finds it while the test hides it.
    const button = dialog.getByLabel('Read the prompt and the example again');
    await expect(button).toBeVisible();
    const after = await places();
    await button.evaluate((el) => (el.style.display = 'none'));
    expect(await places()).toEqual(after);
    await button.evaluate((el) => (el.style.display = ''));
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeFocused();
  });
}
// A Retry that says the same message keeps its button: the mouse must not leave the keyboard on it, where it would hold the toast for good (#4295).
test('a mouse press on Retry that fails again leaves no focus on the toast', async ({ page }) => {
  await page.goto('/script?mockCuesRead=fails');
  const retry = page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' });
  await retry.click();
  await expect(retry).toBeVisible();
  await page.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-toast-region]'))).toBe(false);
});
