import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useEffect, useId, useState } from 'react';
import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { useApi } from '../../api/ApiContext';
import type { GuideDialogueCue, GuideEntity, GuideType, ManuscriptParagraph } from '../../types';
import { cueValueOf, SpeakerPickList, type SpeakerChoice } from '../booth/reading/SpeakerPickList';
import { cueIsConfirmed, cueSuggestionReason, suggestionReasonLine } from '../manuscript/dialogueCues.selectors';
import { Button } from '../primitives/Button';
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
  busy: boolean;
  onPick: (value: string) => void;
}) {
  const api = useApi();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [paragraphs, setParagraphs] = useState<ManuscriptParagraph[]>([]);
  // Who the chapter names counts towards In this chapter; without its text the list still has those given a line there.
  useEffect(() => {
    if (!open) return;
    let current = true;
    api.manuscriptParagraphs(cue.chapterId).then(
      (next) => current && setParagraphs(next),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api, cue.chapterId, open]);

  const speakers = scriptSpeakers(entities, types, cues, paragraphs, cue.chapterId);
  const entry = entities.find((row) => row.id === value);
  const narration = value === NARRATION_PICK;
  const name = narration ? 'Narration' : (entry?.canonical_name ?? 'Unknown');
  const confirmed = held || cueIsConfirmed(cue);
  const reason = !confirmed ? cueSuggestionReason(cue) : undefined;
  const pick = (choice: SpeakerChoice) => {
    const chosen = typeof choice === 'string' ? speakers.entryOf.get(choice) : cueValueOf(choice);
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
          <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" />
        </Button>
      }
    >
      <SpeakerPickList
        id={listId}
        speakers={speakers.names}
        speaker={entry?.canonical_name ?? ''}
        confirmed={confirmed}
        unknown={!entry && !narration}
        narration={narration}
        inChapter={speakers.inChapter}
        aliases={speakers.aliases}
        reason={reason ? suggestionReasonLine(reason) : undefined}
        onPick={pick}
      />
    </Popover>
  );
}
