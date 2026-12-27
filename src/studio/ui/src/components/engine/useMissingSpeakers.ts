import { useEffect, useMemo, useState } from 'react';
import { describeApiError } from '../../api/errorMessage';
import type { ManuscriptParagraph } from '../../api/contracts/manuscript';
import type { GuideDialogueCue, GuideEntity, GuideType } from '../../api/contracts/storyBible';
import { usePort } from '../../ports/usePort';
import { boothUnits } from '../booth/reading/boothUnits';
import { readingParagraphsOf } from '../booth/page/readingSource';
import { chapterCast, chapterPeople } from '../booth/voices/chapterCast';
import type { WhoCharacter } from '../booth/voices/whoIsIn';
import { cueSpeakerEntries } from '../manuscript/dialogueCues.selectors';
import { useOwnToasts } from '../../hooks/useErrorToast';
import { retryAction, type Notify } from '../primitives/Toast';
import type { Voice } from './voices';

type Text = { chapterId: string; paragraphs: ManuscriptParagraph[]; entities: GuideEntity[]; types: GuideType[]; cues: GuideDialogueCue[] };
const NONE: WhoCharacter[] = [];

/** The chapter's speakers no voice records, most lines first: the same reading of its text as the Booth's (`chapterCast`). */
export function useMissingSpeakers(chapterId: string, voices: readonly Voice[], notify: Notify): WhoCharacter[] {
  const manuscript = usePort('manuscript');
  const storyBible = usePort('storyBible');
  const [text, setText] = useState<Text>();
  const [attempt, setAttempt] = useState(0);
  const ownToasts = useOwnToasts();
  useEffect(() => {
    let live = true;
    void Promise.all([manuscript.manuscriptParagraphs(chapterId), storyBible.guideEntities(), storyBible.guideTypes(), storyBible.guideDialogueCues()])
      .then(([paragraphs, entities, types, cues]) => live && setText({ chapterId, paragraphs, entities, types, cues }))
      .catch(
        (reason: unknown) =>
          live &&
          notify(
            describeApiError(reason),
            'error',
            retryAction(() => setAttempt((n) => n + 1)),
            undefined,
            undefined,
            ownToasts.topic,
          ),
      );
    return () => {
      live = false;
    };
  }, [chapterId, manuscript, storyBible, notify, attempt, ownToasts]);
  return useMemo(() => {
    if (text?.chapterId !== chapterId) return NONE;
    const { entities, types } = text;
    const paragraphs = readingParagraphsOf(text.paragraphs, text.cues, cueSpeakerEntries(entities, types));
    return chapterCast(chapterPeople({ paragraphs, units: boothUnits(paragraphs), entities, types }), voices).noTrack;
  }, [text, chapterId, voices]);
}
