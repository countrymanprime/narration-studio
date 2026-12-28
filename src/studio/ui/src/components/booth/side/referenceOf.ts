import type { Marks } from '../../../api/contracts/marks';
import type { GuideEntity } from '../../../api/contracts/storyBible';
import { entryColour } from '../../../kinds/entityColour';
import { isCharacter } from '../../../storyBibleTypes.selectors';
import type { GuideType } from '../../../types';
import { markNote } from './decorations';
import type { BoothReference } from './sections';
import type { ReferenceTarget } from './useBoothReference';

/** The entry and the marks a reference target names, as the side panel draws them; nothing when neither is there any more. */
export function referenceOf(
  target: ReferenceTarget | null,
  entities: readonly GuideEntity[],
  marks: Marks,
  types: readonly GuideType[],
): BoothReference | null {
  if (!target) return null;
  const entry = target.entryId ? entities.find((item) => item.id === target.entryId) : undefined;
  const notes = (target.noteIds ?? []).flatMap((id) => marks.marks.filter((item) => item.id === id));
  return entry || notes.length
    ? {
        entry,
        character: entry && isCharacter(types, entry.category),
        colour: entry && entryColour(types, entry.category),
        notes: notes.map((mark) => markNote(mark, marks)),
      }
    : null;
}
