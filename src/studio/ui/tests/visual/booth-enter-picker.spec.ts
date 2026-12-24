// Enter in the Booth (#4339, owner rule): with a picker open it chooses there and never starts or stops a take; with none open it starts or stops the take and never opens a picker or presses
// another control. And the Booth does not put focus on a control the narrator did not click or Tab to.
import { expect, test, type Page } from '@playwright/test';
import { quiet } from './helpers/exitHold';
import { pastStartGuard } from './helpers/startGuard';
import { boothChapterReady, showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

const ENTERS = ['Enter', 'NumpadEnter'] as const;
const rec = (page: Page) => page.getByText('REC', { exact: true });
const recording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);
const PICKERS = ':is([role="menu"], [role="listbox"], [data-popover-popup]):not([data-ending-style])';
const linkDialog = (page: Page) => page.getByRole('dialog', { name: /is not linked to a track/ });
const linkChip = (page: Page) => page.getByRole('button', { name: 'Not linked to a track' });
const focused = (page: Page) => page.evaluate(() => document.activeElement?.tagName);

async function openBooth(page: Page, query = '?mockVoiceFolders=1'): Promise<void> {
  await page.goto(`/${query}`);
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
}

// The reported flow: a chapter with no track. Each Enter opened the track picker again instead of acting as the take key.
for (const key of ENTERS) {
  test(`${key} on a chapter with no track says why and opens no picker, however often it is pressed`, async ({ page }) => {
    await openBooth(page, '?mockReaperState=no_link');
    // The dialog opens by itself the first time the chapter is seen unlinked.
    await expect(linkDialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(linkDialog(page)).toHaveCount(0);
    await expect.poll(() => focused(page)).toBe('MAIN');
    for (let press = 0; press < 3; press++) {
      await page.keyboard.press(key);
      await expect(page.locator('[data-toast-stack]')).toContainText("Record can't start until");
      await quiet(page);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    // The fix is one press away, on a button the narrator has to choose.
    await page.locator('[data-toast-stack]').getByRole('button', { name: 'Show details' }).click();
    await expect(linkDialog(page)).toBeVisible();
  });
}

test('on a chapter with no track, Space, a click on Record and the chip still open the track picker', async ({ page }) => {
  await openBooth(page, '?mockReaperState=no_link');
  for (const open of [
    () => linkChip(page).click(),
    () => page.keyboard.press('Space'),
    () => page.getByRole('button', { name: /^Record$/ }).click({ force: true }),
  ]) {
    await expect(linkDialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(linkDialog(page)).toHaveCount(0);
    await quiet(page);
    await open();
  }
  await expect(linkDialog(page)).toBeVisible();
});

test('a chip the narrator clicked keeps focus after its dialog, and Enter there opens nothing', async ({ page }) => {
  await openBooth(page, '?mockReaperState=no_link');
  await page.keyboard.press('Escape');
  await linkChip(page).click();
  await page.keyboard.press('Escape');
  await expect(linkChip(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await quiet(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

type Picker = {
  name: string;
  open: (page: Page) => Promise<void>;
  /** Moves the highlight off what is chosen already. */
  highlight: (page: Page) => Promise<void>;
  chosen: (page: Page) => Promise<void>;
};

const chapterButton = (page: Page) => page.getByRole('button', { name: /^Chapter: .*Change chapter/ });

const CHOOSERS: Picker[] = [
  {
    name: 'the chapter list',
    open: (page) => chapterButton(page).click(),
    highlight: async (page) => {
      // The list opens on the current chapter: the arrow moves from there once it has it.
      await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
      await page.keyboard.press('ArrowDown');
    },
    chosen: async (page) => expect(chapterButton(page)).toHaveAccessibleName(/Chapter 2/),
  },
  {
    name: 'the speaker list',
    open: async (page) => {
      const trigger = page.getByRole('button', { name: /^Speaker Hatter\. Change speaker/ });
      await showChapterTop(page, trigger);
      await trigger.click();
    },
    highlight: (page) => page.getByRole('combobox', { name: /Search/ }).fill('Alice'),
    chosen: async (page) => expect(page.getByRole('button', { name: /^Speaker Hatter\. Change speaker/ })).toHaveCount(0),
  },
  {
    name: 'the voice list',
    open: (page) => page.getByRole('button', { name: /^Voice:.*Narrator/ }).click(),
    highlight: (page) => page.keyboard.press('ArrowDown'),
    chosen: async (page) => expect(page.getByRole('button', { name: /^Voice:.*Narrator/ })).toHaveCount(0),
  },
  {
    name: 'the Font select in Text settings',
    open: async (page) => {
      await page.getByRole('button', { name: 'Text settings' }).click();
      await page.getByRole('combobox', { name: 'Font' }).focus();
    },
    // A native select chooses with the arrows; Enter stays with it.
    highlight: async () => {},
    chosen: async (page) => expect(page.getByRole('combobox', { name: 'Font' })).toBeFocused(),
  },
  {
    name: 'the right-click menu',
    open: async (page) => {
      await showChapterTop(page);
      await page.locator('[data-word]').nth(40).click({ button: 'right' });
    },
    highlight: async (page) => {
      const item = page.getByRole('menuitem', { name: /^Bookmark here/ });
      for (let step = 0; step < 14 && !(await item.evaluate((el) => el === document.activeElement)); step++) await page.keyboard.press('ArrowDown');
    },
    chosen: async (page) => expect(page.getByText('Bookmark added.').first()).toBeVisible(),
  },
  {
    name: 'Record options',
    open: async (page) => {
      await page.getByRole('button', { name: 'Record options' }).click();
    },
    // The arrows move and choose in a radio group, so Enter has nothing left to do but stay in the popover.
    highlight: async (page) => {
      await page.getByRole('radio', { name: 'Record', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
    },
    chosen: async (page) => expect(page.getByRole('radio', { name: 'Cold read' })).toBeChecked(),
  },
];

for (const picker of CHOOSERS) {
  for (const key of ENTERS) {
    test(`${key} in ${picker.name} chooses the highlighted item and starts no take`, async ({ page }) => {
      await openBooth(page);
      await picker.open(page);
      await expect(page.locator(PICKERS).first()).toBeVisible();
      await picker.highlight(page);
      await page.keyboard.press(key);
      await picker.chosen(page);
      await quiet(page);
      expect(await recording(page)).toBeFalsy();
      await expect(rec(page)).toHaveCount(0);
    });
  }
}

test('during a take, Enter in an open picker stops nothing; with it closed, Enter stops the take', async ({ page }) => {
  await openBooth(page);
  await page.keyboard.press('Enter');
  await expect(rec(page)).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: 'Text settings' }).click();
  await page.keyboard.press('Enter');
  await quiet(page);
  expect(await recording(page)).toBe(true);
  // Focus opens on the Font select, so Enter may have opened its list: one Escape for each layer.
  await page.keyboard.press('Escape');
  if ((await page.getByRole('dialog').count()) > 0) await page.keyboard.press('Escape');
  await expect(page.locator(PICKERS)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(rec(page)).toHaveCount(0);
});

// A chapter change builds the page again: the control the narrator used keeps the focus, and Enter there is the take.
for (const [how, control, run] of [
  ['Next chapter clicked', 'Next chapter', (page: Page) => page.getByRole('button', { name: 'Next chapter' }).click()],
  [
    'Next chapter pressed with Shift+Enter',
    'Next chapter',
    async (page: Page) => {
      await page.getByRole('button', { name: 'Next chapter' }).focus();
      await page.keyboard.press('Shift+Enter');
    },
  ],
  [
    'a chapter chosen with Enter in the list',
    /^Chapter: .*Change chapter/,
    async (page: Page) => {
      await chapterButton(page).click();
      await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    },
  ],
] as const) {
  test(`${how} keeps the focus, and Enter there is the take`, async ({ page }) => {
    await openBooth(page);
    await run(page);
    await expect(chapterButton(page)).toHaveAccessibleName(/Chapter 2/);
    await expect(page.getByRole('button', { name: control })).toBeFocused();
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await expect(rec(page)).toBeVisible();
    await expect(chapterButton(page)).toHaveAccessibleName(/Chapter 2/);
  });
}

// The second Enter of a double press on a picker row (#4262): the first picks and closes the picker, the second starts nothing and stops nothing.
for (const picker of CHOOSERS.filter((each) => ['the chapter list', 'the speaker list', 'the voice list', 'the right-click menu'].includes(each.name))) {
  for (const gap of [0, 80, 250]) {
    test(`a double Enter on ${picker.name}, ${gap} ms apart, starts no take`, async ({ page }) => {
      await openBooth(page);
      await picker.open(page);
      await picker.highlight(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(gap);
      await page.keyboard.press('Enter');
      await quiet(page);
      expect(await recording(page)).toBeFalsy();
    });
  }
}

test('a double Enter on the voice list during a take does not stop it', async ({ page }) => {
  await openBooth(page);
  await page.keyboard.press('Enter');
  await expect(rec(page)).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Voice:/ }).click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await quiet(page);
  expect(await recording(page)).toBe(true);
});

// The jump menu is a dialog that picks too: the second Enter of a double press neither starts a take nor stops the one running.
for (const running of [false, true]) {
  test(`a double Enter on a jump menu row leaves the take ${running ? 'running' : 'stopped'}`, async ({ page }) => {
    await openBooth(page);
    if (running) {
      await page.keyboard.press('Enter');
      await expect(rec(page)).toBeVisible();
      await pastStartGuard(page);
    }
    await page.keyboard.press('Control+k');
    await page.keyboard.type(running ? 'Bookmark here' : 'Pool of Tears');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await quiet(page);
    expect(Boolean(await recording(page))).toBe(running);
  });
}

// The dialog that opens by itself when the DAW is not connected gives no focus to Record as it closes (the narrator never went there).
test('closing the not-connected dialog leaves focus on the page, and Enter opens no dialog', async ({ page }) => {
  await openBooth(page, '?mockDaw=busy');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => focused(page)).toMatch(/^(MAIN|BODY)$/);
  await page.keyboard.press('Enter');
  await quiet(page);
  await expect(dialog).toHaveCount(0);
});

// Every path that moves focus with no click or Tab of the narrator's. Each ends on the page, and Enter there is the take.
const FOCUS_PATHS: { name: string; run: (page: Page) => Promise<void> }[] = [
  { name: 'opening the Booth', run: async () => {} },
  {
    name: 'the voice list opened by its key, then Escape',
    run: async (page) => {
      await page.keyboard.press('NumpadDecimal');
      await expect(page.getByRole('dialog', { name: 'Voices' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Voices' })).toHaveCount(0);
    },
  },
  {
    name: 'the right-click menu, then Escape',
    run: async (page) => {
      await showChapterTop(page);
      await page.locator('[data-word]').nth(40).click({ button: 'right' });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
    },
  },
  {
    name: 'a chapter change from the jump menu',
    run: async (page) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type('Pool of Tears');
      await page.keyboard.press('Enter');
      await expect(chapterButton(page)).toHaveAccessibleName(/Chapter 2/);
      // Past the double-press hold the pick arms.
      await page.waitForTimeout(600);
    },
  },
  {
    name: 'a take',
    run: async (page) => {
      await page.keyboard.press('Enter');
      await expect(rec(page)).toBeVisible();
      await pastStartGuard(page);
      await page.keyboard.press('Enter');
      await expect(rec(page)).toHaveCount(0);
      await pastStartGuard(page);
    },
  },
];

for (const path of FOCUS_PATHS) {
  test(`after ${path.name}, no control has focus and Enter starts a take`, async ({ page }) => {
    await openBooth(page);
    await path.run(page);
    await expect.poll(() => focused(page)).toMatch(/^(MAIN|BODY)$/);
    await page.keyboard.press('Enter');
    await expect(rec(page)).toBeVisible();
    await expect(page.locator(PICKERS)).toHaveCount(0);
  });
}
