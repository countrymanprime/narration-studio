// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CommandDescriptor } from './commands.catalog';
import { gesture } from './gestures';
import type { GestureEvent, InputSource } from './InputSource';
import type { Keymap } from './keymap';
import { CommandRouter, CommandScope, type CommandClaims } from './router';
import { takeKeyClaim } from './takeKeys';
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

// A command whose row says `beatsFocus` (the Booth's take keys) is asked in the document's capture phase, before the control that has focus acts (`takeKeys.ts`).
describe('the claim pass for a command that beats focus', () => {
  const TAKE: CommandDescriptor = { id: 'test.take', label: 'Take', scope: 'booth', defaults: [], beatsFocus: true };
  const PLAIN: CommandDescriptor = { id: 'test.plain', label: 'Plain', scope: 'booth', defaults: [] };
  const keymap: Keymap = {
    'test.take': [gesture('keyboard', 'Enter'), gesture('keyboard', 'Space', ['Ctrl', 'Alt'])],
    'test.plain': [gesture('keyboard', 'KeyP')],
  };

  function TakeRegistrar({ onFire, claims, id = 'test.take' }: { onFire: () => void; claims?: CommandClaims; id?: string }) {
    useCommand(id, onFire, true, claims);
    return null;
  }

  function setup(onFire: () => void, claims?: CommandClaims, id?: string) {
    const source = fakeSource();
    render(
      <CommandRouter source={source} catalog={[TAKE, PLAIN]} keymap={keymap}>
        <CommandScope kind="booth">
          <TakeRegistrar onFire={onFire} claims={claims} id={id} />
        </CommandScope>
      </CommandRouter>,
    );
    return source;
  }

  const early = (extra: Partial<GestureEvent> = {}) => ({
    gesture: gesture('keyboard', 'Enter'),
    early: true,
    stop: vi.fn(),
    preventDefault: vi.fn(),
    ...extra,
  });

  it('takes a gesture the command claims: stops it, consumes it and runs the command once, whatever the target', () => {
    const onFire = vi.fn();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const source = setup(onFire, claims);
    const button = document.createElement('button');
    const event = early({ target: button });

    act(() => source.emit(event));

    expect(event.stop).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(onFire).toHaveBeenCalledTimes(1);
    expect(claims).toHaveBeenCalledWith({ target: button, code: 'Enter', repeat: false, modified: false });
  });

  it('passes the target, the code and a repeat to the claim', () => {
    const claims = vi.fn<CommandClaims>(() => null);
    const source = setup(vi.fn(), claims);
    act(() => source.emit(early({ repeat: true })));
    expect(claims).toHaveBeenCalledWith({ target: null, code: 'Enter', repeat: true, modified: false });
  });

  it('tells the claim when the gesture has modifiers, so Ctrl+Alt+Space is not taken for a plain key', () => {
    const claims = vi.fn<CommandClaims>(() => null);
    const source = setup(vi.fn(), claims);
    act(() => source.emit(early({ gesture: gesture('keyboard', 'Space', ['Ctrl', 'Alt']) })));
    expect(claims).toHaveBeenCalledWith({ target: null, code: 'Space', repeat: false, modified: true });
    act(() => source.emit(early()));
    expect(claims).toHaveBeenLastCalledWith({ target: null, code: 'Enter', repeat: false, modified: false });
  });

  it('leaves a gesture the command does not claim alone: not stopped, not consumed, nothing runs', () => {
    const onFire = vi.fn();
    const source = setup(onFire, () => null);
    const event = early();

    act(() => source.emit(event));

    expect(event.stop).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('consumes a repeat of a claimed key and does not run the command again (a held Enter does not toggle twice, #4200)', () => {
    const onFire = vi.fn();
    const source = setup(onFire, () => 'take');
    const event = early({ repeat: true });

    act(() => source.emit(event));

    expect(event.stop).toHaveBeenCalledTimes(1);
    expect(onFire).not.toHaveBeenCalled();
  });

  it("asks only a row that says beatsFocus: another row's claims is never asked and its key is left alone", () => {
    const onFire = vi.fn();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const source = setup(onFire, claims, 'test.plain');
    const event = early({ gesture: gesture('keyboard', 'KeyP') });

    act(() => source.emit(event));

    expect(claims).not.toHaveBeenCalled();
    expect(event.stop).not.toHaveBeenCalled();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('does nothing for a command with no claims registered, and for a gesture bound to no command', () => {
    const onFire = vi.fn();
    const source = setup(onFire, undefined);
    const bound = early();
    const unbound = early({ gesture: gesture('keyboard', 'KeyZ') });

    act(() => source.emit(bound));
    act(() => source.emit(unbound));

    expect(bound.stop).not.toHaveBeenCalled();
    expect(unbound.stop).not.toHaveBeenCalled();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('does not ask for a gesture with a modifier the row is not bound to (Shift+Enter presses the focused control)', () => {
    const claims = vi.fn<CommandClaims>(() => 'take');
    const source = setup(vi.fn(), claims);
    const event = early({ gesture: gesture('keyboard', 'Enter', ['Shift']) });

    act(() => source.emit(event));

    expect(claims).not.toHaveBeenCalled();
    expect(event.stop).not.toHaveBeenCalled();
  });

  it('is not asked while the Booth is not mounted: the row is in no active scope', () => {
    const source = fakeSource();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const onFire = vi.fn();
    render(
      <CommandRouter source={source} catalog={[TAKE, PLAIN]} keymap={keymap}>
        <TakeRegistrar onFire={onFire} claims={claims} />
      </CommandRouter>,
    );
    act(() => source.emit(early()));
    expect(claims).not.toHaveBeenCalled();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('leaves a key the claim did not take to the ordinary pass: a field keeps it, the page itself runs the command', () => {
    const onFire = vi.fn();
    const source = setup(onFire, () => null);

    const input = document.createElement('input');
    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), target: input, consumed: () => false }));
    expect(onFire).not.toHaveBeenCalled();

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), target: document.body, consumed: () => false }));
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('claims a gesture from a device that is not the keyboard (no capture phase) ahead of an open popup', () => {
    const onFire = vi.fn();
    const source = setup(onFire, () => 'take');

    // A MIDI or HID pedal: no `consumed`, no `early`, and a menu is open that would keep a keyboard key from the page.
    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), context: { layerOpen: true, targetClosing: false } }));

    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('does not claim a keyboard gesture again in the ordinary pass: a popup that is open keeps it from the page as before', () => {
    const onFire = vi.fn();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const source = setup(onFire, claims);

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), consumed: () => false, context: { layerOpen: true, targetClosing: false } }));

    expect(claims).not.toHaveBeenCalled();
    expect(onFire).not.toHaveBeenCalled();
  });

  it('a device gesture the claim declines goes on to the ordinary pass: it runs the command when no popup is open, and stays behind one that is', () => {
    const onFire = vi.fn();
    const source = setup(onFire, () => null);

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), context: { layerOpen: true, targetClosing: false } }));
    expect(onFire).not.toHaveBeenCalled();

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), context: { layerOpen: false, targetClosing: false } }));
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('is not asked when a command of a higher scope is registered for the gesture: the first scope with a command decides, as in the ordinary pass', () => {
    const DIALOG_ROW: CommandDescriptor = { id: 'test.dialog', label: 'Answer', scope: 'dialog', defaults: [] };
    const dialogKeymap: Keymap = { ...keymap, 'test.dialog': [gesture('keyboard', 'Enter')] };
    const onTake = vi.fn();
    const onAnswer = vi.fn();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const source = fakeSource();
    render(
      <CommandRouter source={source} catalog={[TAKE, PLAIN, DIALOG_ROW]} keymap={dialogKeymap}>
        <CommandScope kind="booth">
          <TakeRegistrar onFire={onTake} claims={claims} />
          <CommandScope kind="dialog">
            <TakeRegistrar onFire={onAnswer} id="test.dialog" />
          </CommandScope>
        </CommandScope>
      </CommandRouter>,
    );

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter'), early: true, stop: vi.fn(), preventDefault: vi.fn() }));

    expect(claims).not.toHaveBeenCalled();
    expect(onTake).not.toHaveBeenCalled();
  });

  // A toast's button is no exception to the take key (#4175): right after a click on one, a gesture from a device that is not the keyboard starts the take like any other.
  it('a device gesture right after a click on a toast button starts the take', async () => {
    const { takeKeyClaim } = await import('./takeKeys');
    document.body.innerHTML = '<div data-toast-region=""><button id="retry">Retry</button></div>';
    document.getElementById('retry')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const onFire = vi.fn();
    const source = setup(onFire, (event) => takeKeyClaim(event));

    act(() => source.emit({ gesture: gesture('keyboard', 'Enter') }));

    expect(onFire).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '';
  });

  // Registering again without claims drops the claim, and unregistering removes it: a take key whose component went away is not still claimed.
  it('a command registered again without claims is no longer claimed, and one unregistered is gone', () => {
    const source = fakeSource();
    const claims = vi.fn<CommandClaims>(() => 'take');
    const onFire = vi.fn();
    function Toggle({ withClaims, mounted }: { withClaims: boolean; mounted: boolean }) {
      return mounted ? <TakeRegistrar onFire={onFire} claims={withClaims ? claims : undefined} /> : null;
    }
    const view = render(
      <CommandRouter source={source} catalog={[TAKE, PLAIN]} keymap={keymap}>
        <CommandScope kind="booth">
          <Toggle withClaims mounted />
        </CommandScope>
      </CommandRouter>,
    );
    act(() => source.emit(early()));
    expect(claims).toHaveBeenCalledTimes(1);

    view.rerender(
      <CommandRouter source={source} catalog={[TAKE, PLAIN]} keymap={keymap}>
        <CommandScope kind="booth">
          <Toggle withClaims={false} mounted />
        </CommandScope>
      </CommandRouter>,
    );
    act(() => source.emit(early()));
    expect(claims).toHaveBeenCalledTimes(1);

    view.rerender(
      <CommandRouter source={source} catalog={[TAKE, PLAIN]} keymap={keymap}>
        <CommandScope kind="booth">
          <Toggle withClaims mounted={false} />
        </CommandScope>
      </CommandRouter>,
    );
    const gone = early();
    act(() => source.emit(gone));
    expect(claims).toHaveBeenCalledTimes(1);
    expect(gone.stop).not.toHaveBeenCalled();
  });
});

