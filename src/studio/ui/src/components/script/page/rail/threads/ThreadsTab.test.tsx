// @vitest-environment jsdom
// The Notes tab over the browser mock host: every mark of the chapter as a thread, the thread of a card and what its buttons do.
import { act, fireEvent, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ApiProvider } from '../../../../../api/ApiContext';
import type { Mark } from '../../../../../api/contracts/marks';
import { createMockApi } from '../../../../../api/mockApi';
import { overlay } from '../../../../../overlay/overlayService';
import { expectHolderCleanAfterSave } from '../../../../../studio/drafts/holderContract';
import { UnsavedDraftsProvider, useUnsavedDrafts } from '../../../../../studio/drafts/unsavedDrafts';
import { StudioProvider } from '../../../../../studio/StudioProvider';
import type { NarrationApi } from '../../../../../types';
import { TooltipProvider } from '../../../../primitives/Tooltip';
import { useScriptView } from '../../data/useScriptData';
import type { ScriptViewState } from '../../data/scriptView';
import { ThreadsTab, type ThreadsTabProps } from './ThreadsTab';

let api: NarrationApi;
let toast: MockInstance<typeof overlay.toast>;
let toastUndo: MockInstance<typeof overlay.toastUndo>;
let view: ScriptViewState;
let setView: ReturnType<typeof useScriptView<ScriptViewState>>[1];

