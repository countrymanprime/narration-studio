import { useEffect, useId, useRef, useState } from 'react';
import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { usePort } from '../../ports/usePort';
import type { GuideDialogueCue, GuideEntity, GuideType, ManuscriptParagraph } from '../../types';
import { cueValueOf, SpeakerPickList, type SpeakerChoice } from '../booth/reading/SpeakerPickList';
import { cueIsConfirmed, cueSuggestionReason, suggestionReasonLine } from '../manuscript/dialogueCues.selectors';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { Popover } from '../primitives/Popover';
import { scriptSpeakers } from '../script/page/tools/speaker/scriptSpeakers';

/**
 * Who says one dialogue cue, in the Story Bible: a button naming the choice, which opens the one speaker list of the Booth and the Script page
 * (#4258), its characters in the same order and groups. A choice is held with the entry's edit until Save (#3447).
 */
export function CueSpeakerPicker({
  cue,
  value,
  held,
  entities,
  types,
  cues,
  own,
  heading,
  busy,
  onPick,
}: {
  cue: GuideDialogueCue;
  /** The speaker shown: an entry's id, `NARRATION_PICK` or `UNKNOWN_SPEAKER`. */
  value: string;
  /** A choice for this cue waits to be saved. */
  held: boolean;
  entities: readonly GuideEntity[];
  types: readonly GuideType[];
  cues: readonly GuideDialogueCue[];
  /** The entry whose page this is: a name it shares with another entry stands for it. */
  own: string;
  /** The cue's chapter's heading: a name in it counts towards In this chapter, as on the Script page. */
  heading?: { title: string; subtitle?: string };
  busy: boolean;
  onPick: (value: string) => void;
}) {
  const manuscript = usePort('manuscript');
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [paragraphs, setParagraphs] = useState<ManuscriptParagraph[]>([]);
  // Set by the first key or pointer in the list: paragraphs that arrive after it would move the rows under the narrator, so they are left out.
  const touched = useRef(false);
  const touch = () => {
    touched.current = true;
  };
  // Who the chapter names counts towards In this chapter; without its text the list still has those given a line there.
  useEffect(() => {
    if (!open) return;
    let current = true;
    touched.current = false;
    manuscript.manuscriptParagraphs(cue.chapterId).then(
      (next) => current && !touched.current && setParagraphs(next),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [manuscript, cue.chapterId, open]);

  const speakers = scriptSpeakers(entities, types, cues, paragraphs, cue.chapterId, heading);
  const entry = entities.find((row) => row.id === value);
  const narration = value === NARRATION_PICK;
  const name = narration ? 'Narration' : (entry?.canonical_name ?? 'Unknown');
  const confirmed = held || cueIsConfirmed(cue);
  const reason = !confirmed ? cueSuggestionReason(cue) : undefined;
  const pick = (choice: SpeakerChoice) => {
    // Two entries can share a name: the one already here wins (the choice shown, the line's speaker, this page's entry).
    const here = [value, cue.speaker_entity_id, own].find((id) => entities.some((row) => row.id === id && row.canonical_name === choice));
    const chosen = typeof choice === 'string' ? (here ?? speakers.entryOf.get(choice)) : cueValueOf(choice);
    if (chosen) onPick(chosen);
    setOpen(false);
  };

  return (
    <Popover
      label="Who says this"
      align="start"
      compact
      fitToWindow
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm" variant="secondary" disabled={busy} aria-label={`Speaker for “${cue.quote_text}”: ${name}`}>
          {name}
          <Icon name="openMenu" />
        </Button>
      }
    >
      <div onKeyDownCapture={touch} onPointerMoveCapture={touch} onPointerDownCapture={touch}>
        <SpeakerPickList
          id={listId}
          speakers={[...new Set(speakers.names)]}
          speaker={entry?.canonical_name ?? ''}
          confirmed={confirmed}
          unknown={!entry && !narration}
          narration={narration}
          inChapter={speakers.inChapter}
          aliases={speakers.aliases}
          reason={reason ? suggestionReasonLine(reason) : undefined}
          onPick={pick}
        />
      </div>
    </Popover>
  );
}
