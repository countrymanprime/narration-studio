// @vitest-environment jsdom
import { fireEvent, act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { MarkType } from '../../../../../api/contracts/marks';
import { createMockApi } from '../../../../../api/mockApi';
import { overlay } from '../../../../../overlay/overlayService';
import { createJournal } from '../../../../../studio/journal/createJournal';
import * as studio from '../../../../../studio/StudioProvider';
import type { NarrationApi } from '../../../../../types';
import { useSaveMarkTypes } from '../../../scriptPageHost';
import { useMarks } from '../../data/useScriptData';
import { Host } from './harness';
import { KEEP_ONE, MarksDialog } from './MarksDialog';
import { outwaitEcho } from '../../../../primitives/outwaitEcho';

let api: NarrationApi;
let toast: MockInstance<typeof overlay.toast>;
let save: MockInstance<NarrationApi['marksSaveTypes']>;

beforeEach(() => {
  api = createMockApi();
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
  save = vi.spyOn(api, 'marksSaveTypes');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const saveMarkTypes = async (types: MarkType[], removeUses: boolean): Promise<MarkType[] | null> => {
  try {
    return (await api.marksSaveTypes(types, removeUses)).types;
  } catch {
    return null;
  }
};

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Define marks…
      </button>
      {open && <MarksDialog saveMarkTypes={saveMarkTypes} onClose={() => setOpen(false)} />}
    </>
  );
}

async function openDialog(count = 6) {
  render(
    <Host api={api}>
      <Opener />
    </Host>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Define marks…' }));
  const dialog = await screen.findByRole('dialog', { name: 'Define how you mark up' });
  await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(count));
  return dialog;
}
const lastSaved = () => save.mock.calls.at(-1)![0];
// The Colour column's box of the mark at `index`: a button named "Colour: <chosen>", which opens the swatches.
const colourBox = (dialog: HTMLElement, index: number) => within(dialog).getAllByRole('button', { name: /^Colour: / })[index]!;

describe('define-marks-edits-the-types', () => {
  it('closes on a press outside the dialog: every change is saved as it is made, so no input is lost (issue 1706)', async () => {
    await openDialog();
    await outwaitEcho();
    await userEvent.click(document.querySelector('[data-dialog-backdrop]') as HTMLElement);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Define how you mark up' })).toBeNull());
  });

  it('saves a colour, a line and Asks as each changes, and the swatch follows', async () => {
    const dialog = await openDialog();
    const swatch = () => (within(dialog).getAllByTestId('mark-swatch')[0]!.firstElementChild as HTMLElement).style.background;
    const before = swatch();
    await userEvent.click(colourBox(dialog, 0));
    await userEvent.click(await screen.findByRole('radio', { name: 'Green' }));
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ key: 'stress', colour: 'ok' }));
    await waitFor(() => expect(swatch()).not.toBe(before));
    expect(swatch()).toBe('var(--ok)');
    await waitFor(() => expect(colourBox(dialog, 0).getAttribute('aria-label')).toBe('Colour: Green'));
    await userEvent.selectOptions(within(dialog).getAllByLabelText('Line')[0]!, 'wavy');
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ style: 'wavy' }));
    await userEvent.click(within(dialog).getAllByRole('checkbox', { name: 'Asks' })[0]!);
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ asks: true }));
  });

  it('saves a new name when the field is left', async () => {
    const dialog = await openDialog();
    const name = within(dialog).getAllByLabelText('Mark name')[0]!;
    await userEvent.clear(name);
    await userEvent.type(name, 'Stress');
    expect(save).not.toHaveBeenCalled();
    await userEvent.tab();
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ key: 'stress', name: 'Stress' }));
  });

  it('saves a new name at Enter too (#3495)', async () => {
    const dialog = await openDialog();
    const name = within(dialog).getAllByLabelText('Mark name')[0]!;
    await userEvent.clear(name);
    await userEvent.type(name, 'Stress{Enter}');
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ key: 'stress', name: 'Stress' }));
  });

  it('keeps what is typed after Enter while its save is out (#3495)', async () => {
    const dialog = await openDialog();
    const name = within(dialog).getAllByLabelText('Mark name')[0]! as HTMLInputElement;
    const real = save.getMockImplementation()!;
    let release!: () => void;
    save.mockImplementationOnce(async (...args: Parameters<typeof real>) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(...args);
    });
    await userEvent.clear(name);
    await userEvent.type(name, 'Stress{Enter}');
    await userEvent.type(name, ' point');
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(name.value).toBe('Stress point');
  });

  // The page's own save: it reads the marks again, so the host's names come back a moment after the answer.
  it('keeps what is typed after Enter when the marks are read again after its save (#3495)', async () => {
    function PageSave() {
      const marks = useMarks();
      return <MarksDialog saveMarkTypes={useSaveMarkTypes(marks.retry)} onClose={() => undefined} />;
    }
    const real = api.marksList.bind(api);
    let reads = 0;
    vi.spyOn(api, 'marksList').mockImplementation(async () => {
      if (reads++ > 0) await new Promise((resolve) => setTimeout(resolve, 60));
      return real();
    });
    render(
      <Host api={api}>
        <PageSave />
      </Host>,
    );
    const name = (await screen.findAllByLabelText('Mark name'))[0]! as HTMLInputElement;
    await userEvent.clear(name);
    await userEvent.type(name, 'Stress{Enter}');
    await userEvent.type(name, ' point');
    await waitFor(() => expect(reads).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(name.value).toBe('Stress point');
  });

  const renameAndEscape = async (dialog: HTMLElement) => {
    const name = within(dialog).getAllByLabelText('Mark name')[0]! as HTMLInputElement;
    await userEvent.clear(name);
    await userEvent.type(name, 'Stress');
    await userEvent.keyboard('{Escape}');
    const question = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    // The question took the keyboard from the box, which is not leaving it: nothing is saved before the answer.
    await act(async () => {});
    expect(save).not.toHaveBeenCalled();
    return { name, answer: (label: string) => userEvent.click(within(question).getByRole('button', { name: label })) };
  };

  it('Escape with a renamed mark type asks, and Save saves the name and closes (#3458, #4826)', async () => {
    const { answer } = await renameAndEscape(await openDialog());
    await answer('Save');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Define how you mark up' })).toBeNull());
    expect(lastSaved()[0]).toMatchObject({ key: 'stress', name: 'Stress' });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a Save the host refuses keeps the dialog open with the name, and leaving asks again (#4826)', async () => {
    const { name, answer } = await renameAndEscape(await openDialog());
    save.mockRejectedValueOnce(new Error('refused'));
    await answer('Save');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(name.value).toBe('Stress'));
    await waitFor(() => expect(document.activeElement).toBe(name));
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('alertdialog', { name: 'Unsaved changes' })).toBeTruthy();
  });

  it.each(['Discard', 'Save'])('%s from the question gives the keyboard back to what opened the dialog (#4826)', async (choice) => {
    const { answer } = await renameAndEscape(await openDialog());
    await answer(choice);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Define how you mark up' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Define marks…' })));
  });

  it('a second Escape while Save is waiting keeps the dialog, so a refusal keeps the name (#4826)', async () => {
    const { name, answer } = await renameAndEscape(await openDialog());
    let refuse!: () => void;
    save.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = () => reject(new Error('refused')))));
    await answer('Save');
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Define how you mark up' })).toBeTruthy();
    await act(async () => refuse());
    await waitFor(() => expect(name.value).toBe('Stress'));
  });

  it('a late answer to a Save does not close the dialog opened since (#4826)', async () => {
    const { answer } = await renameAndEscape(await openDialog());
    let keep!: () => void;
    save.mockImplementationOnce((types) => new Promise((resolve) => (keep = () => resolve({ types } as never))));
    await answer('Save');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await userEvent.click(screen.getByRole('button', { name: 'Define marks…' }));
    await act(async () => keep());
    expect(screen.getByRole('dialog', { name: 'Define how you mark up' })).toBeTruthy();
  });

  it('Done closes while a Save the host never answers is waiting (#4826)', async () => {
    const { answer } = await renameAndEscape(await openDialog());
    save.mockImplementationOnce(() => new Promise(() => {}));
    await answer('Save');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Define how you mark up' })).toBeNull());
  });

  it('a new mark takes no typing until the host has answered for it (#4826)', async () => {
    const dialog = await openDialog();
    save.mockImplementationOnce(() => new Promise(() => {}));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a mark' }));
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(7));
    expect(within(dialog).getAllByLabelText<HTMLInputElement>('Mark name')[6]!.readOnly).toBe(true);
  });

  it('adds a mark the host names', async () => {
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a mark' }));
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(7));
    expect(lastSaved().at(-1)).toMatchObject({ key: '', name: 'New mark' });
  });

  it('removes an unused type at once', async () => {
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Remove' })[2]!);
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(5));
    expect(save).toHaveBeenLastCalledWith(expect.any(Array), false);
  });

  it('asks once, "Remove N uses too?", before removing a used type with its marks', async () => {
    const first = (await api.manuscriptParagraphs('chapter-1'))[0]!;
    await api.marksAdd(first.chapterId, first.id, 0, 5, 'stress', '');
    await api.marksAdd(first.chapterId, first.id, 6, 9, 'stress', '');
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Remove' })[0]!);
    expect(save).not.toHaveBeenCalled();
    // The question stays on screen as words, so the narrator sees what the second press also removes.
    expect(within(dialog).getByRole('status').textContent).toBe('Remove 2 uses too?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove 2 uses too?' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(expect.not.arrayContaining([expect.objectContaining({ key: 'stress' })]), true);
    expect((await api.marksList()).marks).toHaveLength(0);
  });

  it('backs out of the question without removing anything', async () => {
    const first = (await api.manuscriptParagraphs('chapter-1'))[0]!;
    await api.marksAdd(first.chapterId, first.id, 0, 5, 'stress', '');
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Remove' })[0]!);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep the mark type' }));
    expect(within(dialog).queryByRole('status')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect((await api.marksList()).marks).toHaveLength(1);
  });

  it('cannot remove the last type', async () => {
    await api.marksSaveTypes([{ key: 'note', name: 'Note', colour: 'violet', style: 'double', asks: false }], true);
    const dialog = await openDialog(1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(toast).toHaveBeenCalledWith(KEEP_ONE);
    expect(save).toHaveBeenCalledTimes(1);
    expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(1);
  });
});