// B2 (#4209): a question keeps the take key, and it is modal in effect: the key never reaches a focused control outside it (Next chapter behind "REAPER is not connected").
describe('a take key a question keeps never reaches a focused control outside it', () => {
  const TAKE: CommandDescriptor = { id: 'test.take', label: 'Take', scope: 'booth', defaults: [], beatsFocus: true };
  const keymap: Keymap = { 'test.take': [gesture('keyboard', 'Enter')] };

  function TakeRegistrar({ onFire }: { onFire: () => void }) {
    useCommand('test.take', onFire, true, takeKeyClaim);
    return null;
  }

  function setup(onFire: () => void) {
    const source = fakeSource();
    render(
      <CommandRouter source={source} catalog={[TAKE]} keymap={keymap}>
        <CommandScope kind="booth">
          <TakeRegistrar onFire={onFire} />
        </CommandScope>
      </CommandRouter>,
    );
    return source;
  }

  const holder = document.createElement('div');
  holder.innerHTML =
    '<button id="behind">Next chapter</button><div role="alertdialog" aria-label="REAPER is not connected"><button id="inside">Check again</button></div>';
  const event = (target: Element | null) => ({ gesture: gesture('keyboard', 'Enter'), early: true, stop: vi.fn(), preventDefault: vi.fn(), target });

  it('takes the key away from the control behind the question and runs nothing', () => {
    document.body.append(holder);
    try {
      const onFire = vi.fn();
      const source = setup(onFire);
      const behind = event(holder.querySelector('#behind'));
      act(() => source.emit(behind));
      expect(behind.stop).toHaveBeenCalledTimes(1);
      expect(behind.preventDefault).toHaveBeenCalledTimes(1);
      expect(onFire).not.toHaveBeenCalled();
    } finally {
      holder.remove();
    }
  });

  it("leaves the key to the question's own control, and starts no take either", () => {
    document.body.append(holder);
    try {
      const onFire = vi.fn();
      const source = setup(onFire);
      const inside = event(holder.querySelector('#inside'));
      act(() => source.emit(inside));
      expect(inside.stop).not.toHaveBeenCalled();
      expect(onFire).not.toHaveBeenCalled();
    } finally {
      holder.remove();
    }
  });

  it('with no question open the take key is the take, wherever focus is', () => {
    const behind = document.createElement('button');
    document.body.append(behind);
    try {
      const onFire = vi.fn();
      const source = setup(onFire);
      const taken = event(behind);
      act(() => source.emit(taken));
      expect(onFire).toHaveBeenCalledTimes(1);
    } finally {
      behind.remove();
    }
  });
});
