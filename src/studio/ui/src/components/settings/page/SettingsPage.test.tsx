// @vitest-environment jsdom
import { clearToasts, findToast, toastTexts, fakeClock, failTwiceMore, findQuestion, clearQuestions, questions } from '../../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { ThemeProvider } from '../../../theme/ThemeContext';
import type { NarrationApi } from '../../../types';
import * as unsavedDrafts from '../../../studio/drafts/unsavedDrafts';
import { SettingsPage } from './SettingsPage';
import { PROJECT_CONTROLS } from '../controls/projectControls';
import { RECORDING_CONTROLS } from '../controls/recordingControls';
import { ROWS } from '../registry/rows';
import { brand } from '../../../brand.gen';
import { projectStorageKey } from '../../../projectFolder';
import { mockGuides } from '../../../api/mockGuides';

// The Settings page as a new narrator finds it: no guide closed, so "First-use tips" is not marked changed.
beforeEach(() => {
  mockGuides.closed = false;
});

afterEach(() => act(() => clearQuestions()));
afterEach(() => {
  cleanup();
  localStorage.clear();
});

async function renderPage({
  api = createMockApi(),
  initialCategory,
  cameFrom,
  go = vi.fn(),
  notify = vi.fn(),
}: { api?: NarrationApi; initialCategory?: string; cameFrom?: string; go?: (path: string) => void; notify?: (message: string) => void } = {}) {
  const data = await api.bootstrap();
  render(
    <MemoryRouter>
      <ThemeProvider>
        <ApiProvider api={api}>
          <SettingsPage
            data={data}
            notify={notify}
            onDirtyChange={vi.fn()}
            registerActions={vi.fn()}
            onProjectDataCleared={async () => undefined}
            onLinkDawFile={vi.fn()}
            go={go}
            refreshBootstrap={async () => undefined}
            initialCategory={initialCategory}
            cameFrom={cameFrom}
          />
        </ApiProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );
  return { api, go };
}

const nav = () => screen.getByRole('navigation', { name: 'Settings categories' });
const pick = (name: string) => fireEvent.click(within(nav()).getByRole('button', { name: new RegExp(`^${name}`) }));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const waitForRow = (id: string) =>
  waitFor(() => {
    const found = row(id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  });

afterEach(() => void vi.useRealTimers());

describe('Settings: remembers its category per project (#4099)', () => {
  it('opens on the category it was last on after a trip through another page', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    pick('Delivery');
    await screen.findByRole('heading', { level: 2, name: 'Delivery' });
    cleanup();
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Delivery' });
  });

  it('lets a link’s category win over the remembered one', async () => {
    await renderPage();
    pick('Delivery');
    cleanup();
    await renderPage({ initialCategory: 'Teleprompter' });
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
  });

  it('keeps the category per project: another project’s is never opened', async () => {
    const api = createMockApi();
    const { projectFolder } = await api.bootstrap();
    localStorage.setItem('narration.settings.lastCategory./some/other/project', 'delivery');
    await renderPage({ api });
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    pick('Delivery');
    await waitFor(() => expect(localStorage.getItem(projectStorageKey('settings.lastCategory', projectFolder))).toBe('delivery'));
  });

  it('ignores a kept value that is no category', async () => {
    const { projectFolder } = await createMockApi().bootstrap();
    localStorage.setItem(projectStorageKey('settings.lastCategory', projectFolder), 'nonsense');
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
  });
});

describe('Settings: structure', () => {
  it('lists every category in three labelled groups, and no category groups settings by where else they are set', async () => {
    await renderPage();
    for (const group of ['Shared tools', 'This project', 'This computer']) expect(within(nav()).getByRole('group', { name: group })).toBeTruthy();
    expect(
      within(within(nav()).getByRole('group', { name: 'Shared tools' }))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Recording & DAW', 'Speech to text', 'Voice & pronunciation', 'Models & downloads', 'Delivery']);
    expect(within(nav()).queryByRole('group', { name: 'Elsewhere' })).toBeNull();
    expect(within(nav()).queryByRole('button', { name: /Set on a page/ })).toBeNull();
  });

  it('shows one category at a time and marks it current', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    expect(
      within(nav())
        .getByRole('button', { name: /^Recording & DAW/ })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(row('stt.model')).toBeFalsy();
    pick('Speech to text');
    expect(await screen.findByRole('heading', { level: 2, name: 'Speech to text' })).toBeTruthy();
    expect(row('stt.model')).toBeTruthy();
    expect(row('daw.mic')).toBeFalsy();
  });

  it('says whose each setting is and who uses it, and a Used by link goes to that page', async () => {
    const { go } = await renderPage();
    pick('Speech to text');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    const model = row('stt.model');
    expect(model.textContent).toContain('All projects');
    fireEvent.click(within(model).getByRole('button', { name: 'Used by Proof. Go to Proof' }));
    expect(go).toHaveBeenCalledWith('/proof');
  });

  // Alignment audit cause E: rows were two equal halves, and selects and text boxes came in different widths.
  it('lays every row out as a label column and a control column, and gives a select and a text box one width', async () => {
    await renderPage();
    pick('Speech to text');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    const model = row('stt.model');
    expect(model.className).toContain('@min-[860px]:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]');
    expect(model.className).not.toContain('grid-cols-2');
    expect(within(model).getByRole('combobox').className).toContain('w-80');
  });
});

// Alignment audit, Settings page frame (XSE1-16, XSE2-32, R4SE2-1, XSE1-19, XSE2-31, R3SE2-3, XSE2-20, XSE1-26, R4SE2-7, R3SE2-2, XSE2-36).
describe('Settings: page frame', () => {
  it('fills the page to its gutter instead of stopping at 1180 px', async () => {
    await renderPage();
    expect(screen.getByTestId('settings-page').className).not.toMatch(/max-w-\[/);
  });

  it('draws the magnifier inside the search box, none outside it, and the search row spans a narrow page', async () => {
    await renderPage();
    const find = screen.getByRole('search');
    expect(find.querySelector(':scope > svg')).toBeNull();
    // The magnifier sits inside the box, at its left (SearchField leadingIcon).
    expect(find.querySelector('[data-search-icon] svg')).toBeTruthy();
    expect(find.className).toContain('@max-[760px]:w-full');
    expect(within(find).getByRole('textbox', { name: 'Search settings' }).closest('[class*="flex-[1_1_180px]"]')).toBeTruthy();
  });

  it('has one page title: the section title is smaller than "Settings" and no breadcrumb repeats it (R25, rule 2)', async () => {
    await renderPage();
    const page = await screen.findByRole('heading', { level: 1, name: 'Settings' });
    const section = await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    expect(page.className).toContain('--font-size-page-title');
    // A section title does not wear the page title's size or face.
    expect(section.className).not.toMatch(/Barlow|1\.875rem|font-size-page-title/);
    expect(screen.queryByLabelText('Breadcrumb')).toBeNull();
  });

  it('puts Reset to defaults in the title line as a small button, not a 16 px link', async () => {
    await renderPage();
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    const reset = await screen.findByRole('button', { name: 'Reset to defaults' });
    expect(reset.className).toContain('min-h-[var(--button-height-sm)]');
    expect(reset.className).not.toContain('underline');
  });

  it('the folded Category button says Search results while results show, with a drawn chevron', async () => {
    await renderPage();
    const toggle = await screen.findByRole('button', { name: /^Category/ });
    expect(toggle.textContent).toContain('Recording & DAW');
    expect(toggle.textContent).not.toMatch(/[▴▾]/);
    expect(toggle.querySelector('svg')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search settings' }), { target: { value: 'whisper' } });
    expect(toggle.textContent).toContain('Search results');
  });

  it('spaces the category groups apart and attaches each label to its group', async () => {
    await renderPage();
    const groups = within(nav()).getAllByRole('group');
    expect(new Set(groups.map((group) => group.className)).size).toBe(1);
    expect(groups[0]!.className).toContain('first:mt-0');
    expect(new Set(groups.map((group) => (group.firstElementChild as HTMLElement).className)).size).toBe(1);
  });

  it('the current category keeps a straight accent edge (no left radius)', async () => {
    await renderPage();
    expect(within(nav()).getByRole('button', { name: /^Recording & DAW/ }).className).toContain('aria-[current=page]:rounded-l-none');
  });

  it('Show the whole category is a button at the end of the group header, not a link inside the label', async () => {
    await renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search settings' }), { target: { value: 'whisper' } });
    const show = (await screen.findAllByRole('button', { name: /^Show the whole .* category/ }))[0]!;
    expect(show.closest('h3')).toBeNull();
    expect(show.className).toContain('size-[var(--button-height-sm)]');
  });

  it('says so when nothing matches in a left-aligned card like the rest of the page', async () => {
    await renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search settings' }), { target: { value: 'zzzz' } });
    const empty = document.querySelector<HTMLElement>('[data-empty-results]')!;
    expect(empty.className).not.toContain('text-center');
    expect(empty.className).not.toContain('border-dashed');
  });
});

// Alignment audit, App & updates (XSE1-7, R3SE2-18): the version and the updates are rows under a section label, not boxes in a box.
describe('Settings: This version', () => {
  it('draws the version and the updates as two labelled rows under a This version section label', async () => {
    await renderPage();
    pick('App & updates');
    const section = await screen.findByRole('region', { name: 'This version' });
    expect(within(section).getByRole('heading', { level: 3, name: 'This version' })).toBeTruthy();
    const version = section.querySelector<HTMLElement>('[data-about="version"]')!;
    expect(version.textContent).toContain(brand.name);
    expect(version.textContent).toContain('GNU Affero General Public License');
    expect(version.textContent).toMatch(/Version \S+/);
    expect(version.className).toContain('@min-[860px]:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]');
    const updates = section.querySelector<HTMLElement>('[data-about="updates"]')!;
    expect(within(updates).getByText('Updates')).toBeTruthy();
    expect(section.querySelector('[style*="surface-2"]')).toBeNull();
  });
});

// Alignment audit XSE2-1, XSE2-2: a text box takes its column's width up to its cap, so it never runs past the card in a narrow column
// (tests/visual/settings-fields.spec.ts measures it in a browser at 1024 and 390 px).
describe('Settings: field widths', () => {
  it('caps the REAPER program box at 26rem of its row instead of fixing it at 26rem', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Advanced/ }));
    const box = await within(row('daw.reaperPath')).findByRole('textbox', { name: 'REAPER program' });
    expect(box.className).toContain('w-full');
    expect(box.className).toContain('max-w-[26rem]');
    expect(box.className).not.toMatch(/(^| )w-\[26rem\]/);
    expect(box.parentElement!.className).toContain('w-full');
  });
});

