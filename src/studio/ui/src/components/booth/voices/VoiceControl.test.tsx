// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { READING_TRACKS_WHY } from '../../engine/destination';
import type { Voice } from '../../engine/voices';
import type { BoothVoices } from './useBoothVoices';
import { VoiceControl } from './VoiceControl';

afterEach(cleanup);

const voices: Voice[] = [
  { guid: 'n', name: 'Narrator', key: '0', narrator: true, notVoice: false, characters: [] },
  { guid: 'q', name: 'Queen', key: '1', narrator: false, notVoice: false, characters: [{ id: 'queen', name: 'Queen of Hearts', source: 'alias' }] },
  { guid: 'x', name: '   ', key: '2', narrator: false, notVoice: false, characters: [] },
];

const cast = {
  inChapter: [{ id: 'mara', name: 'Mara', lines: 0 }],
  elsewhere: [{ id: 'hatter', name: 'Hatter', lines: 0 }],
};

function Harness({
  onChoose,
  extra = {},
  current = voices[0],
  arm = { state: 'unknown' },
}: {
  onChoose: (voice: Voice) => void;
  extra?: Partial<Parameters<typeof VoiceControl>[0]>;
  current?: Voice;
  arm?: BoothVoices['arm'];
}) {
  const [open, setOpen] = useState(false);
  return <VoiceControl voices={voices} current={current} choosing={false} arm={arm} onChoose={onChoose} open={open} onOpenChange={setOpen} {...extra} />;
}

