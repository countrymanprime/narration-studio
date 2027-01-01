// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_CATALOG } from '../../../input/commands.catalog';
import { providedCommands } from '../../../input/commandProviders';
import { gesture, type ModifierKey } from '../../../input/gestures';
import type { GestureEvent, InputSource } from '../../../input/InputSource';
import { defaultKeymap, type Keymap } from '../../../input/keymap';
import { CommandRouter, CommandScope } from '../../../input/router';
import { flagged, stepFlag, stepKey, stepPhrase, type ChapterDoc } from '../model';
import { docOf } from '../page/chapterSource';
import { LINES, twoRetakes } from '../page/repeatFixtures';
import { EditingPageProvider, useEditingPage } from '../script/EditingPageState';
import { overlay } from '../../../overlay/overlayService';
import { marksDoc } from '../script/scriptFixtures';
import type { PageState } from '../script/scriptState';
import { useEditingKeys, type EditingKeyHandlers } from './useEditingKeys';

afterEach(cleanup);

const keymap = defaultKeymap(COMMAND_CATALOG, false);
const emptyDoc = (): ChapterDoc => ({ ...marksDoc(), items: [], index: new Map(), paras: [] });

let page: ReturnType<typeof useEditingPage>;
let emit: (code: string, modifiers?: ModifierKey[], target?: EventTarget | null, repeat?: boolean) => boolean;

function Keys({ handlers, map = keymap }: { handlers?: EditingKeyHandlers; map?: Keymap }) {
  page = useEditingPage();
  useEditingKeys({ handlers, keymap: map });
  return null;
}

function mount(doc: ChapterDoc, handlers?: EditingKeyHandlers, wrap: (c: ReactNode) => ReactNode = (c) => c) {
  let listener: ((e: GestureEvent) => void) | undefined;
  const source: InputSource = {
    subscribe(on) {
      listener = on;
      return () => {
        listener = undefined;
      };
    },
  };
  emit = (code, modifiers = [], target = null, repeat = false) => {
    let consumed = false;
    act(() => listener?.({ gesture: gesture('keyboard', code, modifiers), target, preventDefault: () => void (consumed = true), repeat }));
    return consumed;
  };
  return render(
    <CommandRouter source={source} keymap={keymap}>
      <CommandScope kind="page">
        <EditingPageProvider doc={doc}>{wrap(<Keys handlers={handlers} />)}</EditingPageProvider>
      </CommandScope>
    </CommandRouter>,
  );
}
const state = (): PageState => page.state;
const place = (key: string) => act(() => page.dispatch({ type: 'place', key }));

describe('left-right-move-a-word-shift-extends', () => {
  it('moves the cursor a word, and the first press with no cursor lands on the first word', () => {
    const doc = marksDoc();
    mount(doc);
    emit('ArrowRight');
    expect(state().cursor).toBe(doc.items[0].key);
    emit('ArrowRight');
    expect(state().cursor).toBe(doc.items[1].key);
    emit('ArrowLeft');
    expect(state().cursor).toBe(doc.items[0].key);
  });

  it('Shift extends by one more each press and one fewer going back, and never leaves the text', () => {
    const doc = marksDoc();
    mount(doc);
    place(doc.items[2].key);
    emit('ArrowRight', ['Shift']);
    emit('ArrowRight', ['Shift']);
    expect(state().sel).toEqual({ anchor: doc.items[2].key, head: doc.items[4].key });
    emit('ArrowLeft', ['Shift']);
    expect(state().sel).toEqual({ anchor: doc.items[2].key, head: doc.items[3].key });
    place(doc.items[0].key);
    emit('ArrowLeft', ['Shift']);
    expect(state().sel).toEqual({ anchor: doc.items[0].key, head: doc.items[0].key });
    place(doc.items[doc.items.length - 1].key);
    emit('ArrowRight', ['Shift']);
    expect(state().sel?.head).toBe(doc.items[doc.items.length - 1].key);
  });
});

