// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ShortcutSheet, rowShowsOn } from './ShortcutSheet';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { COMMAND_CATALOG, type CommandDescriptor } from '../../input/commands.catalog';
import { commandsFor } from '../../input/surfaces';
import { serializeGesture } from '../../input/gestures';
import { defaultKeymap } from '../../input/keymap';
import type { NarrationApi, ScopedSettingField } from '../../types';
import { useCommand } from '../../input/useCommand';
import { CommandRouter } from '../../input/router';
import { outwaitEcho } from '../primitives/outwaitEcho';

afterEach(cleanup);

function overridesApi(bindings: Record<string, string[]>): NarrationApi {
  const base = createMockApi();
  return {
    ...base,
    settingsForScope: async (scope) => {
      const all = await base.settingsForScope(scope);
      const field = all.Keymap?.find((entry) => entry.key === 'overrides') as ScopedSettingField;
      return { ...all, Keymap: [{ ...field, effectiveValue: JSON.stringify({ version: 1, bindings }) }] };
    },
  };
}

function renderSheet(onClose = vi.fn(), onShowAll = vi.fn(), options: { api?: NarrationApi; catalog?: readonly CommandDescriptor[]; onPage?: string } = {}) {
  render(
    <ApiProvider api={options.api ?? createMockApi()}>
      <CommandRouter>
        <ShortcutSheet onClose={onClose} onShowAll={onShowAll} catalog={options.catalog} onPage={options.onPage} />
      </CommandRouter>
    </ApiProvider>,
  );
  return { onClose, onShowAll };
}

