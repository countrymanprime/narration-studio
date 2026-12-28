import { searchOrder } from '../../../nameSearch.selectors';
import { NARRATION_PICK } from '../../../api/contracts/storyBible';
import { UNKNOWN_SPEAKER as UNKNOWN_CUE } from '../../../studio/commands/attributeCue';
import { NARRATION_SPEAKER } from '../samples/boothSamples';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { IconButton } from '../../primitives/IconButton';
import { Icon } from '../../primitives/Icon';
import { type ListboxOption } from '../../primitives/Listbox';
import { SearchList } from '../../primitives/SearchList';
import { useBoothSamplesContext } from '../samples/BoothSamplesContext';
import { hasVisibleText } from '../../../visibleText';
import { EVERYONE_ELSE, IN_CHAPTER } from '../voices/whoIsIn';
import { plural, pluralWord, formatCount } from '../../../plural';

/** What was chosen: a character by name, or one of the two that are no character, kept apart from a character of the same name. */
export type SpeakerChoice = string | { none: 'narration' | 'unknown' };

/** What `guideCorrectCue` takes for a choice that is no character. */
export const cueValueOf = (choice: { none: 'narration' | 'unknown' }): string => (choice.none === 'narration' ? NARRATION_PICK : UNKNOWN_CUE);

const NO_CHARACTER = 'No character';
/** The two that are no character, with the other words each is found by. */
const NONE_ROWS = [
  { none: 'narration', label: 'Narration', found: ['narrator'] },
  { none: 'unknown', label: 'Unknown', found: ['?'] },
] as const;

/**
 * Who says a phrase: the one speaker list of the Booth's chip and the Script page's chip, a search box over the story's characters (the chapter's first, under
 * In this chapter, then Everyone else), "Confirm “X”" first for a suggestion, and the voice samples where the page has them. The caller opens it in a popover
 * and learns the choice through `onPick`; under No character come Narration and Unknown (#4257).
 */
