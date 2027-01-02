// @vitest-environment jsdom
import { createEquivalenceMock } from '../../../api/mockHost/equivalences';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { ChapterTrackStateProvider } from '../../chapterTracks/ChapterTrackState';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS, type DawSetupId } from '../../../fixtures/daw';
import { createMockDawClient } from '../../../ports/daw';
import type { DawClient } from '../../../ports';
import { PortOverrides } from '../../../ports/usePort';
import type { Finding } from '../../../types';
import { overlay } from '../../../overlay/overlayService';
import { NOTE_ACTION_TOPIC } from './HearIt';
import { InspectorActions, type InspectorActionsApi } from './InspectorActions';
import { inspectorFinding } from './testFinding';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The row's toasts, as [text, options]. */
const toasts = () => vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);

const placed = (overrides: Partial<Finding> = {}) =>
  inspectorFinding({
    source: { item_guid: 'g1' },
    time_range: { start: 12.4, end: 14, source_start: 10, source_end: 11 },
    manuscript: { expected: 'a', recorded: 'b', chapter_id: 'chapter-1' },
    ...overrides,
  });
const accepted = () => placed({ review: { status: 'accepted' } });

function setup(finding: Finding, setupId: DawSetupId = 'reaper', props: { inert?: boolean } = {}) {
  const daw: DawClient = createMockDawClient(DAW_SETUPS[setupId], { chapterIds: [], candidateIds: [], findingIds: ['f1'] });
  const addMarker = vi.spyOn(daw, 'addMarker');
  const api: InspectorActionsApi = {
    findingsLoop: vi.fn(async () => ({ outcome: 'looping' as const, loopStart: 7, loopEnd: 14 })),
    findingsStopLoop: vi.fn(async () => ({ outcome: 'stopped' as const, restored: 3, kept: 0 })),
    ...createEquivalenceMock(async (id) => inspectorFinding({ id })),
  };
  const host = createMockApi();
  const goTo = vi.spyOn(host, 'findingsGoTo').mockResolvedValue({ outcome: 'navigated', projectTime: 12.4 });
  const handlers = { onOpenScript: vi.fn(), onOpenBooth: vi.fn(), onReopen: vi.fn(), onReadAgain: vi.fn() };
  render(
    <ApiProvider api={host}>
      <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
        <PortOverrides clients={{ daw }}>
          <InspectorActions finding={finding} api={api} {...props} {...handlers} />
        </PortOverrides>
      </ChapterTrackStateProvider>
    </ApiProvider>,
  );
  return { api, addMarker, goTo, ...handlers };
}

const button = (name: string) => screen.getByRole('button', { name });
const enabled = (name: string) => button(name).getAttribute('aria-disabled') !== 'true' && !(button(name) as HTMLButtonElement).disabled;

