// Issue #4963: every Retry is pressed with Enter while its read fails, fails again and works, and a further Enter starts nothing. T in the
// Editing page says what is known of a line's takes while they are read, after a failed read, and once they are read.
import { expect, test, type Page } from '@playwright/test';
import { clickNav, goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type Mode = 'ok' | 'fail' | 'hold';

/** The named host calls answer as `set` says; every call of theirs is counted. */
async function host(page: Page, names: string[], start: Mode, also: string[] = []): Promise<(name: string, mode: Mode) => Promise<void>> {
  await page.addInitScript(
    ({ names, start, also }) => {
      const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: Record<string, (...args: unknown[]) => Promise<unknown>> };
      const mode: Record<string, string> = Object.fromEntries([...names.map((n) => [n, start]), ...also.map((n) => [n, 'ok'])]);
      const calls: Record<string, number> = {};
      const held: (() => void)[] = [];
      Object.assign(w, { __MODE__: mode, __CALLS__: calls, __HELD__: held });
      w.__NARRATION_MOCK_OVERRIDES__ = Object.fromEntries(
        Object.keys(mode).map((name) => [
          name,
          (...args: unknown[]) => {
            calls[name] = (calls[name] ?? 0) + 1;
            const answer = () => w.__NARRATION_MOCK_BASE__![name]!(...args);
            const settle = () => (mode[name] === 'fail' ? Promise.reject(new Error('The project did not answer.')) : answer());
            return mode[name] === 'hold' ? new Promise<void>((done) => held.push(done)).then(settle) : settle();
          },
        ]),
      );
    },
    { names, start, also },
  );
  return (name, mode) =>
    page.evaluate(
      ([name, mode]) => {
        const w = window as unknown as { __MODE__: Record<string, string>; __HELD__: (() => void)[] };
        w.__MODE__[name!] = mode!;
        if (mode !== 'hold') w.__HELD__.splice(0).forEach((done) => done());
      },
      [name, mode],
    );
}

const calls = (page: Page, name: string) => page.evaluate((name) => (window as unknown as { __CALLS__: Record<string, number> }).__CALLS__[name] ?? 0, name);
const toasts = (page: Page) => page.locator('[data-toast-region] [data-tone]');
/** Enter after the grace a toast's dismissal keeps for a double press. */
const settledEnter = async (page: Page) => {
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
};

async function open(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: width === 960 ? 640 : 900 });
  await page.goto('/');
  await settlePage(page);
}

