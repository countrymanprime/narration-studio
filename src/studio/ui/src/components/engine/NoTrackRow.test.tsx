// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_CHAPTERS } from '../../api/mockFixtures';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { Table, TableBody } from '../primitives/Table';
import { NoTrackRow } from './NoTrackRow';
import { VoiceSetupProvider } from './voiceLayout';
import type { Voice } from './voices';

afterEach(cleanup);

const chapterId = WIRE_CHAPTERS[0].id;
const voice = (name: string, key: string): Voice => ({ guid: `{${name}}`, name, key, narrator: key === '0', notVoice: false, characters: [] });
const VOICES = [voice('Narrator', '0'), voice('Extras', '1')];

function show(props: Partial<Parameters<typeof NoTrackRow>[0]> = {}) {
  const api = createMockApi({}, { voiceFolders: true });
  const given = { notify: vi.fn(), onAdded: vi.fn(), onAssigned: vi.fn() };
  render(
    <ApiProvider api={api}>
      <VoiceSetupProvider projectFolder="C:/Projects/Alice">
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={given.notify}>
          <Table label="Voices">
            <TableBody>
              <NoTrackRow chapterId={chapterId} voices={VOICES} choices={[VOICES[1]]} narrow={false} recording={false} {...given} {...props} />
            </TableBody>
          </Table>
        </ChapterTrackStateProvider>
      </VoiceSetupProvider>
    </ApiProvider>,
  );
  return { api, ...given };
}

const press = async (name: RegExp) => userEvent.click(await screen.findByRole('button', { name }));

describe('the Voices card\'s "No track" row', () => {
  it('adds a track for each missing speaker, puts the voice back and says what was made', async () => {
    const { api, notify, onAdded } = show();
    const add = vi.spyOn(api, 'boothVoiceAdd');
    const back = vi.spyOn(api, 'boothVoiceSet');
    const before = await api.boothVoiceGet(chapterId);
    await press(/^Add .*track/);
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    const names = add.mock.calls.map((call) => call[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('Narrator');
    expect(back).toHaveBeenCalledWith(chapterId, before.trackGuid);
    expect(notify.mock.calls.at(-1)![0]).toMatch(/^Added \d+ tracks? in REAPER: /);
  });

  it('puts every missing speaker on the track chosen', async () => {
    const { api, notify, onAssigned } = show();
    const set = vi.spyOn(api, 'voiceTracksSetCharacters');
    await press(/existing track$/);
    await press(/^Extras$/);
    await waitFor(() => expect(onAssigned).toHaveBeenCalledWith('{Extras}'));
    expect(set.mock.calls[0][0]).toBe('Extras');
    expect(set.mock.calls[0][1].length).toBeGreaterThan(0);
    expect(notify.mock.calls.at(-1)![0]).toMatch(/recorded on Extras now\.$/);
  });

  it('is off with its reason during a take', async () => {
    const { api } = show({ recording: true });
    const add = vi.spyOn(api, 'boothVoiceAdd');
    await press(/^Add .*track/);
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Add .*track/ }).getAttribute('aria-disabled')).toBe('true');
  });
});
