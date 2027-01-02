import { useEffect, useMemo, useState } from 'react';
import type { ManuscriptParagraph } from '../../api/contracts/manuscript';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../api/contracts/storyBible';
import { usePort } from '../../ports/usePort';
import { readChapterText } from '../../studio/readChapterText';
import { useOptionalStoreHandle } from '../../studio/StudioProvider';
import { boothUnits } from '../booth/reading/boothUnits';
import { readingParagraphsOf } from '../booth/page/readingSource';
import { chapterCast, chapterPeople } from '../booth/voices/chapterCast';
import type { WhoCharacter } from '../booth/voices/whoIsIn';
import { cueSpeakerEntries } from '../manuscript/dialogueCues.selectors';
import { useToldRead, type ReadAgain } from '../storybible/useToldRead';
import type { Voice } from './voices';

type Text = { chapterId: string; paragraphs: ManuscriptParagraph[]; entities: GuideEntity[]; types: GuideType[]; cues: GuideDialogueCue[] };
const NONE: WhoCharacter[] = [];

/** The chapter's speakers no voice records, most lines first: the same reading of its text as the Booth's (`chapterCast`). `again` is unread when who speaks could not be told. */
export function useMissingSpeakers(chapterId: string, voices: readonly Voice[]): { missing: WhoCharacter[]; again: ReadAgain } {
  const manuscript = usePort('manuscript');
  const store = useOptionalStoreHandle();
  const storyBible = usePort('storyBible');
  const [text, setText] = useState<Text>();
  const { read, again } = useToldRead({
    what: 'Who speaks in the chapter',
    ask: async () => {
      const [paragraphs, entities, types, cues] = await Promise.all([
        readChapterText(store, manuscript, chapterId),
        storyBible.guideEntities(),
        storyBible.guideTypes(),
        storyBible.guideDialogueCues(),
      ]);
      return { chapterId, paragraphs, entities, types, cues };
    },
    show: setText,
    of: chapterId,
  });
  useEffect(() => void read(), [read, chapterId]);
  const missing = useMemo(() => {
    if (text?.chapterId !== chapterId) return NONE;
    const { entities, types } = text;
    const paragraphs = readingParagraphsOf(text.paragraphs, text.cues, cueSpeakerEntries(entities, types));
    return chapterCast(chapterPeople({ paragraphs, units: boothUnits(paragraphs), entities, types }), voices).noTrack;
  }, [text, chapterId, voices]);
  return { missing, again };
}