// Alignment audit, the row itself (settings/row/**): a wide body under the label, a Changed row that keeps its first line, a gap when the row
// stacks, a placeholder for the narrator, one number box width, and a download note in two fixed lines named like the select.
describe('Settings: row layout', () => {
  const openAdvanced = async () => fireEvent.click(await screen.findByRole('button', { name: /Advanced/ }));
  const wideBody = (id: string) => {
    const body = row(id)?.querySelector<HTMLElement>('[data-row-body="wide"]');
    expect(body).toBeTruthy();
    return body!;
  };

  it('draws the Entry types list across the whole row, so a type is not squeezed into half of it (#3674)', async () => {
    await renderPage();
    pick('Project');
    const body = await waitFor(() => wideBody('project.types'));
    expect(body.className).toContain('col-span-full');
    expect(await within(body).findAllByRole('button', { name: /^Colour for / })).not.toHaveLength(0);
  });

  it('draws the Credits body across the whole row (XSE2-11)', async () => {
    await renderPage();
    pick('Project');
    const body = await waitFor(() => wideBody('project.credits'));
    expect(body.className).toContain('col-span-full');
    fireEvent.click(await within(body).findByRole('button', { name: /^Edit credits/ }));
    const fields = await waitFor(() => {
      const found = body.querySelector<HTMLElement>('[data-credits-fields]');
      expect(found).toBeTruthy();
      return found!;
    });
    expect(fields.className).toContain('max-w-[32rem]');
    expect(within(fields).getByRole('combobox', { name: 'Template' })).toBeTruthy();
  });

  it("keeps a Changed row's title line one height, its bar the full row and Saved beside Reset (XSE1-22, XSE2-34, R3SE1-16)", async () => {
    await renderPage();
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    const changed = row('app.channel');
    await waitFor(() => expect(within(changed).getByText('Saved')).toBeTruthy());
    expect(within(changed).getByText('Changed').closest('[data-title-line]')!.className).toContain('min-h-6');
    expect(changed.querySelector('[data-changed-bar]')!.className).toContain('inset-y-0');
    const reset = within(changed).getByRole('button', { name: /^Reset Update channel/ });
    expect(within(changed).getByText('Saved').closest('[data-control-line]')).toBe(reset.closest('[data-control-line]'));
  });

  it('leaves a gap between the label and the control when the row stacks (R3SE2-15)', async () => {
    await renderPage();
    pick('App & updates');
    await screen.findByRole('combobox', { name: /Update channel/ });
    expect(row('app.channel').className).toMatch(/(^| )gap-y-3( |$)/);
    expect(row('app.channel').className).toContain('@min-[761px]:gap-y-1.5');
  });

  it('says what goes in an empty Narrator name box (R3SE1-17)', async () => {
    await renderPage();
    pick('Project');
    const box = await waitFor(() => within(row('project.narrator')).getByRole('textbox', { name: /Narrator name/ }));
    expect(box.getAttribute('placeholder')).toBe('Your name as the narrator');
  });

  it('draws a number box 10rem wide with its range in the 13 px note size (XSE2-37)', async () => {
    await renderPage();
    pick('Speech to text');
    await openAdvanced();
    const box = await waitFor(() => within(row('stt.workers')).getByRole('textbox'));
    expect(box.className).toContain('w-40');
    const hint = within(row('stt.workers')).getByText(/^From \d+ to \d+/);
    expect(hint.className).toContain('text-[0.8125rem]');
  });

  it('draws Room tone per credits file as a number box from 0 to 10 s, not a list of eleven numbers (audit S14)', async () => {
    const api = createMockApi();
    const saved = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('Project');
    await openAdvanced();
    const box = await waitFor(() => within(row('project.roomTone')).getByRole('textbox', { name: /Room tone per credits file/ }));
    expect(within(row('project.roomTone')).queryByRole('combobox')).toBeNull();
    expect((box as HTMLInputElement).value).toBe('0');
    expect(within(row('project.roomTone')).getByText('From 0 to 10 s')).toBeTruthy();
    // CS-N1 (owner decision, this PR): a number is never refused by the box. Junk text reverts and saves
    // nothing; a number between steps moves onto the step (this test pinned the old refusal of 2.5).
    fireEvent.change(box, { target: { value: '1e1' } });
    fireEvent.blur(box);
    expect(saved).not.toHaveBeenCalled();
    expect((box as HTMLInputElement).value).toBe('0');
    fireEvent.change(box, { target: { value: '2.5' } });
    fireEvent.blur(box);
    await waitFor(() => expect(saved).toHaveBeenCalledWith('General', 'global', { credits_room_tone_seconds: '3' }));
  });

  it('says under Parallel processes what the value shown runs on this computer, and reads it again when the value changes', async () => {
    const api = createMockApi();
    const asked = vi.spyOn(api, 'coverageWorkerPlan');
    await renderPage({ api });
    pick('Speech to text');
    await openAdvanced();
    const live = await waitFor(() => {
      const found = row('stt.workers').querySelector<HTMLElement>('[data-live="workerPlan"]');
      expect(found?.textContent).toMatch(/^Automatic: \d+ transcriptions? at once, using \d+ of 8 processors for the .+ model\./);
      return found!;
    });
    expect(asked).toHaveBeenLastCalledWith({ workers: 0 });
    const box = within(row('stt.workers')).getByRole('textbox');
    fireEvent.change(box, { target: { value: '3' } });
    fireEvent.blur(box);
    await waitFor(() => expect(live.textContent).toMatch(/^3 transcriptions at once, using 6 of 8 processors/));
    expect(asked).toHaveBeenLastCalledWith({ workers: 3 });
  });

  // #2989 pinned a red refusal line under a number past its range, and that the row's Saved mark did not outlive it. The owner's rule CS-N1
  // (#3681) replaced the refusal on purpose: the box saves the nearest allowed value, so there is no refusal for a Saved mark to outlive.
  it('a number past the range is saved as the nearest limit and says Saved, with no refusal (#2989, #3681)', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('Speech to text');
    await openAdvanced();
    const box = await waitFor(() => within(row('stt.workers')).getByRole('textbox') as HTMLInputElement);
    const most = box.getAttribute('max')!;
    expect(Number(most)).toBeGreaterThan(0);
    save.mockClear();
    fireEvent.change(box, { target: { value: '999999' } });
    expect(save).not.toHaveBeenCalled();
    fireEvent.blur(box);
    await waitFor(() => expect(within(row('stt.workers')).getByText('Saved')).toBeTruthy());
    expect(save).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(save.mock.calls[0])).toContain(`"${most}"`);
    expect(box.value).toBe(most);
    expect(row('stt.workers').querySelector('[aria-invalid="true"]')).toBeNull();
    expect(within(row('stt.workers')).queryByRole('alert')).toBeNull();
  });

  it('a refused REAPER path (a rule of the row, not of a number) hides the Saved mark of the path before it (#2989)', async () => {
    await renderPage();
    await openAdvanced();
    const box = await within(row('daw.reaperPath')).findByRole('textbox', { name: 'REAPER program' });
    fireEvent.change(box, { target: { value: '/usr/bin/reaper' } });
    fireEvent.blur(box);
    await waitFor(() => expect(within(row('daw.reaperPath')).getByText('Saved')).toBeTruthy());
    fireEvent.change(box, { target: { value: '/usr/bin/other' } });
    fireEvent.blur(box);
    await waitFor(() => expect(row('daw.reaperPath').querySelector('[aria-invalid="true"]')).toBeTruthy());
    expect(within(row('daw.reaperPath')).queryByText('Saved')).toBeNull();
  });

  // Was "a refusal in the project box hides Saved" (#2989): the project box has no refusal either since CS-N1 (#3681).
  it('a number past the range in the project box is saved as the nearest limit too (#2989, #3681)', async () => {
    await renderPage();
    pick('Speech to text');
    await openAdvanced();
    const computer = await waitFor(() => within(row('stt.workers')).getByRole('textbox'));
    fireEvent.change(computer, { target: { value: '3' } });
    fireEvent.blur(computer);
    await waitFor(() => expect(within(row('stt.workers')).getByText('Saved')).toBeTruthy());
    fireEvent.click(within(row('stt.workers')).getByRole('button', { name: /^Override for this project/ }));
    await waitFor(() => expect(within(row('stt.workers')).getAllByRole('textbox').length).toBe(2));
    const most = computer.getAttribute('max')!;
    // The override's own write re-draws the row, so the box is looked up afresh on each try (a slow machine re-draws after the first look).
    await waitFor(() => {
      const project = within(row('stt.workers')).getAllByRole('textbox')[1]! as HTMLInputElement;
      if (project.value !== most) {
        fireEvent.change(project, { target: { value: '999999' } });
        fireEvent.blur(project);
      }
      expect((within(row('stt.workers')).getAllByRole('textbox')[1]! as HTMLInputElement).value).toBe(most);
    });
    await waitFor(() => expect(within(row('stt.workers')).getByText('Saved')).toBeTruthy());
    expect(row('stt.workers').querySelector('[aria-invalid="true"]')).toBeNull();
    expect((within(row('stt.workers')).getAllByRole('textbox')[0]! as HTMLInputElement).value).toBe('3');
  });

  it('says so under Parallel processes when the host cannot work the count out', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'coverageWorkerPlan').mockRejectedValue(new Error('the settings could not be read'));
    await renderPage({ api });
    pick('Speech to text');
    await openAdvanced();
    await waitFor(() =>
      expect(row('stt.workers').querySelector('[data-live="workerPlan"]')?.textContent).toMatch(
        /^Could not work out how many run at once: .*the settings could not be read$/,
      ),
    );
  });

  it('shows the voice engine as a fact in words, with no control, no Reset and no Changed (#2980)', async () => {
    await renderPage();
    pick('Voice & pronunciation');
    const fact = await waitForRow('voice.engine');
    expect(within(fact).getByText('Piper')).toBeTruthy();
    expect(within(fact).queryByRole('combobox')).toBeNull();
    expect(within(fact).queryByRole('textbox')).toBeNull();
    expect(within(fact).queryByRole('button', { name: /^Reset/ })).toBeNull();
    expect(within(fact).queryByText('Changed')).toBeNull();
    expect(within(fact).getByRole('button', { name: 'About Preview voices are made by' })).toBeTruthy();
  });

  it('lets a long unbroken stored value of the fact row wrap, so its Reset stays inside the row', async () => {
    await renderPage();
    pick('Voice & pronunciation');
    const word = (await waitForRow('voice.engine')).querySelector<HTMLElement>('[data-fact="voice.engine"]')!;
    expect(word.className).toContain('min-w-0');
    expect(word.className).toContain('[overflow-wrap:anywhere]');
  });

  it('draws a download note as a status line then an action line, naming the voice as the select does (XSE2-14, R3SE2-20)', async () => {
    await renderPage();
    pick('Voice & pronunciation');
    const note = await waitFor(() => {
      const found = row('voice.id').querySelector<HTMLElement>('[data-asset-note]');
      expect(found).toBeTruthy();
      return found!;
    });
    const [status, actions] = Array.from(note.children) as HTMLElement[];
    expect(note.children).toHaveLength(2);
    expect(within(status).getByText('Not on this computer')).toBeTruthy();
    expect(status.textContent).toContain('LJ Speech (US English, high) must be downloaded before it is used.');
    expect(within(actions).getByRole('button', { name: 'Download LJ Speech (US English, high)' })).toBeTruthy();
    expect(within(actions).getByRole('button', { name: 'Models & downloads' })).toBeTruthy();
  });

  it("a double click on the note's Retry starts the download and does not cancel it (#3034)", async () => {
    const api = createMockApi();
    const real = api.assetsInstall.bind(api);
    let first = true;
    vi.spyOn(api, 'assetsInstall').mockImplementation(async (...args) => {
      if (first) {
        first = false;
        throw new Error('The network dropped.');
      }
      return real(...args);
    });
    const cancelled = vi.spyOn(api, 'assetsInstallCancel');
    await renderPage({ api });
    pick('Voice & pronunciation');
    const note = await waitFor(() => {
      const found = row('voice.id').querySelector<HTMLElement>('[data-asset-note]');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(within(note).getByRole('button', { name: 'Download LJ Speech (US English, high)' }));
    const retry = await within(note).findByRole('button', { name: /^Try LJ Speech.*again|^Retry/ });
    // A real retry comes later than the first download, so the failed state's own button is past its window.
    await new Promise((done) => setTimeout(done, 520));
    fireEvent.click(retry);
    fireEvent.click(await within(note).findByRole('button', { name: /^Cancel the download of LJ Speech/ }));
    await new Promise((done) => setTimeout(done, 50));
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("a double click on the note's Download does not follow the Models & downloads link that slides under it (#3034)", async () => {
    await renderPage();
    pick('Voice & pronunciation');
    const note = await waitFor(() => {
      const found = row('voice.id').querySelector<HTMLElement>('[data-asset-note]');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(within(note).getByRole('button', { name: 'Download LJ Speech (US English, high)' }));
    await within(note).findByRole('button', { name: /^Cancel the download of LJ Speech/ });
    fireEvent.click(within(note).getByRole('button', { name: 'Models & downloads' }));
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByRole('table', { name: 'Models, voices and tools' })).toBeNull();
  });

  it("a double click on the note's Download starts the download and does not cancel it (#3034)", async () => {
    const api = createMockApi();
    const cancelled = vi.spyOn(api, 'assetsInstallCancel');
    await renderPage({ api });
    pick('Voice & pronunciation');
    const note = await waitFor(() => {
      const found = row('voice.id').querySelector<HTMLElement>('[data-asset-note]');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(within(note).getByRole('button', { name: 'Download LJ Speech (US English, high)' }));
    // The second click of the double click lands on Cancel, which has taken Download's place.
    const cancel = await within(note).findByRole('button', { name: /^Cancel the download of LJ Speech/ });
    fireEvent.click(cancel);
    await new Promise((done) => setTimeout(done, 50));
    expect(cancelled).not.toHaveBeenCalled();
  });
});

describe('Settings: the In this project filter and panel rows', () => {
  it('lists a panel row whose project layer holds a value, and leaves one that holds none (found by the qa-breaker)', async () => {
    const api = createMockApi();
    await api.saveSettings('Cleanup', 'project', { min_breath_seconds: '0.3' });
    await renderPage({ api });
    fireEvent.click(await screen.findByRole('button', { name: 'In this project' }));
    await waitFor(() => expect(screen.getByText('Silence cleanup thresholds')).toBeTruthy());
    expect(screen.queryByText('Preview suggestion')).toBeNull();
  });
});

describe('Settings: editing', () => {
  it('applies at once, says Saved, marks the row Changed and offers Reset', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('App & updates');
    const channel = await screen.findByRole('combobox', { name: /Update channel/ });
    fireEvent.change(channel, { target: { value: 'stable' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith('Updates', 'global', { channel: 'stable' }));
    await waitFor(() => expect(within(row('app.channel')).getByText('Saved')).toBeTruthy());
    expect(within(row('app.channel')).getByText('Changed')).toBeTruthy();
    fireEvent.click(within(row('app.channel')).getByRole('button', { name: 'Reset Update channel to Candidates and stable' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('Updates', 'global', { channel: null }));
    await waitFor(() => expect(within(row('app.channel')).queryByText('Changed')).toBeNull());
  });

  it('sends one save for a Reset pressed again while its save is slow (#3231)', async () => {
    const api = createMockApi();
    const real = api.saveSettings.bind(api);
    await renderPage({ api });
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(within(row('app.channel')).getByText('Changed')).toBeTruthy());
    let release: () => void = () => undefined;
    const slow = vi.spyOn(api, 'saveSettings').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(...args);
    });
    const reset = within(row('app.channel')).getByRole('button', { name: 'Reset Update channel to Candidates and stable' });
    fireEvent.click(reset);
    fireEvent.click(reset);
    fireEvent.click(reset);
    expect(slow).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(within(row('app.channel')).queryByText('Changed')).toBeNull());
  });

  it('a value equal to the default clears the setting instead of pinning it', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('App & updates');
    const channel = await screen.findByRole('combobox', { name: /Update channel/ });
    fireEvent.change(channel, { target: { value: 'candidates' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith('Updates', 'global', { channel: null }));
  });

  it('turns a switch on and off', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('App & updates');
    const toggle = await screen.findByRole('switch', { name: /Check for updates on startup/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledWith('Updates', 'global', { check_on_startup: 'false' }));
  });

  it('asks before a costly change and says what happens', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('Speech to text');
    const model = await screen.findByRole('combobox', { name: /Transcription model \(all projects\)/ });
    fireEvent.change(model, { target: { value: 'medium' } });
    const dialog = await screen.findByRole('alertdialog', { name: 'Change the transcription model?' });
    expect(dialog.textContent).toContain('marked out of date');
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change model' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('TranscriptCompare', 'global', { model_size: 'medium' }));
  });

  it('a project can override a shared setting and go back to the computer value', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('Project');
    const build = row('project.build');
    expect(build.textContent).toContain('This project uses the computer setting.');
    fireEvent.click(within(build).getByRole('button', { name: 'Override for this project: Build the Story Bible after import' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('ManuscriptGuide', 'project', { build_after_import: 'true' }));
    await waitFor(() => expect(within(row('project.build')).getByText('overridden here', { exact: false })).toBeTruthy());
    fireEvent.click(within(row('project.build')).getByRole('button', { name: 'Use computer setting for Build the Story Bible after import' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('ManuscriptGuide', 'project', { build_after_import: null }));
    await waitFor(() => expect(row('project.build').textContent).toContain('This project uses the computer setting.'));
  });

  it('asks again about a second refusal of the same row', async () => {
    const api = createMockApi();
    api.saveSettings = async () => {
      throw new Error('the settings file is read-only');
    };
    await renderPage({ api });
    pick('App & updates');
    const channel = (await screen.findByRole('combobox', { name: /Update channel/ })) as HTMLSelectElement;
    for (let press = 0; press < 2; press++) {
      fireEvent.change(channel, { target: { value: 'stable' } });
      const question = await findQuestion('Update channel was not saved');
      await act(async () => question.answer(false));
    }
  });

  it('marks a heavy value with a badge beside its control, and says why with the control', async () => {
    const api = createMockApi();
    await api.saveSettings('RecordingCoverage', 'global', { background_first_pass_model: 'medium' });
    await renderPage({ api });
    pick('Speech to text');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    await waitFor(() => expect(document.querySelector('[data-heavy="stt.backgroundModel"]')?.textContent).toBe('Heavy?'));
    // The reason is behind a "?" that a keyboard reaches and opens.
    const why = within(row('stt.backgroundModel')).getByRole('button', { name: /^Why .* is heavy$/ });
    why.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getAllByText(/much slower/)).toHaveLength(2));
    await userEvent.keyboard('{Escape}');
    const described = within(row('stt.backgroundModel')).getByText(/much slower/);
    expect(described.className).toContain('sr-only');
    expect(within(row('stt.backgroundModel')).getByRole('combobox').getAttribute('aria-describedby')).toContain(described.id);
  });

  it('makes a switched-off control’s reason a tab stop, so its hint opens by keyboard', async () => {
    await renderPage();
    pick('Project');
    await waitForRow('project.speakerFallback');
    if (!row('project.speakerFallbackModel')) fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    const off = within(row('project.speakerFallbackModel')).getByRole('group', { name: /local model/ });
    expect(off.getAttribute('tabindex')).toBe('0');
    act(() => off.focus());
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/local model/);
  });

  it('takes the message about a row away once that row saves', async () => {
    const open = vi.spyOn(unsavedDrafts, 'leaveQuestionOpen').mockReturnValue(true);
    const api = createMockApi();
    const real = api.saveSettings.bind(api);
    let refuse = true;
    api.saveSettings = async (...args) => {
      if (refuse) throw new Error('the settings file is read-only');
      return real(...args);
    };
    await renderPage({ api });
    pick('App & updates');
    const channel = await screen.findByRole('combobox', { name: /Update channel/ });
    fireEvent.change(channel, { target: { value: 'stable' } });
    await findToast(/Update channel was not saved/);
    refuse = false;
    fireEvent.change(channel, { target: { value: 'stable' } });
    await waitFor(() => expect(toastTexts().join()).not.toMatch(/Update channel was not saved/));
    open.mockRestore();
  });

  it('keeps the previous value and says why when the host refuses', async () => {
    const api = createMockApi();
    api.saveSettings = async () => {
      throw new Error('the settings file is read-only');
    };
    await renderPage({ api });
    pick('App & updates');
    const channel = (await screen.findByRole('combobox', { name: /Update channel/ })) as HTMLSelectElement;
    fireEvent.change(channel, { target: { value: 'stable' } });
    const question = await findQuestion('Update channel was not saved');
    expect(question.spec.body).toBe('the settings file is read-only');
    await act(async () => question.answer(false));
    // The control's description still carries why, and nothing is drawn in the row.
    expect(channel.getAttribute('aria-describedby')).toContain(within(row('app.channel')).getByText('the settings file is read-only').id);
    expect(within(row('app.channel')).getByText('the settings file is read-only').className).toContain('sr-only');
    expect(screen.queryByText('Changes cannot be saved right now.')).toBeNull();
    expect(channel.value).toBe('candidates');
  });

  it('Advanced is closed until opened, and says how many settings it holds', async () => {
    await renderPage();
    const advanced = await screen.findByRole('button', { name: /Advanced/ });
    expect(advanced.getAttribute('aria-expanded')).toBe('false');
    expect(advanced.textContent).toMatch(/\(\d+\)/);
    expect(row('daw.reaperPath')).toBeFalsy();
    fireEvent.click(advanced);
    expect(row('daw.reaperPath')).toBeTruthy();
  });

  // Alignment audit (XSE2-18): the opened Advanced sections sit behind a rule, so a section named like one above reads as its advanced part.
  it('draws the opened Advanced sections behind a rule', async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Advanced/ }));
    expect(document.getElementById('advanced-recording')!.className).toContain('border-l-2');
  });

  it('a category shows how many are changed and resets them together', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(within(nav()).getByLabelText('1 changed')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('Updates', 'global', { channel: null }));
    await waitFor(() => expect(within(nav()).queryByLabelText('1 changed')).toBeNull());
  });
});

