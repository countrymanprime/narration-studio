import { useSyncExternalStore, type KeyboardEventHandler, type ReactNode } from 'react';
import { IconButton } from '../../primitives/IconButton';
import { Tab, TabList, TabPanel, Tabs } from '../../primitives/Tabs';
import type { ChapterDoc, FlagKind } from '../model';
import { TimelineStrip, type TimelineStripProps } from '../strip/TimelineStrip';
import { drawSections, sectionsVersion, subscribeSections } from './drawerSections';
import { countSuffix, type DrawerTab } from './drawerTabs';
import { FoundList } from './FoundList';

export interface DrawerProps {
  doc: ChapterDoc;
  chapterId: string;
  /** The tab shown, already resolved against `tabs`. */
  tab: DrawerTab;
  /** The tabs on offer with their labels. */
  tabs: ReadonlyArray<readonly [DrawerTab, string]>;
  /** The count each tab wears; Clean up defaults to what the Found list counts, and the page adds the audio proposals to it. */
  counts?: Partial<Record<DrawerTab, number | null>>;
  onTab: (tab: DrawerTab) => void;
  onClose: () => void;
  /** The kind the text is stepping through, or null. */
  flagKind: FlagKind | null;
  /** Sets the flag kind and jumps to the first word of it. */
  onReview: (kind: FlagKind) => void;
  /** What the Timeline tab hands the strip. */
  strip: TimelineStripProps;
  /** Escape inside the drawer: the page closes it and focuses the toggle that opened it. */
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
}

/** The words that differ from the script, summed over the four kinds. */
export const flagTotal = (doc: ChapterDoc): number => doc.counts.extra + doc.counts.miss + doc.counts.mis + doc.counts.low;

/** The clean-up and effects drawer: tabs by capability, each tab a panel of the sections that registered for it. */
export function Drawer({ doc, chapterId, tab, tabs, counts = {}, onTab, onClose, flagKind, onReview, strip, onKeyDown }: DrawerProps) {
  const count = (k: DrawerTab): number | null => (counts[k] === undefined ? (k === 'cleanup' ? flagTotal(doc) : 0) : counts[k]);
  useSyncExternalStore(subscribeSections, sectionsVersion);
  const sections = drawSections(tab, { doc, chapterId });
  let body: ReactNode;
  if (tab === 'timeline') {
    body = <TimelineStrip {...strip} />;
  } else {
    body = (
      <>
        {tab === 'cleanup' ? <FoundList doc={doc} activeKind={flagKind} onReview={onReview} /> : null}
        {sections.map(({ section, node }) => (
          <section key={`${section.order}-${section.label}`} aria-label={section.label} className="border-b border-[var(--border)] p-3 last:border-b-0">
            {node}
          </section>
        ))}
      </>
    );
  }
  return (
    <aside
      id="drawer"
      aria-label="Clean up and effects"
      // Focusable, so opening it over the text puts the keyboard on the drawer itself.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)] outline-none"
    >
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h2 className="m-0 flex-1 font-['Barlow_Condensed',sans-serif] text-xl font-semibold">Clean up and effects</h2>
        <IconButton action="close" id="drawerclose" onClick={onClose} />
      </div>
      <Tabs value={tab} onChange={(next) => onTab(next as DrawerTab)} className="flex min-h-0 flex-1 flex-col">
        <TabList label="Drawer" activation="automatic">
          {tabs.map(([k, label]) => (
            <Tab key={k} value={k}>
              {/* The count is its own run whether or not it was read, so the name is shaped alike and no tab moves when the read fails: an unread count
                  keeps its room unseen. */}
              <span>
                {label}
                {k !== 'timeline' && (
                  <>
                    {' '}
                    <span aria-hidden={count(k) === null || undefined} data-count-room className={count(k) === null ? 'invisible' : undefined}>
                      {countSuffix(k, count(k) ?? 0)}
                    </span>
                  </>
                )}
              </span>
            </Tab>
          ))}
        </TabList>
        <TabPanel value={tab} className="flex min-h-0 flex-1 flex-col">
          {/* The scroller is the tab stop: a tab whose content has nothing to focus (Backups when its settings cannot be read) still scrolls from the keyboard. */}
          <div tabIndex={0} role="group" aria-label={tabs.find(([k]) => k === tab)?.[1]} className="min-h-0 flex-1 overflow-y-auto">
            {body}
          </div>
        </TabPanel>
      </Tabs>
    </aside>
  );
}
