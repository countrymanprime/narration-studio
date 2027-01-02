// @vitest-environment jsdom
import { findQuestion, questions, clearQuestions } from '../../../fixtures/toasts';
import { findToast } from '../../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi, type MockUpdateSeed } from '../../../api/mockApi';
import { StudioProvider } from '../../../studio/StudioProvider';
import { ThemeProvider } from '../../../theme/ThemeContext';
import { THEME_STORAGE_KEY } from '../../../theme/theme';
import { MOTION_STORAGE_KEY } from '../../../motion';
import type { NarrationApi } from '../../../types';
import { TooltipProvider } from '../../primitives/Tooltip';
import { TEXT_PREFS_STORAGE_KEY } from '../../script/page/tools/text/readerText';
import { SettingsPage } from '../page/SettingsPage';
import { brand } from '../../../brand.gen';
import { overlay } from '../../../overlay/overlayService';
import { LOG_FOLDER_WAIT_MS } from '../row/logFolderRequest';

afterEach(() => act(() => clearQuestions()));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function renderPage({
  api = createMockApi(),
  initialCategory,
  go = vi.fn(),
  notify = vi.fn(),
  onProjectDataCleared = vi.fn(async () => undefined),
}: {
  api?: NarrationApi;
  initialCategory?: string;
  go?: (path: string) => void;
  notify?: (message: string) => void;
  onProjectDataCleared?: () => Promise<void>;
} = {}) {
  const data = await api.bootstrap();
  render(
    <MemoryRouter>
      <ThemeProvider>
        <ApiProvider api={api}>
          <StudioProvider>
            <TooltipProvider>
              <SettingsPage
                data={data}
                notify={notify}
                onDirtyChange={vi.fn()}
                registerActions={vi.fn()}
                onProjectDataCleared={onProjectDataCleared}
                onLinkDawFile={vi.fn()}
                go={go}
                refreshBootstrap={async () => undefined}
                initialCategory={initialCategory}
              />
            </TooltipProvider>
          </StudioProvider>
        </ApiProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );
  return { api, data, go, notify, onProjectDataCleared };
}

const nav = () => screen.getByRole('navigation', { name: 'Settings categories' });
async function open(category: string, heading = category) {
  fireEvent.click(within(nav()).getByRole('button', { name: new RegExp(`^${category}`) }));
  await screen.findByRole('heading', { level: 2, name: heading });
}
const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const openAdvanced = async () => fireEvent.click(await screen.findByRole('button', { name: /Advanced/ }));

