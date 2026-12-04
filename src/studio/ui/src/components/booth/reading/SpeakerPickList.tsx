import { searchOrder } from '../../../nameSearch.selectors';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { IconButton } from '../../primitives/IconButton';
import { Icon } from '../../primitives/Icon';
import { type ListboxOption } from '../../primitives/Listbox';
import { SearchList } from '../../primitives/SearchList';
import { useBoothSamplesContext } from '../samples/BoothSamplesContext';
import { hasVisibleText } from '../../../visibleText';
import { EVERYONE_ELSE, IN_CHAPTER } from '../voices/whoIsIn';
import { plural, pluralWord, formatCount } from '../../../plural';

/**
 * Who says a phrase: the one speaker list of the Booth's chip and the Script page's chip, a search box over the story's characters (the chapter's first, under
 * In this chapter, then Everyone else), "Confirm “X”" first for a suggestion, and the voice samples where the page has them. The caller opens it in a popover
 * and learns the chosen name through `onPick`; the narrator is not a choice.
 */
export function SpeakerPickList({
  id,
  speakers,
  speaker,
  confirmed,
  unknown,
  inChapter,
  reason,
  aliases,
  pickKeys,
  onPick,
}: {
  id: string;
  /** Who can speak the phrase, narrator excluded, in the order they are listed (`castOf`, chapter first). */
  speakers: readonly string[];
  /** The phrase's speaker now, a suggestion until `confirmed`; `unknown` for no one. */
  speaker: string;
  confirmed: boolean;
  unknown: boolean;
  /** The names of this chapter's characters, which head the list; absent, the list is not grouped. */
  inChapter?: ReadonlySet<string>;
  /** Why a local model suggested `speaker`, under the confirm row. */
  reason?: string;
  /** Other names of a listed character, found by typing (a nickname), never listed as rows of their own. */
  aliases?: ReadonlyMap<string, readonly string[]>;
  /** The keys that pick, named in the header row beside the box, where Enter is not the pick: the Booth's take key owns it, so the Booth passes Shift+Enter; the Script page, where Enter picks, passes none. */
  pickKeys?: string[];
  onPick: (name: string) => void;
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
    const found = ordered.map<ListboxOption>((name) => {
      const group = grouped ? { group: inChapter.has(name) ? IN_CHAPTER : EVERYONE_ELSE } : {};
      if (!samples?.loaded) return { id: `pick:${name}`, label: name, ...group };
      const mine = samples.samplesOf(name);
      const primary = samples.primaryOf(name);
      // A row with no sample keeps the play button's room, so "no sample" ends where "1 sample" does (alignment audit XBO-8).
      if (mine.length === 0 || !primary)
        return {
          id: `pick:${name}`,
          label: name,
          trailing: <ListSeparated>no sample</ListSeparated>,
          action: <span className="block size-[var(--button-height-sm)]" />,
          ...group,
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
            onClick={() => (playing ? samples.stop() : samples.play(primary, name))}
          >
            <Icon name={playing ? 'stop' : 'play'} />
          </IconButton>
        ),
        ...group,
      };
    });
    const confirm =
      !confirmed && !unknown && !needle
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
    return [...confirm, ...found];
  }, [query, speakers, confirmed, unknown, speaker, samples, inChapter, reason, aliases]);

  const pick = (picked: string) => {
    onPick(picked.slice(picked.indexOf(':') + 1));
    setQuery('');
  };

  // The search box drives the list (SearchList): the arrow keys move the highlighted row and Enter chooses it. Control Enter hears the
  // highlighted speaker's primary sample without choosing, and Escape stops a sample that is playing (the popover closes on the same key).
  const onKey = (event: KeyboardEvent<HTMLInputElement>, active: ListboxOption | undefined) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      const speakerName = active ? active.id.slice(active.id.indexOf(':') + 1) : '';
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
        selectedId={confirmed && !unknown ? `pick:${speaker}` : undefined}
        onPick={pick}
        onKey={onKey}
        pickKeys={pickKeys}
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
