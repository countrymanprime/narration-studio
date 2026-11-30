// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClaimEvent } from './router';
import { createKeyboardSource } from './KeyboardSource';

// `takeKeys.ts` keeps when a toast's button was last pressed in module state: each test gets its own copy.
type TakeKeys = typeof import('./takeKeys');
let takeKeys: TakeKeys;

beforeEach(async () => {
  vi.resetModules();
  takeKeys = await import('./takeKeys');
});

afterEach(() => {
  document.body.innerHTML = '';
});

const mount = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.body;
};
const at = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;
const claim = (target: EventTarget | null, code = 'Enter', extra: Partial<ClaimEvent> = {}, running = false) =>
  takeKeys.takeKeyClaim({ target, code, repeat: false, timeStamp: 1000, ...extra }, () => running);

describe('takeKeyClaim: the take keys beat what has focus', () => {
  it.each([
    ['the page itself', '<main id="x" tabindex="-1"></main>'],
    ['a button', '<button id="x">Next chapter</button>'],
    ['the side panel toggle', '<button id="x" aria-label="Toggle the side panel">≡</button>'],
    ['a popover trigger', '<button id="x" aria-haspopup="dialog" aria-expanded="true">Record options</button>'],
    ['a radio', '<input id="x" type="radio" />'],
    ['a slider', '<input id="x" type="range" />'],
    ['a select', '<select id="x"><option>A</option></select>'],
    ['a checkbox', '<input id="x" type="checkbox" />'],
    ['a link', '<a id="x" href="#top">Skip</a>'],
    ['a menu item', '<div role="menu"><div id="x" role="menuitem" tabindex="-1">Roll again</div></div>'],
    ['an option of a list', '<div role="listbox"><div id="x" role="option">Alice</div></div>'],
    ['a button in an open popover', '<div role="dialog" data-popover-popup=""><button id="x">Pick</button></div>'],
    ['a button of the engine panel (the slide-over)', '<div role="dialog" data-slide-over=""><button id="x">Chapter sync</button></div>'],
    ['a toast button', '<div data-toast-region=""><button id="x">Retry</button></div>'],
  ])('takes Enter, NumpadEnter and Space on %s', (_name, html) => {
    mount(html);
    for (const code of ['Enter', 'NumpadEnter', 'Space']) expect(claim(at('#x'), code), code).toBe('take');
  });

  it.each(['Enter', 'NumpadEnter'])('takes %s in a search box and in a text field: it is never typed', (code) => {
    mount('<input id="x" type="search" /><textarea id="y"></textarea>');
    expect(claim(at('#x'), code)).toBe('take');
    expect(claim(at('#y'), code)).toBe('take');
  });

  it('leaves Space to a field that takes typed text, and any other gesture that would type', () => {
    mount('<input id="x" type="search" /><textarea id="y"></textarea><div id="z" contenteditable="true"></div>');
    for (const id of ['#x', '#y', '#z']) {
      expect(claim(at(id), 'Space'), id).toBeNull();
    }
    expect(claim(at('#x'), 'KeyA')).toBeNull();
  });

  it('takes Space in a field of a popup that is already leaving: the field is going', () => {
    mount('<div role="dialog" data-popover-popup="" data-ending-style=""><input id="x" type="search" /></div>');
    expect(claim(at('#x'), 'Space')).toBe('take');
  });

  it('takes Space on a field that does not take typed text (a number box is committed on blur, a slider and a select are not typed in)', () => {
    mount('<input id="x" type="number" /><input id="y" type="range" />');
    expect(claim(at('#x'), 'Space')).toBe('take');
    expect(claim(at('#y'), 'Space')).toBe('take');
  });
});

describe('takeKeyClaim: what keeps the key', () => {
  it.each([
    ['an alert dialog ("Stop recording?")', '<div role="alertdialog"><button id="x">Keep recording</button></div>'],
    ['a dialog that is not a popover or the slide-over (who is in it, the keys sheet, the jump menu)', '<div role="dialog"><button id="x">Save</button></div>'],
    ['a question opened over the engine panel', '<div role="dialog" data-slide-over=""></div><div role="dialog"><button id="x">Yes</button></div>'],
  ])('a question is answered with its keys: %s', (_name, html) => {
    mount(html);
    for (const code of ['Enter', 'NumpadEnter', 'Space']) expect(claim(at('#x'), code), code).toBeNull();
  });

  it('a question that has begun to close keeps nothing: the take key is the take again', () => {
    mount('<div role="alertdialog" data-ending-style=""><button id="x">Keep recording</button></div>');
    expect(claim(at('#x'))).toBe('take');
  });

  it('there is no gating: with nothing to start (a gated Booth, a start under way) the key is still the take, and the take says why', () => {
    mount('<button id="x">Record</button>');
    expect(claim(at('#x'), 'Space', {}, false)).toBe('take');
    expect(claim(at('#x'), 'Space', {}, true)).toBe('take');
  });
});