describe('Settings: the checks that had no editor now have a row (issue 1867)', () => {
  it('lists the empty-space limits under Recording & DAW and the render length tolerance under Delivery, each unset until chosen', async () => {
    await renderPage();
    pick('Recording & DAW');
    for (const id of ['editing.maxGap', 'editing.headMax', 'editing.tailMax']) await waitFor(() => expect(row(id)).toBeTruthy());
    pick('Delivery');
    await waitFor(() => expect(row('proofing.renderTolerance')).toBeTruthy());
  });

  it.each([
    ['editing.maxGap', 'Recording & DAW', 'Editing', 'max_gap_seconds', '3.5'],
    ['editing.headMax', 'Recording & DAW', 'Editing', 'head_max_seconds', '2'],
    ['editing.tailMax', 'Recording & DAW', 'Editing', 'tail_max_seconds', '4.2'],
    ['proofing.renderTolerance', 'Delivery', 'Proofing', 'render_length_tolerance_seconds', '1.5'],
  ])('saves %s for the computer, marks it Changed, and Reset puts it back to not checked', async (id, category, tool, key, value) => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick(category);
    const box = (await waitFor(() => within(row(id)).getByRole('textbox'))) as HTMLInputElement;
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
    await waitFor(() => expect(save).toHaveBeenCalledWith(tool, 'global', { [key]: value }));
    await waitFor(() => expect(within(row(id)).getByText('Changed')).toBeTruthy());
    fireEvent.click(within(row(id)).getByRole('button', { name: /^Reset .* to / }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(tool, 'global', { [key]: null }));
  });

  // qa-breaker: with the computer value unset, Override copied '' (saved as nothing), said Saved and drew no project box.
  it.each([
    ['editing.maxGap', 'Recording & DAW', 'Editing', 'max_gap_seconds'],
    ['editing.headMax', 'Recording & DAW', 'Editing', 'head_max_seconds'],
    ['editing.tailMax', 'Recording & DAW', 'Editing', 'tail_max_seconds'],
    ['proofing.renderTolerance', 'Delivery', 'Proofing', 'render_length_tolerance_seconds'],
  ])(
    'Override for this project on the unset %s opens an empty project box, says nothing is saved, and the box saves a project limit',
    async (id, category, tool, key) => {
      const api = createMockApi();
      const save = vi.spyOn(api, 'saveSettings');
      await renderPage({ api });
      pick(category);
      await waitFor(() => expect(row(id)).toBeTruthy());
      fireEvent.click(within(row(id)).getByRole('button', { name: /^Override for this project/ }));
      await waitFor(() => expect(within(row(id)).getAllByRole('textbox')).toHaveLength(2));
      expect(within(row(id)).queryByText('Saved')).toBeNull();
      expect(save).not.toHaveBeenCalled();
      const box = within(row(id)).getAllByRole('textbox')[1] as HTMLInputElement;
      fireEvent.change(box, { target: { value: '2' } });
      fireEvent.blur(box);
      await waitFor(() => expect(save).toHaveBeenCalledWith(tool, 'project', { [key]: '2' }));
    },
  );
});

