import { headingName } from '../../../chapterHeading';
import { usePageCommands, type PageItem } from '../../../input/pageCommands';
import type { ManuscriptChapter } from '../../../types';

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
      run: () => page.choose(chapter.id),
    })),
  );
}
