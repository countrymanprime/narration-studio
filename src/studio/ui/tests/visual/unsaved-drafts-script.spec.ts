// Text typed in the Script rail and not saved (a pronunciation under "Save to my dictionary", a reply to a note, an edit of a message) is asked about when the
// narrator leaves, or goes on to something that replaces the card it is typed in: another rail tab, another word, a lookup from the text (#3400).
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectFits, widenButtons } from './helpers/questionFits';
import { settlePage } from './helpers/settle';
import { goToPage, selectReaderWord } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const unsaved = (page: Page, name: string) => page.getByRole('alertdialog', { name });
const RAIL = 'Words, Story Bible and marks';

/** Looks the word up in the Script page's text, which opens its card on the Words tab, and types how the narrator says it. */
async function typePronunciation(page: Page, word: string, say: string): Promise<Locator> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, word);
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Look up in the dictionary or the Story Bible' }).click();
  const rail = page.locator(`section[aria-label="${RAIL}"]`).first();
  // The card's heading takes the keyboard a moment after it is drawn. A press or a key would call that off, but filling a box and focusing a control
  // from a test are neither, so what follows waits for it: left pending, it took the focus off a rail tab before the next key (#4814).
  await expect(rail.getByRole('heading', { name: word, exact: true })).toBeFocused();
  await rail.getByLabel(`Pronunciation of ${word} for my dictionary`).fill(say);
  return rail;
}

test('Alt+Left over a typed pronunciation asks Unsaved changes, and Keep editing keeps it', async ({ page }) => {
  const rail = await typePronunciation(page, 'tired', 'TY-erd');
  await page.keyboard.press('Alt+ArrowLeft');
  const question = unsaved(page, 'Unsaved changes');
  await expect(question).toContainText('Save or discard your “tired” pronunciation before leaving?');
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(rail.getByLabel('Pronunciation of tired for my dictionary')).toHaveValue('TY-erd');
});

test('switching the Script rail tab over a typed pronunciation asks Unsaved changes', async ({ page }) => {
  const rail = await typePronunciation(page, 'tired', 'TY-erd');
  await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
  const question = unsaved(page, 'Unsaved changes');
  await expect(question).toContainText('Save or discard your “tired” pronunciation before you continue?');
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(rail.getByLabel('Pronunciation of tired for my dictionary')).toHaveValue('TY-erd');
  await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
  await unsaved(page, 'Unsaved changes').getByRole('button', { name: 'Discard & continue' }).click();
  await expect(rail.getByRole('tab', { name: 'Notes', exact: true, selected: true })).toBeVisible();
});

// H5: the arrow keys move the focus along the rail tabs without selecting; Enter or Space selects, and a question that hands the focus back does not ask again.
test('the arrow keys move along the rail tabs without selecting, and Enter selects', async ({ page }) => {
  const rail = await typePronunciation(page, 'tired', 'TY-erd');
  const words = rail.getByRole('tab', { name: 'Words', exact: true });
  await words.focus();
  await page.keyboard.press('ArrowRight');
  await expect(rail.getByRole('tab', { name: 'Story Bible', exact: true })).toBeFocused();
  await expect(unsaved(page, 'Unsaved changes')).toHaveCount(0);
  await expect(words).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(rail.getByRole('tab', { name: 'Notes', exact: true })).toBeFocused();
  await expect(unsaved(page, 'Unsaved changes')).toHaveCount(0);
  // key: a rail tab (H5), not the question
  await page.keyboard.press('Enter');
  const question = unsaved(page, 'Unsaved changes');
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(question).toHaveCount(0);
  await expect(rail.getByLabel('Pronunciation of tired for my dictionary')).toHaveValue('TY-erd');
});

test('looking up another word in the Script text over a typed pronunciation asks Unsaved changes', async ({ page }) => {
  const rail = await typePronunciation(page, 'tired', 'TY-erd');
  await selectReaderWord(page, 'sister');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Look up in the dictionary or the Story Bible' }).click();
  const question = unsaved(page, 'Unsaved changes');
  await expect(question).toContainText('before you continue?');
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(rail.getByLabel('Pronunciation of tired for my dictionary')).toHaveValue('TY-erd');
});

