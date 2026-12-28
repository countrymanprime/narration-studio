import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// The icon rail (below 1360 CSS px): every icon is centred in the rail's 64 px (63 inside its border), where it stays when the rail opens
// on hover, and the group headings draw as rules. The wide rail and the drawer draw no rule. Geometry, so it needs a real browser.
const RAIL = '[data-nav-rail]';

async function iconOffsets(page: import('@playwright/test').Page) {
  return page.evaluate((rail) => {
    const panel = document.querySelector(`${rail} > div`)!.getBoundingClientRect();
    const centre = panel.left + (panel.width - 1) / 2;
    return [...document.querySelectorAll(`${rail} button`)].map((button) => {
      const icon = button.querySelector('svg')!.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      return {
        name: button.getAttribute('aria-label') ?? button.textContent,
        x: icon.left + icon.width / 2,
        dx: icon.left + icon.width / 2 - centre,
        dy: icon.top + icon.height / 2 - (box.top + box.height / 2),
      };
    });
  }, RAIL);
}

for (const width of [1100, 860]) {
  test(`Navigation rail / icons centred and group rules drawn / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.mouse.move(width - 2, 600);
    const collapsed = await iconOffsets(page);
    expect(collapsed.length).toBeGreaterThan(8);
    for (const item of collapsed) {
      expect(Math.abs(item.dx), `${item.name} horizontal offset`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(item.dy), `${item.name} vertical offset`).toBeLessThanOrEqual(0.5);
    }
    const rules = await page.evaluate(
      (rail) =>
        [...document.querySelectorAll(`${rail} [role="group"] > .section-label`)].map((heading) => {
          const rule = getComputedStyle(heading, '::after');
          return rule.content !== 'none' && rule.borderTopWidth === '1px';
        }),
      RAIL,
    );
    expect(rules, 'one rule per heading; the first group has none, the mock draws no heading over it').toEqual([true, true, true, true, true]);

    // Opening the rail on hover moves no icon and takes the rules away.
    await page.locator(RAIL).hover({ position: { x: 20, y: 300 } });
    await expect(page.locator(`${RAIL} > div`)).toHaveCSS('width', '236px');
    const opened = await iconOffsets(page);
    expect(opened.map((item) => item.x)).toEqual(collapsed.map((item) => item.x));
    const open = await page.evaluate(
      (rail) => [...document.querySelectorAll(`${rail} [role="group"] > .section-label`)].map((heading) => getComputedStyle(heading, '::after').content),
      RAIL,
    );
    expect(new Set(open), 'the open rail shows headings, not rules').toEqual(new Set(['none']));
  });
}

test('Navigation rail / the wide rail draws headings and no rules / 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  const wide = await page.evaluate(
    (rail) => [...document.querySelectorAll(`${rail} [role="group"] > .section-label`)].map((heading) => getComputedStyle(heading, '::after').content),
    RAIL,
  );
  expect(new Set(wide)).toEqual(new Set(['none']));
});

// Alignment audit XSL-8, R3SL-1: the brand mark, the group names and the nav icons' boxes share one left edge in the wide rail; in the
// opened icon rail the group names start where the (centred) icon boxes do, and the mark stays centred over the icons.
async function railEdges(page: import('@playwright/test').Page) {
  return page.evaluate((rail) => {
    const left = (el: Element) => el.getBoundingClientRect().left;
    const mark = document.querySelector(`${rail} .brand-name`)!.previousElementSibling!;
    const iconBox = document.querySelector(`${rail} nav button svg`)!;
    const heading = document.querySelector(`${rail} [role="group"] > .section-label`)!;
    const markBox = mark.getBoundingClientRect();
    const iconRect = iconBox.getBoundingClientRect();
    return {
      mark: left(mark),
      markCentre: markBox.left + markBox.width / 2,
      icon: iconRect.left,
      iconCentre: iconRect.left + iconRect.width / 2,
      heading: left(heading) + parseFloat(getComputedStyle(heading).paddingLeft),
    };
  }, RAIL);
}

test('Navigation rail / the mark, the group names and the icons share a left edge / 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  const edges = await railEdges(page);
  expect(Math.abs(edges.mark - edges.icon), 'mark vs icon box').toBeLessThanOrEqual(0.5);
  expect(Math.abs(edges.heading - edges.icon), 'group name vs icon box').toBeLessThanOrEqual(0.5);
});

test('Navigation rail / the opened icon rail starts its group names at the icons / 1100', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await page.locator(RAIL).hover({ position: { x: 20, y: 300 } });
  await expect(page.locator(`${RAIL} > div`)).toHaveCSS('width', '236px');
  const edges = await railEdges(page);
  expect(Math.abs(edges.heading - edges.icon), 'group name vs icon box').toBeLessThanOrEqual(0.5);
  expect(Math.abs(edges.markCentre - edges.iconCentre), 'mark centred over the icons').toBeLessThanOrEqual(1);
});

// The rail's sizes, measured on the research mock (docs/research/mockups/research-mock/src/styles/app.css `.nav`, `.grp`, `.brand`):
// 40 px items on a 42 px pitch, a 15 px label, a 20 px icon in a 22 px box, a 36 px group heading, a 50 px brand block, no rule above the foot.
for (const width of [1440, 1100]) {
  test(`Navigation rail / sizes follow the mock / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await settlePage(page);
    const m = await page.evaluate(
      ([rail, width]) => {
        const panel = document.querySelector(`${rail} > div`)!;
        const items = [...panel.querySelectorAll('nav button')] as HTMLElement[];
        const box = (el: Element) => el.getBoundingClientRect();
        const label = getComputedStyle(items[0]);
        const icon = items[0].querySelector('svg')!;
        const heading = panel.querySelectorAll('[role="group"] > .section-label')[1];
        const foot = panel.querySelector('.rail-foot')!;
        return {
          itemH: box(items[0]).height,
          pitch: box(items[1]).top - box(items[0]).top,
          itemFont: width >= 1360 ? label.fontSize : getComputedStyle(panel.querySelector('.rail-foot button')!).fontSize,
          iconFont: getComputedStyle(icon).fontSize,
          iconW: box(icon).width,
          headingH: box(heading).height,
          brandH: panel.firstElementChild!.getBoundingClientRect().height,
          footBorder: getComputedStyle(foot).borderTopWidth,
          firstGroupHeadings: panel.querySelectorAll('[role="group"]:first-child > .section-label').length,
        };
      },
      [RAIL, width] as const,
    );
    expect(m).toMatchObject({ itemH: 40, pitch: 42, iconFont: '20px', iconW: 22, headingH: 36, brandH: 50, footBorder: '0px', firstGroupHeadings: 0 });
    if (width >= 1360) expect(m.itemFont).toBe('15px');
  });
}

