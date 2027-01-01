// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PICK_HOLD_MAX_MS, PICK_HOLD_MS } from './pickHold';
import type { ClaimEvent } from './router';
import { STOP_GUARD_MS } from './stopGuard';
import { createKeyboardSource } from './KeyboardSource';

vi.mock('../api/uiLog', () => ({ logUi: vi.fn() }));

// Each test gets its own copy of the module.
type TakeKeys = typeof import('./takeKeys');
let takeKeys: TakeKeys;
// The copy `takeKeys` loaded, not this file's: each test gets its own.
let resetPickHold: () => void;

beforeEach(async () => {
  vi.resetModules();
  takeKeys = await import('./takeKeys');
  ({ resetPickHold } = await import('./pickHold'));
});

afterEach(() => {
  document.body.innerHTML = '';
});

const mount = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.body;
};
const at = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;
// `types`: whether the key would insert text, as the keyboard source says it (a letter and Space do; Enter, F8 and PageDown do not).
const types = (code: string) => code === 'Space' || /^(Key|Digit)/.test(code);
const claim = (target: EventTarget | null, code = 'Enter', extra: Partial<ClaimEvent> = {}) =>
  takeKeys.takeKeyClaim({ target, code, repeat: false, types: types(code), ...extra });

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

describe('takeKeyClaim: an open picker keeps Enter (#4339)', () => {
  const PICKERS = [
    ['a menu item', '<div role="menu"><div id="x" role="menuitem" tabindex="-1">Roll again</div></div>'],
    ['an option of a list', '<div role="listbox"><div id="x" role="option">Alice</div></div>'],
    ['a button in an open popover that holds a list', '<div role="dialog" data-popover-popup=""><input role="combobox" /><button id="x">Pick</button></div>'],
    ["a popover's search box", '<div role="dialog" data-popover-popup=""><input id="x" type="search" role="combobox" /></div>'],
    ['a list opened inside the engine panel', '<div role="dialog" data-slide-over=""><div role="listbox"><div id="x" role="option">A</div></div></div>'],
  ] as const;

  it.each(PICKERS)('leaves Enter and NumpadEnter to %s, so they choose', (_name, html) => {
    mount(html);
    for (const code of ['Enter', 'NumpadEnter']) expect(claim(at('#x'), code), code).toBeNull();
  });

  it.each(PICKERS)('swallows Enter from outside %s: it neither takes nor presses the control behind', (_name, html) => {
    mount(`<button id="behind">Next chapter</button>${html}`);
    for (const code of ['Enter', 'NumpadEnter']) expect(claim(at('#behind'), code), code).toBe('swallow');
  });

  it('keeps Space the take with a picker open', () => {
    mount('<div role="menu"><div id="x" role="menuitem" tabindex="-1">Roll again</div></div>');
    expect(claim(at('#x'), 'Space')).toBe('take');
  });

  it.each(['Enter', 'NumpadEnter'])('gives %s back to the take once the picker has begun to close', (code) => {
    mount('<div role="dialog" data-popover-popup="" data-ending-style=""><input role="combobox" /><button id="x">Pick</button></div>');
    expect(claim(at('#x'), code)).toBe('take');
  });

  it('swallows the second Enter of a double press once the pick has closed the picker, then gives Enter back (#4262)', () => {
    vi.useFakeTimers();
    mount('<div role="menu"><div id="x" role="menuitem" tabindex="-1">Chapter 2</div></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    mount('<main id="page" tabindex="-1"></main>');
    vi.advanceTimersByTime(PICK_HOLD_MS - 1);
    expect(claim(at('#page'), 'Enter')).toBe('swallow');
    expect(claim(at('#page'), 'NumpadEnter')).toBe('swallow');
    expect(claim(at('#page'), 'Space')).toBe('take');
    // Each swallowed press holds again: a burst is one.
    vi.advanceTimersByTime(PICK_HOLD_MS);
    expect(claim(at('#page'), 'Enter')).toBe('take');
    vi.useRealTimers();
  });

  it('holds nothing after an Enter that left the picker open', () => {
    vi.useFakeTimers();
    mount('<div role="dialog" data-popover-popup=""><input role="combobox" /><button id="x">Pick</button></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    vi.advanceTimersByTime(0);
    mount('<main id="page" tabindex="-1"></main>');
    expect(claim(at('#page'), 'Enter')).toBe('take');
    vi.useRealTimers();
  });

  it('holds through a burst, inside a dialog the pick opened too, and follows the monotonic clock', () => {
    vi.useFakeTimers();
    mount('<div role="listbox"><div id="x" role="option">Alice</div></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    mount('<div role="dialog"><button id="add">Add track</button></div>');
    for (let press = 0; press < 2; press++) {
      vi.advanceTimersByTime(PICK_HOLD_MS - 100);
      expect(claim(at('#add'), 'Enter'), String(press)).toBe('swallow');
    }
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(PICK_HOLD_MS);
    expect(claim(at('#add'), 'Enter')).toBeNull();
    vi.useRealTimers();
  });

  it('holds after an Enter that answered a dialog and closed it (the jump menu), and not after one that left it open', () => {
    vi.useFakeTimers();
    mount('<div role="dialog"><input id="x" type="search" /></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    vi.advanceTimersByTime(0);
    expect(claim(at('#x'), 'Enter')).toBeNull();
    mount('<main id="page" tabindex="-1"></main>');
    expect(claim(at('#page'), 'Enter')).toBe('swallow');
    vi.useRealTimers();
  });

  // #4524: a busy page handles a press late. The hold is between the two presses, on the time each key was pressed, not on when the page got to it.
  describe('a press the page handles late (#4524)', () => {
    /** Claims an Enter on `target` from a real keydown, `waited` ms after the key was pressed. */
    const pressed = (target: HTMLElement, pressedAt: number, waited: number, running = false) => {
      let answer: unknown;
      const listen = (event: Event) => {
        answer = takeKeys.takeKeyClaim({ target: event.target, code: 'Enter', repeat: false, types: false }, running);
      };
      document.addEventListener('keydown', listen, true);
      vi.setSystemTime(Date.now());
      vi.advanceTimersByTime(Math.max(0, pressedAt + waited - performance.now()));
      const event = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true });
      Object.defineProperty(event, 'timeStamp', { value: pressedAt });
      target.dispatchEvent(event);
      document.removeEventListener('keydown', listen, true);
      return answer;
    };
    const pick = () => {
      vi.useFakeTimers();
      mount('<div role="menu"><div id="x" role="menuitem" tabindex="-1">Chapter 2</div></div>');
      const first = performance.now();
      expect(pressed(at('#x'), first, 0)).toBeNull();
      mount('<main id="page" tabindex="-1"></main>');
      return first;
    };

    it.each([false, true])('ignores the second press of a double one, however late the page handles it (take running: %s)', (running) => {
      const first = pick();
      expect(pressed(at('#page'), first + 80, 700, running)).toBe('swallow');
      vi.useRealTimers();
    });

    /** Both wait for the page: the first Enter is handled 700 ms after its press, the second (600 ms after the first) straight after it. */
    const togetherAfterAStall = (running: boolean) => {
      vi.useFakeTimers();
      mount('<div role="menu"><div id="x" role="menuitem" tabindex="-1">Chapter 2</div></div>');
      const first = performance.now();
      expect(pressed(at('#x'), first, 700, running)).toBeNull();
      mount('<main id="page" tabindex="-1"></main>');
      return pressed(at('#page'), first + 600, 101, running);
    };

    it('stops a running take on a press made after the hold, though the page handles both presses together', () => {
      expect(togetherAfterAStall(true)).toBe('take');
      vi.useRealTimers();
    });

    it('with no take running, ignores a press the page handles just after the pick, however late it was pressed', () => {
      expect(togetherAfterAStall(false)).toBe('swallow');
      vi.useRealTimers();
    });

    it.each([false, true])('acts on a press made and handled after the hold (take running: %s)', (running) => {
      const first = pick();
      expect(pressed(at('#page'), first + 700, 0, running)).toBe('take');
      vi.useRealTimers();
    });
  });

  // #4536: with no take running, an Enter pressed before what was picked had been drawn never starts a take, however long the draw took.
  describe('a press made before the pick was drawn (#4536)', () => {
    const picked = () => {
      // Frames held back: nothing is drawn until the test says so.
      const frames: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
      mount('<div role="menu"><div id="x" role="menuitem" tabindex="-1">Chapter 2</div></div>');
      expect(claim(at('#x'), 'Enter')).toBeNull();
      mount('<main id="page" tabindex="-1"></main>');
      vi.advanceTimersByTime(PICK_HOLD_MS + 200);
      /** Draws one frame. */
      return () => frames.splice(0).forEach((run) => run(0));
    };
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    const pressNow = (running: boolean) => takeKeys.takeKeyClaim({ target: at('#page'), code: 'Enter', repeat: false, types: false }, running);

    it('holds it while no take runs, and lets the take stop one that does', () => {
      picked();
      expect(pressNow(false)).toBe('swallow');
      // A press apart from that one, the frames still not drawn.
      vi.advanceTimersByTime(PICK_HOLD_MS);
      expect(pressNow(true)).toBe('take');
    });

    it('acts on a press made once the pick is drawn, two frames after it', () => {
      const frame = picked();
      frame();
      // One frame is not enough: the first runs before what was picked is painted.
      vi.advanceTimersByTime(1);
      expect(pressNow(false)).toBe('swallow');
      frame();
      vi.advanceTimersByTime(PICK_HOLD_MS);
      expect(pressNow(false)).toBe('take');
    });

    it('does not stay held in a window that draws no frame', () => {
      picked();
      vi.advanceTimersByTime(PICK_HOLD_MAX_MS);
      expect(pressNow(false)).toBe('take');
    });
  });

  it('does not hold the answer to "Stop recording?": the take key stops the take at once (#4175)', () => {
    mount('<div role="dialog"><input id="x" type="search" /></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    mount('<div role="alertdialog" data-take-key="act"><div id="y" tabindex="-1">Stop recording?</div></div>');
    expect(claim(at('#y'), 'Enter')).toBe('take');
  });

  it('a burst of Enter is heard again after at most PICK_HOLD_MAX_MS, so a running take can be stopped', () => {
    vi.useFakeTimers();
    mount('<div role="listbox"><div id="x" role="option">Alice</div></div>');
    expect(claim(at('#x'), 'Enter')).toBeNull();
    mount('<main id="page" tabindex="-1"></main>');
    const answers = [300, 300, 300, 300].map((gap) => (vi.advanceTimersByTime(gap), claim(at('#page'), 'Enter')));
    expect(answers).toEqual(['swallow', 'swallow', 'swallow', 'take']);
    vi.useRealTimers();
  });

  it('tells the page when a press is ignored as the second of a double one, once per press that claims it', () => {
    vi.useFakeTimers();
    const held = vi.fn();
    let claims!: (event: ClaimEvent) => unknown;
    function Probe() {
      claims = takeKeys.useTakeKey(() => {}, undefined, undefined, undefined, held).claims;
      return null;
    }
    render(<Probe />);
    const press = (target: Element) => claims({ target, code: 'Enter', repeat: false });
    document.body.insertAdjacentHTML('beforeend', '<div role="listbox"><div id="x" role="option">Alice</div></div>');
    press(at('#x'));
    at('[role="listbox"]').remove();
    expect(held).not.toHaveBeenCalled();
    expect(press(document.body)).toBe('swallow');
    expect(held).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('a popover of settings is no picker: Enter is the take there', () => {
    mount('<div role="dialog" data-popover-popup=""><input type="radio" /><select id="x"><option>A</option></select></div>');
    for (const code of ['Enter', 'NumpadEnter']) expect(claim(at('#x'), code), code).toBe('take');
  });

  it('a tooltip is no picker', () => {
    mount('<button id="x">Record</button><div role="tooltip">Records the chapter</div>');
    expect(claim(at('#x'))).toBe('take');
  });
});

describe('takeKeyClaim: a field that takes typed text keeps only what would type', () => {
  it.each(['F8', 'PageDown', 'Enter', 'NumpadEnter', 'Tab'])(
    'a take key that types nothing (%s) is the take in a search field, a text area and an editable box',
    (code) => {
      mount('<input id="x" type="search" /><textarea id="y"></textarea><div id="z" contenteditable="true"></div>');
      for (const id of ['#x', '#y', '#z']) expect(claim(at(id), code), `${code} ${id}`).toBe('take');
    },
  );

  it('Space types a space in the field, and a take key rebound to a letter types too', () => {
    mount('<input id="x" type="search" />');
    expect(claim(at('#x'), 'Space')).toBeNull();
    expect(claim(at('#x'), 'KeyP')).toBeNull();
  });

  it('a key that types nothing is the take on a control that is not a field, a letter too', () => {
    mount('<button id="x">Next chapter</button>');
    expect(claim(at('#x'), 'KeyP')).toBe('take');
    expect(claim(at('#x'), 'F8')).toBe('take');
  });
});

describe('takeKeyClaim: what keeps the key', () => {
  it.each([
    ['an alert dialog ("Stop recording?")', '<div role="alertdialog"><button id="x">Keep recording</button></div>'],
    ['a dialog that is not a popover or the slide-over (who is in it, the keys sheet, the jump menu)', '<div role="dialog"><button id="x">Save</button></div>'],
    ['a question opened over the engine panel', '<div role="dialog" data-slide-over=""></div><div role="dialog"><button id="x">Yes</button></div>'],
  ])('a question is answered with its keys: %s', (_name, html) => {
    mount(html);
    for (const code of ['Enter', 'NumpadEnter', 'Space']) {
      expect(claim(at('#x'), code), code).toBeNull();
      // Apart from a double press: the dialog stayed, which lets the hold go on the next tick.
      resetPickHold();
    }
  });

  it.each([
    ['the shortcut sheet (information)', '<div role="dialog" data-take-key="close"><button id="x">Show all shortcuts</button></div>'],
    ['"Stop recording?" with a take running', '<div role="alertdialog" data-take-key="act"><button id="x">Stop</button></div>'],
  ])('the take key is the take over %s', (_name, html) => {
    mount(html);
    for (const code of ['Enter', 'NumpadEnter', 'Space']) expect(claim(at('#x'), code), code).toBe('take');
  });

  it('a question opened over the shortcut sheet keeps its keys', () => {
    mount('<div role="dialog" data-take-key="close"></div><div role="alertdialog"><button id="x">Keep recording</button></div>');
    for (const code of ['Enter', 'NumpadEnter', 'Space']) {
      expect(claim(at('#x'), code), code).toBeNull();
      // Apart from a double press: the dialog stayed, which lets the hold go on the next tick.
      resetPickHold();
    }
  });

  it('a question that has begun to close keeps nothing: the take key is the take again', () => {
    mount('<div role="alertdialog" data-ending-style=""><button id="x">Keep recording</button></div>');
    expect(claim(at('#x'))).toBe('take');
  });

  it('there is no gating: with nothing to start (a gated Booth, a start under way) the key is still the take, and the take says why', () => {
    mount('<button id="x">Record</button>');
    // The claim is not told whether a take runs or can start: it does not ask.
    expect(claim(at('#x'), 'Space')).toBe('take');
  });
});

describe('takeKeyClaim: a scrolling message text keeps Space, the key that scrolls it (#4063)', () => {
  it('leaves Space to the text of a message (`data-owns-keys`), and takes Enter, the numpad Enter and a key that is not Space there', () => {
    mount('<div data-toast-region=""><span id="text" data-owns-keys="" tabindex="0">Long</span><button id="retry">Retry</button></div>');
    expect(claim(at('#text'), 'Space')).toBeNull();
    expect(claim(at('#text'), 'Enter')).toBe('take');
    expect(claim(at('#text'), 'NumpadEnter')).toBe('take');
    // The message's buttons are not the text: Space on them is the take.
    expect(claim(at('#retry'), 'Space')).toBe('take');
  });
});

describe('takeKeyClaim: a toast button is no exception', () => {
  it.each(['Space', 'Enter', 'NumpadEnter'])(
    'takes %s right after a press on a toast button, wherever focus went: the take key does not press the button, so there is no double tap to guard',
    (code) => {
      mount('<div data-toast-region=""><button id="retry">Retry</button></div><button id="page">Next chapter</button>');
      at('#retry').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(claim(at('#page'), code)).toBe('take');
      expect(claim(at('#retry'), code)).toBe('take');
      expect(takeKeys.takeKeyClaim({ target: null, code: 'midi:note:60', repeat: false })).toBe('take');
    },
  );
});

function Harness({
  act,
  closing,
  inQuestion,
  onHeld,
  takeRunning,
}: {
  act: () => unknown;
  closing?: () => void | (() => void);
  inQuestion?: () => unknown;
  onHeld?: () => void;
  takeRunning?: () => boolean;
}) {
  const key = takeKeys.useTakeKey(act, closing, inQuestion, onHeld, undefined, takeRunning);
  return (
    <>
      <button type="button" onClick={key.run}>
        run
      </button>
      <button type="button" onClick={() => document.body.setAttribute('data-claim', String(key.claims({ target: null, code: 'Enter', repeat: false })))}>
        ask
      </button>
      {/* The router's two steps for a take key: the claim, then the command it runs at once, with the gesture the test names. */}
      <button
        type="button"
        onClick={() => {
          key.claims({
            target: document.activeElement,
            code: document.body.dataset.code ?? 'Enter',
            repeat: false,
            modified: document.body.dataset.modified === '1',
          });
          key.run();
        }}
      >
        press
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

  describe('with "Stop recording?" open (the one exception: a focused button does what it says)', () => {
    const question = () =>
      `<div role="alertdialog" data-take-key="act" tabindex="-1" id="panel"><button id="keep" data-stay-button>Keep recording</button><button id="stop">Stop and leave</button></div>`;
    const open = (html: string, focus: string) => {
      const holder = document.createElement('div');
      holder.innerHTML = html;
      document.body.append(holder);
      const pressed = vi.fn();
      holder.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => pressed(button.id)));
      (holder.querySelector(focus) as HTMLElement).focus();
      return pressed;
    };

    it('does nothing when the take has ended and the question is still up: no Escape, and no take started (#4770)', () => {
      const act = vi.fn();
      const seen = escapes();
      const { getByText } = render(<Harness act={act} takeRunning={() => false} />);
      open(question(), '#panel');
      getByText('run').click();
      expect(act).not.toHaveBeenCalled();
      expect(seen).toEqual([]);
    });

    it('stops the take with focus on the question itself (where it opens) or on nothing', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#panel');
      getByText('run').click();
      expect(act).toHaveBeenCalledTimes(1);
      expect(pressed).not.toHaveBeenCalled();
      (document.activeElement as HTMLElement).blur();
      getByText('run').click();
      expect(act).toHaveBeenCalledTimes(2);
    });

    // The router claims a gesture and runs the command at once; the Harness's `press` button does the same two steps for the named gesture.
    const take = (code: string, _run: HTMLElement, modified = false) => {
      document.body.dataset.code = code;
      document.body.dataset.modified = modified ? '1' : '0';
      (Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'press') as HTMLElement).click();
    };

    it.each(['Enter', 'NumpadEnter', 'Space'])('%s presses a focused Keep recording instead of stopping the take', (code) => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#keep');
      take(code, getByText('run'));
      expect(pressed.mock.calls).toEqual([['keep']]);
      expect(act).not.toHaveBeenCalled();
    });

    it('Enter presses a Stop and leave the narrator moved to', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#stop');
      take('Enter', getByText('run'));
      expect(pressed.mock.calls).toEqual([['stop']]);
      expect(act).not.toHaveBeenCalled();
    });

    it.each(['F8', 'KeyJ', 'PageDown', 'midi:note:60'])(
      "%s always stops the take, with Keep recording focused too: only Enter, the numpad's Enter and Space press a button",
      (code) => {
        const act = vi.fn();
        const { getByText } = render(<Harness act={act} />);
        const pressed = open(question(), '#keep');
        take(code, getByText('run'));
        expect(act).toHaveBeenCalledTimes(1);
        expect(pressed).not.toHaveBeenCalled();
      },
    );

    // B19: the claimed gesture keeps its modifiers, and only an unmodified Enter, the numpad's Enter or Space presses a button.
    it.each(['Enter', 'NumpadEnter', 'Space'])('%s with a modifier held is the take key, not a press of the focused button', (code) => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#stop');
      take(code, getByText('run'), true);
      expect(act).toHaveBeenCalledTimes(1);
      expect(pressed).not.toHaveBeenCalled();
    });

    it('a run with no claimed gesture stops the take: it is not a key press', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#keep');
      getByText('run').click();
      expect(act).toHaveBeenCalledTimes(1);
      expect(pressed).not.toHaveBeenCalled();
    });

    it('Stop and leave pressed by a take key starts no hold: the next take key acts', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#stop');
      take('Enter', getByText('run'));
      expect(pressed).toHaveBeenCalledTimes(1);
      take('F8', getByText('run'));
      expect(act).toHaveBeenCalledTimes(1);
    });

    it('the hold after Keep recording lasts KEEP_HOLD_MS, and a take key acts once it is over', () => {
      vi.useFakeTimers();
      try {
        const act = vi.fn();
        const { getByText } = render(<Harness act={act} />);
        open(question(), '#keep');
        take('Enter', getByText('run'));
        vi.advanceTimersByTime(takeKeys.KEEP_HOLD_MS - 1);
        take('F8', getByText('run'));
        expect(act).not.toHaveBeenCalled();
        vi.advanceTimersByTime(2);
        take('F8', getByText('run'));
        expect(act).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(['#keep', '#close'])(
      'the hold starts for every answer that leaves the take running (%s), and a second take key inside it does nothing',
      (focus) => {
        vi.useFakeTimers();
        try {
          const act = vi.fn();
          const { getByText } = render(<Harness act={act} />);
          open(
            `<div role="alertdialog" data-take-key="act" tabindex="-1" id="panel"><button id="close" data-dialog-close aria-label="Close">x</button><button id="keep" data-stay-button>Keep recording</button><button id="stop">Stop and leave</button></div>`,
            focus,
          );
          take('Enter', getByText('run'));
          vi.advanceTimersByTime(300);
          take('F8', getByText('run'));
          expect(act).not.toHaveBeenCalled();
          vi.advanceTimersByTime(takeKeys.KEEP_HOLD_MS);
          take('F8', getByText('run'));
          expect(act).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it.each(['#keep', '#close'])(
      'a take key inside the hold after %s is ignored out loud: onHeld is called at 300 and 900 ms, and not once the hold is over',
      (focus) => {
        vi.useFakeTimers();
        try {
          const act = vi.fn();
          const onHeld = vi.fn();
          const { getByText } = render(<Harness act={act} onHeld={onHeld} />);
          open(
            `<div role="alertdialog" data-take-key="act" tabindex="-1" id="panel"><button id="close" data-dialog-close aria-label="Close">x</button><button id="keep" data-stay-button>Keep recording</button></div>`,
            focus,
          );
          take('Enter', getByText('run'));
          expect(onHeld).not.toHaveBeenCalled();
          vi.advanceTimersByTime(300);
          take('F8', getByText('run'));
          vi.advanceTimersByTime(600);
          take('F8', getByText('run'));
          expect(onHeld).toHaveBeenCalledTimes(2);
          vi.advanceTimersByTime(takeKeys.KEEP_HOLD_MS);
          take('F8', getByText('run'));
          expect(onHeld).toHaveBeenCalledTimes(2);
          expect(act).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
      },
    );

    it('the answer that stops the take starts no hold', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      open(question(), '#stop');
      take('Enter', getByText('run'));
      document.getElementById('panel')?.remove();
      take('Enter', getByText('run'));
      expect(act).toHaveBeenCalledTimes(1);
    });

    it('a command with an in-question action runs that, not its own, while Stop recording? is open (the mode switch stops the take there)', () => {
      const act = vi.fn();
      const inQuestion = vi.fn();
      const { getByText } = render(<Harness act={act} inQuestion={inQuestion} />);
      open(question(), '#panel');
      take('Modified+Space', getByText('run'), true);
      expect(inQuestion).toHaveBeenCalledTimes(1);
      expect(act).not.toHaveBeenCalled();
    });

    it('with no question open the command runs its own action', () => {
      const act = vi.fn();
      const inQuestion = vi.fn();
      const { getByText } = render(<Harness act={act} inQuestion={inQuestion} />);
      take('Space', getByText('run'));
      expect(act).toHaveBeenCalledTimes(1);
      expect(inQuestion).not.toHaveBeenCalled();
    });

    it('the hold after Keep recording is one second, the length of the stop guard (#3633), not a number of its own', () => {
      expect(takeKeys.KEEP_HOLD_MS).toBe(1000);
      expect(takeKeys.KEEP_HOLD_MS).toBe(STOP_GUARD_MS);
    });

    it('holds every take key off for a second after Keep recording was chosen by one: a bounce does not stop the take it kept', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question(), '#keep');
      take('Enter', getByText('run'));
      take('Enter', getByText('run'));
      take('F8', getByText('run'));
      expect(pressed).toHaveBeenCalledTimes(1);
      expect(act).not.toHaveBeenCalled();
    });

    it('presses the button when focus is on something inside it', () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question().replace('Keep recording</button>', '<span id="inner" tabindex="-1">Keep recording</span></button>'), '#inner');
      take('Enter', getByText('run'));
      expect(pressed).toHaveBeenCalledWith('keep');
      expect(act).not.toHaveBeenCalled();
    });

    it("presses nothing inside the question's first moments (the hold)", () => {
      const act = vi.fn();
      const { getByText } = render(<Harness act={act} />);
      const pressed = open(question().replace('data-take-key="act"', 'data-take-key="act" data-enter-held=""'), '#keep');
      take('Enter', getByText('run'));
      expect(pressed).not.toHaveBeenCalled();
      expect(act).not.toHaveBeenCalled();
    });
  });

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
    const closing = vi.fn((): void => void order.push('closing'));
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

  it('notes a rejected take in the run log and leaves no unhandled rejection', async () => {
    const { logUi } = await import('../api/uiLog');
    const act = vi.fn(() => Promise.reject(new TypeError('the DAW went away')));
    const { getByText } = render(<Harness act={act} />);
    getByText('run').click();
    await waitFor(() => expect(logUi).toHaveBeenCalledWith('ui.take.fail', "A take key's action failed: TypeError."));
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('notes a take that throws at once the same way', async () => {
    const { logUi } = await import('../api/uiLog');
    const act = vi.fn(() => {
      throw new RangeError('nope');
    });
    const { getByText } = render(<Harness act={act} />);
    expect(() => getByText('run').click()).not.toThrow();
    expect(logUi).toHaveBeenCalledWith('ui.take.fail', "A take key's action failed: RangeError.");
  });

  it("a second close cancels the first one's follow-up Escapes", async () => {
    const { getByText } = render(<Harness act={vi.fn()} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu"><button id="item">Item</button></div>';
    document.body.append(holder);
    (holder.querySelector('#item') as HTMLElement).focus();
    let escapes = 0;
    const count = (event: KeyboardEvent) => event.code === 'Escape' && escapes++;
    document.addEventListener('keydown', count);
    getByText('run').click();
    getByText('run').click();
    await new Promise((resolve) => setTimeout(resolve, 400));
    document.removeEventListener('keydown', count);
    // The first press's Escape, then the second's and its three follow-ups (the menu never closes here): the first's follow-ups were cancelled.
    expect(escapes).toBe(5);
  });

  it('sends no more Escapes once the take key is unmounted', async () => {
    const act = vi.fn();
    const { getByText, unmount } = render(<Harness act={act} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu"><button id="item">Item</button></div>';
    document.body.append(holder);
    (holder.querySelector('#item') as HTMLElement).focus();
    let escapes = 0;
    const count = (event: KeyboardEvent) => event.code === 'Escape' && escapes++;
    document.addEventListener('keydown', count);
    getByText('run').click();
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 150));
    document.removeEventListener('keydown', count);
    expect(escapes).toBe(1);
  });

  it('takes back the closing marks when the popup is still open after the retries', async () => {
    const undo = vi.fn();
    const closing = vi.fn(() => undo);
    const { getByText } = render(<Harness act={vi.fn()} closing={closing} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu"><button id="item">Item</button></div>';
    document.body.append(holder);
    (holder.querySelector('#item') as HTMLElement).focus();
    getByText('run').click();
    // The menu never closes in this test: the retries run out and the marks go back.
    await waitFor(() => expect(undo).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });

  it('sends no more Escapes once a question has opened over the popup', async () => {
    const { getByText } = render(<Harness act={vi.fn()} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu"><button id="item">Item</button></div>';
    document.body.append(holder);
    (holder.querySelector('#item') as HTMLElement).focus();
    let escapes = 0;
    const count = (event: KeyboardEvent) => event.code === 'Escape' && escapes++;
    document.addEventListener('keydown', count);
    getByText('run').click();
    const question = document.createElement('div');
    question.setAttribute('role', 'alertdialog');
    document.body.append(question);
    await new Promise((resolve) => setTimeout(resolve, 400));
    document.removeEventListener('keydown', count);
    question.remove();
    // Only the first Escape went out: "Stop recording?" over the popup is answered, not closed.
    expect(escapes).toBe(1);
  });

  // The real marks, not a stand-in: a question opens over the popup the take key meant to close, the popup stays, and the hand-back it was promised is taken back.
  it('a question that comes over the popup takes back its mark: the popup keeps its own hand-back', async () => {
    const focusReturn = await import('../components/primitives/focusReturn');
    const { getByText } = render(<Harness act={vi.fn()} closing={() => focusReturn.pageTakesFocusFromClosingPopup()} />);
    const holder = document.createElement('div');
    holder.innerHTML = '<div role="menu" id="popup"><button id="item">Item</button></div>';
    document.body.append(holder);
    const popup = holder.querySelector('#popup') as HTMLElement;
    (holder.querySelector('#item') as HTMLElement).focus();
    getByText('run').click();
    expect(focusReturn.pageTookFocusFrom(popup)).toBe(true);
    const question = document.createElement('div');
    question.setAttribute('role', 'alertdialog');
    document.body.append(question);
    await waitFor(() => expect(focusReturn.pageTookFocusFrom(popup)).toBe(false), { timeout: 2000 });
    question.remove();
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

  it('asks the claim for a take key', () => {
    const { getByText } = render(<Harness act={vi.fn()} />);
    getByText('ask').click();
    expect(document.body.getAttribute('data-claim')).toBe('take');
  });
});

describe('takeKeyClaim: Enter presses a button of the engine panel the narrator moved to (#5145)', () => {
  const PANEL =
    '<div role="dialog" data-slide-over="" tabindex="-1"><span data-base-ui-focus-guard="" tabindex="0"></span><button id="x">Check again</button><button id="y">Close</button></div><button id="out">Behind</button>';
  /** The take keys mounted (they are what notes the press and the Tab), with the panel on the page. */
  const withPanel = () => {
    const view = render(<Harness act={vi.fn()} />);
    const panel = document.body.appendChild(document.createElement('div'));
    panel.innerHTML = PANEL;
    return view;
  };
  const click = (selector: string) => {
    at(selector).dispatchEvent(new Event('pointerdown', { bubbles: true }));
    at(selector).focus();
  };
  const tab = (...landsOn: string[]) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    for (const selector of landsOn) at(selector).focus();
  };

  it.each([
    ['clicked', () => click('#x')],
    ['tabbed to', () => tab('#x')],
    ['tabbed to round the end of the panel', () => tab('[data-base-ui-focus-guard]', '#x')],
  ])('leaves Enter and NumpadEnter to a button %s, and Space is still the take', async (_how, reach) => {
    withPanel();
    reach();
    expect(claim(at('#x'), 'Enter')).toBeNull();
    // The press has been handled and the panel is still there: nothing stays held.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(claim(at('#x'), 'NumpadEnter')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(claim(at('#x'), 'Space')).toBe('take');
  });

  it('takes Enter on a button that only has the focus, as the panel places it', () => {
    withPanel();
    at('#x').focus();
    expect(claim(at('#x'))).toBe('take');
    // A Tab that ended somewhere else does not count for the button focused later.
    tab('[data-slide-over]');
    at('#y').focus();
    expect(claim(at('#y'))).toBe('take');
  });

  it('takes Enter on a button outside the panel, clicked or not, and on one of a panel that is leaving', () => {
    withPanel();
    click('#out');
    expect(claim(at('#out'))).toBe('take');
    click('#x');
    at('[data-slide-over]').setAttribute('data-ending-style', '');
    expect(claim(at('#x'))).toBe('take');
  });

  it('presses once for a held Enter: its repeats reach nothing', () => {
    withPanel();
    click('#x');
    expect(claim(at('#x'), 'Enter', { repeat: true })).toBe('swallow');
  });

  it('holds the second Enter of a double press that closed the panel, so it starts no take', async () => {
    withPanel();
    click('#y');
    expect(claim(at('#y'))).toBeNull();
    at('[data-slide-over]').remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(claim(document.body)).toBe('swallow');
  });

  it('holds nothing after a press that left the panel open', async () => {
    withPanel();
    click('#x');
    expect(claim(at('#x'))).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(claim(document.body)).toBe('take');
  });

  it('notes nothing once no take key is mounted', () => {
    const view = withPanel();
    view.unmount();
    click('#x');
    expect(claim(at('#x'))).toBe('take');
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
      const answer = takeKeys.takeKeyClaim({ target: gesture.target, code: 'Enter', repeat: gesture.repeat ?? false });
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
