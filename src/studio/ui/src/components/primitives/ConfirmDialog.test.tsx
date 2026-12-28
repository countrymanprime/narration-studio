// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { OVERDUE_LINE, OVERDUE_MS } from './overdue';
import { Popover } from './Popover';
import { TooltipTarget } from './Tooltip';

afterEach(cleanup);

describe('ConfirmDialog holdEnter', () => {
  const ask = (holdEnter?: boolean) => (
    <ConfirmDialog title="Stop recording?" body="Recording." confirmLabel="Stop and leave" confirm={vi.fn()} cancel={vi.fn()} holdEnter={holdEnter} />
  );

  it('says it holds while holdEnter is true and takes Enter and Space off the buttons, then stops when it turns false', () => {
    const view = render(ask(true));
    expect(screen.getByRole('alertdialog').hasAttribute('data-enter-held')).toBe(true);
    const button = screen.getByRole('button', { name: 'Stop and leave' });
    expect(fireEvent.keyDown(button, { key: 'Enter', cancelable: true })).toBe(false);
    expect(fireEvent.keyDown(button, { key: ' ', cancelable: true })).toBe(false);
    fireEvent.keyUp(button, { key: 'Enter' });
    fireEvent.keyUp(button, { key: ' ' });
    view.rerender(ask(false));
    expect(screen.getByRole('alertdialog').hasAttribute('data-enter-held')).toBe(false);
    expect(fireEvent.keyDown(button, { key: 'Enter', cancelable: true })).toBe(true);
  });

  it('is absent, and Enter and Space untouched, when holdEnter is false or not given', () => {
    for (const hold of [false, undefined]) {
      cleanup();
      render(ask(hold));
      expect(screen.getByRole('alertdialog').hasAttribute('data-enter-held')).toBe(false);
      const button = screen.getByRole('button', { name: 'Stop and leave' });
      expect(fireEvent.keyDown(button, { key: 'Enter', cancelable: true })).toBe(true);
      expect(fireEvent.keyDown(button, { key: ' ', cancelable: true })).toBe(true);
      // A held key is one press on every `Button`, whether the dialog holds or not (#4619).
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true, cancelable: true })).toBe(false);
    }
  });
});