describe('takeKeyClaim: the same tap as a press on a toast button (#4094)', () => {
  const press = (selector: string): number => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    at(selector).dispatchEvent(click);
    return click.timeStamp;
  };

  let stopWatching: () => void;
  beforeEach(() => {
    mount('<div data-toast-region=""><button id="retry">Retry</button></div><button id="page">Next chapter</button>');
    stopWatching = takeKeys.watchToastPresses();
  });

  it('swallows a take key within a moment of a press on a toast button, wherever focus went, and starts nothing', () => {
    const pressedAt = press('#retry');
    for (const target of ['#page', '#retry']) {
      for (const code of ['Space', 'Enter', 'NumpadEnter']) {
        expect(claim(at(target), code, { timeStamp: pressedAt + 100 }), `${target} ${code}`).toBe('swallow');
      }
    }
  });

  it('takes a key a moment later: the swallow lasts 600 ms', () => {
    const pressedAt = press('#retry');
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 599 })).toBe('swallow');
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 601 })).toBe('take');
  });

  it('stops a take that runs, tap or not: a stop that never happens leaves the microphone recording', () => {
    const pressedAt = press('#retry');
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 100 }, true)).toBe('take');
  });

  it('never takes a MIDI or HID press for the tap that pressed a toast button: a device gesture has no time to compare', () => {
    press('#retry');
    expect(takeKeys.takeKeyClaim({ target: null, code: 'midi:note:60', repeat: false }, () => false)).toBe('take');
  });

  it('forgets the press and stops listening when the last take key goes; another that is still mounted keeps the watch', () => {
    const second = takeKeys.watchToastPresses();
    const pressedAt = press('#retry');
    stopWatching();
    // One watcher is left: the press is kept, and a later one is still noted.
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 10 })).toBe('swallow');
    second();
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 10 })).toBe('take');
    const after = press('#retry');
    expect(claim(at('#page'), 'Space', { timeStamp: after + 10 })).toBe('take');
  });

  it('swallows nothing before any toast button was pressed, and a press on another button does not count', () => {
    expect(claim(at('#page'), 'Space', { timeStamp: 10 })).toBe('take');
    const pressedAt = press('#page');
    expect(claim(at('#page'), 'Space', { timeStamp: pressedAt + 100 })).toBe('take');
  });
});

function Harness({ act, running = false, closing }: { act: () => void; running?: boolean; closing?: () => void }) {
  const key = takeKeys.useTakeKey(act, () => running, closing);
  return (
    <>
      <button type="button" onClick={key.run}>
        run
      </button>
      <button
        type="button"
        onClick={() => document.body.setAttribute('data-claim', String(key.claims({ target: null, code: 'Enter', repeat: false, timeStamp: 1 })))}
      >
        ask
      </button>
    </>
  );
}

