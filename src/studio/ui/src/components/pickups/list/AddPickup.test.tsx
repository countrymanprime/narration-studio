// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OverlayProvider } from '../../../overlay/OverlayProvider';
import { createOverlayService } from '../../../overlay/overlayService';
import { AddPickup, useAddPickup } from './AddPickup';
import { parseClock } from './pickupRows';
import { expectHolderCleanAfterSave } from '../../../studio/drafts/holderContract';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../../studio/drafts/unsavedDrafts';

afterEach(cleanup);

const CHAPTERS = [
  { id: 'c1', name: 'Chapter 1' },
  { id: 'c2', name: 'Chapter 2' },
];

/** The form with its draft held beside it, as the table holds it. */
function Form({ onAdd, onDone, everyChapter }: { onAdd: Parameters<typeof useAddPickup>[0]['onAdd']; onDone: () => void; everyChapter?: boolean }) {
  const form = useAddPickup({ chapterId: 'c1', chapters: CHAPTERS, onAdd, onDone, open: true, onAsk: () => {}, onRefused: () => {} });
  return <AddPickup form={form} chapterId="c1" chapterName="Chapter 1" chapters={CHAPTERS} everyChapter={everyChapter} onClose={onDone} />;
}

/** What a control says is wrong with it: its `aria-invalid` and the text of the element its `aria-describedby` names. */
function problemWith(control: HTMLElement): { invalid: boolean; says: string } {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  return {
    invalid: control.getAttribute('aria-invalid') === 'true',
    says: ids
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim(),
  };
}

function setup(onAdd = vi.fn().mockResolvedValue(undefined)) {
  const service = createOverlayService();
  const onDone = vi.fn();
  render(
    <OverlayProvider service={service}>
      <Form onAdd={onAdd} onDone={onDone} />
    </OverlayProvider>,
  );
  return { onAdd, onDone, user: userEvent.setup(), toasts: () => service.getSnapshot().toasts.map((t) => t.text) };
}

describe('AddPickup, the rest of the form', () => {
  it('a second Enter while the first is being answered does not reach the host twice', async () => {
    let finish!: () => void;
    const onAdd = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { user } = setup(onAdd);
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:05:12');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line{Enter}{Enter}');
    expect(onAdd).toHaveBeenCalledTimes(1);
    finish();
  });

  it('refuses a line over 500 characters under the line box, not as a toast', async () => {
    const { onAdd, user, toasts } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:05:12');
    await user.click(screen.getByRole('textbox', { name: 'Line to re-record' }));
    await user.paste('a'.repeat(501));
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(problemWith(screen.getByRole('textbox', { name: 'Line to re-record' })).says).toBe('A line can be at most 500 characters.');
    expect(onAdd).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
  });

  it('shows 5:12 as 00:05:12 once the box is left', async () => {
    const { user } = setup();
    const time = screen.getByRole('textbox', { name: 'Time in the recording' });
    await user.type(time, '5:12');
    await user.tab();
    expect((time as HTMLInputElement).value).toBe('00:05:12');
  });

  it('lets the narrator choose the chapter when every chapter is showing', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(
      <OverlayProvider service={createOverlayService()}>
        <Form onAdd={onAdd} onDone={vi.fn()} everyChapter />
      </OverlayProvider>,
    );
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Chapter' }), 'c2');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:01:00');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith('c2', 60, 'A line'));
  });
});