test('a reply typed under a note asks before the nav leaves, and Discard & continue leaves', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, 'Rabbit');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
  await page.getByRole('menuitem').first().click();
  const composer = page.getByRole('dialog');
  await composer.getByRole('textbox').first().fill('First message');
  await composer
    .getByRole('button', { name: /^(Add|Save|Mark)/ })
    .last()
    .click();
  const rail = page.locator(`section[aria-label="${RAIL}"]`).first();
  await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
  const card = rail.getByRole('article').first();
  await card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ }).fill('Typed reply keep me');
  await page.keyboard.press('Alt+ArrowLeft');
  const question = unsaved(page, 'Unsaved changes');
  await expect(question).toContainText('before leaving?');
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ })).toHaveValue('Typed reply keep me');
  // A later press: one within half a second of the last does nothing (#4771).
  await page.waitForTimeout(600);
  await page.keyboard.press('Alt+ArrowLeft');
  await unsaved(page, 'Unsaved changes').getByRole('button', { name: 'Discard & continue' }).click();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  // The Script page has a level-1 heading too, so the address is what says the Back went through (#4504).
  await expect.poll(() => page.evaluate(() => window.location.pathname)).not.toBe('/script');
});

// Deleting a note takes the reply typed under it along (Undo brings the note back, not the text), so it asks first (#3400).
test('Delete the note with a reply typed under it asks; Cancel leaves both, and with nothing typed it deletes at once', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, 'Rabbit');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
  await page.getByRole('menuitem').first().click();
  const composer = page.getByRole('dialog');
  await composer.getByRole('textbox').first().fill('First message');
  await composer
    .getByRole('button', { name: /^(Add|Save|Mark)/ })
    .last()
    .click();
  const rail = page.locator(`section[aria-label="${RAIL}"]`).first();
  await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
  const card = rail.getByRole('article').first();
  const reply = card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ });
  await reply.fill('A reply not added yet');
  await card.getByRole('button', { name: 'Delete the note' }).click();
  const question = unsaved(page, 'Delete the note?');
  await expect(question).toContainText('goes with it');
  // The question opens on the way out (Cancel), and Delete is the red one.
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(reply).toHaveValue('A reply not added yet');
  await reply.fill('');
  await card.getByRole('button', { name: 'Delete the note' }).click();
  await expect(rail.getByRole('article')).toHaveCount(0);
});

async function noteWithReply(page: Page, reply: string): Promise<{ rail: Locator; card: Locator }> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, 'Rabbit');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
  await page.getByRole('menuitem').first().click();
  const composer = page.getByRole('dialog');
  await composer.getByRole('textbox').first().fill('First message');
  await composer
    .getByRole('button', { name: /^(Add|Save|Mark)/ })
    .last()
    .click();
  const rail = page.locator(`section[aria-label="${RAIL}"]`).first();
  await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
  const card = rail.getByRole('article').first();
  await card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ }).fill(reply);
  return { rail, card };
}

// Changing a note's Type replaces the mark under the card; what is typed in the card stays (#3400, qa-breaker on #3458).
test('changing the Type of a note keeps the reply typed under it', async ({ page }) => {
  const { rail } = await noteWithReply(page, 'Typed reply keep me');
  const type = rail.getByRole('article').first().getByRole('combobox', { name: 'Type' });
  const other = await type.evaluate((select) => [...(select as HTMLSelectElement).options].find((option) => !option.selected)!.value);
  await type.selectOption(other);
  await expect(
    rail
      .getByRole('article')
      .first()
      .getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ }),
  ).toHaveValue('Typed reply keep me');
});

// Escape and the close button on the Mark composer are ways out, so with a note typed they ask (the Discard note button is the narrator discarding).
test('Escape on the Mark composer with a note typed asks, and Keep editing leaves the dialog and the text', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, 'Rabbit');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
  await page.getByRole('menuitem').first().click();
  const composer = page.getByRole('dialog');
  await composer.getByRole('textbox').first().fill('composer text');
  await page.keyboard.press('Escape');
  const question = page.getByRole('alertdialog', { name: 'Discard your note?' });
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(composer.getByRole('textbox').first()).toHaveValue('composer text');
});

