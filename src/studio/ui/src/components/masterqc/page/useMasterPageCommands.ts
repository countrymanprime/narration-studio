import { headingName } from '../../../chapterHeading';
import { askFocus } from '../../../hooks/focusIsLost';
import { usePageCommands, type PageItem } from '../../../input/pageCommands';
import type { ManuscriptChapter } from '../../../types';

/** Long enough for the closed jump menu to have handed the keyboard back. */
const HAND_BACK_MS = 100;

/** Puts the keyboard on the chosen chapter's row, so the arrows go on from it, unless the narrator has moved on first. */
function focusChosenRow(): void {
  const ask = askFocus();
  window.setTimeout(() => {
    ask.give(() => document.querySelector<HTMLElement>('table[aria-label="Per-file checks"] tr[data-row][aria-selected="true"]'), {
      also: () => true,
    });
    ask.cancel();
  }, HAND_BACK_MS);
}

/** Ctrl+K's chapters on Master & QC: they select that chapter's row here, not the Script's (#4273). */
export function useMasterPageCommands(page: {
  chapters: readonly ManuscriptChapter[];
  current: string | undefined;
  choose: (chapterId: string) => void;
}): void {
  usePageCommands({ id: 'master', label: 'Master & QC', supersedes: ['Chapters'] }, () =>
    page.chapters.map((chapter): PageItem => ({
      id: `chapter.${chapter.id}`,
      label: headingName(chapter),
      group: 'Chapters',
      icon: 'goToChapter',
      disabledReason: page.current === chapter.id ? 'Already showing this chapter.' : undefined,
      run: () => {
        page.choose(chapter.id);
        focusChosenRow();
      },
    })),
  );
}