beforeEach(() => {
  api = createMockApi();
  toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
  toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const lineOf = (mark: Mark) => `Chapter 1 · ¶ ${(mark.paragraph ?? 0) + 1}`;

/** A note on the first line, and a query on the second with the author's reply. */
async function seed() {
  const [first, second] = await api.manuscriptParagraphs('chapter-1');
  const note = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'stress', 'Lean on this word.');
  const asked = await api.marksAdd(second!.chapterId, second!.id, 0, 5, 'ask', 'Is this the live animal?');
  const query = await api.marksReply(asked.id, 'author', 'They meant the live animals.');
  return { note, query };
}

let registry: ReturnType<typeof useUnsavedDrafts>;
function RegistryProbe() {
  registry = useUnsavedDrafts();
  return null;
}

function Probe() {
  [view, setView] = useScriptView((state) => state);
  return null;
}

function tree(onShowInText: () => void, props: Partial<ThreadsTabProps>) {
  return (
    <ApiProvider api={api}>
      <StudioProvider>
        <TooltipProvider>
          <UnsavedDraftsProvider>
            <RegistryProbe />
            <Probe />
            {/* The shell's focusable landmark, which a Retry that goes away hands focus to. */}
            <main tabIndex={-1}>
              <ThreadsTab chapterId="chapter-1" lineOf={lineOf} onShowInText={onShowInText} {...props} />
            </main>
          </UnsavedDraftsProvider>
        </TooltipProvider>
      </StudioProvider>
    </ApiProvider>
  );
}

function mount(props: Partial<ThreadsTabProps> = {}) {
  const onShowInText = vi.fn();
  const utils = render(tree(onShowInText, props));
  return { onShowInText, user: userEvent.setup(), rerenderWith: (next: Partial<ThreadsTabProps>) => utils.rerender(tree(onShowInText, next)) };
}

const marks = async () => (await api.marksList()).marks;
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-mark="${id}"]`)!);

describe('every-mark-of-the-chapter-is-a-threaded-note', () => {
  it('lists a plain mark with the type select and quote, and no status or copy button', async () => {
    const { note } = await seed();
    mount();
    const found = await screen.findByRole('article', { name: /Word stress/ });
    expect(found.getAttribute('data-mark')).toBe(note.id);
    const inCard = within(found);
    expect((inCard.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement).value).toBe('stress');
    expect(inCard.getByText(`“${note.quote}”`)).toBeTruthy();
    expect(inCard.getByText('Lean on this word.')).toBeTruthy();
    expect(inCard.queryByText('Open')).toBeNull();
    expect(inCard.queryByRole('button', { name: 'Copy the note' })).toBeNull();
  });

  it('lists a mark that asks beside it, with its status pill and the whole thread', async () => {
    const { query } = await seed();
    mount();
    const found = await screen.findByRole('article', { name: /Query for author/ });
    const inCard = within(found);
    expect(found.getAttribute('data-mark')).toBe(query.id);
    expect(inCard.getByText('Open')).toBeTruthy();
    expect(inCard.getByText('Is this the live animal?')).toBeTruthy();
    expect(inCard.getByText('They meant the live animals.')).toBeTruthy();
    expect(inCard.getByText('Author')).toBeTruthy();
    expect(screen.getByRole('article', { name: /Word stress/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open 1' })).toBeNull();
  });

  it('says so when the chapter has no notes', async () => {
    mount();
    expect(await screen.findByText('No notes in this chapter yet. Select text and choose Mark.')).toBeTruthy();
  });

  it('a failed read says the notes could not be read, with Retry, and claims no empty list', async () => {
    let fail = true;
    const base = api;
    api = { ...base, marksList: () => (fail ? Promise.reject(new Error('The marks file could not be read.')) : base.marksList()) };
    const { user } = mount();
    expect(await screen.findByText('The notes could not be read.')).toBeTruthy();
    expect(screen.queryByText(/No notes in this chapter/)).toBeNull();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('The notes could not be read.')).toBeNull());
  });
});

describe('a failed read and Retry', () => {
  it('keeps the keyboard in the notes when Retry removes the error it was pressed on', async () => {
    let fail = true;
    const base = api;
    api = { ...base, marksList: () => (fail ? Promise.reject(new Error('The marks file could not be read.')) : base.marksList()) };
    const { user } = mount();
    await screen.findByText('The notes could not be read.');
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('The notes could not be read.')).toBeNull());
    expect(document.activeElement).not.toBe(screen.getByRole('main'));
    expect(screen.getByRole('main').contains(document.activeElement)).toBe(true);
  });
});

describe('adds-to-a-thread-and-resolves-and-reopens', () => {
  it('Reply appends as the author, Resolve and Reopen toggle the status', async () => {
    const { query } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.type(card(query.id).getByRole('textbox', { name: 'Reply or note' }), 'Also the stuffed ones.');
    await user.click(card(query.id).getByRole('button', { name: 'Reply' }));
    await waitFor(async () => expect((await marks())[1]?.thread.at(-1)).toMatchObject({ who: 'author', text: 'Also the stuffed ones.' }));
    expect(card(query.id).getByText('Also the stuffed ones.')).toBeTruthy();
    expect((card(query.id).getByRole('textbox', { name: 'Reply or note' }) as HTMLTextAreaElement).value).toBe('');

    await user.click(card(query.id).getByRole('button', { name: 'Mark resolved' }));
    await waitFor(async () => expect((await marks())[1]?.status).toBe('resolved'));
    expect(await card(query.id).findByText('Resolved')).toBeTruthy();
    await user.click(card(query.id).getByRole('button', { name: 'Reopen' }));
    await waitFor(async () => expect((await marks())[1]?.status).toBe('open'));
  });

  it('the who-select sends the reply as the narrator', async () => {
    const { query } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getByRole('button', { name: 'My note' }));
    await user.type(card(query.id).getByRole('textbox', { name: 'Reply or note' }), 'Checked the text.');
    await user.click(card(query.id).getByRole('button', { name: 'Reply' }));
    await waitFor(async () => expect((await marks())[1]?.thread.at(-1)).toMatchObject({ who: 'you', text: 'Checked the text.' }));
  });

  it('an empty reply is refused with a sentence and no call', async () => {
    const { query } = await seed();
    const reply = vi.spyOn(api, 'marksReply');
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getByRole('button', { name: 'Reply' }));
    expect(toast).toHaveBeenCalledWith('Write the reply or note first.');
    expect(reply).not.toHaveBeenCalled();
  });
});

// What a card keeps while the narrator is typing in it, through every change the page makes to the mark under it (#3400, qa-breaker on #3458).
describe('a right-to-left quote in the held reply label (#4129)', () => {
  it('names the quote isolated in "your reply on <quote>"', async () => {
    await seed();
    // An Arabic quote, written with escapes so no right-to-left character sits in the source.
    const quote = '\u0643\u0644\u0645\u0629';
    const list = api.marksList.bind(api);
    vi.spyOn(api, 'marksList').mockImplementation(async (...args) => {
      const all = await list(...args);
      return { ...all, marks: all.marks.map((mark) => ({ ...mark, quote })) };
    });
    const { user } = mount();
    await user.type((await screen.findAllByRole('textbox', { name: /Add to this note|Reply or note/ }))[0]!, 'a reply');
    expect(registry.heldNow().map((held) => held.label)).toContain(`your reply on \u201C\u2068${quote}\u2069\u201D`);
  });
});

describe('a typed reply survives what happens to its note', () => {
  it('changing the Type of the note keeps the reply typed under it', async () => {
    const { note } = await seed();
    const { user } = mount();
    const box = await screen.findByRole('textbox', { name: 'Add to this note' });
    await user.type(box, 'still here');
    const type = card(note.id).getByRole('combobox', { name: 'Type' }) as HTMLSelectElement;
    const other = [...type.options].find((option) => option.value !== note.type)!.value;
    await user.selectOptions(type, other);
    await waitFor(async () => expect((await marks()).some((mark) => mark.type === other)).toBe(true));
    expect((screen.getAllByRole('textbox', { name: /Add to this note|Reply or note/ })[0] as HTMLTextAreaElement).value).toBe('still here');
  });

  it('selecting the other of two notes on one passage and type does not hand the reply to it', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const one = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'stress', 'FIRST');
    const two = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'stress', 'SECOND');
    mount();
    await screen.findByRole('article', { name: /Word stress/, hidden: false }).catch(() => undefined);
    await waitFor(() => expect(document.querySelectorAll('[data-mark]').length).toBe(2));
    await userEvent.type(card(one.id).getByRole('textbox', { name: 'Add to this note' }), 'for-FIRST');
    act(() => setView({ sel: two.id }));
    await waitFor(() => expect(document.querySelector('[data-mark]')!.getAttribute('data-mark')).toBe(two.id));
    expect((card(one.id).getByRole('textbox', { name: 'Add to this note' }) as HTMLTextAreaElement).value).toBe('for-FIRST');
    expect((card(two.id).getByRole('textbox', { name: 'Add to this note' }) as HTMLTextAreaElement).value).toBe('');
  });

  it('a chapter that holds a reply stays the one shown when the reader scrolls into the next, until the reply is gone', async () => {
    const { note } = await seed();
    const { user, rerenderWith } = mount();
    await user.type(await screen.findByRole('textbox', { name: 'Add to this note' }), 'kept across chapters');
    rerenderWith({ chapterId: 'chapter-2' });
    expect((card(note.id).getByRole('textbox', { name: 'Add to this note' }) as HTMLTextAreaElement).value).toBe('kept across chapters');
    expect(screen.getByText('Showing the chapter you are typing in.')).toBeTruthy();
    act(() => void registry.discard());
    rerenderWith({ chapterId: 'chapter-2' });
    await waitFor(() => expect(document.querySelector(`[data-mark="${note.id}"]`)).toBeNull());
    expect(screen.queryByText('Showing the chapter you are typing in.')).toBeNull();
  });
});

describe('deleting while typing in the same card', () => {
  it('"Delete the note" asks when an edit of one of its messages is typed, and Cancel leaves both', async () => {
    const { query } = await seed();
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(false);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getAllByRole('button', { name: 'Edit this message' }).at(-1)!);
    const box = card(query.id).getByRole('textbox', { name: 'Edit message' });
    await user.clear(box);
    await user.type(box, 'EDITED');
    await user.click(card(query.id).getByRole('button', { name: 'Delete the note' }));
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete the note?' }));
    expect((await marks()).some((mark) => mark.id === query.id)).toBe(true);
    expect((card(query.id).getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement).value).toBe('EDITED');
  });

  it('deleting an earlier message while editing a later one asks, and never saves the typed text onto another message', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const asked = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'ask', 'Opening question?');
    await api.marksReply(asked.id, 'author', 'reply one');
    await api.marksReply(asked.id, 'author', 'reply two');
    await api.marksReply(asked.id, 'author', 'reply three');
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    const answers: Array<() => void> = [];
    let holding = false;
    act(() => registry.setShell({ ask: (run) => (holding ? void answers.push(run) : run()), go: () => {} }));
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[2]!);
    const box = card(asked.id).getByRole('textbox', { name: 'Edit message' });
    await user.clear(box);
    await user.type(box, 'EDITED reply two');
    holding = true;
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    // Asked, and nothing happened yet: the thread is whole and the editor keeps its text.
    expect(answers).toHaveLength(1);
    expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(3);
    expect((card(asked.id).getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement).value).toBe('EDITED reply two');
    // Discard & continue: the message goes and the editor stays on its own message with the text typed in it; a Save writes onto that message and no other.
    await act(async () => answers[0]!());
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    await user.click(card(asked.id).getByRole('button', { name: 'Save the note' }));
    await waitFor(async () =>
      expect((await marks()).find((mark) => mark.id === asked.id)?.thread.map((message) => message.text)).toEqual(['EDITED reply two', 'reply three']),
    );
  });
});

describe('the Notes list while a reply is typed (#3458, qa-breaker round 2)', () => {
  it('says why it stays on the chapter, once, and "Show in text" on its own note compares with that chapter', async () => {
    const { note } = await seed();
    const { user, rerenderWith, onShowInText } = mount();
    await user.type(await screen.findByRole('textbox', { name: 'Add to this note' }), 'kept');
    rerenderWith({ chapterId: 'chapter-2' });
    rerenderWith({ chapterId: 'chapter-2' });
    expect(toast.mock.calls.filter(([text]) => String(text).includes('The notes stay on the chapter')).length).toBe(1);
    await user.click(card(note.id).getByRole('button', { name: 'Show in text' }));
    expect(onShowInText).toHaveBeenCalledWith(note.id, 'chapter-1');
  });

  it('a reply typed with text added at the start while it was sent leaves only the added text', async () => {
    const { note } = await seed();
    const { user } = mount();
    let release: () => void = () => {};
    const real = api.marksReply.bind(api);
    vi.spyOn(api, 'marksReply').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return real(...args);
    });
    const box = (await screen.findByRole('textbox', { name: 'Add to this note' })) as HTMLTextAreaElement;
    await user.type(box, 'once');
    await user.click(card(note.id).getByRole('button', { name: 'Reply' }));
    await user.click(box);
    await user.keyboard('{Control>}{Home}{/Control}PRE ');
    release();
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === note.id)?.thread.at(-1)?.text).toBe('once'));
    expect(box.value).toBe('PRE ');
  });

  it('text typed into a clean editor while an earlier message is being deleted is kept', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const asked = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'ask', 'Opening question?');
    await api.marksReply(asked.id, 'author', 'reply one');
    await api.marksReply(asked.id, 'author', 'reply two');
    await api.marksReply(asked.id, 'author', 'reply three');
    let release: () => void = () => {};
    const real = api.marksDeleteMessage.bind(api);
    vi.spyOn(api, 'marksDeleteMessage').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return real(...args);
    });
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[3]!);
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    const box = card(asked.id).getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement;
    await user.type(box, ' plus typed during the delete');
    release();
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    expect((card(asked.id).getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement).value).toBe('reply three plus typed during the delete');
  });
});

describe('a reply typed while the first is being added', () => {
  it('stays in the box when the save resolves (#3400)', async () => {
    const { note } = await seed();
    const { user } = mount();
    let release: () => void = () => {};
    const real = api.marksReply.bind(api);
    vi.spyOn(api, 'marksReply').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return real(...args);
    });
    const box = await screen.findByRole('textbox', { name: 'Add to this note' });
    await user.type(box, 'First');
    await user.click(card(note.id).getByRole('button', { name: 'Reply' }));
    await user.type(box, ' and more');
    release();
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === note.id)?.thread.at(-1)?.text).toBe('First'));
    // The part already sent is not left in the box, or the next Reply would send it twice.
    expect((box as HTMLTextAreaElement).value).toBe(' and more');
  });
});

// holder: script/page/rail/threads/NoteCard.tsx
// holder: script/page/rail/threads/MessageEditor.tsx
describe('holders-render-clean-after-their-save', () => {
  it('a reply typed under a note renders clean once the registry has saved it', async () => {
    const { note } = await seed();
    const { user } = mount();
    await user.type(await screen.findByRole('textbox', { name: 'Add to this note' }), 'A reply');
    expect(registry.heldNow().length).toBe(1);
    await expectHolderCleanAfterSave(() => registry.save());
    expect(registry.heldNow()).toEqual([]);
    expect((await marks()).find((mark) => mark.id === note.id)?.thread.at(-1)?.text).toBe('A reply');
  });

  it('an edited message renders clean once the registry has saved it', async () => {
    const { query } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getAllByRole('button', { name: 'Edit this message' }).at(-1)!);
    const box = card(query.id).getByRole('textbox', { name: 'Edit message' });
    await user.clear(box);
    await user.type(box, 'Changed wording');
    expect(registry.heldNow().length).toBe(1);
    await expectHolderCleanAfterSave(() => registry.save());
    expect(registry.heldNow()).toEqual([]);
  });
});

describe('edits-a-message-and-deletes-one-with-undo', () => {
  it('Edit shows a labelled textarea; Save changes the message and Discard edit leaves it', async () => {
    const { query } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    const edit = () => card(query.id).getAllByRole('button', { name: 'Edit this message' }).at(-1)!;
    await user.click(edit());
    expect(card(query.id).getByRole('textbox', { name: 'Edit message' })).toBeTruthy();
    await user.click(card(query.id).getByRole('button', { name: 'Discard edit' }));
    expect(card(query.id).queryByRole('textbox', { name: 'Edit message' })).toBeNull();

    await user.click(edit());
    const box = card(query.id).getByRole('textbox', { name: 'Edit message' });
    await user.clear(box);
    await user.type(box, 'Changed wording');
    await user.click(card(query.id).getByRole('button', { name: 'Save the note' }));
    await waitFor(async () => expect((await marks())[1]?.thread[0]?.text).toBe('Changed wording'));
    expect(card(query.id).queryByRole('textbox', { name: 'Edit message' })).toBeNull();
    expect(card(query.id).getByText('Changed wording')).toBeTruthy();
  });

  it('Delete removes the message with a toast whose Undo restores it at its index', async () => {
    const { query } = await seed();
    const restore = vi.spyOn(api, 'marksRestoreMessage');
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getAllByRole('button', { name: 'Delete the message' }).at(-1)!);
    await waitFor(async () => expect((await marks())[1]?.thread).toHaveLength(0));
    expect(toastUndo).toHaveBeenCalledWith('Message deleted.', expect.any(Function), { entry: expect.any(Number) });
    await toastUndo.mock.calls[0]![1]();
    expect(restore).toHaveBeenCalledWith(query.id, 0, expect.objectContaining({ who: 'author', text: 'They meant the live animals.' }));
    expect((await marks())[1]?.thread).toHaveLength(1);
  });
});

describe('deleting a message keeps what is typed under it (#3404)', () => {
  it('a reply typed in the card stays when the opening message is deleted, which changes the mark in place', async () => {
    const { note } = await seed();
    await api.marksReply(note.id, 'you', 'Second message');
    const { user } = mount();
    await screen.findByText('Second message');
    const cardOf = () => within(screen.getByText('Second message').closest('article')!);
    await user.type(cardOf().getByRole('textbox', { name: 'Add to this note' }), 'Typed reply keep me');
    await user.click(cardOf().getAllByRole('button', { name: 'Delete the message' })[0]!);
    await waitFor(async () => expect((await marks()).find((mark) => mark.thread.length === 1)?.text).toBe(''));
    expect((cardOf().getByRole('textbox', { name: 'Add to this note' }) as HTMLTextAreaElement).value).toBe('Typed reply keep me');
  });
});

describe('copy-the-query-puts-the-passage-and-the-question-on-the-clipboard', () => {
  const clipboard = (writeText: () => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  it('writes "{chapter line}: “{quote}”\\n{question}"', async () => {
    const { query } = await seed();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { user } = mount();
    clipboard(writeText); // after setup(), which installs a clipboard of its own
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getByRole('button', { name: 'Copy the note' }));
    expect(writeText).toHaveBeenCalledWith(`${lineOf(query)}: “${query.quote}”\nIs this the live animal?`);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Note copied.'));
  });

  it('a clipboard failure says so', async () => {
    const { query } = await seed();
    const { user } = mount();
    clipboard(vi.fn().mockRejectedValue(new Error('denied')));
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(query.id).getByRole('button', { name: 'Copy the note' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Could not copy to the clipboard.', { tone: 'error' }));
  });
});

describe('change-type-and-delete', () => {
  it('the type select changes the mark type', async () => {
    const { note } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.selectOptions(card(note.id).getByRole('combobox', { name: 'Type' }), 'emo');
    // In place (#4696): the same note, with its new type.
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === note.id)?.type).toBe('emo'));
  });

  it('a note brought back after a delete does not open the editor that was open on it (#4696)', async () => {
    const { note } = await seed();
    const offered = vi.spyOn(overlay, 'toastUndo');
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.click(card(note.id).getByRole('button', { name: 'Edit this message' }));
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(() => expect(document.querySelector(`[data-mark="${note.id}"]`)).toBeNull());
    await waitFor(() => expect(offered).toHaveBeenCalled());
    await act(async () => void (await offered.mock.calls.at(-1)![1]()));
    offered.mockRestore();
    await waitFor(() => expect(document.querySelector(`[data-mark="${note.id}"]`)).not.toBeNull());
    expect(screen.queryByRole('textbox', { name: 'Edit message' })).toBeNull();
  });

  it('deleting one note leaves the edit open on another, with what is typed in it (#4696)', async () => {
    const { note, query } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.click(card(query.id).getAllByRole('button', { name: 'Edit this message' })[0]!);
    await user.type(screen.getByRole('textbox', { name: 'Edit message' }), ' TYPED');
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(() => expect(document.querySelector(`[data-mark="${note.id}"]`)).toBeNull());
    expect((screen.getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement).value).toContain('TYPED');
  });

  it('the trash asks before it deletes a note that has a reply typed under it, and Cancel leaves both (#3400)', async () => {
    const { note } = await seed();
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.type(card(note.id).getByRole('textbox', { name: 'Add to this note' }), 'A reply not added yet');
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0]![0]).toMatchObject({
      title: 'Delete the note?',
      confirmLabel: 'Delete the note',
      confirmVariant: 'danger',
      safeDefault: true,
    });
    expect(confirm.mock.calls[0]![0]).not.toHaveProperty('cancelLabel');
    // Cancel: the note and the typed reply stay.
    expect((await marks()).filter((mark) => mark.type === 'stress')).toHaveLength(1);
    expect((card(note.id).getByRole('textbox', { name: 'Add to this note' }) as HTMLTextAreaElement).value).toBe('A reply not added yet');
    // Delete the note: it goes.
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(async () => expect((await marks()).filter((mark) => mark.type === 'stress')).toHaveLength(0));
    confirm.mockRestore();
  });

  it('the trash deletes a note with nothing typed under it without asking', async () => {
    const { note } = await seed();
    const confirm = vi.spyOn(overlay, 'confirm');
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(async () => expect((await marks()).filter((mark) => mark.type === 'stress')).toHaveLength(0));
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  // #4466: the cards move up under the pointer.
  it('a double click on the bin deletes one note', async () => {
    await seed();
    mount();
    await screen.findByRole('article', { name: /Word stress/ });
    const before = (await marks()).length;
    const bins = () => screen.getAllByRole('button', { name: 'Delete the note' });
    const shown = bins().length;
    fireEvent.click(bins()[0]!, { detail: 1 });
    await waitFor(() => expect(bins()).toHaveLength(shown - 1));
    fireEvent.click(bins()[0]!, { detail: 2 });
    await act(async () => {});
    expect(await marks()).toHaveLength(before - 1);
  });

  it('the trash deletes the mark and the toast Undo brings it back', async () => {
    const { note } = await seed();
    const { user } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    await user.click(card(note.id).getByRole('button', { name: 'Delete the note' }));
    await waitFor(async () => expect((await marks()).filter((mark) => mark.type === 'stress')).toHaveLength(0));
    await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('Note deleted.', expect.any(Function), { entry: expect.any(Number) }));
    await toastUndo.mock.calls[0]![1]();
    expect((await marks()).filter((mark) => mark.type === 'stress')).toHaveLength(1);
  });
});

describe('show-in-text-asks-the-reader-to-scroll', () => {
  it('the locate button calls onShowInText and selects the card; the selected card follows the view state', async () => {
    const { note } = await seed();
    const { user, onShowInText } = mount();
    await screen.findByRole('article', { name: /Word stress/ });
    const found = document.querySelector<HTMLElement>(`[data-mark="${note.id}"]`)!;
    expect(found.getAttribute('aria-current')).toBeNull();
    await user.click(card(note.id).getByRole('button', { name: 'Show in text' }));
    expect(onShowInText).toHaveBeenCalledWith(note.id, 'chapter-1');
    await waitFor(() => expect(found.getAttribute('aria-current')).toBe('true'));
    expect(found.classList.contains('a-active')).toBe(true);
    setView({ sel: null });
    await waitFor(() => expect(found.getAttribute('aria-current')).toBeNull());
    expect(view.sel).toBeNull();
  });
});

describe('the open edit follows its message, not its index (#3458, qa-breaker round 3)', () => {
  async function thread(count: number) {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const asked = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'ask', 'Opening question?');
    for (let n = 1; n <= count; n++) await api.marksReply(asked.id, 'author', `r${n}`);
    return asked;
  }
  const editorOf = (id: string) => card(id).getByRole('textbox', { name: 'Edit message' }) as HTMLTextAreaElement;

  it('keeps focus in the card after the last message of a note goes, on its reply box (#4466)', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const note = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'note', '');
    await api.marksReply(note.id, 'you', 'r1');
    const { user } = mount();
    await screen.findByRole('article', { name: /^Note/ });
    card(note.id).getByRole('button', { name: 'Delete the message' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(card(note.id).queryByRole('button', { name: 'Delete the message' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(card(note.id).getByRole('textbox', { name: 'Add to this note' })));
  });

  it('a double click on the last message’s bin does not send the reply that moved up under the pointer (#4466)', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const note = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'note', '');
    await api.marksReply(note.id, 'you', 'r1');
    const { user } = mount();
    await screen.findByRole('article', { name: /^Note/ });
    await user.type(card(note.id).getByRole('textbox', { name: 'Add to this note' }), 'typed');
    const reply = vi.spyOn(api, 'marksReply');
    fireEvent.click(card(note.id).getByRole('button', { name: 'Delete the message' }), { detail: 1 });
    await waitFor(() => expect(card(note.id).queryByRole('button', { name: 'Delete the message' })).toBeNull());
    fireEvent.click(card(note.id).getByRole('button', { name: 'Reply' }), { detail: 2 });
    await act(async () => {});
    expect(reply).not.toHaveBeenCalled();
  });

  it('a clean editor keeps what is typed in it when a slow delete of an earlier message lands', async () => {
    const asked = await thread(4);
    const real = api.marksDeleteMessage.bind(api);
    let release: () => void = () => {};
    vi.spyOn(api, 'marksDeleteMessage').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(...args);
    });
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    // [opening, r1, r2, r3, r4]: edit r2, delete r1.
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[2]!);
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    await user.type(editorOf(asked.id), ' TYPED');
    await act(async () => release());
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(3));
    expect(editorOf(asked.id).value).toBe('r2 TYPED');
    await user.click(card(asked.id).getByRole('button', { name: 'Save the note' }));
    await waitFor(async () =>
      expect((await marks()).find((mark) => mark.id === asked.id)?.thread.map((message) => message.text)).toEqual(['r2 TYPED', 'r3', 'r4']),
    );
  });

  it('Undo of a message delete keeps the editor on its message with its typed text', async () => {
    const asked = await thread(3);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[3]!);
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    await user.type(editorOf(asked.id), ' TYPED');
    const undo = toastUndo.mock.calls.at(-1)![1] as () => Promise<unknown>;
    await act(async () => void (await undo()));
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(3));
    expect(editorOf(asked.id).value).toBe('r3 TYPED');
  });

  it('a clean editor stays on its message when an earlier one is deleted and when it is restored', async () => {
    const asked = await thread(3);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[2]!);
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    expect(editorOf(asked.id).value).toBe('r2');
    const undo = toastUndo.mock.calls.at(-1)![1] as () => Promise<unknown>;
    await act(async () => void (await undo()));
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(3));
    expect(editorOf(asked.id).value).toBe('r2');
  });

  it('an author chosen by hand does not follow the note to a kind that does not ask (#4696)', async () => {
    const asked = await thread(0);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getByRole('button', { name: 'My note' }));
    await user.click(card(asked.id).getByRole('button', { name: 'Author replied' }));
    await user.selectOptions(card(asked.id).getByRole('combobox', { name: 'Type' }), 'stress');
    await screen.findByRole('article', { name: /Word stress/ });
    await user.type(card(asked.id).getByRole('textbox', { name: 'Add to this note' }), 'mine');
    await user.click(card(asked.id).getByRole('button', { name: 'Reply' }));
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread.at(-1)?.who).toBe('you'));
  });

  it('a change of type while a reply is on its way keeps the note, so the reply lands on it (#4696)', async () => {
    const { note } = await seed();
    let release: () => void = () => {};
    const real = api.marksReply.bind(api);
    vi.spyOn(api, 'marksReply').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(...args);
    });
    const { user } = mount();
    await user.type(await screen.findByRole('textbox', { name: 'Add to this note' }), 'sending');
    await user.click(card(note.id).getByRole('button', { name: 'Reply' }));
    await user.selectOptions(card(note.id).getByRole('combobox', { name: 'Type' }), 'emo');
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === note.id)?.type).toBe('emo'));
    await act(async () => release());
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === note.id)?.thread.map((message) => message.text)).toEqual(['sending']));
  });

  it('a change of type keeps the note and the times of its replies, and the dirty editor survives (#3458 X1, #4696)', async () => {
    // The mock stamps a message to the second, as the host does; the change happens seconds later.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-14T10:00:00Z') });
    const asked = await thread(2);
    const times = (await marks()).find((mark) => mark.id === asked.id)!.thread.map((message) => message.at);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[2]!);
    await user.type(editorOf(asked.id), ' TYPED');
    vi.setSystemTime(new Date('2026-11-14T10:00:09Z'));
    await user.selectOptions(card(asked.id).getByRole('combobox', { name: 'Type' }), 'stress');
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.type).toBe('stress'));
    expect((await marks()).find((mark) => mark.id === asked.id)!.thread.map((message) => message.at)).toEqual(times);
    expect(editorOf(asked.id).value).toBe('r2 TYPED');
    vi.useRealTimers();
  });

  it("a note typed after a change from a query is the narrator's own, not the author's (#4696)", async () => {
    const asked = await thread(0);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.selectOptions(card(asked.id).getByRole('combobox', { name: 'Type' }), 'stress');
    await screen.findByRole('article', { name: /Word stress/ });
    await user.type(card(asked.id).getByRole('textbox', { name: 'Add to this note' }), 'mine');
    await user.click(card(asked.id).getByRole('button', { name: 'Reply' }));
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread.at(-1)?.who).toBe('you'));
  });

  it('identical messages: deleting the twin above the edited one leaves the editor on the one that is left (#3458 X3)', async () => {
    const [first] = await api.manuscriptParagraphs('chapter-1');
    const asked = await api.marksAdd(first!.chapterId, first!.id, 0, 5, 'ask', 'Opening question?');
    await api.marksReply(asked.id, 'author', 'ok');
    await api.marksReply(asked.id, 'author', 'ok');
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[2]!);
    await user.type(editorOf(asked.id), ' TYPED');
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!);
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(1));
    expect(editorOf(asked.id).value).toBe('ok TYPED');
  });

  it('a second delete is refused with a sentence, and a delete the host never answers is released at the save limit (#3458 X4)', async () => {
    const asked = await thread(2);
    vi.spyOn(api, 'marksDeleteMessage').mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      mount();
      await act(async () => {});
      const del = () => card(asked.id).getAllByRole('button', { name: 'Delete the message' })[1]!;
      await act(async () => void fireEvent.click(del(), { detail: 1 }));
      await act(async () => void fireEvent.click(del(), { detail: 1 }));
      expect(api.marksDeleteMessage).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledWith('Wait until the message is deleted.');
      await act(async () => void vi.advanceTimersByTime(15_001));
      await act(async () => void fireEvent.click(del(), { detail: 1 }));
      expect(api.marksDeleteMessage).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Discard & continue over a message delete closes the edit being typed, and nothing is held after it (#3458 Y1)', async () => {
    const asked = await thread(3);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    const answers: Array<() => void> = [];
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[3]!);
    await user.type(editorOf(asked.id), ' DIRTY');
    await user.type(card(asked.id).getByRole('textbox', { name: 'Reply or note' }), 'a reply');
    act(() => registry.setShell({ ask: (run) => void answers.push(run), go: () => {} }));
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[2]!);
    expect(answers).toHaveLength(1);
    // What Discard & continue does: every held draft is dropped, then the move runs.
    await act(async () => {
      registry.discard();
      answers[0]!();
    });
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    expect(card(asked.id).queryByRole('textbox', { name: 'Edit message' })).toBeNull();
    expect((card(asked.id).getByRole('textbox', { name: 'Reply or note' }) as HTMLTextAreaElement).value).toBe('');
    expect(registry.heldNow()).toHaveLength(0);
  });

  it('Discard & continue on a message delete shows the edited message again, with its buttons and no empty row (#3458 Z1)', async () => {
    const asked = await thread(3);
    const { user } = mount();
    await screen.findByRole('article', { name: /Query for author/ });
    const answers: Array<() => void> = [];
    await user.click(card(asked.id).getAllByRole('button', { name: 'Edit this message' })[3]!);
    await user.type(editorOf(asked.id), ' DIRTY');
    act(() => registry.setShell({ ask: (run) => void answers.push(run), go: () => {} }));
    await user.click(card(asked.id).getAllByRole('button', { name: 'Delete the message' })[2]!);
    await act(async () => {
      registry.discard();
      answers[0]!();
    });
    await waitFor(async () => expect((await marks()).find((mark) => mark.id === asked.id)?.thread).toHaveLength(2));
    expect(card(asked.id).queryByRole('textbox', { name: 'Edit message' })).toBeNull();
    expect(card(asked.id).getByText('r3')).toBeTruthy();
    expect(card(asked.id).getAllByRole('button', { name: 'Edit this message' })).toHaveLength(3);
    // No list item of the card is left empty.
    expect([...document.querySelectorAll(`[data-mark="${asked.id}"] li`)].filter((li) => li.children.length === 0 && !li.textContent)).toEqual([]);
  });
});
