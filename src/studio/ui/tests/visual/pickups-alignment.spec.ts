import { expect, test, type Page } from '@playwright/test';
import { pickupsDrivers } from './drivers/pickups';
import { settlePage } from './helpers/settle';

// The Pickups table's alignment fixes (alignment audit, #2251), measured in the real app: the table's first column starts under the card
// title (R3PK-1), a tall line's checkbox, time, chip and buttons sit on its first text line (XPK-1), the source and its score never break
// at the dot (XPK-2), the headings stand still between states (XPK-3) and, under the tablet width, a row stacks rather than cutting its
// columns off (XPK-5).
const card = (page: Page) => page.getByRole('region', { name: 'Pickups' });

async function open(page: Page, state: string, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await pickupsDrivers[state]!(page);
}

const headings = (page: Page) =>
  card(page)
    .locator('thead th')
    .evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().left)));

// #3590 (owner, 2026-11-22): a Pickups time is hh:mm:ss ("00:02:11"), so the Time column must hold all of it with the Type chip clear of it.
for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'small-desktop', width: 1024, height: 768 },
]) {
  test(`Pickups / the whole time fits its cell, clear of the type chip / ${size.name}`, async ({ page }) => {
    await open(page, 'list', size.width, size.height);
    const cells = await card(page)
      .locator('tr[data-pk]')
      .evaluateAll((rows) =>
        rows.map((row) => {
          const [, time, type] = [...row.children] as HTMLElement[];
          const range = document.createRange();
          range.selectNodeContents(time!);
          return {
            text: time!.textContent,
            textRight: range.getBoundingClientRect().right,
            typeLeft: type!.getBoundingClientRect().left,
            clipped: time!.scrollWidth > time!.clientWidth,
            typeClipped: type!.scrollWidth > type!.clientWidth,
          };
        }),
      );
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell.text, 'an hh:mm:ss time').toMatch(/^\d\d:\d\d:\d\d$/);
      expect(cell.clipped, cell.text ?? '').toBe(false);
      expect(cell.typeClipped, 'the type chip').toBe(false);
      expect(cell.textRight, cell.text ?? '').toBeLessThanOrEqual(cell.typeLeft);
    }
  });
}

for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'small-desktop', width: 1024, height: 768 },
]) {
  test(`Pickups / the table lines up with its card and its first text line / ${size.name}`, async ({ page }) => {
    await open(page, 'list', size.width, size.height);
    const geometry = await card(page).evaluate((section) => {
      const box = (el: Element | null) => el!.getBoundingClientRect();
      const middle = (el: Element | null) => Math.round(box(el).top + box(el).height / 2);
      const title = section.querySelector('h1')!;
      const row = section.querySelector('tr[data-pk]')!;
      const cells = [...row.children];
      // The line's first text line: the first character's box.
      const range = document.createRange();
      const text = document.createTreeWalker(cells[3]!, NodeFilter.SHOW_TEXT).nextNode()!;
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const first = range.getBoundingClientRect();
      // The source's own name (on main the whole "Speech · 0.97" was one span).
      const source = cells[2]!.querySelector('[data-pickup-source] > span')!;
      return {
        titleLeft: Math.round(box(title).left),
        checkboxLeft: Math.round(box(cells[0]!.querySelector('[role="checkbox"]')).left),
        lineFirst: Math.round(first.top + first.height / 2),
        lineHeight: Math.round(box(cells[3]!).height),
        checkbox: middle(cells[0]!.querySelector('[role="checkbox"]')),
        play: middle(cells[5]!.querySelector('button')),
        sourceLines: Math.round(box(source).height / parseFloat(getComputedStyle(source).lineHeight)),
      };
    });
    expect(Math.abs(geometry.checkboxLeft - geometry.titleLeft), 'the first column starts under the card title').toBeLessThanOrEqual(1);
    expect(geometry.lineHeight, 'the first line is several lines tall').toBeGreaterThan(100);
    expect(Math.abs(geometry.checkbox - geometry.lineFirst), 'the checkbox sits on the first text line').toBeLessThanOrEqual(3);
    expect(Math.abs(geometry.play - geometry.lineFirst), 'the buttons sit on the first text line').toBeLessThanOrEqual(3);
    expect(geometry.sourceLines, '"Speech" is one line, its score under it').toBe(1);
  });

  test(`Pickups / the headings stand still when a line is recorded or left out / ${size.name}`, async ({ page }) => {
    await open(page, 'list', size.width, size.height);
    const list = await headings(page);
    await open(page, 'marked-recorded', size.width, size.height);
    expect(await headings(page), 'after Mark recorded').toEqual(list);
    await open(page, 'session-left-out', size.width, size.height);
    expect(await headings(page), 'after leaving a line out').toEqual(list);
  });
}