describe('hear-it-leads-the-row', () => {
  it('puts Hear it first, loops the note in the DAW and says so in a toast, with no line under the row', async () => {
    const said = toasts();
    const t = setup(placed());
    const row = screen.getByRole('group', { name: 'Actions' });
    expect(row.querySelector('button')!.getAttribute('aria-label')).toBe('Hear it, 3 s either side');
    await userEvent.click(button('Hear it, 3 s either side'));
    expect(t.api.findingsLoop).toHaveBeenCalledWith('f1');
    await waitFor(() => expect(said).toHaveBeenCalledWith('Playing in REAPER, 3 s either side.', { topic: NOTE_ACTION_TOPIC }));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('actions-follow-the-daw-capability', () => {
  it('a press of Hear it that cannot play answers with why', async () => {
    const said = toasts();
    const t = setup(placed({ time_range: undefined }));
    await userEvent.click(button('Hear it, 3 s either side'));
    expect(said).toHaveBeenCalledWith('This note has no time in its audio to play.', { topic: NOTE_ACTION_TOPIC });
    expect(t.api.findingsLoop).not.toHaveBeenCalled();
  });

  it('Stop hearing it dismisses the topic once, as a new press does, and not again for its old message', async () => {
    const said = toasts();
    const dismissed = vi.spyOn(overlay, 'dismissTopic');
    setup(placed());
    await userEvent.click(button('Hear it, 3 s either side'));
    await waitFor(() => expect(enabled('Show in REAPER')).toBe(true));
    await userEvent.click(button('Show in REAPER'));
    await waitFor(() => expect(said).toHaveBeenCalledWith('Moved to 00:00:12.400 in REAPER.', { topic: NOTE_ACTION_TOPIC }));
    dismissed.mockClear();
    await userEvent.click(button('Stop hearing it'));
    await waitFor(() => expect(button('Hear it, 3 s either side')).toBeTruthy());
    // The one dismissal is the new press's own (useNewestPlay), not the row's second one.
    expect(dismissed.mock.calls.filter(([topic]) => topic === NOTE_ACTION_TOPIC)).toHaveLength(1);
  });

  it('turns Show in REAPER on and calls findingsGoTo, then shows the result', async () => {
    const said = toasts();
    const t = setup(placed());
    await waitFor(() => expect(enabled('Show in REAPER')).toBe(true));
    await userEvent.click(button('Show in REAPER'));
    expect(t.goTo).toHaveBeenCalledWith('f1');
    await waitFor(() => expect(said).toHaveBeenCalledWith('Moved to 00:00:12.400 in REAPER.', { topic: NOTE_ACTION_TOPIC }));
  });

  it('turns Add marker on for an accepted note and calls DawClient.addMarker', async () => {
    const said = toasts();
    const t = setup(accepted());
    await waitFor(() => expect(enabled('Add marker in REAPER')).toBe(true));
    await userEvent.click(button('Add marker in REAPER'));
    expect(t.addMarker).toHaveBeenCalledWith('f1');
    await waitFor(() => expect(said).toHaveBeenCalledWith(expect.stringMatching(/Marker added/), { topic: NOTE_ACTION_TOPIC }));
  });

  it('turns Add marker on for a note that is not accepted', async () => {
    const t = setup(placed());
    await waitFor(() => expect(enabled('Add marker in REAPER')).toBe(true));
    await userEvent.click(button('Add marker in REAPER'));
    expect(t.addMarker).toHaveBeenCalledWith('f1');
  });

  it('names the DAW the report names', async () => {
    setup(placed(), 'audacity');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Show in Audacity/ })).toBeTruthy());
    expect(screen.getByRole('button', { name: /^Add marker in Audacity/ })).toBeTruthy();
  });

  // The built-in recorder is not a DAW: Show in is not drawn (the approved mock, #2826); Add marker stays, off, with the capability's sentence.
  it('draws no Show in and turns Add marker off with the capability’s own sentence when the DAW offers neither', async () => {
    setup(accepted(), 'builtin');
    const sentence = DAW_SETUPS.builtin.capabilities.markers.message!;
    // The sentence is the shared Add marker button's reason (#2830), read from its hint, not printed beside the row.
    await waitFor(() => expect(enabled('Add marker in the DAW')).toBe(false));
    expect(screen.queryByRole('button', { name: /^Show in / })).toBeNull();
    await userEvent.hover(button('Add marker in the DAW'));
    expect(await screen.findByText(sentence)).toBeTruthy();
  });

  it('shows a refusal from the DAW as an error toast', async () => {
    const said = toasts();
    const t = setup(placed());
    t.goTo.mockResolvedValue({ outcome: 'refused', reason: 'no_item', message: 'Nothing to go to.' });
    await waitFor(() => expect(enabled('Show in REAPER')).toBe(true));
    await userEvent.click(button('Show in REAPER'));
    await waitFor(() => expect(said).toHaveBeenCalledWith('Nothing to go to.', { tone: 'error', topic: NOTE_ACTION_TOPIC }));
  });
});

