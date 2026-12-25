// @vitest-environment jsdom
import { within, act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import type { TeleprompterFlagFinding, TeleprompterFlagSave } from '../../../api/contracts/teleprompter';
import { overlay } from '../../../overlay/overlayService';
import { createJournal } from '../../../studio/journal/createJournal';
import { StudioProvider } from '../../../studio/StudioProvider';
import { SuspectedLines } from './SuspectedLines';
import type { SuspectedFlag } from './suspectedLinesModel';
import { useSuspectedPickups } from './useSuspectedPickups';
import { undoWithTake } from '../record/undoWithTake';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const skipped: SuspectedFlag = {
  chapterId: 'c8',
  paragraphId: 'p9',
  kind: 'skipped',
  wordStart: 2,
  wordEnd: 5,
  scriptStart: 40,
  scriptEnd: 43,
  script: 'down the hole',
  heard: '',
};
const again: SuspectedFlag = {
  chapterId: 'c8',
  paragraphId: 'p12',
  kind: 'restart',
  wordStart: 0,
  wordEnd: 3,
  scriptStart: 90,
  scriptEnd: 93,
  script: 'Alice was beginning',
  heard: 'Alice was be Alice was beginning',
};

/** A host that keeps decisions by finding id, as `TeleprompterSaveFlags` does. */
function host() {
  const decided = new Set<string>();
  const save = vi.fn(async (_chapter: string, flags: TeleprompterFlagSave[]) =>
    flags.map((f) => {
      const id = `c8:${f.paragraphId}:${f.kind}:${f.wordStart}-${f.wordEnd}`;
      if (f.dismissed) decided.add(id);
      const status = decided.has(id) ? 'dismissed' : accepted.has(id) ? 'accepted' : 'unreviewed';
      return { id, evidence_version: 'v1', review: { status } } as unknown as TeleprompterFlagFinding;
    }),
  );
  const accepted = new Set<string>();
  const review = vi.fn(async (request: { id: string; status: string }) => {
    decided.delete(request.id);
    if (request.status === 'accepted') accepted.add(request.id);
    else accepted.delete(request.id);
    return { id: request.id, evidence_version: 'v2', review: { status: request.status } } as never;
  });
  const api = { ...createMockApi(), teleprompterSaveFlags: save, findingsReview: review };
  const view = (flags: SuspectedFlag[]) => (
    <ApiProvider api={api}>
      <SuspectedLines chapterId="c8" flags={flags} />
    </ApiProvider>
  );
  const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
  return { save, review, view, wrapper, accepted };
}

describe('SuspectedLines', () => {
  // #3380: the line is clamped to two lines, so the script and what was heard are its title.
  it('gives a clamped suspected line the script and what was heard as its title', async () => {
    const { view } = host();
    render(view([again]));
    const cards = await screen.findAllByRole('listitem');
    const clamped = cards[0].querySelector('.line-clamp-2') as HTMLElement;
    expect(clamped.getAttribute('title')).toBe(clamped.textContent);
    expect(clamped.getAttribute('title')).toContain('heard “Alice was be Alice was beginning”');
  });

  it('a-skip-or-restart-is-listed-as-a-suspected-line: shows the script words and what was heard', async () => {
    const { view } = host();
    render(view([skipped, again]));
    // Each is a card: a chip for what was suspected, then the line.
    const cards = await screen.findAllByRole('listitem');
    expect(within(cards[0]).getByText('Skipped')).toBeTruthy();
    expect(within(cards[0]).getByText(/down the hole/)).toBeTruthy();
    expect(within(cards[1]).getByText('Read again')).toBeTruthy();
    expect(within(cards[1]).getAllByText(/Alice was beginning/).length).toBeGreaterThan(0);
    expect(screen.getByText(/heard “Alice was be Alice was beginning”/)).toBeTruthy();
    expect(screen.getByText('Suspected · 2')).toBeTruthy();
  });

  it.each([
    ['an empty line', ''],
    ['a blank line', '   '],
  ])('%s still gets a named dismiss button, from what was suspected', async (_name, script) => {
    const { view } = host();
    render(view([{ ...skipped, script }]));
    expect(await screen.findByRole('button', { name: 'Dismiss: Skipped' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Dismiss:\s*$/ })).toBeNull();
  });

  it('each-line-can-be-dismissed-with-undo: records one dismissed decision, reads Dismissed and offers Undo', async () => {
    const { save, review, view } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    render(view([skipped, again]));
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss: down the hole' }));
    await waitFor(() => expect(screen.getByText('Dismissed')).toBeTruthy());
    const dismissedSaves = save.mock.calls.flatMap(([, flags]) => flags).filter((f) => f.dismissed);
    expect(dismissedSaves).toHaveLength(1);
    expect(dismissedSaves[0]).toMatchObject({ paragraphId: 'p9', kind: 'skipped' });
    expect(screen.getByText('Suspected · 1')).toBeTruthy();
    expect(toastUndo).toHaveBeenCalledWith('Dismissed.', expect.any(Function), { entry: expect.any(Number) });
    const result = await toastUndo.mock.calls[0][1]();
    expect(result.ok).toBe(true);
    expect(review).toHaveBeenCalledWith(expect.objectContaining({ status: 'unreviewed' }));
    await waitFor(() => expect(screen.queryByText('Dismissed')).toBeNull());
  });

  it('a dismissal is one journal entry, and Ctrl+Z brings the line back', async () => {
    const { review, wrapper } = host();
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    render(
      <StudioProvider journal={journal}>
        <SuspectedLines chapterId="c8" flags={[skipped, again]} />
      </StudioProvider>,
      { wrapper },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss: down the hole' }));
    await waitFor(() => expect(screen.getByText('Dismissed')).toBeTruthy());
    const [row] = await journal.entries();
    expect(row).toMatchObject({ label: 'Dismissed a suspected line', undoable: true });
    expect((await journal.undoLast()).ok).toBe(true);
    expect(review).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'unreviewed' }));
    await waitFor(() => expect(screen.getByText('Suspected · 2')).toBeTruthy());
  });

  it('the-key-is-stable-and-a-dismissed-line-stays-dismissed: a re-read comes back dismissed, once', async () => {
    const { view } = host();
    vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const first = render(view([skipped]));
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss: down the hole' }));
    await waitFor(() => expect(screen.getByText('Dismissed')).toBeTruthy());
    first.unmount();
    render(view([skipped, { ...skipped }]));
    expect(await screen.findByText('Dismissed')).toBeTruthy();
    expect(screen.getAllByText(/down the hole/)).toHaveLength(1);
  });

  // The second listen (the confirmation pass) judged each line a few seconds after it was suspected.
  it('a line the second listen cleared stays in the list as Not confirmed: dimmed, not counted, nothing to dismiss and never saved', async () => {
    const { save, view } = host();
    render(view([skipped, { ...again, check: 'cleared' }]));
    const cards = await screen.findAllByRole('listitem');
    expect(within(cards[1]).getByText('Not confirmed')).toBeTruthy();
    expect(within(cards[1]).queryByRole('button')).toBeNull();
    expect(screen.getByText('Suspected · 1')).toBeTruthy();
    await waitFor(() => expect(save).toHaveBeenCalled());
    const sent = save.mock.calls.flatMap(([, flags]) => flags);
    expect(sent.map((f) => f.paragraphId)).toEqual(['p9']);
    expect(sent.some((f) => f.check === 'cleared')).toBe(false);
  });

  // Flags are saved as they are raised; the second listen judges them afterwards, so a verdict can reach a line that is already stored.
  it('a line cleared after it was saved is retired in the store: one more save records it as dismissed, with no check sent', async () => {
    const { save, view } = host();
    const { rerender } = render(view([skipped, again]));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    rerender(view([skipped, { ...again, check: 'cleared' }]));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    const retired = save.mock.calls[1][1];
    expect(retired.map((f) => f.paragraphId)).toEqual(['p9', 'p12']);
    expect(retired.map((f) => f.dismissed)).toEqual([false, true]);
    expect(retired.some((f) => f.check)).toBe(false);
    expect(screen.getByText('Suspected · 1')).toBeTruthy();
    expect(screen.getByText('Not confirmed')).toBeTruthy();
  });

  it('a line the second listen heard too says Confirmed and keeps its dismiss control', async () => {
    const { save, view } = host();
    render(view([{ ...skipped, check: 'confirmed' }]));
    const [card] = await screen.findAllByRole('listitem');
    expect(within(card).getByText('Confirmed')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Dismiss: down the hole' })).toBeTruthy();
    await waitFor(() => expect(save.mock.calls.flatMap(([, flags]) => flags)[0]).toMatchObject({ check: 'confirmed' }));
  });

  it('a list of only cleared lines saves nothing and counts none open', async () => {
    const { save, view } = host();
    render(view([{ ...skipped, check: 'cleared' }]));
    expect(await screen.findByText('Suspected · 0')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows nothing when there are no flags', () => {
    const { view } = host();
    const { container } = render(view([]));
    expect(container.textContent).toBe('');
  });
});

describe('suspected lines feed Pickups', () => {
  const read = (...ids: string[]) => ({ paragraphIds: new Set(ids) });

  it('the accepted lines are one journal entry, and Ctrl+Z puts them back', async () => {
    const { review, wrapper, accepted } = host();
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const inJournal = ({ children }: { children: ReactNode }) => wrapper({ children: <StudioProvider journal={journal}>{children}</StudioProvider> });
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper: inJournal });
    await act(async () => {
      await result.current.takeStopped(read('p9'));
    });
    const [row] = await journal.entries();
    expect(row).toMatchObject({ label: '1 suspected line added to Pickups', touches: ['pickups', 'proof/finding/c8:p9:skipped:2-5'], undoable: true });
    expect([...accepted]).toEqual(['c8:p9:skipped:2-5']);
    expect((await journal.undoLast()).ok).toBe(true);
    expect(review).toHaveBeenLastCalledWith({ id: 'c8:p9:skipped:2-5', evidenceVersion: 'v2', status: 'unreviewed', note: '' });
  });

  it('a take that read over a flagged place adds a Speech pickup with Undo', async () => {
    const { review, wrapper, accepted } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    let added = 0;
    await act(async () => {
      added = await result.current.takeStopped(read('p9'));
    });
    // The live speech check's finding, accepted: the host's shared pickup list carries it from here.
    expect(added).toBe(1);
    expect(review).toHaveBeenCalledExactlyOnceWith({ id: 'c8:p9:skipped:2-5', evidenceVersion: 'v1', status: 'accepted', note: '' });
    expect([...accepted]).toEqual(['c8:p9:skipped:2-5']);
    expect(toastUndo).toHaveBeenCalledWith(
      'Take saved · 1 suspected line added to Pickups',
      expect.any(Function),
      expect.objectContaining({ entry: expect.any(Number) }),
    );
    expect(toastUndo.mock.calls[0][2]).toMatchObject({ undone: '1 suspected line removed from Pickups.', showUndone: true });
    const undone = await toastUndo.mock.calls[0][1]();
    expect(undone.ok).toBe(true);
    expect(review).toHaveBeenLastCalledWith({ id: 'c8:p9:skipped:2-5', evidenceVersion: 'v2', status: 'unreviewed', note: '' });
    expect(accepted.size).toBe(0);
  });

  it('a take the DAW started is not said to be saved: the toast says it ended, with the lines the Undo takes back', async () => {
    const { wrapper } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    await act(async () => {
      await result.current.takeStopped({ ...read('p9'), byDaw: true });
    });
    expect(toastUndo).toHaveBeenCalledWith(
      'The take ended · 1 suspected line added to Pickups',
      expect.any(Function),
      expect.objectContaining({ entry: expect.any(Number) }),
    );
  });

  it('with a DAW take, Undo takes the lines off first, then the take; a refusal says both (#3545)', async () => {
    const { review, wrapper, accepted } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    const refusedTake = vi.fn(async () => ({ ok: false as const, refusal: { code: 'daw-last-action', reason: 'not the last action' } }));
    await act(async () => {
      await result.current.takeStopped({ ...read('p9'), undoTake: refusedTake, entry: 3 });
    });
    expect(toastUndo).toHaveBeenCalledWith('Take saved · 1 suspected line added to Pickups', expect.any(Function), expect.objectContaining({ entry: 3 }));
    expect(await toastUndo.mock.calls[0][1]()).toEqual({
      ok: false,
      refusal: { code: 'daw-last-action', reason: 'not the last action 1 suspected line removed from Pickups.' },
    });
    expect([...accepted]).toEqual([]);
    expect(review).toHaveBeenCalledTimes(2);
  });

  it('with a DAW take but another toast already saying it is saved, this Undo leaves the take alone', async () => {
    const { wrapper } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    const undoTake = vi.fn(async () => ({ ok: true as const, value: null }));
    await act(async () => {
      await result.current.takeStopped({ ...read('p9'), saidSaved: true, undoTake, entry: 3 });
    });
    expect(toastUndo).toHaveBeenCalledWith('1 suspected line added to Pickups', expect.any(Function), expect.objectContaining({ entry: expect.any(Number) }));
    expect((await toastUndo.mock.calls[0][1]()).ok).toBe(true);
    expect(undoTake).not.toHaveBeenCalled();
  });

  // #3545: the lines are journalled after the take and after any pickup marks, so the one Undo takes all three back, newest first.
  it('the pickup toast Undo also takes back the suspected lines the same take added, then the take', async () => {
    const { wrapper, accepted } = host();
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'unknown' });
    const inJournal = ({ children }: { children: ReactNode }) => wrapper({ children: <StudioProvider journal={journal}>{children}</StudioProvider> });
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper: inJournal });
    const order: string[] = [];
    const entry = async (label: string, touches: string[]) => {
      const done = await journal.act({
        label,
        touches,
        run: async () => ({ ok: true as const, value: null }),
        undo: async () => {
          order.push(label);
          return { ok: true as const, value: null };
        },
      });
      return done.ok ? done.value.id : -1;
    };
    const take = await entry('take', ['takes']);
    const marks = await entry('marks', ['pickups']);
    await act(async () => {
      await result.current.takeStopped({ ...read('p9'), saidSaved: true });
    });
    const removeTake = () => journal.undo(take);
    const done = await undoWithTake(journal, marks, removeTake, '1 pickup is open again');
    expect(done.ok).toBe(true);
    expect([...accepted]).toEqual([]);
    expect(order).toEqual(['marks', 'take']);
    expect(await journal.entries()).toEqual([]);
    expect(toastUndo).toHaveBeenCalledTimes(1);
  });

  it('a line the second listen cleared never becomes a pickup', async () => {
    const { review, wrapper, save } = host();
    vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [{ ...skipped, check: 'cleared' }, again] }), { wrapper });
    await act(async () => {
      await result.current.takeStopped(read('p9', 'p12'));
    });
    expect(save.mock.calls.flatMap(([, flags]) => flags).map((f) => f.paragraphId)).toEqual(['p12']);
    expect(review).toHaveBeenCalledTimes(1);
  });

  it('a take that does not reach a flagged place adds nothing, and the same place read again is added once', async () => {
    const { review, wrapper } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    await act(async () => {
      expect(await result.current.takeStopped(read('p1'))).toBe(0);
    });
    expect(review).not.toHaveBeenCalled();
    await act(async () => {
      expect(await result.current.takeStopped(read('p9', 'p12'))).toBe(2);
      expect(await result.current.takeStopped(read('p9', 'p12'))).toBe(0);
    });
    expect(review).toHaveBeenCalledTimes(2);
    expect(toastUndo).toHaveBeenCalledExactlyOnceWith(
      'Take saved · 2 suspected lines added to Pickups',
      expect.any(Function),
      expect.objectContaining({ entry: expect.any(Number) }),
    );
  });

  it('a dismissed line is not added, and a take that leaves the Booth adds without a toast', async () => {
    const { save, review, wrapper } = host();
    await save('c8', [{ ...skipped, dismissed: true } as unknown as TeleprompterFlagSave]);
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    await act(async () => {
      expect(await result.current.takeStopped({ ...read('p9', 'p12'), quiet: true })).toBe(1);
    });
    expect(review).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c8:p12:restart:0-3', status: 'accepted' }));
    expect(toastUndo).not.toHaveBeenCalled();
  });

  it('a take that leaves by Stop and leave adds the lines and says so with Undo, and the move keeps the sentence (#3529, #3545)', async () => {
    const { save, review, wrapper } = host();
    await save('c8', [{ ...skipped, dismissed: true } as unknown as TeleprompterFlagSave]);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    await act(async () => {
      expect(await result.current.takeStopped({ ...read('p9', 'p12'), quiet: true, survivesMoves: 1 })).toBe(1);
    });
    expect(review).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c8:p12:restart:0-3', status: 'accepted' }));
    const saved = () => overlay.getSnapshot().toasts.filter((item) => item.text === 'Take saved · 1 suspected line added to Pickups');
    expect(saved()).toHaveLength(1);
    expect(saved()[0].action?.label).toBe('Undo');
    act(() => overlay.dismissUndo());
    expect(saved()).toHaveLength(1);
  });

  it('a take that leaves by Stop and leave raises its sentence when the move calls for it (#3529, qa-breaker B1)', async () => {
    const { save, wrapper } = host();
    await save('c8', [{ ...skipped, dismissed: true } as unknown as TeleprompterFlagSave]);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped, again] }), { wrapper });
    const held: (() => void)[] = [];
    await act(async () => {
      expect(await result.current.takeStopped({ ...read('p9', 'p12'), quiet: true, survivesMoves: 1, later: (raise) => void held.push(raise) })).toBe(1);
    });
    const saved = () => overlay.getSnapshot().toasts.filter((item) => item.text === 'Take saved · 1 suspected line added to Pickups');
    expect(saved()).toHaveLength(0);
    act(() => held[0]());
    expect(saved()).toHaveLength(1);
  });

  it('a refused save says the host sentence and adds nothing', async () => {
    const { save, review, wrapper } = host();
    save.mockRejectedValueOnce(new Error('no project is open'));
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped] }), { wrapper });
    await act(async () => {
      expect(await result.current.takeStopped(read('p9'))).toBe(0);
    });
    expect(review).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('no project is open', { tone: 'error' });
  });

  it('after pickups were marked recorded, its toast does not say the take was saved again', async () => {
    const { wrapper } = host();
    const toastUndo = vi.spyOn(overlay, 'toastUndo').mockImplementation(() => undefined);
    const { result } = renderHook(() => useSuspectedPickups({ chapterId: 'c8', flags: [skipped] }), { wrapper });
    await act(async () => {
      await result.current.takeStopped({ ...read('p9'), saidSaved: true });
    });
    expect(toastUndo).toHaveBeenCalledWith('1 suspected line added to Pickups', expect.any(Function), expect.objectContaining({ entry: expect.any(Number) }));
  });
});

