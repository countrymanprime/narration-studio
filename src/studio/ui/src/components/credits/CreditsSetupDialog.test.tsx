// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import type { CreditsSetupState, NarrationApi } from '../../types';
import { CATEGORIES, categoryLabel } from '../settings/registry/categories';
import { ROWS } from '../settings/registry/rows';
import { CreditsSetupDialog } from './CreditsSetupDialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const STATE: CreditsSetupState = {
  needed: true,
  banner: true,
  dismissed: '',
  dismissedAt: null,
  documentId: 'doc-1',
  narratorGlobal: '',
  fields: [
    {
      token: 'Title',
      field: 'title',
      candidate: { token: 'Title', value: 'After the Applause', source: 'the title page', confidence: 'high', lines: ['AFTER', 'THE', 'APPLAUSE'] },
    },
    { token: 'Author', field: 'author', candidate: { token: 'Author', value: 'Adrian Crow', source: 'the byline and the copyright line', confidence: 'high' } },
    { token: 'Narrator', field: 'narrator', candidate: null },
  ],
  candidates: [
    { token: 'Year', value: '2026', source: 'the copyright line', confidence: 'high' },
    { token: 'CopyrightHolder', value: 'Adrian Crow', source: 'the copyright line', confidence: 'high' },
  ],
};

const byText = (text: string) => screen.getByText((_, element) => element?.textContent === text && element.children.length === 0);

function renderDialog(state: CreditsSetupState = STATE, overrides: Partial<NarrationApi> = {}, notify = vi.fn()) {
  const api = createMockApi(overrides);
  const onDone = vi.fn();
  const onMoreFields = vi.fn();
  render(
    <ApiProvider api={api}>
      <CreditsSetupDialog state={state} onDone={onDone} onMoreFields={onMoreFields} notify={notify} />
    </ApiProvider>,
  );
  return { api, onDone, onMoreFields, notify };
}