// The rail gives way to the hamburger and drawer below 860 px, the width the mock turns its rail into a tab bar.
test('Navigation rail / the hamburger takes over below 860 px / 859 and 860', async ({ page }) => {
  await page.setViewportSize({ width: 859, height: 800 });
  await page.goto('/');
  await settlePage(page);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await expect(page.locator(RAIL)).toBeHidden();
  await page.setViewportSize({ width: 860, height: 800 });
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeHidden();
  await expect(page.locator(RAIL)).toBeVisible();
});

// The current page is the mock's "bar" highlight (`html[data-hl="bar"] .nav[aria-current="page"]`): --raised fill, --ink label, a 3 px
// --copper bar inset on the left, square on the left and 6 px round on the right. It must read in the icon-only rail too.
for (const width of [1440, 1100]) {
  test(`Navigation rail / the current page draws the accent bar / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Proof');
    await page.mouse.move(width - 2, 600);
    const current = page.locator(`${RAIL} button[aria-current="page"]`);
    await expect(current).toHaveCount(1);
    const style = await current.evaluate((el) => {
      const probe = (token: string) => {
        const p = document.createElement('i');
        p.style.color = `var(${token})`;
        document.body.append(p);
        const c = getComputedStyle(p).color;
        p.remove();
        return c;
      };
      const s = getComputedStyle(el);
      return {
        bg: s.backgroundColor,
        color: s.color,
        radius: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius],
        shadow: s.boxShadow,
        surface2: probe('--surface-2'),
        text: probe('--text'),
        accent: probe('--accent'),
      };
    });
    expect(style.bg).toBe(style.surface2);
    expect(style.color).toBe(style.text);
    expect(style.radius).toEqual(['0px', '6px', '6px', '0px']);
    expect(style.shadow.endsWith(`${style.accent} 3px 0px 0px 0px inset`)).toBe(true);
  });
}

// Alignment audit cause N: the lock took the nav icon's 20 px, and the icon rail hid every count and lock, so a locked page looked
// available below 1360 px. The lock keeps its own 11 px at every width; in the icon rail it and the count sit on the icon's top right
// corner (the count as a dot), and the open rail draws them at the item's end again.
for (const width of [1440, 1100]) {
  test(`Navigation rail / locks and counts stay on show at their own size / ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?mockNoManuscript=1');
    await settlePage(page);
    await page.mouse.move(width - 2, 600);
    const locks = await page.evaluate(
      (rail) =>
        [...document.querySelectorAll(`${rail} [data-nav-lock]`)].map((lock) => {
          const box = lock.getBoundingClientRect();
          const icon = lock.closest('button')!.querySelector('svg')!.getBoundingClientRect();
          return { visible: getComputedStyle(lock).visibility === 'visible' && box.width > 0, height: box.height, beside: box.left >= icon.right - 1 };
        }),
      RAIL,
    );
    expect(locks.length).toBeGreaterThan(0);
    for (const lock of locks) {
      expect(lock.visible).toBe(true);
      expect(lock.height).toBeLessThanOrEqual(12);
      expect(lock.beside).toBe(true);
    }
  });
}

