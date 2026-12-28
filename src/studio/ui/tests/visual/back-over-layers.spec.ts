// Back and Forward with something over the page (#4771): the top panel, dialog or popover closes and the page stays, a question stays up, one press is one step, and
// the next Back leaves with the usual questions. The mouse's buttons are sent as the browser sends them (CDP), and the browser's own Back with `goBack`.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';
import { boothDrivers } from './drivers/booth';
import { deliveryDrivers } from './drivers/delivery';
import { editingDrivers } from './drivers/editing';
import { engineDrivers } from './drivers/engine';
import { masterDrivers } from './drivers/master';
import { settingsDrivers } from './drivers/settings';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const path = (page: Page) => new URL(page.url()).pathname;
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Audio engine' });
const settings = (page: Page) => page.getByRole('dialog', { name: 'Text settings' });
const stopQuestion = (page: Page) => page.getByRole('alertdialog', { name: 'Stop recording?' });
const altLeft = (page: Page) => page.keyboard.press('Alt+ArrowLeft');
/** Longer than the half second a second press is ignored for. */
const aLaterPress = (page: Page) => page.waitForTimeout(700);

async function mouseButton(page: Page, button: 'back' | 'forward'): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const at = { x: 700, y: 450, button, clickCount: 1 } as const;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
  await cdp.detach();
}

const backs: [string, (page: Page) => Promise<unknown>][] = [
  ['Alt+Left', altLeft],
  ['Alt+Right', (page) => page.keyboard.press('Alt+ArrowRight')],
  ['the mouse back button', (page) => mouseButton(page, 'back')],
  ['the mouse forward button', (page) => mouseButton(page, 'forward')],
  ["the browser's Back", (page) => page.evaluate(() => window.history.back())],
];

async function booth(page: Page, take: boolean): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  const record = page.getByRole('button', { name: /^Record$/ });
  await expect(record).toBeEnabled();
  if (!take) return;
  await record.click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
}

const layers = [
  {
    name: 'the engine panel',
    open: async (page: Page) => {
      await page.getByRole('button', { name: /^Recording setup: REAPER/ }).click();
      await expect(panel(page)).toBeVisible();
    },
    layer: panel,
  },
  {
    name: 'a popover',
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Text settings' }).click();
      await expect(settings(page)).toBeVisible();
    },
    layer: settings,
  },
];

for (const take of [false, true]) {
  for (const { name, open, layer } of layers) {
    for (const [way, back] of backs) {
      test(`${way} closes ${name} and stays in the Booth${take ? ', during a take' : ''}`, async ({ page }) => {
        await booth(page, take);
        await open(page);
        await back(page);
        await expect(layer(page)).toHaveCount(0);
        await expect.poll(() => path(page)).toBe('/booth');
        await expect(stopQuestion(page)).toHaveCount(0);
        if (take) await expect(stop(page)).toBeVisible();
      });
    }
  }

  test(`a fast double press closes the panel and never leaves the Booth${take ? ', during a take' : ''}`, async ({ page }) => {
    await booth(page, take);
    await layers[0]!.open(page);
    await altLeft(page);
    await altLeft(page);
    await expect(panel(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(path(page)).toBe('/booth');
    await expect(stopQuestion(page)).toHaveCount(0);
  });

  test(`a held Alt+Left closes the panel and no more${take ? ', during a take' : ''}`, async ({ page }) => {
    await booth(page, take);
    await layers[0]!.open(page);
    await page.keyboard.down('Alt');
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(700);
    // A second `down` of a key already down is its auto-repeat.
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('Alt');
    await expect(panel(page)).toHaveCount(0);
    expect(path(page)).toBe('/booth');
    await expect(stopQuestion(page)).toHaveCount(0);
  });
}

test('twice slowly during a take: the panel closes, then "Stop recording?" is asked, and a third Back leaves it asking', async ({ page }) => {
  await booth(page, true);
  await layers[0]!.open(page);
  await altLeft(page);
  await expect(panel(page)).toHaveCount(0);
  await aLaterPress(page);
  await altLeft(page);
  await expect(stopQuestion(page)).toBeVisible();
  for (const [, back] of backs) {
    await aLaterPress(page);
    await back(page);
    // Time for a move to happen, were one to.
    await page.waitForTimeout(300);
    await expect(stopQuestion(page)).toBeVisible();
    expect(path(page)).toBe('/booth');
  }
  // The take still runs behind it.
  expect(await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording)).toBe(true);
});

test('with no take, the second Back leaves the page', async ({ page }) => {
  await booth(page, false);
  await layers[1]!.open(page);
  await altLeft(page);
  await expect(settings(page)).toHaveCount(0);
  await aLaterPress(page);
  await altLeft(page);
  await expect.poll(() => path(page)).toBe('/');
});

test('a form with typed text asks first, as Escape does, and the question stays at the next Back', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Schedule');
  await page.getByRole('button', { name: 'Add milestone', exact: true }).first().click();
  const form = page.getByRole('dialog', { name: 'Add milestone' });
  await form.getByRole('textbox').first().fill('Send the first fifteen minutes');
  await altLeft(page);
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  const title = await question.getByRole('heading').textContent();
  await aLaterPress(page);
  await altLeft(page);
  await aLaterPress(page);
  await mouseButton(page, 'back');
  await expect(question.getByRole('heading')).toHaveText(title!);
  expect(path(page)).toBe('/schedule');
});

