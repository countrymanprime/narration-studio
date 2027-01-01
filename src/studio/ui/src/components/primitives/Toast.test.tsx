// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { faLayerGroup } from '@fortawesome/free-solid-svg-icons';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { Dialog } from './Dialog';
import { tabInsideTrap } from './tabInsideTrap';
import { TOAST_GAP_REM, TOAST_HEIGHT_REM } from './toastPlacement';
import {
  ACTION_FOCUS_MS,
  focusToasts,
  focusPreviousToast,
  leaveToasts,
  useOneToast,
  pickShownToasts,
  retryAction,
  TOAST_ACTION_MS,
  TOAST_STACK_MAX,
  TOAST_ERROR_MS,
  TOAST_INFO_MS,
  TOAST_MAX_MS,
  ToastRegion,
  LINE_KEEP_MS,
  leaveToastsForward,
  WAITING_SAY_MS,
  setToastFocusKeys,
  toastLifetimeMs,
  type ToastMessage,
} from './Toast';

beforeEach(() => vi.useFakeTimers());
/** The pointer moves over a toast: a move on it, which is what holds it (the browser's enter, sent when a toast appears under a resting pointer, does not). */
function hoverOn(toast: Element): void {
  fireEvent.pointerMove(toast, { clientX: 5, clientY: 5 });
}
afterEach(() => {
  cleanup();
  // Nodes a test added to the page go here, so one failure cannot leave them to the next test.
  document.body.replaceChildren();
  vi.useRealTimers();
});

const info = (id: number, text = `Message ${id}`): ToastMessage => ({ id, text, tone: 'info' });

/**
 * Counts what a screen reader is given to read: every read-out line put into a live region from now on, by its text. Lines are the only thing the live regions take
 * (the drawn stack is outside them), so a toast read twice shows as a count of 2. Records are read when asked: a line that came and went since is found among the
 * removed nodes.
 */
function watchReadOut(): { count: (text: string) => number } {
  const lines = new Set<Element>();
  const linesIn = (node: Node) =>
    node instanceof Element ? (node.matches('[data-toast-announce]') ? [node] : [...node.querySelectorAll('[data-toast-announce]')]) : [];
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, { childList: true, subtree: true });
  return {
    count: (text) => {
      for (const record of observer.takeRecords())
        for (const node of [...record.addedNodes, ...record.removedNodes]) for (const line of linesIn(node)) lines.add(line);
      // A line still in the page counts only where a reader hears it: in a live region.
      return [...lines].filter(
        (line) => (!line.isConnected || line.closest('[aria-live="polite"], [aria-live="assertive"]')) && (line.textContent ?? '').startsWith(text),
      ).length;
    },
  };
}
const failure = (id: number, text = `Failure ${id}`): ToastMessage => ({ id, text, tone: 'error' });

