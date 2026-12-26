import { useState, type ReactNode } from 'react';
import { Disclosure } from '../primitives/Disclosure';
import { hasVisibleText, isolatedIfRtl } from '../../visibleText';
import { UNTITLED_CHAPTER } from '../../chapterHeading';

/**
 * Chapters as a button that opens their names, one to a line, in a list that scrolls inside its card (Next up's Pickup session row and Recording check).
 * Opened by the narrator, never by a hover, so it covers nothing and a screen reader hears the list.
 */
export function ChapterNames({ title, summary, names, listLabel }: { title: string; summary?: ReactNode; names: readonly string[]; listLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Disclosure title={title} summary={summary} open={open} onOpenChange={setOpen} panelFocusable scrollCue panelClassName="max-h-40 overflow-y-auto">
      {names.length === 0 ? (
        <p className="m-0 pt-1">No chapters</p>
      ) : (
        <ul aria-label={listLabel} className="m-0 list-none p-0 pt-1">
          {names.map((name, at) => (
            <li key={at} className="[overflow-wrap:anywhere]">
              {isolatedIfRtl(hasVisibleText(name) ? name.trim() : UNTITLED_CHAPTER)}
            </li>
          ))}
        </ul>
      )}
    </Disclosure>
  );
}