for (const width of [960, 1440]) {
  test(`Check recordings / the track links Retry reads the links until they are read and never leaves the keyboard on Check / ${width}`, async ({ page }) => {
    const set = await host(page, ['chapterTrackLinks'], 'fail', ['coverageStart']);
    await open(page, width);
    const links = toasts(page).filter({ hasText: 'track links could not be read' });
    await expect(links).toBeVisible();
    await goToPage(page, 'Editing');
    await page
      .getByRole('button', { name: /Check recording/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Check recordings' });
    const check = dialog.getByRole('button', { name: /^Check \d+ chapter/ });
    const first = dialog.getByRole('checkbox').filter({ visible: true }).and(dialog.locator('[data-retry-home] [role="checkbox"]')).first();

    for (const attempt of ['fails', 'fails again', 'works']) {
      if (attempt === 'works') await set('chapterTrackLinks', 'ok');
      await check.focus();
      await page.keyboard.press('F6');
      await expect(links.getByRole('button', { name: 'Retry' })).toBeFocused();
      const before = await calls(page, 'chapterTrackLinks');
      await page.keyboard.press('Enter');
      await expect.poll(() => calls(page, 'chapterTrackLinks'), attempt).toBeGreaterThan(before);
      await expect(first, attempt).toBeFocused();
      if (attempt === 'works') await expect(links).toHaveCount(0);
      else await expect(links, attempt).toHaveCount(1);
      await settledEnter(page);
      await expect(check, 'a second Enter starts nothing').toBeVisible();
      expect(await calls(page, 'coverageStart')).toBe(0);
    }
  });

  for (const [name, what] of [
    ['coverageResult', 'The result could not be read: '],
    ['coverageEngines', 'The transcription models could not be read: '],
  ] as const) {
    test(`Check recordings / ${name} unread says which, with a Retry that keeps the keyboard / ${width}`, async ({ page }) => {
      const set = await host(page, [name], 'fail', ['coverageStart']);
      await open(page, width);
      await goToPage(page, 'Editing');
      await page
        .getByRole('button', { name: /Check recording/ })
        .first()
        .click();
      const dialog = page.getByRole('dialog', { name: 'Check recordings' });
      const line = dialog.getByRole('status').filter({ hasText: what });
      const retry = dialog.getByRole('button', { name: 'Retry' });
      await expect(line).toHaveText(`${what}The project did not answer.`);
      await expect(toasts(page)).toHaveCount(0);
      await retry.focus();
      const box = await line.boundingBox();
      for (const attempt of ['fails', 'fails again']) {
        const before = await calls(page, name);
        await page.keyboard.press('Enter');
        await expect.poll(() => calls(page, name), attempt).toBeGreaterThan(before);
        await expect(retry, attempt).toBeFocused();
        await expect(line).toBeVisible();
        expect(await line.boundingBox()).toEqual(box);
      }
      await set(name, 'ok');
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('button', { name: /^Check \d+ chapter/ })).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]') && document.activeElement?.getAttribute('role') !== 'dialog'))
        .toBe(true);
      await page.keyboard.press('Enter');
      expect(await calls(page, 'coverageStart')).toBe(0);
    });
  }

  test(`Check recordings / a result not read after a run says so in its place, with Retry / ${width}`, async ({ page }) => {
    const set = await host(page, ['coverageResult'], 'ok');
    await open(page, width);
    await goToPage(page, 'Editing');
    await page
      .getByRole('button', { name: /Check recording/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Check recordings' });
    const check = dialog.getByRole('button', { name: /^Check \d+ chapter/ });
    await expect(check).toBeVisible();
    await set('coverageResult', 'fail');
    await check.click();
    const line = dialog.getByRole('status').filter({ hasText: 'The result could not be read: The project did not answer.' });
    await expect(line).toBeVisible({ timeout: 20_000 });
    await set('coverageResult', 'ok');
    await dialog.getByRole('button', { name: 'Retry' }).focus();
    await page.keyboard.press('Enter');
    await expect(line).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Back to chapters' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Check (again|recording)$/ })).not.toBeFocused();
  });

  test(`Check recordings / in a short window the unread result is not under the footer / ${width}`, async ({ page }) => {
    const set = await host(page, ['coverageResult'], 'ok');
    await open(page, width);
    await page.setViewportSize({ width, height: 400 });
    await goToPage(page, 'Editing');
    await page
      .getByRole('button', { name: /Check recording/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Check recordings' });
    const check = dialog.getByRole('button', { name: /^Check \d+ chapter/ });
    await expect(check).toBeVisible();
    await set('coverageResult', 'fail');
    await check.click();
    const retry = dialog.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible({ timeout: 20_000 });
    // The button itself is what is drawn at its middle.
    await expect
      .poll(() =>
        retry.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }),
      )
      .toBe(true);
  });

  test(`This page could not be loaded / Retry keeps the keyboard through failures and leaves it with the page / ${width}`, async ({ page }) => {
    const set = await host(page, ['productionPlan'], 'fail');
    await open(page, width);
    await goToPage(page, 'Schedule');
    const retry = page.getByRole('button', { name: 'Retry' }).and(page.locator('main button'));
    await retry.focus();
    for (const attempt of ['fails', 'fails again']) {
      const before = await calls(page, 'productionPlan');
      await page.keyboard.press('Enter');
      await expect.poll(() => calls(page, 'productionPlan'), attempt).toBeGreaterThan(before);
      await expect(retry, attempt).toBeFocused();
    }
    await set('productionPlan', 'ok');
    await page.keyboard.press('Enter');
    await expect(page.getByText('This page could not be loaded')).toHaveCount(0);
    await expect(page.locator('main')).toBeFocused();
    const before = await calls(page, 'productionPlan');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await calls(page, 'productionPlan')).toBe(before);
  });

  test(`Script / the chapter text's Retry keeps the keyboard, and the text has it when it works / ${width}`, async ({ page }) => {
    const set = await host(page, ['manuscriptParagraphs'], 'fail');
    await open(page, width);
    await clickNav(page, 'Script');
    const retry = page.getByRole('region').getByRole('button', { name: 'Retry' }).first();
    await retry.focus();
    for (const attempt of ['fails', 'fails again']) {
      const before = await calls(page, 'manuscriptParagraphs');
      await page.keyboard.press('Enter');
      await expect.poll(() => calls(page, 'manuscriptParagraphs'), attempt).toBeGreaterThan(before);
      await expect(retry, attempt).toBeFocused();
    }
    await set('manuscriptParagraphs', 'ok');
    await page.keyboard.press('Enter');
    await expect(page.locator('p[data-pid]').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('H2');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test(`Script / Retry on the second chapter's card brings that chapter's heading into view / ${width}`, async ({ page }) => {
    const set = await host(page, ['manuscriptParagraphs'], 'fail');
    await open(page, width);
    await page.setViewportSize({ width, height: 400 });
    await clickNav(page, 'Script');
    const reader = page.getByRole('region', { name: /^Script reader/ });
    await expect(reader.getByRole('button', { name: 'Retry' }).first()).toBeVisible();
    const retry = reader.getByRole('button', { name: 'Retry' }).nth(1);
    await retry.focus();
    // A read that fails again leaves Retry where the narrator can see it.
    for (const attempt of ['fails', 'fails again']) {
      const before = await calls(page, 'manuscriptParagraphs');
      await page.keyboard.press('Enter');
      await expect.poll(() => calls(page, 'manuscriptParagraphs'), attempt).toBeGreaterThan(before);
      await expect(retry, attempt).toBeFocused();
      await expect(retry, attempt).toBeInViewport({ ratio: 1 });
    }
    await set('manuscriptParagraphs', 'ok');
    await page.keyboard.press('Enter');
    await expect(page.locator('p[data-pid]').first()).toBeAttached();
    const heading = page.locator('[data-bound][data-ch] h2:focus');
    await expect(heading).toHaveCount(1);
    await expect(heading).toBeInViewport({ ratio: 1 });
  });

  test(`Proof / the notes' and the pickups' Retry stay after their messages, keep the keyboard and leave it where Enter does nothing / ${width}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const set = await host(page, ['findingsList', 'pickupsList'], 'ok');
    await open(page, width);
    await goToPage(page, 'Proof');
    const list = page.getByRole('region', { name: 'Notes', exact: true });
    const rows = list.locator('tbody tr[data-row]');
    await expect(rows.first()).toBeVisible();
    const listed = await rows.count();
    // Where the list's first row stands in its card: a failed read moves nothing.
    const row = async () => Math.round((await rows.first().boundingBox())!.y - (await list.boundingBox())!.y);
    const stands = await row();
    await set('findingsList', 'fail');
    await list.getByRole('combobox', { name: 'Sort notes' }).selectOption('confidence');
    // Said once the app's own two reads have failed too (#5046).
    const unread = toasts(page).filter({ hasText: 'The notes could not be read. The app keeps trying.' });
    await expect(unread).toHaveCount(1, { timeout: 20_000 });
    await unread.getByRole('button', { name: 'Dismiss message' }).click();
    await expect(unread).toHaveCount(0);
    await expect(rows).toHaveCount(listed);
    const retry = list.getByRole('button', { name: 'Read the notes again' });
    await expect(retry).toBeVisible();
    expect(await row()).toBe(stands);
    await retry.focus();
    const before = await calls(page, 'findingsList');
    await page.keyboard.press('Enter');
    await expect.poll(() => calls(page, 'findingsList')).toBeGreaterThan(before);
    await expect(retry).not.toHaveAttribute('aria-busy', 'true');
    await expect(unread).toHaveCount(0);
    await expect(retry).toBeFocused();
    await set('findingsList', 'ok');
    await page.keyboard.press('Enter');
    await expect(retry).toHaveCount(0);
    await expect(unread).toHaveCount(0);
    await expect(list.getByRole('group', { name: 'Notes scroll area' })).toBeFocused();
    const address = page.url();
    await settledEnter(page);
    expect(page.url()).toBe(address);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // A decision reads the pickups again: unread, the title row keeps a Retry, on the line it had.
    const title = page.getByRole('region', { name: 'Proof', exact: true });
    await rows.first().click();
    await expect(title.getByRole('region', { name: 'Recording check' })).toBeVisible();
    const top = async () => Math.round((await title.getByRole('region', { name: 'Recording check' }).boundingBox())!.y - (await title.boundingBox())!.y);
    const place = await top();
    await set('pickupsList', 'fail');
    await page
      .getByRole('complementary', { name: 'Note' })
      .getByRole('button', { name: /^Defer/ })
      .click();
    const head = title.getByRole('button', { name: 'Read again what could not be read' });
    await expect(toasts(page).filter({ hasText: 'The pickups could not be read' })).toHaveCount(1, { timeout: 20_000 });
    await expect(head).toBeVisible();
    expect(await top()).toBe(place);
    await head.focus();
    await set('pickupsList', 'ok');
    await page.keyboard.press('Enter');
    await expect(head).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Proof tools' })).toBeFocused();
    await settledEnter(page);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  for (const newList of [false, true])
    test(`Proof / the saved hints' ${newList ? 'Start a new list' : 'Retry'} stays in their box, and the keyboard ends in it / ${width}`, async ({ page }) => {
      test.setTimeout(90_000);
      const set = await host(page, ['transcriptHints', 'transcriptSaveHints'], 'hold');
      await open(page, width);
      await page.goto('/proof?chapter=chapter-1');
      await settlePage(page);
      await page.getByRole('button', { name: 'Compare with the script' }).click();
      const hints = page.getByRole('group', { name: 'Vocabulary hints' });
      // The box is as tall while the hints are read, unread and read.
      const height = async () => Math.round((await hints.boundingBox())!.height);
      await expect(hints.getByText('Reading the saved hints…')).toBeVisible();
      const tall = await height();
      await set('transcriptHints', 'fail');
      await expect(hints.getByText('The saved hints could not be read, so none can be added.')).toBeVisible();
      expect(await height()).toBe(tall);
      // Off meanwhile: nothing typed is taken, so nothing saved is replaced.
      await hints.getByRole('textbox').focus();
      await page.keyboard.type('Zeph,');
      await expect(hints.getByRole('textbox')).toHaveValue('');
      expect(await calls(page, 'transcriptSaveHints')).toBe(0);
      await expect(page.getByText(/No hints yet/)).toHaveCount(0);
      const unread = toasts(page).filter({ hasText: 'The saved vocabulary hints could not be read' });
      await expect(unread).toHaveCount(1, { timeout: 20_000 });
      await unread.getByRole('button', { name: 'Dismiss message' }).click();
      const retry = hints.getByRole('button', { name: 'Read the saved hints again' });
      await retry.focus();
      const before = await calls(page, 'transcriptHints');
      await page.keyboard.press('Enter');
      await expect.poll(() => calls(page, 'transcriptHints')).toBeGreaterThan(before);
      await expect(retry).toBeFocused();
      // The way past a damaged file: asked with Cancel focused; the box is on and empty after it, as tall, with the keyboard in it.
      const start = hints.getByRole('button', { name: 'Start a new hints list' });
      const question = page.getByRole('alertdialog', { name: 'Start a new hints list?' });
      await start.click();
      await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(question).toHaveCount(0);
      await expect(start).toBeFocused();
      expect(await calls(page, 'transcriptSaveHints')).toBe(0);
      if (newList) {
        await set('transcriptSaveHints', 'fail');
        await start.click();
        await page.waitForTimeout(600);
        await question.getByRole('button', { name: 'Start new list' }).click();
        await expect(toasts(page).filter({ hasText: 'The new hints list was not saved: The project did not answer.' })).toBeVisible();
        await expect(question).toHaveCount(0);
        await expect(start).toBeVisible();
        await expect(unread).toHaveCount(0);
        await set('transcriptSaveHints', 'ok');
        await start.click();
        await page.waitForTimeout(600);
        await question.getByRole('button', { name: 'Start new list' }).click();
        await expect(question).toHaveCount(0);
      } else {
        await retry.focus();
        await set('transcriptHints', 'ok');
        await settledEnter(page);
      }
      await expect(retry).toHaveCount(0);
      await expect(start).toHaveCount(0);
      await expect(hints.getByRole('textbox')).toBeFocused();
      await expect(hints.getByText(/No hints yet/)).toBeVisible();
      expect(await height()).toBe(tall);
      await expect(toasts(page)).toHaveCount(0);
    });

  test(`Editing / T while a failed read is asked again says only that it is being read / ${width}`, async ({ page }) => {
    const set = await host(page, ['workspaceTakes'], 'fail');
    await open(page, width);
    await goToPage(page, 'Editing');
    const script = page.getByRole('textbox', { name: 'Script with what was heard' });
    const unread = toasts(page).filter({ hasText: 'The takes could not be read' });
    const reading = toasts(page).filter({ hasText: 'The takes are still being read.' });
    await expect(unread).toBeVisible();
    await set('workspaceTakes', 'hold');
    await unread.getByRole('button', { name: 'Retry' }).click();
    await script.focus();
    await page.keyboard.press('t');
    await expect(reading).toBeVisible();
    await expect(unread).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(1);

    await set('workspaceTakes', 'fail');
    await expect(unread).toBeVisible();
    await expect(toasts(page)).toHaveCount(1);

    await set('workspaceTakes', 'hold');
    await unread.getByRole('button', { name: 'Retry' }).click();
    await script.focus();
    await page.keyboard.press('t');
    await expect(reading).toBeVisible();
    await goToPage(page, 'Schedule');
    await expect(reading).toHaveCount(0);
  });

  test(`Editing / T says what is known of the line's takes / ${width}`, async ({ page }) => {
    const set = await host(page, ['workspaceTakes'], 'hold');
    await open(page, width);
    await goToPage(page, 'Editing');
    const script = page.getByRole('textbox', { name: 'Script with what was heard' });
    await script.focus();
    await page.keyboard.press('t');
    await expect(toasts(page).filter({ hasText: 'The takes are still being read.' })).toBeVisible();
    await expect(page.getByText('This line has no takes.')).toHaveCount(0);

    await set('workspaceTakes', 'fail');
    const unread = toasts(page).filter({ hasText: 'The takes could not be read: The project did not answer.' });
    await expect(unread).toBeVisible();
    await expect(toasts(page).filter({ hasText: 'still being read' })).toHaveCount(0);
    await unread.getByRole('button', { name: 'Dismiss message' }).click();
    await expect(unread).toHaveCount(0);
    await script.focus();
    await page.keyboard.press('t');
    await expect(unread).toHaveCount(1);
    await expect(toasts(page)).toHaveCount(1);
    await expect(unread.getByRole('button', { name: 'Retry' })).toBeVisible();

    await set('workspaceTakes', 'ok');
    await unread.getByRole('button', { name: 'Retry' }).click();
    await expect(unread).toHaveCount(0);
    await script.focus();
    await page.keyboard.press('t');
    await expect(
      page
        .locator('[id^="takes-"]')
        .or(toasts(page).filter({ hasText: 'This line has no takes.' }))
        .first(),
    ).toBeVisible();
  });
}
