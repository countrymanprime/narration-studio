import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { settlePage } from './helpers/settle';
import { productionDrivers } from './drivers/production';
import { openProduction } from './drivers/shared';

// The Production board's grid, checked from the DOM at the widths the alignment audit found it broken at
// (docs/research/alignment-audit/findings/production.md): one right-hand column for both rows, two columns that end together, the stage
// card's band on its foot, short cards side by side at the tablet width, the header on screen at 390 px and its reason said once.

async function board(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await productionDrivers['on-pace'](page);
}

const card = (page: Page, title: string) => page.getByRole('heading', { level: 2, name: title, exact: true }).locator('xpath=ancestor::section[1]');
const box = async (page: Page, title: string) => (await card(page, title).boundingBox())!;

for (const width of [1440, 1920]) {
  test(`Production / the board's rows share their right-hand column and its columns end together / ${width}`, async ({ page }) => {
    await board(page, width, 2400);
    const check = await box(page, 'Recording check');
    const next = await box(page, 'Next up');
    // XPR2-5: Recording check's edges were 29 px right of Next up's at 1440.
    expect(Math.abs(check.x - next.x), 'Recording check starts where Next up starts').toBeLessThanOrEqual(1);
    expect(Math.abs(check.x + check.width - (next.x + next.width)), 'and ends where it ends').toBeLessThanOrEqual(1);
    // XPR2-15, R4TA-5: the right column ended 120 to 210 px above the pipeline (or 25 px below it at 1920).
    const chart = await box(page, 'Recorded vs plan');
    const pipeline = await box(page, 'Chapter pipeline');
    expect(Math.abs(chart.y + chart.height - (pipeline.y + pipeline.height)), 'the chart card ends with the pipeline card').toBeLessThanOrEqual(1);
    // XPR2-7: the grey legend band stopped 12 to 40 px above the stage card's foot.
    const stage = await box(page, 'Where the book stands');
    const band = (await card(page, 'Where the book stands').getByRole('list').boundingBox())!;
    expect(stage.y + stage.height - (band.y + band.height), 'the legend band sits on the card foot').toBeLessThanOrEqual(2);
  });
}

test('Production / This week and Recording check share a row at the tablet width / 768', async ({ page }) => {
  // XPR2-13: each was a full-width bar with 700 px between a label and its figure.
  await board(page, 768, 1024);
  const week = await box(page, 'This week');
  const check = await box(page, 'Recording check');
  expect(Math.abs(week.y - check.y)).toBeLessThanOrEqual(1);
  expect(week.width).toBeLessThan(400);
});

test('Production / the header stays on screen at 390 px and says why Start session is off once / 390', async ({ page }) => {
  // XPR2-2: Start session ran off the right edge while the timer runs; XPR2-9: the same reason in the header and in Next up.
  // REAPER not connected, so Start session is off with the DAW's own sentence.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date(2026, 8, 26, 9, 0, 0) });
  await openProduction(page, '?mockProduction=on-pace&mockDawConnected=0');
  const start = (await page.getByRole('button', { name: 'Start session' }).boundingBox())!;
  expect(start.x + start.width).toBeLessThanOrEqual(390 - 16 + 1);
  await expect(page.getByText('REAPER is not connected to this app.', { exact: false })).toHaveCount(1);
});

for (const width of [1440, 1920]) {
  test(`Production / a long book stretches the pipeline board, not the plan chart / ${width}`, async ({ page }) => {
    // Owner report, #2251: the schedule chart ("Recorded vs plan", with "Open schedule") scaled with the chapter list and looked horrible on a
    // large screen; the chapter pipeline is meant to grow with the book, so only the chart is capped.
    await page.setViewportSize({ width, height: 1080 });
    await openProduction(page, '?mockChapters=40&mockProduction=on-pace');
    const chart = await box(page, 'Recorded vs plan');
    const pipeline = await box(page, 'Chapter pipeline');
    expect(pipeline.height, 'the pipeline board keeps its natural height: 40 chapters are far taller than a screen').toBeGreaterThan(1500);
    expect(chart.height, 'the chart card stops growing').toBeLessThanOrEqual(28 * 16 + 1);
    expect(chart.height, 'and is still a chart, not a strip').toBeGreaterThan(260);
  });
}