describe('open-in-script-and-booth-are-links-not-moves', () => {
  it('calls the props with the note’s chapter', async () => {
    const t = setup(placed());
    await userEvent.click(button('Open this chapter in Script'));
    await userEvent.click(button('Open this chapter in Booth'));
    expect(t.onOpenScript).toHaveBeenCalledWith('chapter-1');
    expect(t.onOpenBooth).toHaveBeenCalledWith('chapter-1');
  });

  // #2800 (walkthrough 4): a note with an item but no time (every retired take-review note) toasted "Moved to 00:00:00.000", the item's
  // start, while the pane said the note has no time. Show in is off with the reason, as Hear it and Add marker are.
  it('turns Show in REAPER off with the reason for a note with no time, and asks the DAW nothing', async () => {
    const t = setup(placed({ time_range: undefined }));
    await waitFor(() =>
      expect(button('Show in REAPER').getAttribute('aria-disabled') ?? String((button('Show in REAPER') as HTMLButtonElement).disabled)).toMatch(/true/),
    );
    // Each control says its own reason in its hint; nothing is printed under the row (#4108).
    expect(screen.queryByText(/no time in its audio/)).toBeNull();
    for (const [name, sentence] of [
      ['Hear it, 3 s either side', 'This note has no time in its audio to play.'],
      ['Show in REAPER', 'This note has no time in its audio to go to.'],
      ['Add marker in REAPER', 'This note has no time in its audio to put a marker at.'],
    ]) {
      expect(button(name!).getAttribute('aria-description')).toBe(sentence);
    }
    await userEvent.click(button('Show in REAPER'));
    expect(t.goTo).not.toHaveBeenCalled();
  });

  it('turns both off for a note with no chapter', () => {
    setup(placed({ manuscript: { expected: 'a', recorded: 'b' } }));
    expect(enabled('Open this chapter in Script')).toBe(false);
  });
});

describe('reopen-appears-only-when-decided', () => {
  it('has no Reopen for an undecided note and calls onReopen for a decided one', async () => {
    setup(placed());
    expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
    cleanup();
    const t = setup(accepted());
    await userEvent.click(button('Reopen'));
    expect(t.onReopen).toHaveBeenCalledTimes(1);
  });
});

describe('note-steps-and-banner-are-the-merged-ones', () => {
  it('is inert while the evidence is changed', async () => {
    const t = setup(accepted(), 'reaper', { inert: true });
    await screen.findByRole('button', { name: 'Show in REAPER' });
    for (const name of ['Show in REAPER', 'Add marker in REAPER', 'Open this chapter in Script', 'Reopen']) expect(enabled(name)).toBe(false);
    await userEvent.click(button('Open this chapter in Script'));
    expect(t.onOpenScript).not.toHaveBeenCalled();
  });
});

describe('repair-in-reaper-for-an-audio-note', () => {
  // #2821: the REAPER repair launchers act on the items selected in REAPER, which Show in REAPER has just selected for this note.
  const audio = (kind: string, category = 'audio_quality') => placed({ category, evidence: { kind }, manuscript: undefined });

  it('offers Repair in REAPER on a mouth click, a plosive and a breath', () => {
    for (const kind of ['mouth_click', 'mouth', 'plosive', 'breath']) {
      setup(audio(kind));
      expect(button('Repair in REAPER')).toBeTruthy();
      cleanup();
    }
  });

  it('does not offer it on a misread or on background noise', () => {
    setup(placed());
    expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeNull();
    cleanup();
    setup(audio('noise_floor'));
    expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeNull();
  });

  it('follows the type the narrator chose: a noise note chosen as a breath gets it, a click chosen as a misread loses it', () => {
    setup({ ...audio('noise_floor'), review: { status: 'unreviewed', type: 'breath' } });
    expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeTruthy();
    cleanup();
    setup({ ...audio('mouth_click'), review: { status: 'unreviewed', type: 'misread' } });
    expect(screen.queryByRole('button', { name: 'Repair in REAPER' })).toBeNull();
  });

  it('opens the repair menu with Cleanup tools, which opens the Cleanup tools dialog', async () => {
    const user = userEvent.setup();
    setup(audio('mouth_click'));
    await user.click(button('Repair in REAPER'));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Repair')).toBeTruthy();
    await user.click(within(menu).getByRole('menuitem', { name: /Cleanup tools/ }));
    expect(await screen.findByRole('dialog', { name: 'Cleanup tools' })).toBeTruthy();
  });
});
