import { isolatedIfRtl, hasVisibleText } from '../../../visibleText';
import { shortName } from '../../../studio/drafts/draftSentence';
import { trackName as readable } from '../../tracks/trackName';

/**
 * Where the next press of Record will put the take, when it will not simply go on (#5061): over the recorded audio at the chosen word
 * (`over`), over the chapter from the start of its audio (`top`), after the last audio because the place cannot be told or the old audio
 * cannot be recorded over (`after`), or, on the built-in recorder, in a file of its own (`new`).
 */
export type RecordPlace = { kind: 'over'; paragraph: number; trackName?: string } | { kind: 'top' } | { kind: 'after' } | { kind: 'new' };

/** The few words beside Record. The voice is named only on a chapter with voice folders, cut when long. */
export function recordPlaceWords(place: RecordPlace, voiceFolders: boolean): string {
  if (place.kind === 'top') return 'Records over, from the top';
  if (place.kind === 'after') return 'New take, after the last audio';
  if (place.kind === 'new') return 'New take';
  const voice = voiceFolders && hasVisibleText(place.trackName) ? ` on ${isolatedIfRtl(shortName(readable(place.trackName as string), 24))}` : '';
  return `Records over ¶ ${place.paragraph}${voice}`;
}