describe('useTakeKey', () => {
  const escapes = () => {
    const seen: string[] = [];
    document.addEventListener(
      'keydown',
      (event) => event.code === 'Escape' && seen.push((event.target as HTMLElement).id || event.target?.constructor.name || ''),
    );
    return seen;
  };

  it('runs the take, and sends no Escape when nothing is open', () => {
    const act = vi.fn();
    const seen = escapes();
    const { getByText } = render(<Harness act={act} />);
    getByText('run').click();
    expect(act).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
  });

  it.each([
    ['a menu', '<div role="menu"><button id="item">Item</button></div>'],
    ['a popover', '<div role="dialog" data-popover-popup=""><button id="item">Pick</button></div>'],
    ['the engine panel', '<div role="dialog" data-slide-over=""><button id="item">Sync</button></div>'],
  ])('closes %s that is open, the way Escape does, and then runs the take', (_name, html) => {
    const order: string[] = [];
    const act = vi.fn(() => order.push('take'));
    const { getByText } = render(<Harness act={act} />);
    document.addEventListener('keydown', (event) => event.code === 'Escape' && order.push(`escape to ${(event.target as HTMLElement).id}`));
    const holder = document.createElement('div');
    holder.innerHTML = html;
    document.body.append(holder);
    (holder.querySelector('#item') as HTMLElement).focus();
    getByText('run').click();
    expect(order).toEqual(['escape to item', 'take']);
  });

  it.each([
    ['open', '<div role="menu"><button id="item">Item</button></div>', 1],
    ['absent', '', 0],
  ])('tells the page to take focus (before the Escape) when a popup is %s', (_name, html, calls) => {
    const order: string[] = [];
    const closing = vi.fn(() => order.push('closing'));
    const { getByText } = render(<Harness act={() => order.push('take')} closing={closing} />);
    document.addEventListener('keydown', (event) => event.code === 'Escape' && order.push('escape'));
    const holder = document.createElement('div');
    holder.innerHTML = html;
    document.body.append(holder);
    getByText('run').click();
    expect(closing).toHaveBeenCalledTimes(calls);
    expect(order).toEqual(calls ? ['closing', 'escape', 'take'] : ['take']);
  });

  // A focused icon in the engine panel has a note open (a tooltip is a popover), and the menu of a row of the panel is open: the first Escape closes that one layer, the panel is still there a frame later.
  it.each([
    ['a note an icon opened', '<div role="dialog" data-popover-popup="" id="note">Note</div>'],
    ['a row menu opened from the panel', '<div role="menu" id="rowmenu"><button id="menuitem">Rename</button></div>'],
  ])('sends another Escape while the engine panel is still open behind %s, and runs the take once', async (_name, top) => {
    const act = vi.fn();
    const { getByText } = render(<Harness act={act} />);
    const holder = document.createElement('div');
    holder.innerHTML = `<div role="dialog" data-slide-over="" id="panel"><button id="icon">i</button></div>${top}`;
    document.body.append(holder);
    (holder.querySelector('#icon') as HTMLElement).focus();
    // Each Escape closes the topmost layer, as the library's own handlers do.
    let escapes = 0;
    const closeTopmost = (event: KeyboardEvent) => {
      if (event.code !== 'Escape') return;
      escapes++;
      Array.from(document.querySelectorAll('[data-slide-over], [data-popover-popup], [role="menu"]')).at(-1)?.remove();
    };
    document.addEventListener('keydown', closeTopmost);
    getByText('run').click();
    expect(act).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.querySelector('#panel')).toBeNull());
    document.removeEventListener('keydown', closeTopmost);
    expect(escapes).toBe(2);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('does not send Escape to a popup that has already begun to close', () => {
    const act = vi.fn();
    const seen = escapes();
    const { getByText } = render(<Harness act={act} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu" data-ending-style=""><button id="item">Item</button></div>';
    document.body.append(holder);
    getByText('run').click();
    expect(seen).toEqual([]);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('asks the claim with the running state it was given', () => {
    const { getByText } = render(<Harness act={vi.fn()} running />);
    getByText('ask').click();
    expect(document.body.getAttribute('data-claim')).toBe('take');
  });
});

describe('a toast that consumes a key in the document capture phase does not keep the take key, whichever listener was registered first', () => {
  // The Toast's grace after a dismissal cancels a fresh Enter or Space from a document-capture listener (stopPropagation + preventDefault, not stopImmediatePropagation).
  const toastGrace = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  it.each([
    ['before', true],
    ['after', false],
  ])("the toast listener registered %s the router's early one: the take runs once and no control sees the key", (_name, toastFirst) => {
    mount('<button id="x">Next chapter</button>');
    const takes: string[] = [];
    const seenByControl = vi.fn();
    at('#x').addEventListener('keydown', seenByControl);
    if (toastFirst) document.addEventListener('keydown', toastGrace, true);
    const unsubscribe = createKeyboardSource().subscribe((gesture) => {
      if (!gesture.early) return;
      const answer = takeKeys.takeKeyClaim(
        { target: gesture.target, code: 'Enter', repeat: gesture.repeat ?? false, timeStamp: gesture.timeStamp ?? 0 },
        () => false,
      );
      if (answer === 'take') {
        gesture.stop?.();
        takes.push('take');
      }
    });
    if (!toastFirst) document.addEventListener('keydown', toastGrace, true);
    at('#x').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    unsubscribe();
    document.removeEventListener('keydown', toastGrace, true);
    expect(takes).toEqual(['take']);
    expect(seenByControl).not.toHaveBeenCalled();
  });
});
