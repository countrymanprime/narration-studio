import type { KeyboardEvent, MouseEvent } from 'react';
import { badgeClass } from './StatusBadge';
import { speakerColorToken } from './speakerColor';

// THE badge's tag shape (StatusBadge.tsx): the Script's speaker tag is a 16 px tag (mock 02), and the Booth's,
// beside a line read at the booth's script size, the 26 px `booth` tag (mock 03). Only the placement is this file's.
// A long name ends in an ellipsis inside the tag (#3954): the tag may shrink, and its label truncates.
const PLACEMENT = 'mr-2 min-w-0 align-middle';

type Props = {
  label: string;
  /** The id a speaker's colour is hashed from (speakerColor.ts): a Story Bible entity id where one exists, or the
   * resolved display name where it does not. Defaults to `label`, so a caller with no separate id still gets a
   * stable, deterministic colour. */
  speakerId?: string;
  /** The entry's `speaker_color` (1..7), the narrator's pick, which wins over the colour hashed from the id. */
  colorOverride?: number;
  /** Opens the speaker's Story Bible entry (mirrors Highlight's own onActivate), the Booth's "Voices in scene" use. */
  onActivate?: () => void;
  description?: string;
  /** False where the name cannot be cut and the control around the tag has a hint of its own. */
  nameTip?: boolean;
  /** `booth`: the Booth's larger tag beside the script (booth/ReaderText). */
  size?: 'tag' | 'booth';
};

/** A speaker's colour, the same one Highlight's `colorToken` override draws with for the Booth's "Voices in scene"
 * tags (booth/page/BoothNextPage.tsx): both read the token names from speakerColor.ts, so a speaker's colour is the same
 * wherever the app names them (D85 #6). */
export function SpeakerTag({ label, speakerId, colorOverride, onActivate, description, nameTip = true, size = 'tag' }: Props) {
  const token = speakerColorToken(speakerId ?? label, colorOverride);
  const style = { background: `color-mix(in srgb, var(${token}) 20%, transparent)`, color: `var(${token}-text)`, borderColor: 'transparent' };
  const classes = `${badgeClass(size)} ${PLACEMENT}`;
  if (!onActivate)
    return (
      <span data-speaker-tag className={classes} style={style} aria-description={description}>
        <span className="min-w-0 truncate" title={nameTip ? label : undefined}>
          {label}
        </span>
      </span>
    );
  const activate = (event: MouseEvent | KeyboardEvent) => {
    event.stopPropagation();
    onActivate();
  };
  return (
    <span
      role="button"
      tabIndex={0}
      data-speaker-tag
      aria-label={label}
      aria-description={description}
      className={`${classes} cursor-pointer`}
      style={style}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        activate(event);
      }}
    >
      <span className="min-w-0 truncate" title={nameTip ? label : undefined}>
        {label}
      </span>
    </span>
  );
}
