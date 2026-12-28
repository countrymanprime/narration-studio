import { useEffect } from 'react';

// The chapter Editing has on screen, for the Check recordings dialog, which opens from several places (the header, the jump menu, the running
// chip): its result offers no Open in Editing for that chapter (#4090 item 11).
let shown: string | undefined;

/** The page showing a chapter's text in Editing says which, for as long as it does. */
export function useChapterOnScreen(chapterId: string | undefined): void {
  useEffect(() => {
    shown = chapterId;
    return () => {
      shown = undefined;
    };
  }, [chapterId]);
}

export const chapterOnScreen = (): string | undefined => shown;
