// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_CATALOG } from './commands.catalog';
import type { Gesture } from './gestures';
import type { GestureEvent, InputSource } from './InputSource';
import { defaultKeymap } from './keymap';
import { CommandRouter, CommandScope } from './router';
import { useCommand } from './useCommand';

const keymap = defaultKeymap(COMMAND_CATALOG);
const chorded = (keys: readonly Gesture[] = []) => keys.filter((key) => key.modifiers.some((modifier) => modifier !== 'Shift'));
// Every page command with a Ctrl, Alt or Meta key, as the catalogue ships them: a new one is held to the same rule (#4995).
const PAGE_CHORDS = COMMAND_CATALOG.filter((row) => row.scope === 'page').flatMap((row) => chorded(keymap[row.id]).map((key) => [row.id, key] as const));

function Registrar({ id, onFire }: { id: string; onFire: () => void }) {
  useCommand(id, onFire);
  return null;
}

function press(id: string, key: Gesture, layer: React.ReactNode) {
  let listener: ((event: GestureEvent) => void) | undefined;
  const source: InputSource = {
    subscribe(onGesture) {
      listener = onGesture;
      return () => (listener = undefined);
    },
  };
  const onFire = vi.fn();
  render(
    <CommandRouter source={source}>
      <CommandScope kind="page">
        <Registrar id={id} onFire={onFire} />
      </CommandScope>
      {layer}
    </CommandRouter>,
  );
  act(() => listener?.({ gesture: key, target: document.body, preventDefault: () => {} }));
  cleanup();
  return onFire;
}

describe('a page command with a chord, behind a question (#4995)', () => {
  afterEach(cleanup);

  it('covers the drawer and the chapter step', () => {
    expect(PAGE_CHORDS.map(([id]) => id)).toEqual(expect.arrayContaining(['editing.drawer', 'editing.chapter.next', 'editing.chapter.prev']));
  });

  it.each(PAGE_CHORDS)('%s runs on the page and not behind a question or a dialog', (id, key) => {
    expect(press(id, key, null)).toHaveBeenCalledTimes(1);
    expect(press(id, key, <div role="alertdialog">Hide the other takes?</div>)).not.toHaveBeenCalled();
    expect(press(id, key, <div role="dialog">Engine</div>)).not.toHaveBeenCalled();
  });

  it('leaves an app command with a chord running, behind a question too', () => {
    const save = keymap['project.save']![0]!;
    expect(press('project.save', save, <div role="alertdialog">Delete?</div>)).toHaveBeenCalledTimes(1);
  });

  it('leaves a page chord running with a menu or a popover open', () => {
    const key = keymap['editing.chapter.next']![0]!;
    expect(press('editing.chapter.next', key, <div role="menu" />)).toHaveBeenCalledTimes(1);
    expect(press('editing.chapter.next', key, <div role="dialog" data-popover-popup="" />)).toHaveBeenCalledTimes(1);
  });
});