describe('Settings: Reset to defaults reaches every row Changed counts (issue 2605)', () => {
  it('puts back the rows this window keeps and the simple custom rows, and the Changed count goes with them', async () => {
    localStorage.setItem('narration-ui-theme', 'dark');
    localStorage.setItem('narration.booth.textSize', '56');
    localStorage.setItem('narration.storyBible.sort', JSON.stringify([{ column: 'mentions', dir: 'desc' }]));
    localStorage.setItem('narration-ui-ribbon-scroll-step', '25');
    await renderPage();
    pick('Appearance & keys');
    await waitFor(() => expect(within(nav()).getByLabelText('4 changed')).toBeTruthy());
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(within(nav()).queryByLabelText(/changed$/)).toBeNull());
    expect(localStorage.getItem('narration.booth.textSize')).toBe('40');
    expect(JSON.parse(localStorage.getItem('narration.storyBible.sort')!)).toEqual([{ column: 'name', dir: 'asc' }]);
    expect(localStorage.getItem('narration-ui-ribbon-scroll-step')).toBe('20');
    expect(localStorage.getItem('narration-ui-theme')).toBe('system');
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
  });

  const badge = (category: string) => within(within(nav()).getByRole('button', { name: new RegExp(`^${category}`) })).queryByLabelText(/ changed$/);

  it('resets the rows whose value the host holds too: the zoom and the shortcut list, and the schedule basis', async () => {
    const api = createMockApi();
    await api.windowSetZoom(1.25);
    await api.saveSettings('Keymap', 'global', { overrides: JSON.stringify({ version: 1, bindings: { 'reading.toggle': ['KeyJ'] } }) });
    await api.setProductionRateBasis('own');
    await renderPage({ api });
    pick('Appearance & keys');
    await waitFor(() => expect(badge('Appearance')?.getAttribute('aria-label')).toMatch(/^[2-9] changed$/));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(badge('Appearance')).toBeNull());
    expect((await api.windowZoom()).level).toBe(1);
    const keymap = (await api.settingsForScope('global')).Keymap?.find((field) => field.key === 'overrides');
    expect(keymap?.isSet).toBe(false);
    pick('Project');
    await waitFor(() => expect(badge('Project')?.getAttribute('aria-label')).toBe('1 changed'));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(async () => expect((await api.productionPlan()).rateBasis).not.toBe('own'));
    await waitFor(() => expect(badge('Project')).toBeNull());
  });

  it('names a field row the host refused, still resets the others, and does not run twice on a double click', async () => {
    const api = createMockApi();
    await api.saveSettings('General', 'global', { notifications: 'false', debug_logging: 'true' });
    const real = api.saveSettings.bind(api);
    const calls: string[] = [];
    vi.spyOn(api, 'saveSettings').mockImplementation(async (tool, scope, values) => {
      calls.push(`${tool}:${JSON.stringify(values)}`);
      if ('notifications' in values) throw new Error('disk full');
      return real(tool, scope, values);
    });
    const notify = vi.fn();
    await renderPage({ api, notify });
    pick('App & updates');
    const button = await screen.findByRole('button', { name: 'Reset to defaults' });
    fireEvent.click(button);
    fireEvent.click(button);
    // Tried twice, then asked about (#5046); Cancel leaves that row and the reset goes on.
    const question = await findQuestion('Some settings were not reset');
    expect(question.spec.body).toContain('Tell me when a long task finishes');
    await act(async () => question.answer(false));
    // Cancel is the end of it: no message repeats what the question said.
    expect(notify).not.toHaveBeenCalled();
    expect(calls.filter((call) => call.includes('debug_logging'))).toHaveLength(1);
    expect(calls.filter((call) => call.includes('notifications'))).toHaveLength(2);
  });

  it('asks once for all the rows a press could not reset, and Retry saves only those (#5046)', async () => {
    const api = createMockApi();
    await api.saveSettings('General', 'global', { notifications: 'false', debug_logging: 'true' });
    const real = api.saveSettings.bind(api);
    let locked = true;
    const calls: string[] = [];
    vi.spyOn(api, 'saveSettings').mockImplementation(async (tool, scope, values) => {
      calls.push(Object.keys(values).join(','));
      if (locked) throw new Error('the settings file is locked');
      return real(tool, scope, values);
    });
    await renderPage({ api, notify: vi.fn() });
    pick('App & updates');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    const question = await findQuestion('Some settings were not reset');
    expect(questions()).toBe(1);
    expect(question.spec.body).toContain('Tell me when a long task finishes');
    expect(question.spec.body).toContain('the settings file is locked');
    // Every row was tried, and tried once more, before the one question.
    const refused = [...new Set(calls)];
    expect(refused.length).toBeGreaterThan(1);
    expect(calls).toHaveLength(refused.length * 2);
    locked = false;
    await act(async () => question.answer(true));
    await waitFor(() => expect(calls).toHaveLength(refused.length * 3));
    expect(questions()).toBe(0);
  });

  it('does not mark a row for an older save that fails after a newer one worked (#5046)', async () => {
    const api = createMockApi();
    const real = api.saveSettings.bind(api);
    let refuse: (reason: Error) => void = () => undefined;
    const save = vi.spyOn(api, 'saveSettings').mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    save.mockImplementation(real);
    await renderPage({ api });
    pick('App & updates');
    const channel = (await screen.findByRole('combobox', { name: /Update channel/ })) as HTMLSelectElement;
    fireEvent.change(channel, { target: { value: 'stable' } });
    fireEvent.change(channel, { target: { value: 'stable' } });
    await waitFor(() => expect(channel.value).toBe('stable'));
    await act(async () => refuse(new Error('the settings file is locked')));
    expect(questions()).toBe(0);
    expect(within(row('app.channel')).queryByText('the settings file is locked')).toBeNull();
  });

  it('asks nothing about a row whose save fails after Settings was left (#5046)', async () => {
    const api = createMockApi();
    let refuse: (reason: Error) => void = () => undefined;
    // Every try is refused: the first when the test says, the ones after at once.
    const save = vi
      .spyOn(api, 'saveSettings')
      .mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)))
      .mockRejectedValue(new Error('the settings file is locked'));
    await renderPage({ api });
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(save).toHaveBeenCalled());
    cleanup();
    await act(async () => refuse(new Error('the settings file is locked')));
    expect(questions()).toBe(0);
  });

  it('still asks about a row whose save fails while another row is saved (#5046)', async () => {
    const api = createMockApi();
    const real = api.saveSettings.bind(api);
    vi.spyOn(api, 'saveSettings').mockImplementation(async (tool, scope, values) => {
      if ('notifications' in values) throw new Error('disk full');
      return real(tool, scope, values);
    });
    await renderPage({ api });
    pick('App & updates');
    fireEvent.click(await screen.findByRole('switch', { name: /Tell me when a long task finishes/ }));
    fireEvent.change(screen.getByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await findQuestion('Tell me when a long task finishes was not saved');
  });

  it('asks once about a panel row whose several values could not be reset (#5046)', async () => {
    const api = createMockApi();
    await api.saveSettings('RecordingCoverage', 'global', { max_missing_run: '7', max_misread_run: '9' });
    const save = vi.spyOn(api, 'saveSettings').mockRejectedValue(new Error('the settings file is locked'));
    await renderPage({ api, notify: vi.fn() });
    pick('Speech to text');
    await screen.findByRole('heading', { level: 2, name: 'Speech to text' });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    const question = await findQuestion('Some settings were not reset');
    expect(question.spec.body).toContain('Recording check rules');
    expect(questions()).toBe(1);
    // Both panel values were tried twice before the one question.
    expect(save.mock.calls.filter(([tool]) => tool === 'RecordingCoverage')).toHaveLength(4);
    await act(async () => question.answer(false));
    expect(questions()).toBe(0);
  });

  it('names the one setting a press could not reset (#5046)', async () => {
    const api = createMockApi();
    await api.saveSettings('General', 'global', { debug_logging: 'true' });
    vi.spyOn(api, 'saveSettings').mockRejectedValue(new Error('the settings file is locked'));
    await renderPage({ api, notify: vi.fn() });
    pick('App & updates');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    const question = await findQuestion('Some settings were not reset');
    expect(question.spec.body).toMatch(/^[^:]+: the settings file is locked$/);
  });

  it('asks once for changed shortcuts and another row, naming both (#5046)', async () => {
    const api = createMockApi();
    await api.saveSettings('Keymap', 'global', { overrides: JSON.stringify({ version: 1, bindings: { 'reading.toggle': ['KeyJ'] } }) });
    await api.saveSettings('Manuscript', 'global', { color_note: '112233' });
    vi.spyOn(api, 'saveSettings').mockRejectedValue(new Error('the settings file is locked'));
    await renderPage({ api, notify: vi.fn() });
    pick('Appearance & keys');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    const question = await findQuestion('Some settings were not reset');
    expect(questions()).toBe(1);
    expect(question.spec.body).toContain('Shortcuts');
    expect(question.spec.body).toContain('Note colour');
  });

  it('stops resetting when the page is closed, instead of writing the remaining rows afterwards', async () => {
    const api = createMockApi();
    await api.saveSettings('General', 'global', { notifications: 'false', debug_logging: 'true' });
    const real = api.saveSettings.bind(api);
    const calls: string[] = [];
    let release: () => void = () => undefined;
    vi.spyOn(api, 'saveSettings').mockImplementation(async (tool, scope, values) => {
      calls.push(Object.keys(values).join(','));
      if (calls.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return real(tool, scope, values);
    });
    await renderPage({ api });
    pick('App & updates');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    cleanup();
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls).toHaveLength(1);
  });

  it('shows the default in every row Reset put back, not the value it had (walkthrough: stale rows)', async () => {
    localStorage.setItem('narration.booth.textSize', '52');
    localStorage.setItem('narration-ui-ribbon-scroll-step', '23');
    localStorage.setItem('narration-ui-motion', 'reduce');
    localStorage.setItem('narration-ui-editing-output', JSON.stringify({ volume: 50, muted: false, rate: 1.5, device: '' }));
    const api = createMockApi();
    await api.windowSetZoom(1.25);
    await renderPage({ api });
    pick('Appearance & keys');
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Booth text size' }).getAttribute('aria-valuetext')).toBe('52 px'));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to defaults' }));
    await waitFor(() => expect(badge('Appearance')).toBeNull());
    await waitFor(() => expect(screen.getByRole('slider', { name: 'Booth text size' }).getAttribute('aria-valuetext')).toBe('40 px'));
    expect(screen.getByRole('slider', { name: /Waveform arrow step/ }).getAttribute('aria-valuetext')).toMatch(/^20 s/);
    expect(screen.getByRole('radio', { name: 'Follow Windows' }).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('combobox', { name: 'Zoom' }) as HTMLSelectElement).value).toBe('1');
    expect(screen.getByRole('button', { name: '1×' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('gives a changed row that has no control of its own a Reset, and focus stays on the row after it (walkthrough)', async () => {
    localStorage.setItem('narration.booth.textSize', '52');
    localStorage.setItem('narration-ui-motion', 'reduce');
    await renderPage();
    pick('Appearance & keys');
    const size = await waitFor(() => {
      const found = row('look.boothSize');
      expect(found).toBeTruthy();
      return found;
    });
    fireEvent.click(within(size).getByRole('button', { name: 'Reset Booth text size to its default' }));
    await waitFor(() => expect(within(row('look.boothSize')).getByRole('slider').getAttribute('aria-valuetext')).toBe('40 px'));
    expect(within(row('look.boothSize')).queryByRole('button', { name: /^Reset Booth text size/ })).toBeNull();
    expect(row('look.boothSize').contains(document.activeElement)).toBe(true);
    // The rows that already carry their own Reset do not get a second one.
    expect(within(row('look.motion')).getAllByRole('button', { name: /^Reset / })).toHaveLength(1);
  });

  it('does not count a Merriam-Webster key as changed, and shows no Reset for it: a secret the narrator pasted has no default', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'pronunciationOnlineKeyStatus').mockResolvedValue({ present: true } as never);
    await renderPage({ api });
    pick('Voice & pronunciation');
    await screen.findByRole('heading', { level: 2, name: 'Voice & pronunciation' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(nav()).queryByLabelText(/changed$/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).toBeNull();
  });
});

describe('Settings: whose a row is', () => {
  const found = (id: string) =>
    waitFor(() => {
      const element = row(id);
      expect(element).toBeTruthy();
      return element;
    });

  it('words per page is for all projects, with an override, and the voice sample rows are this project’s', async () => {
    await renderPage();
    pick('Project');
    const wordsPerPage = await found('project.wordsPerPage');
    expect(within(wordsPerPage).getByText('All projects')).toBeTruthy();
    expect(await within(wordsPerPage).findByRole('button', { name: 'Override for this project: Words per page' })).toBeTruthy();
    pick('Recording & DAW');
    for (const id of ['daw.sampleOutput', 'daw.sampleStorage']) {
      const sample = await found(id);
      expect(within(sample).getByText('This project')).toBeTruthy();
      expect(ROWS.find((meta) => meta.id === id)?.more).not.toMatch(/every project/i);
    }
  });

  it('a project row with a host field has a body of its own, as the page’s control writes only the computer’s value', () => {
    for (const meta of ROWS.filter((candidate) => candidate.scope === 'project' && candidate.field)) {
      expect({ ...RECORDING_CONTROLS, ...PROJECT_CONTROLS }[meta.id], meta.id).toBeTruthy();
    }
  });

  it('In this project lists every row marked This project, changed or not', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    await userEvent.click(screen.getByRole('button', { name: 'In this project' }));
    for (const meta of ROWS.filter((candidate) => candidate.scope === 'project' && !candidate.needs)) expect(row(meta.id), meta.id).toBeTruthy();
    expect(row('project.wordsPerPage')).toBeFalsy();
  });

  it('Override for this project and Use computer setting keep the keyboard, and Saved stands beside the value that changed', async () => {
    await renderPage();
    pick('Project');
    const wordsPerPage = await found('project.wordsPerPage');
    const override = await within(wordsPerPage).findByRole('button', { name: 'Override for this project: Words per page' });
    override.focus();
    await userEvent.keyboard('{Enter}');
    const own = await within(wordsPerPage).findByRole('textbox', { name: 'Words per page (this project)' });
    await waitFor(() => expect(document.activeElement).toBe(own));
    const line = () => wordsPerPage.querySelector<HTMLElement>('[data-override]')!;
    expect(within(line()).getByText('Saved')).toBeTruthy();
    expect(within(wordsPerPage).getAllByText('Saved')).toHaveLength(1);

    const back = within(wordsPerPage).getByRole('button', { name: 'Use computer setting for Words per page' });
    back.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(within(wordsPerPage).getByRole('button', { name: 'Override for this project: Words per page' })));

    const computer = within(wordsPerPage).getByRole('textbox', { name: 'Words per page (all projects)' });
    await userEvent.clear(computer);
    await userEvent.type(computer, '300{Enter}');
    await waitFor(() => expect(wordsPerPage.querySelector('[data-control-line]')?.textContent).toContain('Saved'));
  });
});