export function SpeakerPickList({
  id,
  speakers,
  speaker,
  confirmed,
  unknown,
  narration = false,
  inChapter,
  reason,
  aliases,
  onPick,
}: {
  id: string;
  /** Who can speak the phrase, narrator excluded, in the order they are listed (`castOf`, chapter first). */
  speakers: readonly string[];
  /** The phrase's speaker now, a suggestion until `confirmed`; `unknown` for no one. */
  speaker: string;
  confirmed: boolean;
  unknown: boolean;
  /** The phrase was set to narration. */
  narration?: boolean;
  /** The names of this chapter's characters, which head the list; absent, the list is not grouped. */
  inChapter?: ReadonlySet<string>;
  /** Why a local model suggested `speaker`, under the confirm row. */
  reason?: string;
  /** Other names of a listed character, found by typing (a nickname), never listed as rows of their own. */
  aliases?: ReadonlyMap<string, readonly string[]>;
  onPick: (choice: SpeakerChoice) => void;
}) {
  const [query, setQuery] = useState('');
  const samples = useBoothSamplesContext();
  const options = useMemo<ListboxOption[]>(() => {
    const needle = query.trim().toLowerCase();
    const matches = searchOrder(
      speakers.filter(hasVisibleText),
      needle,
      (name) => name,
      (name) => aliases?.get(name) ?? [],
    );
    // The chapter's characters come first, under their own heading, then everyone else: the voice list's two groups, whenever the page knows who is in the chapter.
    const grouped = inChapter !== undefined;
    const ordered = grouped ? [...matches.filter((name) => inChapter.has(name)), ...matches.filter((name) => !inChapter.has(name))] : matches;
    const rowOf = (name: string): ListboxOption => {
      if (!samples?.loaded) return { id: `pick:${name}`, label: name };
      const mine = samples.samplesOf(name);
      const primary = samples.primaryOf(name);
      // A row with no sample keeps the play button's room, so "no sample" ends where "1 sample" does (alignment audit XBO-8).
      if (mine.length === 0 || !primary)
        return {
          id: `pick:${name}`,
          label: name,
          trailing: <ListSeparated>no sample</ListSeparated>,
          action: <span className="block size-[var(--button-height-sm)]" />,
        };
      const playing = samples.statusOf(primary.id) !== 'idle';
      return {
        id: `pick:${name}`,
        label: name,
        trailing: <ListSeparated>{plural(mine.length, 'sample')}</ListSeparated>,
        hint: `Has ${formatCount(mine.length)} voice ${pluralWord(mine.length, 'sample')}. Press Control Enter to hear the primary one.`,
        action: (
          <IconButton
            size="sm"
            tabIndex={-1}
            label={playing ? `Stop voice sample for ${name}` : `Play primary voice sample for ${name}`}
            aria-pressed={playing}
            disabledReason={playing ? undefined : samples.refusal}
            // Dimmed, not mute: a press says why, as the play does (#4511).
            onGatedPress={() => samples.play(primary, name)}
            onClick={() => (playing ? samples.stop() : samples.play(primary, name))}
          >
            <Icon name={playing ? 'stop' : 'play'} />
          </IconButton>
        ),
      };
    };
    const found = ordered.map<ListboxOption>((name) => ({
      ...rowOf(name),
      ...(grouped ? { group: inChapter.has(name) ? IN_CHAPTER : EVERYONE_ELSE } : {}),
    }));
    const suggested = !confirmed && !unknown && !narration;
    const confirm: ListboxOption[] =
      suggested && !needle
        ? [
            {
              id: `confirm:${speaker}`,
              label: `Confirm “${speaker}”`,
              // Three lines at most, so the speakers below stay in view; the whole sentence is in the tooltip.
              description: reason ? (
                <span className="line-clamp-3" title={reason}>
                  {reason}
                </span>
              ) : undefined,
            },
          ]
        : [];
    // Narration keeps its samples as a character does; Unknown has none, and keeps only their room.
    const noneRow = (none: 'narration' | 'unknown', label: string): ListboxOption => {
      if (!samples?.loaded) return { id: `none:${none}`, label };
      if (none === 'unknown') return { id: `none:${none}`, label, action: <span className="block size-[var(--button-height-sm)]" /> };
      return { ...rowOf(NARRATION_SPEAKER), id: `none:${none}`, label };
    };
    // Turning a wrong suggestion back into narration is the common case, so it also stands right under Confirm.
    const shortcut = confirm.length ? [noneRow('narration', 'Narration')] : [];
    const none = NONE_ROWS.filter(
      (row) => !(shortcut.length && row.none === 'narration') && (!needle || [row.label, ...row.found].some((word) => word.toLowerCase().includes(needle))),
    ).map((row) => ({ ...noneRow(row.none, row.label), group: NO_CHARACTER }));
    return [...confirm, ...shortcut, ...found, ...none];
  }, [query, speakers, confirmed, unknown, narration, speaker, samples, inChapter, reason, aliases]);

  const pick = (picked: string) => {
    const value = picked.slice(picked.indexOf(':') + 1);
    onPick(picked.startsWith('none:') ? { none: value as 'narration' | 'unknown' } : value);
    setQuery('');
  };

  // The search box drives the list (SearchList): the arrow keys move the highlighted row and Enter chooses it. Control Enter hears the
  // highlighted speaker's primary sample without choosing, and Escape stops a sample that is playing (the popover closes on the same key).
  const onKey = (event: KeyboardEvent<HTMLInputElement>, active: ListboxOption | undefined) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      const value = active ? active.id.slice(active.id.indexOf(':') + 1) : '';
      const speakerName = active?.id.startsWith('none:') ? (value === 'narration' ? NARRATION_SPEAKER : '') : value;
      if (speakerName && samples?.primaryOf(speakerName)) samples.playPrimary(speakerName);
      return true;
    }
    if (event.key === 'Escape' && samples?.activeId) samples.stop();
    return false;
  };

  // The popup is a React child of the reading text, so its wheel would bubble through React to the text and scroll the book away from under the open list.
  return (
    <div className="min-w-60" onWheel={(event) => event.stopPropagation()}>
      <SearchList
        id={id}
        label="Speakers"
        searchLabel="Search speakers"
        query={query}
        onQueryChange={setQuery}
        options={options}
        selectedId={narration ? 'none:narration' : unknown ? 'none:unknown' : confirmed ? `pick:${speaker}` : undefined}
        onPick={pick}
        onKey={onKey}
        empty="No one matches."
      />
    </div>
  );
}

/** A row's trailing note, said after the name with a pause ("Hatter, no sample"): the comma is for a screen reader, the eye has the gap. */
function ListSeparated({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="sr-only">, </span>
      {children}
    </>
  );
}
