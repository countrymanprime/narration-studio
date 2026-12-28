// @vitest-environment jsdom
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { createOverlayService, overlay, type OverlayService } from '../../overlay/overlayService';
import type { Notify } from '../primitives/Toast';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditingCheckPanel } from './EditingCheckPanel';
import { ApiProvider } from '../../api/ApiContext';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { EnginePanelProvider } from '../engine/EnginePanelContext';

import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS, editingCandidateFor } from '../../api/mockFixtures';
import { outwaitEcho } from '../primitives/outwaitEcho';
import { SAVE_LIMIT_MS } from '../../studio/drafts/unsavedDrafts';

afterEach(cleanup);

// Chapter 7 (WIRE_CHAPTERS[6]) is already in `editing` status in the fixture manuscript (mockFixtures.ts), the only
// status the real engine (and this mock, src/studio/desktop/internal/stages) evaluates the editing signals for.
const chapter = WIRE_CHAPTERS[6];

type Initial = Parameters<typeof createMockApi>[1];

function renderPanel(initial: Initial = {}, openEngine?: () => void, overrides: Parameters<typeof createMockApi>[0] = {}, service?: OverlayService) {
  const api = createMockApi(overrides, initial);
  const notify = vi.fn<Notify>();
  const close = vi.fn();
  const body = (
    <MemoryRouter>
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <EditingCheckPanel chapter={chapter} notify={notify} close={close} />
        </ChapterTrackStateProvider>
      </ApiProvider>
    </MemoryRouter>
  );
  const page = openEngine ? <EnginePanelProvider value={openEngine}>{body}</EnginePanelProvider> : body;
  render(service ? <OverlayProvider service={service}>{page}</OverlayProvider> : page);
  return { api, notify, close };
}

const panel = () => screen.findByRole('dialog', { name: new RegExp(`^Editing check: ${chapter.title}\\b`) });
/** The dialog that asks for the track link a check was refused for want of. */
const linkAsk = () => screen.findByRole('dialog', { name: /This chapter can.t be checked yet/ });

