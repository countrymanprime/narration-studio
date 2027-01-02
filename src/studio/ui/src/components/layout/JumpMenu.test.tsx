// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverlayHost } from '../../overlay/OverlayHost';
import { createOverlayService, type OverlayService } from '../../overlay/overlayService';
import { registerCommandProvider, type ProvidedCommand } from '../../input/commandProviders';
import { COMMAND_CATALOG, type CommandDescriptor } from '../../input/commands.catalog';
import { defaultKeymap } from '../../input/keymap';
import { registerSearchSource } from '../../registries/search';
import { openJumpMenu } from './JumpMenu';
import { useGoToCommands } from './useGoToCommands';
import { outwaitEcho } from '../primitives/outwaitEcho';

let service: OverlayService;
let cleanups: Array<() => void> = [];
beforeEach(() => {
  service = createOverlayService();
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  cleanups.forEach((fn) => fn());
  cleanups = [];
});

const provide = (...commands: ProvidedCommand[]) => cleanups.push(registerCommandProvider(() => commands));
const command = (id: string, group: string, label: string, run: () => void = () => {}): ProvidedCommand => ({ id, group, label, run });
const GO_TO = [command('t.prod', 'Go to', 'Go to Production'), command('t.proof', 'Go to', 'Go to Proof'), command('t.set', 'Go to', 'Go to Settings')];

function mount(
  options: {
    catalog?: readonly CommandDescriptor[];
    runCommand?: (id: string) => void;
    initialGroup?: string;
    disabledReasons?: () => Record<string, string>;
  } = {},
) {
  const catalog = options.catalog ?? COMMAND_CATALOG;
  render(
    <main tabIndex={-1}>
      <button>Opener</button>
      <OverlayHost service={service} />
    </main>,
  );
  const open = () =>
    openJumpMenu({
      service,
      catalog,
      keymap: defaultKeymap(catalog, false),
      runCommand: options.runCommand ?? (() => {}),
      initialGroup: options.initialGroup,
      disabledReasons: options.disabledReasons,
    });
  return { open };
}
const field = () => screen.getByRole('combobox');
const names = () => screen.queryAllByRole('option').map((option) => option.textContent ?? '');