// The colour box opens a row of swatches, and an arrow key saves each step: a narrator crossing the row sends several saves before the first answers.
describe('rapid colour changes (Define marks)', () => {
  type Pending = { types: MarkType[]; answer: (types: MarkType[] | null) => void };

  async function openSlowDialog() {
    const sent: Pending[] = [];
    const slowSave = (types: MarkType[]): Promise<MarkType[] | null> => new Promise((resolve) => sent.push({ types, answer: resolve }));
    render(
      <Host api={api}>
        <MarksDialog saveMarkTypes={slowSave} onClose={() => undefined} />
      </Host>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Define how you mark up' });
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(6));
    await userEvent.click(colourBox(dialog, 0));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Copper' })));
    return { dialog, sent };
  }
  const checkedColour = () =>
    screen
      .getAllByRole('radio')
      .find((radio) => radio.getAttribute('aria-checked') === 'true')
      ?.getAttribute('aria-label');

  it('three arrow keys send three saves in order and keep focus on the swatch, with no answer yet', async () => {
    const { sent } = await openSlowDialog();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(sent.map((save) => save.types[0]!.colour)).toEqual(['info', 'ok', 'warn']);
    expect(checkedColour()).toBe('Amber');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Amber' }));
  });

  it('answers in order: an earlier answer does not put its colour back while a later save is out', async () => {
    const { dialog, sent } = await openSlowDialog();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await act(async () => sent[0]!.answer(sent[0]!.types));
    expect(checkedColour()).toBe('Green');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Green' }));
    await act(async () => sent[1]!.answer(sent[1]!.types));
    expect(checkedColour()).toBe('Green');
    expect(colourBox(dialog, 0).getAttribute('aria-label')).toBe('Colour: Green');
  });

  it('answers out of order: the last colour chosen stays, whichever answer comes last', async () => {
    const { dialog, sent } = await openSlowDialog();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await act(async () => sent[1]!.answer(sent[1]!.types));
    await act(async () => sent[0]!.answer(sent[0]!.types));
    expect(checkedColour()).toBe('Green');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Green' }));
    // The next change is built on the last colour, not on the late answer's.
    await userEvent.keyboard('{Escape}{Escape}');
    await userEvent.click(within(dialog).getAllByRole('checkbox', { name: 'Asks' })[0]!);
    expect(sent[2]!.types[0]).toMatchObject({ colour: 'ok', asks: true });
  });

  it('a refused save puts back the last colour the host kept, not an older one', async () => {
    const { dialog, sent } = await openSlowDialog();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await act(async () => sent[0]!.answer(sent[0]!.types));
    await act(async () => sent[1]!.answer(null));
    expect(checkedColour()).toBe('Blue');
    expect(colourBox(dialog, 0).getAttribute('aria-label')).toBe('Colour: Blue');
  });
});