describe('ToastRegion', () => {
  it('is drawn in <body>, outside the isolated #root, so it stacks above a dialog or slide-over raised from the page', () => {
    const { container } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const region = screen.getByText('Message 1').closest('[data-toast-region]') as HTMLElement;
    expect(region.parentElement).toBe(document.body);
    expect(container.contains(region)).toBe(false);
    expect(region.className).toContain('z-[var(--z-toast)]');
  });

  // #3416 item 39 (qa-breaker): a press on a toast's plain text over a dialog that ignores outside presses moved focus from the dialog's control to <body>.
  it('does not take focus from a modal when its plain text is pressed, and leaves its own buttons alone', () => {
    document.documentElement.setAttribute('data-modal-open', '');
    try {
      render(
        <ToastRegion messages={[{ id: 1, text: 'REAPER stopped recording', tone: 'info', action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />,
      );
      const text = createEvent.mouseDown(screen.getByText('REAPER stopped recording'), { cancelable: true, bubbles: true });
      fireEvent(screen.getByText('REAPER stopped recording'), text);
      expect(text.defaultPrevented).toBe(true);
      const button = createEvent.mouseDown(screen.getByRole('button', { name: 'Dismiss message' }), { cancelable: true, bubbles: true });
      fireEvent(screen.getByRole('button', { name: 'Dismiss message' }), button);
      expect(button.defaultPrevented).toBe(false);
    } finally {
      document.documentElement.removeAttribute('data-modal-open');
    }
  });

  it('leaves a press on its text alone when no modal is open', () => {
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const press = createEvent.mouseDown(screen.getByText('Message 1'), { cancelable: true, bubbles: true });
    fireEvent(screen.getByText('Message 1'), press);
    expect(press.defaultPrevented).toBe(false);
  });

  it('keeps two live regions mounted, so a message that arrives later is announced', () => {
    render(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
    expect(screen.getByRole('alert').getAttribute('aria-live')).toBe('assertive');
    // A new message is read on its own; without this, each one re-reads every message already showing.
    for (const region of [screen.getByRole('status'), screen.getByRole('alert')]) {
      expect(region.getAttribute('aria-atomic')).toBe('false');
      expect(region.getAttribute('aria-relevant')).toBe('additions');
    }
  });

  // Screen-reader walkthroughs of #4253 and the TypeScript review of f49600f8e (B-2): an error is read from the alert region and everything else from the status region,
  // each from a line of its own; the drawn toast stands outside both, in the stack, so drawing or moving it reads nothing.
  it('puts an error in the alert region and everything else in the status region, and draws both outside them', () => {
    const linesIn = (role: string) => [...screen.getByRole(role).querySelectorAll('[data-toast-announce]')].map((el) => el.textContent);
    const { rerender } = render(<ToastRegion messages={[failure(2, 'Could not save.')]} dismiss={vi.fn()} />);
    expect(linesIn('alert')).toEqual(['Could not save.']);
    expect(linesIn('status')).toEqual([]);
    const stack = document.querySelector('[data-toast-stack]')!;
    expect(stack.getAttribute('aria-live')).toBe('off');
    expect(
      within(stack as HTMLElement)
        .getByText('Could not save.')
        .closest('[data-tone="error"]'),
    ).not.toBeNull();
    expect(screen.getByRole('alert').querySelector('[data-tone]')).toBeNull();
    rerender(<ToastRegion messages={[info(1, 'Saved.')]} dismiss={vi.fn()} />);
    expect(linesIn('status')).toEqual(['Saved.']);
    expect(linesIn('alert')).toEqual([]);
    expect(screen.getByRole('status').querySelector('[data-tone]')).toBeNull();
  });

  it('dismisses an information message by itself after its time, and fades it first', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[info(7)]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 200));
    expect(dismiss).not.toHaveBeenCalled();
    expect(screen.getByText('Message 7').closest('[data-tone]')?.className).not.toContain('opacity-0');
    act(() => void vi.advanceTimersByTime(100));
    expect(screen.getByText('Message 7').closest('[data-tone]')?.className).toContain('opacity-0');
    act(() => void vi.advanceTimersByTime(100));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(7);
  });

  it('stays as long as its own duration when it has one', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[{ ...info(8), durationMs: 10_000 }]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS + 1000));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(10_000 - TOAST_INFO_MS - 1000));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(8);
  });

  it('keeps a toast whose button is the only route for TOAST_ACTION_MS (12 s), longer than every other action toast', () => {
    expect(TOAST_ACTION_MS).toBe(12_000);
    const dismiss = vi.fn();
    render(<ToastRegion messages={[{ ...info(9), action: { label: 'Show them', onAction: vi.fn() }, durationMs: TOAST_ACTION_MS }]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_ACTION_MS - 1000));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1000));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(9);
  });

  it('keeps an error longer than an information message, and dismisses it at its own limit (#3431)', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[failure(3)]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 2));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS - TOAST_INFO_MS * 2 - 1));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('holds an error while the pointer is on it or focus is in it, and gives it the full time again after', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[failure(4)]} dismiss={dismiss} />);
    const toast = screen.getByText('Failure 4').closest('[data-tone]') as HTMLElement;
    hoverOn(toast);
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS * 3));
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.pointerLeave(toast);
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS - 1));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(4);
  });

  // A toast under a pointer that rests on the control that raised it, or that shifts under it in a stack, is not held: the browser says the pointer entered, the narrator did not reach for it (#4063).
  it('does not hold an error the browser says the pointer entered, and holds it once the pointer moves on it', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[failure(7)]} dismiss={dismiss} />);
    const toast = screen.getByText('Failure 7').closest('[data-tone]') as HTMLElement;
    fireEvent.pointerEnter(toast, { clientX: 40, clientY: 50 });
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(7);
    dismiss.mockClear();
    render(<ToastRegion messages={[failure(8)]} dismiss={dismiss} />);
    const second = screen.getByText('Failure 8').closest('[data-tone]') as HTMLElement;
    fireEvent.pointerEnter(second, { clientX: 44, clientY: 50 });
    hoverOn(second);
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS * 2));
    expect(dismiss).not.toHaveBeenCalled();
  });

  it('draws Retry at least 24 px each way (target size)', () => {
    render(<ToastRegion messages={[{ ...failure(9), action: retryAction(vi.fn()) }]} dismiss={vi.fn()} />);
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry.className).toContain('min-h-6');
    expect(retry.className).toContain('min-w-6');
  });

  // A press of the mouse on a stack's Dismiss or Retry must not put focus on the next toast: focus there holds it (the timer waits on focus) with no ring, and it never expires (#4063, qa-breaker B1).
  it.each(['Dismiss message', 'Retry'])("a mouse press on %s with another toast waiting leaves the next toast's timer running", (name) => {
    const dismiss = vi.fn();
    const action = { label: 'Retry', onAction: vi.fn() };
    const older = { ...failure(1, 'Older'), action };
    const newer = { ...failure(2, 'Newer'), action };
    const { rerender } = render(<ToastRegion messages={[older, newer]} dismiss={dismiss} />);
    const button = within(screen.getByText('Older').closest('[data-tone]') as HTMLElement).getByRole('button', { name });
    button.focus();
    fireEvent.click(button, { detail: 1 });
    act(() => void vi.advanceTimersByTime(500));
    expect(dismiss).toHaveBeenCalledWith(1);
    // The next toast takes the slot with no focus on it, so nothing holds its clock.
    rerender(<ToastRegion messages={[newer]} dismiss={dismiss} />);
    expect(screen.getByText('Newer').closest('[data-tone]')!.contains(document.activeElement)).toBe(false);
    dismiss.mockClear();
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS));
    expect(dismiss).toHaveBeenCalledWith(2);
  });

  it('dismisses the message whose button was pressed', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[failure(1), failure(2)]} dismiss={dismiss} />);
    fireEvent.click(within(screen.getByText('Failure 1').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' }));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('shows an action button before the dismiss button, and pressing it runs the action and dismisses the toast', () => {
    const dismiss = vi.fn();
    const onAction = vi.fn();
    render(<ToastRegion messages={[{ ...info(1, 'Linked track “Ch. 11” to Chapter 11.'), action: { label: 'Undo', onAction } }]} dismiss={dismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('shows no action button when a message has none', () => {
    render(<ToastRegion messages={[info(1, 'Saved.')]} dismiss={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('starts a message over when it is replaced by one with a new id', () => {
    const dismiss = vi.fn();
    const { rerender } = render(<ToastRegion messages={[info(1, 'Same')]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 500));
    rerender(<ToastRegion messages={[info(3, 'Same')]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(600));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('leads an information message with its icon, and an error with its warning glyph only', () => {
    const { rerender } = render(<ToastRegion messages={[{ ...info(1, 'Linked.'), icon: faLayerGroup }]} dismiss={vi.fn()} />);
    expect(screen.getByText('Linked.').closest('[data-tone]')!.querySelector('svg[data-icon="layer-group"]')).not.toBeNull();
    rerender(<ToastRegion messages={[{ ...failure(2), icon: faLayerGroup }]} dismiss={vi.fn()} />);
    const error = screen.getByText('Failure 2').closest('[data-tone]')!;
    expect(error.querySelector('svg[data-icon="circle-exclamation"]')).not.toBeNull();
    expect(error.querySelector('svg[data-icon="layer-group"]')).toBeNull();
  });

  // The shell keeps no room for a toast (#4227): the region floats over the page, fixed to the window and moved by `useToastPlacement`, bottom-centre at the gutter before it is placed.
  it('floats over the page, bottom-centre, and publishes no room for itself on the root', () => {
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const region = screen.getByText('Message 1').closest('[data-toast-region]') as HTMLElement;
    expect(region.className).toContain('fixed');
    expect(region.className).toContain('[transform:translate(calc(50vw-50%),calc(-1*var(--page-gutter)))]');
    expect(region.className).not.toMatch(/\bright-/);
    for (const name of ['--toast-slot', '--toast-h', '--toast-bottom']) expect(document.documentElement.style.getPropertyValue(name)).toBe('');
    expect(document.documentElement.hasAttribute('data-modal-open')).toBe(false);
    const first = render(
      <Dialog dismissOnOutsidePress={false} title="Download model" actions={null}>
        <p>Body</p>
      </Dialog>,
    );
    const second = render(
      <Dialog dismissOnOutsidePress={false} title="Are you sure?" actions={null}>
        <p>Body</p>
      </Dialog>,
    );
    expect(document.documentElement.hasAttribute('data-modal-open')).toBe(true);
    second.unmount();
    expect(document.documentElement.hasAttribute('data-modal-open')).toBe(true);
    first.unmount();
    expect(document.documentElement.hasAttribute('data-modal-open')).toBe(false);
  });

  // XBO-13, R3SE2-4, R3PF-4: the dismiss X was a bare 17 x 20 glyph, and the error edge a border bent round the radius.
  it("draws the dismiss button as a 32 px square, and an error's edge as a strip inside the clipped box", () => {
    render(<ToastRegion messages={[failure(1)]} dismiss={vi.fn()} />);
    const toast = screen.getByText('Failure 1').closest('[data-tone]') as HTMLElement;
    expect(within(toast).getByRole('button', { name: 'Dismiss message' }).className).toContain('size-[var(--button-height-sm)]');
    expect(toast.className).not.toContain('border-l-4');
    expect(toast.className).toContain('overflow-hidden');
    expect(toast.querySelector('[data-toast-edge]')!.className).toContain('bg-[var(--danger)]');
  });
});

describe('a toast is two lines at most (#4063, #2793)', () => {
  const HUGE = 'x'.repeat(10_000);
  const textOf = (id: string) => screen.getByText(id, { exact: false }).closest('[data-toast-text]') as HTMLElement;

  it.each([
    ['one 10,000-letter word', HUGE],
    ['emoji and right-to-left text', 'שלום \u{1F3A4} '.repeat(2_000)],
  ])('wraps %s anywhere inside a toast of a fixed height, and leaves the buttons their room', (_name, text) => {
    render(<ToastRegion messages={[{ ...failure(1, text), action: { label: 'Retry', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    const el = document.querySelector('[data-toast-text]') as HTMLElement;
    expect(el.className).toContain('[overflow-wrap:anywhere]');
    expect(el.className).toContain('max-h-[2.5em]');
    expect(el.textContent).toBe(text);
    // The height placement counts with (`TOAST_HEIGHT_REM`), one constant for both (#4246).
    expect((el.closest('[data-tone]') as HTMLElement).style.height).toBe(`${TOAST_HEIGHT_REM}rem`);
    // The action and Dismiss are siblings of the scrolling text, so they never scroll away with it.
    expect(el.contains(screen.getByRole('button', { name: 'Retry' }))).toBe(false);
    expect(within(el.parentElement!).getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(within(el.parentElement!).getByRole('button', { name: 'Dismiss message' })).toBeTruthy();
  });

  it('puts the text in the tab order only while it overflows, so a short message adds no Tab stop', () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    const sizes = { scrollHeight: 10, clientHeight: 10 };
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => sizes.scrollHeight);
    const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => sizes.clientHeight);
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    expect(textOf('xxxx').getAttribute('tabindex')).toBeNull();
    // Plain text, not a scroller (a scroller is a tab stop in Chromium even when it overflows by a sub-pixel), but it keeps the keys that scroll it either way.
    expect(textOf('xxxx').className).toContain('overflow-hidden');
    expect(textOf('xxxx').className).not.toContain('overflow-y-auto');
    sizes.scrollHeight = 500;
    act(() => observers.forEach((cb) => cb()));
    expect(textOf('xxxx').getAttribute('tabindex')).toBe('0');
    // While it scrolls it keeps the keys that scroll it: a page shortcut (Space starts a recording in the Booth) never fires from it (src/input/targets.ts).
    expect(textOf('xxxx').hasAttribute('data-owns-keys')).toBe(true);
    expect(textOf('xxxx').className).toContain('overflow-y-auto');
    scrollHeight.mockRestore();
    clientHeight.mockRestore();
    vi.unstubAllGlobals();
  });

  it('leaves an ordinary short message out of the tab order', () => {
    render(<ToastRegion messages={[info(1, 'Entry saved.')]} dismiss={vi.fn()} />);
    expect(textOf('Entry saved.').getAttribute('tabindex')).toBeNull();
  });
});

describe('a toast text is measured without its scrollbar, and again when the fonts load (#4112)', () => {
  const HUGE = 'x'.repeat(10_000);
  const textOf = (id: string) => screen.getByText(id, { exact: false }).closest('[data-toast-text]') as HTMLElement;
  type Fonts = {
    addEventListener: (type: string, cb: () => void) => void;
    removeEventListener: (type: string, cb: () => void) => void;
    ready: Promise<unknown>;
  };
  const observers: Array<() => void> = [];
  const sizes = { scrollHeight: 500, clientHeight: 34 };
  /** What the box's inline overflow and gutter were at each read of its height: a read must see no scrollbar and no gutter, whatever the box shows between reads. */
  const seen: Array<{ overflowY: string; scrollbarGutter: string }> = [];
  const listeners: Array<() => void> = [];
  const removed: Array<() => void> = [];
  let resolveReady: () => void = () => {};

  beforeEach(() => {
    observers.length = 0;
    seen.length = 0;
    listeners.length = 0;
    removed.length = 0;
    sizes.scrollHeight = 500;
    sizes.clientHeight = 34;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    const fonts: Fonts = {
      addEventListener: (_type, cb) => listeners.push(cb),
      removeEventListener: (_type, cb) => removed.push(cb),
      ready: new Promise<void>((resolve) => (resolveReady = resolve)),
    };
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      seen.push({ overflowY: this.style.overflowY, scrollbarGutter: this.style.scrollbarGutter });
      return sizes.scrollHeight;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => sizes.clientHeight);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'fonts');
  });

  it('reads the overflow with the overflow and the scrollbar gutter off, and puts both back', () => {
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    expect(textOf('xxxx').getAttribute('tabindex')).toBe('0');
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((read) => read.overflowY === 'hidden' && read.scrollbarGutter === 'auto')).toBe(true);
    // Put back after the read, so the box still scrolls while it overflows and the stylesheet's gutter applies again.
    expect(textOf('xxxx').style.overflowY).toBe('');
    expect(textOf('xxxx').style.scrollbarGutter).toBe('');
    expect(textOf('xxxx').className).toContain('overflow-y-auto');
  });

  it("keeps the narrator's place in the text: the scroll position is put back after the read", () => {
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    const text = textOf('xxxx');
    text.scrollTop = 40;
    // The read clamps the position, as widening the box can in a browser; it is put back.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      this.scrollTop = 0;
      return sizes.scrollHeight;
    });
    act(() => listeners.forEach((cb) => cb()));
    expect(text.scrollTop).toBe(40);
  });

  it('measures again when the fonts have loaded: a box that scrolled in the fallback font stops scrolling', () => {
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    expect(textOf('xxxx').getAttribute('tabindex')).toBe('0');
    sizes.scrollHeight = 34;
    act(() => listeners.forEach((cb) => cb()));
    expect(textOf('xxxx').getAttribute('tabindex')).toBeNull();
    expect(textOf('xxxx').className).toContain('overflow-hidden');
  });

  it('measures again when the fonts are ready', async () => {
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    expect(textOf('xxxx').getAttribute('tabindex')).toBe('0');
    sizes.scrollHeight = 34;
    await act(async () => {
      resolveReady();
      await Promise.resolve();
    });
    expect(textOf('xxxx').getAttribute('tabindex')).toBeNull();
  });

  it("hands focus to the toast's Dismiss when the text that had it stops scrolling, and leaves it alone otherwise", () => {
    render(<ToastRegion messages={[{ ...info(1, HUGE), action: { label: 'Retry', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    const text = textOf('xxxx');
    expect(text.getAttribute('tabindex')).toBe('0');
    // Focus elsewhere (the page): the text stopping leaves it there.
    sizes.scrollHeight = 34;
    act(() => listeners.forEach((cb) => cb()));
    expect(document.activeElement).toBe(document.body);
    // Scrolls again and takes focus; a measure that still finds it scrolling leaves focus where it is.
    sizes.scrollHeight = 500;
    act(() => listeners.forEach((cb) => cb()));
    textOf('xxxx').focus();
    act(() => listeners.forEach((cb) => cb()));
    expect(document.activeElement).toBe(textOf('xxxx'));
    // It stops: focus goes to Dismiss, not to the action and not to the body.
    sizes.scrollHeight = 34;
    act(() => listeners.forEach((cb) => cb()));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
  });

  it('a focused text that stops scrolling hands no key to the action', async () => {
    const onAction = vi.fn();
    render(<ToastRegion messages={[{ ...info(1, HUGE), action: { label: 'Retry', onAction } }]} dismiss={vi.fn()} />);
    textOf('xxxx').focus();
    expect(document.activeElement).toBe(textOf('xxxx'));
    sizes.scrollHeight = 34;
    act(() => observers.forEach((cb) => cb()));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
    // The narrator's next fresh Space does not run the action they never chose.
    vi.useRealTimers();
    await userEvent.setup().keyboard(' ');
    expect(onAction).not.toHaveBeenCalled();
  });

  it('hands focus to Dismiss when the toast has no action', () => {
    render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    textOf('xxxx').focus();
    expect(document.activeElement).toBe(textOf('xxxx'));
    sizes.scrollHeight = 34;
    act(() => listeners.forEach((cb) => cb()));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
  });

  it('stops listening for the fonts when the toast goes, and a fonts-ready that comes after it measures nothing', async () => {
    const { unmount } = render(<ToastRegion messages={[info(1, HUGE)]} dismiss={vi.fn()} />);
    const reads = seen.length;
    unmount();
    // The same function that was added is the one removed.
    expect(removed.length).toBe(1);
    expect(listeners).toContain(removed[0]);
    await act(async () => {
      resolveReady();
      await Promise.resolve();
    });
    expect(seen.length).toBe(reads);
  });
});

describe('ToastRegion, action labels and focus (issue 2899)', () => {
  it('cuts a long action label to one line at a share of the toast, so Dismiss and the message keep their room', () => {
    render(
      <ToastRegion
        messages={[{ ...failure(1, 'Failed'), action: { label: `Retry ${'the whole export again '.repeat(10)}`, onAction: vi.fn() } }]}
        dismiss={vi.fn()}
      />,
    );
    const action = screen.getByRole('button', { name: /^Retry the whole/ });
    expect(action.className).toContain('max-w-[40%]');
    expect(action.className).toContain('flex-none');
    expect(action.className).toContain('truncate');
    // The whole label is the button's title.
    expect(action.getAttribute('title')).toMatch(/^Retry the whole export again/);
    expect(screen.getByRole('button', { name: 'Dismiss message' }).className).toContain('flex-none');
  });

  it('hands focus back to where it was when the focused toast is dismissed with the keyboard, and leaves it alone when a pointer dismissed a toast that had no focus', () => {
    const dismiss = vi.fn();
    render(
      <>
        <button>Origin</button>
        <ToastRegion messages={[failure(1)]} dismiss={dismiss} />
      </>,
    );
    const origin = screen.getByRole('button', { name: 'Origin' });
    const dismissButton = screen.getByRole('button', { name: 'Dismiss message' });
    origin.focus();
    act(() => dismissButton.focus());
    fireEvent.click(dismissButton);
    act(() => void vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenLastCalledWith(1);
    expect(document.activeElement).toBe(origin);
    // A click that did not have focus moves nothing.
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(dismissButton);
    act(() => void vi.advanceTimersByTime(1));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('ToastRegion under a hand or a key (issue 2956)', () => {
  it('holds the timer while the pointer is on the toast and starts the full time again when it leaves', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[info(1)]} dismiss={dismiss} />);
    const toast = screen.getByText('Message 1').closest('[data-tone]')!;
    hoverOn(toast);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 3));
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.pointerLeave(toast);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 1));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('holds the timer while focus is inside the toast, and not after it leaves', () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[{ ...info(1), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={dismiss} />);
    act(() => screen.getByRole('button', { name: 'Undo' }).focus());
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 3));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Undo' }).blur());
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('hands focus back to the control that had it before the toast, after Dismiss or the action', () => {
    const onAction = vi.fn();
    const opener = document.createElement('button');
    document.body.append(opener);
    for (const press of ['Dismiss message', 'Undo']) {
      const messages = [{ ...info(1), action: { label: 'Undo', onAction } }];
      const view = render(<ToastRegion messages={messages} dismiss={vi.fn()} />);
      opener.focus();
      const button = screen.getByRole('button', { name: press });
      fireEvent.focus(button, { relatedTarget: opener });
      button.focus();
      fireEvent.click(button);
      // The service takes the toast away, and focus with it.
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(opener);
      cleanup();
    }
    opener.remove();
  });

  it('leaves focus where the action put it', () => {
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    render(<ToastRegion messages={[{ ...info(1), action: { label: 'Open', onAction: () => elsewhere.focus() } }]} dismiss={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Open' });
    button.focus();
    fireEvent.click(button);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});

describe('a press leaves no hand-back behind once its region is gone, and leaves focus that moved (#4103)', () => {
  const withUndo = (id: number): ToastMessage => ({ ...info(id), action: { label: 'Undo', onAction: vi.fn() } });
  /** Presses a toast button from the keyboard (`detail` 0) with `origin` the control that had focus before it. */
  const press = (button: HTMLElement, origin: HTMLElement, held: string | null = null) => {
    origin.focus();
    fireEvent.focus(button, { relatedTarget: origin });
    button.focus();
    if (held) fireEvent.keyDown(button, { key: held, code: held });
    fireEvent.click(button, { detail: 0 });
  };

  it('does not move focus after its region is gone: a press leaves no timer for the next page to meet', () => {
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.click(undo, { detail: 0 });
    view.unmount();
    render(<ToastRegion messages={[info(99)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
  });

  it('a hand-back already waiting out ACTION_FOCUS_MS is cancelled when the region goes', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Undo' }), origin);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS - 10));
    view.unmount();
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(document.body);
    origin.remove();
  });

  it('a hand-back waiting for a held key is cancelled when the region goes: that key coming up later schedules nothing', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Undo' }), origin, 'Enter');
    view.unmount();
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    origin.remove();
  });

  it('the fallback for a toast removed with focus inside it goes with the region', () => {
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    screen.getByRole('button', { name: 'Undo' }).focus();
    view.unmount();
    render(<ToastRegion messages={[info(99)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(document.body);
  });

  it('a toast replaced inside its own region still hands focus on', () => {
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    screen.getByRole('button', { name: 'Undo' }).focus();
    view.rerender(<ToastRegion messages={[{ ...withUndo(2), replaces: 1 }]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
  });

  it("another region going does not cancel this one's hand-back", () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const other = render(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Undo' }), origin);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    other.unmount();
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
    origin.remove();
  });

  it('under StrictMode (a development remount) the hand-back still runs', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(
      <StrictMode>
        <ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />
      </StrictMode>,
    );
    press(screen.getByRole('button', { name: 'Undo' }), origin);
    view.rerender(
      <StrictMode>
        <ToastRegion messages={[]} dismiss={vi.fn()} />
      </StrictMode>,
    );
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
    origin.remove();
  });

  const pressers: { name: string; messages: () => ToastMessage[]; button: string }[] = [
    { name: 'Dismiss', messages: () => [info(1)], button: 'Dismiss message' },
    { name: 'Undo', messages: () => [withUndo(1)], button: 'Undo' },
  ];
  for (const presser of pressers) {
    it(`${presser.name}: focus that went to a field after the press, even if let go again, is theirs: nothing is handed back`, () => {
      const origin = document.createElement('button');
      const field = document.createElement('input');
      document.body.append(origin, field);
      const view = render(<ToastRegion messages={presser.messages()} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: presser.button }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      field.focus();
      field.blur();
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
      expect(document.activeElement).toBe(document.body);
      origin.remove();
      field.remove();
    });

    it(`${presser.name}: with nothing else touched, focus is handed back to the origin`, () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={presser.messages()} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: presser.button }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(origin);
      origin.remove();
    });
  }

  it('a held Dismiss: a dialog opened before the key comes up keeps focus', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin, 'Enter');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const input = document.createElement('input');
    dialog.append(input);
    document.body.append(dialog);
    input.focus();
    fireEvent.keyUp(input, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(input);
    dialog.remove();
    origin.remove();
  });

  it('origin gone while a dialog is open: the hand-back stays out of <main> behind the dialog', () => {
    const origin = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(origin, main, dialog);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    // The control that had focus before the toast is gone (its page changed) while a dialog is open: <main> is behind the dialog.
    origin.remove();
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
  });

  it('a dialog that is closing does not block the hand-back: focus goes to <main>', () => {
    const origin = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-ending-style', '');
    document.body.append(origin, main, dialog);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    origin.remove();
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(main);
  });

  /** Focus on a toast's button with `origin` the control that had it before, without pressing it. */
  const focusToast = (button: HTMLElement, origin: HTMLElement) => {
    origin.focus();
    fireEvent.focus(button, { relatedTarget: origin });
    button.focus();
  };

  it('a focused toast removed without a press, its origin gone and a dialog open: focus stays out of <main> behind the dialog', () => {
    const origin = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(origin, main, dialog);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    focusToast(screen.getByRole('button', { name: 'Undo' }), origin);
    origin.remove();
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    main.remove();
    dialog.remove();
  });

  it("a focused toast removed without a press while a dialog is open: the next toast's Dismiss still takes focus", () => {
    const origin = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(origin, main, dialog);
    const view = render(<ToastRegion messages={[withUndo(1), info(2)]} dismiss={vi.fn()} />);
    focusToast(screen.getByRole('button', { name: 'Undo' }), origin);
    origin.remove();
    // The first toast goes with focus inside it; the toast that takes the slot has no Undo, only its Dismiss.
    view.rerender(<ToastRegion messages={[info(2)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
    main.remove();
    dialog.remove();
  });

  it('a focused toast removed without a press, its origin inside an open dialog: focus goes back into the dialog', () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const field = document.createElement('input');
    dialog.append(field);
    document.body.append(main, dialog);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    focusToast(screen.getByRole('button', { name: 'Undo' }), field);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(field);
    main.remove();
    dialog.remove();
  });

  it('origin disabled: falls back to <main>, not <body>', () => {
    const origin = document.createElement('button');
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    document.body.append(origin, main);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    origin.disabled = true;
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(main);
  });

  it('the focusin watch is removed once the hand-back has run, and when the region goes first', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const count = (spy: typeof added) => spy.mock.calls.filter(([type]) => type === 'focusin').length;
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(count(added)).toBeGreaterThan(0);
    expect(count(removed)).toBe(count(added));
    view.unmount();
    const second = render(<ToastRegion messages={[info(2)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    second.unmount();
    expect(count(removed)).toBe(count(added));
    added.mockRestore();
    removed.mockRestore();
    origin.remove();
  });
});

describe('a key held on a toast button: its own repeats, and only its, press nothing until it comes up (#4125)', () => {
  const withUndo = (id: number): ToastMessage => ({ ...info(id), action: { label: 'Undo', onAction: vi.fn() } });
  /** Presses a toast button from the keyboard: `held` goes down (a real key event always carries its `code`), then the click it makes (`detail` 0), with `origin` the control that had focus before the toast. */
  const press = (button: HTMLElement, origin: HTMLElement, held = 'Enter') => {
    origin.focus();
    fireEvent.focus(button, { relatedTarget: origin });
    button.focus();
    fireEvent.keyDown(button, { key: held, code: held });
    fireEvent.click(button, { detail: 0 });
  };
  /** A key repeat on `target`: whether the page would see it (false when a listener cancelled it). */
  const repeatReaches = (target: HTMLElement, key: string, code = key) => {
    const event = createEvent.keyDown(target, { key, code, repeat: true });
    fireEvent(target, event);
    return !event.defaultPrevented;
  };
  afterEach(() => Reflect.deleteProperty(document, 'visibilityState'));

  it("a different key coming up does not end the wait: only the held key's own keyup does", () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyUp(document.body, { key: 'k', code: 'KeyK' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  describe("a dismissal's grace: a fresh Enter or Space just after focus is handed back is consumed (#4125 B4)", () => {
    /** Dismisses the toast from the keyboard and lets its key come up: focus is handed back to `origin` at once. */
    const dismissed = () => {
      const origin = document.createElement('button');
      const pressed = vi.fn();
      origin.addEventListener('click', pressed);
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      return { origin, pressed };
    };
    /** A fresh key press on `target`: whether it still does something, that is whether it was neither cancelled (the button would not be clicked) nor stopped (nothing below the document sees it). */
    const reaches = (target: HTMLElement, key: string, code: string) => {
      const event = createEvent.keyDown(target, { key, code });
      fireEvent(target, event);
      return !event.defaultPrevented && !event.cancelBubble;
    };

    it.each([
      ['Enter', 'Enter'],
      ['Enter', 'NumpadEnter'],
      [' ', 'Space'],
    ])('a fresh %s (%s) on the control focus went back to reaches neither it nor the page', (key, code) => {
      const { origin } = dismissed();
      expect(document.activeElement).toBe(origin);
      expect(reaches(origin, key, code)).toBe(false);
    });

    // What this pins: a React handler above the control (the router's own `onKeyDown`s are the same kind) is not called. `stopPropagation` on the document in the capture phase stops nothing else on the document (only
    // `stopImmediatePropagation` would): a document-capture listener registered at mount runs first, as the router's early listener does (the take key beats a toast's grace; `takeKeys.test.tsx` runs both registration orders, and a key within 600 ms of a toast press is swallowed, #4094).
    it('an Enter or Space pressed during the grace is not seen by a React handler above the control', () => {
      const handler = vi.fn();
      const view = render(
        <div onKeyDown={handler}>
          <button>Origin</button>
          <ToastRegion messages={[info(1)]} dismiss={vi.fn()} />
        </div>,
      );
      const origin = screen.getByRole('button', { name: 'Origin' });
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      handler.mockClear();
      view.rerender(
        <div onKeyDown={handler}>
          <button>Origin</button>
          <ToastRegion messages={[]} dismiss={vi.fn()} />
        </div>,
      );
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(origin);
      fireEvent.keyDown(origin, { key: 'Enter', code: 'Enter' });
      fireEvent.keyDown(origin, { key: ' ', code: 'Space' });
      expect(handler).not.toHaveBeenCalled();
      // Another key is the page's own.
      fireEvent.keyDown(origin, { key: 'k', code: 'KeyK' });
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('the grace begins with the dismissal: a fresh Enter or Space while the dismissing key is down, or before focus is handed back, is consumed', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      // Overlapping keys: Enter is still down and Space goes down.
      expect(reaches(document.body, ' ', 'Space')).toBe(false);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      // Enter is up, the hand-back's timer has not run: a fresh Enter is still consumed.
      expect(document.activeElement).not.toBe(origin);
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
      // The hand-back waits for the consumed keys as it does for any held key, then goes ahead.
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(document.body);
      fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(origin);
      expect(reaches(origin, 'Enter', 'Enter')).toBe(false);
    });

    it('a consumed key is held: its repeats are cancelled until its keyup, and the keyup lets it go', () => {
      dismissed();
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
      const repeat = createEvent.keyDown(document.body, { key: 'Enter', code: 'Enter', repeat: true });
      fireEvent(document.body, repeat);
      expect(repeat.defaultPrevented).toBe(true);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      // A repeat with no key held is the page's.
      const later = createEvent.keyDown(document.body, { key: 'Enter', code: 'Enter', repeat: true });
      fireEvent(document.body, later);
      expect(later.defaultPrevented).toBe(false);
    });

    it('a dismissing key that repeats and then goes quiet is let go by a pointer press, so the hand-back goes ahead', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
      press(within(screen.getByText('Message 1').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' }), origin);
      for (let i = 0; i < 5; i++) {
        act(() => void vi.advanceTimersByTime(50));
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Enter', code: 'Enter', repeat: true });
      }
      view.rerender(<ToastRegion messages={[info(2)]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(2_000));
      // A keyboard dismissal hands focus to the toast that took the place of the one dismissed (keyboard walkthrough of #4253), once the key is let go.
      const next = screen.getByRole('button', { name: 'Dismiss message' });
      expect(document.activeElement).not.toBe(next);
      fireEvent.pointerDown(next);
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(next);
    });

    it("a chord is the page's own (Ctrl+Enter, Alt+Enter, Meta+Space); Shift+Enter and Shift+Space are consumed; a composition is not consumed", () => {
      const { origin } = dismissed();
      const sees = (init: object) => {
        const event = createEvent.keyDown(origin, init);
        fireEvent(origin, event);
        return !event.defaultPrevented;
      };
      expect(sees({ key: 'Enter', code: 'Enter', ctrlKey: true })).toBe(true);
      expect(sees({ key: 'Enter', code: 'Enter', altKey: true })).toBe(true);
      expect(sees({ key: ' ', code: 'Space', metaKey: true })).toBe(true);
      expect(sees({ key: 'Enter', code: 'Enter', isComposing: true })).toBe(true);
      expect(sees({ key: 'Enter', code: 'Enter', shiftKey: true })).toBe(false);
      expect(sees({ key: ' ', code: 'Space', shiftKey: true })).toBe(false);
    });

    it('a Space typed into a text field is its own space, while Enter in it is consumed (the boundary the PR states)', () => {
      const field = document.createElement('input');
      document.body.append(field);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), field);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(field);
      expect(reaches(field, ' ', 'Space')).toBe(true);
      expect(reaches(field, 'Enter', 'Enter')).toBe(false);
    });

    it('a keyup inside the window does not end it: a key pressed, released and pressed again is consumed both times', () => {
      dismissed();
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(50));
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
    });

    it('a dismissing key whose keyup never comes does not consume keys for ever: the grace ends 700 ms after the dismissal and a fresh press of the held code is a lost keyup', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(699));
      expect(reaches(document.body, ' ', 'Space')).toBe(false);
      act(() => void vi.advanceTimersByTime(2));
      // No keyup came: Space is the page's own again, and so is a fresh Enter, which lets the lost one go.
      for (let i = 0; i < 5; i++) expect(reaches(document.body, ' ', 'Space')).toBe(true);
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(true);
    });

    it('a fresh press of the dismissing key whose keyup was lost, inside the window, is consumed, and the hand-back waits for the new press as it does for any held key', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(document.body);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(origin);
    });

    it('the keydown listener is removed once the grace is over, and not before', () => {
      const removed = vi.spyOn(document, 'removeEventListener');
      const keydownRemovals = () => removed.mock.calls.filter(([type]) => type === 'keydown').length;
      dismissed();
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS - 5));
      expect(keydownRemovals()).toBe(0);
      act(() => void vi.advanceTimersByTime(5));
      expect(keydownRemovals()).toBeGreaterThan(0);
      removed.mockRestore();
    });

    it('a dismissal with nothing to hand focus to has no grace', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      origin.remove();
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(document.body);
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(true);
    });

    it('the region going away ends the grace', () => {
      const { origin } = dismissed();
      expect(origin).toBe(document.activeElement);
      cleanup();
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(true);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    });

    it('a fresh Enter on <body> is consumed too, and another key is not', () => {
      dismissed();
      expect(reaches(document.body, 'Enter', 'Enter')).toBe(false);
      expect(reaches(document.body, 'Tab', 'Tab')).toBe(true);
    });

    it('the grace ends after ACTION_FOCUS_MS: a deliberate press then reaches the control', () => {
      const { origin } = dismissed();
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS - 2));
      expect(reaches(origin, 'Enter', 'Enter')).toBe(false);
      act(() => void vi.advanceTimersByTime(2));
      expect(reaches(origin, 'Enter', 'Enter')).toBe(true);
    });

    it('an action (Undo) has no grace: its own hand-back wait covers a key pressed meanwhile', () => {
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Undo' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(origin);
      expect(reaches(origin, 'Enter', 'Enter')).toBe(true);
    });

    it('a dismissal whose focus a field took ends the grace at once, so Enter in that field is its own', () => {
      const field = document.createElement('input');
      document.body.append(field);
      const origin = document.createElement('button');
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      field.focus();
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(1));
      expect(document.activeElement).toBe(field);
      expect(reaches(field, 'Enter', 'Enter')).toBe(true);
    });
  });

  it("a held key swallows only its own repeats: another key's, a Backspace held in a field, are the field's own even while the held key's keyup is lost", () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(field, 'Backspace')).toBe(true);
    expect(repeatReaches(field, 'Enter')).toBe(false);
  });

  it("two keys held: the first coming up does not stop swallowing the second's repeats, and the last coming up does", () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    fireEvent.keyUp(undo, { key: ' ', code: 'Space' });
    expect(repeatReaches(field, 'Enter')).toBe(false);
    fireEvent.keyUp(undo, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(field, 'Enter')).toBe(true);
  });

  it('another key pressed on the button while the activating key is held (a Shift) is not what the hand-back waits for: the activating key coming up ends the wait', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    origin.focus();
    fireEvent.focus(dismiss, { relatedTarget: origin });
    dismiss.focus();
    fireEvent.keyDown(dismiss, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(dismiss, { key: 'Shift', code: 'ShiftLeft' });
    fireEvent.click(dismiss, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    // Shift is still down, and focus is handed back anyway; Shift's own repeats stay cancelled until it comes up.
    expect(document.activeElement).toBe(origin);
    expect(repeatReaches(origin, 'Shift', 'ShiftLeft')).toBe(false);
  });

  it('a key is told apart by its `code`: its `key` changing mid-hold (Shift pressed, k becomes K) leaves its repeats cancelled and its keyup ending its hold', () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'k', code: 'KeyK' });
    expect(repeatReaches(field, 'K', 'KeyK')).toBe(false);
    fireEvent.keyUp(undo, { key: 'K', code: 'KeyK' });
    expect(repeatReaches(field, 'K', 'KeyK')).toBe(true);
  });

  it('Space activates on its keyup: a press whose key has already come up hands focus back without waiting for it again', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    fireEvent.keyUp(undo, { key: ' ', code: 'Space' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a key with no `code` (a synthetic event) is told apart by its `key`: another codeless key coming up does not end the wait', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyUp(document.body, { key: 'k' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyUp(document.body, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it("the held key's repeat goes no further than the document: the page's own handler never sees it, another key's repeat it does", () => {
    const seen = vi.fn();
    render(
      <>
        <input aria-label="Field" onKeyDown={seen} />
        <ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />
      </>,
    );
    const field = screen.getByRole('textbox', { name: 'Field' });
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    repeatReaches(field, 'Enter');
    expect(seen).not.toHaveBeenCalled();
    repeatReaches(field, 'Backspace');
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('the page becoming visible again does not end the wait: only becoming hidden does', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    fireEvent(document, new Event('visibilitychange'));
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a blur on an element (a field losing focus) is not the window losing focus: it does not end the wait', () => {
    const origin = document.createElement('button');
    const field = document.createElement('input');
    document.body.append(origin, field);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.blur(field);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('every listener a hold adds is removed with it: the window blur and the visibility change as much as the keys, hold after hold', () => {
    const win = { added: vi.spyOn(window, 'addEventListener'), removed: vi.spyOn(window, 'removeEventListener') };
    const doc = { added: vi.spyOn(document, 'addEventListener'), removed: vi.spyOn(document, 'removeEventListener') };
    const count = (spy: typeof win.added, type: string) => spy.mock.calls.filter(([name]) => name === type).length;
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    for (let hold = 0; hold < 3; hold += 1) {
      fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
      fireEvent.keyUp(undo, { key: 'Enter', code: 'Enter' });
    }
    expect(count(win.added, 'blur')).toBe(3);
    expect(count(win.removed, 'blur')).toBe(3);
    expect(count(doc.added, 'visibilitychange')).toBe(3);
    expect(count(doc.removed, 'visibilitychange')).toBe(3);
    for (const spy of [win.added, win.removed, doc.added, doc.removed]) spy.mockRestore();
  });

  it('a hold that has ended leaves nothing for the region to cancel again: after three holds and an unmount the keydown listener is removed three times, not more', () => {
    const removed = vi.spyOn(document, 'removeEventListener');
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    for (let hold = 0; hold < 3; hold += 1) {
      fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
      fireEvent.keyUp(undo, { key: 'Enter', code: 'Enter' });
    }
    view.unmount();
    expect(removed.mock.calls.filter(([name]) => name === 'keydown')).toHaveLength(3);
    removed.mockRestore();
  });

  it("after a pointer press gives up on a lost Enter, a later Space press and release does not bring it back: its repeats are the field's own", () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    repeatReaches(field, 'Enter');
    act(() => void vi.advanceTimersByTime(1000));
    fireEvent.pointerDown(undo);
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    fireEvent.keyUp(undo, { key: ' ', code: 'Space' });
    expect(repeatReaches(field, 'Enter')).toBe(true);
  });

  /** An Undo pressed with Enter held (its click is the key's own), the toast then gone, `origin` the control that had focus before it: the hand-back is waiting for Enter's keyup. */
  const pressUndoHoldingEnter = (origin: HTMLElement) => {
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    return view;
  };

  it('a fresh press of the held key while the hand-back waits for it does not hand focus back under that press: its repeats on the origin are cancelled, and focus goes back after ITS keyup', () => {
    const origin = document.createElement('button');
    const onOrigin = vi.fn();
    origin.addEventListener('click', onOrigin);
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    // Enter's keyup was lost; the narrator presses Enter again (on <body>, where the press left focus) and holds it.
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS + 50));
    expect(document.activeElement).toBe(document.body);
    expect(repeatReaches(document.body, 'Enter')).toBe(false);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
    expect(onOrigin).not.toHaveBeenCalled();
  });

  it.each([
    ['Space', { key: ' ', code: 'Space' }],
    ['NumpadEnter', { key: 'Enter', code: 'NumpadEnter' }],
  ])('a second activating key (%s) that goes down while the hand-back waits is waited for too: its repeats on the origin are cancelled', (_name, second) => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    // The second key's own keydown is the page's: only its repeats are cancelled.
    const down = createEvent.keyDown(document.body, second);
    fireEvent(document.body, down);
    expect(down.defaultPrevented).toBe(false);
    // Enter comes up first: focus is not handed to the control while the second key could still press it.
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    expect(repeatReaches(document.body, second.key, second.code)).toBe(false);
    fireEvent.keyUp(document.body, second);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a Space whose keyup was lost, pressed again while the hand-back waits for an Enter, is waited for too', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    // Space went down on the toast's button and its keyup was lost (the window lost focus): it stays held, with nothing waiting for it.
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    fireEvent.blur(window);
    // Enter then presses the Undo; a hand-back waits for it. Space is pressed again and held, on <body>.
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).not.toBe(origin);
    expect(repeatReaches(document.body, ' ', 'Space')).toBe(false);
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a second activating key pressed again while the hand-back waits for it is still waited for, not let go as a lost keyup', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    // Enter is up and only Space is waited for; a fresh Space press (its own keyup was lost) must not run the hand-back under it.
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    expect(repeatReaches(document.body, ' ', 'Space')).toBe(false);
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('every hand-back that waits for the held Enter waits for a second key too: two toasts pressed in turn under one Enter', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const first = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(first, { relatedTarget: origin });
    first.focus();
    fireEvent.keyDown(first, { key: 'Enter', code: 'Enter' });
    fireEvent.click(first, { detail: 0 });
    view.rerender(<ToastRegion messages={[withUndo(2)]} dismiss={vi.fn()} />);
    const second = screen.getByRole('button', { name: 'Undo' });
    fireEvent.focus(second, { relatedTarget: origin });
    second.focus();
    fireEvent.click(second, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).not.toBe(origin);
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('with no hand-back waiting, an Enter pressed elsewhere while another key is held keeps its own repeats (a held Enter in a field)', () => {
    const area = document.createElement('textarea');
    document.body.append(area);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    // A Shift pressed on the button and not released: it is held, nothing waits.
    fireEvent.keyDown(undo, { key: 'Shift', code: 'ShiftLeft' });
    const down = createEvent.keyDown(area, { key: 'Enter', code: 'Enter' });
    fireEvent(area, down);
    expect(down.defaultPrevented).toBe(false);
    expect(repeatReaches(area, 'Enter')).toBe(true);
  });

  const ACTIVATING = [
    ['Enter', { key: 'Enter', code: 'Enter' }],
    ['NumpadEnter', { key: 'Enter', code: 'NumpadEnter' }],
    ['Space', { key: ' ', code: 'Space' }],
  ] as const;

  it.each(ACTIVATING)("while a hand-back waits, a %s pressed in a text field is not waited for and its repeats are the field's own", (_name, key) => {
    const origin = document.createElement('button');
    const field = document.createElement('textarea');
    document.body.append(origin, field);
    pressUndoHoldingEnter(origin);
    // The narrator opens something with a field (the Jump menu) and types into it: focus is taken, so the hand-back will hand nothing and holds no key.
    field.focus();
    const down = createEvent.keyDown(field, key);
    fireEvent(field, down);
    expect(down.defaultPrevented).toBe(false);
    expect(repeatReaches(field, key.key, key.code)).toBe(true);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(field);
  });

  it('while a hand-back waits, a letter typed in a field repeats freely', () => {
    const origin = document.createElement('button');
    const field = document.createElement('input');
    document.body.append(origin, field);
    pressUndoHoldingEnter(origin);
    field.focus();
    expect(repeatReaches(field, 'a', 'KeyA')).toBe(true);
  });

  it("a fresh press of the Enter the hand-back waits for, typed into a text area, lets the lost key go: its repeats are the area's own", () => {
    const origin = document.createElement('button');
    const area = document.createElement('textarea');
    document.body.append(origin, area);
    pressUndoHoldingEnter(origin);
    area.focus();
    fireEvent.keyDown(area, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(area, 'Enter')).toBe(true);
  });

  it("a fresh Enter on a button the narrator tabbed to while the hand-back waited is that button's own: its repeats are not cancelled", () => {
    const origin = document.createElement('button');
    const other = document.createElement('button');
    document.body.append(origin, other);
    pressUndoHoldingEnter(origin);
    other.focus();
    fireEvent.keyDown(other, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(other, 'Enter')).toBe(true);
  });

  it('once focus has been taken the hand-back will hand nothing: a Space pressed on a button focus went to holds no key and repeats freely', () => {
    const origin = document.createElement('button');
    const other = document.createElement('button');
    document.body.append(origin, other);
    pressUndoHoldingEnter(origin);
    other.focus();
    fireEvent.keyDown(other, { key: ' ', code: 'Space' });
    expect(repeatReaches(other, ' ', 'Space')).toBe(true);
  });

  it.each(ACTIVATING)(
    'a %s that goes down while the hand-back timer runs is waited for: its repeats press nothing and focus goes back after it comes up',
    (_name, key) => {
      const origin = document.createElement('button');
      const onOrigin = vi.fn();
      origin.addEventListener('click', onOrigin);
      document.body.append(origin);
      pressUndoHoldingEnter(origin);
      // Enter comes up: the timer starts; the second key goes down on <body> before it fires.
      fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
      act(() => void vi.advanceTimersByTime(50));
      fireEvent.keyDown(document.body, key);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
      expect(document.activeElement).toBe(document.body);
      expect(repeatReaches(document.body, key.key, key.code)).toBe(false);
      fireEvent.keyUp(document.body, key);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(origin);
      expect(onOrigin).not.toHaveBeenCalled();
    },
  );

  it('a second key that goes down and comes up again within the timer does not hold the hand-back', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(50));
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(origin);
  });

  it.each(ACTIVATING.slice(1))('a pointer press on a toast keeps a %s that is still repeating held: its repeats press nothing', (_name, key) => {
    const origin = document.createElement('button');
    const onOrigin = vi.fn();
    origin.addEventListener('click', onOrigin);
    document.body.append(origin);
    const view = pressUndoHoldingEnter(origin);
    fireEvent.keyDown(document.body, key);
    act(() => void vi.advanceTimersByTime(300));
    expect(repeatReaches(document.body, key.key, key.code)).toBe(false);
    // The pointer presses a toast while the key is still repeating: it is live, so it is not let go.
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).not.toBe(origin);
    expect(repeatReaches(document.body, key.key, key.code)).toBe(false);
    fireEvent.keyUp(document.body, key);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(onOrigin).not.toHaveBeenCalled();
  });

  it('a pointer press lets go of a key that has not been heard for a while, and keeps one heard a moment ago', () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(undo, { key: 'Shift', code: 'ShiftLeft' });
    // Enter repeats once and goes quiet (its keyup was lost); Shift repeats again a moment before the press.
    expect(repeatReaches(field, 'Enter')).toBe(false);
    act(() => void vi.advanceTimersByTime(900));
    expect(repeatReaches(field, 'Shift', 'ShiftLeft')).toBe(false);
    fireEvent.pointerDown(undo);
    expect(repeatReaches(field, 'Enter')).toBe(true);
    expect(repeatReaches(field, 'Shift', 'ShiftLeft')).toBe(false);
  });

  it.each([
    ['has not repeated yet after 800 ms (the first repeat is slow)', 800, false, false],
    ['repeated 650 ms ago, just under the threshold', 650, true, false],
    ['repeated 699 ms ago', 699, true, false],
    ['repeated exactly 700 ms ago', 700, true, false],
    ['repeated 701 ms ago, then went silent', 701, true, true],
    ['repeated 800 ms ago, then went silent', 800, true, true],
  ])('a pointer press: a key that %s', (_name, quiet, repeated, letGo) => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    if (repeated) repeatReaches(field, 'Enter');
    act(() => void vi.advanceTimersByTime(quiet));
    fireEvent.pointerDown(undo);
    // Held: its repeats are cancelled; let go: they reach the field.
    expect(repeatReaches(field, 'Enter')).toBe(letGo);
  });

  it('a pointer press before a held key has repeated does not let the hand-back run under it: focus goes back after its keyup', () => {
    const origin = document.createElement('button');
    const onOrigin = vi.fn();
    origin.addEventListener('click', onOrigin);
    document.body.append(origin);
    const view = pressUndoHoldingEnter(origin);
    // Enter's keyup was lost, and a fresh Enter is held on <body> (no repeat yet: the system's first-repeat delay); the narrator presses the next toast.
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(300));
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).not.toBe(origin);
    expect(repeatReaches(document.body, 'Enter')).toBe(false);
    expect(onOrigin).not.toHaveBeenCalled();
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a pointer press: a key that has repeated steadily for 1.5 s is still held, not judged by its first repeat', () => {
    const field = document.createElement('input');
    document.body.append(field);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    for (let at = 0; at < 30; at += 1) {
      act(() => void vi.advanceTimersByTime(50));
      repeatReaches(field, 'Enter');
    }
    fireEvent.pointerDown(undo);
    expect(repeatReaches(field, 'Enter')).toBe(false);
  });

  it('a pointer press: a fresh Enter held on the page body during a hand-back that has not repeated for 900 ms stays held', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(900));
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).not.toBe(origin);
  });

  it.each([
    ['1000 ms', 1000, 800, true],
    ['1800 ms', 1800, 800, true],
    ['50 ms, then silent for 800 ms', 50, 800, false],
  ])('a pointer press: a key that repeats every %s', (_name, gap, quiet, held) => {
    const origin = document.createElement('button');
    const onOrigin = vi.fn();
    origin.addEventListener('click', onOrigin);
    document.body.append(origin);
    const view = pressUndoHoldingEnter(origin);
    act(() => void vi.advanceTimersByTime(gap));
    repeatReaches(document.body, 'Enter');
    act(() => void vi.advanceTimersByTime(quiet));
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(1000));
    // A slow repeater is still held: its repeat presses nothing, and focus has not gone back under it.
    expect(repeatReaches(document.body, 'Enter')).toBe(!held);
    expect(onOrigin).not.toHaveBeenCalled();
    expect(document.activeElement === origin).toBe(!held);
  });

  // The threshold is a key's own last gap, kept up to date at every repeat and measured between repeats, not from the keydown (#4125).
  it('a pointer press after a key repeated steadily: the gap is the latest one (50 ms), so 800 ms of silence lets it go, though its first repeat came 500 ms after the keydown', () => {
    const origin = document.createElement('button');
    const onOrigin = vi.fn();
    origin.addEventListener('click', onOrigin);
    document.body.append(origin);
    const view = pressUndoHoldingEnter(origin);
    act(() => void vi.advanceTimersByTime(500));
    repeatReaches(document.body, 'Enter');
    for (let n = 0; n < 20; n += 1) {
      act(() => void vi.advanceTimersByTime(50));
      expect(repeatReaches(document.body, 'Enter')).toBe(false);
    }
    act(() => void vi.advanceTimersByTime(800));
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(repeatReaches(document.body, 'Enter')).toBe(true);
    expect(document.activeElement).toBe(origin);
    expect(onOrigin).not.toHaveBeenCalled();
  });

  it.each([
    ['2500 ms (under 3 x 1000 ms)', 2500, true],
    ['3100 ms (over 3 x 1000 ms)', 3100, false],
  ])('a pointer press after a key repeated 1000 ms apart and was silent for %s: the threshold is three times its own gap', (_name, quiet, held) => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = pressUndoHoldingEnter(origin);
    act(() => void vi.advanceTimersByTime(1000));
    repeatReaches(document.body, 'Enter');
    act(() => void vi.advanceTimersByTime(1000));
    repeatReaches(document.body, 'Enter');
    act(() => void vi.advanceTimersByTime(quiet));
    view.rerender(<ToastRegion messages={[withUndo(9)]} dismiss={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    act(() => void vi.advanceTimersByTime(1));
    expect(repeatReaches(document.body, 'Enter')).toBe(!held);
  });

  it('a key that repeated in one hold, came up, and is held again a second later is not let go by its old repeat', () => {
    const field = document.createElement('input');
    document.body.append(field);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    let undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Shift', code: 'ShiftLeft' });
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    repeatReaches(field, 'Enter');
    fireEvent.keyUp(undo, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(1000));
    view.rerender(<ToastRegion messages={[withUndo(2)]} dismiss={vi.fn()} />);
    undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.pointerDown(undo);
    expect(repeatReaches(field, 'Enter')).toBe(false);
  });

  it('a click with no key (a screen reader) on a later toast does not wait for an Enter whose keyup was lost long before', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.click(undo, { detail: 0 });
    // Enter's keyup never comes and it never repeats; no blur, no hidden page.
    view.rerender(<ToastRegion messages={[withUndo(2)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    const later = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(later, { relatedTarget: origin });
    later.focus();
    fireEvent.click(later, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(origin);
  });

  it('a Space-pressed Undo (its keyup came before its click) still waits for an Enter that goes down on the page body during the timer', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    fireEvent.keyUp(undo, { key: ' ', code: 'Space' });
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(50));
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
    expect(repeatReaches(document.body, 'Enter')).toBe(false);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a second key that goes down and up within the timer starts the timer once, again: focus goes back 250 ms after that, not after the first start', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyUp(document.body, { key: ' ', code: 'Space' });
    // 270 ms after the first start: the first timer would have run, the second (started at 100 ms) has not.
    act(() => void vi.advanceTimersByTime(170));
    expect(document.activeElement).toBe(document.body);
    act(() => void vi.advanceTimersByTime(100));
    expect(document.activeElement).toBe(origin);
  });

  it('a window blur while the timer runs with no key left to wait for does not start the timer again', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.blur(window);
    act(() => void vi.advanceTimersByTime(60));
    expect(document.activeElement).toBe(origin);
  });

  it('a key that is not an activating one (a letter) pressed on <body> while the hand-back waits is not waited for', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    pressUndoHoldingEnter(origin);
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK' });
    fireEvent.keyUp(document.body, { key: 'Enter', code: 'Enter' });
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('a click with no key, long after a key went down and the window lost focus, does not wait for a keyup that has gone: focus is handed back', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    origin.focus();
    fireEvent.focus(dismiss, { relatedTarget: origin });
    dismiss.focus();
    // Space goes down on Dismiss and activates on its keyup, which never comes: the window loses focus first.
    fireEvent.keyDown(dismiss, { key: ' ', code: 'Space' });
    fireEvent.blur(window);
    // Later a screen reader activates the button: no key, `detail` 0.
    fireEvent.click(dismiss, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 10));
    expect(document.activeElement).toBe(origin);
  });

  it("an action's error still reaches the page: the press does not swallow it", () => {
    const message: ToastMessage = {
      ...info(1),
      action: {
        label: 'Undo',
        onAction: () => {
          throw new Error('boom');
        },
      },
    };
    render(<ToastRegion messages={[message]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    // React reports an error thrown in a handler on the window or rethrows it from the dispatch; either way it is seen.
    let seen = false;
    const onError = (event: ErrorEvent) => {
      seen = true;
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      fireEvent.click(undo, { detail: 0 });
    } catch {
      seen = true;
    }
    window.removeEventListener('error', onError);
    expect(seen).toBe(true);
  });

  it('an action that throws leaves no watch for focus behind', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const count = (spy: typeof added) => spy.mock.calls.filter(([name]) => name === 'focusin').length;
    const message: ToastMessage = {
      ...info(1),
      action: {
        label: 'Undo',
        onAction: () => {
          throw new Error('boom');
        },
      },
    };
    render(<ToastRegion messages={[message]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    // React reports an error thrown in a handler on the window, after the event; the test only needs the click to have run.
    const swallow = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', swallow);
    try {
      fireEvent.click(undo, { detail: 0 });
    } catch {
      // jsdom may rethrow it from the dispatch.
    }
    window.removeEventListener('error', swallow);
    expect(count(added)).toBeGreaterThan(0);
    expect(count(removed)).toBe(count(added));
    added.mockRestore();
    removed.mockRestore();
  });

  for (const [name, lose] of [
    ['the window loses focus', () => fireEvent.blur(window)],
    [
      'the page is hidden',
      () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        fireEvent(document, new Event('visibilitychange'));
      },
    ],
  ] as const) {
    it(`a key whose keyup may never come (${name}) no longer holds the hand-back, but its repeats are still swallowed once focus is back`, () => {
      const origin = document.createElement('button');
      const onOrigin = vi.fn();
      origin.addEventListener('click', onOrigin);
      document.body.append(origin);
      const view = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      press(screen.getByRole('button', { name: 'Dismiss message' }), origin);
      view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void lose());
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(document.activeElement).toBe(origin);
      // The narrator keeps holding Enter: the repeat is the held key's, not a press on the control that was handed focus.
      expect(repeatReaches(origin, 'Enter')).toBe(false);
      expect(onOrigin).not.toHaveBeenCalled();
    });
  }

  it("after a lost keyup, a fresh press of the same key in a field is a new press: its repeats are the field's own", () => {
    const area = document.createElement('textarea');
    document.body.append(area);
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(area, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(area, 'Enter')).toBe(true);
  });

  it('a press with the pointer on a toast gives up on a key whose keyup was lost: its repeats are let through and the hand-back goes ahead', () => {
    const origin = document.createElement('button');
    const field = document.createElement('input');
    document.body.append(origin, field);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    press(undo, origin);
    view.rerender(<ToastRegion messages={[withUndo(2)]} dismiss={vi.fn()} />);
    // Enter's keyup never came and the window never lost focus; the narrator then reaches for the mouse.
    expect(repeatReaches(field, 'Enter')).toBe(false);
    act(() => void vi.advanceTimersByTime(1000));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Undo' }));
    expect(repeatReaches(field, 'Enter')).toBe(true);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(origin);
  });

  it('the listeners that swallow repeats are removed when the last held key comes up', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const count = (spy: typeof added) => spy.mock.calls.filter(([type]) => type === 'keydown').length;
    render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(undo, { key: ' ', code: 'Space' });
    expect(count(added)).toBe(1);
    fireEvent.keyUp(undo, { key: 'Enter', code: 'Enter' });
    expect(count(removed)).toBe(0);
    fireEvent.keyUp(undo, { key: ' ', code: 'Space' });
    expect(count(removed)).toBe(1);
    added.mockRestore();
    removed.mockRestore();
  });

  it("the listeners that swallow a held key's repeats go with the region", () => {
    const field = document.createElement('input');
    document.body.append(field);
    const view = render(<ToastRegion messages={[withUndo(1)]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    undo.focus();
    fireEvent.keyDown(undo, { key: 'Enter', code: 'Enter' });
    expect(repeatReaches(field, 'Enter')).toBe(false);
    view.unmount();
    expect(repeatReaches(field, 'Enter')).toBe(true);
  });

  it('focus the action moves itself is seen by the watch: an Undo that focuses a field and lets it go again leaves nothing to hand back', () => {
    const origin = document.createElement('button');
    const field = document.createElement('input');
    document.body.append(origin, field);
    const message: ToastMessage = {
      ...info(1),
      action: {
        label: 'Undo',
        onAction: () => {
          field.focus();
          field.blur();
        },
      },
    };
    const view = render(<ToastRegion messages={[message]} dismiss={vi.fn()} />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    origin.focus();
    fireEvent.focus(undo, { relatedTarget: origin });
    undo.focus();
    fireEvent.click(undo, { detail: 0 });
    view.rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS * 2));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('ToastRegion time left (#3667)', () => {
  const bar = (text: string) => screen.getByText(text).closest('[data-tone]')!.querySelector<HTMLElement>('[data-toast-countdown]')!;
  const runs = (el: HTMLElement) => el.className.includes('motion-ok:animate-[toast-countdown_linear_forwards]');

  it("draws a bar that lasts as long as the toast does: its tone's time, an action's, and its own durationMs", () => {
    const { rerender } = render(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    for (const [message, text, ms] of [
      [info(1), 'Message 1', TOAST_INFO_MS],
      [failure(2), 'Failure 2', TOAST_ERROR_MS],
      [{ ...info(3), action: { label: 'Show them', onAction: vi.fn() }, durationMs: TOAST_ACTION_MS }, 'Message 3', TOAST_ACTION_MS],
      [{ ...info(4), durationMs: 10_000 }, 'Message 4', 10_000],
    ] as const) {
      rerender(<ToastRegion messages={[message]} dismiss={vi.fn()} />);
      expect(bar(text).style.animationDuration, text).toBe(`${ms}ms`);
      expect(runs(bar(text)), text).toBe(true);
    }
  });

  it('is not read out, takes no press, and is hidden under reduced motion (the stepped bar takes its place)', () => {
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const el = bar('Message 1');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toContain('pointer-events-none');
    expect(el.className).toContain('motion-still:hidden');
    expect(el.textContent).toBe('');
  });

  it('shows the bar whole and still while the pointer or focus holds the toast, and runs it from the full width again on leaving', () => {
    render(<ToastRegion messages={[{ ...info(1), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    const toast = screen.getByText('Message 1').closest('[data-tone]')!;
    expect(runs(bar('Message 1'))).toBe(true);
    hoverOn(toast);
    expect(runs(bar('Message 1'))).toBe(false);
    expect(bar('Message 1').style.animationDuration).toBe('');
    fireEvent.pointerLeave(toast);
    expect(runs(bar('Message 1'))).toBe(true);
    act(() => screen.getByRole('button', { name: 'Undo' }).focus());
    expect(runs(bar('Message 1'))).toBe(false);
    act(() => screen.getByRole('button', { name: 'Undo' }).blur());
    expect(runs(bar('Message 1'))).toBe(true);
  });

  describe('under reduced motion the stepped bar (#3667)', () => {
    const stepped = (text: string) => screen.getByText(text).closest('[data-tone]')!.querySelector<HTMLElement>('[data-toast-countdown-stepped]')!;
    const scale = (el: HTMLElement) => Number(/scaleX\(([\d.]+)\)/.exec(el.style.transform)?.[1]);

    it('is drawn only under reduced motion, takes no press and is not read out', () => {
      render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      const el = stepped('Message 1');
      expect(el.className).toMatch(/(^| )hidden /);
      expect(el.className).toContain('motion-still:block');
      expect(el.className).toContain('pointer-events-none');
      expect(el.getAttribute('aria-hidden')).toBe('true');
      expect(el.textContent).toBe('');
    });

    it("steps once a second over the toast's own time, with no animation, and is empty when the toast goes", () => {
      const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
      expect(scale(stepped('Message 1'))).toBe(1);
      act(() => void vi.advanceTimersByTime(999));
      expect(scale(stepped('Message 1')), 'not before a whole second').toBe(1);
      act(() => void vi.advanceTimersByTime(1));
      expect(scale(stepped('Message 1'))).toBeCloseTo(1 - 1000 / TOAST_INFO_MS);
      act(() => void vi.advanceTimersByTime(1500));
      expect(scale(stepped('Message 1')), 'the whole second it has reached').toBeCloseTo(1 - 2000 / TOAST_INFO_MS);
      expect(stepped('Message 1').className).not.toContain('animate-');
      expect(stepped('Message 1').style.animationDuration).toBe('');
      rerender(<ToastRegion messages={[failure(2)]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(2000));
      expect(scale(stepped('Failure 2')), 'an error lasts longer, so its bar is longer').toBeCloseTo(1 - 2000 / TOAST_ERROR_MS);
    });

    it('holds whole and still while the pointer or focus holds the toast, and starts again from full on leaving', () => {
      render(<ToastRegion messages={[{ ...info(1), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
      const toast = screen.getByText('Message 1').closest('[data-tone]')!;
      act(() => void vi.advanceTimersByTime(3000));
      expect(scale(stepped('Message 1'))).toBeCloseTo(1 - 3000 / TOAST_INFO_MS);
      hoverOn(toast);
      expect(scale(stepped('Message 1'))).toBe(1);
      act(() => void vi.advanceTimersByTime(20_000));
      expect(scale(stepped('Message 1')), 'still whole while held').toBe(1);
      fireEvent.pointerLeave(toast);
      act(() => void vi.advanceTimersByTime(1000));
      expect(scale(stepped('Message 1')), 'from the full time again').toBeCloseTo(1 - 1000 / TOAST_INFO_MS);
      act(() => screen.getByRole('button', { name: 'Undo' }).focus());
      expect(scale(stepped('Message 1'))).toBe(1);
    });

    it("starts after an error's edge strip", () => {
      render(<ToastRegion messages={[failure(2)]} dismiss={vi.fn()} />);
      expect(stepped('Failure 2').className).toContain(' left-1 ');
    });
  });

  it("starts after an error's edge strip, so the strip keeps its whole height, and takes the full width on an information toast", () => {
    const { rerender } = render(<ToastRegion messages={[failure(2)]} dismiss={vi.fn()} />);
    expect(bar('Failure 2').className).toContain(' left-1 ');
    rerender(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    expect(bar('Message 1').className).toContain(' left-0 ');
  });
});

describe('ToastRegion text direction (issue 2957)', () => {
  // A message that is mostly right to left takes the direction of its own first strong letter; the app's own English sentence reads left to right, even when a right-to-left name leads it.
  it.each([
    ['a message of right-to-left letters only', '\u062A\u0645 \u0627\u0644\u062D\u0641\u0638', 'auto'],
    [
      'an Arabic sentence that holds one Latin word',
      '\u062A\u0639\u0630\u0631 \u0639\u0644\u0649 REAPER \u062D\u0641\u0638 \u0627\u0644\u0641\u0635\u0644.',
      'auto',
    ],
    ['digits and Arabic, no Latin letter', '\u0661\u0662\u0663 \u062A\u0645', 'auto'],
    [
      'an English sentence that begins with an Arabic name',
      '\u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u0623\u0648\u0644 is linked to its track. Press Record when you are ready.',
      'ltr',
    ],
    [
      'an English sentence whose Arabic name is isolated',
      `\u2068\u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u0623\u0648\u0644\u2069 is linked to its track. Press Record when you are ready.`,
      'ltr',
    ],
    [
      'a short English lead and a longer Arabic name (auto reads its first strong letter: Latin, so left to right)',
      'Linked to \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u0623\u0648\u0644',
      'auto',
    ],
    [
      'a long English sentence that ends with an Arabic name',
      'Chapter linked to its track and ready to record: \u0627\u0644\u0641\u0635\u0644 \u0627\u0644\u0623\u0648\u0644',
      'ltr',
    ],
    ['as many Latin as right-to-left letters', 'abc \u0627\u0628\u062C', 'ltr'],
  ])('lays out %s: dir %s is chosen (#4113, #2957)', (_name, text, expected) => {
    render(<ToastRegion messages={[info(1, text)]} dismiss={vi.fn()} />);
    expect(screen.getByText(text).getAttribute('dir')).toBe(expected);
  });
});

describe('ToastRegion inside a modal (issue 2949)', () => {
  beforeEach(() => vi.useRealTimers());
  const open = () =>
    render(
      <>
        <Dialog dismissOnOutsidePress={false} title="Report" actions={<button>Done</button>}>
          <input aria-label="Name" />
        </Dialog>
        <ToastRegion messages={[failure(1)]} dismiss={vi.fn()} />
      </>,
    );

  it('Tab goes from the last control of the dialog to the toast and from the toast back into the dialog; Shift+Tab goes the other way', async () => {
    const user = userEvent.setup();
    open();
    const done = screen.getByRole('button', { name: 'Done' });
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    // Base UI settles focus a frame after it enters the popup (see tabInsideTrap); each step lets it, so it cannot move focus again under the next press.
    const settled = () => new Promise((resolve) => setTimeout(resolve, 60));
    await settled();
    done.focus();
    await settled();
    await user.tab();
    await waitFor(() => expect(document.activeElement).toBe(dismiss));
    await settled();
    await user.tab();
    // Back in the dialog: the library may put focus on the control that had it last, so only the dialog is asserted.
    await waitFor(() => expect(document.activeElement?.closest('[role="dialog"]')).not.toBeNull());
    await settled();
    screen.getByLabelText('Name').focus();
    await settled();
    await user.tab({ shift: true });
    await waitFor(() => expect(document.activeElement).toBe(dismiss));
    await settled();
    await user.tab({ shift: true });
    await waitFor(() => expect(document.activeElement).toBe(done));
  });

  // #4125: the region wraps Tab into the dialog through the one modal lookup (`openModalLayer`), so a Base UI popover (a dialog-roled popup the page stays usable under) stacked after the dialog in the document is not the dialog Tab wraps into.
  it('Tab from the last toast control goes to the dialog, not to a popover stacked after it', async () => {
    open();
    const settled = () => new Promise((resolve) => setTimeout(resolve, 60));
    await settled();
    const popover = document.createElement('div');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('data-popover-popup', '');
    popover.innerHTML = '<button type="button">Popover item</button>';
    document.body.append(popover);
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    dismiss.focus();
    fireEvent.keyDown(dismiss, { key: 'Tab' });
    const landed = document.activeElement;
    popover.remove();
    expect(landed?.closest('[role="dialog"]')).not.toBeNull();
    expect(landed?.closest('[data-popover-popup]')).toBeNull();
  });

  it('leaves the dialog’s own Tab loop alone when no toast is showing', async () => {
    const user = userEvent.setup();
    render(
      <Dialog dismissOnOutsidePress={false} title="Report" actions={<button>Done</button>}>
        <p>Body</p>
      </Dialog>,
    );
    screen.getByRole('button', { name: 'Done' }).focus();
    await tabInsideTrap(user);
  });
});

// #3431: every toast has a bounded lifetime. Whatever tone or `durationMs` a caller passes (none, zero, negative, NaN, Infinity, huge), the toast goes by TOAST_MAX_MS.
describe('toast lifetime', () => {
  const asks: Array<number | undefined> = [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, 1, TOAST_ACTION_MS];
  for (const tone of ['info', 'error'] as const) {
    for (const durationMs of asks) {
      it(`${tone} with durationMs ${String(durationMs)} has a finite, positive lifetime of at most TOAST_MAX_MS, and is dismissed by then`, () => {
        const message: ToastMessage = { id: 1, text: 'Lifetime check', tone, durationMs };
        const stays = toastLifetimeMs(message);
        expect(Number.isFinite(stays)).toBe(true);
        expect(stays).toBeGreaterThan(0);
        expect(stays).toBeLessThanOrEqual(TOAST_MAX_MS);
        const dismiss = vi.fn();
        render(<ToastRegion messages={[message]} dismiss={dismiss} />);
        act(() => void vi.advanceTimersByTime(TOAST_MAX_MS));
        expect(dismiss).toHaveBeenCalledWith(1);
      });
    }
  }

  it('gives an error a longer default than an information message', () => {
    expect(toastLifetimeMs({ tone: 'error' })).toBe(TOAST_ERROR_MS);
    expect(toastLifetimeMs({ tone: 'info' })).toBe(TOAST_INFO_MS);
    expect(TOAST_ERROR_MS).toBeGreaterThan(TOAST_INFO_MS);
    expect(toastLifetimeMs({ tone: 'error', durationMs: 1 })).toBe(TOAST_ERROR_MS);
    expect(toastLifetimeMs({ tone: 'error', durationMs: TOAST_MAX_MS })).toBe(TOAST_MAX_MS);
  });
});

// #4246 (replaces #3430's rule that Escape on a toast was the page's): with focus inside a toast, Escape dismisses that toast and nothing else. The Booth left for Script
// and dropped every toast, and a dialog behind closed on the key meant for its error. A toast that merely shows takes no key: Escape with focus on the page is the page's.
describe('Escape and a toast', () => {
  it('dismisses the toast that has focus, and the key reaches neither the page nor a document listener', () => {
    const dismiss = vi.fn();
    const page = vi.fn();
    render(
      <div onKeyDown={page}>
        <ToastRegion messages={[failure(8), info(9)]} dismiss={dismiss} />
      </div>,
    );
    const button = within(screen.getByText('Failure 8').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    act(() => button.focus());
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    // Propagation stopped: the router's document listener (src/input/KeyboardSource.ts) and a dialog's never hear it. A handler property, not a listener of a feature's own.
    const documentKey = vi.fn();
    document.onkeydown = documentKey;
    try {
      act(() => void button.dispatchEvent(event));
    } finally {
      document.onkeydown = null;
    }
    expect(event.defaultPrevented).toBe(true);
    expect(documentKey).not.toHaveBeenCalled();
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(8);
    expect(page).not.toHaveBeenCalled();
  });

  it('dismisses from its Retry button too, and hands focus back to where it came from', () => {
    const dismiss = vi.fn();
    const origin = document.createElement('button');
    document.body.append(origin);
    const { rerender } = render(<ToastRegion messages={[{ ...failure(7), action: { label: 'Retry', onAction: vi.fn() } }]} dismiss={dismiss} />);
    const retry = screen.getByRole('button', { name: 'Retry' });
    origin.focus();
    act(() => retry.focus());
    fireEvent.keyDown(retry, { key: 'Escape' });
    expect(dismiss).toHaveBeenCalledExactlyOnceWith(7);
    rerender(<ToastRegion messages={[]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).toBe(origin);
    origin.remove();
  });

  it('focusToasts (F6) puts focus on the newest toast first control, and says false with none', () => {
    expect(focusToasts()).toBe(false);
    render(
      <ToastRegion
        messages={[
          info(1, 'Older.'),
          { ...info(2, 'Deleted 1 word.'), action: { label: 'Undo', onAction: vi.fn(), keys: ['Ctrl', 'Z'], shortcut: 'Control+Z' } },
        ]}
        dismiss={vi.fn()}
      />,
    );
    expect(focusToasts()).toBe(true);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(document.activeElement).toBe(undo);
    // The Undo key is shown beside the Undo and given to it (#4246).
    // And the key that reaches the toasts, so a screen reader says how to get here (screen-reader walkthrough of 2145a9bfe).
    expect(undo.getAttribute('aria-keyshortcuts')).toBe('Control+Z F6');
    expect(undo.closest('[data-tone]')!.querySelector('kbd')?.textContent).toBe('Ctrl');
  });

  // Screen-reader walkthrough of #4253: F6 is not one-way, and it goes to the top toast, which is what the keys sheet says.
  it('F6 again goes to the next toast and past the last back to where focus was; Shift+F6 leaves at once', () => {
    const origin = document.createElement('button');
    origin.textContent = 'Record';
    document.body.append(origin);
    render(<ToastRegion messages={[info(1, 'Older.'), failure(2, 'Could not save.'), info(3, 'Newest.')]} dismiss={vi.fn()} />);
    origin.focus();
    const textOf = () => document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent;
    expect(focusToasts()).toBe(true);
    // The top toast: the error, above the information.
    expect(textOf()).toBe('Could not save.');
    focusToasts();
    expect(textOf()).toBe('Newest.');
    focusToasts();
    expect(textOf()).toBe('Older.');
    focusToasts();
    expect(document.activeElement).toBe(origin);
    focusToasts();
    expect(leaveToasts()).toBe(true);
    expect(document.activeElement).toBe(origin);
    expect(leaveToasts()).toBe(false);
    origin.remove();
  });

  it('focus or a pointer on one toast holds every toast in the stack, and they run again together when it leaves', () => {
    const dismiss = vi.fn();
    render(
      <ToastRegion messages={[{ ...info(1, 'Take saved.'), action: { label: 'Undo', onAction: vi.fn() } }, info(2, 'Bookmark added.')]} dismiss={dismiss} />,
    );
    const other = within(screen.getByText('Bookmark added.').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    act(() => other.focus());
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 3));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => other.blur());
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(dismiss).toHaveBeenCalledWith(1);
    expect(dismiss).toHaveBeenCalledWith(2);
  });

  // Keyboard walkthrough of #4253: over the jump menu or the shortcuts sheet a toast and its Undo showed but could not be reached, and went after their time.
  it('holds every toast while a dialog the toasts cannot be reached over is open, and runs them again once it closes', async () => {
    const dismiss = vi.fn();
    const layer = document.createElement('div');
    layer.setAttribute('role', 'dialog');
    // The jump menu's mark (`Dialog`'s palette width).
    layer.setAttribute('data-toasts-wait', '');
    // Drawn: jsdom lays nothing out, so the layer is given the box a browser would.
    layer.getClientRects = () => [new DOMRect(0, 0, 400, 300)] as unknown as DOMRectList;
    render(<ToastRegion messages={[{ ...info(1, 'Deleted 1 word.'), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={dismiss} />);
    document.body.append(layer);
    await act(async () => void vi.advanceTimersByTime(20));
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 2));
    expect(dismiss).not.toHaveBeenCalled();
    layer.remove();
    await act(async () => void vi.advanceTimersByTime(20));
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(dismiss).toHaveBeenCalledWith(1);
  });

  it('a dialog element left in the page but not drawn holds nothing', async () => {
    const dismiss = vi.fn();
    const left = document.createElement('div');
    left.setAttribute('role', 'dialog');
    render(<ToastRegion messages={[info(1, 'Saved.')]} dismiss={dismiss} />);
    document.body.append(left);
    await act(async () => void vi.advanceTimersByTime(600));
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(dismiss).toHaveBeenCalledWith(1);
    left.remove();
  });

  it('the count is a visual count, hidden from a screen reader in the assertive region', () => {
    render(<ToastRegion messages={[failure(1), failure(2), failure(3), info(4)]} dismiss={vi.fn()} />);
    expect(document.querySelector('[data-toast-more]')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('an action hands focus back to the control that had it even when the page drew that control again (the Booth Record after a take is undone)', () => {
    const before = document.createElement('button');
    before.textContent = 'Record';
    before.id = 'brec-main';
    document.body.append(before);
    const { rerender } = render(<ToastRegion messages={[{ ...info(1, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    before.focus();
    const undo = screen.getByRole('button', { name: 'Undo' });
    fireEvent.focus(undo, { relatedTarget: before });
    undo.focus();
    // The page draws Record again while the Undo runs.
    before.remove();
    const again = document.createElement('button');
    again.textContent = 'Record';
    again.id = 'brec-main';
    document.body.append(again);
    fireEvent.click(undo, { detail: 0 });
    rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS + 10));
    expect(document.activeElement).toBe(again);
    again.remove();
  });

  it("Escape that something already used, or that ends a composition, is not the toast's", () => {
    const dismiss = vi.fn();
    render(<ToastRegion messages={[failure(7)]} dismiss={dismiss} />);
    const button = screen.getByRole('button', { name: 'Dismiss message' });
    act(() => button.focus());
    const used = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    used.preventDefault();
    act(() => void button.dispatchEvent(used));
    act(() => void button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true })));
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("when a focused toast goes without a replacement, focus never lands on another toast's control of the same name", () => {
    const { rerender } = render(
      <ToastRegion
        messages={[
          { ...failure(1, 'Alpha'), action: retryAction(vi.fn()) },
          { ...failure(2, 'Beta'), action: retryAction(vi.fn()) },
        ]}
        dismiss={vi.fn()}
      />,
    );
    const alpha = within(screen.getByText('Alpha').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Retry' });
    act(() => alpha.focus());
    rerender(<ToastRegion messages={[{ ...failure(2, 'Beta'), action: retryAction(vi.fn()) }]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Retry' }));
  });

  // TypeScript review of #4253 (HIGH): the hand-back went to the first button of the same name, row 1's Remove for a press that came from row 2's.
  it('hands focus back only to the same control or one with its id, never to another of the same name', () => {
    const rows = document.createElement('div');
    rows.innerHTML = '<button>Remove</button><button>Remove</button>';
    document.body.append(rows);
    const second = rows.children[1] as HTMLElement;
    const { rerender } = render(<ToastRegion messages={[{ ...info(1, 'Removed.'), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    second.focus();
    const undo = screen.getByRole('button', { name: 'Undo' });
    fireEvent.focus(undo, { relatedTarget: second });
    undo.focus();
    // The page draws both rows again.
    rows.innerHTML = '<button>Remove</button><button>Remove</button>';
    fireEvent.click(undo, { detail: 0 });
    rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS + 10));
    expect(document.activeElement).not.toBe(rows.children[0]);
    rows.remove();
  });

  it('a resize across 500 px tall changes how many show', () => {
    vi.stubGlobal('innerHeight', 800);
    render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    const count = () => document.querySelectorAll('[data-toast-region] [data-tone]').length;
    expect(count()).toBe(3);
    vi.stubGlobal('innerHeight', 400);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(count()).toBe(1);
    vi.unstubAllGlobals();
  });

  it('a toast without focus leaves Escape to the page', () => {
    const dismiss = vi.fn();
    render(
      <>
        <button>Page</button>
        <ToastRegion messages={[failure(7)]} dismiss={dismiss} />
      </>,
    );
    const page = screen.getByText('Page');
    page.focus();
    expect(fireEvent.keyDown(page, { key: 'Escape' })).toBe(true);
    expect(dismiss).not.toHaveBeenCalled();
  });
});

describe('a hold that starts while the toast fades', () => {
  for (const tone of ['info', 'error'] as const) {
    for (const how of ['pointer', 'focus'] as const) {
      for (const offset of [0, 140, 149, 1]) {
        it(`${tone}, ${how} at ${offset} ms before its end: visible again while held, and a full lifetime after release (#3431)`, () => {
          const dismiss = vi.fn();
          const stays = tone === 'error' ? TOAST_ERROR_MS : TOAST_INFO_MS;
          render(<ToastRegion messages={[{ id: 1, text: 'Held', tone }]} dismiss={dismiss} />);
          const toast = screen.getByText('Held').closest('[data-tone]') as HTMLElement;
          act(() => void vi.advanceTimersByTime(stays - Math.max(offset, 1)));
          if (how === 'pointer') hoverOn(toast);
          else act(() => within(toast).getByRole('button', { name: 'Dismiss message' }).focus());
          act(() => void vi.advanceTimersByTime(1000));
          expect(toast.className).not.toContain('opacity-0');
          expect(dismiss).not.toHaveBeenCalled();
          if (how === 'pointer') fireEvent.pointerLeave(toast);
          else act(() => within(toast).getByRole('button', { name: 'Dismiss message' }).blur());
          act(() => void vi.advanceTimersByTime(stays - 1));
          expect(dismiss).not.toHaveBeenCalled();
          act(() => void vi.advanceTimersByTime(1));
          expect(dismiss).toHaveBeenCalledWith(1);
        });
      }
    }
  }
});

// #3605 / #3601: a dialog in a window under 300 px tall takes what is left above the toasts, so they publish how much of the window's bottom they take, but only
// while a toast shows over an open dialog: nothing in a normal window reads it or changes.
describe('ToastRegion shows a short stack and queues the rest (#4227)', () => {
  const retry = { label: 'Retry', onAction: vi.fn() };
  /** The texts drawn, top to bottom. */
  const drawn = () => [...document.querySelectorAll('[data-toast-region] [data-tone] [data-toast-text]')].map((el) => el.textContent);
  const queue = (count: number) => Array.from({ length: count }, (_, i) => info(i + 1, `Note ${i + 1}.`));

  // #4246: the newest wait no more. A burst shows its newest TOAST_STACK_MAX, newest on top; a toast that shows keeps its place until it goes, and a place that comes free
  // goes to the newest waiting one.
  it('shows the newest TOAST_STACK_MAX of a burst, newest on top, and counts the rest on the top toast', () => {
    const all = queue(TOAST_STACK_MAX + 2);
    const { rerender } = render(<ToastRegion messages={all} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Note 5.', 'Note 4.', 'Note 3.']);
    const more = screen.getByText('2 more').closest('[data-tone]')!;
    expect(more.querySelector('[data-toast-text]')!.textContent).toBe('Note 5.');
    // The top toast is the first in reading order too: the count is read with it.
    expect(document.querySelector('[data-toast-region] [data-tone]')).toBe(more);
    // One that shows goes: the newest waiting one shows; those showing do not move.
    rerender(<ToastRegion messages={all.filter((m) => m.id !== 4)} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Note 5.', 'Note 3.', 'Note 2.']);
    expect(screen.getByText('1 more')).toBeTruthy();
    rerender(<ToastRegion messages={all.filter((m) => m.id === 1 || m.id === 2)} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Note 2.', 'Note 1.']);
    expect(screen.queryByText(/^\d+ more$/)).toBeNull();
  });

  // qa-breaker B3 / #4246 item 1: an error raised behind three information toasts waited behind them.
  it('shows an error at once above three information toasts: it takes the place of the oldest plain notice', () => {
    const notes = queue(TOAST_STACK_MAX);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...notes, failure(9, 'Could not save.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Could not save.', 'Note 3.', 'Note 2.']);
    expect(screen.getByText('1 more')).toBeTruthy();
  });

  // Small-window walkthrough of #4253 (N1, N2): errors stand above information also when they must take its place, an offer included; a newer notice does not push an
  // offer off, and the newest Undo outranks an older notice.
  it('a toast of a higher rank takes the place of the lowest-ranked one showing; one of the same rank waits', () => {
    const offers = Array.from({ length: TOAST_STACK_MAX }, (_, i) => ({
      ...info(i + 1, `Offer ${i + 1}.`),
      action: { label: 'Check recordings', onAction: vi.fn() },
    }));
    const { rerender } = render(<ToastRegion messages={offers} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...offers, info(7, 'Newer notice.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Offer 3.', 'Offer 2.', 'Offer 1.']);
    rerender(<ToastRegion messages={[...offers, info(7, 'Newer notice.'), failure(8, 'Error A.'), failure(9, 'Error B.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Error B.', 'Error A.', 'Offer 3.']);
  });

  it('the newest Undo takes the place of an older plain notice when only one shows', () => {
    document.documentElement.setAttribute('data-modal-open', '');
    try {
      const notice = info(1, 'Bookmark added.');
      const take = { ...info(2, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 1 } };
      const { rerender } = render(<ToastRegion messages={[notice]} dismiss={vi.fn()} />);
      rerender(<ToastRegion messages={[notice, take]} dismiss={vi.fn()} />);
      expect(drawn()).toEqual(['Take saved']);
    } finally {
      document.documentElement.removeAttribute('data-modal-open');
    }
  });

  // TypeScript review of #4236: a group holding only read-out lines counted as drawn, so the errors stood 8 px higher than the stack placement had measured. The drawn
  // toasts now stand in one stack apart from the lines, one gap (`TOAST_GAP_REM`, what placement counts with) between each, and a line never takes room in it.
  it('stands the drawn toasts one gap apart in a stack that holds no read-out line', () => {
    const errors = Array.from({ length: TOAST_STACK_MAX }, (_, i) => failure(i + 1, `Error ${i + 1}.`));
    const { rerender } = render(<ToastRegion messages={errors} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...errors, info(9, 'A note.')]} dismiss={vi.fn()} />);
    const stack = document.querySelector<HTMLElement>('[data-toast-stack]')!;
    expect(stack.querySelector('[data-toast-announce]')).toBeNull();
    expect(stack.children).toHaveLength(TOAST_STACK_MAX);
    expect(stack.style.gap).toBe(`${TOAST_GAP_REM}rem`);
    rerender(<ToastRegion messages={[failure(1, 'Error 1.'), info(9, 'A note.')]} dismiss={vi.fn()} />);
    expect([...stack.children].map((el) => el.getAttribute('data-tone'))).toEqual(['error', 'info']);
  });

  // qa-breaker B6/B7 on #4253: an error took the place of the notice under the pointer, and the stack moved under the hand.
  it('nothing joins or takes a place in the stack while the pointer is on it; the error shows once the pointer leaves', () => {
    const notes = queue(TOAST_STACK_MAX);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    const region = document.querySelector('[data-toast-region]')!;
    fireEvent.pointerMove(region);
    rerender(<ToastRegion messages={[...notes, failure(9, 'Could not save.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Note 3.', 'Note 2.', 'Note 1.']);
    fireEvent.pointerLeave(region);
    expect(drawn()[0]).toBe('Could not save.');
  });

  it('an error does not take the place of a notice that has focus: it takes another, and focus stays where it is', () => {
    const notes = queue(TOAST_STACK_MAX);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    const dismiss = within(screen.getByText('Note 1.').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    act(() => dismiss.focus());
    rerender(<ToastRegion messages={[...notes, failure(9, 'Could not save.')]} dismiss={vi.fn()} />);
    // Note 1, the oldest, has focus: Note 2 waits instead.
    expect(drawn()).toEqual(['Could not save.', 'Note 3.', 'Note 1.']);
    expect(document.activeElement).toBe(dismiss);
  });

  it('a notice that has focus and is said again as errors come in keeps its place and its focus', () => {
    const notes = queue(TOAST_STACK_MAX);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    const dismiss = within(screen.getByText('Note 1.').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    act(() => dismiss.focus());
    const again = { ...notes[0]!, id: 6, replaces: 1, sameAs: 1 };
    const errors = Array.from({ length: TOAST_STACK_MAX }, (_, i) => failure(i + 7, `Error ${i + 1}.`));
    rerender(<ToastRegion messages={[again, ...notes.slice(1), ...errors]} dismiss={vi.fn()} />);
    expect(drawn()).toContain('Note 1.');
    expect(document.activeElement).toBe(dismiss);
  });

  // qa-breaker B9 on #4253: two delete toasts both showed Ctrl Z, and on the older one it undid the newer change.
  it('shows the Undo key only on the toast of the newest change, which is what the key undoes', () => {
    const undo = (id: number, entry: number) => ({
      ...info(id, `Deleted ${id}.`),
      action: { label: 'Undo', onAction: vi.fn(), keys: ['Ctrl', 'Z'], shortcut: 'Control+Z' },
      undo: { entry },
    });
    render(<ToastRegion messages={[undo(1, 10), undo(2, 11)]} dismiss={vi.fn()} />);
    const caps = (text: string) => screen.getByText(text).closest('[data-tone]')!.querySelector('kbd');
    expect(caps('Deleted 2.')).not.toBeNull();
    expect(caps('Deleted 1.')).toBeNull();
    // The older one offers no Undo at all (qa-breaker B9): nothing there to carry the key.
    expect(within(screen.getByText('Deleted 1.').closest('[data-tone]') as HTMLElement).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  // Screen-reader walkthrough of #4253 (1): a notice sent back to wait by an error was read again when it came back. (A, B): drawn again it read only its "Undo", and
  // its text stayed hidden. Screen-reader review of f49600f8e: nothing a reader was told of is hidden and shown again (no `aria-hidden` toggling): each toast is read
  // once, from its line, and the drawn toast, outside the live regions, reads whole in browse mode at all times.
  it('a notice pushed back and shown again is read exactly once, and is never hidden from the reader', () => {
    const said = watchReadOut();
    const notes = queue(TOAST_STACK_MAX).map((m) => ({ ...m, action: { label: 'Undo', onAction: vi.fn() } }));
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...notes, failure(9, 'Could not save.')]} dismiss={vi.fn()} />);
    expect(drawn()).not.toContain('Note 1.');
    rerender(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    expect(drawn()).toContain('Note 1.');
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    expect(said.count('Note 1.')).toBe(1);
    expect(said.count('Could not save.')).toBe(1);
    expect(
      document.querySelector('[data-toast-region] [aria-hidden="true"][data-tone], [data-toast-region] [data-tone] [aria-hidden="true"] [data-toast-text]'),
    ).toBeNull();
    // Its line is gone once it has shown, so its text is in the page once: in the drawn toast.
    expect(document.querySelectorAll('[data-toast-announce]')).toHaveLength(0);
    expect(screen.getByText('Note 1.', { selector: '[data-toast-text]' })).toBeTruthy();
  });

  it('a toast that waits and then shows is read exactly once, and its line goes once it has shown', () => {
    const said = watchReadOut();
    const notes = queue(TOAST_STACK_MAX).map((m) => ({ ...m, action: { label: 'Check', onAction: vi.fn() } }));
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...notes, info(5, 'Later.')]} dismiss={vi.fn()} />);
    expect(drawn()).not.toContain('Later.');
    expect(said.count('Later.')).toBe(1);
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS * 3));
    // Still waiting: its line stays, so a reader can find what waits.
    expect([...document.querySelectorAll('[data-toast-announce]')].map((el) => el.textContent)).toEqual(['Later.']);
    rerender(<ToastRegion messages={[...notes.slice(1), info(5, 'Later.')]} dismiss={vi.fn()} />);
    expect(drawn()).toContain('Later.');
    expect(said.count('Later.')).toBe(1);
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    expect(document.querySelectorAll('[data-toast-announce]')).toHaveLength(0);
    expect(said.count('Later.')).toBe(1);
  });

  it('a toast whose rank changes (a newer change makes its Undo an older one) is not read again', () => {
    const said = watchReadOut();
    const undo = (id: number, entry: number, text: string): ToastMessage => ({
      ...info(id, text),
      action: { label: 'Undo', onAction: vi.fn() },
      undo: { entry },
    });
    const { rerender } = render(<ToastRegion messages={[undo(1, 1, 'Cut.')]} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[undo(1, 1, 'Cut.'), undo(2, 2, 'Moved.')]} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[undo(1, 1, 'Cut.'), undo(2, 2, 'Moved.'), info(3, 'Saved.')]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    expect(said.count('Cut.')).toBe(1);
    expect(said.count('Moved.')).toBe(1);
    expect(said.count('Saved.')).toBe(1);
  });

  it('a toast shown while a dialog is open and after it closes is read exactly once', () => {
    const said = watchReadOut();
    const { rerender } = render(<ToastRegion messages={[info(1, 'Linked.')]} dismiss={vi.fn()} />);
    const dialog = render(
      <Dialog dismissOnOutsidePress={false} title="Download model" actions={null}>
        <p>Body</p>
      </Dialog>,
    );
    rerender(<ToastRegion messages={[info(1, 'Linked.'), info(2, 'Saved.')]} dismiss={vi.fn()} />);
    dialog.unmount();
    rerender(<ToastRegion messages={[info(1, 'Linked.'), info(2, 'Saved.')]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    expect(said.count('Linked.')).toBe(1);
    expect(said.count('Saved.')).toBe(1);
  });

  // Screen-reader walkthroughs of #4253: the count of waiting toasts is read in the polite region once a burst settles, after what it counts, saying how they are
  // reached ("1 more", "2 more", "3 more" within 15 ms before); waiting toasts are read once each, in the order they came, with their button.
  it('reads the count of waiting toasts once a burst settles, after the messages, and each waiting toast once with its button', () => {
    // Showing toasts with a button each, so the waiting ones (no higher rank) wait.
    const notes = queue(TOAST_STACK_MAX).map((m) => ({ ...m, action: { label: 'Check', onAction: vi.fn() } }));
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    rerender(
      <ToastRegion
        messages={[...notes, info(4, 'Older wait.'), { ...info(5, 'Newer wait.'), action: { label: 'Undo', onAction: vi.fn() } }]}
        dismiss={vi.fn()}
      />,
    );
    const status = document.querySelector('[data-toast-region] [role="status"]')!;
    expect(status.querySelector('[data-toast-waiting]')).toBeNull();
    act(() => void vi.advanceTimersByTime(WAITING_SAY_MS));
    expect(status.querySelector('[data-toast-waiting]')?.textContent).toBe('2 more messages waiting; the next shows when one closes.');
    expect(status.lastElementChild?.hasAttribute('data-toast-waiting')).toBe(true);
    // The message as a sentence, then its button apart from it (screen-reader walkthrough of #4253, G).
    expect([...status.querySelectorAll('[data-toast-announce]')].map((el) => el.textContent).slice(-2)).toEqual(['Older wait.', 'Newer wait. Undo']);
  });

  it('F6 from a notice reaches an error that came in above first, then the next toast down', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const { rerender } = render(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.')]} dismiss={vi.fn()} />);
    origin.focus();
    focusToasts();
    const textOf = () => document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent;
    expect(textOf()).toBe('Two.');
    rerender(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.'), failure(3, 'Could not save.')]} dismiss={vi.fn()} />);
    focusToasts();
    expect(textOf()).toBe('Could not save.');
    focusToasts();
    expect(textOf()).toBe('One.');
    focusToasts();
    expect(document.activeElement).toBe(origin);
    origin.remove();
  });

  // Keyboard walkthrough of f49600f8e: Tab past the last toast went back to the control F6 came from, so Tab looped between it and the toasts. It goes on to the
  // control after that one, as if the stack stood just after it; past the page's last control it starts again at the first, never at the top of the page by accident.
  it('Tab past the last toast goes on to the control after the one F6 came from, and wraps past the last', () => {
    const first = document.createElement('button');
    const origin = document.createElement('button');
    const after = document.createElement('button');
    document.body.append(first, origin, after);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    origin.focus();
    focusToasts();
    const last = screen.getByRole('button', { name: 'Dismiss message' });
    expect(document.activeElement).toBe(last);
    expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(false);
    expect(document.activeElement).toBe(after);
    after.focus();
    focusToasts();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Dismiss message' }), { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    first.remove();
    origin.remove();
    after.remove();
  });

  it('leaveToastsForward does nothing from outside the stack', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    outside.focus();
    expect(leaveToastsForward()).toBe(false);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  // Screen-reader walkthrough of #4253 (7): Escape on a toast raised over a question gave focus back to its destructive button.
  it('back into a question, focus goes to its safe answer, not the destructive one it came from', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="alertdialog" id="q"><button data-stay-button>Cancel</button><button id="destroy">Delete 3 words and audio</button></div>',
    );
    try {
      const destroy = document.getElementById('destroy')!;
      const { rerender } = render(<ToastRegion messages={[failure(1, 'Could not read the takes.')]} dismiss={vi.fn()} />);
      destroy.focus();
      const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
      fireEvent.focus(dismiss, { relatedTarget: destroy });
      dismiss.focus();
      fireEvent.keyDown(dismiss, { key: 'Escape' });
      rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(10));
      expect(document.activeElement?.textContent).toBe('Cancel');
    } finally {
      document.getElementById('q')?.remove();
    }
  });

  it('a page that asks for one toast (the Booth under 700 px) gets one, the rest counted', () => {
    vi.stubGlobal('innerHeight', 650);
    function Booth() {
      useOneToast(700);
      return null;
    }
    const { unmount } = render(
      <>
        <Booth />
        <ToastRegion messages={queue(3)} dismiss={vi.fn()} />
      </>,
    );
    expect(drawn()).toHaveLength(1);
    unmount();
    // Once the page is gone, the app's own height (500 px) holds again: three show at 650 px.
    render(<ToastRegion messages={queue(3)} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(3);
    vi.unstubAllGlobals();
  });

  // qa-breaker B22 on #4253: the Booth's height was a second reader of the window's height beside the app's. It raises the one the region reads, while it is mounted,
  // and the region answers at once.
  it('a page that asks raises the one height the region reads, followed as it mounts and goes', () => {
    vi.stubGlobal('innerHeight', 650);
    function Booth() {
      useOneToast(700);
      return null;
    }
    const { rerender } = render(<ToastRegion messages={queue(3)} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(3);
    rerender(
      <>
        <Booth />
        <ToastRegion messages={queue(3)} dismiss={vi.fn()} />
      </>,
    );
    expect(drawn()).toHaveLength(1);
    rerender(<ToastRegion messages={queue(3)} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(3);
    vi.unstubAllGlobals();
  });

  // qa-breaker B16 on #4253: a shrinking window sent the toast that had focus back to waiting.
  it('pickShownToasts: fewer places keep the toast that has focus', () => {
    const q = [failure(1), info(2), info(3)];
    expect(pickShownToasts(q, 1, new Set([1, 2, 3]), false, new Set([3])).map((m) => m.id)).toEqual([3]);
  });

  it("pickShownToasts: an undo's answer stands in front of an error and an older Undo, at once (#4781)", () => {
    const older = { ...info(1, 'Bookmark added.'), undo: { entry: 1 } };
    const answer = { ...info(3, 'Removed the last take.'), answer: true };
    const q = [older, failure(2), answer];
    expect(pickShownToasts(q, 1, new Set([1])).map((m) => m.id)).toEqual([3]);
    expect(pickShownToasts(q, 3, new Set([1, 2])).map((m) => m.id)).toEqual([3, 2, 1]);
  });

  it('pickShownToasts: the pointer holds the stack against a new answer, but not against the answer to the press that put it there (#4781)', () => {
    const older = { ...info(1, 'Bookmark added.'), undo: { entry: 1 } };
    const answer = { ...info(2, 'Removed the last take.'), answer: true };
    expect(pickShownToasts([older, answer], 1, new Set([1]), true).map((m) => m.id)).toEqual([1]);
    expect(pickShownToasts([older, { ...answer, pressed: true }], 1, new Set([1]), true).map((m) => m.id)).toEqual([2]);
    expect(pickShownToasts([older, { ...answer, pressed: true }], 1, new Set([1]), true, new Set([1])).map((m) => m.id)).toEqual([1]);
  });

  it("moves the keyboard from an undo's answer to the first button of the message that takes its place (#4817)", () => {
    const dismiss = vi.fn();
    const { rerender } = render(<ToastRegion messages={[{ ...info(1, 'Undone: Added a mark'), answer: true }]} dismiss={dismiss} />);
    screen.getByRole('button', { name: 'Dismiss message' }).focus();
    rerender(
      <ToastRegion messages={[{ ...info(2, 'Bookmark added.'), replaces: 1, action: { label: 'Undo', onAction: () => undefined } }]} dismiss={dismiss} />,
    );
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' }));
  });

  // qa-breaker B9 on #4253: Undo on the older of two delete toasts was refused and the toast went. Only the newest change's toast offers Undo.
  it('offers Undo only on the toast of the newest change', () => {
    const undo = (id: number, entry: number) => ({ ...info(id, `Deleted ${id}.`), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry } });
    const { rerender } = render(<ToastRegion messages={[undo(1, 10), undo(2, 11)]} dismiss={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    expect(within(screen.getByText('Deleted 2.').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Undo' })).toBeTruthy();
    // The newer one undone (it goes), the older one offers its Undo again.
    rerender(<ToastRegion messages={[undo(1, 10)]} dismiss={vi.fn()} />);
    expect(within(screen.getByText('Deleted 1.').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('pickShownToasts: a message raised again (`replaces`) keeps the place of the one it replaced', () => {
    const q = [info(1), info(2), info(3), { ...info(9, 'Again.'), replaces: 4 }];
    // 4 was showing with 1 and 2; its replacement, 9, keeps that place over 3, which waits.
    expect(pickShownToasts(q, 3, new Set([1, 2, 4])).map((m) => m.id)).toEqual([9, 2, 1]);
  });

  it('pickShownToasts: with fewer places an Undo outlives an offer, which outlives a notice', () => {
    const notice = info(1, 'Bookmark added.');
    const offer = { ...info(2, 'Check this recording?'), action: { label: 'Check recordings', onAction: vi.fn() } };
    const undo = { ...info(3, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 1 } };
    const showing = new Set([1, 2, 3]);
    expect(pickShownToasts([notice, offer, undo], 2, showing).map((m) => m.id)).toEqual([3, 2]);
    expect(pickShownToasts([notice, offer, undo], 1, showing).map((m) => m.id)).toEqual([3]);
  });

  it('pickShownToasts: errors first, newest first within each, and those showing keep their place', () => {
    const q = [info(1), info(2), failure(3), info(4), failure(5)];
    expect(pickShownToasts(q, 3, new Set()).map((m) => m.id)).toEqual([5, 3, 4]);
    // 5 takes the free place; 3 takes the place of the oldest showing plain notice (1).
    expect(pickShownToasts(q, 3, new Set([1, 2])).map((m) => m.id)).toEqual([5, 3, 2]);
    const offers = q.map((m) => (m.tone === 'info' ? { ...m, action: { label: 'Undo', onAction: () => undefined } } : m));
    // An offer is lower than an error: 3 takes the place of the oldest offer, 1.
    expect(pickShownToasts(offers, 3, new Set([1, 2])).map((m) => m.id)).toEqual([5, 3, 2]);
    // Fewer places (one over a dialog, or no room clear of the controls): the highest of those showing stays.
    expect(pickShownToasts(q, 1, new Set([1, 3])).map((m) => m.id)).toEqual([3]);
  });

  it('shows one toast at a time over an open dialog, an error first, then the newest as each goes', () => {
    document.documentElement.setAttribute('data-modal-open', '');
    try {
      const three = [info(1, 'First.'), failure(2, 'Second.'), info(3, 'Third.')];
      const { rerender } = render(<ToastRegion messages={three} dismiss={vi.fn()} />);
      expect(drawn()).toEqual(['Second.']);
      expect(screen.getByText('2 more')).toBeTruthy();
      rerender(<ToastRegion messages={[three[0]!, three[2]!]} dismiss={vi.fn()} />);
      expect(drawn()).toEqual(['Third.']);
      expect(screen.getByText('1 more')).toBeTruthy();
    } finally {
      document.documentElement.removeAttribute('data-modal-open');
    }
  });

  it('goes from a stack to one toast when a dialog opens, and back when it closes', async () => {
    render(<ToastRegion messages={queue(3)} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(3);
    act(() => document.documentElement.setAttribute('data-modal-open', ''));
    await act(async () => void (await Promise.resolve()));
    expect(drawn()).toEqual(['Note 1.']);
    act(() => document.documentElement.removeAttribute('data-modal-open'));
    await act(async () => void (await Promise.resolve()));
    expect(drawn()).toHaveLength(3);
  });

  it('stands an error above the information shown with it, whatever their order in the queue', () => {
    render(<ToastRegion messages={[failure(1, 'Could not save.'), info(2, 'Linked.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Could not save.', 'Linked.']);
  });

  it('a queued toast does not run its clock until it shows', () => {
    const dismiss = vi.fn();
    const all = queue(TOAST_STACK_MAX + 1);
    render(<ToastRegion messages={all} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS + 1));
    expect(dismiss).toHaveBeenCalledTimes(TOAST_STACK_MAX);
    // The newest show (#4246): the oldest is the one that waits.
    expect(dismiss).not.toHaveBeenCalledWith(1);
  });

  it('an Undo raised behind a full stack waits its turn and then shows for its whole time', () => {
    const dismiss = vi.fn();
    const errors = Array.from({ length: TOAST_STACK_MAX }, (_, i) => ({ ...failure(i + 1, `Could not save ${i + 1}.`), action: retry }));
    const undo = { ...info(99, 'Removed A.'), action: { label: 'Undo', onAction: vi.fn() } };
    const { rerender } = render(<ToastRegion messages={[...errors, undo]} dismiss={dismiss} />);
    expect(screen.queryByText('Removed A.', { selector: '[data-toast-text]' })).toBeNull();
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS + 1));
    expect(dismiss).not.toHaveBeenCalledWith(99);
    rerender(<ToastRegion messages={[undo]} dismiss={dismiss} />);
    dismiss.mockClear();
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 1));
    expect(dismiss).not.toHaveBeenCalled();
    expect(screen.getByText('Removed A.', { selector: '[data-toast-text]' })).toBeTruthy();
  });

  it('shows an error with its Retry and a count of the information waiting behind a full stack', () => {
    const errors = Array.from({ length: TOAST_STACK_MAX }, (_, i) => ({ ...failure(i + 1, `Could not save ${i + 1}.`), action: retry }));
    render(<ToastRegion messages={[...errors, info(9, 'Saved elsewhere.')]} dismiss={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(TOAST_STACK_MAX);
    expect(screen.queryByText('Saved elsewhere.', { selector: '[data-toast-text]' })).toBeNull();
    // The badge is a visual count; a screen reader hears the polite line.
    expect(screen.getByText('1 more').closest('[data-toast-more]')!.getAttribute('aria-hidden')).toBe('true');
    act(() => void vi.advanceTimersByTime(WAITING_SAY_MS));
    expect(document.querySelector('[data-toast-waiting]')?.textContent).toBe('1 more message waiting; the next shows when one closes.');
    expect(screen.getAllByRole('button', { name: 'Dismiss message' })).toHaveLength(TOAST_STACK_MAX);
  });
});

describe('a toast is never lost unseen, never pressed twice, and never takes a key it does not own (#4063)', () => {
  const retry = { label: 'Retry', onAction: vi.fn() };
  const drawnText = () => [...document.querySelectorAll('[data-toast-region] [data-tone]:not([hidden]) [data-toast-text]')].map((el) => el.textContent);

  it('errors queued past the stack each show for their whole time, the waiting one after the first goes', () => {
    const dismiss = vi.fn();
    const errors = Array.from({ length: TOAST_STACK_MAX + 1 }, (_, i) => ({ ...failure(i + 1, `Error ${i + 1}`), action: retry }));
    const { rerender } = render(<ToastRegion messages={errors} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS + 1));
    expect(dismiss).toHaveBeenCalledTimes(TOAST_STACK_MAX);
    rerender(<ToastRegion messages={errors.slice(TOAST_STACK_MAX)} dismiss={dismiss} />);
    expect(drawnText()).toEqual([`Error ${TOAST_STACK_MAX + 1}`]);
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS - 1));
    expect(dismiss).toHaveBeenCalledTimes(TOAST_STACK_MAX);
    expect(drawnText()).toEqual([`Error ${TOAST_STACK_MAX + 1}`]);
  });

  it('a message that waits is read out at once, without being drawn', () => {
    const shown = Array.from({ length: TOAST_STACK_MAX }, (_, i) => ({ ...failure(i + 1, `Error ${i + 1}.`), action: retry }));
    const { rerender } = render(<ToastRegion messages={shown} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[...shown, failure(8, 'Second error.'), info(9, 'A note.')]} dismiss={vi.fn()} />);
    const alert = document.querySelector('[role="alert"]')!;
    const status = document.querySelector('[role="status"]')!;
    expect([...alert.querySelectorAll('[data-toast-announce]')].map((el) => el.textContent)).toContain('Second error.');
    expect([...status.querySelectorAll('[data-toast-announce]')].map((el) => el.textContent)).toEqual(['A note.']);
    expect(drawnText()).toEqual(shown.map((m) => m.text).reverse());
  });

  // #4246 (screen reader): a queued toast was read twice, from its line while it waited and again when it was drawn.
  it('a message read out while it waited is not read again when it shows: its line stays, then goes, and the drawn toast is never hidden from the reader', () => {
    const shown = Array.from({ length: TOAST_STACK_MAX }, (_, i) => ({ ...failure(i + 1, `Error ${i + 1}.`), action: retry }));
    const waiting = failure(8, 'Second error.');
    const { rerender } = render(<ToastRegion messages={shown} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    rerender(<ToastRegion messages={[...shown, waiting]} dismiss={vi.fn()} />);
    const lines = () => [...document.querySelectorAll('[data-toast-announce]')].map((el) => el.textContent);
    expect(lines()).toEqual(['Second error.']);
    const line = document.querySelector('[data-toast-announce]');
    rerender(<ToastRegion messages={[shown[1]!, shown[2]!, waiting]} dismiss={vi.fn()} />);
    expect(drawnText()).toContain('Second error.');
    // The same line, not a new one: nothing was added for the reader to say again.
    expect(document.querySelector('[data-toast-announce]')).toBe(line);
    const text = screen.getByText('Second error.', { selector: '[data-toast-text]' });
    expect(text.closest('[aria-hidden]')).toBeNull();
    // Once it has shown, the line goes: the text is in the page once, in the drawn toast (screen-reader review of f49600f8e).
    act(() => void vi.advanceTimersByTime(LINE_KEEP_MS));
    expect(lines()).toEqual([]);
    expect(text.closest('[aria-hidden]')).toBeNull();
    // Its buttons are told apart by it.
    const dismiss = within(text.closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    expect(dismiss.getAttribute('aria-describedby')).toBe(text.id);
  });

  it('names the count for a screen reader, with the plural of the shared helper', () => {
    render(<ToastRegion messages={Array.from({ length: TOAST_STACK_MAX + 2 }, (_, i) => failure(i + 1))} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(WAITING_SAY_MS));
    expect(document.querySelector('[data-toast-waiting]')?.textContent).toBe('2 more messages waiting; the next shows when one closes.');
  });

  it.each(['Dismiss message', 'Retry'])('a key held down on %s presses it once: the repeats are cancelled', (name) => {
    const action = vi.fn();
    render(<ToastRegion messages={[{ ...failure(1, 'Held.'), action: { label: 'Retry', onAction: action } }]} dismiss={vi.fn()} />);
    const button = screen.getByRole('button', { name });
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('focus is handed back only after a held key comes up', () => {
    render(
      <>
        <button>Page</button>
        <ToastRegion messages={[{ ...failure(1, 'Held.'), action: retry }]} dismiss={vi.fn()} />
      </>,
    );
    const page = screen.getByText('Page');
    page.focus();
    const dismissButton = screen.getByRole('button', { name: 'Dismiss message' });
    dismissButton.focus();
    fireEvent.keyDown(dismissButton, { key: 'Enter' });
    fireEvent.click(dismissButton, { detail: 0 });
    act(() => void vi.advanceTimersByTime(1_000));
    expect(document.activeElement).toBe(dismissButton);
    fireEvent.keyUp(dismissButton, { key: 'Enter' });
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).toBe(page);
  });

  it('the second click of a double click does nothing: the toast above slid down under the pointer', () => {
    const first = vi.fn();
    const second = vi.fn();
    const a = { ...failure(1, 'Alpha'), action: { label: 'Retry', onAction: first } };
    const b = { ...failure(2, 'Beta'), action: { label: 'Retry', onAction: second } };
    const dismiss = vi.fn();
    const { rerender } = render(<ToastRegion messages={[a, b]} dismiss={dismiss} />);
    const alpha = screen.getByText('Alpha').closest('[data-tone]') as HTMLElement;
    fireEvent.click(within(alpha).getByRole('button', { name: 'Retry' }), { detail: 1 });
    expect(first).toHaveBeenCalledTimes(1);
    rerender(<ToastRegion messages={[b]} dismiss={dismiss} />);
    // Alpha, the bottom toast, went and Beta slid down under the pointer: the second click of the double click lands on it.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }), { detail: 2 });
    expect(second).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }), { detail: 1 });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('a keyboard action whose origin is gone puts focus on a toast still showing, else on <main>', () => {
    document.body.insertAdjacentHTML('beforeend', '<main id="main-content" tabindex="-1"></main>');
    try {
      const gone = document.createElement('button');
      document.body.append(gone);
      gone.focus();
      const a = failure(1, 'Alpha');
      const { rerender } = render(<ToastRegion messages={[a, failure(2, 'Beta')]} dismiss={vi.fn()} />);
      const dismissButton = within(screen.getByText('Alpha').closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
      dismissButton.focus();
      gone.remove();
      fireEvent.click(dismissButton, { detail: 0 });
      rerender(<ToastRegion messages={[failure(2, 'Beta')]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(10));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
      const only = screen.getByRole('button', { name: 'Dismiss message' });
      only.focus();
      fireEvent.click(only, { detail: 0 });
      rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(10));
      expect(document.activeElement).toBe(document.getElementById('main-content'));
    } finally {
      document.getElementById('main-content')?.remove();
    }
  });

  it('every repeat of a key is cancelled, wherever focus has gone, after a key pressed a toast button, until a key comes up', () => {
    render(
      <>
        <button>Page</button>
        <ToastRegion messages={[{ ...failure(1, 'Held.'), action: retry }]} dismiss={vi.fn()} />
      </>,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Retry' }), { key: 'Enter' });
    const page = screen.getByText('Page');
    expect(fireEvent.keyDown(page, { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.keyUp(page, { key: 'Enter' });
    expect(fireEvent.keyDown(page, { key: 'Enter', repeat: true })).toBe(true);
  });

  it('the same message raised again while its toast has focus puts focus on the toast that replaced it, never on <body>', () => {
    const { rerender } = render(<ToastRegion messages={[failure(1, 'Same.')]} dismiss={vi.fn()} />);
    screen.getByRole('button', { name: 'Dismiss message' }).focus();
    rerender(<ToastRegion messages={[{ ...failure(2, 'Same.'), replaces: 1 }]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Dismiss message' }));
  });

  it.each(['Retry', 'Dismiss message'])(
    'the same message raised again while its %s has focus keeps focus on that control of the replacing toast, not on the control focus came from',
    (name) => {
      const retry = retryAction(vi.fn());
      const { rerender } = render(
        <>
          <button>Page</button>
          <ToastRegion messages={[{ ...failure(1, 'Same.'), action: retry }]} dismiss={vi.fn()} />
        </>,
      );
      const page = screen.getByText('Page');
      page.focus();
      const target = screen.getByRole('button', { name });
      fireEvent.focus(target, { relatedTarget: page });
      target.focus();
      rerender(
        <>
          <button>Page</button>
          <ToastRegion messages={[{ ...failure(2, 'Same.'), action: retry, replaces: 1 }]} dismiss={vi.fn()} />
        </>,
      );
      act(() => void vi.advanceTimersByTime(10));
      expect(document.activeElement).toBe(screen.getByRole('button', { name }));
    },
  );
});

describe('screen-reader and keyboard walkthroughs of #4253, third round', () => {
  // F: "Check this recording" stood above "Take saved" when it came second, and F6 reached it first.
  it('stands an Undo above a newer offer: the result first, and F6 reaches it first', () => {
    const saved: ToastMessage = { ...info(1, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 1 } };
    const offer: ToastMessage = { ...info(2, 'Check this recording?'), action: { label: 'Check recordings', onAction: vi.fn() } };
    render(<ToastRegion messages={[saved, offer]} dismiss={vi.fn()} />);
    const standing = [...document.querySelectorAll<HTMLElement>('[data-toast-region] [data-tone]')].sort(
      (a, b) => Number(a.dataset.toastPlace) - Number(b.dataset.toastPlace),
    );
    expect(standing.map((t) => t.querySelector('[data-toast-text]')?.textContent)).toEqual(['Take saved', 'Check this recording?']);
    focusToasts();
    expect(document.activeElement?.textContent).toBe('Undo');
  });

  // G: "Take saved" ran into "Undo". A message without its own full stop gets one a screen reader pauses at.
  it('puts a full stop a screen reader reads between a message and its button', () => {
    render(<ToastRegion messages={[{ ...info(1, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    const toast = document.querySelector('[data-toast-region] [data-tone]')!;
    expect(toast.querySelector('[data-toast-text]')?.textContent).toBe('Take saved');
    expect(toast.textContent).toMatch(/^Take saved\.Undo/);
  });

  // Keyboard 2: after two toasts were dismissed one after the other, focus was left on <main>, not where the narrator was before F6.
  it('dismissing every toast in turn hands focus back to where it was before the stack', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const dismiss = vi.fn();
    const { rerender } = render(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.')]} dismiss={dismiss} />);
    origin.focus();
    focusToasts();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    rerender(<ToastRegion messages={[info(1, 'One.')]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement?.closest('[data-toast-region]')).not.toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    rerender(<ToastRegion messages={[]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement).toBe(origin);
  });

  // Keyboard 3: over a dialog, Escape on the toast sent focus to the dialog's Cancel while a toast that had waited came up, and the next Escape closed the dialog.
  it('a dismissal goes to a toast that has just come up rather than back into the dialog', () => {
    const question = document.createElement('div');
    question.setAttribute('role', 'alertdialog');
    question.innerHTML = '<button data-stay-button>Cancel</button><button>Delete</button>';
    document.body.append(question);
    const dismiss = vi.fn();
    const { rerender } = render(<ToastRegion messages={[failure(1, 'Could not save.')]} dismiss={dismiss} />);
    (question.firstElementChild as HTMLElement).focus();
    focusToasts();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    rerender(<ToastRegion messages={[failure(2, 'Could not read the folder.')]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent).toBe('Could not read the folder.');
  });

  // Keyboard 4: nothing on screen said a keyboard could reach the toasts. The top toast shows the key while focus is outside the stack.
  it("shows the key that reaches the toasts on the top toast, the narrator's own, while focus is outside the stack", () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    render(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.')]} dismiss={vi.fn()} />);
    origin.focus();
    const keys = () => [...document.querySelectorAll('[data-toast-focus-key]')];
    expect(keys()).toHaveLength(1);
    expect(keys()[0]!.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent).toBe('Two.');
    expect(keys()[0]!.textContent).toContain('F6');
    expect(keys()[0]!.getAttribute('aria-hidden')).toBe('true');
    act(() => void focusToasts());
    // Not drawn while focus is in the stack, but it keeps its room: nothing moves under a press.
    expect(keys()).toHaveLength(1);
    expect(keys()[0]!.className).toContain('invisible');
    act(() => void leaveToasts());
    expect(keys()[0]!.className).not.toContain('invisible');
    act(() => setToastFocusKeys(['F7']));
    expect(keys()[0]!.textContent).toContain('F7');
    act(() => setToastFocusKeys([]));
    expect(keys()).toHaveLength(0);
    act(() => setToastFocusKeys(['F6']));
  });

  // D: Undo pressed from the keys sent focus to <main>: the Booth's Record was off until the take had gone. It goes back to Record once Record takes it.
  it('hands focus back to the control it came from once that control can take it', () => {
    const origin = document.createElement('button');
    origin.id = 'brec';
    document.body.append(origin);
    const { rerender } = render(<ToastRegion messages={[{ ...info(1, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    origin.focus();
    const undo = screen.getByRole('button', { name: 'Undo' });
    act(() => undo.focus());
    origin.disabled = true;
    fireEvent.click(undo, { detail: 0 });
    rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS + 10));
    expect(document.activeElement).not.toBe(origin);
    origin.disabled = false;
    act(() => void vi.advanceTimersByTime(200));
    expect(document.activeElement).toBe(origin);
  });
});

describe('qa-breaker and TypeScript review of ebc0c6ecb on #4253', () => {
  const drawn = () => [...document.querySelectorAll('[data-toast-region] [data-tone] [data-toast-text]')].map((el) => el.textContent);
  // B21: with the pointer on the stack, the jump menu took every toast away; the stack stayed frozen with nothing in it, and no toast ever showed again.
  it('a frozen stack with nothing shown lets toasts join', () => {
    const queue3 = [info(1), info(2), failure(3)];
    expect(pickShownToasts(queue3, 3, new Set(), true).map((m) => m.id)).toEqual([3, 2, 1]);
  });

  it('the stack held under the pointer gives the toasts back after a layer they wait behind has closed', () => {
    const { rerender } = render(<ToastRegion messages={[info(1), failure(2)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    fireEvent.pointerMove(region);
    expect(region.hasAttribute('data-toast-held')).toBe(true);
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    document.body.append(menu);
    act(() => void vi.advanceTimersByTime(600));
    expect(drawn()).toHaveLength(0);
    menu.remove();
    act(() => void vi.advanceTimersByTime(600));
    rerender(<ToastRegion messages={[info(1), failure(2)]} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(2);
    // Still held under the pointer that did not move (keyboard walkthrough of 63f4f82c4: their time ran on), until it moves anywhere off the stack.
    expect(region.hasAttribute('data-toast-held')).toBe(true);
    fireEvent.pointerMove(document.body);
    expect(region.hasAttribute('data-toast-held')).toBe(false);
  });

  // B14: a toast sent back to wait and drawn again started its time over: "Saved part 2." showed for 10 s of its 5.
  it('a toast drawn again goes on from the time it had shown', () => {
    const dismiss = vi.fn();
    const notes = [info(1, 'Saved part 2.'), info(2), info(3)];
    const { rerender } = render(<ToastRegion messages={notes} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 1500));
    // An error takes its place for a moment, then goes.
    rerender(<ToastRegion messages={[...notes, failure(9)]} dismiss={dismiss} />);
    expect(drawn()).not.toContain('Saved part 2.');
    rerender(<ToastRegion messages={notes} dismiss={dismiss} />);
    expect(drawn()).toContain('Saved part 2.');
    act(() => void vi.advanceTimersByTime(1600));
    expect(dismiss).toHaveBeenCalledWith(1);
  });

  // M1: an error that came while the pointer rested on the stack was neither drawn nor read out until the pointer left.
  it('an error that arrives under a resting pointer is read out while it waits', () => {
    const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    fireEvent.pointerMove(document.querySelector('[data-toast-region]')!);
    rerender(<ToastRegion messages={[info(1), failure(2, 'Could not save.')]} dismiss={vi.fn()} />);
    expect(drawn()).toEqual(['Message 1']);
    expect([...document.querySelectorAll('[role="alert"] [data-toast-announce]')].map((el) => el.textContent)).toEqual(['Could not save.']);
  });

  // M2: an error raised while the jump menu was open was not read out, only "1 more message waiting".
  it('an error raised while every toast waits behind the jump menu is read out', () => {
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    document.body.append(menu);
    const { rerender } = render(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    rerender(<ToastRegion messages={[failure(1, 'Export failed.')]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(600));
    expect(drawn()).toHaveLength(0);
    expect([...document.querySelectorAll('[role="alert"] [data-toast-announce]')].map((el) => el.textContent)).toEqual(['Export failed.']);
  });
});

describe('TypeScript review of ebc0c6ecb on #4253: the rules each mutant broke', () => {
  const queue = (count: number) => Array.from({ length: count }, (_, i) => info(i + 1, `Note ${i + 1}.`));
  const drawn = () => [...document.querySelectorAll('[data-toast-region] [data-tone] [data-toast-text]')].map((el) => el.textContent);

  // hv-a: the hold was let go whenever the stack changed, though the pointer was still on it (qa-breaker B13).
  it('keeps the hold when a toast leaves while the pointer is still on the stack', () => {
    const { rerender } = render(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    fireEvent.pointerMove(region);
    const matches = region.matches.bind(region);
    vi.spyOn(region, 'matches').mockImplementation((selector: string) => selector === ':hover' || matches(selector));
    rerender(<ToastRegion messages={[info(2)]} dismiss={vi.fn()} />);
    expect(region.hasAttribute('data-toast-held')).toBe(true);
  });

  // cb-e: a toast arriving under a resting pointer changed the count, which widened the top toast and moved it (qa-breaker B12).
  it('keeps the waiting count as it was while the pointer rests on the stack', () => {
    const notes = queue(TOAST_STACK_MAX + 1);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    fireEvent.pointerMove(document.querySelector('[data-toast-region]')!);
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('1 more');
    rerender(<ToastRegion messages={[...notes, info(20)]} dismiss={vi.fn()} />);
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('1 more');
  });

  // oor-b: a jump menu that is in the page but not drawn holds nothing.
  it('a layer the toasts wait behind holds them only while it is drawn', () => {
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    document.body.append(menu);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(600));
    expect(drawn()).toEqual(['Message 1']);
  });

  // pk-d: an Undo took the place of the oldest toast, an offer, rather than the plain notice of the lowest rank.
  it('a higher rank takes the place of the lowest-ranked toast, not the oldest', () => {
    const offer: ToastMessage = { ...info(1, 'Check it?'), action: { label: 'Check', onAction: vi.fn() } };
    const plain = info(2, 'Saved.');
    const undo: ToastMessage = { ...info(3, 'Deleted.'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 3 } };
    expect(pickShownToasts([offer, plain, undo], 2, new Set([1, 2])).map((m) => m.id)).toEqual([3, 1]);
  });

  // Over a dialog one toast shows: of two removals, the older one stood alone, and it offers no Undo (only the newest change does). An older change's toast ranks as a notice.
  it('keeps the toast of the newest change when places shrink: the older Undo toast ranks as a notice', () => {
    const older: ToastMessage = { ...info(1, 'Removed Mile.'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 1 } };
    const newer: ToastMessage = { ...info(2, 'Removed Mile2.'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 2 } };
    expect(pickShownToasts([older, newer], 1, new Set([1, 2])).map((m) => m.id)).toEqual([2]);
  });

  // nb-b: a dismissal by key went to the toast above rather than the one below, which takes its place.
  it('a dismissal by key goes to the toast below, which takes its place', () => {
    const dismiss = vi.fn();
    const three = [info(1, 'One.'), info(2, 'Two.'), info(3, 'Three.')];
    const { rerender } = render(<ToastRegion messages={three} dismiss={dismiss} />);
    const middle = screen.getByText('Two.', { selector: '[data-toast-text]' }).closest('[data-tone]')!;
    const button = within(middle as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    act(() => button.focus());
    fireEvent.keyDown(button, { key: 'Escape' });
    rerender(<ToastRegion messages={[three[0]!, three[2]!]} dismiss={dismiss} />);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent).toBe('One.');
  });

  // f6-l: Tab past the last toast goes on to the control after where focus was before F6 (keyboard walkthrough of f49600f8e); Shift+Tab before the first goes back to it.
  it('Tab past the last toast goes on past where focus was, and Shift+Tab before the first goes back to it', () => {
    const origin = document.createElement('button');
    const after = document.createElement('button');
    document.body.append(origin, after);
    render(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.')]} dismiss={vi.fn()} />);
    const stops = () => [...document.querySelectorAll<HTMLElement>('[data-toast-region] button')];
    origin.focus();
    focusToasts();
    act(() => stops().at(-1)!.focus());
    fireEvent.keyDown(stops().at(-1)!, { key: 'Tab' });
    expect(document.activeElement).toBe(after);
    after.remove();
    origin.focus();
    focusToasts();
    act(() => stops()[0]!.focus());
    fireEvent.keyDown(stops()[0]!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(origin);
  });
});

describe('screen-reader walkthrough of 63f4f82c4 on #4253', () => {
  const queue = (count: number) => Array.from({ length: count }, (_, i) => info(i + 1, `Note ${i + 1}.`));
  // A: a toast already read out was read again whenever a new toast reordered the stack (its node was moved in its live region): a new take read "Removed the last take." again.
  it('moves no drawn toast and no read-out line in the DOM when a new toast reorders the stack', () => {
    const removed = info(1, 'Removed the last take.');
    const { rerender } = render(<ToastRegion messages={[removed]} dismiss={vi.fn()} />);
    const node = document.querySelector('[data-toast-id="1"]')!;
    const status = node.parentElement!;
    const before = [...status.children];
    const saved: ToastMessage = { ...info(2, 'Take saved'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 2 } };
    rerender(<ToastRegion messages={[removed, saved]} dismiss={vi.fn()} />);
    // The Undo stands on top (its place), but the older node is where it was, the new one went in before it: nothing was taken out and put back.
    expect(document.querySelector('[data-toast-id="1"]')).toBe(node);
    expect(before.every((child) => child.isConnected)).toBe(true);
    expect(node.previousElementSibling?.getAttribute('data-toast-id')).toBe('2');
    expect(Number((document.querySelector('[data-toast-id="2"]') as HTMLElement).dataset.toastPlace)).toBe(0);
    expect(Number((node as HTMLElement).dataset.toastPlace)).toBe(1);
  });

  // C: a burst read "1 more", "2 more", "3 more" within 15 ms. One count, once it has settled.
  it('reads one count for a burst', () => {
    const notes = queue(TOAST_STACK_MAX);
    const { rerender } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    for (let n = 1; n <= 3; n += 1) {
      rerender(<ToastRegion messages={[...notes, ...Array.from({ length: n }, (_, i) => info(10 + i))]} dismiss={vi.fn()} />);
      act(() => void vi.advanceTimersByTime(5));
    }
    expect(document.querySelector('[data-toast-waiting]')).toBeNull();
    act(() => void vi.advanceTimersByTime(WAITING_SAY_MS));
    expect([...document.querySelectorAll('[data-toast-waiting]')].map((el) => el.textContent)).toEqual([
      '3 more messages waiting; the next shows when one closes.',
    ]);
  });

  // E: Shift+F6 from the second toast went to the page. It goes to the toast above first.
  it('Shift+F6 goes to the toast above, then back to where focus was', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    render(<ToastRegion messages={[info(1, 'One.'), info(2, 'Two.')]} dismiss={vi.fn()} />);
    origin.focus();
    focusToasts();
    focusToasts();
    expect(document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent).toBe('One.');
    focusPreviousToast();
    expect(document.activeElement?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent).toBe('Two.');
    focusPreviousToast();
    expect(document.activeElement).toBe(origin);
  });
});

describe('TypeScript review of 63f4f82c4 on #4253', () => {
  const drawn = () => [...document.querySelectorAll('[data-toast-region] [data-tone] [data-toast-text]')].map((el) => el.textContent);
  const waitLayer = () => {
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    document.body.append(menu);
    return menu;
  };

  // MEDIUM 1: F6 behind the jump menu was taken and moved nothing, then took focus once the menu closed. It is left alone there.
  it('F6 behind the jump menu leaves the key alone and asks nothing for later', () => {
    const origin = document.createElement('button');
    document.body.append(origin);
    const menu = waitLayer();
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(600));
    expect(drawn()).toHaveLength(0);
    origin.focus();
    expect(focusToasts()).toBe(false);
    menu.remove();
    act(() => void vi.advanceTimersByTime(600));
    expect(document.activeElement).toBe(origin);
  });

  // r2: an older change's Undo toast offers no Undo, so it ranks below an offer, as a plain notice does.
  it("ranks an older change's Undo toast below an offer", () => {
    const offer: ToastMessage = { ...info(1, 'Check it?'), action: { label: 'Check', onAction: vi.fn() } };
    const older: ToastMessage = { ...info(2, 'Removed A.'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 2 } };
    const newer: ToastMessage = { ...info(3, 'Removed B.'), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 3 } };
    expect(pickShownToasts([offer, older, newer], 2, new Set()).map((m) => m.id)).toEqual([3, 1]);
  });

  // s2, s3: the app's own height is 500 px: one toast below it, three from it.
  it('shows one toast below 500 px of window height and three from it', () => {
    const notes = Array.from({ length: 3 }, (_, i) => info(i + 1));
    vi.stubGlobal('innerHeight', 499);
    const { unmount } = render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(1);
    unmount();
    vi.stubGlobal('innerHeight', 500);
    render(<ToastRegion messages={notes} dismiss={vi.fn()} />);
    expect(drawn()).toHaveLength(3);
    vi.unstubAllGlobals();
  });

  // g6-g10: F6 from a menu takes focus back when the closing menu hands it to its opener; a key pressed meanwhile cancels that.
  it('after F6 from a menu, takes focus back from the opener once, unless a key was pressed', () => {
    const opener = document.createElement('button');
    opener.setAttribute('aria-haspopup', 'menu');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(opener, menu);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    item.focus();
    focusToasts();
    const toastButton = document.activeElement;
    expect(toastButton?.closest('[data-toast-region]')).not.toBeNull();
    // The menu closes and hands focus to its opener.
    opener.focus();
    act(() => void vi.advanceTimersByTime(60));
    expect(document.activeElement).toBe(toastButton);
    // Again, but the narrator presses a key before the menu hands focus back: that move is theirs.
    item.focus();
    focusToasts();
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    opener.focus();
    act(() => void vi.advanceTimersByTime(60));
    expect(document.activeElement).toBe(opener);
  });
});

describe('qa-breaker on 63f4f82c4 (#4253)', () => {
  // B23: the toast under a resting pointer was removed by a key; no leave came, and the stack stayed held for good.
  it('a pointer moving or pressing outside the region ends the hold whatever left the stack', () => {
    const { rerender } = render(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    fireEvent.pointerMove(region);
    expect(region.hasAttribute('data-toast-held')).toBe(true);
    // The toast under the pointer goes by a key: no leave.
    rerender(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    fireEvent.pointerMove(region);
    fireEvent.pointerMove(document.body);
    expect(region.hasAttribute('data-toast-held')).toBe(false);
    fireEvent.pointerMove(region);
    fireEvent.pointerDown(document.body);
    expect(region.hasAttribute('data-toast-held')).toBe(false);
  });
});

describe('the last review round on 2145a9bfe (#4253)', () => {
  const textOf = (el: Element | null) => el?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent;

  // M3 (n29): after F6 from a menu, focus that the page or the narrator put on another control is not taken back.
  it("after F6 from a menu, leaves focus on a control that is not the menu's opener", () => {
    const other = document.createElement('button');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(other, menu);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    item.focus();
    focusToasts();
    other.focus();
    act(() => void vi.advanceTimersByTime(60));
    expect(document.activeElement).toBe(other);
  });

  // B28, n11, n31: the DOM, and so browse mode and Tab, follow the order the stack stands in, also where rank and age differ (an older offer above a newer notice).
  it('holds the toasts in the DOM in the order they stand, and Tab walks them so', () => {
    const offer: ToastMessage = { ...info(1, 'Offer A.'), action: { label: 'Check', onAction: vi.fn() } };
    render(<ToastRegion messages={[offer, info(2, 'Notice B.')]} dismiss={vi.fn()} />);
    const toasts = [...document.querySelectorAll<HTMLElement>('[data-toast-region] [data-tone]')];
    expect(toasts.map((t) => textOf(t))).toEqual(['Offer A.', 'Notice B.']);
    expect(toasts.map((t) => t.dataset.toastPlace)).toEqual(['0', '1']);
    const stops = [...document.querySelectorAll<HTMLElement>('[data-toast-region] button')];
    act(() => stops[0]!.focus());
    fireEvent.keyDown(stops[0]!, { key: 'Tab' });
    expect(document.activeElement).toBe(stops[1]);
    fireEvent.keyDown(stops[1]!, { key: 'Tab' });
    expect(textOf(document.activeElement)).toBe('Notice B.');
  });

  // M1, B31: behind the jump menu F6 is left alone, so the waiting line names no key there.
  it('the waiting line names no key while the toasts wait behind the jump menu', () => {
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    document.body.append(menu);
    render(<ToastRegion messages={[info(1), failure(2)]} dismiss={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(600));
    act(() => void vi.advanceTimersByTime(WAITING_SAY_MS));
    expect(document.querySelector('[data-toast-waiting]')?.textContent).toBe('2 messages waiting.');
  });

  // B30: from a text field a plain F6 is the field's: the caps are not drawn there.
  it('draws the focus-key caps only where the key works', () => {
    const field = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(field, button);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    act(() => button.focus());
    expect(document.querySelector('[data-toast-focus-key]')!.className).not.toContain('invisible');
    act(() => field.focus());
    // Not drawn, but its room kept, so a click that moves focus from the field does not move the buttons under it.
    expect(document.querySelector('[data-toast-focus-key]')!.className).toContain('invisible');
  });

  // B33: the compact text is whole only in its tooltip, outside the region: the pointer there keeps the stack held.
  it("a pointer on a toast's tooltip keeps the stack held", () => {
    render(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    fireEvent.pointerMove(region);
    const tip = document.createElement('div');
    tip.setAttribute('role', 'tooltip');
    document.body.append(tip);
    // A tooltip of the page's own (its trigger is not in the stack) ends the hold like any other place (TypeScript review of f49600f8e).
    fireEvent.pointerMove(tip);
    expect(region.hasAttribute('data-toast-held')).toBe(false);
    fireEvent.pointerMove(region);
    const trigger = region.querySelector('[data-toast-text]')!;
    trigger.setAttribute('data-popup-open', '');
    fireEvent.pointerMove(tip);
    expect(region.hasAttribute('data-toast-held')).toBe(true);
    fireEvent.pointerMove(document.body);
    expect(region.hasAttribute('data-toast-held')).toBe(false);
    tip.remove();
  });
});

describe('the final review round on f49600f8e (#4253)', () => {
  const textOf = (el: Element | null) => el?.closest('[data-tone]')?.querySelector('[data-toast-text]')?.textContent;
  const undoFor = (id: number, entry: number, text: string): ToastMessage => ({
    ...info(id, text),
    action: { label: 'Undo', onAction: vi.fn() },
    undo: { entry },
  });
  afterEach(() => {
    act(() => setToastFocusKeys(['F6']));
    window.history.replaceState(null, '', '/');
  });

  // B-2: a toast that changes place is moved in the DOM; the button with focus keeps it, in the same commit.
  it('a reorder that moves the focused toast keeps focus on the same button', () => {
    const plain = info(2, 'Plain.');
    const { rerender } = render(<ToastRegion messages={[undoFor(1, 1, 'Cut.'), plain]} dismiss={vi.fn()} />);
    const cut = () => screen.getByText('Cut.', { selector: '[data-toast-text]' }).closest('[data-tone]') as HTMLElement;
    const dismiss = within(cut()).getByRole('button', { name: 'Dismiss message' });
    act(() => dismiss.focus());
    const placeBefore = cut().dataset.toastPlace;
    // A newer change: its Undo stands on top and "Cut." becomes an older notice, ranked with "Plain.": the stack is ordered again.
    rerender(<ToastRegion messages={[undoFor(1, 1, 'Cut.'), plain, undoFor(3, 2, 'Moved.')]} dismiss={vi.fn()} />);
    expect(cut().dataset.toastPlace).not.toBe(placeBefore);
    expect(document.activeElement).toBe(dismiss);
  });

  // B32 at the picker: with focus in the stack, a toast joins only above the focused one; one that would stand below waits until focus leaves.
  it('pickShownToasts: with a kept toast, only toasts that stand above it join or take a place', () => {
    const newest = undoFor(1, 1, 'Cut.');
    const later = info(2, 'Saved.');
    expect(pickShownToasts([newest, later], 3, new Set([1]), false, new Set([1])).map((m) => m.id)).toEqual([1]);
    expect(pickShownToasts([newest, later], 3, new Set([1]), false).map((m) => m.id)).toEqual([1, 2]);
    expect(pickShownToasts([newest, failure(3, 'Failed.')], 3, new Set([1]), false, new Set([1])).map((m) => m.id)).toEqual([3, 1]);
  });

  // B29 (l1, l2): after the jump menu, focus goes back to the toast it left only when no page was picked in the menu.
  it.each([
    ['a page was picked: focus stays where the page put it', true],
    ['the menu was closed on the same page: focus goes back to the toast', false],
  ])('after the jump menu, %s', async (_, moved) => {
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    const dismiss = screen.getByRole('button', { name: 'Dismiss message' });
    act(() => dismiss.focus());
    const menu = document.createElement('div');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    const search = document.createElement('input');
    menu.append(search);
    document.body.append(menu);
    act(() => search.focus());
    await act(async () => void vi.advanceTimersByTime(600));
    if (moved) window.history.pushState(null, '', '/other-page');
    menu.remove();
    await act(async () => void vi.advanceTimersByTime(600));
    if (moved) expect(document.activeElement?.closest('[data-toast-region]')).toBeNull();
    else expect(textOf(document.activeElement)).toBe('One.');
  });

  // a2, a3, a5 and the lesser review: F6 is named on the button it lands on, the top toast's first, and nowhere else; not while typing; not with no key.
  it("names F6 in aria-keyshortcuts only on the top toast's first button, not while typing, and not with no key", () => {
    const { rerender } = render(<ToastRegion messages={[info(1, 'Below.'), info(2, 'Top.')]} dismiss={vi.fn()} />);
    const dismissOf = (text: string) =>
      within(screen.getByText(text, { selector: '[data-toast-text]' }).closest('[data-tone]') as HTMLElement).getByRole('button', { name: 'Dismiss message' });
    expect(dismissOf('Top.').getAttribute('aria-keyshortcuts')).toBe('F6');
    expect(dismissOf('Below.').getAttribute('aria-keyshortcuts')).toBeNull();
    // With an action, the action is where F6 lands: Dismiss names nothing.
    rerender(<ToastRegion messages={[info(1, 'Below.'), { ...info(2, 'Top.'), action: { label: 'Check', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    const check = () => screen.getByRole('button', { name: /Check/ });
    expect(check().getAttribute('aria-keyshortcuts')).toBe('F6');
    expect(dismissOf('Top.').getAttribute('aria-keyshortcuts')).toBeNull();
    const field = document.createElement('input');
    document.body.append(field);
    act(() => field.focus());
    expect(check().getAttribute('aria-keyshortcuts')).toBeNull();
    act(() => field.blur());
    field.remove();
    act(() => setToastFocusKeys([]));
    expect(check().getAttribute('aria-keyshortcuts')).toBeNull();
  });

  // a4: a change to the spoken form alone (the same keys) still reaches the toasts.
  it('setToastFocusKeys tells the toasts when only the aria form changes', () => {
    render(<ToastRegion messages={[info(1, 'Top.')]} dismiss={vi.fn()} />);
    act(() => setToastFocusKeys(['Ctrl', 'F6'], 'Control+F6'));
    expect(screen.getByRole('button', { name: 'Dismiss message' }).getAttribute('aria-keyshortcuts')).toBe('Control+F6');
    act(() => setToastFocusKeys(['Ctrl', 'F6'], 'Meta+F6'));
    expect(screen.getByRole('button', { name: 'Dismiss message' }).getAttribute('aria-keyshortcuts')).toBe('Meta+F6');
  });

  // f3, f4, f5: after F6 from a menu, focus a closing menu hands back (to <body>, to <main>, to the menu's opener) goes to the toast again.
  it.each(['body', 'main', 'opener'] as const)('after F6 from a menu, focus handed back to %s goes to the toast', (to) => {
    const main = document.createElement('main');
    main.id = 'main-content';
    main.tabIndex = -1;
    const opener = document.createElement('button');
    opener.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(main, opener, menu);
    render(<ToastRegion messages={[info(1, 'One.')]} dismiss={vi.fn()} />);
    item.focus();
    focusToasts();
    if (to === 'body') (document.activeElement as HTMLElement).blur();
    else if (to === 'main') main.focus();
    else opener.focus();
    act(() => void vi.advanceTimersByTime(60));
    expect(textOf(document.activeElement)).toBe('One.');
    main.remove();
    opener.remove();
    menu.remove();
  });
});
