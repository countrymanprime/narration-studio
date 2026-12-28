// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { WIRE_ENTITIES } from '../../api/mockFixtures';
import { GuideDetail } from './GuideDetail';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderDetail(entity: (typeof WIRE_ENTITIES)[number], api = createMockApi()) {
  render(
    <ApiProvider api={api}>
      <GuideDetail entity={entity} entities={WIRE_ENTITIES} reload={vi.fn().mockResolvedValue(undefined)} notify={vi.fn()} goToManuscript={vi.fn()} />
    </ApiProvider>,
  );
  return api;
}

/** A reference clip's name also appears as an <option> in the "approve a region" picker, so a plain text query
 * matches both; this finds the one inside the reference row (an <li>). */
async function findReferenceRow(name: string): Promise<HTMLElement> {
  const row = await waitFor(() => {
    const match = screen.getAllByText(name).find((el) => el.closest('li'));
    if (!match) throw new Error(`no reference row for ${name}`);
    return match.closest('li') as HTMLElement;
  });
  return row;
}

describe('Story Bible character detail: voice references', () => {
  it('lists a character entry’s own approved reference clips, not another character’s', async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice');
    if (!alice) throw new Error('fixture must include alice');
    renderDetail(alice);
    expect(await screen.findByText('Reference clips')).toBeTruthy();
    expect(await findReferenceRow('Alice ref A')).toBeTruthy();
    expect(screen.queryByText('Hatter ref (moved)')).toBeNull();
  });

  it('a place entry (not a Character) shows neither reference clips nor dialogue cues', async () => {
    const place = WIRE_ENTITIES.find((row) => row.category === 'Place');
    if (!place) throw new Error('fixture must include a place');
    renderDetail(place);
    await waitFor(() => expect(screen.getByRole('heading', { name: place.canonical_name })).toBeTruthy());
    expect(screen.queryByText('Reference clips')).toBeNull();
  });

  it('approving a region as a reference adds it to the list', async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice');
    if (!alice) throw new Error('fixture must include alice');
    const user = userEvent.setup();
    renderDetail(alice);
    await findReferenceRow('Alice ref A');
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const regionSelect = await screen.findByRole('combobox', { name: 'Approve a region for Alice' });
    await user.selectOptions(regionSelect, 'March Hare ref A');
    await user.click(screen.getByRole('button', { name: 'Approve as reference' }));
    expect(await findReferenceRow('March Hare ref A')).toBeTruthy();
  });

  it('a note typed while Approve is running is kept, and only what was sent is cleared (#3457)', async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice');
    if (!alice) throw new Error('fixture must include alice');
    const api = createMockApi();
    let release: () => void = () => {};
    const real = api.characterApprove.bind(api);
    vi.spyOn(api, 'characterApprove').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return real(...args);
    });
    const user = userEvent.setup();
    renderDetail(alice, api);
    await findReferenceRow('Alice ref A');
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Approve a region for Alice' }), 'March Hare ref A');
    const note = screen.getByRole('textbox', { name: 'Note (optional)' }) as HTMLInputElement;
    await user.type(note, 'anchor take');
    await user.click(screen.getByRole('button', { name: 'Approve as reference' }));
    await user.type(note, ' plus more');
    release();
    expect(await findReferenceRow('March Hare ref A')).toBeTruthy();
    await waitFor(() => expect(note.value).toBe(' plus more'));
  });

  it('revoking a reference removes it from the list', async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice');
    if (!alice) throw new Error('fixture must include alice');
    const user = userEvent.setup();
    renderDetail(alice);
    const row = await findReferenceRow('Alice ref A');
    expect(within(row).queryByRole('button', { name: 'Revoke' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    await user.click(within(row).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(screen.queryAllByText('Alice ref A').some((el) => el.closest('li'))).toBe(false));
  });

  it('a reference whose region changed since approval shows a warning badge', async () => {
    const hatter = WIRE_ENTITIES.find((row) => row.id === 'mad-hatter');
    if (!hatter) throw new Error('fixture must include mad-hatter');
    renderDetail(hatter);
    await screen.findByText('Hatter ref (moved)');
    expect(screen.getByText('Changed since approval')).toBeTruthy();
  });
});

/** Opens the cue's speaker list and chooses a row of it. */
async function pickSpeaker(user: ReturnType<typeof userEvent.setup>, row: RegExp) {
  await user.click(screen.getByRole('button', { name: /^Speaker for “Have some wine\.”/ }));
  await user.click(within(await screen.findByRole('listbox', { name: 'Speakers' })).getByRole('option', { name: row }));
}

