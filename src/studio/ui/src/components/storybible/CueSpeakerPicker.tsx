import { useId, useState } from 'react';
import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { useChapterText } from '../../studio/useChapterText';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../types';
import { cueValueOf, SpeakerPickList, type SpeakerChoice } from '../booth/reading/SpeakerPickList';
import { cueIsConfirmed, cueSuggestionReason, suggestionReasonLine } from '../manuscript/dialogueCues.selectors';
import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { Popover } from '../primitives/Popover';
import { scriptSpeakers, type ScriptSpeakers } from '../script/page/tools/speaker/scriptSpeakers';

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
  const listId = useId();
  // The list as it stood when it opened: text that answers later never moves a row under the narrator. It stays drawn while the popup leaves.
  const [open, setOpen] = useState(false);
  // The chapter's text, for who it names, is read once the narrator is at this button and only then: an editor lists lines from many chapters.
  // A list opened before it answers, or after a failed read, has under In this chapter those given a line there.
  const [near, setNear] = useState(false);
  const { paragraphs } = useChapterText(near ? cue.chapterId : undefined);
  const [speakers, setSpeakers] = useState<ScriptSpeakers>();
  const entry = entities.find((row) => row.id === value);
  const narration = value === NARRATION_PICK;
  const name = narration ? 'Narration' : (entry?.canonical_name ?? 'Unknown');
  const confirmed = held || cueIsConfirmed(cue);
  const reason = !confirmed ? cueSuggestionReason(cue) : undefined;
  const onOpenChange = (next: boolean) => {
    if (next) setSpeakers(scriptSpeakers(entities, types, cues, paragraphs ?? [], cue.chapterId, heading));
    setOpen(next);
  };
  const pick = (choice: SpeakerChoice) => {
    // Two entries can share a name: the one already here wins (the choice shown, the line's speaker, this page's entry).
    const here = [value, cue.speaker_entity_id, own].find((id) => entities.some((row) => row.id === id && row.canonical_name === choice));
    const chosen = typeof choice === 'string' ? (here ?? speakers?.entryOf.get(choice)) : cueValueOf(choice);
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
      onOpenChange={onOpenChange}
      trigger={
        <Button
          size="sm"
          variant="secondary"
          className="max-w-full min-w-0"
          disabled={busy}
          aria-label={`Speaker for “${cue.quote_text}”: ${name}`}
          onPointerEnter={() => setNear(true)}
          onFocus={() => setNear(true)}
        >
          <span className="max-w-[14rem] min-w-0 truncate normal-case" title={name}>
            {name}
          </span>
          <Icon name="openMenu" />
        </Button>
      }
    >
      {speakers && (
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
      )}
    </Popover>
  );
}