test('Navigation rail / the icon rail draws a page count as a dot on the icon / 1100', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await page.mouse.move(1098, 600);
  const counts = await page.evaluate(
    (rail) =>
      [...document.querySelectorAll(`${rail} [data-nav-count]`)].map((count) => {
        const box = count.getBoundingClientRect();
        return { visible: getComputedStyle(count).visibility === 'visible', width: box.width, height: box.height };
      }),
    RAIL,
  );
  expect(counts.length).toBeGreaterThan(0);
  for (const count of counts) expect(count).toEqual({ visible: true, width: 8, height: 8 });
});

// #4391: in a short window the theme button and Settings were below the rail's edge. They sit in a foot that never scrolls; only the page list
// above it scrolls, tightened first. The Booth is left out: it draws no navigation.
const PAGES = ['Production', 'Schedule', 'Script', 'Story Bible', 'Editing', 'Proof', 'Pickups', 'Master & QC', 'Delivery', 'Settings'] as const;
const LIST = 'nav[aria-label="Primary navigation"]';

async function expectFootAndCurrentOnScreen(page: import('@playwright/test').Page, root: string, name: string) {
  const rail = page.locator(root);
  await expect(rail.getByRole('button', { name: 'Settings' }), `Settings on ${name}`).toBeInViewport({ ratio: 1 });
  await expect(rail.getByRole('button', { name: /theme$/ }), `theme button on ${name}`).toBeInViewport({ ratio: 1 });
  await expect(rail.locator('button[aria-current="page"]'), `the current page on ${name}`).toBeInViewport({ ratio: 1 });
}

const overflow = (page: import('@playwright/test').Page, root: string) =>
  page.locator(`${root} ${LIST}`).evaluate((list) => list.scrollHeight - list.clientHeight);

for (const [width, height] of [
  [960, 640],
  [960, 720],
  [960, 600],
  [1440, 640],
] as const) {
  test(`Navigation rail / a short window keeps Settings and the current page on screen on every page / ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    for (const name of PAGES) {
      await goToPage(page, name);
      await page.mouse.move(width - 2, height / 2);
      await expectFootAndCurrentOnScreen(page, RAIL, name);
      // From 640 high the tightened list needs no scrolling.
      if (height >= 640) expect(await overflow(page, RAIL), `list overflow on ${name}`).toBeLessThanOrEqual(0);
    }
  });
}

test('Navigation rail / a list that still overflows fades at its cut edge and follows a page change / 960x500', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 500 });
  await page.goto('/');
  await settlePage(page);
  const list = page.locator(`${RAIL} ${LIST}`);
  await expect(list).toHaveAttribute('data-more-below', '');
  // A move that is no click in the rail, so only the app can bring the item into view.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Delivery');
  await page.keyboard.press('Enter');
  await expectFootAndCurrentOnScreen(page, RAIL, 'Delivery');
  await list.evaluate((element) => (element.scrollTop = element.scrollHeight));
  await expect(list).not.toHaveAttribute('data-more-below');
});

test('Navigation drawer / a short window keeps Settings and the current page on screen / 800x500', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Delivery');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expectFootAndCurrentOnScreen(page, '[role="dialog"]', 'Delivery');
});

// Zoomed, the smallest window is under 640 px of page: the headings give way, so the last page is not left under the fade (#4391).
for (const height of [600, 580]) {
  test(`Navigation rail / under 640 px every page is in sight from Production / 960x${height}`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height });
    await page.goto('/');
    await settlePage(page);
    const list = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(list.getByRole('button', { name: 'Production' })).toHaveAttribute('aria-current', 'page');
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    await expect(list.getByRole('button', { name: 'Delivery' })).toBeInViewport({ ratio: 1 });
    // The groups keep their names for a screen reader.
    expect(await list.getByRole('group').count()).toBeGreaterThan(3);
    await expect(list.getByRole('group').nth(1)).toHaveAccessibleName(/\S/);
  });
}

test('Navigation rail / the current page stays in sight when the window gets shorter / 1440x900 to 960x500', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Delivery');
  await page.setViewportSize({ width: 960, height: 500 });
  const current = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Delivery' });
  await expect(current).toBeInViewport({ ratio: 1 });
});

test('Navigation rail / at the page height of the smallest window every page is in sight / 944x601', async ({ page }) => {
  await page.setViewportSize({ width: 944, height: 601 });
  await page.goto('/');
  await settlePage(page);
  const list = page.getByRole('navigation', { name: 'Primary navigation' });
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
});
