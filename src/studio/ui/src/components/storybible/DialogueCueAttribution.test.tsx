// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { createJournal } from '../../studio/journal/createJournal';
import { StudioProvider } from '../../studio/StudioProvider';
import type { GuideDialogueCue, GuideEntity } from '../../types';
import { DialogueCueAttribution } from './DialogueCueAttribution';

afterEach(cleanup);

// The Story Bible entry's quoted lines: a line the local model suggested a speaker for says so, with the model's reason as text.
describe('dialogue-cue-attribution-shows-a-local-models-reason', () => {
  const hatter = { id: 'mad-hatter', canonical_name: 'The Hatter', category: 'Character', aliases: [] } as unknown as GuideEntity;
  const show = async (change: (cue: GuideDialogueCue) => GuideDialogueCue, canSpeak = true) => {
    const api = createMockApi();
    const [first] = await api.guideDialogueCues();
    const cue = change({ ...first!, speaker_entity_id: 'mad-hatter', corrected: false });
    vi.spyOn(api, 'guideDialogueCues').mockResolvedValue([cue]);
    const view = render(
      <ApiProvider api={api}>
        <DialogueCueAttribution entity={hatter} entities={[hatter]} canSpeak={() => canSpeak} notify={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByText('Dialogue cues');
    return view;
  };
  const reason = 'The Hatter <i>spoke</i> last.';

  it('shows the reason beneath a line the model suggested, as plain text', async () => {
    const view = await show((cue) => ({ ...cue, speaker_source: 'local-model', evidence: { ...cue.evidence, reason } }));
    expect(screen.getByText(`Suggested by the local model: ${reason}`)).toBeTruthy();
    expect(view.container.querySelector('i')).toBeNull();
  });

  it('shows none for a line whose entry no longer speaks, or that has no speaker', async () => {
    const silent = await show((cue) => ({ ...cue, speaker_source: 'local-model', evidence: { ...cue.evidence, reason } }), false);
    expect(screen.queryByText(/Suggested by the local model/)).toBeNull();
    silent.unmount();
    await show((cue) => ({ ...cue, speaker_entity_id: null, speaker_source: 'local-model', evidence: { ...cue.evidence, reason } }));
    expect(screen.queryByText(/Suggested by the local model/)).toBeNull();
  });

  it('shows none once the narrator confirmed the line, or for a line the rules attributed', async () => {
    const confirmed = await show((cue) => ({ ...cue, speaker_source: 'local-model', corrected: true, evidence: { ...cue.evidence, reason } }));
    expect(screen.queryByText(/Suggested by the local model/)).toBeNull();
    confirmed.unmount();
    await show((cue) => ({ ...cue, speaker_source: 'tag', evidence: { ...cue.evidence, reason } }));
    expect(screen.queryByText(/Suggested by the local model/)).toBeNull();
  });
});

describe('dialogue-cue-attribution-after-an-undo', () => {
  it('reads the cues again when the journal changes (#4765)', async () => {
    const api = createMockApi();
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });
    const read = vi.spyOn(api, 'guideDialogueCues');
    const hatter = { id: 'mad-hatter', canonical_name: 'The Hatter', category: 'Character', aliases: [] } as unknown as GuideEntity;
    render(
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>
          <DialogueCueAttribution entity={hatter} entities={[hatter]} canSpeak={() => true} notify={vi.fn()} />
        </StudioProvider>
      </ApiProvider>,
    );
    await screen.findByText('Dialogue cues');
    read.mockClear();
    await act(
      async () =>
        void (await journal.act({ label: 'x', touches: [], run: async () => ({ ok: true, value: null }), undo: async () => ({ ok: true, value: null }) })),
    );
    await act(async () => void (await journal.undoLast()));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(2));
  });
});

describe('dialogue-cue-attribution-late-answer', () => {
  it('drops an older read that answers after a newer one, and keeps the list when a re-read fails', async () => {
    const api = createMockApi();
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });
    const [first] = await api.guideDialogueCues();
    const current = { ...first!, speaker_entity_id: 'mad-hatter', corrected: false, quote_text: 'Now' };
    const read = vi.spyOn(api, 'guideDialogueCues').mockResolvedValue([current]);
    const hatter = { id: 'mad-hatter', canonical_name: 'The Hatter', category: 'Character', aliases: [] } as unknown as GuideEntity;
    render(
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>
          <DialogueCueAttribution entity={hatter} entities={[hatter]} canSpeak={() => true} notify={vi.fn()} />
        </StudioProvider>
      </ApiProvider>,
    );
    await screen.findByText('Dialogue cues');
    let answerFirst = () => {};
    read.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = () => resolve([{ ...current, quote_text: 'Stale' }]))));
    const command = { label: 'x', touches: [], run: async () => ({ ok: true as const, value: null }), undo: async () => ({ ok: true as const, value: null }) };
    await act(async () => void (await journal.act(command)));
    await act(async () => void (await journal.undoLast()));
    await act(async () => answerFirst());
    expect(screen.queryByText(/Stale/)).toBeNull();
    read.mockRejectedValue(new Error('offline'));
    await act(async () => void (await journal.act(command)));
    expect(screen.queryByText(/offline/)).toBeNull();
    expect(screen.getByText('Dialogue cues')).toBeTruthy();
  });
});
