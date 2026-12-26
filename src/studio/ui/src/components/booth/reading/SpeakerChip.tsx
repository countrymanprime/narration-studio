import { useContext, useState } from 'react';
import type { EntityColour } from '../../../kinds/entityColour';
import { kindChipColors, kindDef, type KindId } from '../../../kinds/kindMap';
import { Popover } from '../../primitives/Popover';
import { TooltipTarget } from '../../primitives/Tooltip';
import { PressKeyContext, withPressKey } from '../../../input/pressKey';
import { badgeStyle } from '../../primitives/StatusBadge';
import { useBoothSamplesContext } from '../samples/BoothSamplesContext';
import { UNKNOWN_SPEAKER } from './boothUnits';
import { SpeakerPickList } from './SpeakerPickList';

type Props = {
  /** The phrase this chip belongs to; passed back to `onSetSpeaker`. */
  phraseKey: string;
  speaker: string;
  /** The narrator confirmed this speaker: solid. Otherwise it is a suggestion: dashed. */
  confirmed: boolean;
  /** The speaker's own colour (D6: its entry's). Left out for a speaker with no entry. */
  colour?: EntityColour;
  /** Who can speak the phrase, narrator excluded. */
  speakers: readonly string[];
  onSetSpeaker: (phraseKey: string, speaker: string) => void;
};

const listId = (phraseKey: string) => `speakers-${phraseKey.replace(/[^\w-]/g, '_')}`;

// The mock's `.bchip`: the speaker of a quoted phrase, shown uppercase by CSS, dashed while it is only a suggestion. A press opens
// the picker (search, confirm the suggestion, or choose another speaker); the narrator is not a choice, narration has no chip.
export function SpeakerChip({ phraseKey, speaker, confirmed, colour, speakers, onSetSpeaker }: Props) {
  const [open, setOpen] = useState(false);
  const samples = useBoothSamplesContext();
  const pressKey = useContext(PressKeyContext);
  const unknown = speaker === UNKNOWN_SPEAKER;
  const id = listId(phraseKey);
  // The chip is the registry's: the speaker in its entry's colour, a suggestion dashed, an unknown speaker neutral and dashed (D6).
  const kind: KindId = unknown ? 'speaker-unknown' : confirmed ? 'speaker' : 'speaker-suggested';
  const style = badgeStyle(kindChipColors(kind, colour), kindDef(kind).dashed ? 'dashed' : 'soft');

  const trigger = (
    // native-control-ok: the chip sits inside running text, so Button's padded chrome does not fit it
    <button
      type="button"
      data-speaker-chip
      data-suggested={confirmed ? undefined : ''}
      aria-label={`Speaker ${speaker}. Change speaker`}
      aria-keyshortcuts={pressKey?.aria}
      style={style}
      onClick={(event) => event.stopPropagation()}
      className="mr-[0.7em] inline cursor-pointer rounded-[5px] border border-solid px-[0.6em] py-[0.2em] align-[0.55em] font-['Barlow_Condensed',sans-serif] text-[0.34em] leading-normal font-bold tracking-[0.12em] whitespace-nowrap uppercase focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus)]"
    >
      {speaker}
    </button>
  );

  return (
    <TooltipTarget text={open ? '' : withPressKey('Change speaker', pressKey)} keyboardOnly inline>
      <Popover trigger={trigger} label="Speaker" align="start" fitToWindow open={open} onOpenChange={setOpen}>
        <SpeakerPickList
          id={id}
          speakers={speakers}
          speaker={speaker}
          confirmed={confirmed}
          unknown={unknown}
          inChapter={samples?.inChapter}
          aliases={samples?.aliases}
          onPick={(name) => {
            onSetSpeaker(phraseKey, name);
            setOpen(false);
          }}
        />
      </Popover>
    </TooltipTarget>
  );
}
