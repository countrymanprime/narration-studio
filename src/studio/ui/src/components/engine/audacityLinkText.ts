import type { AudacityLink, AudacityLinkState } from '../../api/contracts/daw';
import { statusLabel } from '../../kinds/statusTone';
import type { StatusTone } from '../primitives/StatusBadge';

const ANSWERING_TITLES: Record<AudacityChipStatus, string> = {
  not_running: 'Audacity answering',
  not_linked: 'Audacity answering',
  wrong_project: 'A different project is open',
  linked: 'Audacity linked',
};

/** The short title a state wears on the card and the chip's tooltip. The host's `message` is the sentence under it. */
export function audacityTitle(link: AudacityLink): string {
  const titles: Record<AudacityLinkState, string> = {
    unsupported: 'Not available here',
    not_installed: 'Not found',
    not_running: 'Not running',
    module_off: 'Scripting is off',
    needs_restart: 'Needs a restart',
    audacity4: "Audacity 4 can't be linked",
    dialog: 'May be waiting on a dialog',
    no_project: 'No project open',
    answering: ANSWERING_TITLES[audacityChipStatus(link)],
  };
  return titles[link.state];
}

/** The badge tone: linked is green, a state the narrator can walk out of by one action is neutral, one that needs attention is a warning. */
export function audacityTone(link: AudacityLink): StatusTone {
  switch (link.state) {
    case 'answering': {
      const status = audacityChipStatus(link);
      return status === 'linked' ? 'success' : status === 'wrong_project' ? 'warning' : 'neutral';
    }
    case 'not_running':
      return 'neutral';
    default:
      return 'warning';
  }
}

/**
 * What an Audacity project's link says, once, for every screen that words it (the header chip, the Booth's setup chip, the engine panel's badge and
 * the card's title): not answering; answering with no project linked, or with an open project that is not known to be the linked one (the card then
 * offers "Link the open project"); answering with another project open; or linked and open.
 */
export type AudacityChipStatus = 'not_running' | 'not_linked' | 'wrong_project' | 'linked';

/** The words each state wears on the header chip and, lower-cased, on the Booth's setup chip: one set. */
// "Other project" stays a literal here: it is the word the header chip already wears (statusTone's own label for the state, "Different project open", is a longer one for a badge).
export const LINK_STATE_WORDS = { not_running: statusLabel('not_running'), not_linked: statusLabel('not_linked'), wrong_project: 'Other project' };

export function audacityChipStatus(link: AudacityLink): AudacityChipStatus {
  if (link.state !== 'answering') return 'not_running';
  if (!link.linked) return 'not_linked';
  if (link.openProject === 'linked') return 'linked';
  return link.openProject === 'other' ? 'wrong_project' : 'not_linked';
}

/** "last heard 12 s ago" from the answer's own age plus the time since it arrived; null when Audacity has not answered since the project opened. */
export function heardText(link: AudacityLink, receivedAt: number | undefined, now: number): string | null {
  if (link.heardSecondsAgo === null) return null;
  const since = receivedAt === undefined ? 0 : Math.max(0, Math.floor((now - receivedAt) / 1000));
  return secondsAgoText(link.heardSecondsAgo + since);
}

/** "12 s ago", "3 min ago", "2 h ago": the one wording for an age in whole seconds, for the Audacity link and the tracks' status line alike. */
export function secondsAgoText(seconds: number): string {
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
}