describe('a-held-key-keeps-stepping-through-the-text', () => {
  it('a held arrow moves a word at every repeat, and Shift+arrow extends one more at every repeat', () => {
    const doc = marksDoc();
    mount(doc);
    emit('ArrowRight');
    const first = state().cursor;
    for (let i = 0; i < 3; i++) emit('ArrowRight', [], null, true);
    expect(state().cursor).toBe(stepKey(doc, stepKey(doc, stepKey(doc, first, 1), 1), 1));
    place(first!);
    emit('ArrowRight', ['Shift']);
    const head = state().sel!.head;
    for (let i = 0; i < 2; i++) emit('ArrowRight', ['Shift'], null, true);
    expect(doc.index.get(state().sel!.head)).toBe((doc.index.get(head) ?? 0) + 2);
  });

  it('a held phrase step steps a phrase at every repeat', () => {
    const doc = marksDoc();
    mount(doc);
    place(doc.items[0].key);
    const once = stepPhrase(doc, doc.items[0].key, 1);
    emit('ArrowDown', [], null, true);
    expect(state().cursor).toBe(once);
  });

  it('a held key that does something once (Delete, Space, F, Enter, Escape) acts once, not at every repeat', () => {
    const doc = marksDoc();
    const remove = vi.fn();
    const play = vi.fn();
    mount(doc, { remove, play });
    emit('ArrowRight');
    emit('Delete');
    emit('Space');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i++) {
      emit('Delete', [], null, true);
      emit('Space', [], null, true);
    }
    expect(remove).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });
});

describe('ctrl-and-up-down-move-by-phrase', () => {
  it('Ctrl+Left/Right and Up/Down step a phrase of the document', () => {
    const doc = marksDoc();
    mount(doc);
    place(doc.items[1].key);
    const next = stepPhrase(doc, doc.items[1].key, 1)!;
    emit('ArrowRight', ['Ctrl']);
    expect(state().cursor).toBe(next);
    emit('ArrowLeft', ['Ctrl']);
    expect(state().cursor).toBe(stepPhrase(doc, next, -1));
    place(doc.items[1].key);
    emit('ArrowDown');
    expect(state().cursor).toBe(next);
    emit('ArrowUp');
    expect(state().cursor).toBe(stepPhrase(doc, next, -1));
  });
});