describe('Settings: the keyboard over Override for this project', () => {
  const found = (id: string) =>
    waitFor(() => {
      const element = row(id);
      expect(element).toBeTruthy();
      return element;
    });
  const overrideButton = (element: HTMLElement) => within(element).findByRole('button', { name: /^Override for this project/ });
  const computerButton = (element: HTMLElement) => within(element).findByRole('button', { name: /^Use computer setting/ });

  it('a double Enter on either button leaves a switch row as the first press put it', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    pick('Project');
    const build = await found('project.build');
    (await overrideButton(build)).focus();
    await userEvent.keyboard('{Enter}{Enter}');
    const own = await within(build).findByRole('switch', { name: 'Build the Story Bible after import (this project):' });
    await waitFor(() => expect(document.activeElement).toBe(own));
    await userEvent.keyboard('{Enter}');
    expect(own.getAttribute('aria-checked')).toBe('true');
    expect(save).toHaveBeenCalledTimes(1);

    (await computerButton(build)).focus();
    await userEvent.keyboard('{Enter}{Enter}');
    const back = await overrideButton(build);
    await waitFor(() => expect(document.activeElement).toBe(back));
    await userEvent.keyboard('{Enter}');
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('a second Enter while the save is out sends nothing more', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings').mockImplementation(() => new Promise(() => {}));
    await renderPage({ api });
    pick('Project');
    const build = await found('project.build');
    (await overrideButton(build)).focus();
    await userEvent.keyboard('{Enter}{Enter}');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a list', 'Project', 'project.spacy'],
    ['a colour', 'Appearance & keys', 'look.note'],
  ])('lands on this project’s own control on %s row', async (_kind, category, id) => {
    await renderPage();
    pick(category);
    const element = await found(id);
    (await overrideButton(element)).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(element.querySelector('[data-override]')?.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).toBe(element.querySelector('[data-override]')!.querySelector('select, button, input'));
    expect(document.activeElement?.textContent).not.toContain('Use computer setting');
  });

  it('a number that is not set yet opens an empty project box with the keyboard in it', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    const gap = await found('editing.maxGap');
    (await overrideButton(gap)).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(within(gap).getByRole('textbox', { name: 'Longest empty gap (this project)' })));
  });

  it('Use computer setting under In this project hands the keyboard on when the row leaves the list', async () => {
    await renderPage();
    pick('Project');
    const build = await found('project.build');
    await userEvent.click(await overrideButton(build));
    await userEvent.click(screen.getByRole('button', { name: 'In this project' }));
    const listed = await found('project.build');
    (await computerButton(listed)).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(row('project.build')).toBeFalsy());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });
});

