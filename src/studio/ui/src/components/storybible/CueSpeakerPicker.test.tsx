// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_ENTITIES } from '../../api/mockFixtures';
import { UNKNOWN_SPEAKER } from '../../studio/commands/attributeCue';
import { GUIDE_TYPES } from '../script/page/reader/readerFixtures';
import type { GuideDialogueCue } from '../../types';
import { CueSpeakerPicker } from './CueSpeakerPicker';

const alice = WIRE_ENTITIES.find((row) => row.id === 'alice')!;
const namesake = { ...alice, id: 'alice-2' };
const cue: GuideDialogueCue = {
  id: 'cue-2',
  chapterId: 'chapter-6',
  paragraphId: 'p-24',
  quote_start: 0,
  quote_end: 15,
  quote_text: 'Have some wine.',
  speaker_entity_id: null,
  speaker_source: 'unknown',
  evidence: { chapterId: 'chapter-6', paragraphId: 'p-24', excerpt: 'Have some wine.', tag: '' },
  corrected: false,
};

afterEach(cleanup);

// Two entries can hold one name (#4258): the list shows it once, and it stands for the entry already on the line or the page.
describe('CueSpeakerPicker, two entries of one name', () => {
  it.each(['alice', 'alice-2'])('lists the name once and picks %s on that entry’s page', async (own) => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(
      <ApiProvider api={createMockApi()}>
        <CueSpeakerPicker
          cue={cue}
          value={UNKNOWN_SPEAKER}
          held={false}
          entities={[alice, namesake]}
          types={GUIDE_TYPES}
          cues={[cue]}
          own={own}
          busy={false}
          onPick={onPick}
        />
      </ApiProvider>,
    );
    await user.click(screen.getByRole('button', { name: /^Speaker for/ }));
    const rows = within(await screen.findByRole('listbox', { name: 'Speakers' })).getAllByRole('option', { name: /^Alice/ });
    expect(rows).toHaveLength(1);
    await user.click(rows[0]!);
    expect(onPick).toHaveBeenCalledWith(own);
  });
});

describe('CueSpeakerPicker, typing a nickname', () => {
  it('finds the character by another of its names', async () => {
    const hatter = WIRE_ENTITIES.find((row) => row.id === 'mad-hatter')!;
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(
      <ApiProvider api={createMockApi()}>
        <CueSpeakerPicker
          cue={cue}
          value={UNKNOWN_SPEAKER}
          held={false}
          entities={[alice, { ...hatter, canonical_name: 'Hatter', aliases: [{ ...hatter.aliases[0]!, text: 'Milliner' }] }]}
          types={GUIDE_TYPES}
          cues={[cue]}
          own="alice"
          busy={false}
          onPick={onPick}
        />
      </ApiProvider>,
    );
    await user.click(screen.getByRole('button', { name: /^Speaker for/ }));
    await user.type(screen.getByRole('combobox', { name: 'Search speakers' }), 'milli{Enter}');
    expect(onPick).toHaveBeenCalledWith('mad-hatter');
  });
});

// An editor lists lines from many chapters: only the chapter of the list the narrator goes to is read.
describe('CueSpeakerPicker, reading chapter text', () => {
  it('reads nothing as the editor opens, and one chapter for the list opened', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'manuscriptParagraphs');
    const user = userEvent.setup();
    render(
      <ApiProvider api={api}>
        {['chapter-1', 'chapter-2', 'chapter-6'].map((chapterId, i) => (
          <CueSpeakerPicker
            key={chapterId}
            cue={{ ...cue, id: chapterId, chapterId, quote_text: `Line ${i + 1}` }}
            value={UNKNOWN_SPEAKER}
            held={false}
            entities={[alice]}
            types={GUIDE_TYPES}
            cues={[]}
            own="alice"
            busy={false}
            onPick={vi.fn()}
          />
        ))}
      </ApiProvider>,
    );
    expect(read).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Speaker for “Line 2”/ }));
    await screen.findByRole('listbox', { name: 'Speakers' });
    expect(read.mock.calls).toEqual([['chapter-2']]);
  });
});