describe('the voice control', () => {
  it('names the voice and its key, opens the voices, and a pick chooses one and closes the list', async () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} />);
    const trigger = screen.getByRole('button', { name: /^Voice:.*Narrator/ });
    expect(trigger.textContent).toContain('Num 0');
    await userEvent.click(trigger);
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    const rows = within(list).getAllByRole('option');
    expect(rows.map((row) => row.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    // The Narrator's row repeats nothing: no "Narration" beside its name.
    expect(rows[0].textContent).not.toContain('Narration');
    expect(rows[1].textContent).toContain('Queen of Hearts');
    await userEvent.click(rows[1]);
    expect(onChoose).toHaveBeenCalledWith(voices[1]);
    expect(screen.queryByRole('listbox', { name: 'Voices of this chapter' })).toBeNull();
  });

  // #3850: a voice is not named as the one in use when the host's answer was not read; it can still be chosen.
  it('names no voice that was not read, and still lists them', async () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} arm={{ state: 'armed' }} extra={{ unread: true }} />);
    const trigger = screen.getByRole('button', { name: /^Voice:\s*Voice not read$/ });
    expect(trigger.textContent).not.toContain('Narrator');
    await userEvent.click(trigger);
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    const rows = within(list).getAllByRole('option');
    expect(list.querySelector('[data-icon="check"]')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Armed in REAPER' })).toBeNull();
    await userEvent.click(rows[1]);
    expect(onChoose).toHaveBeenCalledWith(voices[1]);
  });

  it('says the voices were not read, not that they are being read, once the link’s read failed', () => {
    render(
      <VoiceControl
        voices={[]}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open={false}
        onOpenChange={vi.fn()}
        folders
        linkKind="unread"
        unread
      />,
    );
    const button = screen.getByRole('button', { name: 'Voices not read' });
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  // #2878: `<bdi>` does not isolate an override, so the voice's name loses it.
  it('draws a track name without its bidi override, on the button and in the list', async () => {
    const odd: Voice = { ...voices[0], name: 'Nar\u202Erator' };
    render(<Harness onChoose={vi.fn()} current={odd} extra={{ voices: [odd] }} />);
    const trigger = screen.getByRole('button', { name: /^Voice:.*Narrator/ });
    await userEvent.click(trigger);
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(list.textContent).not.toContain('\u202E');
  });

  // #3380: a long track or character name is clipped to the list, so each carries its name as a title.
  it('gives each voice row its name as a title', async () => {
    render(<Harness onChoose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:.*Narrator/ }));
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(within(list).getAllByRole('option')[1].querySelector('[title="Queen"]')).toBeTruthy();
  });

  it('draws the key as a plain number, with no keycap, and a screen reader still hears "Num"', () => {
    render(<Harness onChoose={vi.fn()} current={voices[1]} />);
    const trigger = screen.getByRole('button', { name: /^Voice:/ });
    expect(trigger.querySelector('kbd')).toBeNull();
    // The name reads as words: "Voice: Num 1, Queen".
    expect(trigger.getAttribute('aria-label') ?? trigger.textContent).toMatch(/^Voice: Num 1, /);
    expect(trigger.querySelector('.font-mono')?.textContent).toBe('Num 1, ');
  });

  it('the search finds a voice by its key, its track or a character it records, and Enter picks it', async () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    const box = await screen.findByRole('combobox', { name: 'Search voices' });
    await userEvent.type(box, 'hearts');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    await userEvent.clear(box);
    await userEvent.type(box, '1{Enter}');
    expect(onChoose).toHaveBeenCalledWith(voices[1]);
  });

  // Enter picks (#4339); Shift+Enter picks too, as the list takes it as it takes Enter.
  it('Shift+Enter picks the highlighted match too', async () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    const box = await screen.findByRole('combobox', { name: 'Search voices' });
    await userEvent.type(box, '1{Shift>}{Enter}{/Shift}');
    expect(onChoose).toHaveBeenCalledWith(voices[1]);
  });

  it('a track with a blank name is listed as an unnamed track, not a blank row', async () => {
    render(<Harness onChoose={vi.fn()} current={voices[2]} />);
    expect(screen.getByRole('button', { name: /^Voice:.*Unnamed track/ })).toBeTruthy();
  });

  it("shows REAPER's arm state: a dot when the voice is armed, a warning when several tracks are", () => {
    render(<Harness onChoose={vi.fn()} arm={{ state: 'armed' }} />);
    expect(screen.getByRole('button', { name: /Armed in REAPER/ })).toBeTruthy();
    cleanup();
    render(<Harness onChoose={vi.fn()} arm={{ state: 'not_armed' }} />);
    expect(screen.queryByRole('img', { name: 'Armed in REAPER' })).toBeNull();
    cleanup();
    render(<Harness onChoose={vi.fn()} arm={{ state: 'several', count: 2 }} />);
    expect(screen.getByRole('button', { name: /2 tracks armed in REAPER · Record arms only this one/ })).toBeTruthy();
  });

  it('draws nothing for a chapter with no voices', () => {
    const { container } = render(
      <VoiceControl voices={[]} current={undefined} choosing={false} arm={{ state: 'unknown' }} onChoose={vi.fn()} open={false} onOpenChange={vi.fn()} />,
    );
    expect(container.textContent).toBe('');
  });

  it('a search finds a character by a nickname', async () => {
    render(
      <Harness onChoose={vi.fn()} extra={{ cast: { inChapter: [{ id: 'hatter', name: 'Hatter', lines: 1, aliases: ['Mad Hatter'] }], elsewhere: [] } }} />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Voice:.*Narrator/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: 'Search voices' }), 'mad');
    expect(screen.getByRole('option', { name: /Hatter/ })).toBeTruthy();
  });

  // #4228: in a Voice folders project the dropdown is there in every link state, with the reason and the next step.
  describe.each(['none', 'track', 'empty', 'marked', 'unknown'] as const)('a Voice folders chapter whose link is %s', (linkKind) => {
    function NoVoices({ onCreate }: { onCreate?: () => void }) {
      const [open, setOpen] = useState(false);
      return (
        <VoiceControl
          voices={[]}
          current={undefined}
          choosing={false}
          arm={{ state: 'unknown' }}
          onChoose={vi.fn()}
          open={open}
          onOpenChange={setOpen}
          folders
          linkKind={linkKind}
          cast={{ inChapter: [{ id: 'mara', name: 'Mara', lines: 3 }], elsewhere: [] }}
          onCreateTracks={onCreate}
        />
      );
    }

    it('still draws the dropdown, says why there is no voice and offers the next step', async () => {
      const onCreate = vi.fn();
      render(<NoVoices onCreate={onCreate} />);
      await userEvent.click(screen.getByRole('button', { name: /No voice tracks/ }));
      const action = await screen.findByRole('button', { name: /^Create tracks$|^Link or create a folder$/ });
      expect(screen.getAllByText(/\S/, { selector: 'p' })[0]?.textContent?.length).toBeGreaterThan(10);
      // The prompt says who the tracks are for beside the button, and no reason sends the narrator to REAPER or the audio engine panel.
      const body = document.body.textContent ?? '';
      if (linkKind === 'empty' || linkKind === 'marked') expect(body).toContain('Adds a Narrator track and 1 track for Mara.');
      if (linkKind !== 'unknown') expect(body).not.toMatch(/in REAPER|audio engine panel/);
      await userEvent.click(action);
      expect(onCreate).toHaveBeenCalledTimes(1);
    });
  });

  // #4303: while the tracks are being read nothing is missing yet, so the control is the busy button with the Engine panel's word, not the "No voice tracks" warning.
  it('says the tracks are being read, with no warning and no list, while the link is unread', async () => {
    const onCreate = vi.fn();
    render(
      <VoiceControl
        voices={[]}
        current={undefined}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open={false}
        onOpenChange={vi.fn()}
        folders
        linkKind="unread"
        onCreateTracks={onCreate}
      />,
    );
    const button = screen.getByRole('button', { name: /Reading tracks/ });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText('No voice tracks')).toBeNull();
    expect(button.innerHTML).not.toContain('warn-text');
    // No caret: there is no list to open while the tracks are read, so the only drawing is the busy spinner.
    expect(button.querySelectorAll('svg')).toHaveLength(1);
    // Its reason is reachable, and says nothing of trying again.
    await userEvent.hover(button);
    expect(await screen.findByText(READING_TRACKS_WHY, {}, { timeout: 3000 })).toBeTruthy();
    expect(READING_TRACKS_WHY).not.toMatch(/try again/i);
    await userEvent.click(button);
    expect(screen.queryByRole('button', { name: /Create tracks|Link or create a folder/ })).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('a project that is not Voice folders draws nothing when the chapter has no voice', () => {
    const { container } = render(
      <VoiceControl
        voices={[]}
        current={undefined}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open={false}
        onOpenChange={vi.fn()}
        linkKind="none"
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('offers one press that creates the tracks of two or more characters with no track', async () => {
    const onCreate = vi.fn();
    render(
      <Harness
        onChoose={vi.fn()}
        extra={{
          folders: true,
          onCreateTracks: onCreate,
          cast: {
            inChapter: [
              { id: 'mara', name: 'Mara', lines: 2 },
              { id: 'nia', name: 'Nia', lines: 1 },
            ],
            elsewhere: [],
          },
        }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Voice:.*Narrator/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Create tracks for Mara and Nia/ }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("with one character missing a track the only way to make it is that character's own row, not a second create row", async () => {
    render(
      <Harness
        onChoose={vi.fn()}
        extra={{ folders: true, onCreateTracks: vi.fn(), cast: { inChapter: [{ id: 'mara', name: 'Mara', lines: 2 }], elsewhere: [] } }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Voice:.*Narrator/ }));
    await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(screen.queryByRole('option', { name: /Create (a track|tracks) for/ })).toBeNull();
    expect(screen.getByRole('option', { name: /Mara/ })).toBeTruthy();
  });

  it('offers nothing to create when every chapter character has a track', async () => {
    render(
      <Harness
        onChoose={vi.fn()}
        extra={{ folders: true, onCreateTracks: vi.fn(), cast: { inChapter: [{ id: 'queen', name: 'Queen of Hearts', lines: 2, key: '1' }], elsewhere: [] } }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Voice:.*Narrator/ }));
    await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(screen.queryByRole('option', { name: /Create tracks for/ })).toBeNull();
  });

  describe('characters with no track (phase 5), in the one list of characters', () => {
    const king = { id: 'king', name: 'King of Hearts', lines: 12 };
    const knave = { id: 'knave', name: 'Knave of Hearts', lines: 1 };

    function NoTrack(props: Partial<Parameters<typeof VoiceControl>[0]>) {
      const [open, setOpen] = useState(false);
      return (
        <VoiceControl
          voices={voices}
          current={voices[0]}
          choosing={false}
          arm={{ state: 'armed' }}
          onChoose={vi.fn()}
          open={open}
          onOpenChange={setOpen}
          cast={{ inChapter: [king, knave], elsewhere: [] }}
          {...props}
        />
      );
    }

    it('lists them under "In this chapter" after the tracks, with their lines; a pick hands the character on and closes the list', async () => {
      const onPickCharacter = vi.fn();
      render(<NoTrack onPickCharacter={onPickCharacter} />);
      await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
      const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
      expect(list.textContent).toMatch(/Tracks.*Narrator.*In this chapter.*King of Hearts.*12 lines.*Knave of Hearts.*1 line/);
      await userEvent.click(within(list).getAllByRole('option')[3]);
      expect(onPickCharacter).toHaveBeenCalledWith(king);
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('the search finds them by name, and Enter on one hands it on', async () => {
      const onPickCharacter = vi.fn();
      render(<NoTrack onPickCharacter={onPickCharacter} />);
      await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
      await userEvent.type(screen.getByRole('combobox', { name: 'Search voices' }), 'knave{Enter}');
      expect(onPickCharacter).toHaveBeenCalledWith(knave);
    });

    it('during a take a stand-in reads "King → Narrator" as a warning, with no other answers offered yet', () => {
      render(<NoTrack standIn={king} recording onAddFor={vi.fn()} onUseFor={vi.fn()} />);
      const trigger = screen.getByRole('button', { name: /^Voice:.*King of Hearts.*has no track, recording on.*Narrator/ });
      expect(trigger.getAttribute('title')).toBe('King of Hearts has no track · recording on Narrator (Num 0)');
      expect(screen.queryByRole('button', { name: 'Add a track for King of Hearts' })).toBeNull();
    });

    it('after the take the control offers a track of its own or one the chapter has', async () => {
      const onAddFor = vi.fn();
      const onUseFor = vi.fn();
      render(<NoTrack standIn={king} onAddFor={onAddFor} onUseFor={onUseFor} />);
      expect(screen.getByRole('button', { name: /^Voice:/ }).getAttribute('title')).toBe('King of Hearts has no track · armed on Narrator (Num 0)');
      await userEvent.click(screen.getByRole('button', { name: 'Add a track for King of Hearts' }));
      await userEvent.click(screen.getByRole('button', { name: 'Record King of Hearts on an existing track' }));
      expect(onAddFor).toHaveBeenCalledWith(king);
      expect(onUseFor).toHaveBeenCalledWith(king);
    });

    it('a stand-in shows only while the Narrator voice records: another voice chosen draws the plain control', () => {
      render(<NoTrack standIn={king} current={voices[1]} />);
      expect(screen.getByRole('button', { name: /^Voice:/ }).textContent).not.toContain('King of Hearts');
      expect(screen.queryByRole('button', { name: 'Add a track for King of Hearts' })).toBeNull();
    });
  });

  // #3970
  it('a search reaches the chapter characters first, then every character of the story, and a pick asks who records them', async () => {
    const onPickCharacter = vi.fn();
    render(<Harness onChoose={vi.fn()} extra={{ cast, onPickCharacter }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    const box = await screen.findByRole('combobox', { name: 'Search voices' });
    await userEvent.type(box, 'a');
    const list = screen.getByRole('listbox', { name: 'Voices of this chapter' });
    const labels = within(list)
      .getAllByRole('option')
      .map((row) => row.textContent);
    expect(labels.findIndex((text) => text?.includes('Mara'))).toBeLessThan(labels.findIndex((text) => text?.includes('Hatter')));
    await userEvent.click(within(list).getByRole('option', { name: /Hatter/ }));
    expect(onPickCharacter).toHaveBeenCalledWith(cast.elsewhere[0]);
  });

  it('a search that matches nothing offers to add a track, with no number to type', async () => {
    const onAddLane = vi.fn();
    render(<Harness onChoose={vi.fn()} extra={{ cast, onAddLane }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: 'Search voices' }), 'zzz');
    await userEvent.click(within(screen.getByRole('listbox', { name: 'Voices of this chapter' })).getByRole('option', { name: /Add a track/ }));
    expect(onAddLane).toHaveBeenCalledWith('zzz');
    expect(screen.queryByRole('listbox', { name: 'Voices of this chapter' })).toBeNull();
  });

  it('a character a track already records is chosen by that track', async () => {
    const onChoose = vi.fn();
    const onPickCharacter = vi.fn();
    const withQueen = { inChapter: [{ id: 'queen', name: 'Queen of Hearts', lines: 2, key: '1' }], elsewhere: [] };
    render(<Harness onChoose={onChoose} extra={{ cast: withQueen, onPickCharacter }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: 'Search voices' }), 'hearts');
    const rows = within(screen.getByRole('listbox', { name: 'Voices of this chapter' })).getAllByRole('option');
    await userEvent.click(rows[rows.length - 1]);
    expect(onChoose).toHaveBeenCalledWith(voices[1]);
    expect(onPickCharacter).not.toHaveBeenCalled();
  });

  // The owner's answer on #3970: every character can speak, so the list holds all of them, the chapter's first, then the rest, with nothing typed.
  it('with nothing typed, lists every character: those in the chapter first, then the rest of the story, one list (#3970)', async () => {
    render(<Harness onChoose={vi.fn()} extra={{ cast }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Voice:/ }));
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(list.textContent).toMatch(/Tracks.*In this chapter.*Mara.*Everyone else.*Hatter/);
    await userEvent.type(screen.getByRole('combobox', { name: 'Search voices' }), 'hat');
    expect(list.textContent).toMatch(/Everyone else.*Hatter/);
    expect(list.textContent).not.toContain('Mara');
  });

  it('a voice past nine is listed as Shift and its digit, which a screen reader hears as Shift + Num N (#3989)', async () => {
    const eleventh: Voice = { guid: 'e', name: 'Dormouse', key: '', shift: '1', narrator: false, notVoice: false, characters: [] };
    render(
      <VoiceControl
        voices={[...voices, eleventh]}
        current={voices[0]}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(within(list).getByRole('option', { name: /Dormouse/ }).textContent).toContain('Shift 1');
    // The accessible name says the chord once ("Shift + Num 1"), not the visible digit after it.

    expect(within(list).getByRole('option', { name: /Shift \+ Num 1/ })).toBeTruthy();
    expect(within(list).queryByRole('option', { name: /Shift 1/ })).toBeNull();
  });

  it('a 20th voice says it has no key, and the control names the Shift key of the current voice past nine (#3989)', async () => {
    const eleventh: Voice = { guid: 'e', name: 'Dormouse', key: '', shift: '1', narrator: false, notVoice: false, characters: [] };
    const twentieth: Voice = { guid: 't', name: 'Twentieth', key: '', narrator: false, notVoice: false, characters: [] };
    render(
      <VoiceControl
        voices={[...voices, eleventh, twentieth]}
        current={eleventh}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(within(list).getByRole('option', { name: /Twentieth/ }).textContent).toContain('No key');
    cleanup();
    render(
      <VoiceControl
        voices={[...voices, eleventh]}
        current={eleventh}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={vi.fn()}
        open={false}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /^Voice:\s*Shift \+ Num 1/ })).toBeTruthy();
  });

  it('a second Enter while the list is still closing does not pick again, and a character with a blank name is no row (qa-breaker, #3970)', async () => {
    const onChoose = vi.fn();
    const queen = { id: 'queen', name: 'Queen of Hearts', lines: 2, key: '1' };
    const blank = { id: 'blank', name: '   ', lines: 0 };
    const hidden = { id: 'hidden', name: '\u200b\u2800', lines: 0 };
    // `onOpenChange` does nothing, so the list stays on screen as it does for the moment a closing list is still drawn.
    render(
      <VoiceControl
        voices={voices}
        current={voices[0]}
        choosing={false}
        arm={{ state: 'unknown' }}
        onChoose={onChoose}
        open
        onOpenChange={vi.fn()}
        cast={{ inChapter: [queen], elsewhere: [blank, hidden] }}
      />,
    );
    const list = await screen.findByRole('listbox', { name: 'Voices of this chapter' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((row) => row.textContent),
    ).toHaveLength(voices.length + 1);
    await userEvent.type(screen.getByRole('combobox', { name: 'Search voices' }), 'queen{ArrowDown}{Enter}{Enter}');
    expect(onChoose).toHaveBeenCalledTimes(1);
  });
});