describe('Settings: search and filters', () => {
  it.each(['colour', 'category', 'kind'])('finds Entry types by “%s” (#3903)', async (word) => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    await userEvent.type(screen.getByRole('textbox', { name: 'Search settings' }), word);
    await waitFor(() => expect(row('project.types')).toBeTruthy());
  });

  it('finds a setting by a word that is not in its name, across categories', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    await userEvent.type(screen.getByRole('textbox', { name: 'Search settings' }), 'whisper');
    expect(row('stt.model')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: /Speech to text/ })).toBeTruthy();
  });

  it('finds a setting only one page reads under the topic it belongs to', async () => {
    await renderPage();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search settings' }), 'breath');
    const found = document.querySelector<HTMLElement>('[data-row="editing.cleanup"]');
    expect(found).toBeTruthy();
    expect(found!.closest('section[aria-label="Recording & DAW"]')).toBeTruthy();
  });

  it('keeps the punch pre-roll and the Audacity backups editable here, each in its category with the page it is also set on', async () => {
    await renderPage({ api: createMockApi({}, { dawChoice: { chosen: 'Audacity' }, daw: { daw: 'Audacity' } }) });
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search settings' }), 'preroll');
    const punch = await waitForRow('daw.punchPreroll');
    expect(within(punch).getByRole('button', { name: /Go to Booth/ })).toBeTruthy();
    expect(within(punch).getByText(/Also set in Booth/)).toBeTruthy();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search settings' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Search settings' }), 'retention');
    const backups = await waitForRow('daw.backups');
    expect(within(backups).getByText(/Also set in Editing/)).toBeTruthy();
  });

  it('does not draw the Audacity backups row while the project records with REAPER', async () => {
    await renderPage();
    expect(await waitForRow('daw.punchPreroll')).toBeTruthy();
    expect(row('daw.backups')).toBeNull();
  });

  it('keeps the punch pre-roll in Settings with the built-in recorder, and does not draw the Audacity backups row for a tool that keeps none', async () => {
    const api = createMockApi({}, { dawChoice: { chosen: 'Built-in' }, daw: { daw: 'Built-in' }, recording: { engine: 'builtin' } });
    await renderPage({ api });
    // A computer-wide value: the Booth does not offer it with a recorder that does not punch, but Settings keeps it for every project.
    expect(await waitForRow('daw.punchPreroll')).toBeTruthy();
    expect(row('daw.backups')).toBeNull();
  });

  it('a value saved through a panel row marks the row Changed and counts it', async () => {
    await renderPage();
    pick('Delivery');
    const entry = await waitForRow('proofing.preview');
    const target = await within(entry).findByRole('textbox', { name: 'Target length (seconds)' });
    fireEvent.change(target, { target: { value: '240' } });
    fireEvent.click(within(entry).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(row('proofing.preview').getAttribute('data-changed')).toBe('true'));
    expect(within(nav()).getByRole('button', { name: /^Delivery/ }).textContent).toMatch(/1/);
  });

  it('a panel in a row has no heading of its own: the row names it, the panel keeps its scope switch', async () => {
    await renderPage();
    pick('Speech to text');
    const entry = await waitForRow('stt.rules');
    const panel = await within(entry).findByRole('region', { name: 'Recording check' });
    expect(within(panel).queryAllByRole('heading')).toHaveLength(0);
    expect(within(panel).getByRole('group', { name: 'Recording check scope' })).toBeTruthy();
  });

  it('lists the favourite effects under Recording & DAW, beside the effects coverage cap', async () => {
    await renderPage();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search settings' }), 'plugin');
    const entry = await waitForRow('daw.fxFavourites');
    expect(entry.closest('section[aria-label="Recording & DAW"]')).toBeTruthy();
  });

  it('Escape clears the search', async () => {
    await renderPage();
    const box = (await screen.findByRole('textbox', { name: 'Search settings' })) as HTMLInputElement;
    await userEvent.type(box, 'zzzz');
    expect(screen.getByText('No settings match “zzzz”')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(box.value).toBe('');
    expect(screen.queryByText('No settings match “zzzz”')).toBeNull();
  });

  it('says so when nothing matches', async () => {
    await renderPage();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search settings' }), 'zzzz');
    expect(screen.getByText('No settings match “zzzz”')).toBeTruthy();
    expect(screen.getByText(/Try a word from the setting’s name/)).toBeTruthy();
  });

  it('Changed lists what differs from the default, wherever it is, and says when nothing does', async () => {
    const api = createMockApi();
    await renderPage({ api });
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
    expect(screen.getByText('Nothing is changed from the defaults')).toBeTruthy();
    // No search was typed, so there is no word to try instead.
    expect(screen.queryByText(/Try a word from the setting’s name/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(within(row('app.channel')).getByText('Changed')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
    expect(row('app.channel')).toBeTruthy();
  });

  it('keeps keyboard focus in the page after Reset removes a row from the Changed list (#3196)', async () => {
    const api = createMockApi();
    await renderPage({ api });
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(within(row('app.channel')).getByText('Changed')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
    const reset = within(row('app.channel')).getByRole('button', { name: /Reset Update channel/ });
    reset.focus();
    fireEvent.click(reset);
    await waitFor(() => expect(document.querySelector('[data-row="app.channel"]')).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  // Issue 2636: Changed read only the host's files, so a setting this window keeps (Start tone) never showed under it. One change of every
  // kind of row, so a row kind that Changed cannot see fails here.
  it('Changed lists a changed row of every kind, custom bodies included', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });

    // This project (a custom body): record with the built-in recorder, not REAPER.
    fireEvent.click(await screen.findByRole('radio', { name: /^Built-in recorder/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to the built-in recorder' }));
    await waitFor(() => expect(within(row('daw.engine')).getByText('Changed')).toBeTruthy());

    // This window (browser scope): Start tone and Theme.
    fireEvent.click(within(row('daw.startTone')).getByRole('switch'));
    // The row says so at once, and the category count follows without another interaction.
    expect(within(row('daw.startTone')).getByText('Changed')).toBeTruthy();
    expect(within(nav()).getByRole('button', { name: /^Recording & DAW.*2 changed/ })).toBeTruthy();
    pick('Appearance');
    fireEvent.click(await within(await waitForRow('look.theme')).findByRole('radio', { name: 'Dark' }));
    fireEvent.click(within(row('look.motion')).getByRole('radio', { name: 'Reduce' }));
    fireEvent.change(within(row('look.waveScrollStep')).getByRole('slider', { name: 'Waveform arrow step' }), { target: { value: '27' } });
    const font = within(row('look.reader')).getByRole('combobox', { name: 'Reader font' });
    fireEvent.change(font, { target: { value: 'Verdana' } });

    // This computer (a custom body): the window zoom.
    fireEvent.change(await within(await waitForRow('look.zoom')).findByRole('combobox', { name: 'Zoom' }), { target: { value: '1.25' } });
    await waitFor(() => expect(within(row('look.zoom')).getByText('Changed')).toBeTruthy());

    // This project overrides the computer's value.
    pick('Speech');
    fireEvent.click(await within(await waitForRow('stt.model')).findByRole('button', { name: /Override for this project/ }));

    // The computer's file.
    pick('App & updates');
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(within(row('app.channel')).getByText('Changed')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
    for (const id of [
      'daw.engine',
      'daw.startTone',
      'look.theme',
      'look.motion',
      'look.waveScrollStep',
      'look.reader',
      'look.zoom',
      'stt.model',
      'app.channel',
    ])
      expect(row(id), id).toBeTruthy();
  }, 60_000);
});

// Issue 2729: four rows had no default to compare with. Each is listed under Changed once it differs from what ships, and none is while it is the default.
describe('Settings: Changed lists the delivery default, the Story Bible types, the mark types and the credits', () => {
  const ROWS = ['delivery.default', 'project.types', 'project.marks', 'project.credits'];

  it('lists none of them while they are what ships', async () => {
    await renderPage({ api: createMockApi() });
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
    expect(screen.getByText('Nothing is changed from the defaults')).toBeTruthy();
    for (const id of ROWS) expect(row(id), id).toBeFalsy();
  });

  it.each([
    [
      'delivery.default',
      async (api: ReturnType<typeof createMockApi>) => {
        const copy = await api.deliveryDuplicateProfile('acx', '2026-09');
        await api.deliverySelectProfile('global', copy.id, '');
      },
    ],
    ['project.types', async (api: ReturnType<typeof createMockApi>) => api.guideTypeAdd('Creature')],
    [
      'project.marks',
      async (api: ReturnType<typeof createMockApi>) => {
        const { types } = await api.marksList();
        await api.marksSaveTypes([...types, { key: '', name: 'Accent', colour: 'info', style: 'box', asks: false }], false);
      },
    ],
    ['project.credits', async (api: ReturnType<typeof createMockApi>) => void (await api.saveCreditsProjectValues({ title: 'Alice' }))],
  ])(
    'lists %s once it differs, and only that row',
    async (id, change) => {
      const api = createMockApi();
      await change(api);
      await renderPage({ api });
      await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
      fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
      await waitForRow(id);
      for (const other of ROWS.filter((candidate) => candidate !== id)) expect(row(other), other).toBeFalsy();
    },
    30_000,
  );
});

describe('Settings: putting Changed rows back while the Changed list is open', () => {
  // ux-review of the Changed list saw one crash ("useSettingsStore needs a SettingsStoreProvider") after resetting Zoom. Repeated so a race shows.
  it.each(Array.from({ length: 5 }, (_, n) => n + 1))(
    'Zoom, Start tone and the recorder leave the list when put back (run %i)',
    async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await renderPage();
        await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
        fireEvent.click(within(row('daw.startTone')).getByRole('switch'));
        pick('Appearance');
        fireEvent.change(await within(await waitForRow('look.zoom')).findByRole('combobox', { name: 'Zoom' }), { target: { value: '1.25' } });
        await waitFor(() => expect(within(row('look.zoom')).getByText('Changed')).toBeTruthy());
        fireEvent.click(screen.getByRole('button', { name: 'Changed' }));
        await waitFor(() => expect(row('look.zoom')).toBeTruthy());
        expect(row('daw.startTone')).toBeTruthy();

        fireEvent.click(within(row('look.zoom')).getByRole('button', { name: 'Reset zoom to 100%' }));
        await waitFor(() => expect(row('look.zoom')).toBeNull());
        fireEvent.click(within(row('daw.startTone')).getByRole('switch'));
        await waitFor(() => expect(row('daw.startTone')).toBeNull());

        expect(screen.queryByText(/Something went wrong/)).toBeNull();
        expect(screen.getByText('Nothing is changed from the defaults')).toBeTruthy();
        expect(errors.mock.calls.flat().join(' ')).not.toMatch(/SettingsStoreProvider/);
      } finally {
        errors.mockRestore();
      }
    },
    60_000,
  );
});

describe('Settings: arriving from another page', () => {
  it('opens on the setting and focuses it', async () => {
    await renderPage({ api: createMockApi({}, { recording: { engine: 'builtin' } }), initialCategory: 'Teleprompter' });
    const mic = await screen.findByRole('combobox', { name: /Microphone/ });
    await waitFor(() => expect(document.activeElement).toBe(mic));
    expect(
      within(nav())
        .getByRole('button', { name: /^Recording & DAW/ })
        .getAttribute('aria-current'),
    ).toBe('page');
  });
});

describe('Settings: Back to the page a link came from', () => {
  it('offers Back to the page named by the path, and goes there', async () => {
    const { go } = await renderPage({ cameFrom: '/booth?target=x', initialCategory: 'Teleprompter' });
    fireEvent.click(await screen.findByRole('button', { name: /Back to Booth/ }));
    expect(go).toHaveBeenCalledWith('/booth?target=x');
  });

  it('offers no Back when the narrator came by the navigation rail', async () => {
    await renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
  });
});

describe('Settings: states', () => {
  it('loading shows placeholders and marks the pane busy', async () => {
    const api = createMockApi();
    api.settingsForScope = () => new Promise(() => undefined);
    await renderPage({ api });
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.getByText('Reading your settings…')).toBeTruthy();
  });

  it('loading keeps the title and blurb of the loaded page and draws section cards of label and control rows', async () => {
    const api = createMockApi();
    api.settingsForScope = () => new Promise(() => undefined);
    await renderPage({ api });
    const busy = document.querySelector<HTMLElement>('[aria-busy="true"]')!;
    expect(within(busy).getByRole('heading', { level: 2, name: 'Recording & DAW' }).className).toContain('text-[1.125rem]');
    expect(busy.textContent).toContain('How the app records');
    expect(busy.querySelectorAll('.rounded-\\[var\\(--radius-card\\)\\]').length).toBeGreaterThan(1);
    expect(busy.querySelector('[class*="grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]"]')).toBeTruthy();
  });

  it('an unreadable settings file is said in a toast, disables the controls and Retry recovers', async () => {
    fakeClock();
    const api = createMockApi();
    const read = api.settingsForScope.bind(api);
    let failing = true;
    api.settingsForScope = async (scope) => {
      if (failing) throw new Error('the settings file is damaged');
      return read(scope);
    };
    await renderPage({ api });
    await screen.findByRole('button', { name: 'Read the settings again' });
    await failTwiceMore();
    expect((await findToast('Your settings could not be read.')).action).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Read the settings again' }));
    await screen.findByRole('heading', { level: 2, name: 'Recording & DAW' });
    await waitFor(() => expect(toastTexts()).toEqual([]));
    expect(screen.queryByRole('button', { name: 'Read the settings again' })).toBeNull();
    expect(screen.queryByText('Settings not read')).toBeNull();
  });

  it('keeps “Settings not read” and its reason after the toast has gone, and says it no second time', async () => {
    fakeClock();
    const api = createMockApi();
    api.settingsForScope = async () => {
      throw new Error('the settings file is damaged');
    };
    await renderPage({ api });
    await screen.findByRole('button', { name: 'Read the settings again' });
    await failTwiceMore();
    await findToast('Your settings could not be read.');
    clearToasts();
    expect(screen.getByText('Settings not read')).toBeTruthy();
    // The reason opens from the keyboard.
    screen.getByRole('button', { name: 'Why your settings were not read' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText(/^the settings file is damaged\. Nothing can be changed/)).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    fireEvent.click(screen.getByRole('button', { name: 'Read the settings again' }));
    await act(async () => {});
    expect(toastTexts()).toEqual([]);
  });

  it('does not toast a read failure the page already says, and toasts a project read failure it does not (alignment audit R3SE2-4)', async () => {
    fakeClock();
    const api = createMockApi();
    api.settingsForScope = async () => {
      throw new Error('the settings file is damaged');
    };
    await renderPage({ api });
    await screen.findByRole('button', { name: 'Read the settings again' });
    await failTwiceMore();
    await findToast('Your settings could not be read.');
    // Both reads have ended by now; let the last one's handler run.
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(toastTexts()).toEqual([expect.stringContaining('Your settings could not be read.')]);
    expect(toastTexts()[0]).not.toContain('project');

    cleanup();
    clearToasts();
    const other = createMockApi();
    const read = other.settingsForScope.bind(other);
    other.settingsForScope = async (scope) => {
      if (scope === 'project') throw new Error('the project file is locked');
      return read(scope);
    };
    await renderPage({ api: other });
    await act(async () => {});
    await failTwiceMore();
    expect((await findToast('the project file is locked')).action).toBeUndefined();
    expect(toastTexts().filter((text) => text.includes('Your settings could not be read.'))).toEqual([]);
  });

  it('has a Category button that opens the list', async () => {
    await renderPage();
    const toggle = await screen.findByRole('button', { name: /Category/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
});
