import { expect, test, type Page } from '@playwright/test';
import { goToPage, openSettingsCategory } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #3382 item d: after each "Record with" switch the header chip, the Booth's setup chip and Settings' own radio name the same tool, and for the tools
// that are not answering say the same state. The header chip once kept REAPER's name (the capability report's tool) or kept REAPER's link and heartbeat
// under Audacity's name; the Booth's chip read the project's choice, so the two disagreed on a page the narrator uses every day.
const TOOLS = [
  { name: 'Audacity', radio: /^Audacity\./ },
  { name: 'REAPER', radio: /^REAPER\./ },
  { name: 'Built-in', radio: /^Built-in recorder\./ },
] as const;
type Tool = (typeof TOOLS)[number];

async function choose(page: Page, tool: Tool): Promise<void> {
  // The Booth has no side navigation, so Settings is reached by the router, which keeps the mock's state (a reload would reset the choice).
  await page.evaluate(() => {
    history.pushState(null, '', '/settings');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
  // Settings reopens on the category it was last left on.
  const recording = page.getByRole('heading', { level: 2, name: 'Recording & DAW', exact: true });
  if (!(await recording.isVisible())) await openSettingsCategory(page, 'Recording & DAW');
  await page.getByRole('radio', { name: tool.radio }).click();
  // Leaving a DAW for the app's own recorder asks first.
  const confirm = page.getByRole('button', { name: /^Switch to the built-in recorder/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.getByRole('radio', { name: tool.radio })).toBeChecked();
}

const headerChip = (page: Page) => page.locator('header').getByRole('button', { name: /^(REAPER|Audacity|Built-in)/ });

/** The tool and the state word the header chip says: "Audacity: Not running. …" -> ['Audacity', 'Not running']. */
async function headerSays(page: Page): Promise<{ tool: string; running: boolean }> {
  const label = (await headerChip(page).getAttribute('aria-label')) ?? '';
  return { tool: /^(REAPER|Audacity|Built-in)/.exec(label)?.[1] ?? label, running: !/Not running/.test(label) };
}

/** The tool and state the Booth's setup chip says: "Recording setup: Audacity, not running". */
async function boothSays(page: Page): Promise<{ tool: string; running: boolean }> {
  await goToPage(page, 'Booth');
  const chip = page.getByRole('button', { name: /^Recording setup: (REAPER|Audacity|Built-in)/ });
  const label = (await chip.getAttribute('aria-label')) ?? '';
  return { tool: /^Recording setup: (REAPER|Audacity|Built-in)/.exec(label)?.[1] ?? label, running: !/not running/.test(label) };
}

for (const seed of ['', '?mockAudacityLink=linked']) {
  test(`header chip: after each Record with switch it names the tool the Booth and Settings name${seed ? ' (Audacity answering)' : ''}`, async ({ page }) => {
    await page.goto(`/${seed}`);
    await settlePage(page);
    // Every order the narrator can reach, back to Audacity at the end: no step leaves the chip on the tool before it.
    for (const tool of [...TOOLS, TOOLS[0]]) {
      await choose(page, tool);
      await expect(headerChip(page)).toHaveAttribute('aria-label', new RegExp(`^${tool.name}`));
      const header = await headerSays(page);
      const booth = await boothSays(page);
      expect(header.tool, `header after choosing ${tool.name}`).toBe(tool.name);
      expect(booth.tool, `Booth after choosing ${tool.name}`).toBe(tool.name);
      // A tool that is not answering reads as not running in both places, never one tool's state under another's name.
      if (tool.name !== 'Built-in') expect(header.running, `${tool.name} state in the header and the Booth`).toBe(booth.running);
    }
  });
}