// C4 (#3680): a new mark has no key until the host answers, and its row was keyed by that key: the answer redrew the row and closed its swatches.
describe('a row outlives the save that gives it a key (Define marks)', () => {
  it('the swatches of a new mark stay open when its save answers', async () => {
    const sent: { types: MarkType[]; answer: (types: MarkType[] | null) => void }[] = [];
    const slowSave = (types: MarkType[]): Promise<MarkType[] | null> => new Promise((resolve) => sent.push({ types, answer: resolve }));
    render(
      <Host api={api}>
        <MarksDialog saveMarkTypes={slowSave} onClose={() => undefined} />
      </Host>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Define how you mark up' });
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(6));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a mark' }));
    const newBox = colourBox(dialog, 6);
    const newName = within(dialog).getAllByLabelText('Mark name')[6]!;
    await userEvent.click(newBox);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Red' })));
    // The host answers the add: the new mark now has its key.
    await act(async () => sent[0]!.answer(sent[0]!.types.map((type) => (type.key ? type : { ...type, key: 'mark-7' }))));
    expect(screen.getByRole('radiogroup', { name: 'Colour' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Red' }));
    // The row is the one that was drawn, not a new one in its place.
    expect(colourBox(dialog, 6)).toBe(newBox);
    expect(within(dialog).getAllByLabelText('Mark name')[6]).toBe(newName);
    // A pick now is saved for the mark under its key.
    await userEvent.keyboard('{ArrowRight}');
    expect(sent[1]!.types[6]).toMatchObject({ key: 'mark-7', colour: 'violet' });
  });

  it('removing a mark above keeps the rows below it', async () => {
    const dialog = await openDialog();
    const third = within(dialog).getAllByLabelText('Mark name')[2]!;
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Remove' })[0]!);
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(5));
    expect(within(dialog).getAllByLabelText('Mark name')[1]).toBe(third);
  });
});

describe('focus-and-aria (Define marks)', () => {
  it('is a named dialog and gives focus back to its opener on Done', async () => {
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Define marks…' })));
  });
});

describe('a-double-click-removes-one-mark (#4466)', () => {
  it('takes one mark for a double click and one more for a separate click', async () => {
    const dialog = await openDialog();
    const bins = () => within(dialog).getAllByRole('button', { name: 'Remove' });
    const count = () => within(dialog).getAllByLabelText('Mark name').length;
    // The second click of the double click lands on whatever bin moved up into its place.
    fireEvent.click(bins()[3]!, { detail: 1 });
    await waitFor(() => expect(count()).toBe(5));
    fireEvent.click(bins()[3]!, { detail: 2 });
    expect(count()).toBe(5);
    await userEvent.click(bins()[4]!);
    expect(count()).toBe(4);
  });
});

// A removed type comes back whole, with every mark it had, by one Undo (#4531).
describe('undo of a removed mark type', () => {
  function PageSave() {
    const marks = useMarks();
    const save = useSaveMarkTypes(marks.retry);
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOpen((was) => !was)}>
          Toggle
        </button>
        {open && <MarksDialog saveMarkTypes={save} onClose={() => setOpen(false)} />}
      </>
    );
  }

  // A type from the middle of the list, so that its place is part of what comes back.
  async function removeUsedType() {
    const first = (await api.manuscriptParagraphs('chapter-1'))[0]!;
    await api.marksAdd(first.chapterId, first.id, 0, 5, 'pace', 'n');
    await api.marksAdd(first.chapterId, first.id, 6, 9, 'pace', '');
    const before = await api.marksList();
    const type = before.types.find((row) => row.key === 'pace')!;
    const index = before.types.indexOf(type);
    const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    render(
      <Host api={api}>
        <PageSave />
      </Host>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Define how you mark up' });
    await waitFor(() => expect(within(dialog).getAllByLabelText('Mark name')).toHaveLength(before.types.length));
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Remove' })[index]!);
    await outwaitEcho();
    await userEvent.click(within(dialog).getByRole('button', { name: /^Remove \d+ uses? too\?$/ }));
    await waitFor(() => expect(offered).toHaveBeenCalledOnce());
    return { before, type, offered };
  }

  it('puts the type and its marks back as they were, after the dialog was closed and opened too', async () => {
    const { before, type, offered } = await removeUsedType();
    expect(offered.mock.calls[0]![0]).toContain(`Removed “${type.name}” and `);
    expect((await api.marksList()).types.some((row) => row.key === type.key)).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Define how you mark up' })).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Toggle' }));
    await act(async () => void (await offered.mock.calls[0]![1]()));
    expect(await api.marksList()).toEqual(before);
    await waitFor(() => expect(screen.getAllByLabelText('Mark name')).toHaveLength(before.types.length));
  });

  it('goes back beside another of its name, as saving allows', async () => {
    const { type, offered } = await removeUsedType();
    const now = await api.marksList();
    await api.marksSaveTypes([...now.types, { key: '', name: type.name, colour: 'ok', style: 'box', asks: false }], false);
    await act(async () => void (await offered.mock.calls[0]![1]()));
    expect((await api.marksList()).types.filter((row) => row.name === type.name)).toHaveLength(2);
  });

  it('keeps the step when the text has changed, and says what was not put back', async () => {
    vi.spyOn(api, 'marksRestoreType').mockRejectedValue(new Error('the text under one of its marks has changed'));
    const { type, offered } = await removeUsedType();
    const undo = offered.mock.calls[0]![1];
    const refused = { ok: false, refusal: { code: 'host_refused', reason: `“${type.name}” was not put back: the text under one of its marks has changed.` } };
    expect(await undo()).toMatchObject(refused);
    expect(await undo()).toMatchObject(refused);
  });

  it('lets the step go once the type is there again', async () => {
    const { before, offered } = await removeUsedType();
    await api.marksSaveTypes(before.types, false);
    const undo = offered.mock.calls[0]![1];
    expect(await undo()).toMatchObject({ ok: false, refusal: { reason: expect.stringContaining('was not put back: it is already in the list.') } });
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'already-undone' } });
  });

  it('keeps the step when the refusal can be put right', async () => {
    vi.spyOn(api, 'marksRestoreType').mockRejectedValue(new Error('a project can keep at most 24 mark types'));
    const { offered } = await removeUsedType();
    const undo = offered.mock.calls[0]![1];
    await undo();
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'host_refused' } });
  });

  it('names the type and its marks in History', async () => {
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });
    vi.spyOn(studio, 'useJournalOrOwn').mockReturnValue(journal);
    const { type } = await removeUsedType();
    expect(journal.newest()?.label).toBe(`Removed the mark type “${type.name}” and 2 marks`);
  });

  // The dialog drops a row at once, so a second change can be made while the first save is out.
  it('gives each of two quick removals its own Undo', async () => {
    const offered = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const real = api.marksSaveTypes.bind(api);
    let release!: () => void;
    vi.spyOn(api, 'marksSaveTypes').mockImplementationOnce(async (...args: Parameters<typeof real>) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(...args);
    });
    const { result } = renderHook(() => useSaveMarkTypes(() => undefined), { wrapper: ({ children }) => <Host api={api}>{children}</Host> });
    const [first, second, ...rest] = (await api.marksList()).types;
    const one = result.current([second!, ...rest], true);
    const two = result.current(rest, true);
    await waitFor(() => expect(release).toBeDefined());
    release();
    await act(async () => void (await Promise.all([one, two])));
    expect(offered.mock.calls.map((call) => call[0])).toEqual([expect.stringContaining(first!.name), expect.stringContaining(second!.name)]);
  });

  it('saves nothing into a project opened while the save waited', async () => {
    let open = true;
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown', projectMark: () => () => open });
    vi.spyOn(studio, 'useJournalOrOwn').mockReturnValue(journal);
    const saved = vi.spyOn(api, 'marksSaveTypes');
    const { result } = renderHook(() => useSaveMarkTypes(() => undefined), { wrapper: ({ children }) => <Host api={api}>{children}</Host> });
    const [, ...rest] = (await api.marksList()).types;
    const done = result.current(rest, true);
    open = false;
    expect(await done).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });
});