// The Rec. and Est. headers' label and info mark inside their cells is layout rule C1 (lib/layoutScan.ts), which every catalogued
// Production state is scanned with, light and dark, at the desktop and small-desktop widths.

// #3443: a figure of hours is written with its units ("2h 11m", "516h 17m"); its value must never break inside it (it was drawn "2h" over "11m" over "/ 3h 08m" at 1280 and 1440), and at the
// small sizes no tile is cut off. The unit may move under the value, whole.
for (const size of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 500 },
  { width: 320, height: 300 },
] as const) {
  test(`Production / every figure's value is on one line and no tile is cut off / ${size.width}x${size.height}`, async ({ page }) => {
    await board(page, size.width, size.height);
    const tiles = await page
      .getByRole('list', { name: 'Production figures' })
      .locator('button')
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const value = button.querySelector<HTMLElement>('.font-medium > span');
          if (!value) return null;
          const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
          const box = value.getBoundingClientRect();
          const edge = button.getBoundingClientRect();
          return {
            text: value.textContent,
            lines: Math.round(box.height / line),
            cut: value.scrollWidth > button.clientWidth - 2 || box.right > edge.right + 0.5,
          };
        }),
      );
    const drawn = tiles.filter((tile): tile is NonNullable<typeof tile> => tile !== null);
    expect(drawn.length).toBeGreaterThanOrEqual(5);
    for (const tile of drawn) {
      expect(tile.lines, `"${tile.text}" is on one line`).toBe(1);
      expect(tile.cut, `"${tile.text}" is cut off by its tile`).toBe(false);
    }
    // A button centres its content: when one tile's figure wraps and is taller, the eyebrows of the tiles in a row must still stand at one height.
    const eyebrows = await page
      .getByRole('list', { name: 'Production figures' })
      .locator('li')
      .evaluateAll((items) =>
        items.map((item) => {
          const label = item.querySelector<HTMLElement>('button > div > div');
          return {
            row: Math.round(item.getBoundingClientRect().top),
            top: Math.round((label?.getBoundingClientRect().top ?? 0) - item.getBoundingClientRect().top),
          };
        }),
      );
    for (const row of new Set(eyebrows.map((e) => e.row))) {
      const heights = new Set(eyebrows.filter((e) => e.row === row).map((e) => e.top));
      expect([...heights], 'the eyebrows of a row stand at one height').toHaveLength(1);
    }
  });
}

// #3443: a marked figure is read as "4 hours 35 minutes" by a screen reader through a hidden copy; copying a tile must give only what is drawn ("4h 35m left"),
// not "4h 35m4 hours 35 minutesleft".
test('Production / copying a tile gives the drawn figure, not its spoken copy / 1440x900', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await board(page, 1440, 900);
  const tile = page.getByRole('list', { name: 'Production figures' }).locator('li', { hasText: 'Recording' }).first();
  await tile.waitFor();
  await tile.evaluate((li) => {
    const range = document.createRange();
    range.selectNodeContents(li);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.press('ControlOrMeta+C');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/\d+h \d{2}m/);
  expect(copied, 'the spoken copy is not copied').not.toMatch(/hours?|minutes?/);
});