describe('brackets-step-flags-enter-opens-the-card', () => {
  it('[ and ] step flagged words and open the card of the one landed on', () => {
    const doc = marksDoc();
    expect(flagged(doc).length).toBeGreaterThan(1);
    mount(doc);
    emit('BracketRight');
    const first = stepFlag(doc, null, 1)!;
    expect(state().cursor ?? state().sel?.head).toBeTruthy();
    expect(state().flag).not.toBeNull();
    expect(doc.items[doc.index.get(first)!].st).toBeDefined();
    const a = state().flag;
    emit('BracketRight');
    expect(state().flag).not.toBe(a);
    emit('BracketLeft');
    expect(state().flag).toBe(a);
  });

  it.each([
    ['after it', ['p-2', 'p-1']],
    ['before it', ['p-1', 'p-2']],
  ] as const)('selects one read of two said one after the other, the last line said again and another %s', (_, order) => {
    const doc = docOf(twoRetakes(order));
    mount(doc);
    const selected = order.map(() => {
      emit('BracketRight');
      const { sel, flag } = state();
      const words = doc.items.slice(doc.index.get(sel!.anchor), (doc.index.get(sel!.head) ?? 0) + 1);
      return [words.map((w) => w.text).join(' '), flag?.startsWith('dup:')];
    });
    expect(selected).toEqual(order.map((pid) => [LINES[pid], pid === 'p-2']));
  });

  it('Enter on a flagged word opens its card; on another word it asks the page to keep the take', () => {
    const doc = marksDoc();
    const keep = vi.fn();
    mount(doc, { keep });
    const flaggedItem = flagged(doc).find((i) => i.st !== 'extra')!;
    const plain = doc.items.find((i) => !flagged(doc).includes(i))!;
    place(plain.key);
    emit('Enter');
    expect(keep).toHaveBeenCalledTimes(1);
    expect(state().flag).toBeNull();
    place(flaggedItem.key);
    emit('Enter');
    expect(state().flag).toBe(flaggedItem.key);
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it('Escape closes the card, then clears the selection, and focus stays on the script text', () => {
    const doc = marksDoc();
    mount(doc);
    act(() => {
      page.dispatch({ type: 'select', anchor: doc.items[0].key, head: doc.items[2].key });
      page.dispatch({ type: 'openFlag', key: doc.items[1].key });
    });
    emit('Escape');
    expect(state().flag).toBeNull();
    expect(state().sel).not.toBeNull();
    emit('Escape');
    expect(state().sel).toBeNull();
    const script = document.createElement('div');
    script.setAttribute('data-script', '');
    script.tabIndex = 0;
    document.body.append(script);
    script.focus();
    emit('Escape', [], script);
    expect(document.activeElement).toBe(script);
    script.remove();
  });

  it('Escape on a control outside the script text leaves focus where it is', () => {
    mount(marksDoc());
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    emit('Escape', [], button);
    expect(document.activeElement).toBe(button);
    button.remove();
  });
});

describe('Escape-closes-the-drawer', () => {
  it('closes an open drawer once the card and the selection are done with, before anything else', () => {
    const doc = marksDoc();
    const closeDrawer = vi.fn(() => true);
    mount(doc, { closeDrawer });
    act(() => page.dispatch({ type: 'select', anchor: doc.items[0].key, head: doc.items[2].key }));
    emit('Escape');
    expect(state().sel).toBeNull();
    expect(closeDrawer).not.toHaveBeenCalled();
    emit('Escape');
    expect(closeDrawer).toHaveBeenCalledTimes(1);
  });

  it('keeps focus on the script text when the drawer is already shut', () => {
    const doc = marksDoc();
    mount(doc, { closeDrawer: () => false });
    const el = document.createElement('div');
    el.setAttribute('data-script', '');
    el.tabIndex = 0;
    document.body.append(el);
    el.focus();
    emit('Escape', [], el);
    expect(document.activeElement).toBe(el);
    el.remove();
  });
});

describe('a-control-that-owns-the-key-keeps-it', () => {
  it.each([
    ['input', () => document.createElement('input')],
    ['textarea', () => document.createElement('textarea')],
    ['slider', () => Object.assign(document.createElement('div'), { role: 'slider' })],
    ['tab', () => Object.assign(document.createElement('div'), { role: 'tab' })],
    ['combobox', () => Object.assign(document.createElement('div'), { role: 'combobox' })],
    ['menuitem', () => Object.assign(document.createElement('div'), { role: 'menuitem' })],
  ])('a %s keeps the arrows, the modified arrows and Shift+T', (_name, make) => {
    const doc = marksDoc();
    const takes = vi.fn();
    mount(doc, { takes });
    const el = make();
    el.setAttribute('role', (el as HTMLElement & { role?: string }).role ?? el.getAttribute('role') ?? '');
    if (!el.getAttribute('role')) el.removeAttribute('role');
    document.body.append(el);
    emit('ArrowRight', ['Shift'], el);
    emit('ArrowRight', ['Ctrl'], el);
    emit('KeyT', ['Shift'], el);
    expect(state().cursor).toBeNull();
    expect(state().sel).toBeNull();
    expect(takes).not.toHaveBeenCalled();
    el.remove();
  });

  it('a field or a button keeps the plain keys (the router) and the drawer keeps Delete', () => {
    const doc = marksDoc();
    const remove = vi.fn();
    const play = vi.fn();
    mount(doc, { remove, play });
    const input = document.createElement('input');
    const button = document.createElement('button');
    const drawer = document.createElement('div');
    drawer.id = 'drawer';
    const row = document.createElement('div');
    drawer.append(row);
    document.body.append(input, button, drawer);
    emit('ArrowRight', [], input);
    emit('Space', [], button);
    emit('Enter', [], button);
    emit('Delete', [], row);
    expect(state().cursor).toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    input.remove();
    button.remove();
    drawer.remove();
  });
});

describe('the-read-only-script-does-not-keep-the-keys', () => {
  // The script is `role="textbox" aria-readonly="true"` (a screen reader reads it as text); it holds no text to edit, so with focus on it the keys are the page's.
  const scriptBox = (readonly: boolean) => {
    const el = document.createElement('div');
    el.setAttribute('role', 'textbox');
    el.tabIndex = 0;
    if (readonly) el.setAttribute('aria-readonly', 'true');
    document.body.append(el);
    return el;
  };

  it('with focus on the script, the arrows, Shift+arrows, Delete and Space reach the page', () => {
    const doc = marksDoc();
    const remove = vi.fn();
    const play = vi.fn();
    mount(doc, { remove, play });
    const box = scriptBox(true);
    emit('ArrowRight', [], box);
    expect(state().cursor).not.toBeNull();
    emit('ArrowRight', ['Shift'], box);
    expect(state().sel).not.toBeNull();
    emit('Delete', [], box);
    emit('Space', [], box);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    box.remove();
  });

  it('a textbox that can be typed in keeps them', () => {
    const doc = marksDoc();
    const remove = vi.fn();
    mount(doc, { remove });
    const box = scriptBox(false);
    emit('ArrowRight', [], box);
    emit('ArrowRight', ['Shift'], box);
    emit('Delete', [], box);
    expect(state().cursor).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    box.remove();
  });
});

describe('keys-do-nothing-without-a-manuscript-or-in-a-dialog', () => {
  it('with no text no key is taken', () => {
    const remove = vi.fn();
    mount(emptyDoc(), { remove });
    expect(emit('ArrowRight')).toBe(false);
    expect(emit('Delete')).toBe(false);
    expect(emit('BracketRight')).toBe(false);
    expect(remove).not.toHaveBeenCalled();
    expect(state().cursor).toBeNull();
  });

  it('while a dialog is open the page scope is inactive, so Delete never cuts', () => {
    const remove = vi.fn();
    mount(marksDoc(), { remove }, (keys) => (
      <>
        {keys}
        <CommandScope kind="dialog">
          <span />
        </CommandScope>
      </>
    ));
    expect(emit('Delete')).toBe(false);
    expect(emit('ArrowRight')).toBe(false);
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('delete-mute-fx-takes-hide-strip-are-registered-not-implemented', () => {
  it('with no handler a key does nothing and is left to the browser', () => {
    mount(marksDoc());
    for (const [code, mods] of [
      ['Delete'],
      ['Backspace'],
      ['KeyM'],
      ['KeyF'],
      ['KeyT'],
      ['KeyT', ['Shift']],
      ['KeyH'],
      ['KeyS'],
      ['KeyC', ['Ctrl', 'Shift']],
      ['Space'],
      ['ArrowDown', ['Alt']],
    ] as [string, ModifierKey[]?][]) {
      expect(emit(code, mods ?? []), code).toBe(false);
    }
  });

  it('a supplied handler is called by its key', () => {
    const h = { play: vi.fn(), remove: vi.fn(), mute: vi.fn(), fx: vi.fn(), takes: vi.fn(), hideOthers: vi.fn(), strip: vi.fn(), drawer: vi.fn() };
    mount(marksDoc(), h);
    emit('Space');
    emit('Delete');
    emit('Backspace');
    emit('KeyM');
    emit('KeyF');
    emit('KeyT');
    emit('KeyT', ['Shift']);
    emit('KeyH');
    emit('KeyS');
    emit('KeyC', ['Ctrl', 'Shift']);
    expect(h.play).toHaveBeenCalledTimes(1);
    expect(h.remove).toHaveBeenCalledTimes(2);
    expect(h.mute).toHaveBeenCalledTimes(1);
    expect(h.fx).toHaveBeenCalledTimes(1);
    expect(h.takes.mock.calls).toEqual([[1], [-1]]);
    expect(h.hideOthers).toHaveBeenCalledTimes(1);
    expect(h.strip).toHaveBeenCalledTimes(1);
    expect(h.drawer).toHaveBeenCalledTimes(1);
  });
});

describe('chapter-step-and-jump-menu', () => {
  it('while mounted the jump menu lists the page commands with their keys; unmounted it lists none', () => {
    const chapterStep = vi.fn();
    const { unmount } = mount(marksDoc(), { chapterStep, play: vi.fn() });
    const listed = providedCommands(COMMAND_CATALOG);
    const byLabel = Object.fromEntries(listed.map((c) => [c.label, c]));
    expect(byLabel['Next chapter'].hint).toBe('Alt+↓');
    expect(byLabel['Previous chapter'].hint).toBe('Alt+↑');
    expect(byLabel['Play from the cursor or the selection'].hint).toBe('Space');
    expect(byLabel['Next flagged word'].hint).toBe(']');
    expect(listed.every((c) => c.group === 'Editing')).toBe(true);
    act(() => byLabel['Next chapter'].run());
    expect(chapterStep).toHaveBeenCalledWith(1);
    unmount();
    expect(providedCommands(COMMAND_CATALOG)).toEqual([]);
  });
});

describe('shift-f10-opens-the-word-menu', () => {
  it('sends a contextmenu event from the cursor word', () => {
    const doc = marksDoc();
    const word = document.createElement('span');
    word.dataset.k = doc.items[1].key;
    document.body.append(word);
    const seen = vi.fn();
    document.addEventListener('contextmenu', seen);
    mount(doc);
    emit('F10', ['Shift']);
    expect(seen).not.toHaveBeenCalled();
    place(doc.items[1].key);
    emit('F10', ['Shift']);
    expect(seen).toHaveBeenCalledTimes(1);
    expect((seen.mock.calls[0][0] as Event).target).toBe(word);
    document.removeEventListener('contextmenu', seen);
    word.remove();
  });
});

describe('the-range-command-says-why-it-is-off', () => {
  const entry = () => providedCommands(COMMAND_CATALOG).find((c) => c.label === 'Make a range of the selected words');

  it('with nothing selected, and with no waveform to draw on, it gives the reason and makes no range', () => {
    const toast = vi.spyOn(overlay, 'toast');
    mount(marksDoc());
    expect(entry()?.disabledReason).toBe('Select words in the script first.');
    const dock = document.body.appendChild(document.createElement('section'));
    dock.id = 'wavedock';
    dock.innerHTML = '<p data-ribbon-empty>No audio to draw. This chapter has no audio.</p>';
    act(() => page.dispatch({ type: 'select', anchor: marksDoc().items[0].key, head: marksDoc().items[1].key }));
    expect(entry()?.disabledReason).toBe('No audio to draw. This chapter has no audio.');
    act(() => entry()!.run());
    expect(toast).toHaveBeenCalledWith('No audio to draw. This chapter has no audio.');
    expect(state().span ?? null).toBeNull();
    dock.remove();
  });

  it('for selected words that are not heard', () => {
    const silent = marksDoc();
    const unheard = { ...silent, items: silent.items.map((i) => ({ ...i, t0: null, t1: null })) };
    mount(unheard);
    act(() => page.dispatch({ type: 'select', anchor: unheard.items[0].key, head: unheard.items[0].key }));
    expect(entry()?.disabledReason).toBe('The selected words have no audio.');
  });
});

describe('stepKey is what the word keys use', () => {
  it('a step past the end stays on the last word', () => {
    const doc = marksDoc();
    const last = doc.items[doc.items.length - 1].key;
    expect(stepKey(doc, last, 1)).toBe(last);
  });
});
