// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '../components/primitives/Dialog';
import { ACTION_FOCUS_MS, TOAST_ERROR_MS, TOAST_INFO_MS } from '../components/primitives/Toast';
import { OverlayHost } from './OverlayHost';
import { OverlayProvider, useOverlay } from './OverlayProvider';
import { createOverlayService, UNDO_FAILED, type OverlayService } from './overlayService';
import { outwaitEcho } from '../components/primitives/outwaitEcho';
import { installTestClock } from '../test/fakeClock';

let service: OverlayService;
beforeEach(() => {
  service = createOverlayService();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mount = () =>
  render(
    <main tabIndex={-1}>
      <button>Page button</button>
      <OverlayHost service={service} />
    </main>,
  );

const ask = () => service.confirm({ title: 'Delete the take?', body: 'It cannot be brought back.', confirmLabel: 'Delete take' });

describe('overlay.confirm', () => {
  it('confirm-resolves-with-the-answer: renders the alert dialog and resolves true on confirm', async () => {
    mount();
    const answer = ask();
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete the take?' });
    expect(within(dialog).getByText('It cannot be brought back.')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete take' }));
    await expect(answer).resolves.toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('resolves false on Cancel and on Escape', async () => {
    mount();
    const cancelled = ask();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(cancelled).resolves.toBe(false);

    const escaped = ask();
    await screen.findByRole('alertdialog');
    await userEvent.keyboard('{Escape}');
    await expect(escaped).resolves.toBe(false);
  });

  // docs/design/design-system.md#base-ui-wrappers: a press on the backdrop of a confirm never answers it, so an accidental click cannot discard the question. The issue
  // lists the backdrop beside Cancel and Escape; the primitive is the authority and the service adds no dismissal of its own.
  it('confirm-names-its-way-out: a cancelLabel replaces Cancel ("Keep recording", the Booth\'s leave question) and still declines', async () => {
    mount();
    const answer = service.confirm({ title: 'Stop recording?', body: 'Leaving stops it.', confirmLabel: 'Stop and leave', cancelLabel: 'Keep recording' });
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep recording' }));
    await expect(answer).resolves.toBe(false);
  });

  it('leaves a confirm waiting when the backdrop is pressed (the primitive ignores it)', async () => {
    mount();
    let settled = false;
    void ask().then(() => (settled = true));
    await screen.findByRole('alertdialog');
    await outwaitEcho();
    await userEvent.click(document.querySelector('[data-dialog-backdrop]')!);
    await act(async () => void (await Promise.resolve()));
    expect(settled).toBe(false);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('closes a dialog spec that declares dismissOnOutsidePress when the backdrop is pressed, and keeps a form that declares false (issue 1706)', async () => {
    mount();
    service.open({ kind: 'dialog', title: 'Detail view', dismissOnOutsidePress: true, render: () => <p>Read only</p> });
    await screen.findByRole('dialog', { name: 'Detail view' });
    await outwaitEcho();
    await userEvent.click(document.querySelector('[data-dialog-backdrop]')!);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Detail view' })).toBeNull());

    service.open({
      kind: 'dialog',
      title: 'Add milestone',
      dismissOnOutsidePress: false,
      render: () => <input aria-label="Name" />,
    });
    await screen.findByRole('dialog', { name: 'Add milestone' });
    await outwaitEcho();
    await userEvent.click(document.querySelector('[data-dialog-backdrop]')!);
    await act(async () => void (await Promise.resolve()));
    expect(screen.getByRole('dialog', { name: 'Add milestone' })).toBeTruthy();
  });

  it('imperative-without-a-component: runs from a bare async function', async () => {
    mount();
    async function deleteTake(): Promise<string> {
      return (await service.confirm({ title: 'Delete the take?', body: 'Sure?', confirmLabel: 'Delete take', confirmVariant: 'danger' })) ? 'deleted' : 'kept';
    }
    const result = deleteTake();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete take' }));
    await expect(result).resolves.toBe('deleted');
  });
});

describe('a question the take key answers (stopsTake, #4175)', () => {
  it('marks only a stopsTake question: data-take-key="act" and focus on its confirm; any other safeDefault question has no marker and opens on its decline button', async () => {
    mount();
    const stopping = service.confirm({
      title: 'Stop recording?',
      body: 'REAPER is recording.',
      confirmLabel: 'Stop and leave',
      cancelLabel: 'Keep recording',
      safeDefault: true,
      stopsTake: true,
      keyHint: {
        keys: ['Space'],
        also: [['Enter']],
        action: 'Stops the take and stays, unless a button has focus: then Enter, Num Enter and Space press it',
        spoken:
          'The take keys are Space or Enter. They stop the take and stay in the Booth, unless a button has focus: then Enter, Num Enter and Space press it. A rebound key, a Ctrl, Alt or Shift chord or a MIDI pedal always stops.',
      },
    });
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    expect(dialog.getAttribute('data-take-key')).toBe('act');
    expect(within(dialog).getByText('Stops the take and stays, unless a button has focus: then Enter, Num Enter and Space press it')).toBeTruthy();
    expect(within(dialog).getByText('Esc')).toBeTruthy();
    // Read as words in the question's description, with the drawn caps hidden from a screen reader.
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toContain('The take keys are Space or Enter');
    // No button is focused: the take key is the answer here, and a button the narrator tabs to does what it says.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep recording' }));
    await expect(stopping).resolves.toBe(false);

    const refusal = service.confirm({
      title: 'Could not stop the take',
      body: 'Disk full.',
      confirmLabel: 'Leave anyway',
      cancelLabel: 'Keep recording',
      safeDefault: true,
    });
    const refused = await screen.findByRole('alertdialog', { name: 'Could not stop the take' });
    expect(refused.hasAttribute('data-take-key')).toBe(false);
    expect(within(refused).queryByText('Esc')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(within(refused).getByRole('button', { name: 'Keep recording' })));
    await userEvent.click(within(refused).getByRole('button', { name: 'Keep recording' }));
    await expect(refusal).resolves.toBe(false);
  });
});

describe('the take-key line of "Stop recording?" is drawn from the keymap, never written as key names', () => {
  it('draws the keys the spec carries: a take key rebound to F8 shows F8 and no Space or Enter', async () => {
    mount();
    void service.confirm({
      title: 'Stop recording?',
      body: 'REAPER is recording.',
      confirmLabel: 'Stop and leave',
      cancelLabel: 'Keep recording',
      stopsTake: true,
      keyHint: {
        keys: ['F8'],
        also: [],
        action: 'Stops the take and stays, unless a button has focus: then Enter, Num Enter and Space press it',
        spoken:
          'The take key is F8. It stops the take and stay in the Booth, unless a button has focus: then Enter, Num Enter and Space press it. A rebound key, a Ctrl, Alt or Shift chord or a MIDI pedal always stops.',
      },
    });
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    expect(within(dialog).getByRole('img', { name: 'F8', hidden: true })).toBeTruthy();
    expect(within(dialog).queryByRole('img', { name: /Space|Enter/, hidden: true })).toBeNull();
  });

  it("writes no key name in a title or aria-keyshortcuts of the question's files", () => {
    for (const file of ['../components/primitives/ConfirmDialog.tsx', './OverlayHost.tsx']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/(title|aria-keyshortcuts)=\{?[^}\n]*['"`][^'"`\n]*\b(Enter|Space|Escape|Esc|F\d{1,2})\b/);
    }
  });
});

describe('a question that arms its confirm after a moment', () => {
  it('takes no click on either button until holdPressesMs has passed, and focus opens on the question (#4770)', async () => {
    vi.useFakeTimers();
    try {
      const service = createOverlayService();
      render(<OverlayHost service={service} />);
      const answered = vi.fn();
      act(
        () =>
          void service
            .confirm({
              title: 'Leave the Booth?',
              body: 'The take is saved.',
              confirmLabel: 'Leave',
              cancelLabel: 'Stay',
              safeDefault: true,
              focusQuestion: true,
              holdPressesMs: 400,
              reserve: { body: 'REAPER is recording.' },
            })
            .then(answered),
      );
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(document.activeElement?.tagName).not.toBe('BUTTON');
      for (const name of ['Leave', 'Stay']) fireEvent.click(screen.getByRole('button', { name }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(answered).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(400));
      fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(answered).toHaveBeenCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores the confirm press until armAfterMs has passed (#3325)', async () => {
    installTestClock();
    mount();
    let answer: boolean | undefined;
    void service
      .confirm({ title: 'Could not stop the take', body: 'Disk full.', confirmLabel: 'Leave anyway', armAfterMs: 400 })
      .then((value) => (answer = value));
    const dialog = await screen.findByRole('alertdialog', { name: 'Could not stop the take' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave anyway' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave anyway' }));
    await act(async () => {});
    expect(answer).toBeUndefined();
    expect(screen.getByRole('alertdialog', { name: 'Could not stop the take' })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave anyway' }));
    await waitFor(() => expect(answer).toBe(true));
  });
});

describe('a question that arms its confirm: Cancel', () => {
  it('Cancel answers at once, inside the arm window', async () => {
    mount();
    let answer: boolean | undefined;
    void service
      .confirm({ title: 'Could not stop the take', body: 'Disk full.', confirmLabel: 'Leave anyway', cancelLabel: 'Keep recording', armAfterMs: 400 })
      .then((value) => (answer = value));
    const dialog = await screen.findByRole('alertdialog', { name: 'Could not stop the take' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep recording' }));
    await waitFor(() => expect(answer).toBe(false));
  });
});

describe('a question that ignores Enter for a moment (#3349)', () => {
  it('takes no Enter or Space on either button until ignoreEnterAfterMs has passed, and a click and Escape still answer at once', async () => {
    installTestClock();
    mount();
    let answer: boolean | undefined;
    void service
      .confirm({
        title: 'Stop recording?',
        body: 'REAPER is recording.',
        confirmLabel: 'Stop and leave',
        cancelLabel: 'Keep recording',
        safeDefault: true,
        ignoreEnterAfterMs: 400,
      })
      .then((value) => (answer = value));
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    // Focus is on the safe button, and the second Enter of a double Enter lands on it.
    const keep = within(dialog).getByRole('button', { name: 'Keep recording' });
    keep.focus();
    const keyDown = (key: string) => fireEvent.keyDown(keep, { key, bubbles: true, cancelable: true });
    expect(keyDown('Enter')).toBe(false);
    expect(keyDown(' ')).toBe(false);
    // A key that is not a press is not touched.
    expect(keyDown('Tab')).toBe(true);
    // The popup says it holds, for a test to wait on, and stops saying so when the hold is over.
    expect(dialog.hasAttribute('data-enter-held')).toBe(true);
    await act(async () => {});
    expect(answer).toBeUndefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });
    expect(dialog.hasAttribute('data-enter-held')).toBe(false);
    // Both keys went down inside the hold and are still down: released, then pressed afresh, they press.
    fireEvent.keyUp(keep, { key: 'Enter' });
    fireEvent.keyUp(keep, { key: ' ' });
    expect(keyDown('Enter')).toBe(true);
    fireEvent.click(keep);
    await waitFor(() => expect(answer).toBe(false));
  });

  // A held Enter repeats about 500 ms in, after the hold: the repeat is not a press, and neither is the key that went down inside the hold, until it is released.
  it('a held Enter whose auto-repeat arrives after the hold does not answer, and neither does a key that went down inside the hold', async () => {
    installTestClock();
    mount();
    void service.confirm({
      title: 'Stop recording?',
      body: 'REAPER is recording.',
      confirmLabel: 'Stop and leave',
      cancelLabel: 'Keep recording',
      safeDefault: true,
      ignoreEnterAfterMs: 400,
    });
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    const keep = within(dialog).getByRole('button', { name: 'Keep recording' });
    keep.focus();
    expect(fireEvent.keyDown(keep, { key: 'Enter', cancelable: true })).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(dialog.hasAttribute('data-enter-held')).toBe(false);
    // The repeat of the Enter that went down at 0 ms.
    expect(fireEvent.keyDown(keep, { key: 'Enter', repeat: true, cancelable: true })).toBe(false);
    // An auto-repeat is never a press, even of a key the dialog did not see go down (held since before it opened).
    expect(fireEvent.keyDown(keep, { key: ' ', repeat: true, cancelable: true })).toBe(false);
    fireEvent.keyUp(keep, { key: 'Enter' });
    expect(fireEvent.keyDown(keep, { key: 'Enter', cancelable: true })).toBe(true);
  });

  // A keyup can go elsewhere (focus moved, the window lost focus): a fresh press after the hold is a press, and only repeats stay refused.
  describe('a key whose keyup never arrived', () => {
    const open = async () => {
      installTestClock();
      mount();
      void service.confirm({
        title: 'Stop recording?',
        body: 'REAPER is recording.',
        confirmLabel: 'Stop and leave',
        cancelLabel: 'Keep recording',
        safeDefault: true,
        ignoreEnterAfterMs: 400,
      });
      const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
      const keep = within(dialog).getByRole('button', { name: 'Keep recording' });
      const stop = within(dialog).getByRole('button', { name: 'Stop and leave' });
      keep.focus();
      return { dialog, keep, stop };
    };
    const pastHold = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(450);
      });

    it('does not hold the next fresh press, while a repeat of it is still refused', async () => {
      const { keep } = await open();
      expect(fireEvent.keyDown(keep, { key: 'Enter', cancelable: true })).toBe(false);
      await pastHold();
      expect(fireEvent.keyDown(keep, { key: 'Enter', repeat: true, cancelable: true })).toBe(false);
      expect(fireEvent.keyDown(keep, { key: 'Enter', cancelable: true })).toBe(true);
    });

    it('does not hold a press on another button after Tab', async () => {
      const { keep, stop } = await open();
      expect(fireEvent.keyDown(keep, { key: 'Enter', cancelable: true })).toBe(false);
      await pastHold();
      stop.focus();
      expect(fireEvent.keyDown(stop, { key: 'Enter', cancelable: true })).toBe(true);
    });

    it("is kept while focus moves between the popup's controls and forgotten when focus leaves it", async () => {
      const { keep, stop } = await open();
      expect(fireEvent.keyDown(keep, { key: ' ', cancelable: true })).toBe(false);
      await pastHold();
      fireEvent.focusOut(keep, { relatedTarget: stop });
      expect(fireEvent.keyUp(stop, { key: ' ', cancelable: true })).toBe(false);
      expect(fireEvent.keyDown(stop, { key: ' ', cancelable: true })).toBe(true);
      expect(fireEvent.keyUp(stop, { key: ' ', cancelable: true })).toBe(true);
      expect(fireEvent.keyDown(stop, { key: ' ', cancelable: true })).toBe(true);
    });

    it('forgets a Space that went down in the hold once focus leaves the popup', async () => {
      const { keep } = await open();
      expect(fireEvent.keyDown(keep, { key: ' ', cancelable: true })).toBe(false);
      await pastHold();
      fireEvent.focusOut(keep, { relatedTarget: document.body });
      expect(fireEvent.keyUp(keep, { key: ' ', cancelable: true })).toBe(true);
    });

    it('is forgotten when the window loses focus: the Space that ends later is not held', async () => {
      const { keep } = await open();
      expect(fireEvent.keyDown(keep, { key: ' ', cancelable: true })).toBe(false);
      await pastHold();
      act(() => void window.dispatchEvent(new Event('blur')));
      expect(fireEvent.keyUp(keep, { key: ' ', cancelable: true })).toBe(true);
    });
  });

  it('a question with no ignoreEnterAfterMs never holds, and says so by having no data-enter-held', async () => {
    mount();
    void service.confirm({ title: 'Clear it?', body: 'Gone.', confirmLabel: 'Clear' });
    const dialog = await screen.findByRole('alertdialog', { name: 'Clear it?' });
    expect(dialog.hasAttribute('data-enter-held')).toBe(false);
    expect(fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Clear' }), { key: 'Enter', cancelable: true })).toBe(true);
  });

  it('does not hold back a click or Escape inside the window', async () => {
    mount();
    let answer: boolean | undefined;
    void service
      .confirm({ title: 'Stop recording?', body: 'REAPER is recording.', confirmLabel: 'Stop and leave', ignoreEnterAfterMs: 400 })
      .then((value) => (answer = value));
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop recording?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop and leave' }));
    await waitFor(() => expect(answer).toBe(true));
  });
});

describe('stacking and Escape order stay the primitives', () => {
  it('stacks a confirm above an open Dialog, closes only the topmost on Escape and returns focus to the opener', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <main tabIndex={-1}>
          <button onClick={() => setOpen(true)}>Open details</button>
          {open && (
            <Dialog dismissOnOutsidePress={false} title="Details" onClose={() => setOpen(false)} actions={<button onClick={() => void ask()}>Ask</button>}>
              <p>Body</p>
            </Dialog>
          )}
          <OverlayHost service={service} />
        </main>
      );
    }
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Open details' }));
    const asker = await screen.findByRole('button', { name: 'Ask' });
    asker.focus();
    await userEvent.click(asker);
    await screen.findByRole('alertdialog', { name: 'Delete the take?' });
    // The confirm is the topmost layer: Escape answers it and leaves the Dialog open.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy();
    // Focus went back to what opened the confirm.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ask' })));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('Escape while focus is still in the layer under a confirm', () => {
  it('answers the confirm, not the Dialog beneath it', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <main tabIndex={-1}>
          {open && (
            <Dialog dismissOnOutsidePress={false} title="Details" onClose={() => setOpen(false)} actions={<button onClick={() => void ask()}>Ask</button>}>
              <p>Body</p>
            </Dialog>
          )}
          <OverlayHost service={service} />
        </main>
      );
    }
    render(<Page />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ask' }));
    await screen.findByRole('alertdialog', { name: 'Delete the take?' });
    // Base UI moves focus into the confirm a frame later; a key pressed before that lands in the Dialog.
    screen.getByRole('button', { name: 'Ask', hidden: true }).focus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Details' })).toBeTruthy();
  });
});

describe('overlay.toast with no words (issue 2899)', () => {
  it('strips bidi controls from a message, and raises none when they were all it held (issue 2957)', () => {
    service.toast('\u202Eeslaf\u202C saved\u200F');
    expect(service.getSnapshot().toasts.map((m) => m.text)).toEqual(['eslaf saved']);
    service.toast('\u202E \u2067\u2069', { tone: 'error' });
    expect(service.getSnapshot().toasts).toHaveLength(1);
  });

  // #4113: the isolates the app puts round a right-to-left name stay; a stray or unclosed one, and every other control, go.
  it('keeps the isolates that open and close round a name, and strips the others (#4113)', () => {
    service.toast('\u2068\u0627\u0644\u0641\u0635\u0644\u2069 is linked.');
    service.toast('stray \u2069 close and \u2068 open', { tone: 'error' });
    service.toast('\u202E\u2068x\u2069\u202C \u2067y\u2069 z', { tone: 'error' });
    expect(service.getSnapshot().toasts.map((m) => m.text)).toEqual([
      '\u2068\u0627\u0644\u0641\u0635\u0644\u2069 is linked.',
      'stray  close and  open',
      '\u2068x\u2069 y z',
    ]);
  });

  it.each(['', ' ', '   ', '\n', '\n\n\n\n', '\t \n \u00A0'])('raises no toast for the text %j', (text) => {
    service.toast(text);
    service.toast(text, { tone: 'error' });
    expect(service.getSnapshot().toasts).toEqual([]);
  });
  it('still raises one for a word', () => {
    service.toast('x');
    expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['x']);
  });
});

describe('overlay.toast', () => {
  it('toast-shows-and-expires: an information toast follows Toast timing', () => {
    vi.useFakeTimers();
    mount();
    act(() => service.toast('Saved.'));
    expect(screen.getByText('Saved.').closest('[data-tone]')?.getAttribute('data-tone')).toBe('info');
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS));
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('an Undo toast with its own duration outlasts the usual time and is gone after it', () => {
    vi.useFakeTimers();
    mount();
    act(() => service.toastUndo('Saved voice sample.', () => Promise.resolve({ ok: true }), { durationMs: 10_000, entry: 1 }));
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS + 1000));
    expect(screen.getByText('Saved voice sample.')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(10_000 - TOAST_INFO_MS - 1000));
    expect(screen.queryByText('Saved voice sample.')).toBeNull();
  });

  it('an error toast outlasts an information toast, can be dismissed, and goes at its own limit (#3431)', () => {
    vi.useFakeTimers();
    mount();
    act(() => service.toast('Could not save.', { tone: 'error' }));
    // Read from the assertive region (its line), drawn as an error.
    expect(screen.getByRole('alert').querySelector('[data-toast-announce]')?.textContent).toBe('Could not save.');
    expect(screen.getByText('Could not save.').closest('[data-tone="error"]')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(TOAST_INFO_MS * 2));
    expect(screen.getByText('Could not save.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByText('Could not save.')).toBeNull();
    act(() => service.toast('Could not save again.', { tone: 'error' }));
    act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS));
    expect(screen.queryByText('Could not save again.')).toBeNull();
  });
});

describe('overlay.toastUndo', () => {
  it('runs the given function once and closes the toast on { ok: true }', async () => {
    mount();
    const undo = vi.fn().mockResolvedValue({ ok: true });
    act(() => service.toastUndo('Added a bookmark', undo, { entry: 1 }));
    const button = screen.getByRole('button', { name: 'Undo' });
    fireEvent.click(button);
    expect(undo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText('Added a bookmark')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(undo).toHaveBeenCalledOnce();
  });

  it('shows the refusal reason as a toast when the undo refuses, and nothing else', async () => {
    mount();
    const undo = vi.fn().mockResolvedValue({ ok: false, refusal: { reason: 'Something newer changed the DAW.' } });
    act(() => service.toastUndo('Moved the marker', undo, { entry: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Something newer changed the DAW.')).toBeTruthy();
    expect(screen.queryByText('Moved the marker')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('an Undo toast goes when its change is no longer there to undo', () => {
  const ok = () => Promise.resolve({ ok: true as const });

  it('settleUndo takes away the Undo toast of an entry that is gone and keeps the others', () => {
    mount();
    act(() => service.toastUndo('Waived 00:10', ok, { entry: 1 }));
    act(() => service.toastUndo('Waived 00:20', ok, { entry: 2 }));
    act(() => service.settleUndo((entry) => entry === 2));
    expect(screen.queryByText('Waived 00:10')).toBeNull();
    expect(screen.getByText('Waived 00:20')).toBeTruthy();
  });

  it('settleUndo leaves a plain message alone', () => {
    mount();
    act(() => service.toast('Saved.'));
    act(() => service.settleUndo(() => false));
    expect(screen.getByText('Saved.')).toBeTruthy();
  });

  it('dismissUndo takes away every Undo toast (the page, the chapter or the project it was about is gone) and nothing else', () => {
    mount();
    act(() => service.toastUndo('Waived 00:10', ok, { entry: 1 }));
    act(() => service.toastUndo('Deleted the note', ok, { entry: 1 }));
    act(() => service.toast('REAPER is starting', { topic: 'start' }));
    act(() => service.toast('Could not save.', { tone: 'error' }));
    act(() => service.dismissUndo());
    expect(screen.queryByText('Waived 00:10')).toBeNull();
    expect(screen.queryByText('Deleted the note')).toBeNull();
    expect(screen.getByText('REAPER is starting')).toBeTruthy();
    expect(screen.getByText('Could not save.')).toBeTruthy();
  });

  it('an Undo toast raised as the narrator leaves outlives the one move it was raised for, and goes at the next (#3529)', () => {
    mount();
    act(() => service.toastUndo('Take saved', ok, { entry: 1, survivesMoves: 1 }));
    act(() => service.toastUndo('Waived 00:10', ok, { entry: 2 }));
    act(() => service.dismissUndo());
    expect(screen.getByText('Take saved')).toBeTruthy();
    expect(screen.queryByText('Waived 00:10')).toBeNull();
    act(() => service.dismissUndo());
    expect(screen.queryByText('Take saved')).toBeNull();
  });

  it('an Undo toast that outlives a move still goes when its entry is undone elsewhere (#3529)', () => {
    mount();
    act(() => service.toastUndo('Take saved', ok, { entry: 1, survivesMoves: 1 }));
    act(() => service.settleUndo(() => false));
    expect(screen.queryByText('Take saved')).toBeNull();
  });

  it('an Undo toast raised after dismissUndo shows (the new page can raise its own)', () => {
    mount();
    act(() => service.dismissUndo());
    act(() => service.toastUndo('Waived 00:10', ok, { entry: 1 }));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });
});

describe('overlay.announce', () => {
  it('says the same sentence again, and leaves a cleared region empty (#4867)', () => {
    const service = createOverlayService();
    const said = () => service.getSnapshot().announcement;
    service.announce('Last note.');
    service.announce('Last note.');
    expect(said()).toBe('Last note.\u00a0');
    service.announce('');
    service.announce('');
    expect(said()).toBe('');
  });

  it('writes to one polite region outside any dialog, and a second announcement replaces the first', async () => {
    mount();
    const region = () => document.querySelectorAll('[data-overlay-announcer]');
    expect(region()).toHaveLength(1);
    expect(region()[0].getAttribute('aria-live')).toBe('polite');
    act(() => service.announce('Chapter 3 selected'));
    act(() => service.announce('Chapter 4 selected'));
    expect(region()).toHaveLength(1);
    expect(region()[0].textContent).toBe('Chapter 4 selected');
    // Still in the page, not inside the modal, while a modal is open.
    void ask();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.contains(region()[0])).toBe(false);
    expect(region()[0].textContent).toBe('Chapter 4 selected');
  });
});

describe('overlay.open', () => {
  it('open-returns-a-closer: renders a Dialog; the closer closes it and closing twice is a no-op', async () => {
    mount();
    let close: () => void = () => undefined;
    act(() => {
      close = service.open({ kind: 'dialog', dismissOnOutsidePress: false, title: 'Voice details', render: () => <p>Narrator one</p> });
    });
    const dialog = await screen.findByRole('dialog', { name: 'Voice details' });
    expect(within(dialog).getByText('Narrator one')).toBeTruthy();
    act(() => close());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(() => act(() => close())).not.toThrow();
    expect(service.getSnapshot().dialogs).toHaveLength(0);
  });

  it('renders a SlideOver, hands render a close, and the header Close button closes it', async () => {
    mount();
    act(() => void service.open({ kind: 'slideOver', title: 'History', render: ({ close }) => <button onClick={close}>Done</button> }));
    const panel = await screen.findByRole('dialog', { name: 'History' });
    expect(panel.hasAttribute('data-slide-over')).toBe(true);
    await userEvent.click(within(panel).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes a Dialog on Escape and the state forgets it', async () => {
    mount();
    act(() => void service.open({ kind: 'dialog', dismissOnOutsidePress: false, title: 'Voice details', render: () => <p>x</p> }));
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
  });
});

describe('OverlayProvider', () => {
  it('gives components the service and renders the host', async () => {
    function Caller() {
      const o = useOverlay();
      return <button onClick={() => o.toast('From a component')}>Say</button>;
    }
    render(
      <OverlayProvider service={service}>
        <Caller />
      </OverlayProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Say' }));
    expect(screen.getByText('From a component')).toBeTruthy();
  });
});

describe('toast queue', () => {
  // #4246 (qa-breaker B2): a burst used to keep four and lose the rest unseen and unheard. Twenty fit the queue; past its limit a waiting plain notice goes first.
  it('keeps a burst of twenty, and past the limit drops the oldest waiting information before any error', () => {
    for (let n = 1; n <= 20; n += 1) service.toast(`error ${n}`, { tone: 'error' });
    expect(service.getSnapshot().toasts).toHaveLength(20);
    // qa-breaker B11 on #4253: a burst of 30 errors dropped errors 1 to 6 unseen and unheard. Errors are kept past the limit (up to 100).
    const thirty = createOverlayService();
    for (let n = 1; n <= 30; n += 1) thirty.toast(`error ${n}`, { tone: 'error' });
    expect(thirty.getSnapshot().toasts.map((t) => t.text)).toEqual(Array.from({ length: 30 }, (_, i) => `error ${i + 1}`));
    const busy = createOverlayService();
    busy.toast('boom', { tone: 'error' });
    for (let n = 1; n <= 30; n += 1) busy.toast(`info ${n}`);
    const texts = busy.getSnapshot().toasts.map((t) => t.text);
    expect(texts).toHaveLength(24);
    expect(texts[0]).toBe('boom');
    expect(texts).not.toContain('info 1');
    expect(texts.at(-1)).toBe('info 30');
  });

  // TypeScript review of #4253: the error budget is pinned, and an Undo outlives an offer when the queue is full.
  it('keeps errors up to 100, then drops the oldest waiting one', () => {
    for (let n = 1; n <= 101; n += 1) service.toast(`error ${n}`, { tone: 'error' });
    const texts = service.getSnapshot().toasts.map((t) => t.text);
    expect(texts).toHaveLength(100);
    expect(texts).not.toContain('error 1');
    expect(texts.at(-1)).toBe('error 101');
  });

  it('past the limit an offer goes before an Undo', () => {
    service.toast('Check this recording?', { action: { label: 'Check recordings', onAction: () => undefined } });
    service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 1 });
    for (let n = 1; n <= 22; n += 1) service.toast(`error ${n}`, { tone: 'error' });
    service.toast('error 23', { tone: 'error' });
    const texts = service.getSnapshot().toasts.map((t) => t.text);
    expect(texts).toContain('Take saved');
    expect(texts).not.toContain('Check this recording?');
  });

  // qa-breaker B1b: the app's notices and the Undo toasts used to be two queues of four; one queue must not lose the Undo to a burst of notices.
  it('a burst of plain notices does not push out an Undo toast: the oldest plain notice goes first', () => {
    service.toastUndo('Milestone added.', async () => ({ ok: true }), { entry: 1 });
    for (let n = 1; n <= 30; n += 1) service.toast(`info ${n}`);
    const toasts = service.getSnapshot().toasts;
    expect(toasts).toHaveLength(24);
    expect(toasts[0]?.text).toBe('Milestone added.');
  });

  it('a toast with an action outlasts plain notices, and an error outlasts every kind of information', () => {
    service.toast('Saved.', { action: { label: 'Retry', onAction: () => undefined } });
    service.toast('boom', { tone: 'error' });
    for (let n = 1; n <= 30; n += 1) service.toast(`info ${n}`);
    expect(
      service
        .getSnapshot()
        .toasts.slice(0, 2)
        .map((t) => t.text),
    ).toEqual(['Saved.', 'boom']);
    const undos = createOverlayService();
    undos.toast('boom', { tone: 'error' });
    for (let n = 1; n <= 30; n += 1) undos.toastUndo(`Removed ${n}.`, async () => ({ ok: true }), { entry: n });
    expect(undos.getSnapshot().toasts[0]?.text).toBe('boom');
  });

  // #4246 (qa-breaker B1): positions 0 to 2 all show now; the limit took a showing toast from under the pointer and slid the next one there.
  it('never takes away a toast that is showing when newer ones arrive', () => {
    for (let n = 1; n <= 4; n += 1) service.toast(`info ${n}`);
    const showing = service
      .getSnapshot()
      .toasts.slice(0, 3)
      .map((t) => t.id);
    service.markShown(showing);
    for (let n = 5; n <= 40; n += 1) service.toast(`info ${n}`);
    const ids = service.getSnapshot().toasts.map((t) => t.id);
    expect(ids).toHaveLength(24);
    for (const id of showing) expect(ids).toContain(id);
  });

  // The region tells the service which toasts show (`onShown` → `markShown`, OverlayHost): without it a burst would drop a showing toast.
  it('through the host: a burst never takes away the toasts on screen', () => {
    mount();
    act(() => {
      for (let n = 1; n <= 3; n += 1) service.toast(`Shown ${n}.`);
    });
    const shownIds = service.getSnapshot().toasts.map((t) => t.id);
    act(() => {
      for (let n = 1; n <= 40; n += 1) service.toast(`Later ${n}.`);
    });
    const ids = service.getSnapshot().toasts.map((t) => t.id);
    for (const id of shownIds) expect(ids).toContain(id);
  });

  it('a toast that took the place of one showing is not dropped by a burst in the same tick', () => {
    for (let n = 1; n <= 3; n += 1) service.toast(`Shown ${n}.`);
    service.markShown(service.getSnapshot().toasts.map((t) => t.id));
    service.toast('Shown 2.');
    for (let n = 1; n <= 40; n += 1) service.toast(`Later ${n}.`);
    expect(service.getSnapshot().toasts.map((t) => t.text)).toContain('Shown 2.');
  });

  it('keeps or announces every error raised in a burst: each one is in the assertive region', () => {
    mount();
    act(() => {
      for (let n = 1; n <= 20; n += 1) service.toast(`Take ${n} failed.`, { tone: 'error' });
    });
    const alert = document.querySelector('[data-toast-region] [role="alert"]')!;
    for (let n = 1; n <= 20; n += 1) expect(alert.textContent).toContain(`Take ${n} failed.`);
    // Three show and the other seventeen are counted.
    expect(document.querySelectorAll('[data-toast-region] [data-tone]')).toHaveLength(3);
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('17 more');
  });

  it('Undo says it is done, and takes away the toasts about the change it undid (#4246)', async () => {
    mount();
    act(() => service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 1, clears: ['check'], undone: 'Removed the last take.' }));
    act(() => service.toast('Check this recording against the script?', { topic: 'check', action: { label: 'Check recordings', onAction: () => undefined } }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    // What was undone, not the toast's own sentence ("Take saved" read as if the take were saved).
    expect(await screen.findByText('Removed the last take.', { selector: '[data-toast-text]' })).toBeTruthy();
    expect(screen.queryByText('Check this recording against the script?')).toBeNull();
    // Undone from anywhere else (the keys, History): the offer goes with the Undo toast.
    act(() => service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 2, clears: ['check'] }));
    act(() => service.toast('Check this recording against the script?', { topic: 'check' }));
    act(() => service.settleUndo(() => false));
    // The answer went when the newer change showed its message (#4817).
    expect(service.getSnapshot().toasts).toEqual([]);
  });

  it('an Undo whose promise rejects says the change is still there (TypeScript review of #4253)', async () => {
    mount();
    act(() => service.toastUndo('Deleted 1 word.', () => Promise.reject(new Error('host gone')), { entry: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText(UNDO_FAILED, { selector: '[data-toast-text]' })).toBeTruthy();
    // An error: the change is still there (TypeScript review of #4253).
    expect(service.getSnapshot().toasts.find((t) => t.text === UNDO_FAILED)?.tone).toBe('error');
  });

  // qa-breaker B9 on #4253: after Ctrl+Z the refusal of an older Undo stayed beside "Undone: …".
  it('an Undo refusal goes once anything is undone', async () => {
    mount();
    act(() => service.toastUndo('Deleted 1 word.', async () => ({ ok: false, refusal: { reason: 'Something newer changed the DAW.' } }), { entry: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Something newer changed the DAW.', { selector: '[data-toast-text]' })).toBeTruthy();
    // An error, the same as a refusal from the keys or History says (`sayUndoRefused`).
    expect(service.getSnapshot().toasts.find((t) => t.text === 'Something newer changed the DAW.')?.tone).toBe('error');
    act(() => service.sayUndoRefused('The history has moved on.'));
    expect(service.getSnapshot().toasts.find((t) => t.text === 'The history has moved on.')?.tone).toBe('error');
    act(() => service.toastUndo('Deleted 2 words.', async () => ({ ok: true }), { entry: 2 }));
    act(() => service.settleUndo((entry) => entry !== 2));
    expect(service.getSnapshot().toasts.map((t) => t.text)).not.toContain('Something newer changed the DAW.');
    expect(service.getSnapshot().toasts.map((t) => t.text)).not.toContain('The history has moved on.');
  });

  // Screen-reader walkthrough of #4253 (C): the toast's Undo said "Undone: Deleted 3 words…" and Ctrl+Z said the journal's label. One sentence per change, whichever way.
  it("the keys and History show the change under History's name, or under its own sentence where it has one (#4694)", () => {
    mount();
    const said = () => service.getSnapshot().toasts.map((toast) => toast.text);
    act(() => service.toastUndo('Deleted 3 words and their audio in REAPER.', async () => ({ ok: true }), { entry: 7 }));
    act(() => service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 9, undone: 'Removed the last take.' }));
    act(() => service.settleUndo(() => false));
    act(() => service.sayUndone('Delete 3 words at 00:00:01.687', 7));
    expect(said()).toEqual(['Undone: Delete 3 words at 00:00:01.687']);
    act(() => service.sayUndone('Saved a take', 9));
    expect(said()).toEqual(['Removed the last take.']);
  });

  // Keyboard walkthrough of #4253 (5): the Booth's take went with nothing on screen saying so. Its undo is shown as a toast too, from the toast's Undo and from the keys.
  it('an undo is shown, from its Undo and from the keys alike', async () => {
    mount();
    act(() => service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 1, undone: 'Removed the last take.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Removed the last take.', { selector: '[data-toast-text]' })).toBeTruthy();
    act(() => service.dismissToast(service.getSnapshot().toasts[0]!.id));
    act(() => service.toastUndo('Take saved', async () => ({ ok: true }), { entry: 2, undone: 'Removed the last take.' }));
    act(() => service.sayUndone('Recorded a take of Chapter 1', 2));
    expect(service.getSnapshot().toasts.map((t) => t.text)).toContain('Removed the last take.');
  });

  // TypeScript reviews of 63f4f82c4 and 2145a9bfe: a refusal said from the keys stayed after a later successful undo, with no Undo toast left to settle; and a new change
  // (the picker's own removal) must not clear it before it is read.
  it('a later successful undo ends a refusal; a new change does not', () => {
    service.sayUndoRefused('The history has moved on.');
    service.settleUndo(() => true);
    expect(service.getSnapshot().toasts.map((t) => t.text)).toContain('The history has moved on.');
    service.sayUndone('Rename the chapter');
    expect(service.getSnapshot().toasts.map((t) => t.text)).not.toContain('The history has moved on.');
  });

  it('says the same Undo twice: the second answer is a new message, so it is read again (#4246)', async () => {
    mount();
    const ids: number[] = [];
    for (const entry of [1, 2]) {
      act(() => service.toastUndo('Deleted 1 word.', async () => ({ ok: true }), { entry }));
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      await screen.findByText('Undone: Deleted 1 word.', { selector: '[data-toast-text]' });
      ids.push(service.getSnapshot().toasts.find((t) => t.answer)!.id);
    }
    expect(ids[1]).not.toBe(ids[0]);
    expect(service.getSnapshot().toasts.filter((t) => t.answer)).toHaveLength(1);
  });

  it.each(['\u200B', '\u200D', '\u2800', '\u3164', '\uFEFF', '\u00A0', ' \u200B\u2800 ', '\u034F', '\uFE0F', '\u17B4', '\u0301\u0301'])(
    'a message of only invisible characters (%j) is not a message',
    (raw) => {
      service.toast(raw, { tone: 'error', action: { label: 'Retry', onAction: () => undefined } });
      expect(service.getSnapshot().toasts).toHaveLength(0);
    },
  );

  // qa-breaker B1: kept on purpose, the PR body says so. The label is part of what a toast says, so the same sentence with another action is another toast.
  it('the same sentence with a different action label stacks: Saved, Saved + Retry and Saved + Undo are three toasts', () => {
    service.toast('Saved', { action: { label: 'Retry', onAction: () => undefined } });
    service.toast('Saved');
    service.toast('Saved', { action: { label: 'Undo', onAction: () => undefined } });
    expect(service.getSnapshot().toasts.map((t) => t.action?.label)).toEqual(['Retry', undefined, 'Undo']);
  });

  it('a message that says what one on screen already says replaces it: thirty presses make one toast, and its timer starts again', () => {
    for (let n = 0; n < 30; n += 1) service.toast('REAPER is not answering.');
    const toasts = service.getSnapshot().toasts;
    expect(toasts.map((t) => t.text)).toEqual(['REAPER is not answering.']);
    service.toast('Something else.');
    service.toast('REAPER is not answering.');
    // It keeps its place in the queue: the toast on screen is the one replaced, not skipped.
    expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['REAPER is not answering.', 'Something else.']);
  });

  it('an identical message said again keeps its toast and button, with its time started over; a new action runs (#4295)', () => {
    vi.useFakeTimers();
    try {
      mount();
      const first = vi.fn();
      const second = vi.fn();
      const say = (onAction: () => void) => act(() => service.toast('Milestone added.', { action: { label: 'Undo', onAction } }));
      say(first);
      const button = screen.getByRole('button', { name: 'Undo' });
      act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 100));
      say(second);
      expect(screen.getByRole('button', { name: 'Undo' })).toBe(button);
      act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 100));
      fireEvent.click(button);
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
      expect(service.getSnapshot().toasts).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an identical message said while its toast fades out keeps the toast, whole, for its full time (#4295)', () => {
    vi.useFakeTimers();
    try {
      mount();
      const say = () => act(() => service.toast('Milestone added.'));
      say();
      const toast = () => document.querySelector('[data-toast-region] [data-tone]');
      act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 100));
      expect(toast()?.className).toContain('opacity-0');
      say();
      expect(toast()?.className).not.toContain('opacity-0');
      act(() => void vi.advanceTimersByTime(TOAST_INFO_MS - 200));
      expect(toast()?.className).not.toContain('opacity-0');
      expect(service.getSnapshot().toasts).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a Retry pressed from the keyboard that says its message again hands focus back, so the toast is not held (#4295)', () => {
    vi.useFakeTimers();
    try {
      render(
        <>
          <button>Page</button>
          <OverlayHost service={service} />
        </>,
      );
      const fail = () => service.toast('Could not read.', { tone: 'error', action: { label: 'Retry', onAction: fail } });
      act(fail);
      const page = screen.getByRole('button', { name: 'Page' });
      act(() => page.focus());
      const retry = screen.getByRole('button', { name: 'Retry' });
      act(() => retry.focus());
      fireEvent.click(retry);
      act(() => void vi.advanceTimersByTime(ACTION_FOCUS_MS));
      expect(service.getSnapshot().toasts).toHaveLength(1);
      expect(document.activeElement).toBe(page);
      act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS));
      expect(service.getSnapshot().toasts).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a Retry pressed with the mouse that says its message again keeps no focus, so the toast goes in its time (#4295)', () => {
    vi.useFakeTimers();
    try {
      mount();
      const fail = () => service.toast('Could not read.', { tone: 'error', action: { label: 'Retry', onAction: fail } });
      act(fail);
      const retry = screen.getByRole('button', { name: 'Retry' });
      act(() => retry.focus());
      fireEvent.click(retry, { detail: 1 });
      expect(document.activeElement).not.toBe(retry);
      act(() => void vi.advanceTimersByTime(TOAST_ERROR_MS));
      expect(service.getSnapshot().toasts).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the same words as an error and as information are two messages, and so are the same words with and without an action', () => {
    service.toast('Saved.');
    service.toast('Saved.', { tone: 'error' });
    expect(service.getSnapshot().toasts.map((t) => t.tone)).toEqual(['info', 'error']);
    service.toast('Moved.');
    service.toast('Moved.', { action: { label: 'Undo', onAction: () => undefined } });
    expect(
      service
        .getSnapshot()
        .toasts.filter((t) => t.text === 'Moved.')
        .map((t) => t.action?.label),
    ).toEqual([undefined, 'Undo']);
  });

  // Alignment audit cause P: three "Milestone added." toasts, each with its Undo, stacked over the Milestones table. The behaviour changed:
  // the same words with the same action now replace the one on screen, whose Undo goes with it (History still holds that change).
  it('the same words with the same action replace the one on screen, and its Undo is the newest', () => {
    const first = vi.fn();
    const last = vi.fn();
    service.toast('Milestone added.', { action: { label: 'Undo', onAction: first } });
    service.toast('Milestone added.', { action: { label: 'Undo', onAction: () => undefined } });
    service.toast('Milestone added.', { action: { label: 'Undo', onAction: last } });
    const toasts = service.getSnapshot().toasts;
    expect(toasts).toHaveLength(1);
    toasts[0].action!.onAction();
    expect(last).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });

  it('a topic holds one message: the newest replaces the one before it, and dismissTopic takes it away', () => {
    service.toast('REAPER is starting. Record turns on here once it connects.', { topic: 'daw-start' });
    service.toast('Unrelated.');
    service.toast('REAPER could not be started: the program did not open.', { tone: 'error', topic: 'daw-start' });
    expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['REAPER could not be started: the program did not open.', 'Unrelated.']);
    service.dismissTopic('daw-start');
    expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['Unrelated.']);
    service.dismissTopic('daw-start');
    expect(service.getSnapshot().toasts).toHaveLength(1);
  });
});

describe('overlay.open headerless', () => {
  it('overlay-dialog-spec-passes-headerless-through: the flag mounts the headerless Dialog, its absence the headed one', () => {
    mount();
    act(() => void service.open({ kind: 'dialog', dismissOnOutsidePress: false, title: 'Bare', headerless: true, render: () => <p>x</p> }));
    expect(screen.getByRole('dialog', { name: 'Bare' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    cleanup();
    mount();
    act(() => void service.open({ kind: 'dialog', dismissOnOutsidePress: false, title: 'Headed', render: () => <p>x</p> }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});

describe('overlay.dismissDialogs (a project attach, #4057)', () => {
  it('answers an open question No, closes the dialog under it without asking, and leaves the toasts alone', async () => {
    mount();
    const asked = vi.fn(async () => false);
    service.open({
      kind: 'dialog',
      title: 'Milestone',
      dismissOnOutsidePress: false,
      beforeClose: asked,
      render: ({ close }) => <button onClick={close}>Close milestone</button>,
    });
    await screen.findByRole('dialog', { name: 'Milestone' });
    service.toast('Saved');
    // The question stacks above the others, as a page's own question would.
    const question = ask();
    await screen.findByRole('alertdialog', { name: 'Delete the take?' });
    service.dismissDialogs();
    await expect(question).resolves.toBe(false);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Milestone' })).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // A typed-text dialog's own question is for a way out the narrator chose; the project it was about is gone, so nothing asks.
    expect(asked).not.toHaveBeenCalled();
    expect(service.getSnapshot().dialogs).toHaveLength(0);
    expect(service.getSnapshot().toasts.map((t) => t.text)).toEqual(['Saved']);
  });

  it('closes a slide-over too', async () => {
    mount();
    service.open({ kind: 'slideOver', title: 'History', render: () => <p>History body</p> });
    await screen.findByText('History body');
    service.dismissDialogs();
    await waitFor(() => expect(screen.queryByText('History body')).toBeNull());
    expect(service.getSnapshot().dialogs).toHaveLength(0);
  });

  it('does nothing when nothing is open', () => {
    mount();
    expect(() => service.dismissDialogs()).not.toThrow();
  });
});

describe("the DAW's state toast (#4060)", () => {
  const texts = () => service.getSnapshot().toasts.map((toast) => toast.text);

  it('a new word on its topic replaces the old one in place, so it never queues behind itself', () => {
    service.toast('Error one', { tone: 'error' });
    service.toast('Connecting to REAPER…', { topic: 'daw' });
    service.toast('REAPER is not connected.', { topic: 'daw' });
    service.toast('REAPER is connected.', { topic: 'daw' });
    expect(texts()).toEqual(['Error one', 'REAPER is connected.']);
  });

  it('a toast action runs when pressed whatever raised it, even after the component that raised it is gone', () => {
    const open = vi.fn();
    function Raiser() {
      const overlay = useOverlay();
      return <button onClick={() => overlay.toast('Said', { action: { label: 'Do it', onAction: open } })}>say</button>;
    }
    const view = render(
      <OverlayProvider service={service}>
        <Raiser />
      </OverlayProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'say' }));
    view.rerender(<OverlayProvider service={service}>{null}</OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Do it' }));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