// The dialogs that once dropped it (#4826), each opened the way its page opens it, with a text box of its own.
const forms: { name: string; open: (page: Page) => Promise<void>; layer: (page: Page) => Locator; field: string; asks: string }[] = [
  {
    name: 'Who is in this chapter',
    open: boothDrivers['voices-who-is-in']!,
    layer: (page) => page.getByRole('dialog', { name: 'Who is in Num 7?' }),
    field: 'Track name',
    asks: 'Discard your choices?',
  },
  {
    name: 'Replace audio',
    open: editingDrivers['replace-dialog']!,
    layer: (page) => page.getByRole('dialog', { name: /with another narrator's audio$/ }),
    field: 'Name another narrator',
    asks: 'Discard this replacement?',
  },
  {
    name: 'Embed chapter tags',
    open: deliveryDrivers['chapter-tags-idle']!,
    layer: (page) => page.getByRole('dialog', { name: 'Embed chapter tags' }),
    field: 'Combined book MP3 to add chapters to',
    asks: 'Discard what you entered?',
  },
  {
    name: 'Prepare chapter render',
    // From the second page of the visit: on its first there is no page of the app to go back to, and the browser's Back leaves the app.
    open: async (page) => {
      await goToPage(page, 'Schedule');
      await engineDrivers['render-config-prefilled']!(page);
    },
    layer: (page) => page.getByRole('dialog', { name: 'Prepare chapter render' }),
    field: 'Output folder',
    asks: 'Discard your change to the output folder?',
  },
  {
    name: 'the mastering approval',
    open: masterDrivers['to-spec-approve-macro']!,
    layer: (page) => page.getByRole('alertdialog', { name: 'Approve this render?' }),
    field: 'Macro',
    asks: 'Discard the macro name?',
  },
  {
    name: 'Define how you mark up',
    open: settingsDrivers['marks-dialog']!,
    layer: (page) => page.getByRole('dialog', { name: 'Define how you mark up' }),
    field: 'Mark name',
    asks: 'Unsaved changes',
  },
];
for (const { name, open, layer, field, asks } of forms) {
  test(`${name}: Escape and every Back ask before typed text goes, and Discard closes it on the same page`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await open(page);
    const at = path(page);
    const dialog = layer(page);
    const box = dialog.getByLabel(field, { exact: true }).first();
    await box.fill('Typed keep me');
    const question = page.getByRole('alertdialog', { name: asks });
    for (const leave of [(on: Page) => on.keyboard.press('Escape'), ...backs.map(([, back]) => back)]) {
      await aLaterPress(page);
      await leave(page);
      await expect(question.getByRole('button', { name: 'Keep editing' })).toBeFocused();
      await question.getByRole('button', { name: 'Keep editing' }).click();
      await expect(question).toHaveCount(0);
      await expect(box).toHaveValue('Typed keep me');
      await expect(box).toBeFocused();
    }
    await aLaterPress(page);
    await altLeft(page);
    await question.getByRole('button', { name: 'Discard' }).click();
    await expect(dialog).toHaveCount(0);
    expect(path(page)).toBe(at);
  });
}

test('Discard in Define how you mark up saves nothing, and Save keeps the name', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await settingsDrivers['marks-dialog']!(page);
  const dialog = page.getByRole('dialog', { name: 'Define how you mark up' });
  const name = dialog.getByLabel('Mark name').first();
  const was = await name.inputValue();
  const question = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  for (const [answer, reads] of [
    ['Discard', was],
    ['Save', 'Typed keep me'],
  ] as const) {
    await name.fill('Typed keep me');
    await page.keyboard.press('Escape');
    await question.getByRole('button', { name: answer }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: /^Edit marks/ }).click();
    await expect(name).toHaveValue(reads);
  }
});

// The question and the dialog must not go in the same pass, or the keyboard lands on the page (#4826).
for (const choice of ['Discard', 'Save']) {
  test(`${choice} in the Edit marks question gives the keyboard back to Edit marks…`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await settingsDrivers['marks-dialog']!(page);
    const dialog = page.getByRole('dialog', { name: 'Define how you mark up' });
    await dialog.getByLabel('Mark name').first().fill('Typed');
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog', { name: 'Unsaved changes' }).getByRole('button', { name: choice }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit marks…' })).toBeFocused();
  });
}