describe('JumpMenu', () => {
  it('stays open on a row that says so, says it is running, runs it once, and asks the providers again when it ends (#4608)', async () => {
    let read = false;
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = () => ((read = true), resolve()))));
    cleanups.push(
      registerCommandProvider(() =>
        read
          ? [command('t.roses', 'Bookmarks', 'Bookmark: Roses')]
          : [{ id: 't.retry', group: 'Bookmarks', label: 'The bookmarks could not be read', sub: 'Retry', staysOpen: 'Reading…', run }],
      ),
    );
    const { open } = mount({ initialGroup: 'Bookmarks' });
    act(() => void open());
    const enter = () => act(async () => void fireEvent.keyDown(field(), { key: 'Enter' }));
    await act(async () => void fireEvent.keyDown(field(), { key: 'ArrowDown' }));
    await enter();
    expect(names().some((name) => name.includes('Reading…'))).toBe(true);
    await enter();
    expect(run).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(names().some((name) => name.includes('Bookmark: Roses'))).toBe(true);
  });

  it('opens-at-a-group: initialGroup lists that group with the way back, and All commands returns to the groups', async () => {
    const { open } = mount({ initialGroup: 'Zoom' });
    act(() => void open());
    expect(names().map((name) => name.replace(/\s+/g, ' '))).toEqual([
      expect.stringContaining('All commands'),
      expect.stringMatching(/^Zoom in/),
      expect.stringMatching(/^Zoom out/),
      expect.stringMatching(/^Reset zoom to 100%/),
    ]);
    await userEvent.setup().click(screen.getByRole('option', { name: /All commands/ }));
    expect(names().some((name) => name.startsWith('Zoom'))).toBe(true);
    expect(screen.queryByRole('option', { name: /^Zoom in/ })).toBeNull();
  });

  it('shows-why-a-catalogue-command-is-off: the row stays listed, off, with the reason, and choosing it runs nothing and keeps the menu open', async () => {
    const runCommand = vi.fn();
    const { open } = mount({ initialGroup: 'Zoom', runCommand, disabledReasons: () => ({ 'zoom.reset': 'Already 100%' }) });
    act(() => void open());
    const reset = screen.getByRole('option', { name: /^Reset zoom to 100%/ });
    expect(reset.getAttribute('aria-disabled')).toBe('true');
    expect(reset.textContent).toContain('Already 100%');
    await userEvent.setup().click(reset);
    expect(runCommand).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('option', { name: /^Zoom in/ }));
    expect(runCommand).toHaveBeenCalledWith('zoom.in');
  });

  it('lists-the-commands-the-header-used-to-hold: Back, Forward, History and the zoom steps are each findable by name (the named Undo comes from the shell provider, see App.test)', () => {
    const { open } = mount();
    act(() => void open());
    fireEvent.change(field(), { target: { value: '>' } });
    const all = names().join('|');
    for (const label of ['Back', 'Forward', 'Open the undo history', 'Zoom in', 'Zoom out', 'Reset zoom to 100%']) expect(all).toContain(label);
  });

  it('opens-on-a-short-list: one row per group, at most ten, and Go to Production waits for its group', () => {
    provide(...GO_TO);
    const { open } = mount();
    act(() => void open());
    expect(screen.getAllByRole('option').length).toBeLessThanOrEqual(10);
    expect(screen.getAllByRole('option', { name: /^Go to/ })).toHaveLength(1);
    // One row per group: the catalogue's groups plus the provider's, none repeated.
    const rows = names();
    expect(rows).toHaveLength(new Set(rows).size);
    expect(rows.some((row) => row.startsWith('Zoom'))).toBe(true);
    expect(rows.some((row) => row.startsWith('View'))).toBe(true);
    expect(screen.queryByText('Go to Production')).toBeNull();
  });

  it('a-group-opens-to-its-own-commands-and-back-returns: All commands and Backspace on an empty field both return', async () => {
    provide(...GO_TO);
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.click(screen.getByRole('option', { name: /^Go to/ }));
    expect(screen.getByText('Go to Production')).toBeTruthy();
    await user.click(screen.getByRole('option', { name: /All commands/ }));
    expect(screen.queryByText('Go to Production')).toBeNull();
    await user.click(screen.getByRole('option', { name: /^Go to/ }));
    await user.keyboard('{Backspace}');
    expect(screen.queryByText('Go to Production')).toBeNull();
    expect(screen.getByRole('option', { name: /^Go to/ })).toBeTruthy();
  });

  it('typing-searches-everything-and-running-a-command-closes-the-menu', async () => {
    const run = vi.fn();
    provide(command('t.proof', 'Go to', 'Go to Proof', run), command('t.prod', 'Go to', 'Go to Production'));
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'proof');
    expect(screen.queryByText('Go to Production')).toBeNull();
    await user.click(screen.getByRole('option', { name: /Go to Proof/ }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('greater-than-lists-commands-only: a leading > hides search-source hits', async () => {
    provide(command('t.proof', 'Go to', 'Go to Proof'));
    cleanups.push(registerSearchSource((term) => [{ group: 'Script', title: `The proof of ${term}`, run: () => {} }]));
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'proof');
    expect(screen.getByRole('option', { name: /The proof of proof/ })).toBeTruthy();
    await user.clear(field());
    await user.type(field(), '>proof');
    expect(screen.queryByRole('option', { name: /The proof of/ })).toBeNull();
    expect(screen.getByRole('option', { name: /Go to Proof/ })).toBeTruthy();
  });

  it('keyboard-drives-the-list: arrows move the active option, Enter runs it, Escape closes and focus returns to the opener', async () => {
    const run = vi.fn();
    provide(command('t.a', 'Go to', 'Go to Alpha'), command('t.b', 'Go to', 'Go to Beta', run));
    const { open } = mount();
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'go to');
    const [alpha, beta] = screen.getAllByRole('option');
    expect(field().getAttribute('aria-activedescendant')).toBe(alpha?.id);
    await user.keyboard('{ArrowDown}');
    expect(field().getAttribute('aria-activedescendant')).toBe(beta?.id);
    await user.keyboard('{ArrowUp}');
    expect(field().getAttribute('aria-activedescendant')).toBe(alpha?.id);
    await user.keyboard('{ArrowDown}');
    expect(field().getAttribute('aria-activedescendant')).toBe(beta?.id);
    await user.keyboard('{Enter}');
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => void open());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('static-and-provided-commands-both-show: the catalogue row draws its bound key as caps from the given keymap', async () => {
    const fake: CommandDescriptor = {
      id: 'fake.row',
      label: 'Fake action',
      scope: 'global',
      defaults: [{ source: 'keyboard', code: 'KeyJ', modifiers: ['Mod'] }],
      group: 'Go to',
      surfaces: ['jumpMenu'],
    };
    provide(command('t.ch3', 'Go to', 'Go to chapter 3'));
    const runCommand = vi.fn();
    const { open } = mount({ catalog: [fake], runCommand });
    act(() => void open());
    const user = userEvent.setup();
    await user.click(screen.getByRole('option', { name: /^Go to/ }));
    const row = screen.getByRole('option', { name: /Fake action/ });
    expect(screen.getByRole('option', { name: /Go to chapter 3/ })).toBeTruthy();
    expect(within(row).getByText('Ctrl')).toBeTruthy();
    expect(within(row).getByText('J')).toBeTruthy();
    await user.click(row);
    expect(runCommand).toHaveBeenCalledWith('fake.row');
  });

  it('chapters are found by their formatted name once a hook has registered them', async () => {
    function Provide() {
      useGoToCommands({ pages: [{ id: 'proof', label: 'Proof' }], chapters: [{ id: 'c3', title: 'Chapter 3', subtitle: 'The Road' }], go: () => {} });
      return null;
    }
    const { open } = mount();
    render(<Provide />);
    act(() => void open());
    await userEvent.setup().type(field(), 'ch 3');
    expect(names()).toEqual([expect.stringContaining('Go to Chapter 3: The Road')]);
  });

  it('no-em-dash-in-chapter-label: a chapter is listed the way every page shows it, never joined with an em dash (#2903)', async () => {
    function Provide() {
      useGoToCommands({
        pages: [{ id: 'proof', label: 'Proof' }],
        chapters: [
          { id: 'c3', title: 'Chapter 3', subtitle: 'The Road' },
          { id: 'c8', title: 'CHAPTER VIII.', subtitle: 'Croquet' },
        ],
        go: () => {},
      });
      return null;
    }
    const { open } = mount();
    render(<Provide />);
    act(() => void open());
    await userEvent.setup().type(field(), 'go to ch');
    const labels = names();
    expect(labels).toEqual([expect.stringContaining('Go to Chapter 3: The Road'), expect.stringContaining('Go to CHAPTER VIII. Croquet')]);
    expect(labels.join('')).not.toContain('—');
  });

  it('focus-after-choosing: a result that moves focus to its destination keeps it there when the menu closes (#2902)', async () => {
    provide(command('t.dest', 'Go to', 'Go to Destination', () => document.getElementById('destination')?.focus()));
    const { open } = mount();
    render(<button id="destination">Destination</button>);
    screen.getByRole('button', { name: 'Opener' }).focus();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'destination');
    await user.keyboard('{Enter}');
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.id).toBe('destination');
  });

  it('search-sources-group-and-isolate: hits show under their group with the sub line, a short term asks nobody, a throwing source is skipped', async () => {
    const asked = vi.fn();
    cleanups.push(
      registerSearchSource(() => {
        throw new Error('index not ready');
      }),
      registerSearchSource((term) => (asked(term), [{ group: 'Script', title: 'The storm broke', sub: 'Chapter 2, line 4', run: () => {} }])),
    );
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 's');
    expect(asked).not.toHaveBeenCalled();
    await user.type(field(), 'torm');
    const hit = screen.getByRole('option', { name: /The storm broke/ });
    expect(hit.textContent).not.toContain('Script');
    expect(hit.textContent).toContain('Chapter 2, line 4');
    // The group is a heading before the run, not part of the row.
    expect(within(screen.getByRole('listbox')).getByText('Script').getAttribute('role')).toBe('presentation');
  });

  it('shows Nothing matches when nothing does', async () => {
    const { open } = mount();
    act(() => void open());
    await userEvent.setup().type(field(), 'zzzzzz');
    expect(screen.getByText('Nothing matches')).toBeTruthy();
    expect(field().getAttribute('aria-activedescendant')).toBeNull();
  });

  it('jump-menu-dismisses-on-outside-click: a press on the backdrop closes it, a press inside does not', async () => {
    provide(...GO_TO);
    const { open } = mount();
    const user = userEvent.setup();
    act(() => void open());
    await user.click(field());
    expect(screen.getByRole('dialog', { name: 'Jump menu' })).toBeTruthy();
    await outwaitEcho();
    await user.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    expect(screen.queryByRole('dialog', { name: 'Jump menu' })).toBeNull();
  });

  it('open-is-synchronous: the first list is in the DOM in the same act as the open call', () => {
    provide(...GO_TO);
    const { open } = mount();
    act(() => void open());
    expect(screen.getByRole('dialog', { name: 'Jump menu' })).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('jump-menu-uses-group-headings-and-no-header: no Close button, a group count at the right, a key cap for a command', async () => {
    provide(command('t.ch3', 'Go to', 'Go to chapter 3'));
    const { open } = mount();
    act(() => void open());
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.getAllByRole('presentation').some((el) => el.textContent === 'Commands')).toBe(true);
    expect(screen.getByRole('option', { name: /^Go to/ }).textContent).toMatch(/\d+ ›$/);
  });

  it('jump-menu-keeps-the-field-focused-and-named', async () => {
    provide(...GO_TO);
    const { open } = mount();
    act(() => void open());
    await vi.waitFor(() => expect(document.activeElement).toBe(field()));
    expect(screen.getByRole('dialog', { name: 'Jump menu' })).toBeTruthy();
    expect(field().getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
  });

  // A page the project cannot use yet is listed off with its reason, and choosing it runs nothing.
  it('lists an off command with its reason, marks it unavailable, and runs nothing on Enter or a click while the menu stays open', async () => {
    const run = vi.fn();
    const off: ProvidedCommand = { ...command('t.proof', 'Go to', 'Go to Proof', run), disabledReason: 'Import a manuscript to unlock this page.' };
    provide(command('t.prod', 'Go to', 'Go to Production'), off);
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'go to');
    const row = screen.getByRole('option', { name: /^Go to Proof/ });
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.textContent).toContain('Import a manuscript to unlock this page.');
    expect(screen.getByRole('option', { name: /^Go to Production/ }).getAttribute('aria-disabled')).toBeNull();
    await user.click(row);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Jump menu' })).toBeTruthy();
  });

  it('starts on the first row that can run, and the arrows still reach one that is off (#4995)', async () => {
    const run = vi.fn();
    const off: ProvidedCommand = { ...command('t.undo', 'Go to', 'Go to Undo'), disabledReason: 'Nothing to undo.' };
    provide(off, command('t.prod', 'Go to', 'Go to Production', run));
    const { open } = mount();
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'go to');
    const at = (name: RegExp) => screen.getByRole('option', { name }).id;
    expect(field().getAttribute('aria-activedescendant')).toBe(at(/^Go to Production/));
    await user.keyboard('{ArrowUp}');
    expect(field().getAttribute('aria-activedescendant')).toBe(at(/^Go to Undo/));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stays on an off row rather than pass it to a line found in the text (#4995)', async () => {
    const chosen = vi.fn();
    provide({ ...command('t.undo', 'Edit', 'Undo'), disabledReason: 'Nothing to undo.' });
    cleanups.push(registerSearchSource(() => [{ group: 'In the script', title: 'help to undo it', run: chosen }]));
    const { open } = mount({ catalog: [] });
    act(() => void open());
    const user = userEvent.setup();
    await user.type(field(), 'undo');
    expect(field().getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /^Undo/ }).id);
    await user.keyboard('{Enter}');
    expect(chosen).not.toHaveBeenCalled();
  });

  // Alignment audit XSL-6: a reason several rows of one group share is drawn once, on the first; each row keeps it for a screen reader.
  it('draws a reason the rows of a group share once, and keeps it on every row for a screen reader', () => {
    const off = (id: string, label: string): ProvidedCommand => ({ ...command(id, 'Go to', label), disabledReason: 'Import a manuscript first.' });
    provide(command('t.prod', 'Go to', 'Go to Production'), off('t.script', 'Go to Script'), off('t.proof', 'Go to Proof'), off('t.pick', 'Go to Pickups'));
    act(() => void mount().open());
    fireEvent.change(field(), { target: { value: 'go to' } });
    const shown = screen.getAllByText('Import a manuscript first.').filter((el) => !el.classList.contains('sr-only'));
    expect(shown).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Go to Script/ }).textContent).toContain('Import a manuscript first.');
    for (const name of [/Go to Proof/, /Go to Pickups/]) {
      const option = screen.getByRole('option', { name });
      expect(option.getAttribute('aria-disabled')).toBe('true');
      expect(document.getElementById(option.getAttribute('aria-describedby')!)?.textContent).toBe('Import a manuscript first.');
    }
  });

  it('draws no sub-line that only repeats a word the row already says', () => {
    provide({ ...command('t.z', 'Zoom', 'Set zoom to 110%'), hint: 'zoom' }, { ...command('t.t', 'View', 'Toggle dark theme'), hint: 'light now' });
    act(() => void mount().open());
    fireEvent.change(field(), { target: { value: '>' } });
    fireEvent.change(field(), { target: { value: 'zoom to 110' } });
    expect(screen.getByRole('option', { name: /Set zoom to 110%/ }).textContent).toBe('Set zoom to 110%');
    fireEvent.change(field(), { target: { value: 'toggle dark' } });
    expect(screen.getByRole('option', { name: /Toggle dark theme/ }).textContent).toContain('light now');
  });

  it("draws the way back to all commands as a muted link, not a command's bold label", () => {
    act(() => void mount({ initialGroup: 'Zoom' }).open());
    const back = screen.getByRole('option', { name: /All commands/ });
    expect(back.querySelector('.font-normal.text-\\[var\\(--text-muted\\)\\]')?.textContent).toBe('‹ All commands');
  });

  // Alignment audit XSL-15, XSL-16: the typed text starts at the rows' 12 px, and the list ends on an inset above the dialog's edge.
  it("starts the typed text at the rows' inset and ends the list on an inset", () => {
    act(() => void mount().open());
    expect(field().className).toContain('pl-[0.4375rem]!');
    expect(field().parentElement?.closest('.px-1')).toBeTruthy();
    const list = screen.getByRole('listbox');
    expect(list.closest('[role="dialog"]')?.querySelector('[data-jump-end]')).toBeTruthy();
  });
});
