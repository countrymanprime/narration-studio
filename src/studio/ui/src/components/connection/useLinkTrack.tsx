import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { askFocus, focusIsLost } from '../../hooks/focusIsLost';
import { useDawCapabilities } from '../../hooks/useDawCapabilities';
import { destinationFor } from '../engine/destination';
import { useVoiceLayout } from '../engine/voiceLayout';
import { Button } from '../primitives/Button';
import { ChapterLinkDialog } from './ChapterLinkDialog';

/** Why the chapter cannot be measured, as its link goes: none, several tracks, or a track the project no longer has. */
export type LinkProblemState = 'unlinked' | 'several' | 'missing';

/** Where the keyboard goes when the button it was on has gone: the page. */
const thePage = () => document.querySelector<HTMLElement>('main');

/**
 * The button, which hands the keyboard to the page when it goes with it: the page reads the new link and the sentence that offered it leaves. Also when the
 * keyboard is on nothing by then: a mouse press on a message's Retry took it off this button, and the message is gone (#4737).
 */
function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const own = box.current;
    return () => {
      if (!own?.contains(document.activeElement) && !focusIsLost()) return;
      const ask = askFocus();
      queueMicrotask(() => {
        ask.give(thePage);
        ask.cancel();
      });
    };
  }, []);
  return (
    <span ref={box}>
      <Button variant="link" className="font-semibold" onClick={onPress}>
        {label}
      </Button>
    </span>
  );
}

/**
 * "Link track" where a page says a chapter is not linked, without leaving it (#2828): the button and the app's one link dialog (`ChapterLinkDialog`).
 * The dialog is drawn apart from the button, so it outlives the sentence that offered it once the link is made. It never opens by itself.
 * `onChanged` runs after a link or a Check again, for what the page read once and must read again.
 */
export function useLinkTrack(
  chapterId: string,
  chapterName: string,
  state: LinkProblemState,
  onChanged?: () => void,
): { button: ReactNode; dialog: ReactNode } {
  const [open, setOpen] = useState(false);
  const dest = destinationFor(useVoiceLayout());
  const { caps } = useDawCapabilities();
  const create = caps?.capabilities.track_create;
  const sentence =
    state === 'missing'
      ? `Linking a ${dest.noun} replaces the old link.`
      : state === 'several'
        ? `Linking one ${dest.noun} replaces the others.`
        : `Its recording can be found once it has a ${dest.noun}.`;
  return {
    button: <LinkButton label={dest.linkButton} onPress={() => setOpen(true)} />,
    dialog: open ? (
      <ChapterLinkDialog
        chapterId={chapterId}
        chapterName={chapterName}
        sentence={sentence}
        dawName="REAPER"
        missing={state === 'missing'}
        several={state === 'several'}
        create={create ? { available: create.available, message: create.message } : undefined}
        onLinked={() => {
          setOpen(false);
          onChanged?.();
        }}
        onCheckedAgain={onChanged}
        returnFocus={thePage}
        onClose={() => setOpen(false)}
      />
    ) : null,
  };
}
