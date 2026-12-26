// The Script page's side panel (the mock's `pages/script/Rail.tsx`): the tabs Words, Story Bible and Notes, and the selected tab's body.
// Left and Right move the focus along the tabs, wrapping at the ends, and Enter or Space select (a tab can ask to keep a typed reply or pronunciation, and a tab
// that selects as the focus moves would ask again when the question hands the focus back). The tab is the page's
// view state, so a lookup elsewhere on the page can switch it. Where the panel is a drawer its header shows, with a close button.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useGuardedAction } from '../../../../studio/drafts/unsavedDrafts';
import { PANEL_FRAME_CLASS } from '../../../primitives/panelStyles';
import { IconButton } from '../../../primitives/IconButton';
import { Tab, TabList, TabPanel, Tabs } from '../../../primitives/Tabs';
import type { ScriptViewState } from '../data/scriptView';
import { useScriptView } from '../data/useScriptData';
import { DRAWER_FOCUS_DELAY_MS } from './useDrawerFocus';

export type RailTab = ScriptViewState['tab'];

const RAIL_TABS: ReadonlyArray<readonly [RailTab, string]> = [
  ['pron', 'Words'],
  ['bible', 'Story Bible'],
  ['marks', 'Notes'],
];

export const RAIL_LABEL = 'Words, Story Bible and marks';

export function RailPanel({ body, onClose }: { body: (tab: RailTab) => ReactNode; onClose: () => void }) {
  const [tab, update] = useScriptView((state) => state.tab);
  // Another tab unmounts the panel that holds a typed reply or pronunciation, so it asks first (#3404).
  const guarded = useGuardedAction();
  const section = useRef<HTMLElement>(null);
  const [asked] = useScriptView((state) => state.headingAsked);
  // A look-up made before this panel was drawn (an earlier visit) asks nothing now.
  const [before] = useState(asked);
  /** Ends a wait for the heading: the narrator has gone on. */
  const giveUp = useRef<() => void>(() => undefined);
  useEffect(() => giveUp.current(), [tab]);
  useEffect(() => {
    const panel = section.current;
    if (!panel || asked === before) return;
    // The card can arrive after the ask (the entry is still being read), and a menu that asked gives focus back as it closes: both are waited for.
    // The heading takes the keyboard only if the narrator has not moved it since (#4663): a press ends the wait, and so does a key with the
    // focus on something. A focus moved without either (assistive technology) is left where it is.
    let take: ReturnType<typeof setTimeout> | undefined;
    const from = document.activeElement;
    let givenBack: Element | null = null;
    // Outside the panel only: a control reached in the panel within the wait is the narrator's, not the closing menu's.
    const settle = setTimeout(() => {
      if (!panel.contains(document.activeElement)) givenBack = document.activeElement;
    }, DRAWER_FOCUS_DELAY_MS);
    const find = (): boolean => {
      const heading = panel.querySelector<HTMLElement>('[data-rail-heading]');
      if (heading)
        take = setTimeout(() => {
          const at = document.activeElement;
          // The selected tab is where a drawer puts the keyboard as it opens (`useDrawerFocus`), before a heading that comes late.
          const inDrawer = panel.contains(at) && at?.matches('[role="tab"][aria-selected="true"]');
          if (!at || at === document.body || at === from || at === givenBack || inDrawer) heading.focus();
          stop();
        }, DRAWER_FOCUS_DELAY_MS);
      return heading !== null;
    };
    const watch = new MutationObserver(() => find() && watch.disconnect());
    // A held key's repeats are the press that asked, and a modifier alone moves nothing. A key with the focus nowhere (a quick Tab once the
    // tool that asked has gone) keeps the wait, or the keyboard would be left nowhere, unless that key takes the focus somewhere.
    let after: ReturnType<typeof setTimeout> | undefined;
    const nowhere = () => !document.activeElement || document.activeElement === document.body;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
      if (!nowhere()) return stop();
      clearTimeout(after);
      after = setTimeout(() => !nowhere() && stop());
    };
    const stop = () => {
      watch.disconnect();
      clearTimeout(settle);
      clearTimeout(take);
      clearTimeout(after);
      document.removeEventListener('pointerdown', stop, true);
      document.removeEventListener('keydown', onKey, true);
    };
    giveUp.current = stop;
    document.addEventListener('pointerdown', stop, true);
    document.addEventListener('keydown', onKey, true);
    if (!find()) watch.observe(panel, { childList: true, subtree: true });
    return stop;
  }, [asked, before]);
  return (
    <section ref={section} aria-label={RAIL_LABEL} className={`flex min-h-0 flex-1 flex-col overflow-hidden ${PANEL_FRAME_CLASS}`}>
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2 min-[1281px]:hidden">
        <span className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">Lookups and marks</span>
        <span className="flex-1" />
        <IconButton action="close" label="Close" size="sm" onClick={onClose} />
      </div>
      <Tabs value={tab} onChange={(next) => next !== tab && guarded(() => update({ tab: next as RailTab }))} className="flex min-h-0 flex-1 flex-col">
        {/* Beside the reader (above 1280 px) the strip is the reader header's 65 px, so the two rules are one line (XSC-11). */}
        <TabList label={RAIL_LABEL} className="flex-none px-1 min-[1281px]:min-h-[4.0625rem]">
          {RAIL_TABS.map(([key, label]) => (
            <Tab key={key} value={key}>
              <span data-tab={key}>{label}</span>
            </Tab>
          ))}
        </TabList>
        {/* A Panel's 16 px inset, named as `--panel-pad`, so a flush table runs to the edges with its text on the labels' x. */}
        <TabPanel value={tab} className="min-h-0 flex-1 overflow-y-auto p-4 [--panel-pad:1rem]">
          <div id="railbody">{body(tab)}</div>
        </TabPanel>
      </Tabs>
    </section>
  );
}