// #3443: "<0h 01m" is 7 characters, about 55 px, and a figure cell is 64 px (Est.) or 72 px (Rec.) wide. At every size, in the default mock (Opening credits' Est.
// is under a minute) and in the linked one (Rec. says "Several tracks" and "Track missing" in words), each Rec. and Est. figure is whole inside its cell, centred
// under its header, and clear of the next column.
for (const query of ['?mockProduction=on-pace', '?mockProduction=linked']) {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1100, height: 800 },
    { width: 1024, height: 768 },
    { width: 320, height: 300 },
  ] as const) {
    test(`Production / the pipeline's Rec. and Est. figures stay inside their cells (${query.slice(1)}, ${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size);
      await openProduction(page, query);
      const table = page.getByRole('table', { name: 'Chapter pipeline' });
      await table.scrollIntoViewIfNeeded();
      const result = await table.evaluate((el) => {
        const found: string[] = [];
        let figures = 0;
        for (const row of el.querySelectorAll('tbody tr')) {
          const cells = [...row.children] as HTMLElement[];
          for (const index of [1, 2]) {
            const cell = cells[index];
            const content = cell?.firstElementChild as HTMLElement | null;
            if (!cell || !content) continue;
            const text = (content.textContent ?? '').trim();
            const range = document.createRange();
            // The drawn figure: a hidden spoken copy (`sr-only`, absolutely positioned) is not what is measured.
            range.selectNodeContents(content.querySelector('[aria-hidden="true"]') ?? content);
            const box = range.getBoundingClientRect();
            const edge = cell.getBoundingClientRect();
            figures += 1;
            if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5)
              found.push(
                `"${text}" (${index === 1 ? 'Rec.' : 'Est.'}) is past its cell: ${Math.round(box.left - edge.left)} px left, ${Math.round(edge.right - box.right)} px right`,
              );
            if (/\d+h \d\dm|<0h 01m/.test(text) && Math.abs(box.left - edge.left - (edge.right - box.right)) > 2)
              found.push(`"${text}" is not centred in its cell`);
          }
        }
        return { found, figures };
      });
      expect(result.figures, 'the figure cells are drawn').toBeGreaterThan(10);
      expect(result.found).toEqual([]);
    });
  }
}

// #4304: Next up's Pickup session row names a few chapters; past that it is a count, "12 chapters", that opens the headings one to a line (?mockPickupChapters=many puts an open pickup in every chapter).
// The row is one short line closed; opened, the list is bounded and scrolls inside the card, so nothing is covered (it is not a floating hint), every heading is reachable, and Review pickups still works.
for (const scheme of ['light', 'dark'] as const) {
  for (const width of [1440, 1100, 960]) {
    test(`Production / Next up's Pickup session row is one line and its list covers nothing / ${width} ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 700 });
      await openProduction(page, '?mockPickupChapters=many');
      const row = page.getByRole('list', { name: 'Next up' }).getByRole('listitem').filter({ hasText: 'Pickup session' });
      // The pointer waits at the page's top right edge, not at 0,0: a scroll there would hover the nav rail, which then opens over the page.
      await page.mouse.move(width - 2, 2);
      await expect(row).not.toContainText('match mic');
      const count = row.getByRole('button', { name: /^\d+ chapters$/ });
      await expect(count).toHaveAttribute('aria-expanded', 'false');
      const line = parseFloat(await count.evaluate((el) => getComputedStyle(el).lineHeight)) || 20;
      expect((await count.boundingBox())!.height, 'the closed row is one line').toBeLessThan(line * 2);
      const next = (await card(page, 'Next up').boundingBox())!;
      expect(await row.evaluate((li) => li.scrollWidth <= li.clientWidth + 1), 'nothing runs sideways').toBe(true);
      // Keyboard: the count is a tab stop that opens with Enter and shows the headings, one to a line, in a box that scrolls.
      await count.focus();
      await page.keyboard.press('Enter');
      await expect(count).toHaveAttribute('aria-expanded', 'true');
      const list = row.getByRole('list', { name: 'Chapters with open pickups' });
      await expect(list.getByRole('listitem')).toHaveCount(12);
      const panel = list.locator('xpath=..');
      // Keyboard focus on the scrolling list is visible while the fade is on: the fade is a mask, which would clip the global ring drawn just outside the panel's box, so the primitive lays the mask
      // past the box (#4304). Read in the pixels: the strip just left of the box, where the ring is, is drawn in the ring's colour.
      await panel.focus();
      await expect(panel).toHaveAttribute('data-more-below', '');
      const ring = await panel.evaluate((el) => {
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, color: style.outlineColor, mask: style.maskImage };
      });
      expect(ring.style, 'the focused list has the global ring').not.toBe('none');
      expect(ring.mask, 'while the fade is on').not.toBe('none');
      const at = (await panel.boundingBox())!;
      await page.mouse.move(width - 2, 2);
      const strip = await page.screenshot({ clip: { x: at.x - 3, y: at.y + at.height / 2, width: 1, height: 1 } });
      const { data } = await sharp(strip).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const want = ring.color.match(/\d+/g)!.slice(0, 3).map(Number);
      expect(
        Array.from(data).map((v, i) => Math.abs(v - want[i]!)),
        'the ring is drawn beside the box while the fade is on',
      ).toEqual([0, 0, 0]);
      const box = (await panel.boundingBox())!;
      expect(box.height, 'the list is bounded').toBeLessThanOrEqual(10 * 16 + 1);
      expect(box.x + box.width, 'and stays inside its card').toBeLessThanOrEqual(next.x + next.width + 0.5);
      expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight), 'it scrolls inside itself').toBe(true);
      // Every heading is reachable: the last one scrolls into the box and into the window.
      const last = list.getByRole('listitem').last();
      await last.scrollIntoViewIfNeeded();
      const inBox = await last.evaluate((li) => {
        const parent = li.closest('[data-panel], div')!.getBoundingClientRect();
        const at = li.getBoundingClientRect();
        return at.top >= parent.top - 1 && at.bottom <= parent.bottom + 1 && at.bottom <= window.innerHeight + 1;
      });
      expect(inBox, 'the last heading can be read').toBe(true);
      // Nothing is covered: the middle of every button in the row and of its card's controls answers to itself.
      for (const button of await card(page, 'Next up').getByRole('button').all()) {
        const hit = await button.evaluate((el) => {
          // Centred in the window, clear of the sticky header, so only something laid over the button can be on top of it.
          el.scrollIntoView({ block: 'center' });
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return top === el || el.contains(top) ? 'clear' : `covered by ${top?.tagName} ${top?.className.slice(0, 40)} over ${el.textContent}`;
        });
        expect(hit, 'a button in Next up has nothing over it').toBe('clear');
      }
      await row.getByRole('button', { name: 'Review pickups' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Pickups' })).toBeVisible();
    });
  }
}