describe('ShortcutSheet', () => {
  it('closes on a press outside the sheet: it is reference material with nothing to lose (issue 1706)', async () => {
    const { onClose } = renderSheet();
    await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    await outwaitEcho();
    fireEvent.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Alignment audit XGL-2: focus on the scrolling list drew a ring round it that read as a selection.
  it('opens with focus on no button: Enter there is the take key (it closes the sheet and acts), and Show all shortcuts is pressed on purpose', async () => {
    renderSheet();
    const button = screen.getByRole('button', { name: 'Show all shortcuts' });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).not.toBe(button);
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
  });

  it('is a modal dialog named "Keyboard shortcuts"', () => {
    renderSheet();
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it("in the Booth the Booth rows lead and another page's rows (Editing's Space and Enter) do not show", () => {
    renderSheet(vi.fn(), vi.fn(), { onPage: '/booth' });
    const headings = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(headings[0]).toBe('Booth');
    expect(screen.getByText('Record or stop')).toBeTruthy();
    expect(screen.queryByText('Play or pause the chapter')).toBeNull();
  });

  it("on Editing its own page rows show and the Booth's lead nothing; with no page given every row shows", () => {
    renderSheet(vi.fn(), vi.fn(), { onPage: '/editing' });
    expect(screen.getByText('Play or pause the chapter')).toBeTruthy();
    cleanup();
    renderSheet();
    expect(screen.getByText('Play or pause the chapter')).toBeTruthy();
  });

  // Explicit rows, by label, so the test does not use the map it checks: the page-owned rows each page shows, and a row that runs on more than one page.
  const OWN = {
    '/editing': 'Play or pause the chapter',
    '/proof': 'Hear the note, 3 s either side',
    '/script': 'Next match in the script',
    '/story-bible': 'Next entry',
  } as const;
  // The picker's Escape is listed only where the picker is (the start page), so no other page lists Escape twice.
  const SHARED = ['Back from the project picker'];

  it("shows each page's own rows only on that page, for every page path the app has, and never hides a row that runs on more than one page", () => {
    const paths = ['/', '/script', '/story-bible', '/booth', '/proof', '/editing', '/master', '/pickups', '/settings'];
    for (const path of paths) {
      cleanup();
      renderSheet(vi.fn(), vi.fn(), { onPage: path });
      for (const [page, label] of Object.entries(OWN)) expect(screen.queryAllByText(label).length > 0, `${label} on ${path}`).toBe(page === path);
      for (const label of SHARED) expect(screen.queryAllByText(label).length > 0, `${label} on ${path}`).toBe(path === '/');
    }
  }, 60000);

  // Every page with a chapter stepper runs Alt+Up and Alt+Down, so each lists them (#4395).
  it('lists the chapter keys on every page that runs them, and on no other', () => {
    const chapter = commandsFor('help').filter((row) => row.id.startsWith('editing.chapter.'));
    expect(chapter).toHaveLength(2);
    for (const path of ['/editing', '/master', '/pickups', '/script'])
      expect(
        chapter.every((row) => rowShowsOn(row, path)),
        path,
      ).toBe(true);
    for (const path of ['/', '/booth', '/proof', '/story-bible', '/settings'])
      expect(
        chapter.some((row) => rowShowsOn(row, path)),
        path,
      ).toBe(false);
  });

  it('lists the bookmark keys on the Script and the Booth only (#4995)', () => {
    const bookmarks = commandsFor('help').filter((row) => row.group === 'Bookmarks');
    expect(bookmarks.map((row) => row.id)).toEqual(['bookmark.here', 'bookmark.next', 'bookmark.prev']);
    for (const path of [
      '/',
      '/script',
      '/booth',
      '/companion',
      '/editing',
      '/proof',
      '/master',
      '/pickups',
      '/story-bible',
      '/delivery',
      '/schedule',
      '/settings',
    ])
      for (const row of bookmarks) expect(rowShowsOn(row, path), `${row.id} on ${path}`).toBe(path === '/script' || path === '/booth');
  });

  it.each([false, true])('lists the pickup keys on the Booth only in a pickup session (in one: %s) (#4995)', async (inSession) => {
    function Session() {
      useCommand('booth.pickup.next', () => {}, inSession);
      useCommand('booth.pickup.prev', () => {}, inSession);
      return null;
    }
    const api = createMockApi();
    const sheet = (open: boolean) => (
      <ApiProvider api={api}>
        <CommandRouter>
          <Session />
          {open && <ShortcutSheet onClose={() => {}} onShowAll={() => {}} onPage="/booth" />}
        </CommandRouter>
      </ApiProvider>
    );
    // The sheet opens after the Booth is up, as it does in the app.
    const view = render(sheet(false));
    view.rerender(sheet(true));
    await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(screen.queryAllByText('Next pickup')).toHaveLength(inSession ? 1 : 0);
    expect(screen.queryAllByText('Previous pickup')).toHaveLength(inSession ? 1 : 0);
  });

  it('names the Companion’s keys by what they do there, and lists only those that run (#4995)', async () => {
    function Companion() {
      useCommand('reading.toggle', () => {});
      useCommand('booth.exit', () => {});
      return null;
    }
    const api = createMockApi();
    const sheet = (open: boolean) => (
      <ApiProvider api={api}>
        <CommandRouter>
          <Companion />
          {open && <ShortcutSheet onClose={() => {}} onShowAll={() => {}} onPage="/companion" />}
        </CommandRouter>
      </ApiProvider>
    );
    const view = render(sheet(false));
    view.rerender(sheet(true));
    await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(screen.getByText('Play or pause')).toBeTruthy();
    expect(screen.getByText('Full app (press twice)')).toBeTruthy();
    for (const gone of ['Record or stop', 'Leave the Booth', 'Roll again']) expect(screen.queryByText(gone), gone).toBeNull();
  });

  // The Pickups list's own keys are not commands, so the sheet lists them itself (#4395).
  it('lists the Pickups line keys on Pickups only', () => {
    renderSheet(vi.fn(), vi.fn(), { onPage: '/pickups' });
    expect(screen.getByRole('heading', { name: 'On a line of the list' })).toBeTruthy();
    const section = screen.getByRole('heading', { name: 'On a line of the list' }).parentElement!;
    const rows = within(section)
      .getAllByRole('listitem')
      .map((item) => [
        item.querySelector('span')!.textContent,
        // Each way's own name, not the caps drawn inside it.
        ...[...item.querySelectorAll(':scope > span:last-child > span > [role="img"]')].map((keys) => keys.getAttribute('aria-label')),
      ]);
    expect(rows).toEqual([
      ['Previous or next line', '↑', '↓'],
      ['A page of lines up or down', 'Page Up', 'Page Down'],
      ['First or last line', 'Home', 'End'],
      ['Include the line in the session, or leave it out', 'Space'],
      ['Open the line in the Booth', 'Enter'],
      ['Close what is open under the line', 'Esc'],
    ]);
    cleanup();
    renderSheet(vi.fn(), vi.fn(), { onPage: '/proof' });
    expect(screen.queryByText('Open the line in the Booth')).toBeNull();
  });

  it('shows the Booth rows only on the Booth and its companion', () => {
    for (const path of ['/', '/script', '/story-bible', '/editing', '/proof', '/master', '/delivery', '/schedule']) {
      cleanup();
      renderSheet(vi.fn(), vi.fn(), { onPage: path });
      expect(screen.queryAllByText('Record or stop'), `Record or stop on ${path}`).toHaveLength(0);
    }
    cleanup();
    renderSheet(vi.fn(), vi.fn(), { onPage: '/booth' });
    expect(screen.queryAllByText('Record or stop').length).toBeGreaterThan(0);
  }, 60000);

  // A key listed for two rows on a page is two meanings for one key: only a row that shadows the other (Escape: the page's own over Back) may share it.
  it('lists no key for two rows on any page, except where one row shadows the other', () => {
    const rows = commandsFor('help');
    const keymap = defaultKeymap(COMMAND_CATALOG, false);
    for (const path of ['/', '/script', '/story-bible', '/booth', '/companion', '/proof', '/editing', '/master', '/delivery', '/schedule', '/settings']) {
      const byGesture = new Map<string, string[]>();
      for (const row of rows.filter((candidate) => rowShowsOn(candidate, path)))
        for (const gesture of keymap[row.id] ?? []) byGesture.set(serializeGesture(gesture), [...(byGesture.get(serializeGesture(gesture)) ?? []), row.id]);
      for (const [gesture, ids] of byGesture) {
        if (ids.length < 2) continue;
        const shadowed = ids.some((id) => ids.some((other) => other !== id && (rows.find((row) => row.id === id)?.shadows ?? []).includes(other as never)));
        expect(shadowed, `${gesture} on ${path}: ${ids.join(', ')}`).toBe(true);
      }
    }
  });

  it('is information the Booth\'s take key closes: it carries data-take-key="close"', () => {
    renderSheet();
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' }).getAttribute('data-take-key')).toBe('close');
  });

  it('sheet-lists-the-help-surface: lists exactly the rows of commandsFor("help"), and a new help row appears with no other edit', () => {
    renderSheet();
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const labels = within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('span')!.textContent);
    expect(labels.sort()).toEqual(
      commandsFor('help')
        .map((command) => command.label)
        .sort(),
    );
    cleanup();

    const fake: CommandDescriptor = {
      id: 'test.fake',
      label: 'A fake help row',
      scope: 'page',
      defaults: [{ source: 'keyboard', code: 'KeyQ', modifiers: [] }],
      surfaces: ['help'],
    };
    const hidden: CommandDescriptor = { id: 'test.hidden', label: 'Not on the sheet', scope: 'page', defaults: [], surfaces: ['settings'] };
    renderSheet(vi.fn(), vi.fn(), { catalog: [...COMMAND_CATALOG, fake, hidden] });
    const again = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(again).getByText('A fake help row')).toBeTruthy();
    expect(within(again).queryByText('Not on the sheet')).toBeNull();
  });

  it('sheet-shows-the-remapped-keys: shows the override and not the default, and the default when there is none', async () => {
    renderSheet(vi.fn(), vi.fn(), { api: overridesApi({ 'nav.back': ['Ctrl+KeyH'] }) });
    const row = screen.getByText('Back').closest('li')!;
    await waitFor(() => expect(within(row).getAllByRole('img', { name: 'Ctrl + H' }).length).toBeGreaterThan(0));
    expect(within(row).queryAllByRole('img', { name: 'Browser Back' })).toHaveLength(0);
    cleanup();

    renderSheet();
    const plain = screen.getByText('Back').closest('li')!;
    expect(within(plain).getAllByRole('img', { name: 'Browser Back' }).length).toBeGreaterThan(0);
  });

  it('says No key for a command whose key was taken away', async () => {
    renderSheet(vi.fn(), vi.fn(), { api: overridesApi({ 'nav.back': [] }) });
    await waitFor(() => expect(screen.getByText('Back').closest('li')!.textContent).toContain('No key'));
  });

  it('sheet-draws-caps: arrows, Space and Esc are glyph caps that keep their names for a screen reader', () => {
    renderSheet();
    const wordRow = screen.getByText('Previous word').closest('li')!;
    expect(wordRow.querySelector('kbd[data-key="ArrowLeft"]')).not.toBeNull();
    expect(within(wordRow).getByText('Left arrow')).toBeTruthy();
    const readingRow = screen.getByText('Record or stop').closest('li')!;
    expect(readingRow.querySelector('kbd[data-key="Space"]')).not.toBeNull();
  });

  it('draws the right-click and Enter caps', () => {
    renderSheet();
    const keepRow = screen.getByText(/^Keep the take the keys are on/).closest('li')!;
    expect(keepRow.querySelector('kbd[data-key="Enter"]')).not.toBeNull();
    // The right-click is no hint of its own any more (a click chooses the start, #3858): the roll row carries only R.
    const rollRow = screen.getByText('Roll again').closest('li')!;
    expect(rollRow.querySelector('kbd[data-key="RightClick"]')).toBeNull();
  });

  it('groups commands under a heading per scope, skipping a scope with no commands', () => {
    renderSheet();
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByRole('heading', { name: 'Global' })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Page' })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Booth' })).toBeTruthy();
    // Nothing in the catalog is scoped `dialog` yet, so that heading is left out rather than drawn empty.
    expect(within(dialog).queryByRole('heading', { name: 'Dialog' })).toBeNull();
  });

  it("shows Back's three default gestures as key caps, and reading.toggle's Space", () => {
    renderSheet();
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    const backRow = within(dialog).getByText('Back').closest('li')!;
    expect(within(backRow).getByRole('img', { name: 'Alt + ←' })).toBeTruthy();
    // A text cap is a `Kbd` image inside the way's own image; a screen reader reads only the outer one.
    expect(within(backRow).getAllByRole('img', { name: 'Browser Back' }).length).toBeGreaterThan(0);
    const readingRow = within(dialog).getByText('Record or stop').closest('li')!;
    expect(within(readingRow).getByRole('img', { name: 'Space' })).toBeTruthy();
  });

  it('shows its own "?" shortcut as Shift plus the physical Slash key, not the character it types', () => {
    renderSheet();
    const row = screen.getByText('Show keyboard shortcuts').closest('li')!;
    expect(within(row).getByRole('img', { name: 'Shift + /' })).toBeTruthy();
  });

  it('closes from the header Close button and calls onClose', () => {
    const { onClose } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes on Escape', () => {
    const { onClose } = renderSheet();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('"Show all shortcuts" calls onShowAll, the link to Settings', () => {
    const { onShowAll } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Show all shortcuts' }));
    expect(onShowAll).toHaveBeenCalledOnce();
  });

  it("claims the router's dialog scope while open, and nav.back still reaches the app, which closes the sheet with it (#4771)", () => {
    function Harness({ backHandler }: { backHandler: () => void }) {
      const [open, setOpen] = useState(true);
      useCommand('nav.back', backHandler);
      return open ? <ShortcutSheet onClose={() => setOpen(false)} onShowAll={() => {}} /> : null;
    }
    const backHandler = vi.fn();
    render(
      <ApiProvider api={createMockApi()}>
        <CommandRouter>
          <Harness backHandler={backHandler} />
        </CommandRouter>
      </ApiProvider>,
    );
    fireEvent.keyDown(document, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
    expect(backHandler).toHaveBeenCalledOnce();
  });
});

describe('no-hand-written-list', () => {
  it.each(['ShortcutSheet.tsx', '../settings/KeyboardPanel.tsx'])('%s reads commandsFor, not COMMAND_CATALOG', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    expect(source).not.toMatch(/\bCOMMAND_CATALOG\b/);
  });
});