describe('AddPickup', () => {
  it('add-by-hand-validates: an empty line is refused', async () => {
    const { onAdd, onDone, user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:05:12');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(problemWith(screen.getByRole('textbox', { name: 'Line to re-record' })).says).toBe('Type the line first.');
    expect(onAdd).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('a refusal is said once, under its field, and not also as a toast (rule 7: one surface)', async () => {
    const { user, toasts } = setup();
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(screen.getAllByText('Type the line first.')).toHaveLength(1);
    expect(toasts()).toEqual([]);
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(screen.getAllByText('Type the time like 00:05:12.')).toHaveLength(1);
    expect(toasts()).toEqual([]);
  });

  it('the time box hints at the format and cannot be mistaken for a typed time', () => {
    setup();
    const hint = screen.getByRole('textbox', { name: 'Time in the recording' }).getAttribute('placeholder');
    expect(hint).toBe('hh:mm:ss');
    expect(parseClock(hint ?? '')).toBeNull();
  });

  it('an empty line is said next to its field, which is marked invalid and described by it', async () => {
    const { user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:05:12');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    const line = screen.getByRole('textbox', { name: 'Line to re-record' });
    expect(problemWith(line)).toEqual({ invalid: true, says: 'Type the line first.' });
    expect(problemWith(screen.getByRole('textbox', { name: 'Time in the recording' })).invalid).toBe(false);
    await user.type(line, 'A');
    expect(problemWith(line)).toEqual({ invalid: false, says: '' });
  });

  it('a bad time is said next to the time field, which is marked invalid and described by it', async () => {
    const { user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), 'abc');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    const time = screen.getByRole('textbox', { name: 'Time in the recording' });
    expect(problemWith(time)).toEqual({ invalid: true, says: 'Type the time like 00:05:12.' });
    expect(problemWith(screen.getByRole('textbox', { name: 'Line to re-record' })).invalid).toBe(false);
    await user.type(time, '1');
    expect(problemWith(time)).toEqual({ invalid: false, says: '' });
  });

  it('keeps a typed tenth to the nearest second even when Enter is pressed in the time box (box not left first)', async () => {
    const { onAdd, user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'The salt was thick.');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '5:12.5{Enter}');
    expect(onAdd).toHaveBeenCalledWith('c1', 313, 'The salt was thick.');
  });

  it('a pasted Proof position (00:05:12.500) is accepted and shown as the nearest second once the box is left', async () => {
    const { onAdd, user } = setup();
    const time = screen.getByRole('textbox', { name: 'Time in the recording' });
    await user.type(time, '00:05:12.500');
    await user.tab();
    expect((time as HTMLInputElement).value).toBe('00:05:13');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'The salt was thick.');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(onAdd).toHaveBeenCalledWith('c1', 313, 'The salt was thick.');
  });

  it('refuses a time past 99:59:59, which the Time column could not hold, with the way to type it', async () => {
    const { onAdd, user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '100:00:00');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(problemWith(screen.getByRole('textbox', { name: 'Time in the recording' })).says).toBe('Type the time like 00:05:12.');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('a line with no usable time is refused', async () => {
    const { onAdd, user, toasts } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    expect(problemWith(screen.getByRole('textbox', { name: 'Time in the recording' })).says).toBe('Type the time like 00:05:12.');
    expect(toasts()).toEqual([]);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('add-by-hand-validates: a good line is added and the popover closes', async () => {
    const { onAdd, onDone, user } = setup();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '5:12.5');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), '  The salt was thick.  ');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    // A typed tenth is kept to the nearest second, as the box shows it once left (owner, #3590): 5:12.5 is 00:05:13.
    expect(onAdd).toHaveBeenCalledWith('c1', 313, 'The salt was thick.');
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });

  it('add-by-hand-validates: a host refusal keeps the text and says why', async () => {
    const { onDone, user, toasts } = setup(vi.fn().mockRejectedValue(new Error('That time is outside the chapter.')));
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '99:00');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
    await user.click(screen.getByRole('button', { name: 'Add pickup' }));
    await waitFor(() => expect(toasts()).toEqual(['That time is outside the chapter.']));
    expect(onDone).not.toHaveBeenCalled();
    expect((screen.getByRole('textbox', { name: 'Line to re-record' }) as HTMLInputElement).value).toBe('A line');
    expect((screen.getByRole('textbox', { name: 'Time in the recording' }) as HTMLInputElement).value).toBe('01:39:00');
  });

  it.each(['-1', '0', '5:99', '05:12.5555', '1e3', '∞', 'Infinity', '5:12 pm', '', '   ', '１２:００', '99999999:00'])(
    'absurd time %j is refused with the way to type it, and nothing is sent',
    async (text) => {
      const { onAdd, user, toasts } = setup();
      const box = screen.getByRole('textbox', { name: 'Time in the recording' });
      if (text.trim()) await user.type(box, text);
      await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'A line');
      await user.click(screen.getByRole('button', { name: 'Add pickup' }));
      expect(problemWith(box).says).toBe('Type the time like 00:05:12.');
      expect(toasts()).toEqual([]);
      expect(onAdd).not.toHaveBeenCalled();
    },
  );

  it.each(['مرحبا بالعالم', 'שלום עולם', '🦎 asks for a 🍺', 'a pop tart in the floppy drive', 'x'.repeat(500)])(
    'the line %j goes to the host as typed; the host decides anything but its length',
    async (line) => {
      const { onAdd, user } = setup();
      await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '00:00');
      await user.click(screen.getByRole('textbox', { name: 'Line to re-record' }));
      await user.paste(line);
      await user.click(screen.getByRole('button', { name: 'Add pickup' }));
      expect(onAdd).toHaveBeenCalledWith('c1', 0, line);
    },
  );

  it('a double press while the host is answering adds one line', async () => {
    let answer: () => void = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const { onAdd, user } = setup(vi.fn().mockReturnValue(held));
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '01:00');
    await user.type(screen.getByRole('textbox', { name: 'Line to re-record' }), 'Once');
    await user.dblClick(screen.getByRole('button', { name: 'Add pickup' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    answer();
  });
});

// Alignment audit (#2251): the popover had no title, no way out, and its chapter read as a heading (XPK-9, R3PK-5).
describe('add-pickup-alignment', () => {
  it('has a title, a Close, and names the chapter the line goes to', async () => {
    const onDone = vi.fn();
    render(
      <OverlayProvider service={createOverlayService()}>
        <Form onAdd={vi.fn()} onDone={onDone} />
      </OverlayProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Add a pickup' })).toBeTruthy();
    expect(screen.getByText('Chapter 1').closest('p')?.textContent).toBe('To Chapter 1');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    expect(onDone).toHaveBeenCalled();
  });
});

// holder: pickups/list/AddPickup.tsx
describe('add-pickup-typed-text-is-held (#3464)', () => {
  let registry: ReturnType<typeof useUnsavedDrafts>;
  /** The table's part: the draft outlives the popover, and the shell reads what is held. */
  function Host({ onAdd, view }: { onAdd: (chapterId: string, time: number, line: string) => Promise<unknown>; view: string }) {
    const [open, setOpen] = useState(true);
    const close = () => {
      setOpen(false);
      form.closed();
    };
    const form = useAddPickup({ chapterId: view, chapters: CHAPTERS, onAdd, onDone: close, open, onAsk: () => close(), onRefused: () => setOpen(true) });
    const drafts = useUnsavedDrafts();
    registry = drafts;
    const [said, setSaid] = useState('');
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <button
          onClick={() =>
            setSaid(
              drafts
                .heldNow()
                .map((draft) => draft.label)
                .join() || 'nothing',
            )
          }
        >
          Held?
        </button>
        <button onClick={() => void drafts.save().then((result) => setSaid(result.saved ? 'saved' : 'not saved'))}>Save all</button>
        <button onClick={() => drafts.discard()}>Discard all</button>
        <button onClick={() => drafts.asked()}>Ask</button>
        <button onClick={() => drafts.stayed()}>Stay</button>
        <output data-testid="said">{said}</output>
        {open ? <AddPickup form={form} chapterId={view} chapterName={view} chapters={CHAPTERS} onClose={close} /> : null}
      </>
    );
  }
  function hosted(onAdd = vi.fn().mockResolvedValue(undefined)) {
    const service = createOverlayService();
    const ui = (view: string) => (
      <OverlayProvider service={service}>
        <UnsavedDraftsProvider>
          <Host onAdd={onAdd} view={view} />
        </UnsavedDraftsProvider>
      </OverlayProvider>
    );
    const rendered = render(ui('c1'));
    const user = userEvent.setup();
    const press = (name: string) => user.click(screen.getByRole('button', { name }));
    return { onAdd, user, press, show: (view: string) => rendered.rerender(ui(view)), said: () => screen.getByTestId('said').textContent };
  }
  const lineBox = () => screen.getByRole('textbox', { name: 'Line to re-record' }) as HTMLInputElement;

  it('is still there after Close, is held, and Discard drops it', async () => {
    const { user, press, said } = hosted();
    await press('Held?');
    expect(said()).toBe('nothing');
    await user.type(lineBox(), 'A line');
    await press('Close');
    await press('Held?');
    expect(said()).toBe('the pickup you are adding');
    await press('Open');
    expect(lineBox().value).toBe('A line');
    await press('Discard all');
    expect(lineBox().value).toBe('');
  });

  it('keeps the chapter it was typed for when the page steps to another', async () => {
    const { onAdd, user, press, show } = hosted();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '1:00');
    await user.type(lineBox(), 'A line');
    show('c2');
    expect((screen.getByRole('combobox', { name: 'Chapter' }) as HTMLSelectElement).value).toBe('c1');
    await press('Add pickup');
    expect(onAdd).toHaveBeenCalledWith('c1', 60, 'A line');
  });

  it('the leave question saves it, and keeps one it cannot save', async () => {
    const { onAdd, user, press, said } = hosted();
    await user.type(lineBox(), 'A line');
    await press('Save all');
    await waitFor(() => expect(said()).toBe('not saved'));
    expect(onAdd).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '1:00');
    await expectHolderCleanAfterSave(() => registry.save());
    expect(onAdd).toHaveBeenCalledWith('c1', 60, 'A line');
  });

  it('text typed while a line is being added is not cleared by the answer', async () => {
    let finish!: () => void;
    const { user, press } = hosted(vi.fn(() => new Promise<void>((resolve) => (finish = resolve))));
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '1:00');
    await user.type(lineBox(), 'A line');
    await user.type(lineBox(), '{Enter}');
    await user.type(lineBox(), ' and more');
    finish();
    await press('Held?');
    // The form stayed open on the new text.
    expect(lineBox().value).toBe('A line and more');
  });

  it('a time the box rewrites while the line is being added is not new text', async () => {
    let finish!: () => void;
    const { user, press, said } = hosted(vi.fn(() => new Promise<void>((resolve) => (finish = resolve))));
    await user.type(lineBox(), 'A line');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '5:12.5{Enter}');
    await user.tab();
    finish();
    await press('Held?');
    expect(said()).toBe('nothing');
  });

  it('a Save from the leave question that cannot go through shows the form again with the reason', async () => {
    const { user, press } = hosted();
    await user.type(lineBox(), 'A line');
    await press('Close');
    await press('Save all');
    await press('Stay');
    expect(await screen.findByText('Type the time like 00:05:12.')).toBeTruthy();
    expect(lineBox().value).toBe('A line');
  });

  it('closed with nothing typed, it comes back without the old message or chapter', async () => {
    const { user, press, show } = hosted();
    await press('Add pickup');
    await user.type(lineBox(), 'A');
    show('c2');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Chapter' }), 'c2');
    // Picking the chapter in view keeps the list, and the focus, where they are.
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Chapter' }));
    await user.clear(lineBox());
    await press('Close');
    await press('Open');
    expect(screen.queryByText('Type the line first.')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Chapter' })).toBeNull();
  });

  it('a picked chapter survives clearing the line, and a change while adding keeps the form', async () => {
    let finish!: () => void;
    const onAdd = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { user, show } = hosted(onAdd);
    await user.type(lineBox(), 'A');
    show('c2');
    await user.clear(lineBox());
    await user.type(lineBox(), 'right words');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '1:00{Enter}');
    expect(onAdd).toHaveBeenCalledWith('c1', 60, 'right words');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Chapter' }), 'c2');
    finish();
    await waitFor(() => expect(lineBox().value).toBe('right words'));
  });

  it('the leave question closes the form, keeping what is typed', async () => {
    const { user, press } = hosted();
    await user.type(lineBox(), 'A line');
    await press('Ask');
    expect(screen.queryByRole('textbox', { name: 'Line to re-record' })).toBeNull();
    await press('Open');
    expect(lineBox().value).toBe('A line');
  });

  it('a slow Add the host then refuses, shared by the leave question, shows the form again', async () => {
    let refuse!: (error: Error) => void;
    const { user, press } = hosted(vi.fn(() => new Promise<void>((_, reject) => (refuse = reject))));
    await user.type(lineBox(), 'A line');
    await user.type(screen.getByRole('textbox', { name: 'Time in the recording' }), '1:00{Enter}');
    await press('Ask');
    await press('Save all');
    refuse(new Error('That line is already in the list.'));
    await press('Stay');
    expect(lineBox().value).toBe('A line');
  });
});

describe('AddPickup leaves the keyboard on the box that is wrong (#4395)', () => {
  it('a bad time, sent from the line box, takes the keyboard to the time; an empty line takes it back', async () => {
    const { user } = setup();
    const line = screen.getByRole('textbox', { name: 'Line to re-record' });
    const time = screen.getByRole('textbox', { name: 'Time in the recording' });
    await user.type(time, 'abc');
    await user.type(line, 'A line{Enter}');
    expect(document.activeElement).toBe(time);
    await user.clear(time);
    await user.type(time, '5:12');
    await user.clear(line);
    await user.type(time, '{Enter}');
    expect(document.activeElement).toBe(line);
  });
});
