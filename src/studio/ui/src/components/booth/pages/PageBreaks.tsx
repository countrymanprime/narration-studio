import { useLayoutEffect, useRef, useState } from 'react';
import { BoundaryMarker } from '../../primitives/BoundaryMarker';
import { wordElements } from '../reading/wordElements';
import type { PageBreak } from './pageBreakLayout';

/**
 * The chapter's page breaks over the Booth's text: a `BoundaryMarker` across the column above the line that holds each break's first word.
 * It is drawn over the text and takes no room; the room above it is the page's first paragraph's own margin (`BoothText` `pageStarts`); each line carries its "Page N" in the chapter-end marker's format (`BoundaryMarker`) and the right-click spot for "Read to here", reached from the keyboard by Tab and the Menu key or Shift+F10. Mount it inside the text column, which is `relative` and moves with the text; it measures the break words and
 * measures again when the column is resized (text size, window).
 */
export function PageBreaks({ breaks }: { breaks: readonly PageBreak[] }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [tops, setTops] = useState<Record<number, number>>({});
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const column = layer?.parentElement;
    if (!layer || !column) return;
    const measure = (): void => {
      const base = layer.getBoundingClientRect().top;
      const next: Record<number, number> = {};
      const words = wordElements(column, breaks);
      breaks.forEach(({ page }, i) => {
        const word = words[i];
        if (word) next[page] = Math.round(word.getBoundingClientRect().top - base);
      });
      setTops((current) => {
        const same = Object.keys(next).length === Object.keys(current).length && Object.entries(next).every(([page, top]) => current[Number(page)] === top);
        return same ? current : next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
  }, [breaks]);

  if (breaks.length === 0) return null;
  return (
    <div ref={layerRef} data-page-breaks="" className="pointer-events-none absolute inset-x-0 top-0 h-0">
      {breaks.map((pageBreak) => {
        const top = tops[pageBreak.page];
        if (top === undefined) return null;
        return (
          // The marker sits 0.8 of the text size above the break word's line (`--tsize`, set on the column), in the page's first paragraph's margin, so it crosses no letters and clears the reading cue; it takes no room. Its left padding keeps the rule clear of a bookmark's triangle above the break word.
          <BoundaryMarker
            key={pageBreak.page}
            variant="page"
            data-page-line={pageBreak.page}
            data-page-break={pageBreak.page}
            data-paragraph-id={pageBreak.paragraphId}
            data-offset={pageBreak.offset}
            // A tab stop, so the Menu key and Shift+F10 open its right-click menu, "Read to here" (#3299).
            tabIndex={0}
            role="group"
            aria-label={`Page ${pageBreak.page.toLocaleString()}`}
            aria-description="Shift F10 opens its menu: Read to here."
            className="pointer-events-auto absolute inset-x-0 -translate-y-full rounded-[var(--radius-button)] pl-10 leading-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none"
            style={{ top, marginTop: 'calc(var(--tsize) * -0.8)' }}
          >
            Page {pageBreak.page.toLocaleString()}
          </BoundaryMarker>
        );
      })}
    </div>
  );
}