describe('a refused start offers Retry', () => {
  it('puts a Retry on the failure toast that starts the check again', async () => {
    const real = createMockApi({}, {});
    let calls = 0;
    const api = createMockApi({
      editingStart: async (...args: Parameters<typeof real.editingStart>) => {
        calls += 1;
        if (calls === 1) throw new Error('The host did not answer.');
        return real.editingStart(...args);
      },
    });
    const notify = vi.fn();
    render(
      <MemoryRouter>
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
            <EditingCheckPanel chapter={chapter} notify={notify} close={vi.fn()} />
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    const dialog = await panel();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    // It says what failed, never "Error: …" (#4045).
    expect(notify.mock.calls[0]![0]).toBe('The check could not be started: The host did not answer.');
    const [, tone, action] = notify.mock.calls[0];
    expect(tone).toBe('error');
    expect(action?.label).toBe('Retry');
    action.onAction();
    await waitFor(() => expect(calls).toBe(2));
  });
});

describe('EditingCheckPanel', () => {
  it('shows the processed-audio caveat and a never-checked empty-space signal by default, with no scan started', async () => {
    renderPanel({ stages: { editing: { [chapter.id]: { unknown: 'never_analyzed' } } } });
    const dialog = await panel();
    expect(within(dialog).getByText(/Analysis of source audio; take FX, item gain and fades are not applied\./)).toBeTruthy();
    await waitFor(() => expect(within(dialog).getByText(/This chapter’s editing has not been checked yet\./)).toBeTruthy());
    // Click and breath are always unknown until their detectors are validated, whatever the chapter's own history.
    // XPR1-27: they share one row that says so once.
    expect(within(dialog).getAllByText(/Not yet validated on the corpus/)).toHaveLength(1);
    expect(within(dialog).getByText('Click and breath')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Check editing' })).toBeTruthy();
    // R3PR1-5: a check that never ran has no saved-project basis to show.
    expect(within(dialog).queryByText(/Based on the saved REAPER project/)).toBeNull();
    // R3PR1-4: nothing to hear, so no Clean up link.
    expect(within(dialog).queryByRole('link', { name: 'Clean up in Editing' })).toBeNull();
  });

  it('shows the saved-project basis once, under the results, when a check has run', async () => {
    renderPanel({ stages: { editing: { [chapter.id]: 'met' } } });
    const dialog = await panel();
    await waitFor(() => expect(within(dialog).getAllByText(/Based on the saved REAPER project/)).toHaveLength(1));
    expect(within(dialog).queryByRole('link', { name: 'Clean up in Editing' })).toBeNull();
  });

  it('keeps a number on the line of its unit in a host reason', async () => {
    renderPanel({ findings: [editingCandidateFor(chapter.id, chapter.title, 0)], stages: { editing: { [chapter.id]: 'not_met' } } });
    const dialog = await panel();
    await waitFor(() => expect(dialog.textContent).toMatch(/1\.80\u00a0s between two phrases/));
  });

  it('opened from a wide panel, it is as wide and offers Back', async () => {
    const back = vi.fn();
    render(
      <MemoryRouter>
        <ApiProvider api={createMockApi({}, {})}>
          <EditingCheckPanel chapter={chapter} notify={vi.fn()} close={vi.fn()} size="wide" onBack={back} backLabel="Back to the audio engine" />
        </ApiProvider>
      </MemoryRouter>,
    );
    const dialog = await panel();
    expect(dialog.className).toMatch(/44rem/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Back to the audio engine' }));
    expect(back).toHaveBeenCalled();
  });

  it('shows a stale reason at once, from the signal alone, with no click needed', async () => {
    renderPanel({ stages: { editing: { [chapter.id]: { unknown: 'stale' } } } });
    const dialog = await panel();
    await waitFor(() => expect(within(dialog).getByText(/Check editing again: since the last check an item/)).toBeTruthy());
  });

  it('an unmapped refusal asks for the track link in its own dialog, and confirming it clears the refusal', async () => {
    const user = userEvent.setup();
    renderPanel({ editing: { refusal: 'unmapped' } });
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    const ask = await linkAsk();
    // R3EN1-6: the host's sentence starts with a capital.
    expect(within(ask).getByText(/^Link this chapter to the REAPER track/)).toBeTruthy();
    const select = await waitFor(() => within(ask).getByRole('combobox', { name: `Track for ${chapter.title}` }));
    // The picker opens on "Choose a track" (MappingConfirm presets nothing), so a track is picked first.
    await user.selectOptions(select, within(select).getAllByRole('option')[1]!);
    await user.click(within(ask).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /This chapter can.t be checked yet/ })).toBeNull());
  });

  it('offers no Match levels while the chapter has no usable track link: it would act on no track', async () => {
    const user = userEvent.setup();
    renderPanel({ editing: { refusal: 'unmapped' } });
    const dialog = await panel();
    expect(within(dialog).getByText('Match levels…')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await linkAsk();
    // By text: the dialog over this panel hides its roles, which would pass with the button still there.
    expect(within(dialog).queryByText('Match levels…')).toBeNull();
  });

  it('a double click on Check editing does not cancel the check it started (class of #3034)', async () => {
    const user = userEvent.setup();
    renderPanel({ editing: { hold: true } });
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancel' }));
    await new Promise((done) => setTimeout(done, 100));
    expect(within(dialog).getByRole('progressbar', { name: 'Editing check progress' })).toBeTruthy();
    expect(within(dialog).queryByText(/^Stopped after/)).toBeNull();
  });

  it('moves a track another chapter holds to this one, and says which chapter lost it (#3053, #3365)', async () => {
    const user = userEvent.setup();
    const { api, notify } = renderPanel({ editing: { refusal: 'unmapped' } });
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    const select = await waitFor(() => screen.getByRole('combobox', { name: `Track for ${chapter.title}` }));
    const option = within(select).getAllByRole('option')[1] as HTMLOptionElement;
    const set = vi.spyOn(api, 'chapterTrackSet').mockResolvedValue({
      documentId: 'doc',
      link: { trackGuid: option.value, chapterId: chapter.id, chapterTitle: chapter.title, confirmedAt: '2026-01-01T00:00:00Z' },
      displaced: { trackGuid: option.value, chapterId: 'other-chapter', chapterTitle: 'Chapter 9', confirmedAt: '2026-01-01T00:00:00Z' },
      mappings: [],
    });
    await user.selectOptions(select, option);
    await user.click(within(await linkAsk()).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Track linked. Chapter 9 was linked to that track and is now not linked.'));
    expect(set).toHaveBeenCalledWith(chapter.id, option.value);
  });

  it('labels a track another chapter holds before the press (#3365)', async () => {
    const user = userEvent.setup();
    // The links answer is the host's from the first read: the page no longer waits for a stamp before it asks, so a spy put on after the render came too late for it.
    const held = (await createMockApi({}, {}).tracksList()).tracks[0];
    renderPanel({ editing: { refusal: 'unmapped' } }, undefined, {
      chapterTrackMapList: async () => ({
        documentId: 'doc',
        mappings: [{ trackGuid: held.guid, chapterId: 'other-chapter', chapterTitle: 'Chapter 9', confirmedAt: '2026-01-01T00:00:00Z' }],
      }),
    });
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    const select = await waitFor(() => screen.getByRole('combobox', { name: `Track for ${chapter.title}` }));
    await waitFor(() =>
      expect(
        within(select)
          .getAllByRole('option')
          .some((option) => /linked to Chapter 9/.test(option.textContent ?? '')),
      ).toBe(true),
    );
  });

  it('a failed link toasts the host error and keeps the picker', async () => {
    const user = userEvent.setup();
    const { api, notify } = renderPanel({ editing: { refusal: 'unmapped' } });
    vi.spyOn(api, 'chapterTrackSet').mockRejectedValue(new Error('REAPER did not answer'));
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    const select = await waitFor(() => screen.getByRole('combobox', { name: `Track for ${chapter.title}` }));
    await user.selectOptions(select, within(select).getAllByRole('option')[1] as HTMLOptionElement);
    await user.click(within(await linkAsk()).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('REAPER did not answer'), 'error'));
    expect(within(await linkAsk()).getByRole('combobox', { name: `Track for ${chapter.title}` })).toBeTruthy();
  });

  it('running shows real progress and Cancel, and cancelling leaves a partial result the narrator can check again from', async () => {
    const user = userEvent.setup();
    renderPanel({ editing: { hold: true } });
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await waitFor(() => expect(within(dialog).getByRole('progressbar', { name: 'Editing check progress' })).toBeTruthy());
    expect(within(dialog).queryByRole('button', { name: 'Check editing' })).toBeNull();
    // R3PR1-5: the last scan's result under a running check is labelled as the previous one.
    expect(within(dialog).getByRole('heading', { name: 'Previous result' })).toBeTruthy();
    await outwaitEcho();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(dialog).queryByRole('progressbar')).toBeNull());
    expect(within(dialog).getByRole('button', { name: 'Check again' })).toBeTruthy();
    // R3PR1-5: a stopped run says it stopped, so it does not read as a finished one.
    expect(within(dialog).getByText(/^Stopped after \d+ of \d+ items\./)).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Results' })).toBeTruthy();
  });

  // SN-E9: the candidates are heard and decided on the Editing page's Clean up tab; the panel counts them and links there.
  it('editing-check-panel-keeps-what-the-drawer-does-not-replace: counts the candidates, lists none, and links to Editing’s Clean up', async () => {
    const user = userEvent.setup();
    const candidate = editingCandidateFor(chapter.id, chapter.title, 0);
    const { close } = renderPanel({ findings: [candidate], stages: { editing: { [chapter.id]: 'not_met' } } });
    const dialog = await panel();
    await waitFor(() => expect(within(dialog).getByText(/1 empty-space candidate/)).toBeTruthy());
    expect(within(dialog).queryByLabelText(/Empty space at/)).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Trim silence/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Match levels…' })).toBeTruthy();
    const link = within(dialog).getByRole('link', { name: 'Clean up in Editing' });
    // R3PR1-4: the link sits in the Empty space row, the one with the candidates.
    expect(link.closest('li')!.textContent).toMatch(/^Empty space/);
    expect(link.getAttribute('href')).toBe(`/editing/${chapter.id}?drawer=cleanup`);
    await user.click(link);
    expect(close).toHaveBeenCalled();
  });

  it('counts the last scan’s candidates outside the Editing stage, with no state', async () => {
    renderPanel({ findings: [editingCandidateFor(chapter.id, chapter.title, 0)], stages: { editing: {} } });
    const dialog = await panel();
    expect(await within(dialog).findByText(/1 candidate from the last scan\./)).toBeTruthy();
    // XPR1-27: the "only while in Editing" note is said once, not once per class.
    expect(within(dialog).getAllByText(/A met or not-met status shows only while this chapter is in Editing\./)).toHaveLength(1);
  });

  // The per-chapter analysis-source choice.
  describe('source choice', () => {
    it('shows items on this chapter’s track selected by default', async () => {
      renderPanel({ stages: { editing: { [chapter.id]: 'met' } } });
      const dialog = await panel();
      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Track items', pressed: true })).toBeTruthy());
      expect(within(dialog).getByRole('button', { name: 'Rendered file', pressed: false })).toBeTruthy();
      // XPR1-26: one line under the choice says what it includes, not a caption that repeats the chip.
      expect(within(dialog).getByText(/Analysis of source audio; take FX, item gain and fades are not applied\./)).toBeTruthy();
      expect(within(dialog).queryByText(/Source analyzed:/)).toBeNull();
    });

    it('switching to the rendered file calls the binding and re-reads the chapter’s state', async () => {
      const user = userEvent.setup();
      const { api } = renderPanel({ stages: { editing: { [chapter.id]: 'met' } } });
      const setSpy = vi.spyOn(api, 'editingSetSourceChoice');
      const dialog = await panel();
      await waitFor(() => within(dialog).getByRole('button', { name: 'Track items', pressed: true }));

      await user.click(within(dialog).getByRole('button', { name: 'Rendered file' }));

      await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Rendered file', pressed: true })).toBeTruthy());
      expect(setSpy).toHaveBeenCalledWith(chapter.id, 'render');
      expect(await api.editingSourceChoice(chapter.id)).toBe('render');
    });

    it('Check editing while the source choice saves is off with a reason, never silently dropped', async () => {
      const user = userEvent.setup();
      const { api } = renderPanel({ stages: { editing: { [chapter.id]: 'met' } } });
      let finish: (choice: 'render') => void = () => undefined;
      vi.spyOn(api, 'editingSetSourceChoice').mockReturnValue(new Promise((resolve) => (finish = resolve)));
      const dialog = await panel();
      await waitFor(() => within(dialog).getByRole('button', { name: 'Track items', pressed: true }));
      await user.click(within(dialog).getByRole('button', { name: 'Rendered file' }));
      const check = await within(dialog).findByRole('button', { name: /^Check (editing|again)$/ });
      await waitFor(() => expect(check.getAttribute('aria-disabled')).toBe('true'));
      expect(check.getAttribute('aria-describedby') ?? check.closest('span')?.textContent ?? '').not.toBe('');
      finish('render');
      await waitFor(() => expect(check.getAttribute('aria-disabled')).toBeNull());
    });

    // #4002: a save that answers after the panel closed, or never.
    it('a source choice that fails after the panel closed is still reported, by the chapter’s name, with a Retry', async () => {
      const user = userEvent.setup();
      const { api, notify } = renderPanel();
      let fail: () => void = () => undefined;
      vi.spyOn(api, 'editingSetSourceChoice').mockReturnValue(new Promise((_, reject) => (fail = () => reject(new Error('The file is locked.')))));
      const dialog = await panel();
      await user.click(await within(dialog).findByRole('button', { name: 'Rendered file' }));
      cleanup();
      fail();
      await waitFor(() => expect(notify).toHaveBeenCalled());
      const [text, tone, action] = notify.mock.calls[0]!;
      expect(text).toContain(chapter.title);
      expect(text).toContain('The file is locked.');
      expect(tone).toBe('error');
      expect(action?.label).toBe('Retry');
    });

    it('the message about an old failure goes once a newer choice is made, and its Retry does nothing', async () => {
      const user = userEvent.setup();
      const service = createOverlayService();
      // The app's own wiring of a message onto the overlay, with its topic.
      const say = vi.fn<Notify>((text, tone, action, _icon, _durationMs, topic) => service.toast(text, { tone, action, topic }));
      const shown = () => service.getSnapshot().toasts.map((toast) => toast.text);
      const first = renderPanel({}, undefined, {}, service);
      first.notify.mockImplementation(say);
      let fail: () => void = () => undefined;
      vi.spyOn(first.api, 'editingSetSourceChoice').mockReturnValue(new Promise((_, reject) => (fail = () => reject(new Error('The file is locked.')))));
      await user.click(await within(await panel()).findByRole('button', { name: 'Rendered file' }));
      cleanup();
      fail();
      await waitFor(() => expect(shown()).toHaveLength(1));
      // The panel again, and another choice.
      const second = renderPanel({}, undefined, {}, service);
      const save = vi.spyOn(second.api, 'editingSetSourceChoice');
      await user.click(await within(await panel()).findByRole('button', { name: 'Rendered file' }));
      expect(shown()).toEqual([]);
      const oldSave = vi.mocked(first.api.editingSetSourceChoice);
      oldSave.mockClear();
      say.mock.calls[0]![2]!.onAction();
      expect(oldSave).not.toHaveBeenCalled();
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('a source save that does not answer is given up with a message, and the chips come back', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const toast = vi.spyOn(overlay, 'toast');
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        const { api } = renderPanel();
        vi.spyOn(api, 'editingSetSourceChoice').mockReturnValue(new Promise(() => undefined));
        const dialog = await panel();
        const chip = await within(dialog).findByRole('button', { name: 'Rendered file' });
        await user.click(chip);
        // Said to the chips' readers, and shown in the note's place.
        expect(
          within(dialog)
            .getAllByText('Saving the source choice…')
            .some((found) => !found.classList.contains('sr-only')),
        ).toBe(true);
        await act(() => vi.advanceTimersByTimeAsync(SAVE_LIMIT_MS));
        expect(toast).toHaveBeenCalledWith('The source choice could not be saved: the app did not answer.', expect.objectContaining({ tone: 'error' }));
        expect(chip.getAttribute('aria-disabled')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('Check editing comes back on when the other chapter’s check finishes', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        let phase: 'running' | 'complete' = 'running';
        renderPanel({}, undefined, {
          editingState: async () => ({
            runId: 'other',
            chapterId: 'some-other-chapter',
            phase,
            message: 'Checking item 1 of 4…',
            percent: 25,
            itemsDone: 1,
            itemsTotal: 4,
            cacheHits: 0,
            decoded: 0,
            failed: 0,
          }),
        });
        const dialog = await panel();
        const check = await within(dialog).findByRole('button', { name: /^Check (editing|again)$/ });
        await waitFor(() => expect(check.getAttribute('aria-disabled')).toBe('true'));
        check.focus();
        phase = 'complete';
        await act(() => vi.advanceTimersByTimeAsync(1_000));
        await waitFor(() => expect(check.getAttribute('aria-disabled')).toBeNull());
        expect(check.textContent).toBe('Check editing');
        expect(document.activeElement).toBe(check);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a source chip pressed while Check editing starts is off with a reason, never silently dropped', async () => {
      const user = userEvent.setup();
      const { api } = renderPanel({}, undefined, { editingStart: () => new Promise(() => undefined) });
      const setSpy = vi.spyOn(api, 'editingSetSourceChoice');
      const dialog = await panel();
      await waitFor(() => within(dialog).getByRole('button', { name: 'Track items', pressed: true }));
      await user.click(within(dialog).getByRole('button', { name: /^Check (editing|again)$/ }));
      const chip = within(dialog).getByRole('button', { name: 'Rendered file' });
      await waitFor(() => expect(chip.getAttribute('aria-disabled')).toBe('true'));
      expect(chip.getAttribute('aria-describedby')).toBeTruthy();
      await user.click(chip);
      expect(setSpy).not.toHaveBeenCalled();
    });

    it('while another chapter is being checked, Check editing is off with a reason and is not a nameless tab stop', async () => {
      renderPanel({}, undefined, {
        editingState: async () => ({
          runId: 'other',
          chapterId: 'some-other-chapter',
          phase: 'running',
          message: 'Checking item 1 of 4…',
          percent: 0,
          itemsTotal: 4,
          itemsDone: 0,
          cacheHits: 0,
          decoded: 0,
          failed: 0,
          startedAt: new Date().toISOString(),
        }),
      });
      const dialog = await panel();
      const check = await within(dialog).findByRole('button', { name: /^Check (editing|again)$/ });
      await waitFor(() => expect(check.getAttribute('aria-disabled')).toBe('true'));
      expect(check.hasAttribute('disabled')).toBe(false);
      expect(dialog.querySelector('[tabindex="0"][role="group"][aria-label=""]')).toBeNull();
    });

    it('names the render once it is the active choice, and the empty-space evidence changes with it', async () => {
      const user = userEvent.setup();
      renderPanel({ stages: { editing: { [chapter.id]: 'not_met' } } });
      const dialog = await panel();
      await waitFor(() => expect(dialog.textContent).toMatch(/1 empty-space candidate: 1\.80\u00a0s between two phrases/));

      await user.click(within(dialog).getByRole('button', { name: 'Rendered file' }));

      await waitFor(() => expect(within(dialog).getByText(/Analysis of the rendered file; FX and edits are included\./)).toBeTruthy());
      // Choosing the render is an explicit, per-chapter pick - it never silently reuses the item scenario's own reason.
      await waitFor(() => expect(within(dialog).getByText(/Checked the rendered file; no open empty-space candidate remains\./)).toBeTruthy());
    });
  });
});

describe("the check starts against the shared state's document (#3413)", () => {
  it('starts the check with the document the chapter links belong to', async () => {
    const { api } = renderPanel({});
    const start = vi.spyOn(api, 'editingStart');
    const { documentId } = await api.chapterTrackMapList();
    const dialog = await panel();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0][0]).toBe(documentId);
  });

  // #3416 item 60: the pointer opened the engine panel and left this slide-over open under it.
  it('a multiple-tracks refusal points to the engine panel and closes this panel as it opens', async () => {
    const user = userEvent.setup();
    const openEngine = vi.fn();
    const { close } = renderPanel({ editing: { refusal: 'multiple_tracks' } }, openEngine);
    const dialog = await panel();
    await user.click(within(dialog).getByRole('button', { name: 'Check editing' }));
    await user.click(await within(await linkAsk()).findByRole('button', { name: 'Open the audio engine panel' }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(openEngine).toHaveBeenCalledTimes(1);
  });
});