// #3799: a heading of any length (10,000 characters with no break) is cut to three lines in Next up, so it cannot push the pipeline off the screen. The text is put in the drawn heading: no mock book has such a chapter being recorded.
for (const width of [320, 720, 1440]) {
  test(`Production / a very long chapter name does not grow Next up or push the pipeline / ${width}`, async ({ page }) => {
    await board(page, width, 900);
    const heading = card(page, 'Next up').getByTitle(/^Finish recording /);
    const pipeline = card(page, 'Chapter pipeline');
    const top = async () => (await pipeline.boundingBox())!.y - (await card(page, 'Next up').boundingBox())!.y;
    const before = await top();
    const line = parseFloat(await heading.evaluate((el) => getComputedStyle(el).lineHeight));
    await heading.evaluate((el) => (el.textContent = `Finish recording ${'x'.repeat(10_000)}`));
    expect((await heading.boundingBox())!.height, 'the heading is at most three lines').toBeLessThanOrEqual(3 * line + 1);
    expect((await top()) - before, 'the pipeline moves by two lines at most').toBeLessThanOrEqual(2 * line + 1);
    expect(await card(page, 'Next up').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'nothing runs sideways').toBe(true);
  });
}

// #4312: Recording check's chapter names open in the card from a button, as Next up's do, so nothing floats over a control.
test('Production / Recording check lists its chapters in the card and covers nothing / 960', async ({ page }) => {
  await board(page, 960, 700);
  const check = card(page, 'Recording check');
  for (const name of [/^Checked, as of last save \d+$/, /^Out of date \d+$/, /^Not checked yet \d+$/]) await check.getByRole('button', { name }).click();
  for (const button of await page.getByRole('main').getByRole('button').all()) {
    if (!(await button.isVisible())) continue;
    const hit = await button.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === el || el.contains(top) ? 'clear' : `covered by ${top?.tagName} ${top?.textContent?.slice(0, 40)} over ${el.textContent}`;
    });
    expect(hit).toBe('clear');
  }
});