describe('CreditsSetupDialog', () => {
  it('prefills every field from its detected candidate and shows the source caption, recased where the manuscript line was all capitals', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Set up the credits' })).toBeTruthy();
    expect(screen.getByText(/Your opening and closing credits need 3 values\. We filled in what the manuscript already says/)).toBeTruthy();
    expect(screen.getByLabelText('Title')).toHaveProperty('value', 'After the Applause');
    expect(screen.getByLabelText('Author')).toHaveProperty('value', 'Adrian Crow');
    expect(byText('From the title page, lines 1–3: AFTER / THE / APPLAUSE (recased)')).toBeTruthy();
    expect(byText('From the byline and the copyright line')).toBeTruthy();
    // No candidate for Narrator: prefilled empty, with the "not detected" caption instead of a source.
    expect(screen.getByLabelText('Narrator')).toHaveProperty('value', '');
    expect(byText('Not set yet: nothing in the manuscript names the narrator.')).toBeTruthy();
  });

  it('marks a low-confidence candidate "check this"', () => {
    renderDialog({
      ...STATE,
      fields: [
        {
          token: 'Publisher',
          field: 'publisher',
          candidate: { token: 'Publisher', value: 'Macmillan', source: 'a line ending in "Publishers"', confidence: 'low' },
        },
      ],
      candidates: [],
    });
    expect(byText('From a line ending in "Publishers" (check this)')).toBeTruthy();
  });

  it('names the detected-but-unasked candidates and links to Settings > Credits ("More fields")', () => {
    const { onMoreFields } = renderDialog();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element.textContent ===
            'Only empty values are filled in; nothing you have already set is changed. Year and Copyright Holder were also found and are waiting in Settings > Credits.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Settings > Credits' }));
    expect(onMoreFields).toHaveBeenCalledTimes(1);
  });

  it('drops the "More fields" sentence when nothing extra was detected', () => {
    renderDialog({ ...STATE, candidates: [] });
    expect(screen.getByText('Only empty values are filled in; nothing you have already set is changed.')).toBeTruthy();
  });

  it('Save writes only the confirmed fields (creditsSetupSave never sees an unlisted key) and reports the new state', async () => {
    const creditsSetupSave = vi.fn().mockResolvedValue({ ...STATE, needed: false });
    const { onDone } = renderDialog(STATE, { creditsSetupSave });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(creditsSetupSave).toHaveBeenCalledTimes(1));
    expect(creditsSetupSave.mock.calls[0][0]).toEqual({ title: 'After the Applause', author: 'Adrian Crow', narrator: '' });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ ...STATE, needed: false }));
  });

  // The host writes the narrator name (one save, so it is one answer): the dialog only says for whom.
  // Not ticked beforehand (council on #4529, #3495 F12): without a tick the name is this project's only.
  it('"Use for all my projects" is not ticked beforehand, so Save keeps the name for this project', async () => {
    const creditsSetupSave = vi.fn().mockResolvedValue(STATE);
    renderDialog(STATE, { creditsSetupSave });
    fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: 'Ada Finch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(creditsSetupSave).toHaveBeenCalledWith(expect.objectContaining({ narrator: 'Ada Finch' }), false));
    expect((screen.queryByRole('checkbox', { name: /^Use for all my projects/ }) as HTMLElement | null)?.getAttribute('aria-checked')).not.toBe('true');
  });

  it('"Use for all my projects" sits a step below the narrator hint, not against it (XPR1-30)', () => {
    renderDialog(STATE);
    const label = screen.getByRole('checkbox', { name: /^Use for all my projects/ }).closest('label')!;
    expect(label.parentElement!.className).toContain('mt-2');
  });

  // #3495: the label named "Settings > General", which Settings does not have; the narrator default is the `project.narrator` row, in the category labelled "Project".
  it('"Use for all my projects" names the Settings category that holds the narrator default', () => {
    renderDialog(STATE);
    const narratorRow = ROWS.find((row) => row.id === 'project.narrator')!;
    const named = `Settings > ${categoryLabel(narratorRow.cat)}`;
    expect(CATEGORIES.some((category) => category.id === narratorRow.cat)).toBe(true);
    expect(screen.getByRole('checkbox', { name: /^Use for all my projects/ }).closest('label')!.textContent).toContain(`saved as your default in ${named}`);
  });

  it('ticking "Use for all my projects" makes the name the default', async () => {
    const creditsSetupSave = vi.fn().mockResolvedValue(STATE);
    renderDialog(STATE, { creditsSetupSave });
    fireEvent.click(screen.getByRole('checkbox', { name: /^Use for all my projects/ }));
    fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: 'Ada Finch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(creditsSetupSave).toHaveBeenCalledWith(expect.objectContaining({ narrator: 'Ada Finch' }), true));
  });

  it('Enter in a field saves, as Save does, and a held or composing Enter does not (#3495)', async () => {
    const creditsSetupSave = vi.fn().mockResolvedValue(STATE);
    renderDialog(STATE, { creditsSetupSave });
    const narrator = screen.getByLabelText('Narrator');
    fireEvent.change(narrator, { target: { value: 'Ada Finch' } });
    fireEvent.keyDown(narrator, { key: 'Enter', repeat: true });
    fireEvent.keyDown(narrator, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(narrator, { key: 'Enter', ctrlKey: true });
    expect(creditsSetupSave).not.toHaveBeenCalled();
    fireEvent.keyDown(narrator, { key: 'Enter' });
    await waitFor(() => expect(creditsSetupSave).toHaveBeenCalledTimes(1));
  });

  it('"Not now" dismisses for the session and reports the new state, without writing any field', async () => {
    const creditsSetupDismiss = vi.fn().mockResolvedValue({ ...STATE, needed: false, dismissed: 'session' });
    const creditsSetupSave = vi.fn();
    const { onDone } = renderDialog(STATE, { creditsSetupDismiss, creditsSetupSave });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(creditsSetupDismiss).toHaveBeenCalledWith('session'));
    expect(creditsSetupSave).not.toHaveBeenCalled();
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ ...STATE, needed: false, dismissed: 'session' }));
  });

  it('"Don\'t ask for this project" dismisses at the project scope', async () => {
    const creditsSetupDismiss = vi.fn().mockResolvedValue({ ...STATE, needed: false, banner: false, dismissed: 'project' });
    const { onDone } = renderDialog(STATE, { creditsSetupDismiss });
    fireEvent.click(screen.getByRole('button', { name: /^Don.t ask for this project$/ }));
    await waitFor(() => expect(creditsSetupDismiss).toHaveBeenCalledWith('project'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ ...STATE, needed: false, banner: false, dismissed: 'project' }));
  });

  it('closing the dialog (the header Close button) behaves like "Not now"', async () => {
    const creditsSetupDismiss = vi.fn().mockResolvedValue({ ...STATE, needed: false, dismissed: 'session' });
    renderDialog(STATE, { creditsSetupDismiss });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(creditsSetupDismiss).toHaveBeenCalledWith('session'));
  });

  it('reports an API error through notify and never calls onDone', async () => {
    const creditsSetupSave = vi.fn().mockRejectedValue(new Error('disk full'));
    const { onDone, notify } = renderDialog(STATE, { creditsSetupSave });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows no "Use for all my projects" checkbox when Narrator is not among the asked fields', () => {
    renderDialog({ ...STATE, fields: STATE.fields.filter((field) => field.field !== 'narrator') });
    expect(screen.queryByRole('checkbox', { name: /^Use for all my projects/ })).toBeNull();
  });

  describe('what the narrator typed is not dropped without asking (#3400)', () => {
    const typeNarrator = () => fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: 'Sam Reader' } });

    it.each([
      ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
      ['Escape', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
      ['Not now', () => fireEvent.click(screen.getByRole('button', { name: 'Not now' }))],
      ['Don’t ask for this project', () => fireEvent.click(screen.getByRole('button', { name: /^Don.t ask for this project$/ }))],
    ])('%s asks first; Keep editing keeps the dialog and the name, Discard drops them', async (_name, leave) => {
      const { api, onDone } = renderDialog();
      const dismiss = vi.spyOn(api, 'creditsSetupDismiss');
      const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      typeNarrator();
      leave();
      await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Discard what you typed?', cancelLabel: 'Keep editing' })));
      expect(dismiss).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Narrator')).toHaveProperty('value', 'Sam Reader');
      leave();
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      expect(dismiss).toHaveBeenCalledTimes(1);
    });

    // #4497 (council round 4 on #4529): the dialog may be left while its Save is unanswered, and the save carries on.
    it.each([
      ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
      ['Escape', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
      ['Not now', () => fireEvent.click(screen.getByRole('button', { name: 'Not now' }))],
    ])('%s leaves at once while Save runs, asking nothing, and the late answer is not applied twice', async (_name, leave) => {
      let finish: (state: CreditsSetupState) => void = () => {};
      const creditsSetupSave = vi.fn(() => new Promise<CreditsSetupState>((resolve) => (finish = resolve)));
      const { api, onDone } = renderDialog(STATE, { creditsSetupSave });
      const dismiss = vi.spyOn(api, 'creditsSetupDismiss');
      const confirm = vi.spyOn(overlay, 'confirm');
      typeNarrator();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(creditsSetupSave).toHaveBeenCalledTimes(1));
      expect(screen.getByRole('button', { name: /^Don.t ask for this project$/ })).toHaveProperty('disabled', true);
      await act(async () => leave());
      expect(onDone).toHaveBeenCalledWith({ ...STATE, needed: false });
      expect(confirm).not.toHaveBeenCalled();
      expect(dismiss).toHaveBeenCalledWith('session');
      await act(async () => finish({ ...STATE, needed: false, fields: [] }));
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('two Escapes in one tick raise one question (#4497 BR-G)', async () => {
      renderDialog();
      const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(false);
      typeNarrator();
      act(() => {
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      });
      await waitFor(() => expect(confirm).toHaveBeenCalled());
      expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('with nothing changed the dialog closes at once, and a typed narrator replaces the "Not set yet" line', async () => {
      const { api, onDone } = renderDialog();
      const dismiss = vi.spyOn(api, 'creditsSetupDismiss');
      typeNarrator();
      expect(screen.queryByText('Not set yet: nothing in the manuscript names the narrator.')).toBeNull();
      fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(dismiss).toHaveBeenCalledTimes(1);
    });

    // A save the host answers only after the limit: the dialog was given back, the narrator went on, and then the answer lands (#3461 round 12 BR-E1).
    const saveGivenUp = async () => {
      let answer: (state: CreditsSetupState) => void = () => {};
      const creditsSetupSave = vi.fn(() => new Promise<CreditsSetupState>((resolve) => (answer = resolve)));
      const rendered = renderDialog(STATE, { creditsSetupSave });
      typeNarrator();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await act(async () => {});
        await act(async () => void vi.advanceTimersByTime(15_001));
      } finally {
        vi.useRealTimers();
      }
      return { ...rendered, answer: () => answer({ ...STATE, needed: false }) };
    };

    it('a late answer after the limit does not close the dialog over text typed since the save started (#3461 round 12 BR-E1)', async () => {
      const { onDone, answer } = await saveGivenUp();
      fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: 'Corrected Reader' } });
      await act(async () => answer());
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(onDone).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Set up the credits' })).toBeTruthy();
      expect(screen.getByLabelText('Narrator')).toHaveProperty('value', 'Corrected Reader');
    });

    it('text typed after a save that did not finish asks, and Discard leaves with the save still out (#4497 E6)', async () => {
      const { onDone } = await saveGivenUp();
      vi.spyOn(overlay, 'confirm').mockResolvedValue(true);
      const dismissed = vi.spyOn(overlay, 'dismissTopic');
      fireEvent.change(screen.getByLabelText('Narrator'), { target: { value: 'Corrected Reader' } });
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith({ ...STATE, needed: false }));
      // The page drops the dialog, and the "did not finish" message goes with it.
      cleanup();
      await waitFor(() => expect(dismissed).toHaveBeenCalledWith('credits-setup-save-answer'));
    });

    it('a refusal that lands after the limit is said in place of "did not finish"', async () => {
      let refuse: (error: Error) => void = () => {};
      const creditsSetupSave = vi.fn(() => new Promise<CreditsSetupState>((_resolve, reject) => (refuse = reject)));
      const { notify } = renderDialog(STATE, { creditsSetupSave });
      typeNarrator();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await act(async () => {});
        await act(async () => void vi.advanceTimersByTime(15_001));
      } finally {
        vi.useRealTimers();
      }
      await act(async () => refuse(new Error('The disk is full.')));
      expect(notify).toHaveBeenLastCalledWith('The disk is full.', 'error', undefined, undefined, undefined, 'credits-setup-save-answer');
    });

    it('a setup save that never answers gives the dialog back at the limit with the typed values kept, and a second Save sends nothing (#3461 round 11 BR-D)', async () => {
      const creditsSetupSave = vi.fn(() => new Promise<CreditsSetupState>(() => {}));
      const { notify, onDone } = renderDialog(STATE, { creditsSetupSave });
      typeNarrator();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await act(async () => {});
        expect(screen.getByRole('button', { name: /^Don.t ask for this project$/ })).toHaveProperty('disabled', true);
        await act(async () => void vi.advanceTimersByTime(15_001));
      } finally {
        vi.useRealTimers();
      }
      expect(notify).toHaveBeenCalledWith(
        'The save did not finish. What you typed is still here.',
        'error',
        undefined,
        undefined,
        undefined,
        'credits-setup-save-answer',
      );
      expect(screen.getByRole('button', { name: 'Not now' })).toHaveProperty('disabled', false);
      expect(screen.getByLabelText('Narrator')).toHaveProperty('value', 'Sam Reader');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await act(async () => {});
      expect(creditsSetupSave).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(
        'Your first save is still waiting for an answer.',
        'info',
        undefined,
        undefined,
        undefined,
        'credits-setup-save-answer',
      );
      expect(onDone).not.toHaveBeenCalled();
    });
  });
});