describe('Story Bible character detail: dialogue cue attribution', () => {
  it('shows an unknown cue and lets the narrator attribute it', async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice');
    if (!alice) throw new Error('fixture must include alice');
    const user = userEvent.setup();
    const api = renderDetail(alice);
    expect(await screen.findByText('“Have some wine.”')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    await pickSpeaker(user, /^Alice/);
    // Held in the edit until Save (#3447).
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')?.speaker_entity_id).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(async () => expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')?.speaker_entity_id).toBe('alice'));
  });

  it('shows a cue already attributed to this character with its excerpt', async () => {
    const hatter = WIRE_ENTITIES.find((row) => row.id === 'mad-hatter');
    if (!hatter) throw new Error('fixture must include mad-hatter');
    renderDetail(hatter);
    expect(await screen.findByText('“Oh dear!”')).toBeTruthy();
  });
});

// The one speaker list of the Booth and Script (#4258): search, the two that are no character, and a suggestion can be confirmed.
describe('Story Bible cue speaker list', () => {
  const open = async () => {
    const alice = WIRE_ENTITIES.find((row) => row.id === 'alice')!;
    const user = userEvent.setup();
    const api = renderDetail(alice);
    await screen.findByText('“Have some wine.”');
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    await user.click(screen.getByRole('button', { name: /^Speaker for “Have some wine\.”: Unknown/ }));
    return { user, api };
  };

  it('finds a speaker by typing, and holds Narration until Save', async () => {
    const { user, api } = await open();
    await user.type(screen.getByRole('combobox', { name: 'Search speakers' }), 'narr');
    expect(within(screen.getByRole('listbox', { name: 'Speakers' })).getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: /^Speaker for “Have some wine\.”: Narration/ })).toBeTruthy();
    expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')?.speaker_source).toBe('unknown');
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(async () => expect((await api.guideDialogueCues()).find((cue) => cue.id === 'cue-2')?.speaker_source).toBe('narration'));
  });
});

// Confirming a suggested speaker is a change the entry's Save writes, and until then the line says so (#4258).
describe('Story Bible cue speaker, confirming a suggestion', () => {
  const confirm = async () => {
    const hatter = WIRE_ENTITIES.find((row) => row.id === 'mad-hatter')!;
    const user = userEvent.setup();
    const api = renderDetail(hatter);
    await screen.findByText('“Oh dear!”');
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    const trigger = () => screen.getByRole('button', { name: /^Speaker for “Oh dear!”/ });
    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: /^Confirm/ }));
    expect(screen.getByText('Not saved yet')).toBeTruthy();
    const corrected = async () => (await api.guideDialogueCues()).find((cue) => cue.id === 'cue-1')?.corrected;
    return { user, trigger, corrected };
  };

  it('writes it on Save, and offers no second Confirm while it is held', async () => {
    const { user, trigger, corrected } = await confirm();
    await user.click(trigger());
    await screen.findByRole('listbox', { name: 'Speakers' });
    expect(screen.queryByRole('option', { name: /^Confirm/ })).toBeNull();
    await user.keyboard('{Escape}');
    expect(await corrected()).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(async () => expect(await corrected()).toBe(true));
  });

  it('drops it on Cancel', async () => {
    const { user, corrected } = await confirm();
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByText('Not saved yet')).toBeNull();
    expect(await corrected()).toBe(false);
  });
});

describe('Story Bible entry: cue speakers saved with the entry (#3447)', () => {
  const alice = WIRE_ENTITIES.find((row) => row.id === 'alice')!;
  const pickAlice = async (user: ReturnType<typeof userEvent.setup>) => {
    await screen.findByText('“Have some wine.”');
    await user.click(screen.getByRole('button', { name: 'Edit this entry' }));
    await pickSpeaker(user, /^Alice/);
  };

  it('closes the editor after Save of a cue alone', async () => {
    const user = userEvent.setup();
    renderDetail(alice);
    await pickAlice(user);
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes to this entry' })).toBeNull());
  });

  it('keeps the editor with only the unwritten cue to send again when a cue fails', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const correct = vi.spyOn(api, 'guideCorrectCue').mockRejectedValueOnce(new Error('The file is in use.'));
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <GuideDetail entity={alice} entities={WIRE_ENTITIES} reload={vi.fn().mockResolvedValue(undefined)} notify={notify} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await pickAlice(user);
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^The entry was saved, but a cue’s speaker was not: /), 'error'));
    await user.click(screen.getByRole('button', { name: 'Save changes to this entry' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes to this entry' })).toBeNull());
    expect(correct).toHaveBeenCalledTimes(2);
  });
});
