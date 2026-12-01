import { createContext, useContext } from 'react';
import type { DawKind } from '../../api/contracts/daw';
import { useDawKind } from '../../useDawKind';
import { useProjectDaw, useProjectDawChoice } from '../settings/data/useProjectDaw';
import { audacityChipStatus, type AudacityChipStatus } from './audacityLinkText';
import { useAudacityLink, type AudacityLinkView } from './useAudacityLink';

/**
 * Whether this project records with Audacity, and whether that is known yet. The tool is the project's choice (the one holder behind the header chip,
 * the Booth and Settings), never the link's `chosen` alone: a link read that failed or is late must not turn an Audacity project into REAPER's panel.
 * The link stands in only when no choice has been read (or no project is open). `known` is false until the choice or the link has answered (or failed),
 * so a panel does not ask REAPER for tracks of a project it cannot yet tell is Audacity's.
 */
export function useAudacityProject(view: AudacityLinkView): { forAudacity: boolean; known: boolean } {
  const choice = useProjectDawChoice();
  return { forAudacity: useProjectTool(view) === 'Audacity', known: choice !== undefined || view.link !== undefined || view.error !== undefined };
}

/**
 * The tool this project records with: the one projection the header chip, the chapter-sync dialog, the engine panel, the tools menu and the Booth's
 * setup chip all use. The project's choice (the one holder) names it; until a read has succeeded, or with no project open, the link's `chosen` (the
 * host's own project kind) stands in, and then the capability report's tool. So no two screens can call one project different tools.
 */
export function useProjectTool(view: AudacityLinkView): DawKind | '' {
  const dawKind = useDawKind();
  return useProjectDaw((view.link?.chosen ? 'Audacity' : dawKind) ?? '');
}

/** The app shell's Audacity link, shared with the screens under it: one reader of the link for the project's tool, so a page opened later starts from what the header knows. */
export const SharedAudacityLinkContext = createContext<AudacityLinkView | undefined>(undefined);

/**
 * The same projection for a screen under the app shell: it uses the shell's link (`SharedAudacityLinkContext`) and starts no read of its own. Only a tree
 * without the shell (a page rendered alone) reads the link itself.
 */
export function useCurrentProjectTool(): { tool: DawKind | ''; facts: ToolFacts | undefined } {
  const shared = useContext(SharedAudacityLinkContext);
  const own = useAudacityLink(shared === undefined);
  const view = shared ?? own;
  const tool = useProjectTool(view);
  // The state of a tool the capability report is not about comes from facts about that tool: the link's, for the one that has a link.
  const link = view.link;
  return { tool, facts: tool === 'Audacity' ? { status: link?.chosen ? audacityChipStatus(link) : ('not_running' as const) } : undefined };
}

/** What the project's own tool says of its state, when that tool has a link of its own: its judgment is the state, whatever the report or the choice say; `status` is undefined until the link has answered. */
export type ToolFacts = { status: AudacityChipStatus };