describe('there-is-no-way-to-flag-by-hand and the-provider-decides', () => {
  const sources = readdirSync(__dirname)
    .filter((name) => /\.tsx?$/.test(name) && !/\.(test|stories)\./.test(name))
    .map((name) => [name, readFileSync(join(__dirname, name), 'utf8')] as const);

  it('has no key handler and no add or flag control', () => {
    for (const [name, text] of sources) {
      expect(text, name).not.toMatch(/onKeyDown|onKeyUp|addEventListener\(\s*['"]key/);
      expect(text, name).not.toMatch(/Flag for edit|Add a flag|Flag this/i);
    }
  });

  it('names no speech engine: the host decides', () => {
    for (const [name, text] of sources) expect(text, name).not.toMatch(/moonshine|whisper/i);
  });

  // Issue #2919: reading the same place again changes nothing, so the failed read's toast carries Retry, which reads it again.
  it('Retry on the failed read of the decisions reads them again', async () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const { save, view } = host();
    save.mockRejectedValueOnce(new Error('The teleprompter file is locked.'));
    render(view([skipped]));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [text, options] = toast.mock.calls[0];
    expect(text).toContain('locked');
    expect(options).toMatchObject({ tone: 'error', action: { label: 'Retry' } });
    await act(async () => options!.action!.onAction());
    expect(save).toHaveBeenCalledTimes(2);
  });
});
