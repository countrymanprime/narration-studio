// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { overlay } from '../overlay/overlayService';
import type { CommandDescriptor } from './commands.catalog';
import { gesture } from './gestures';
import type { GestureEvent, InputSource } from './InputSource';
import type { Keymap } from './keymap';
import { activeScopes, CommandRouter, CommandScope } from './router';
import { useCommand } from './useCommand';

function fakeSource(): InputSource & { emit: (event: Partial<GestureEvent> & Pick<GestureEvent, 'gesture'>) => void } {
  let listener: ((event: GestureEvent) => void) | undefined;
  return {
    subscribe(onGesture) {
      listener = onGesture;
      return () => {
        listener = undefined;
      };
    },
    emit(event) {
      listener?.({ target: null, preventDefault: () => {}, ...event });
    },
  };
}

describe('activeScopes', () => {
  it('is {page, global} for a plain page', () => {
    expect(activeScopes(['page'])).toEqual(new Set(['page', 'global']));
  });

  it('is {booth, global} for a booth that is a full page, not a dialog (the Teleprompter page)', () => {
    expect(activeScopes(['booth'])).toEqual(new Set(['booth', 'global']));
  });

  it('is {dialog, booth} for a booth inside a dialog (the read-aloud dialog): global and page are both suppressed', () => {
    expect(activeScopes(['dialog', 'booth'])).toEqual(new Set(['dialog', 'booth']));
  });

  it('is {dialog} for a plain dialog with no booth content', () => {
    expect(activeScopes(['dialog'])).toEqual(new Set(['dialog']));
  });

  it('excludes page once a dialog or a booth also claims the surface', () => {
    expect(activeScopes(['page', 'dialog'])).toEqual(new Set(['dialog']));
    expect(activeScopes(['page', 'booth'])).toEqual(new Set(['booth', 'global']));
  });

  it('is {global} with no boundary mounted at all', () => {
    expect(activeScopes([])).toEqual(new Set(['global']));
  });
});

const GLOBAL_COMMAND: CommandDescriptor = { id: 'test.global', label: 'Global test', scope: 'global', defaults: [] };
const PAGE_COMMAND: CommandDescriptor = { id: 'test.page', label: 'Page test', scope: 'page', defaults: [] };
const BOOTH_COMMAND: CommandDescriptor = { id: 'test.booth', label: 'Booth test', scope: 'booth', defaults: [], noisy: true };

function keymapFor(...commands: CommandDescriptor[]): Keymap {
  const keymap: Keymap = {};
  for (const command of commands) keymap[command.id] = [gesture('keyboard', 'KeyP')];
  return keymap;
}

function Registrar({ id, onFire, enabled = true }: { id: string; onFire: (event: { target: EventTarget | null }) => void; enabled?: boolean }) {
  useCommand(id, onFire, enabled);
  return null;
}