test('Pickups / at the reflow width a row stacks with nothing cut off / reflow', async ({ page }) => {
  await open(page, 'list', 390, 844);
  const area = page.getByRole('group', { name: 'Pickups scroll area' });
  const fits = await area.evaluate((element) => {
    const right = element.getBoundingClientRect().right;
    const row = element.querySelector('tr[data-pk]')!;
    const cells = [...row.children].map((cell) => cell.getBoundingClientRect());
    return {
      overflows: element.scrollWidth > element.clientWidth,
      everyCellInside: cells.every((cell) => cell.right <= right + 0.5),
      lineUnderTime: cells[3]!.top >= cells[1]!.bottom - 0.5,
      lineWidth: cells[3]!.width,
    };
  });
  expect(fits.overflows, 'nothing scrolls sideways').toBe(false);
  expect(fits.everyCellInside, 'every cell is inside the card').toBe(true);
  expect(fits.lineUnderTime, 'the line is under its time').toBe(true);
  expect(fits.lineWidth, 'the line has the width of the card').toBeGreaterThan(250);
});

// Stacked, the rows share their columns: a short chip ("Noise") does not pull its row's source and status left of the others (alignment
// audit A3, marked-recorded at 768 and 390 px).
for (const size of [
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'reflow', width: 390, height: 844 },
]) {
  test(`Pickups / stacked rows share their columns / ${size.name}`, async ({ page }) => {
    await open(page, 'marked-recorded', size.width, size.height);
    const lefts = await card(page)
      .locator('tr[data-pk]')
      .evaluateAll((rows) => rows.map((row) => [...row.children].slice(0, 5).map((cell) => Math.round(cell.getBoundingClientRect().left))));
    expect(lefts.length, 'the chapter has several pickups').toBeGreaterThanOrEqual(3);
    for (const column of [1, 2, 3, 4]) {
      const xs = lefts.map((row) => row[column]!);
      expect(Math.max(...xs) - Math.min(...xs), `column ${column + 1} starts at one x (${xs.join(', ')})`).toBeLessThanOrEqual(1);
    }
  });
}

// The source and its score are one line under the type chip (#4362), inside the cell at every width.
for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'reflow', width: 390, height: 844 },
]) {
  test(`Pickups / a source and its score are one line inside their cell / ${size.name}`, async ({ page }) => {
    await open(page, 'marked-recorded', size.width, size.height);
    const sources = await card(page)
      .locator('[data-pickup-source]')
      .evaluateAll((all) =>
        all.map((source) => ({
          text: source.textContent!,
          lines: Math.round(source.getBoundingClientRect().height / parseFloat(getComputedStyle(source).lineHeight)),
          over: source.getBoundingClientRect().right - source.closest('td')!.getBoundingClientRect().right,
        })),
      );
    expect(
      sources.some((source) => source.text.includes('·')),
      'a scored source is listed',
    ).toBe(true);
    for (const source of sources) {
      expect(source.lines, source.text).toBe(1);
      expect(source.over, source.text).toBeLessThanOrEqual(0);
    }
  });
}

// #4362: the line to re-record had the least room on a normal window (208 px of 1440), and below 1180 px Open in Booth sat under the whole list.
for (const size of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]) {
  test(`Pickups / the line to re-record has at least 330 px / ${size.width}x${size.height}`, async ({ page }) => {
    await open(page, 'list', size.width, size.height);
    const line = await card(page)
      .locator('tr[data-pk] > :nth-child(4)')
      .first()
      .evaluate((cell) => cell.getBoundingClientRect().width);
    expect(line).toBeGreaterThanOrEqual(330);
  });
}