// Discard & continue over a message delete closes the edit being typed, and the message's row reads again (#3458 Z1).
test('Discard & continue on a message delete shows the edited message again with its buttons', async ({ page }) => {
  const { card } = await noteWithReply(page, 'reply one');
  await card.getByRole('button', { name: 'Reply', exact: true }).click();
  const box = card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ });
  await box.fill('reply two');
  await card.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(card.getByText('reply two')).toBeVisible();
  await card.getByRole('button', { name: 'Edit this message' }).last().click();
  await card.getByRole('textbox', { name: 'Edit message' }).fill('reply two DIRTY');
  await card.getByRole('button', { name: 'Delete the message' }).nth(1).click();
  await unsaved(page, 'Unsaved changes').getByRole('button', { name: 'Discard & continue' }).click();
  await expect(card.getByRole('textbox', { name: 'Edit message' })).toHaveCount(0);
  await expect(card.getByText('reply two')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Edit this message' })).toHaveCount(2);
});

// The three-button question (Keep editing, Discard & continue, Save & continue) at the smallest window keeps its whole sentence with room to spare, every label on one line, and the two
// widest labels' row with room for a font a hair wider (the same guard as the Story Bible's, #3521).
test.describe('at 320 x 300', () => {
  const SMALL = { width: 320, height: 300 };

  test('the question over a typed pronunciation shows its whole sentence and keeps its labels on one line', async ({ page }) => {
    await typePronunciation(page, 'tired', 'TY-erd');
    await page.setViewportSize(SMALL);
    await page.keyboard.press('Alt+ArrowLeft');
    const question = unsaved(page, 'Unsaved changes');
    await expect(question).toContainText('Save or discard your “tired” pronunciation before leaving?');
    await expectFits(page, question, 8);
  });

  test('the same question still fits when its buttons render a hair wider', async ({ page }) => {
    await typePronunciation(page, 'tired', 'TY-erd');
    await page.setViewportSize(SMALL);
    await page.keyboard.press('Alt+ArrowLeft');
    const question = unsaved(page, 'Unsaved changes');
    await expect(question).toContainText('pronunciation');
    await widenButtons(question, 2);
    await expectFits(page, question, 8, 0);
  });

  test('the question over a reply typed under a note shows its whole sentence and keeps its labels on one line', async ({ page }) => {
    await noteWithReply(page, 'Typed reply keep me');
    await page.setViewportSize(SMALL);
    await page.keyboard.press('Alt+ArrowLeft');
    const question = unsaved(page, 'Unsaved changes');
    await expect(question).toContainText('Save or discard your reply');
    await expectFits(page, question, 8);
  });
});

// What a quick Tab after Look up does depends on where the focus is (#4663). Got it on the first-use tip (pressed on arrival) leaves the keyboard on the line of text
// (#4640), and pressing the selection toolbar does not take it, so the Tab goes on from that line and the word's heading does not take it back. With nothing
// focused, the Tab moves nothing and the heading still takes the keyboard, which is never left nowhere.
// The page's clock is stopped from the look-up on, so the panel's 220 ms wait cannot end before the test has looked and pressed; `run` then lets it end.
async function lookUp(page: Page): Promise<{ heading: Locator; run: () => Promise<void> }> {
  await page.clock.install();
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await selectReaderWord(page, 'tired');
  const button = page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Look up in the dictionary or the Story Bible' });
  await expect(button).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);
  await button.click();
  return { heading: page.locator(`section[aria-label="${RAIL}"] [data-rail-heading]`).first(), run: () => page.clock.runFor(2000) };
}

test('a quick Tab from the line after Look up goes on from the line and stays there', async ({ page }) => {
  const { heading, run } = await lookUp(page);
  const line = page.locator('[data-para]:focus');
  await expect(line).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(line).toHaveCount(0);
  const put = await page.evaluateHandle(() => document.activeElement);
  // Past the panel's wait, so a heading that was going to take the keyboard has had its turn.
  await run();
  await expect(heading).toBeVisible();
  expect(await put.evaluate((element) => element === document.activeElement && element !== document.body)).toBe(true);
});

test('a quick Tab with nothing focused after Look up still ends on the heading of the word', async ({ page }) => {
  const { heading, run } = await lookUp(page);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab');
  await run();
  await expect(heading).toBeFocused();
});