describe('ConfirmDialog', () => {
  it('offers cancel, save, and discard actions in the guard dialog', () => {
    const cancel = vi.fn();
    const save = vi.fn();
    const discard = vi.fn();
    render(
      <ConfirmDialog
        title="Unsaved changes"
        body="Save or discard changes before leaving Settings?"
        confirmLabel="Save & continue"
        confirm={save}
        dangerLabel="Discard & continue"
        danger={discard}
        cancel={cancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Discard & continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(discard).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('while the confirmed action runs, the confirm button is busy and ignores a press, and nothing else can leave the dialog', () => {
    const confirm = vi.fn();
    const cancel = vi.fn();
    const danger = vi.fn();
    render(
      <ConfirmDialog
        title="Delete entry"
        body="Delete it?"
        confirmLabel="Delete entry"
        confirm={confirm}
        dangerLabel="Discard"
        danger={danger}
        cancel={cancel}
        pending
      />,
    );
    const button = screen.getByRole('button', { name: 'Delete entry' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(danger).not.toHaveBeenCalled();
  });

  it('omits the danger action entirely when no dangerLabel/danger is given', () => {
    render(<ConfirmDialog title="Confirm" body="Continue?" confirmLabel="OK" confirm={() => {}} cancel={() => {}} />);
    expect(screen.queryByRole('button', { name: /discard/i })).toBeNull();
  });

  it('keeps a long dialog body separate from the persistent action row', () => {
    render(
      <ConfirmDialog title="Import manuscript" body="Review the imported structure." confirmLabel="Import" confirm={() => {}} cancel={() => {}}>
        <div>
          {Array.from({ length: 100 }, (_, index) => (
            <p key={index}>Suggested character {index}</p>
          ))}
        </div>
      </ConfirmDialog>,
    );
    const dialog = screen.getByRole('alertdialog', { name: 'Import manuscript' });
    expect(within(dialog).getByText('Suggested character 0')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Import' })).toBeTruthy();
  });

  it('is an alertdialog described by its body', () => {
    render(
      <ConfirmDialog title="Delete entry" body="Delete “Alice”? This cannot be undone." confirmLabel="Delete entry" confirm={() => {}} cancel={() => {}} />,
    );
    const dialog = screen.getByRole('alertdialog', { name: 'Delete entry' });
    expect(screen.getByText(/This cannot be undone/).id).toBe(dialog.getAttribute('aria-describedby'));
  });

  it('accepts rich content as its body', () => {
    render(
      <ConfirmDialog
        title="Replace"
        body={
          <span>
            Replace <b>everything</b>?
          </span>
        }
        confirmLabel="Replace"
        confirm={() => {}}
        cancel={() => {}}
      />,
    );
    expect(within(screen.getByRole('alertdialog')).getByText('everything').tagName).toBe('B');
  });

  it('keeps 4 px between its last buttons in a window 400 px tall or less, like the action row it sits in (#3521)', () => {
    render(
      <ConfirmDialog
        title="Leave"
        body="Sure?"
        confirmLabel="Save & continue"
        secondary={() => {}}
        secondaryLabel="Discard & continue"
        confirm={() => {}}
        cancel={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Save & continue' }).parentElement!.className).toContain('[@media(max-height:400px)]:gap-1');
  });

  it('draws the confirm button red only for a destructive confirm', () => {
    const { rerender } = render(<ConfirmDialog title="Delete entry" body="Sure?" confirmLabel="Delete entry" confirm={() => {}} cancel={() => {}} />);
    expect(screen.getByRole('button', { name: 'Delete entry' }).className).toContain('bg-[var(--accent)]');
    rerender(<ConfirmDialog title="Delete entry" body="Sure?" confirmLabel="Delete entry" confirmVariant="danger" confirm={() => {}} cancel={() => {}} />);
    const confirm = screen.getByRole('button', { name: 'Delete entry' });
    // Filled, so it outweighs Cancel's outline (R4SB-4, R3SB1-14); it was a red outline lighter than Cancel.
    expect(confirm.className).toContain('bg-[var(--danger)]');
    expect(confirm.className).toContain('text-[var(--danger-contrast)]');
    expect(confirm.className).not.toContain('bg-[var(--accent)]');
  });

  it('puts focus where returnFocus says when the confirmed action removed the button that opened it', async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      const [started, setStarted] = useState(false);
      return (
        <>
          <div tabIndex={-1} data-testid="files">
            files
          </div>
          {!started && (
            <button type="button" onClick={() => setOpen(true)}>
              Start
            </button>
          )}
          {open && (
            <ConfirmDialog
              title="Start?"
              body="Sure?"
              confirmLabel="Start"
              confirm={() => {
                setStarted(true);
                setOpen(false);
              }}
              cancel={() => setOpen(false)}
              returnFocus={() => screen.getByTestId('files')}
            />
          )}
        </>
      );
    }
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('files')));
  });

  it('declines on Escape but not on a press of the backdrop', async () => {
    const cancel = vi.fn();
    const confirm = vi.fn();
    const user = userEvent.setup();
    render(<ConfirmDialog title="Delete entry" body="Sure?" confirmLabel="Delete entry" confirm={confirm} cancel={cancel} />);
    await user.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    expect(cancel).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(cancel).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('ignores Escape while it is a running download (escapeCancels false), but Cancel still declines', async () => {
    const cancel = vi.fn();
    const user = userEvent.setup();
    render(<ConfirmDialog title="Downloading" body="Halfway" confirmLabel="Downloading…" escapeCancels={false} confirm={() => {}} cancel={cancel} />);
    await screen.findByRole('alertdialog', { name: 'Downloading' });
    await user.keyboard('{Escape}');
    expect(cancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('describes itself by nothing rather than an empty node while its body is empty', () => {
    render(<ConfirmDialog title="Downloading" body="" confirmLabel="Downloading…" confirm={() => {}} cancel={() => {}} />);
    expect(screen.getByRole('alertdialog', { name: 'Downloading' }).getAttribute('aria-describedby')).toBeNull();
  });

  it('refuses a danger action without its label at the type level', () => {
    // A third action needs both its handler and its label.
    // @ts-expect-error dangerLabel is required with danger
    const missingLabel = <ConfirmDialog title="Unsaved" body="x" confirmLabel="Save" confirm={() => {}} danger={() => {}} cancel={() => {}} />;
    // @ts-expect-error danger is required with dangerLabel
    const missingHandler = <ConfirmDialog title="Unsaved" body="x" confirmLabel="Save" confirm={() => {}} dangerLabel="Discard" cancel={() => {}} />;
    expect([missingLabel, missingHandler]).toHaveLength(2);
  });

  // Opened with focus on <body> (a key pressed with nothing focused, as the Booth's Escape), a safe-default question opens on the decline button and
  // closes with focus still on <body>: not on the page's <main> and not on its first control.
  it.each([true, false])('safeDefault=%s: where focus opens and where it lands after Cancel', async (safe) => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <main tabIndex={-1}>
            <button>First control</button>
          </main>
          <button onClick={() => setOpen(true)} data-testid="open">
            Open
          </button>
          {open && (
            <ConfirmDialog
              title="Stop recording?"
              body="It is recording."
              confirmLabel="Stop and leave"
              confirm={() => setOpen(false)}
              cancel={() => setOpen(false)}
              cancelLabel="Keep recording"
              focusCancel={safe}
              stayOnBody={safe}
            />
          )}
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByTestId('open');
    // Open without focusing the opener, as a keyboard shortcut does.
    fireEvent.click(opener);
    const dialog = await screen.findByRole('alertdialog');
    const keep = within(dialog).getByRole('button', { name: 'Keep recording' });
    if (safe) await waitFor(() => expect(document.activeElement).toBe(keep));
    else expect(document.activeElement).not.toBe(keep);
    fireEvent.click(keep);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    if (safe) expect(document.activeElement).toBe(document.body);
    else await waitFor(() => expect(document.querySelector('main')?.contains(document.activeElement)).toBe(true));
  });
});

describe('ConfirmDialog stay button', () => {
  it('marks the way to stay (Cancel, or the label that replaces it) so its focus ring and the shell can find it, and focusCancel puts the focus on it (#3446)', async () => {
    render(
      <ConfirmDialog
        title="Unsaved changes"
        body="Discard it?"
        confirmLabel="Discard & continue"
        cancelLabel="Keep editing"
        focusCancel
        confirm={vi.fn()}
        cancel={vi.fn()}
      />,
    );
    const stay = screen.getByRole('button', { name: 'Keep editing' });
    expect(stay.hasAttribute('data-stay-button')).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(stay));
    expect(screen.getByRole('button', { name: 'Discard & continue' }).hasAttribute('data-stay-button')).toBe(false);
  });
});

describe('ConfirmDialog takeKey="act" (a question the Booth\'s take key answers)', () => {
  const ask = (props: { takeKey?: 'act'; cancelKey?: string } = {}) => (
    <ConfirmDialog
      title="Stop recording?"
      body="Recording."
      confirmLabel="Stop and leave"
      cancelLabel="Keep recording"
      confirm={vi.fn()}
      cancel={vi.fn()}
      {...props}
    />
  );

  it('opens with no button focused, so the take key is the answer and a focused button is one the narrator moved to', () => {
    render(ask({ takeKey: 'act', cancelKey: 'Esc' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.getAttribute('data-take-key')).toBe('act');
    expect(dialog.querySelectorAll('button:focus').length).toBe(0);
    expect(screen.getByRole('button', { name: 'Stop and leave' }).hasAttribute('data-take-button')).toBe(false);
  });

  it('draws the decline key as a cap beside the decline button, and writes no title or aria-keyshortcuts on either button', () => {
    render(ask({ takeKey: 'act', cancelKey: 'Esc' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Esc')).toBeTruthy();
    for (const name of ['Keep recording', 'Stop and leave']) {
      const button = screen.getByRole('button', { name });
      expect(button.hasAttribute('title')).toBe(false);
      expect(button.hasAttribute('aria-keyshortcuts')).toBe(false);
    }
  });

  it('any other question has no marker and no cap', () => {
    render(ask());
    expect(screen.getByRole('alertdialog').hasAttribute('data-take-key')).toBe(false);
    expect(screen.queryByText('Esc')).toBeNull();
  });

  it('wraps the decline button with its cap only when there is a cap: the button sits straight in the action row otherwise', () => {
    render(ask({ takeKey: 'act', cancelKey: 'Esc' }));
    const withCap = screen.getByRole('button', { name: 'Keep recording' }).parentElement!;
    expect(withCap.querySelector('kbd')).not.toBeNull();
    cleanup();
    render(ask());
    const without = screen.getByRole('button', { name: 'Keep recording' }).parentElement!;
    expect(without.querySelector('kbd')).toBeNull();
    expect(without.className).not.toContain('inline-flex');
    expect(withCap.className).toContain('inline-flex');
    expect(without.children.length).toBeGreaterThan(1);
  });
});

// #4027: the control that raises a question can have the question's way on open under it, and the second click of a double click pressed it unread.
describe('ConfirmDialog opened by a double click', () => {
  const confirm = vi.fn();
  const danger = vi.fn();
  function Page({ removeOpener = false }: { removeOpener?: boolean }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        {!(open && removeOpener) && (
          <button type="button" onClick={() => setOpen(true)}>
            Raise
          </button>
        )}
        {open && (
          <ConfirmDialog
            title="Unsaved changes"
            body="Save them?"
            confirmLabel="Save & continue"
            confirm={confirm}
            dangerLabel="Discard & continue"
            danger={danger}
            cancel={() => setOpen(false)}
          />
        )}
      </>
    );
  }
  const raise = async (removeOpener?: boolean) => {
    confirm.mockClear();
    danger.mockClear();
    render(<Page removeOpener={removeOpener} />);
    fireEvent.click(screen.getByRole('button', { name: 'Raise' }), { detail: 1 });
    return await screen.findByRole('alertdialog');
  };
  const button = (name: string) => screen.getByRole('button', { name });

  it('takes a double click begun inside it though what it pressed has left the page', async () => {
    const remove = vi.fn();
    const Rows = () => {
      const [rows, setRows] = useState(['a', 'b', 'c']);
      return (
        <ConfirmDialog title="Marks" body="Yours." confirmLabel="Done" confirm={vi.fn()} cancel={vi.fn()}>
          {rows.map((row) => (
            <button
              key={row}
              type="button"
              onClick={() => {
                remove();
                setRows((now) => now.slice(1));
              }}
            >
              Remove
            </button>
          ))}
        </ConfirmDialog>
      );
    };
    render(<Rows />);
    for (const detail of [1, 2, 3]) fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!, { detail });
    expect(remove).toHaveBeenCalledTimes(3);
  });

  it('leaves a popover inside the dialog alone, though it is portaled out of it', async () => {
    const onPress = vi.fn();
    render(
      <ConfirmDialog title="Link a track" body="Which one?" confirmLabel="Link" confirm={vi.fn()} cancel={vi.fn()}>
        <Popover label="Folders" trigger={<button type="button">Folders</button>}>
          <button type="button" onClick={onPress}>
            Open folder
          </button>
        </Popover>
      </ConfirmDialog>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }), { detail: 1 });
    const inner = await screen.findByRole('button', { name: 'Open folder' });
    fireEvent.click(inner, { detail: 1 });
    fireEvent.click(inner, { detail: 2 });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('presses nothing with the second or third click of the count that raised it (opener removed: %s)', async (removeOpener) => {
    await raise(removeOpener);
    fireEvent.click(button('Discard & continue'), { detail: 2 });
    fireEvent.click(button('Save & continue'), { detail: 3 });
    fireEvent.click(button('Cancel'), { detail: 2 });
    expect(danger).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('takes a click of its own, and a double click that began inside it', async () => {
    await raise();
    fireEvent.click(button('Discard & continue'), { detail: 1 });
    expect(danger).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Save & continue'), { detail: 1 });
    fireEvent.click(button('Save & continue'), { detail: 2 });
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

// The keyboard's half (#4027): the key that raised the question, held or pressed twice, answers nothing.
describe('ConfirmDialog raised by a key', () => {
  const Page = () => {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Raise
        </button>
        {open && <ConfirmDialog title="Remove it?" body="It goes." confirmLabel="Remove" confirm={vi.fn()} cancel={() => setOpen(false)} focusCancel />}
      </>
    );
  };
  const raise = async (key: string) => {
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Raise' });
    opener.focus();
    fireEvent.keyDown(opener, { key });
    fireEvent.click(opener, { detail: 0 });
    await screen.findByRole('alertdialog');
    return screen.getByRole('button', { name: 'Cancel' });
  };
  // A native button presses on the key's default, so "presses nothing" is "the default is prevented".
  const presses = (target: Element, key: string, repeat = false) => fireEvent.keyDown(target, { key, repeat, cancelable: true });

  it.each(['Enter', ' '])('takes neither a held %j nor its second press', async (key) => {
    const cancel = await raise(key);
    expect(presses(cancel, key, true)).toBe(false);
    expect(presses(cancel, key)).toBe(false);
    expect(presses(cancel, key, true)).toBe(false);
  });

  it('takes the key after another one, and the button ignores its repeat', async () => {
    const cancel = await raise('Enter');
    presses(cancel, 'Tab');
    expect(presses(cancel, 'Enter')).toBe(true);
    // A held key is one press on every `Button`, in a dialog too (#4619).
    expect(presses(cancel, 'Enter', true)).toBe(false);
  });

  it('keeps refusing a second press that is then held past the window', async () => {
    const cancel = await raise('Enter');
    expect(presses(cancel, 'Enter')).toBe(false);
    await new Promise((done) => setTimeout(done, 600));
    expect(presses(cancel, 'Enter', true)).toBe(false);
  });

  it('takes a press of the same key a moment later', async () => {
    const cancel = await raise('Enter');
    await new Promise((done) => setTimeout(done, 600));
    expect(presses(cancel, 'Enter')).toBe(true);
  });
});

describe('ConfirmDialog Escape with a hint showing', () => {
  function Ask({ cancel }: { cancel: () => void }) {
    const [open, setOpen] = useState(true);
    if (!open) return null;
    return (
      <ConfirmDialog
        title="Delete profile?"
        body={
          <TooltipTarget text="The profile's name">
            <button type="button">ACX</button>
          </TooltipTarget>
        }
        confirmLabel="Delete"
        confirm={vi.fn()}
        cancel={() => {
          setOpen(false);
          cancel();
        }}
      />
    );
  }

  it('declines at once, and the hint goes, when the mouse only rests on the control (#3502)', async () => {
    const user = userEvent.setup();
    const cancel = vi.fn();
    render(<Ask cancel={cancel} />);
    await user.hover(screen.getByRole('button', { name: 'ACX' }));
    await waitFor(() => expect(document.querySelector('[data-hint-popup]')).not.toBeNull(), { timeout: 3000 });
    await user.keyboard('{Escape}');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-hint-popup]')).toBeNull();
  });
});

// #4913: a question whose answer does not come can be left.
describe('ConfirmDialog whose answer is overdue', () => {
  afterEach(() => vi.useRealTimers());
  const ask = (cancel: () => void, extra: { escapeCancels?: boolean } = {}) => (
    <ConfirmDialog title="Delete profile?" body="It is deleted." confirmLabel="Delete" confirm={vi.fn()} cancel={cancel} pending {...extra} />
  );
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it('holds everything for 10 s, then offers Close, the header’s Close and Escape, and says it may still finish', () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    render(ask(cancel));
    const dialog = screen.getByRole('alertdialog');
    wait(OVERDUE_MS - 1);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull();
    expect(within(dialog).getByRole('status').textContent).toBe('');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(cancel).not.toHaveBeenCalled();
    wait(1);
    expect(within(dialog).getByRole('status').textContent).toBe(OVERDUE_LINE);
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull();
    // The header's Close and the button that was Cancel.
    const closes = within(dialog).getAllByRole('button', { name: 'Close' });
    expect(closes).toHaveLength(2);
    expect(
      within(dialog)
        .getByRole('button', { name: /Delete/ })
        .getAttribute('aria-busy'),
    ).toBe('true');
    closes.forEach((close) => fireEvent.click(close));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(3);
  });

  it('gives Escape back to a question that had turned it off', () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    render(ask(cancel, { escapeCancels: false }));
    wait(OVERDUE_MS);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

// #4913: a question asked while another request of its kind is still out, left there by a question that was closed.
describe('ConfirmDialog blocked', () => {
  it('holds only the confirm, says why, and can be left at once without claiming anything may still finish', () => {
    vi.useFakeTimers();
    const confirm = vi.fn();
    const cancel = vi.fn();
    render(
      <ConfirmDialog title="Remove B?" body="It goes." confirmLabel="Remove" confirm={confirm} cancel={cancel} blocked="Another removal is still running." />,
    );
    act(() => void vi.advanceTimersByTime(OVERDUE_MS));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(confirm).not.toHaveBeenCalled();
    // The reason stands in the question, not only in the button's hint; nothing says anything may still finish.
    expect(within(dialog).getByRole('status').textContent).toBe('Another removal is still running.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