test('Pickups / Open in Booth is on screen above the list / 960x600', async ({ page }) => {
  await open(page, 'list', 960, 600);
  const button = page.getByRole('button', { name: /^Open \d+ in Booth$/ });
  await expect(button).toBeInViewport({ ratio: 1 });
  const booth = (await button.boundingBox())!;
  const table = (await card(page).boundingBox())!;
  expect(booth.y + booth.height).toBeLessThanOrEqual(table.y);
});

// The docked card starts and stays level with the list (#4403: the sticky offset added to the page's own gutter and put it 16 px low).
test('Pickups / the docked session card is level with the list / 1440x900', async ({ page }) => {
  await open(page, 'list', 1440, 900);
  const tops = () =>
    page.evaluate(() => {
      const list = document.querySelector('section[aria-label="Pickups"]')!;
      const panel = [...document.querySelectorAll('section')].find((section) => section.querySelector('h2')?.textContent === 'Pickup session')!;
      return [Math.round(list.getBoundingClientRect().top), Math.round(panel.getBoundingClientRect().top)];
    });
  const [list, panel] = await tops();
  expect(panel).toBe(list);
});

// Unticking the last line must not move the list: the next click on a checkbox would miss (#4403).
// 640 and 670 px are where the band is about to wrap.
for (const width of [640, 670, 960]) {
  test(`Pickups / unticking every line leaves the first row where it was / ${width}x640`, async ({ page }) => {
    await open(page, 'list', width, 640);
    const row = card(page).locator('tr[data-pk]').first();
    const top = async () => (await row.boundingBox())!.y;
    const before = await top();
    const ticked = card(page).locator('tr[data-pk] [role="checkbox"][aria-checked="true"]');
    while ((await ticked.count()) > 0) await ticked.first().click();
    await expect(page.getByText('no lines', { exact: true })).toBeVisible();
    expect(await top()).toBe(before);
    await expect(page.getByRole('button', { name: 'Open 0 in Booth' })).toHaveAccessibleDescription('No lines in the session: tick a line to include it.');
  });
}

// The "Recorded" pill, and the words under it, ran under the Play button: the actions reach back into the Status column.
for (const width of [960, 1180, 1280, 1440]) {
  test(`Pickups / nothing in the Status cell reaches Play / ${width}x800`, async ({ page }) => {
    await open(page, 'marked-recorded', width, 800);
    await expect(card(page).getByText('Not in the DAW yet').first()).toBeVisible();
    const gaps = await card(page)
      .locator('tr[data-pk]')
      .evaluateAll((rows) =>
        rows.flatMap((row) => {
          const play = row.children[5]!.querySelector('button')!.getBoundingClientRect();
          // Every line of text in the cell and the pill's own box, not the pill alone.
          const cell = row.children[4]!;
          const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          const boxes = [cell.querySelector('span > *')!.getBoundingClientRect()];
          for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(node);
            boxes.push(...range.getClientRects());
          }
          return boxes.filter((box) => box.width > 0 && box.bottom > play.top && box.top < play.bottom).map((box) => play.left - box.right);
        }),
      );
    expect(gaps.length, 'the status is drawn beside Play').toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
  });
}

// A speech check's "Extra words" was squeezed, and a long note type, the host's own words, printed over the line.
for (const width of [960, 1180, 1280, 1440]) {
  test(`Pickups / a type chip holds its words inside its cell / ${width}x900`, async ({ page }) => {
    await open(page, 'list', width, 900);
    const chip = card(page).locator('tr[data-pk] > :nth-child(3) > span:first-child > *').first();
    for (const label of ['Extra words', 'Mouth click', 'Pronunciation', 'Inconsistent', 'Pronunciation of a very long name']) {
      const over = await chip.evaluate((element, words) => {
        element.textContent = words;
        const range = document.createRange();
        range.selectNodeContents(element);
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const left = box.left + parseFloat(style.paddingLeft);
        const right = box.right - parseFloat(style.paddingRight);
        const text = [...range.getClientRects()];
        return {
          pastPadding: Math.max(...text.map((line) => Math.max(left - line.left, line.right - right))),
          lines: new Set(text.map((line) => Math.round(line.top))).size,
          pastCell: box.right - element.closest('td')!.getBoundingClientRect().right,
        };
      }, label);
      if (!label.includes(' of ')) expect(over.lines, label).toBe(1);
      expect(over.pastPadding, label).toBeLessThanOrEqual(0.5);
      expect(over.pastCell, label).toBeLessThanOrEqual(0);
    }
  });
}