describe('CommandRouter', () => {
  it('calls the registered handler and consumes the gesture (preventDefault)', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
        <Registrar id="test.global" onFire={onFire} />
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));

    expect(onFire).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('a held key (a repeat) runs only a command that says it repeats; any other is left alone, as if the key were pressed once', () => {
    const source = fakeSource();
    const press = vi.fn();
    const hold = vi.fn();
    const PRESS_ONLY: CommandDescriptor = { id: 'test.press', label: 'Press', scope: 'page', defaults: [] };
    const HELD: CommandDescriptor = { id: 'test.hold', label: 'Hold', scope: 'page', defaults: [], repeats: true };
    const keymap: Keymap = { 'test.press': [gesture('keyboard', 'KeyP')], 'test.hold': [gesture('keyboard', 'KeyH')] };
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PRESS_ONLY, HELD]} keymap={keymap}>
        <CommandScope kind="page">
          <Registrar id="test.press" onFire={press} />
          <Registrar id="test.hold" onFire={hold} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault, repeat: true }));
    expect(press).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));
    expect(press).toHaveBeenCalledTimes(1);

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyH'), preventDefault, repeat: true }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyH'), preventDefault, repeat: true }));
    expect(hold).toHaveBeenCalledTimes(2);
  });

  it('a held Ctrl chord of a press-only command runs nothing more but is still kept from the webview', () => {
    const source = fakeSource();
    const run = vi.fn();
    const SAVE: CommandDescriptor = { id: 'test.save', label: 'Save', scope: 'global', defaults: [] };
    const keymap: Keymap = { 'test.save': [gesture('keyboard', 'KeyS', ['Ctrl'])] };
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[SAVE]} keymap={keymap}>
        <Registrar id="test.save" onFire={run} />
      </CommandRouter>,
    );
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyS', ['Ctrl']), preventDefault }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyS', ['Ctrl']), preventDefault, repeat: true }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(2);
  });

  // The Booth's Ctrl+Alt+Space reaches its handler with a menu open (a chord is not held behind a popup) and the key is consumed before the handler decides: when it
  // refuses (a take running, a list open) the browser's own Space press of a focused control never also runs (#4195). What the chord does with a menu open is the handler's.
  it('a Ctrl+Alt+Space chord with a menu open reaches its handler and the key is consumed once', () => {
    const source = fakeSource();
    const run = vi.fn();
    const SWITCH: CommandDescriptor = { id: 'test.switch', label: 'Switch', scope: 'global', defaults: [] };
    const keymap: Keymap = { 'test.switch': [gesture('keyboard', 'Space', ['Alt', 'Ctrl'])] };
    const preventDefault = vi.fn();
    const item = document.createElement('div');
    item.setAttribute('role', 'menuitem');
    document.body.append(item);
    render(
      <CommandRouter source={source} catalog={[SWITCH]} keymap={keymap}>
        <Registrar id="test.switch" onFire={run} />
      </CommandRouter>,
    );
    act(() =>
      source.emit({ gesture: gesture('keyboard', 'Space', ['Alt', 'Ctrl']), preventDefault, target: item, context: { layerOpen: true, targetClosing: false } }),
    );
    item.remove();
    expect(run).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('leaves a gesture no command takes alone (no preventDefault)', () => {
    const source = fakeSource();
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
        <Registrar id="test.global" onFire={vi.fn()} />
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyZ'), preventDefault }));

    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('leaves a catalogued command alone when nothing has registered it yet', () => {
    const source = fakeSource();
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
        {null}
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));

    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('does not call the handler while enabled is false, and does not consume the gesture either', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
        <Registrar id="test.global" onFire={onFire} enabled={false} />
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));

    expect(onFire).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'NumpadEnter'])('a focused button owns %s as it owns Space: the page command does not also run', (code) => {
    const source = fakeSource();
    const onFire = vi.fn();
    const enterKeymap: Keymap = { 'test.page': [gesture('keyboard', code)] };
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={enterKeymap}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    const button = document.createElement('button');
    document.body.appendChild(button);

    act(() => source.emit({ gesture: gesture('keyboard', code), target: button }));
    expect(onFire).not.toHaveBeenCalled();
    // From the page itself, the same gesture runs it.
    act(() => source.emit({ gesture: gesture('keyboard', code), target: document.body }));
    expect(onFire).toHaveBeenCalledTimes(1);
    button.remove();
  });

  it('applies the target guard to a modifier-less gesture: an editable target keeps its key', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymapFor(PAGE_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    const input = document.createElement('input');
    document.body.appendChild(input);

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: input }));

    expect(onFire).not.toHaveBeenCalled();
    input.remove();
  });

  it('a control left in a popup that has begun to close no longer owns a plain key (#3906, #3931)', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymapFor(PAGE_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    const radio = document.createElement('span');
    radio.setAttribute('role', 'radio');
    document.body.appendChild(radio);

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: radio }));
    expect(onFire).not.toHaveBeenCalled();
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: radio, context: { layerOpen: false, targetClosing: true } }));
    expect(onFire).toHaveBeenCalledTimes(1);
    radio.remove();
  });

  it.each(['Space', 'Enter', 'NumpadEnter'])(
    "%s on a control left in a popup that has begun to close is still the control's, not the page's (#3931)",
    (code) => {
      const source = fakeSource();
      const onFire = vi.fn();
      const keymap: Keymap = { 'test.page': [gesture('keyboard', code)] };
      render(
        <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymap}>
          <CommandScope kind="page">
            <Registrar id="test.page" onFire={onFire} />
          </CommandScope>
        </CommandRouter>,
      );
      const radio = document.createElement('span');
      radio.setAttribute('role', 'radio');
      document.body.appendChild(radio);

      act(() => source.emit({ gesture: gesture('keyboard', code), target: radio, context: { layerOpen: false, targetClosing: true } }));
      expect(onFire).not.toHaveBeenCalled();
      radio.remove();
    },
  );

  it("a key that began while a popup was open stays behind it, whatever has closed it since (the pedal's Space closes the popup before the router reads the key)", () => {
    const source = fakeSource();
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymapFor(PAGE_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    // No popup is in the page now; the note says one was open when the key began.
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body, context: { layerOpen: true, targetClosing: false } }));
    expect(onFire).not.toHaveBeenCalled();
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body, context: { layerOpen: false, targetClosing: false } }));
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('does not apply the target guard to a gesture with a modifier held', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const modified: CommandDescriptor = { ...GLOBAL_COMMAND, id: 'test.modified' };
    render(
      <CommandRouter source={source} catalog={[modified]} keymap={{ [modified.id]: [gesture('keyboard', 'KeyP', ['Alt'])] }}>
        <Registrar id="test.modified" onFire={onFire} />
      </CommandRouter>,
    );
    const input = document.createElement('input');
    document.body.appendChild(input);

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP', ['Alt']), target: input }));

    expect(onFire).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it('a command that leaves text fields their own gesture does not run in a field, and runs from a button or the body', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const undo: CommandDescriptor = { ...GLOBAL_COMMAND, id: 'test.undo', fieldsKeep: true };
    render(
      <CommandRouter source={source} catalog={[undo]} keymap={{ [undo.id]: [gesture('keyboard', 'KeyZ', ['Ctrl'])] }}>
        <Registrar id="test.undo" onFire={onFire} />
      </CommandRouter>,
    );
    const field = document.createElement('textarea');
    const button = document.createElement('button');
    document.body.append(field, button);
    const preventDefault = vi.fn();

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyZ', ['Ctrl']), target: field, preventDefault }));
    expect(onFire).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyZ', ['Ctrl']), target: button }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyZ', ['Ctrl']), target: document.body }));
    expect(onFire).toHaveBeenCalledTimes(2);
    field.remove();
    button.remove();
  });

  it('resolves the page-scoped command while on a plain page', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymapFor(PAGE_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('falls through to the row a page row shadows when the page row has no handler (Ctrl+F opens the jump menu off the Script page)', () => {
    const source = fakeSource();
    const jump = vi.fn();
    const find: CommandDescriptor = { id: 'test.find', label: 'Find', scope: 'page', defaults: [], shadows: ['test.global'] };
    render(
      <CommandRouter source={source} catalog={[find, GLOBAL_COMMAND]} keymap={keymapFor(find, GLOBAL_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.global" onFire={jump} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(jump).toHaveBeenCalledTimes(1);
  });

  it('takes the page row over the global row it shadows once the page registers it', () => {
    const source = fakeSource();
    const jump = vi.fn();
    const onFind = vi.fn();
    const find: CommandDescriptor = { id: 'test.find', label: 'Find', scope: 'page', defaults: [], shadows: ['test.global'] };
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND, find]} keymap={keymapFor(find, GLOBAL_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.global" onFire={jump} />
          <Registrar id="test.find" onFire={onFind} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(onFind).toHaveBeenCalledTimes(1);
    expect(jump).not.toHaveBeenCalled();
  });

  it('takes whichever of two page rows on one gesture the mounted page registered, whatever their catalogue order', () => {
    const source = fakeSource();
    const onSecond = vi.fn();
    const first: CommandDescriptor = { id: 'test.first', label: 'First', scope: 'page', defaults: [] };
    const second: CommandDescriptor = { id: 'test.second', label: 'Second', scope: 'page', defaults: [], shadows: ['test.first'] };
    render(
      <CommandRouter source={source} catalog={[first, second]} keymap={keymapFor(first, second)}>
        <CommandScope kind="page">
          <Registrar id="test.second" onFire={onSecond} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(onSecond).toHaveBeenCalledTimes(1);
  });

  it('does not resolve a page-scoped command while a dialog is open on top', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[PAGE_COMMAND]} keymap={keymapFor(PAGE_COMMAND)}>
        <CommandScope kind="page">
          <Registrar id="test.page" onFire={onFire} />
        </CommandScope>
        <CommandScope kind="dialog">
          <div />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(onFire).not.toHaveBeenCalled();
  });

  it('resolves a booth-scoped command on the Teleprompter page (booth with no dialog) alongside global', () => {
    const source = fakeSource();
    const onBooth = vi.fn();
    const onGlobal = vi.fn();
    render(
      <CommandRouter
        source={source}
        catalog={[BOOTH_COMMAND, GLOBAL_COMMAND]}
        keymap={{ [BOOTH_COMMAND.id]: [gesture('keyboard', 'KeyP')], [GLOBAL_COMMAND.id]: [gesture('keyboard', 'KeyQ')] }}
      >
        <CommandScope kind="booth">
          <Registrar id="test.booth" onFire={onBooth} />
        </CommandScope>
        <Registrar id="test.global" onFire={onGlobal} />
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyQ') }));

    expect(onBooth).toHaveBeenCalledTimes(1);
    expect(onGlobal).toHaveBeenCalledTimes(1);
  });

  it('suppresses a noisy command while recording: the gesture is consumed but the handler does not run', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const preventDefault = vi.fn();
    render(
      <CommandRouter source={source} catalog={[BOOTH_COMMAND]} keymap={keymapFor(BOOTH_COMMAND)} isRecording={() => true}>
        <CommandScope kind="booth">
          <Registrar id="test.booth" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));

    expect(onFire).not.toHaveBeenCalled();
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("says the play button's own sentence on screen for every suppressed press, on the one topic", () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const source = fakeSource();
    render(
      <CommandRouter source={source} catalog={[BOOTH_COMMAND]} keymap={keymapFor(BOOTH_COMMAND)} isRecording={() => true}>
        <CommandScope kind="booth">
          <Registrar id="test.booth" onFire={vi.fn()} />
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    const said = ['The DAW is recording, so nothing plays. Stop recording first.', { tone: 'error', topic: 'recording-stopped-audio' }];
    expect(toast.mock.calls).toEqual([said, said]);
    toast.mockRestore();
  });

  it('says nothing for a press that is not suppressed', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const source = fakeSource();
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
        <Registrar id="test.global" onFire={vi.fn()} />
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP') }));

    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('un-registers a command handler on unmount, so the gesture then passes through', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    function Toggle() {
      const [mounted, setMounted] = useState(true);
      return (
        <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
          {mounted && <Registrar id="test.global" onFire={onFire} />}
          <button onClick={() => setMounted(false)}>unmount</button>
        </CommandRouter>
      );
    }
    const { getByRole } = render(<Toggle />);

    act(() => getByRole('button').click());
    const preventDefault = vi.fn();
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), preventDefault }));

    expect(onFire).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('CommandScope', () => {
  it('throws when used outside a CommandRouter', () => {
    expect(() => render(<CommandScope kind="page">child</CommandScope>)).toThrow('<CommandScope> used outside a <CommandRouter>.');
  });
});

describe('useCommand', () => {
  it('throws for an id not in the catalog', () => {
    const source = fakeSource();
    expect(() =>
      render(
        <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={keymapFor(GLOBAL_COMMAND)}>
          <Registrar id="not.a.command" onFire={vi.fn()} />
        </CommandRouter>,
      ),
    ).toThrow('no such command in commands.catalog.ts');
  });

  it('throws when used outside a CommandRouter', () => {
    expect(() => render(<Registrar id="test.global" onFire={vi.fn()} />)).toThrow('useCommand() called outside a <CommandRouter>.');
  });
});

describe('a popup that owns the keyboard keeps the page behind it from acting', () => {
  // Every popup the app shows with real content: a popover (a `dialog` with the popup attribute), a menu, a list of choices, a dialog.
  const LAYERS: Array<[string, string]> = [
    ['a popover', '<div role="dialog" aria-label="Levels" data-popover-popup></div>'],
    ['a menu', '<div role="menu"></div>'],
    ['a list of choices', '<div role="listbox"></div>'],
    ['a dialog', '<div role="dialog"></div>'],
    ['an alert dialog', '<div role="alertdialog"></div>'],
  ];
  const mountLayer = (html: string) => {
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    return host;
  };

  function renderBooth(source: ReturnType<typeof fakeSource>, onFire: () => void) {
    render(
      <CommandRouter source={source} catalog={[BOOTH_COMMAND]} keymap={keymapFor(BOOTH_COMMAND)}>
        <CommandScope kind="booth">
          <Registrar id="test.booth" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
  }

  it.each(LAYERS)('with %s open a plain key (the foot pedal) does nothing and is left to the popup', (_name, html) => {
    const source = fakeSource();
    const onFire = vi.fn();
    const preventDefault = vi.fn();
    renderBooth(source, onFire);
    const host = mountLayer(html);
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: host.firstElementChild, preventDefault }));
    // From the page behind it too, not only from inside the popup (focus can sit on the body).
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body, preventDefault }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP', ['Shift']), target: document.body, preventDefault }));
    host.remove();
    expect(onFire).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('a MIDI or HID press is a plain key too', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const midi: Keymap = { 'test.booth': [gesture('midi', 'cc/1/64')] };
    render(
      <CommandRouter source={source} catalog={[BOOTH_COMMAND]} keymap={midi}>
        <CommandScope kind="booth">
          <Registrar id="test.booth" onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    const host = mountLayer(LAYERS[0][1]);
    act(() => source.emit({ gesture: gesture('midi', 'cc/1/64'), target: null }));
    host.remove();
    expect(onFire).not.toHaveBeenCalled();
    act(() => source.emit({ gesture: gesture('midi', 'cc/1/64'), target: null }));
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('a hidden popup does not count, and the key works again the moment the popup is gone', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    renderBooth(source, onFire);
    const hidden = mountLayer('<div hidden><div role="dialog"></div></div>');
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body }));
    hidden.remove();
    const open = mountLayer(LAYERS[1][1]);
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body }));
    expect(onFire).toHaveBeenCalledTimes(1);
    open.remove();
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP'), target: document.body }));
    expect(onFire).toHaveBeenCalledTimes(2);
  });

  it('a gesture with Ctrl, Alt or Meta still reaches its command, and a dialog-scope command still runs', () => {
    const source = fakeSource();
    const onFire = vi.fn();
    const onDialog = vi.fn();
    const DIALOG_COMMAND: CommandDescriptor = { id: 'test.dialog', label: 'Dialog test', scope: 'dialog', defaults: [] };
    const keymap: Keymap = { 'test.booth': [gesture('keyboard', 'KeyP', ['Ctrl'])], 'test.dialog': [gesture('keyboard', 'KeyD')] };
    render(
      <CommandRouter source={source} catalog={[BOOTH_COMMAND, DIALOG_COMMAND]} keymap={keymap}>
        <CommandScope kind="booth">
          <CommandScope kind="dialog">
            <Registrar id="test.booth" onFire={onFire} />
            <Registrar id="test.dialog" onFire={onDialog} />
          </CommandScope>
        </CommandScope>
      </CommandRouter>,
    );
    const host = mountLayer(LAYERS[3][1]);
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyP', ['Ctrl']), target: document.body }));
    act(() => source.emit({ gesture: gesture('keyboard', 'KeyD'), target: document.body }));
    host.remove();
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(onDialog).toHaveBeenCalledTimes(1);
  });

  // qa-breaker B15 on #4253: F6 to the toasts had duplicate dialog-scope rows. The one global row runs past a popup and under a dialog scope, on the narrator's own key.
  it('a global row that reaches past every layer runs on its rebound key behind a popup and under a dialog scope; another global row does not', () => {
    const source = fakeSource();
    const onToasts = vi.fn();
    const onOther = vi.fn();
    const TOASTS: CommandDescriptor = { id: 'test.toasts', label: 'Toasts', scope: 'global', defaults: [], throughLayers: true };
    const OTHER: CommandDescriptor = { id: 'test.other', label: 'Other', scope: 'global', defaults: [] };
    const keymap: Keymap = { 'test.toasts': [gesture('keyboard', 'F7')], 'test.other': [gesture('keyboard', 'F8')] };
    render(
      <CommandRouter source={source} catalog={[TOASTS, OTHER]} keymap={keymap}>
        <CommandScope kind="dialog">
          <Registrar id="test.toasts" onFire={onToasts} />
          <Registrar id="test.other" onFire={onOther} />
        </CommandScope>
      </CommandRouter>,
    );
    // Under the dialog scope with no popup: the other global row stays shut off, the one that reaches past every layer runs.
    act(() => source.emit({ gesture: gesture('keyboard', 'F7'), target: document.body }));
    act(() => source.emit({ gesture: gesture('keyboard', 'F8'), target: document.body }));
    expect(onToasts).toHaveBeenCalledTimes(1);
    expect(onOther).not.toHaveBeenCalled();
    const host = mountLayer(LAYERS[0][1]);
    act(() => source.emit({ gesture: gesture('keyboard', 'F7'), target: document.body }));
    act(() => source.emit({ gesture: gesture('keyboard', 'F8'), target: document.body }));
    host.remove();
    expect(onToasts).toHaveBeenCalledTimes(2);
    expect(onOther).not.toHaveBeenCalled();
  });

  // Keyboard walkthrough of #4253: F6 did nothing with a menu open, because focus in the menu kept every plain key. A text field still keeps it (Ctrl+F6 there).
  it('a row that reaches past every layer runs with focus in a menu, not from a text field', () => {
    const source = fakeSource();
    const onToasts = vi.fn();
    const TOASTS: CommandDescriptor = { id: 'test.toasts', label: 'Toasts', scope: 'global', defaults: [gesture('keyboard', 'F6')], throughLayers: true };
    render(
      <CommandRouter source={source} catalog={[TOASTS]}>
        <Registrar id="test.toasts" onFire={onToasts} />
      </CommandRouter>,
    );
    const host = mountLayer(LAYERS[0][1]);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const field = document.createElement('input');
    // A text box that is not an <input> (a combobox's own box, an editable grid cell's role) keeps the key too.
    const box = document.createElement('div');
    box.setAttribute('role', 'textbox');
    box.tabIndex = 0;
    host.append(menu, field, box);
    act(() => source.emit({ gesture: gesture('keyboard', 'F6'), target: menu }));
    expect(onToasts).toHaveBeenCalledTimes(1);
    act(() => source.emit({ gesture: gesture('keyboard', 'F6'), target: field }));
    act(() => source.emit({ gesture: gesture('keyboard', 'F6'), target: box }));
    host.remove();
    expect(onToasts).toHaveBeenCalledTimes(1);
  });
});

describe('Space and Enter on a tab (#5211)', () => {
  it.each([
    ['true', 'Space', 1],
    ['true', 'Enter', 1],
    ['false', 'Space', 0],
    ['false', 'Enter', 0],
    ['true', 'ArrowRight', 0],
  ])('a tab with aria-selected %s: %s reaches the page %i times', (selected, code, fired) => {
    const source = fakeSource();
    const onFire = vi.fn();
    const tab = document.createElement('button');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', selected);
    render(
      <CommandRouter source={source} catalog={[GLOBAL_COMMAND]} keymap={{ 'test.global': [gesture('keyboard', code)] }}>
        <Registrar id="test.global" onFire={onFire} />
      </CommandRouter>,
    );
    // As in the browser, the tab has marked the key as used by the time the page hears it.
    act(() => source.emit({ gesture: gesture('keyboard', code), target: tab, consumed: () => true }));
    expect(onFire).toHaveBeenCalledTimes(fired);
  });
});