describe('Settings: Project', () => {
  it('Replace manuscript is in Settings, under Project, with when it was imported and its size', async () => {
    const { data } = await renderPage();
    await open('Project');
    const manuscript = row('project.manuscript');
    expect(within(manuscript).getByText(/^Imported .* · [\d,]+ words$/)).toBeTruthy();
    expect(data.manuscript).toBeTruthy();
    expect(within(manuscript).getByRole('button', { name: /Replace manuscript|Import manuscript/ })).toBeTruthy();
  });

  it('lists the marks and opens the marks dialog', async () => {
    const api = createMockApi();
    const types = (await api.marksList()).types;
    await renderPage({ api });
    await open('Project');
    const marks = row('project.marks');
    await within(marks).findByText(types[0].name);
    expect(
      within(marks)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(types.map((type) => (type.asks ? `${type.name} · tracks a reply` : type.name)));
    await userEvent.click(within(marks).getByRole('button', { name: 'Edit marks…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Define how you mark up' });
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(types.length));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  // Alignment audit (XSE2-23, XSE2-24): Edit marks sits beside the pills, and the manuscript line is above its button at every width.
  it('keeps Edit marks at the top right beside the pills, and the manuscript line above its button', async () => {
    await renderPage();
    await open('Project');
    const marks = row('project.marks');
    const edit = await within(marks).findByRole('button', { name: 'Edit marks…' });
    const grid = within(marks).getByRole('list').parentElement!;
    expect(grid.className).toContain('grid-cols-[minmax(0,1fr)_auto]');
    expect(grid.contains(edit)).toBe(true);
    const manuscript = row('project.manuscript');
    expect(within(manuscript).getByText(/^Imported /).parentElement!.className).toContain('flex-col');
  });

  it('clearing derived data asks first, and clears only after the confirm', async () => {
    const api = createMockApi();
    const clear = vi.spyOn(api, 'clearProjectData');
    const { onProjectDataCleared } = await renderPage({ api });
    await open('Project');
    await openAdvanced();
    await userEvent.click(within(row('project.data')).getByRole('button', { name: 'Clear derived data…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Clear this project’s data?' });
    // It says everything that goes, the narrator's own samples and dictionary first, and the keyboard is on Cancel (#4934).
    expect(
      within(dialog).getByText(
        /^This deletes the manuscript, your voice samples and your dictionary, and clears everything made from the manuscript: .* The link to the REAPER project file is removed too.* Other settings stay\. This cannot be undone\.$/,
      ),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(clear).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(clear).not.toHaveBeenCalled();
    await userEvent.click(within(row('project.data')).getByRole('button', { name: 'Clear derived data…' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Clear project data' }));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onProjectDataCleared).toHaveBeenCalled());
  });

  it('deleting the Story Bible asks first, counts what goes, and deletes only the Story Bible', async () => {
    const api = createMockApi();
    const deleteAll = vi.spyOn(api, 'guideDeleteAll');
    const clear = vi.spyOn(api, 'clearProjectData');
    const entries = (await api.guideEntities()).length;
    await renderPage({ api });
    await open('Project');
    await openAdvanced();
    const button = () => within(row('project.bibleData')).getByRole('button', { name: 'Delete Story Bible data…' });
    await userEvent.click(button());
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Story Bible data' });
    expect(within(dialog).getByText(/Delete the Story Bible of/).textContent).toContain(entries === 1 ? 'one entry' : `${entries.toLocaleString()} entries`);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleteAll).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleteAll).not.toHaveBeenCalled();
    await userEvent.click(button());
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete Story Bible data' }));
    await waitFor(() => expect(deleteAll).toHaveBeenCalledTimes(1));
    expect(clear).not.toHaveBeenCalled();
    expect(await api.guideEntities()).toEqual([]);
  });

  it('deleting the Story Bible asks the Changed marks to read the project again', async () => {
    const api = createMockApi();
    const types = vi.spyOn(api, 'guideTypesChanged');
    await renderPage({ api });
    await open('Project');
    await openAdvanced();
    await waitFor(() => expect(types).toHaveBeenCalled());
    const before = types.mock.calls.length;
    await userEvent.click(within(row('project.bibleData')).getByRole('button', { name: 'Delete Story Bible data…' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete Story Bible data' }));
    await waitFor(() => expect(types.mock.calls.length).toBeGreaterThan(before));
  });

  describe('credits', () => {
    it('summarises the opening and closing credits and the retail sample, and edits them in place', async () => {
      const api = createMockApi();
      await renderPage({ api });
      await open('Project');
      const credits = row('project.credits');
      await within(credits).findByText('Opening credits');
      expect(within(credits).getByText('Closing credits')).toBeTruthy();
      expect(within(credits).getByText('Retail sample')).toBeTruthy();
      await userEvent.click(within(credits).getByRole('button', { name: 'Edit credits…' }));
      // The real editor: the template library and the project's values.
      expect(await within(credits).findByLabelText('Title')).toBeTruthy();
      expect(within(credits).getByRole('button', { name: 'Close credits editor' })).toBeTruthy();
      await userEvent.click(within(credits).getByRole('button', { name: 'Close credits editor' }));
      expect(await within(credits).findByText('Opening credits')).toBeTruthy();
    });

    // Alignment audit (XSE2-12, XSE1-23): the summary is one small table, its labels the row's text size, every line with a badge.
    it('lays the summary out as label, badge and detail columns, the labels no bigger than the row title', async () => {
      await renderPage();
      await open('Project');
      const credits = row('project.credits');
      const label = await within(credits).findByText('Opening credits');
      expect(label.className).toContain('text-[0.875rem]');
      const summary = credits.querySelector<HTMLElement>('[data-credits-summary]')!;
      expect(summary.className).toContain('grid-cols-[minmax(0,9rem)_minmax(0,auto)_minmax(0,1fr)]');
      for (const line of summary.querySelectorAll<HTMLElement>('[data-credits]')) expect(line.className).toContain('grid-cols-subgrid');
      expect(within(summary.querySelector<HTMLElement>('[data-credits="Retail sample"]')!).getByText(/Chosen|Not chosen/)).toBeTruthy();
    });

    // #4502: one narrator name. Credits shows the one in use and the way to the row; the editor stays as it is.
    it('shows the narrator name in use and takes the narrator to its box, keeping the editor and what is typed in it', async () => {
      const api = createMockApi();
      await renderPage({ api });
      await open('Project');
      const credits = row('project.credits');
      await userEvent.click(await within(credits).findByRole('button', { name: 'Edit credits…' }));
      const body = await within(credits).findByLabelText('Body');
      await userEvent.type(body, ' Typed and not saved.');
      const line = () => credits.querySelector<HTMLElement>('[data-credits-narrator]')!;
      await waitFor(() => expect(line().textContent).toContain('Not set'));
      await userEvent.click(within(line()).getByRole('button', { name: 'Add narrator name' }));
      const box = within(row('project.narrator')).getByRole('textbox', { name: 'Narrator name (all projects)' });
      await waitFor(() => expect(document.activeElement).toBe(box));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect((body as HTMLTextAreaElement).value).toContain('Typed and not saved.');

      await userEvent.type(box, 'Ada Reader{Enter}');
      await waitFor(() => expect(line().textContent).toContain('Ada Reader· all projects'));

      await userEvent.click(within(row('project.narrator')).getByRole('button', { name: /^Override/ }));
      const own = await within(row('project.narrator')).findByRole('textbox', { name: 'Narrator name (this project)' });
      await userEvent.clear(own);
      await userEvent.type(own, 'Sam Booth{Enter}');
      await waitFor(() => expect(line().textContent).toContain('Sam Booth· this project'));
      await userEvent.click(within(line()).getByRole('button', { name: 'Change narrator name' }));
      await waitFor(() => expect(document.activeElement).toBe(own));
    });

    it('a /settings#narrator link lands on the Narrator name box', async () => {
      await renderPage({ initialCategory: 'Narrator' });
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Narrator name (all projects)' })));
    });

    it('a /settings#credits link lands on the row', async () => {
      await renderPage({ initialCategory: 'Credits' });
      await screen.findByRole('heading', { level: 2, name: 'Project' });
      await waitFor(() => expect(row('project.credits')).toBeTruthy());
      expect(within(row('project.credits')).getByRole('button', { name: 'Edit credits…' })).toBeTruthy();
    });
  });

  describe('Story Bible types', () => {
    const types = () => row('project.types');
    const nameField = (type: string) => within(types()).getByRole('textbox', { name: `Type name: ${type}` }) as HTMLInputElement;
    const removeButton = (type: string) => within(types()).getByRole('button', { name: `Remove ${type}` });
    async function openTypes(api = createMockApi()) {
      await renderPage({ api });
      await open('Project');
      await within(types()).findByRole('textbox', { name: 'Type name: Character' });
      return api;
    }

    // Alignment audit (R3SE1-2, XSE2-10, XSE1-15): the list measures its own width, a type's two lines sit closer than two types, the second
    // line starts under the name box, the count keeps one width so the Remove buttons line up, and New type is as wide as a name box.
    it('lays the types out as one list with one grid: counts one width, second line under the name, New type like a name box', async () => {
      await openTypes();
      const list = types().querySelector('ul')!;
      expect(list.parentElement!.className).toContain('@container');
      expect(list.parentElement!.className).toContain('w-full');
      expect(list.className).toContain('gap-5');
      const count = types().querySelector<HTMLElement>('[data-type-count="Place"]')!;
      expect(count.className).toMatch(/(^| )min-w-\[60px\]/);
      expect(count.className).toContain('text-right');
      expect(count.parentElement!.className).toContain('pl-6');
      // The name boxes grow with the row, so a long name can be read whole.
      expect(within(types()).getByRole('textbox', { name: 'New type' }).className).toContain('flex-1');
      expect(nameField('Place').className).toContain('flex-1');
      expect(nameField('Place').className).not.toContain('max-w-');
    });

    it('lists each type with its entry count', async () => {
      await openTypes();
      await waitFor(() => expect(types().querySelector('[data-type-count="Character"]')?.textContent).toBe('6 entries'));
      expect(types().querySelector('[data-type-count="Place"]')?.textContent).toBe('1 entry');
    });

    it('renaming a type moves its entries', async () => {
      const api = await openTypes();
      const rename = vi.spyOn(api, 'guideTypeRename');
      const field = nameField('Place');
      await userEvent.clear(field);
      await userEvent.type(field, 'Location{Enter}');
      await waitFor(() => expect(rename).toHaveBeenCalledWith('Place', 'Location'));
      expect(await within(types()).findByRole('textbox', { name: 'Type name: Location' })).toBeTruthy();
      await waitFor(() => expect(types().querySelector('[data-type-count="Location"]')?.textContent).toBe('1 entry'));
    });

    it('refuses an empty name and a taken one, and the field goes back', async () => {
      const api = await openTypes();
      const rename = vi.spyOn(api, 'guideTypeRename');
      await userEvent.clear(nameField('Place'));
      await userEvent.tab();
      await findToast('Give the type a new name.');
      expect(rename).not.toHaveBeenCalled();
      expect(nameField('Place').value).toBe('Place');
      await userEvent.clear(nameField('Place'));
      await userEvent.type(nameField('Place'), 'Character{Enter}');
      await waitFor(() => expect(nameField('Place').value).toBe('Place'));
    });

    it('changes the colour', async () => {
      const api = await openTypes();
      const setColour = vi.spyOn(api, 'guideTypeSetColour');
      await userEvent.click(within(types()).getByRole('button', { name: 'Colour for Place: Blue' }));
      await userEvent.click(await screen.findByRole('radio', { name: 'Rose' }));
      await waitFor(() => expect(setColour).toHaveBeenCalledWith('Place', 'rose'));
    });

    it('Remove is disabled while a type is in use; a new type can be added and removed', async () => {
      await openTypes();
      await waitFor(() => expect(types().querySelector('[data-type-count="Character"]')?.textContent).toBe('6 entries'));
      expect(removeButton('Character').getAttribute('aria-disabled')).toBe('true');
      await userEvent.type(within(types()).getByRole('textbox', { name: 'New type' }), 'Creature');
      await userEvent.click(within(types()).getByRole('button', { name: 'Add type' }));
      await within(types()).findByRole('textbox', { name: 'Type name: Creature' });
      await waitFor(() => expect(removeButton('Creature').getAttribute('aria-disabled')).toBeNull());
      await userEvent.click(removeButton('Creature'));
      await waitFor(() => expect(within(types()).queryByRole('textbox', { name: 'Type name: Creature' })).toBeNull());
    });

    it('adding needs a name', async () => {
      const api = await openTypes();
      const add = vi.spyOn(api, 'guideTypeAdd');
      await userEvent.click(within(types()).getByRole('button', { name: 'Add type' }));
      await findToast('Give the type a new name.');
      expect(add).not.toHaveBeenCalled();
    });

    it('the last type stays', async () => {
      const api = createMockApi();
      const only = (await api.guideTypes())[0];
      api.guideTypes = async () => [only];
      api.guideEntities = async () => [];
      await openTypes(api);
      await waitFor(() => expect(types().querySelector(`[data-type-count="${only.name}"]`)?.textContent).toBe('0 entries'));
      expect(removeButton(only.name).getAttribute('aria-disabled')).toBe('true');
    });
  });
});

describe('Settings: Appearance & keys', () => {
  it('theme radios save the choice to this browser', async () => {
    await renderPage();
    await open('Appearance & keys');
    const theme = row('look.theme');
    expect(within(theme).getByRole('radio', { name: 'Match my system' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(within(theme).getByRole('radio', { name: 'Dark' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await userEvent.click(within(theme).getByRole('radio', { name: 'Light' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('motion radios save the choice to this browser and set data-motion', async () => {
    await renderPage();
    await open('Appearance & keys');
    const motion = row('look.motion');
    expect(within(motion).getByRole('radio', { name: 'Follow Windows' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(within(motion).getByRole('radio', { name: 'Reduce' }));
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe('reduce');
    expect(document.documentElement.dataset.motion).toBe('reduce');
    await userEvent.click(within(motion).getByRole('radio', { name: 'Follow Windows' }));
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe('system');
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });

  // Alignment audit XSE2-13: Reader text is four settings rows, each titled once, not a sub-form with its own labels inside one row.
  it('reader text is four rows that change one set of saved choices, shown in the preview under Column width', async () => {
    await renderPage();
    await open('Appearance & keys');
    const font = row('look.reader');
    const size = row('look.readerSize');
    const spacing = row('look.readerSpacing');
    const width = row('look.readerWidth');
    expect(within(font).getByText('Reader font')).toBeTruthy();
    expect(within(size).getByText('Reader text size')).toBeTruthy();
    expect(within(spacing).getByText('Line spacing')).toBeTruthy();
    expect(within(width).getByText('Column width')).toBeTruthy();
    expect(within(font).getByRole('combobox', { name: 'Reader font' }).className).toContain('max-w-80');
    // No second label style in the body: the row's title names the control.
    for (const name of ['Font', 'Size']) expect(within(font.parentElement!).queryByText(name, { exact: true })).toBeNull();
    const preview = within(width).getByTestId('reader-text-preview');
    expect(preview.textContent).toContain('Off with her head!');
    expect(preview.style.fontSize).toBe('20px');
    fireEvent.change(within(size).getByRole('slider', { name: 'Reader text size' }), { target: { value: '5' } });
    fireEvent.change(within(spacing).getByRole('slider', { name: 'Line spacing' }), { target: { value: '2.2' } });
    expect(within(width).getByTestId('reader-text-preview').style.fontSize).toBe('24px');
    expect(within(width).getByTestId('reader-text-preview').style.lineHeight).toBe('2.2');
    expect(JSON.parse(localStorage.getItem(TEXT_PREFS_STORAGE_KEY)!)).toMatchObject({ size: 24, spacing: 2.2 });
  });

  it('zoom sets the window zoom, saves it, and resets', async () => {
    const api = createMockApi();
    const set = vi.spyOn(api, 'windowSetZoom');
    const save = vi.spyOn(api, 'windowSaveZoom');
    await renderPage({ api });
    await open('Appearance & keys');
    const zoom = row('look.zoom');
    const select = within(zoom).getByRole('combobox', { name: 'Zoom' }) as HTMLSelectElement;
    expect(select.value).toBe('1');
    expect(within(zoom).queryByRole('button', { name: 'Reset zoom to 100%' })).toBeNull();
    fireEvent.change(select, { target: { value: '1.25' } });
    await waitFor(() => expect(set).toHaveBeenCalledWith(1.25));
    await waitFor(() => expect(save).toHaveBeenCalledWith(1.25));
    await userEvent.click(await within(zoom).findByRole('button', { name: 'Reset zoom to 100%' }));
    await waitFor(() => expect(set).toHaveBeenLastCalledWith(1));
  });

  it('a zoom save that fails after the narrator left asks nothing: it is only reported (#5046)', async () => {
    const api = createMockApi();
    let refuse: (reason: Error) => void = () => undefined;
    const save = vi.spyOn(api, 'windowSaveZoom').mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    await renderPage({ api });
    await open('Appearance & keys');
    fireEvent.change(within(row('look.zoom')).getByRole('combobox', { name: 'Zoom' }), { target: { value: '1.25' } });
    await waitFor(() => expect(save).toHaveBeenCalled());
    cleanup();
    await act(async () => refuse(new Error('the zoom could not be written')));
    expect(questions()).toBe(0);
    await findToast('The zoom was not saved: the zoom could not be written');
  });

  it('two quick zoom choices that fail ask once, about the newest (#5046)', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'windowSaveZoom').mockRejectedValue(new Error('the zoom could not be written'));
    await renderPage({ api });
    await open('Appearance & keys');
    const zoom = within(row('look.zoom')).getByRole('combobox', { name: 'Zoom' });
    fireEvent.change(zoom, { target: { value: '1.25' } });
    fireEvent.change(zoom, { target: { value: '1.5' } });
    const question = await findQuestion('The zoom was not saved');
    expect(questions()).toBe(1);
    save.mockResolvedValue(undefined);
    await act(async () => question.answer(true));
    expect(save).toHaveBeenLastCalledWith(1.5);
  });

  // Issue #2919: the select has moved on by the time the save fails, so the app itself sets and saves the same level again.
  it('a zoom save that fails once is sent again by itself, with no question and no message', async () => {
    const api = createMockApi();
    const set = vi.spyOn(api, 'windowSetZoom');
    const save = vi.spyOn(api, 'windowSaveZoom').mockRejectedValueOnce(new Error('the zoom could not be written'));
    const { notify } = await renderPage({ api });
    await open('Appearance & keys');
    fireEvent.change(within(row('look.zoom')).getByRole('combobox', { name: 'Zoom' }), { target: { value: '1.25' } });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(set).toHaveBeenLastCalledWith(1.25);
    expect(save).toHaveBeenLastCalledWith(1.25);
    expect(notify).not.toHaveBeenCalledWith(expect.anything(), 'error', expect.anything());
  });

  // Alignment audit (XSE1-3, XSE1-4, XSE2-33).
  it('shortcuts: the list grows with the card, no frame or scroller of its own, and Change keeps one right edge', async () => {
    await renderPage();
    await open('Appearance & keys');
    const list = await within(row('keys.map')).findByRole('region', { name: 'Shortcuts' });
    expect(list.className).not.toMatch(/overflow|max-h/);
    expect(list.hasAttribute('tabindex')).toBe(false);
    expect(list.parentElement!.style.borderColor).toBe('');
    const change = (await within(list).findAllByRole('button', { name: /^Change the shortcut/ }))[0]!;
    // The icon sits in its tooltip wrapper, inside the row's right-aligned group.
    const group = change.closest('.ml-auto')!;
    expect(group.className).toContain('justify-end');
  });

  it('shortcuts: the recorder keeps Cancel last in its one button row, not pushed apart', async () => {
    await renderPage();
    await open('Appearance & keys');
    const list = await within(row('keys.map')).findByRole('region', { name: 'Shortcuts' });
    await userEvent.click((await within(list).findAllByRole('button', { name: /^Change the shortcut/ }))[0]!);
    const recorder = await within(list).findByRole('group', { name: /^Change "/ });
    const cancel = within(recorder).getByRole('button', { name: 'Cancel' });
    expect(cancel.className).not.toContain('ml-auto');
    expect([...cancel.parentElement!.querySelectorAll('button')].at(-1)).toBe(cancel);
  });

  it('zoom is a short field of 8rem, not its content width', async () => {
    await renderPage();
    await open('Appearance & keys');
    expect(within(row('look.zoom')).getByRole('combobox', { name: 'Zoom' }).className).toContain('w-32');
  });

  it('shortcuts: a find box narrows the list, and a key can be remapped', async () => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    await renderPage({ api });
    await open('Appearance & keys');
    const list = await within(row('keys.map')).findByRole('region', { name: 'Shortcuts' });
    await waitFor(() => expect(within(list).getAllByRole('button', { name: /^Change the shortcut/ }).length).toBeGreaterThan(3));
    const before = within(list).getAllByRole('button', { name: /^Change the shortcut/ }).length;
    await userEvent.type(within(row('keys.map')).getByRole('textbox', { name: 'Find a shortcut' }), 'zzzz-nothing');
    expect(within(list).getByText('No shortcut matches.')).toBeTruthy();
    await userEvent.clear(within(row('keys.map')).getByRole('textbox', { name: 'Find a shortcut' }));
    expect(within(list).getAllByRole('button', { name: /^Change the shortcut/ }).length).toBe(before);

    await userEvent.click(within(list).getAllByRole('button', { name: /^Change the shortcut/ })[0]);
    expect(await within(list).findByRole('group', { name: /^Change "/ })).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(within(list).getByRole('button', { name: 'Remove all keys' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('Keymap', 'global', expect.objectContaining({ overrides: expect.any(String) })));
  });
});

describe('Settings: App & updates', () => {
  async function renderApp(seed?: MockUpdateSeed) {
    const api = createMockApi({}, seed ? { update: seed } : {});
    const page = await renderPage({ api });
    await open('App & updates');
    return page;
  }

  it('says what is running and reports Check now', async () => {
    const { data } = await renderApp();
    const about = await screen.findByRole('region', { name: 'This version' });
    expect(within(about).getByText(`${brand.name}`)).toBeTruthy();
    expect(within(about).getByText(`Version ${data.version}`)).toBeTruthy();
    await userEvent.click(await within(about).findByRole('button', { name: 'Check now' }));
    expect(await within(about).findByText(/You have the latest version/)).toBeTruthy();
  });

  it('offers a newer release and its download', async () => {
    await renderApp('available');
    const about = await screen.findByRole('region', { name: 'This version' });
    expect(await within(about).findByText('Version 0.2.7 is available')).toBeTruthy();
    await userEvent.click(within(about).getByRole('button', { name: 'Download update' }));
    expect(await screen.findByRole('alertdialog', { name: 'Download version 0.2.7?' })).toBeTruthy();
  });

  it('asks the host again when the channel changes', async () => {
    const { api } = await renderApp();
    const status = vi.spyOn(api, 'updateStatus');
    await screen.findByRole('button', { name: 'Check now' });
    const before = status.mock.calls.length;
    fireEvent.change(await screen.findByRole('combobox', { name: /Update channel/ }), { target: { value: 'stable' } });
    await waitFor(() => expect(status.mock.calls.length).toBeGreaterThan(before));
  });

  it('debug logging is under Advanced', async () => {
    await renderApp();
    expect(screen.queryByText('Debug logging')).toBeNull();
    await openAdvanced();
    expect(within(row('app.debug')).getByRole('switch', { name: /Debug logging/ })).toBeTruthy();
  });

  describe('Reveal the log folder in the file manager (#2730)', () => {
    afterEach(() => overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id)));
    const toasts = () => overlay.getSnapshot().toasts;
    const openCategory = async (name: string) => {
      fireEvent.click(within(nav()).getByRole('button', { name: new RegExp(`^${name}`) }));
      await screen.findByRole('heading', { level: 2, name });
    };
    const folderButton = () => within(row('app.debug')).getByRole('button', { name: 'Reveal the log folder in the file manager' });

    it('idle: an enabled icon button beside Debug logging, with its tooltip', async () => {
      await renderApp();
      await openAdvanced();
      const button = folderButton();
      expect(button.getAttribute('aria-disabled')).toBeNull();
      expect(button.getAttribute('aria-busy')).toBeNull();
      expect(button.textContent).toBe('');
      await userEvent.hover(button);
      expect((await screen.findByRole('tooltip')).textContent).toContain('Reveal the log folder in the file manager');
    });

    it('success: a press asks the host once and shows no toast', async () => {
      const { api } = await renderApp();
      const open = vi.spyOn(api, 'systemOpenLogFolder');
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBeNull());
      expect(toasts()).toHaveLength(0);
    });

    it('pending: the button is busy and ignores a second press', async () => {
      const { api } = await renderApp();
      let finish: () => void = () => undefined;
      const open = vi.spyOn(api, 'systemOpenLogFolder').mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBe('true'));
      await userEvent.click(folderButton());
      expect(open).toHaveBeenCalledTimes(1);
      finish();
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBeNull());
    });

    it('refusal: a rejected call is an error toast in the host words, and the button is ready again', async () => {
      const { api } = await renderApp();
      vi.spyOn(api, 'systemOpenLogFolder').mockRejectedValue(new Error('No file manager is installed.'));
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(toasts()[0]).toMatchObject({ tone: 'error' });
      expect(toasts()[0].text).toContain('No file manager is installed.');
      expect(folderButton().getAttribute('aria-busy')).toBeNull();
      expect(row('app.debug').querySelector('[role="alert"]')).toBeNull();
    });

    it('pending survives leaving the category: the button is still busy on return and a press makes no second call', async () => {
      const { api } = await renderApp();
      let finish: () => void = () => undefined;
      const open = vi.spyOn(api, 'systemOpenLogFolder').mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBe('true'));
      await openCategory('Project');
      await openCategory('App & updates');
      if (!row('app.debug')) await openAdvanced();
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBe('true'));
      await userEvent.click(folderButton());
      expect(open).toHaveBeenCalledTimes(1);
      finish();
      await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBeNull());
    });

    it('a host that never answers frees the button after a timeout and says so', async () => {
      const { api } = await renderApp();
      vi.spyOn(api, 'systemOpenLogFolder').mockImplementation(() => new Promise<void>(() => undefined));
      await openAdvanced();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        fireEvent.click(folderButton());
        await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBe('true'));
        await vi.advanceTimersByTimeAsync(LOG_FOLDER_WAIT_MS);
        await waitFor(() => expect(folderButton().getAttribute('aria-busy')).toBeNull());
        expect(toasts()).toHaveLength(1);
        expect(toasts()[0]).toMatchObject({ tone: 'error' });
        expect(toasts()[0].text).toMatch(/did not answer/);
      } finally {
        vi.useRealTimers();
      }
    });

    it('refusal with an empty message drops the colon', async () => {
      const { api } = await renderApp();
      vi.spyOn(api, 'systemOpenLogFolder').mockRejectedValue(new Error(''));
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(toasts()[0].text).toBe('The log folder could not be opened.');
    });

    it('the mock host refuses with the real host sentence (?mockLogFolder=refused), and the toast does not repeat it', async () => {
      const api = createMockApi({}, { logFolderRefused: true });
      await expect(api.systemOpenLogFolder()).rejects.toThrow('The folder could not be opened.');
      await renderPage({ api });
      await open('App & updates');
      await openAdvanced();
      await userEvent.click(folderButton());
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(toasts()[0].text).toBe('The log folder could not be opened.');
    });
  });
});
