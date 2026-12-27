// @vitest-environment jsdom
import { useCallback, useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ApiProvider, useApi } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { CommandDescriptor } from '../../input/commands.catalog';
import { commandsFor } from '../../input/surfaces';
import { COMMAND_CATALOG } from '../../input/commands.catalog';
import type { NarrationApi, ScopedSettingField } from '../../types';
import { overlay } from '../../overlay/overlayService';
import { type Notify, TOAST_ACTION_MS } from '../primitives/Toast';
import { KeyboardPanel } from './KeyboardPanel';

afterEach(cleanup);

// The recorder's capture listener is a native document keydown listener (useGestureCapture), not one of RTL's own
// fireEvent helpers, so the state update it makes needs its own act() to flush before the next assertion reads the DOM.
function keydown(init: Partial<KeyboardEventInit> & { code: string }): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  });
}

// Mirrors what the Settings page's Keyboard & pedals panel does: read `Keymap` out of `settingsForScope('global')` and hand the
// panel its own field plus a reload it can call after saving - so these tests exercise the real save/reload round trip
// through the mock host, not a hand-built fixture.
function Harness({ notify }: { notify: Notify }) {
  const api = useApi();
  const [field, setField] = useState<ScopedSettingField>();
  const load = useCallback(async () => {
    const settings = await api.settingsForScope('global');
    setField(settings.Keymap?.find((entry) => entry.key === 'overrides'));
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!field) return null;
  return <KeyboardPanel overridesField={field} notify={notify} reload={load} />;
}

function renderPanel(overrides: Partial<NarrationApi> = {}) {
  const notify = vi.fn();
  const api = createMockApi(overrides);
  render(
    <ApiProvider api={api}>
      <Harness notify={notify} />
    </ApiProvider>,
  );
  return { api, notify };
}

/** Opens `label`'s recorder (more than one row's Change button shares the accessible name "Change", so the search is
 * scoped to the row containing that label) and returns testing-library bound to the recorder's own `group`. */
async function openRecorderFor(label: string) {
  // getNodeText (dom-testing-library) only reads an element's own direct text-node children, so this finds the label
  // span itself even once a sibling "Plays audio" or "Changed" element joins it - its closest <div> is this row's own
  // header row, which also holds this row's (and only this row's) Change button.
  const heading = await screen.findByText(label);
  const headerRow = heading.closest('div')!;
  fireEvent.click(within(headerRow).getByRole('button', { name: /^Change the shortcut/ }));
  return within(await screen.findByRole('group', { name: `Change "${label}"` }));
}

/** Rows listed with no default key (Make a range of the selected words). */
const KEYLESS_ROWS = 1;

describe('KeyboardPanel', () => {
  it('settings-list-is-the-settings-surface: lists exactly commandsFor("settings"), and a new settings row appears with no other edit', async () => {
    const fake: CommandDescriptor = { id: 'test.fake', label: 'A fake settings row', scope: 'page', defaults: [], surfaces: ['settings'] };
    const hidden: CommandDescriptor = { id: 'test.hidden', label: 'Not in Settings', scope: 'page', defaults: [], surfaces: ['help'] };
    const catalog = [...COMMAND_CATALOG, fake, hidden];
    const api = createMockApi();
    render(
      <ApiProvider api={api}>
        <KeyboardPanel overridesField={undefined} notify={vi.fn()} reload={async () => {}} catalog={catalog} />
      </ApiProvider>,
    );
    await screen.findByText('A fake settings row');
    expect(screen.queryByText('Not in Settings')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Change the shortcut/ })).toHaveLength(commandsFor('settings', catalog).length);
  });

  it('groups the catalog by scope, with each hint from the Visual Spec', async () => {
    renderPanel();
    expect(await screen.findByText('Global · anywhere, except while a dialog is open')).toBeTruthy();
    expect(screen.getByText('Page · the page that has the command, not the Booth or a dialog')).toBeTruthy();
    expect(screen.getByText('Booth · the Booth and its companion panel')).toBeTruthy();
    // The take keys' rule is behind the "?" beside that heading, not in the heading.
    expect(screen.getByRole('button', { name: 'About the Booth keys' })).toBeTruthy();
    expect(screen.getByText('Back')).toBeTruthy();
    expect(screen.getByText('Record or stop')).toBeTruthy();
  });

  it('marks a noisy command as playing audio', async () => {
    renderPanel();
    await screen.findByText('Play or pause the chapter');
    // Editing's Space and Proof's Hear it are the two commands that play audio.
    expect(screen.getAllByText('Plays audio')).toHaveLength(2);
  });

  it('shows the "?" hint using the live help.shortcuts binding', async () => {
    renderPanel();
    const hint = (await screen.findByText(/Press/)).closest('p')!;
    expect(within(hint).getByText('Shift')).toBeTruthy();
    expect(within(hint).getByText('/')).toBeTruthy();
  });

  it('opens an inline recorder on Change, with an idle prompt in its live region', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    expect(group.getByRole('status').textContent).toBe('Press a key or a pedal for "Record or stop"…');
  });

  it("says a page command's free key is free on that command's page, not on a chapter's Proof view (#3399)", async () => {
    renderPanel();
    const group = await openRecorderFor('Next word');
    keydown({ code: 'KeyQ' });
    expect(group.getByRole('status').textContent).toBe("Q pressed. No other command uses it on this command's page.Replace all keys removes →.");
  });

  // The line is about the command's own page: another page's row may hold the same key (ArrowRight moves a word here and a chapter on Proof).
  it("does not say a key is free on every page when another page's command holds it", async () => {
    renderPanel();
    const group = await openRecorderFor('Next word');
    keydown({ code: 'ArrowRight' });
    const text = group.getByRole('status').textContent ?? '';
    expect(text).not.toMatch(/any page|every page/);
  });

  it('no scope heading names one page, since the Page group lists rows for Proof, Editing, Script and the picker (#3399)', async () => {
    renderPanel();
    await screen.findByText('Global · anywhere, except while a dialog is open');
    for (const heading of screen.getAllByText(/^(Global|Page|Booth|Dialog) · /))
      expect(heading.textContent).not.toMatch(/Proof|Editing|Script|Story Bible|picker/);
  });

  it('says a key the row already has is its own, and names the commands of other scopes that use it too', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'Space' });
    const text = group.getByRole('status').textContent ?? '';
    expect(text).toMatch(/^"Record or stop" already has Space\./);
    // Add would save a second Space: it is off, with its reason, and nothing changes.
    expect(group.getByRole('button', { name: 'Add' }).getAttribute('aria-disabled')).toBe('true');
    expect(group.getByRole('button', { name: 'Replace all keys' }).getAttribute('aria-disabled')).toBe('true');
    expect(text).not.toMatch(/No other command uses it/);
    expect(text).toMatch(/Also used by .*\(Page\)/);
    expect(text).not.toMatch(/Also used by[^.]*"Record or stop"/);
  });

  it('captures a key, announces it in the live region, and saves it on Replace all keys', async () => {
    const { api, notify } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Record or stop');

    keydown({ code: 'KeyJ' });
    // J is also Editing's "Next note" key, a row of another scope: named, not a clash.
    expect(group.getByRole('status').textContent).toBe(
      'J pressed. No other command uses it where reading happens. Also used by "Next note" (Page); they never run together.Replace all keys removes Space, Enter and Num Enter.',
    );
    expect(group.getByRole('button', { name: 'Add' })).toBeTruthy();
    expect(group.getByRole('button', { name: 'Remove all keys' })).toBeTruthy();

    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith('Keymap', 'global', {
        overrides: JSON.stringify({ version: 1, bindings: { 'reading.toggle': ['KeyJ'] } }),
      }),
    );
    expect(notify).toHaveBeenCalledWith(
      'J now runs Record or stop. Space, Enter and Num Enter no longer run Record or stop.',
      'info',
      expect.objectContaining({ label: 'Undo' }),
      undefined,
      TOAST_ACTION_MS,
      'shortcuts',
    );
    await waitFor(() => expect(screen.queryByRole('group', { name: /Change/ })).toBeNull());
    expect(await screen.findByText('Changed')).toBeTruthy();
  });

  it('reports a conflict from findConflicts and hides Add/Unbind/Reset while it stands', async () => {
    renderPanel();
    const group = await openRecorderFor('Next paragraph');

    // ArrowRight is Next word's default (page scope, same as Next paragraph): a real, findConflicts-reported clash.
    keydown({ code: 'ArrowRight' });

    expect(group.getByRole('status').textContent).toMatch(/^→ already runs "Next word"\./);
    expect(group.getByRole('status').textContent).not.toMatch(/Also used by/);
    // ArrowRight is held by three page rows (Booth, Proof's prep state and its chapter step): Replace takes it from all of them, and the line says so.
    expect(group.getByRole('status').textContent).toContain('Move it here takes it from "Next word"');
    // The press is the decision: the line has said what it takes, and no question follows.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(group.getByRole('status').textContent).toContain('left with no key.');
    expect(group.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(group.queryByRole('button', { name: 'Remove all keys' })).toBeNull();
    expect(group.getByRole('button', { name: 'Try another key' })).toBeTruthy();
  });

  // Shift+Enter is on the shortcut sheet only ("Press the focused control", no row in Settings): a recorder that checked just the Settings rows would take it away without a word.
  it('capturing Shift+Enter for a Booth command reports the clash with Press the focused control', async () => {
    renderPanel();
    const group = await openRecorderFor('Roll again');
    keydown({ code: 'Enter', shiftKey: true });
    expect(group.getByRole('status').textContent).toBe('Shift + Enter already runs "Press the focused control".');
    // The status says what runs the key; there is no Replace and no promise to take it from the row.
    expect(group.queryByRole('alert')).toBeNull();
    expect(group.getByRole('button', { name: 'Move it here' }).getAttribute('aria-disabled')).toBe('true');
    expect(group.getByRole('button', { name: 'Try another key' })).toBeTruthy();
  });

  // Shift+Enter and Shift+Space are what the page does with those keys (they press the focused control): a recorder that let Replace take them would leave a keyboard narrator no way to open a Booth trigger.
  it.each([
    ['Roll again', { code: 'Enter', shiftKey: true }],
    ['Scroll the text down', { code: 'Space', shiftKey: true }],
    ['Open the undo history', { code: 'Enter', shiftKey: true }],
  ])('%s: capturing a key a sheet-only row owns offers no Replace and writes nothing', async (label, press) => {
    const { api } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor(label);
    keydown(press);
    expect(group.getByRole('status').textContent).toMatch(/already runs "Press the focused control"/);
    expect(group.getByRole('button', { name: 'Move it here' }).getAttribute('aria-disabled')).toBe('true');
    expect(group.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(group.getByRole('button', { name: 'Try another key' })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('Reset all to defaults is on when a row Settings does not list differs from its default, so a stray override can be cleared', async () => {
    const api = createMockApi();
    const settings = await api.settingsForScope('global');
    const field = settings.Keymap?.find((entry) => entry.key === 'overrides');
    render(
      <ApiProvider api={api}>
        <KeyboardPanel
          overridesField={
            { ...field!, effectiveValue: JSON.stringify({ version: 1, bindings: { 'booth.focused.press': ['Shift+Space'] } }) } as ScopedSettingField
          }
          notify={vi.fn() as unknown as Notify}
          reload={async () => {}}
        />
      </ApiProvider>,
    );
    const reset = (await screen.findByRole('button', { name: 'Reset all to defaults' })) as HTMLButtonElement;
    expect(reset.disabled).toBe(false);
    const saveSettings = vi.spyOn(api, 'saveSettings');
    fireEvent.click(reset);
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    const [, , values] = saveSettings.mock.calls[0] as [string, string, { overrides: string }];
    expect(JSON.parse(values.overrides).bindings).toEqual({});
  });

  // The recorder looks at every row that holds the key, not only the first in catalogue order: "Needs pickup" rebound to Shift+Enter hides the sheet-only row behind a replaceable one.
  async function renderWithOverrides(bindings: Record<string, string[]>) {
    const api = createMockApi();
    const settings = await api.settingsForScope('global');
    const field = settings.Keymap?.find((entry) => entry.key === 'overrides');
    const saveSettings = vi.spyOn(api, 'saveSettings');
    render(
      <ApiProvider api={api}>
        <KeyboardPanel
          overridesField={{ ...field!, effectiveValue: JSON.stringify({ version: 1, bindings }) } as ScopedSettingField}
          notify={vi.fn() as unknown as Notify}
          reload={async () => {}}
        />
      </ApiProvider>,
    );
    return { saveSettings };
  }

  it.each([
    ['Open the undo history', 'Shift+Enter', { code: 'Enter', shiftKey: true }],
    ['Bookmark here', 'Shift+Space', { code: 'Space', shiftKey: true }],
  ])('%s: a key a replaceable row and Press the focused control both hold offers no Replace and writes nothing', async (label, gesture, press) => {
    const { saveSettings } = await renderWithOverrides({ 'proof.decide.pickup': [gesture] });
    const group = await openRecorderFor(label);
    keydown(press);
    expect(group.getByRole('status').textContent).toMatch(/already runs "Press the focused control"/);
    expect(group.getByRole('button', { name: 'Move it here' }).getAttribute('aria-disabled')).toBe('true');
    expect(group.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(group.getByRole('button', { name: 'Try another key' })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(saveSettings).not.toHaveBeenCalled();
  });

  // An older override that already collides on its own key (here Back on Shift+Enter, which the sheet's Press the focused control now holds by default) is no clash for a different key being tried.
  it.each([
    ['Back', { 'nav.back': ['Shift+Enter'] }],
    ['Back', { 'nav.back': ['Shift+KeyQ'], 'booth.roll': ['Shift+KeyQ'] }],
  ])('%s: a free key is a free key when the row already collides on another one', async (label, bindings) => {
    await renderWithOverrides(bindings);
    const group = await openRecorderFor(label);
    keydown({ code: 'KeyJ', altKey: true, ctrlKey: true });
    expect(group.getByRole('status').textContent).toMatch(/No other command uses it/);
    expect(group.getByRole('button', { name: 'Replace all keys' })).toBeTruthy();
    expect(group.getByRole('button', { name: 'Add' })).toBeTruthy();
    expect(group.getByRole('button', { name: 'Remove all keys' })).toBeTruthy();
  });

  it('when every row that holds the key is replaceable, Replace takes it from all of them', async () => {
    const { saveSettings } = await renderWithOverrides({ 'proof.decide.pickup': ['Shift+KeyQ'], 'booth.roll': ['Shift+KeyQ'] });
    const group = await openRecorderFor('Back');
    keydown({ code: 'KeyQ', shiftKey: true });
    expect(group.getByRole('status').textContent).toMatch(/takes it from "[^"]+" and "[^"]+"[,.]/);
    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    const [, , values] = saveSettings.mock.calls[0] as [string, string, { overrides: string }];
    const bindings = JSON.parse(values.overrides).bindings as Record<string, string[]>;
    expect(bindings['nav.back']).toEqual(['Shift+KeyQ']);
    expect(bindings['proof.decide.pickup']).toEqual([]);
    expect(bindings['booth.roll']).toEqual([]);
  });

  it('Replace all keys during a conflict also removes the gesture from the command it steals it from', async () => {
    const { api } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Next paragraph');
    keydown({ code: 'ArrowRight' });

    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    const [, , values] = saveSettings.mock.calls[0] as [string, string, { overrides: string }];
    const saved = JSON.parse(values.overrides);
    expect(saved.bindings['workspace.paragraph.next']).toEqual(['ArrowRight']);
    expect(saved.bindings['workspace.word.next']).toEqual([]);
  });

  // #4232: a keyboard-only narrator could not reach Replace, Try another key or Cancel.
  it('leaves Tab, and Enter or Space on a recorder button, to the buttons, and records them anywhere else', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    const status = () => group.getByRole('status').textContent;
    const recorded = status();
    for (const init of [{ code: 'Tab' }, { code: 'Tab', shiftKey: true }]) expect(fireEvent.keyDown(document.body, init)).toBe(true);
    for (const code of ['Enter', 'NumpadEnter', 'Space']) expect(fireEvent.keyDown(group.getByRole('button', { name: 'Cancel' }), { code })).toBe(true);
    expect(status()).toBe(recorded);
    keydown({ code: 'NumpadEnter' });
    expect(status()).not.toBe(recorded);
  });

  it('records Enter on the button that opened the recorder, and lets it press any other control', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    const other = screen.getAllByRole('button', { name: /^Change the shortcut for Next phrase,/ })[0];
    expect(fireEvent.keyDown(other, { code: 'Enter' })).toBe(true);
    expect(group.getByRole('status').textContent).toBe('Press a key or a pedal for "Record or stop"…');
    fireEvent.keyDown(screen.getByRole('button', { name: /^Change the shortcut for Record or stop,/ }), { code: 'Enter' });
    expect(group.getByRole('status').textContent).toContain('already has Enter');
  });

  it('records nothing while the focus is on another control, and again when it comes back', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    const prompt = group.getByRole('status').textContent;
    const other = screen.getAllByRole('button', { name: /^Change the shortcut for Next phrase,/ })[0];
    expect(fireEvent.keyDown(other, { code: 'KeyK', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(other, { code: 'Escape' })).toBe(true);
    expect(group.getByRole('status').textContent).toBe(prompt);
    fireEvent.keyDown(group.getByRole('button', { name: 'Cancel' }), { code: 'KeyK' });
    expect(group.getByRole('status').textContent).toContain('K pressed');
  });

  it('still records with the focus on a container that only a script can focus', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    const row = document.body.appendChild(document.createElement('div'));
    row.tabIndex = -1;
    fireEvent.keyDown(row, { code: 'F7' });
    expect(group.getByRole('status').textContent).toContain('F7 pressed');
    row.remove();
  });

  it('keeps the focus on Reset all to defaults as it goes off', async () => {
    renderPanel();
    await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    fireEvent.click(screen.getByRole('button', { name: 'Replace all keys' }));
    const resetAll = () => screen.getByRole('button', { name: 'Reset all to defaults' });
    await waitFor(() => expect(resetAll().getAttribute('aria-disabled')).toBeNull());
    const button = resetAll();
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(resetAll().getAttribute('aria-disabled')).toBe('true'));
    expect(document.activeElement).toBe(button);
  });

  it('does not pull the focus back when a slow save finishes after the narrator has moved on', async () => {
    const { api } = renderPanel();
    let finish: () => void = () => {};
    const save = api.saveSettings.bind(api);
    vi.spyOn(api, 'saveSettings').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return save(...args);
    });
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    const elsewhere = document.body.appendChild(document.createElement('input'));
    elsewhere.focus();
    finish();
    await waitFor(() => expect(screen.queryByRole('group', { name: /Change/ })).toBeNull());
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('leaves what is typed in a text box to the box', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    const box = document.body.appendChild(document.createElement('input'));
    expect(fireEvent.keyDown(box, { code: 'KeyJ' })).toBe(true);
    expect(group.getByRole('status').textContent).toBe('Press a key or a pedal for "Record or stop"…');
    box.remove();
  });

  // The button that had the focus goes with the new buttons: the recorder's box takes it, not <body>.
  it.each([
    ['Try another key', 'ArrowRight', undefined],
    ['Reset to default', undefined, 'ArrowRight'],
  ])('keeps the focus in the recorder when %s goes away', async (name, first, then) => {
    renderPanel();
    const group = await openRecorderFor('Next paragraph');
    if (first) keydown({ code: first });
    const button = group.getByRole('button', { name });
    button.focus();
    if (then) keydown({ code: then });
    else fireEvent.click(button);
    expect(button.isConnected).toBe(false);
    expect(document.activeElement?.hasAttribute('data-gesture-recorder')).toBe(true);
  });

  it.each(['Replace all keys', 'Cancel'])('gives focus back to the Change button after %s, not to the page body', async (name) => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    const button = group.getByRole('button', { name });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('group', { name: /Change/ })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Change the shortcut for Record or stop,/ }));
  });

  it('says a command keeps its other keys when Replace takes only one of them', async () => {
    renderPanel();
    const group = await openRecorderFor('Roll again');
    // Space is one of "Record or stop"'s three keys.
    keydown({ code: 'Space' });
    expect(group.getByRole('status').textContent).toContain('Move it here takes it from "Record or stop".');
    expect(group.getByRole('status').textContent).not.toContain('left with no key');
  });

  it('Try another key clears the capture and returns to the idle prompt without saving', async () => {
    const { api } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Next paragraph');
    keydown({ code: 'ArrowRight' });
    fireEvent.click(group.getByRole('button', { name: 'Try another key' }));

    expect(group.getByRole('status').textContent).toBe('Press a key or a pedal for "Next paragraph"…');
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('Cancel closes the recorder without saving', async () => {
    const { api } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });

    fireEvent.click(group.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group', { name: /Change/ })).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('a bare Escape cancels the recorder the same way', async () => {
    renderPanel();
    await openRecorderFor('Record or stop');
    keydown({ code: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('group', { name: /Change/ })).toBeNull());
  });

  it('Add keeps the existing gestures and appends the captured one', async () => {
    const { api } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Back');
    keydown({ code: 'F13' });

    fireEvent.click(group.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    const [, , values] = saveSettings.mock.calls[0] as [string, string, { overrides: string }];
    const saved = JSON.parse(values.overrides).bindings['nav.back'] as string[];
    expect(saved).toContain('F13');
    expect(saved).toHaveLength(4);
  });

  it('Remove all keys leaves no key', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    fireEvent.click(group.getByRole('button', { name: 'Remove all keys' }), { detail: 1 });
    expect(await screen.findByText('No key')).toBeTruthy();
    expect(screen.getByText('Changed')).toBeTruthy();
  });

  it('the row Reset button restores the catalog default', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    fireEvent.click(group.getByRole('button', { name: 'Remove all keys' }), { detail: 1 });
    await waitFor(() => expect(screen.getAllByText('No key')).toHaveLength(KEYLESS_ROWS + 1));

    fireEvent.click(screen.getByRole('button', { name: 'Reset Record or stop' }));
    await waitFor(() => expect(screen.queryAllByText('No key')).toHaveLength(KEYLESS_ROWS));
    expect(screen.queryByText('Changed')).toBeNull();
  });

  it('Reset all to defaults is disabled with no overrides and clears every override once there is one', async () => {
    renderPanel();
    await screen.findByText('Record or stop');
    const resetAll = screen.getByRole('button', { name: 'Reset all to defaults' }) as HTMLButtonElement;
    expect(resetAll.getAttribute('aria-disabled')).toBe('true');

    const group = await openRecorderFor('Record or stop');
    fireEvent.click(group.getByRole('button', { name: 'Remove all keys' }), { detail: 1 });
    await waitFor(() => expect(screen.getAllByText('No key')).toHaveLength(KEYLESS_ROWS + 1));

    expect(screen.getByRole('button', { name: 'Reset all to defaults' }).getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset all to defaults' }));
    await waitFor(() => expect(screen.queryAllByText('No key')).toHaveLength(KEYLESS_ROWS));
    expect(screen.getByRole('button', { name: 'Reset all to defaults' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('shows an error toast and keeps the recorder open when the save fails', async () => {
    const { notify } = renderPanel({
      saveSettings: async () => {
        throw new Error('the host refused it');
      },
    });
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining('the host refused it'),
        'error',
        expect.objectContaining({ label: 'Retry' }),
        undefined,
        undefined,
        'shortcuts-error',
      ),
    );
    expect(screen.getByRole('group', { name: /Change/ })).toBeTruthy();
  });

  it('takes a failed save’s toast, Retry and all, away with the panel', async () => {
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    const { notify } = renderPanel({ saveSettings: async () => Promise.reject(new Error('the host refused it')) });
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    const said = 'The shortcut was not saved: the host refused it';
    await waitFor(() => expect(notify).toHaveBeenCalledWith(said, 'error', expect.anything(), undefined, undefined, 'shortcuts-error'));
    dismiss.mockClear();
    cleanup();
    expect(dismiss).toHaveBeenCalledWith('shortcuts-error');
  });

  it('offers Retry on a failed save, and Retry saves the same shortcut again (a save sets the same values, so it is safe to repeat)', async () => {
    let refuse = true;
    const base = createMockApi();
    const saveSettings = vi.fn(async (...args: Parameters<NarrationApi['saveSettings']>) => {
      if (refuse) throw new Error('the host refused it');
      return base.saveSettings(...args);
    });
    const { notify } = renderPanel({ saveSettings });
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyJ' });
    fireEvent.click(group.getByRole('button', { name: 'Replace all keys' }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.any(String), 'error', expect.objectContaining({ label: 'Retry' }), undefined, undefined, 'shortcuts-error'),
    );
    refuse = false;
    const retry = notify.mock.calls.find((call) => call[1] === 'error')![2] as { onAction: () => void };
    act(() => retry.onAction());
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.stringContaining('J now runs Record or stop.'),
        'info',
        expect.objectContaining({ label: 'Undo' }),
        undefined,
        TOAST_ACTION_MS,
        'shortcuts',
      ),
    );
    expect(saveSettings.mock.calls[1]).toEqual(saveSettings.mock.calls[0]);
  });

  // #4421: the routes that left two commands on one key, or took a key without naming it.
  const bindingsOf = (saveSettings: { mock: { calls: unknown[][] } }, call = 0) =>
    JSON.parse((saveSettings.mock.calls[call][2] as { overrides: string }).overrides).bindings as Record<string, string[]>;

  it('Move it here takes the key off the other command and keeps this command own keys', async () => {
    const { api, notify } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'KeyR' });
    fireEvent.click(group.getByRole('button', { name: 'Move it here' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    expect(bindingsOf(saveSettings)).toEqual({ 'reading.toggle': ['Space', 'Enter', 'NumpadEnter', 'KeyR'], 'booth.roll': [] });
    expect(notify).toHaveBeenCalledWith(
      'R now runs Record or stop. Roll again has no key.',
      'info',
      expect.objectContaining({ label: 'Undo' }),
      undefined,
      TOAST_ACTION_MS,
      'shortcuts',
    );
  });

  it('Reset shows the clash and changes nothing until it is answered, and Replace then takes the key back', async () => {
    const { saveSettings } = await renderWithOverrides({ 'reading.toggle': ['KeyR'], 'booth.roll': [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Roll again' }));
    const group = within(await screen.findByRole('group', { name: 'Change "Roll again"' }));
    await waitFor(() => expect(group.getByRole('status').textContent).toContain('R already runs "Record or stop".'));
    expect(group.getByRole('status').textContent).toContain('Replace takes R from "Record or stop", which is then left with no key.');
    expect(saveSettings).not.toHaveBeenCalled();
    fireEvent.click(group.getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    expect(bindingsOf(saveSettings)).toEqual({ 'reading.toggle': [] });
  });

  it('removes one key by its own button and keeps the recorder open', async () => {
    const { api, notify } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Record or stop');
    group.getByRole('button', { name: 'Remove Enter' }).focus();
    fireEvent.click(group.getByRole('button', { name: 'Remove Enter' }), { detail: 1 });
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    expect(bindingsOf(saveSettings)).toEqual({ 'reading.toggle': ['Space', 'NumpadEnter'] });
    expect(notify).toHaveBeenCalledWith(
      'Enter no longer runs Record or stop.',
      'info',
      expect.objectContaining({ label: 'Undo' }),
      undefined,
      TOAST_ACTION_MS,
      'shortcuts',
    );
    expect(screen.getByRole('group', { name: 'Change "Record or stop"' })).toBeTruthy();
    // The next key's Remove button, not the recorder's box, where the next Enter would be recorded as a key.
    await waitFor(() => expect(document.activeElement).toBe(group.getByRole('button', { name: 'Remove Num Enter' })));
  });

  it('removing the last key closes the recorder and puts focus on Change', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    // The clock stands still, so the second press below is the double press's however long a loaded machine took to draw the close.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    onTestFinished(() => clock.mockRestore());
    for (const [index, key] of ['Enter', 'Space', 'Num Enter'].entries()) {
      const remove = group.getByRole('button', { name: `Remove ${key}` });
      remove.focus();
      fireEvent.click(remove, { detail: 1 });
      if (index < 2) await waitFor(() => expect(group.queryByRole('button', { name: `Remove ${key}` })).toBeNull());
    }
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Change "Record or stop"' })).toBeNull());
    const change = screen.getByRole('button', { name: /^Change the shortcut for Record or stop/ });
    expect(document.activeElement).toBe(change);
    // The second Enter of a double press does not reopen it.
    fireEvent.click(change);
    expect(screen.queryByRole('group', { name: 'Change "Record or stop"' })).toBeNull();
  });

  it('refuses a key Windows keeps', async () => {
    renderPanel();
    const group = await openRecorderFor('Record or stop');
    keydown({ code: 'F4', altKey: true });
    expect(group.getByRole('status').textContent).toBe('Windows uses Alt + F4.');
    expect(group.getByRole('button', { name: 'Add' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('offers Undo after Reset all, which puts the keys back', async () => {
    const { api, notify } = renderPanel();
    const group = await openRecorderFor('Record or stop');
    fireEvent.click(group.getByRole('button', { name: 'Remove all keys' }), { detail: 1 });
    await screen.findByText('No key');
    const saveSettings = vi.spyOn(api, 'saveSettings');
    fireEvent.click(screen.getByRole('button', { name: 'Reset all to defaults' }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'Shortcuts are back to their defaults.',
        'info',
        expect.objectContaining({ label: 'Undo' }),
        undefined,
        TOAST_ACTION_MS,
        'shortcuts',
      ),
    );
    const undo = notify.mock.calls.find((call) => call[0] === 'Shortcuts are back to their defaults.')![2] as { onAction: () => void };
    act(() => undo.onAction());
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(2));
    expect(bindingsOf(saveSettings, 1)).toEqual({ 'reading.toggle': [] });
  });

  // One topic for the page's messages: the Undo that can be pressed is the latest change's, and takes back only that.
  it('undoes only the latest of two changes', async () => {
    const { api, notify } = renderPanel();
    const saveSettings = vi.spyOn(api, 'saveSettings');
    const group = await openRecorderFor('Record or stop');
    fireEvent.click(group.getByRole('button', { name: 'Remove Enter' }), { detail: 1 });
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(group.queryByRole('button', { name: 'Remove Enter' })).toBeNull());
    await waitFor(() => expect(group.getByRole('button', { name: 'Remove Space' }).getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(group.getByRole('button', { name: 'Remove Space' }), { detail: 1 });
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
    expect(notify.mock.calls.map((call) => call[5])).toEqual(['shortcuts', 'shortcuts']);
    act(() => (notify.mock.calls[1][2] as { onAction: () => void }).onAction());
    await waitFor(() => expect(saveSettings).toHaveBeenCalledTimes(3));
    expect(bindingsOf(saveSettings, 2)).toEqual({ 'reading.toggle': ['Space', 'NumpadEnter'] });
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Shortcuts restored.', 'info', undefined, undefined, undefined, 'shortcuts'));
  });

  it('Reset names every key it would take and every one of the row own it would drop', async () => {
    const { saveSettings } = await renderWithOverrides({
      'reading.toggle': ['KeyR', 'F9'],
      'booth.roll': ['Space', 'F8'],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Record or stop' }));
    const group = within(await screen.findByRole('group', { name: 'Change "Record or stop"' }));
    await waitFor(() => expect(group.getByRole('status').textContent).toContain('Replace takes Space from "Roll again".'));
    expect(group.getByRole('status').textContent).toContain('Replace also removes R and F9.');
    expect(saveSettings).not.toHaveBeenCalled();
  });

  // An Undo or a Retry saves the whole keymap from before, so neither may outlive the next change.
  it('takes the last message away before any change is saved, from a row Reset too', async () => {
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    const { saveSettings } = await renderWithOverrides({ 'reading.toggle': ['Space', 'F8'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Record or stop' }));
    await waitFor(() => expect(saveSettings).toHaveBeenCalled());
    expect(dismiss).toHaveBeenCalledWith('shortcuts');
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(saveSettings.mock.invocationCallOrder[0]);
    dismiss.mockRestore();
  });

  it('a second Reset on the open row shows the clash again', async () => {
    await renderWithOverrides({ 'reading.toggle': ['KeyR'], 'booth.roll': [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Roll again' }));
    const group = () => within(screen.getByRole('group', { name: 'Change "Roll again"' }));
    fireEvent.click(group().getByRole('button', { name: 'Try another key' }));
    fireEvent.click(group().getByRole('button', { name: 'Reset to default' }));
    await waitFor(() => expect(group().getByRole('status').textContent).toContain('R already runs "Record or stop".'));
  });
});
