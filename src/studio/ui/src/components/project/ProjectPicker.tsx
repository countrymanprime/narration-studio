import { describeApiError } from '../../api/errorMessage';
import { useOverlay } from '../../overlay/OverlayProvider';
import { isolatedIfRtl } from '../../visibleText';
import { isSameProject } from '../../projectFolder';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBook, faXmark } from '@fortawesome/free-solid-svg-icons';
import { useApi } from '../../api/ApiContext';
import { CommandScope } from '../../input/router';
import { useCommand } from '../../input/useCommand';
import { Brand } from '../layout/Brand';
import { Button } from '../primitives/Button';
import { Heading } from '../primitives/Heading';
import { IconButton } from '../primitives/IconButton';
import { Panel } from '../primitives/Panel';
import { SectionLabel } from '../primitives/SectionLabel';
import { TOAST_INFO_MS, type Notify } from '../primitives/Toast';
import { CHANGE_HIGHLIGHT_CLASSES, useJustChanged } from '../primitives/changeHighlight';
import { NewProjectDialog } from './NewProjectDialog';
import { recentWhen } from './recentWhen';
import { ExtensionBanner } from '../../appExtension';
import type { ProjectSwitchResult, RecentProject, RunningDawProject } from '../../types';
import { useRowRemoval } from '../../hooks/useRowRemoval';

// How long a removed recent project can be brought back. The host has no call that puts an entry back, so a removal is only sent to it when
// this has passed (or the picker closes); until then the row is just hidden. Longer than the toast that offers the Undo, so the Undo is never
// pressed after the removal has gone through.
export const REMOVE_UNDO_MS = TOAST_INFO_MS + 1_000;

// The application-data empty state for "no project folder was given" - a
// standalone launch (Start Menu shortcut, taskbar pin) with no REAPER-supplied
// project. Distinct from StartupScreen, which only models host-connection
// failure states before any bootstrap payload exists at all. Built to the research mock's
// ProjectPicker.tsx, less the taskbar jump list preview, which the host does not expose.
// `onCreated` runs when New project made a project (the app opens it on Script); opening or browsing to one leaves the page alone.
// `onOpenSettings` is set when no project is open: Settings has rows that are this computer's (downloads, updates, appearance), so the picker offers
// it as an icon button at the top right, beside where Back is when a project is open (issue 3024).
// `onBack` is set when the picker was opened from the header's project name over a project that is already open: it draws a Back button that closes the picker and keeps that project.
export function ProjectPicker({
  notify,
  onCreated,
  onBack,
  onSwitched,
  currentName,
  openFolder,
  onOpenSettings,
  focusSettings,
}: {
  notify: Notify;
  onCreated: () => void;
  onBack?: () => void;
  /** A switch went through: the folder the narrator chose. */
  onSwitched?: (path: string) => void;
  currentName?: string;
  /** The folder of the project that is open under the picker: its row says so, and its Open only closes the picker. */
  openFolder?: string;
  onOpenSettings?: () => void;
  /** Focus the Settings button when the picker appears: the narrator is coming back from Settings. */
  focusSettings?: boolean;
}) {
  const settingsButton = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusSettings) settingsButton.current?.focus();
    // The control that opened the picker went away with the shell, and a first-run boot has none: focus on nothing goes to the page, not <body> (#3416 items 97, 98).
    else if (!document.activeElement || document.activeElement === document.body) mainRef.current?.focus();
    // Only when the picker appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Escape is Back where the picker covers a project (#3349): the same way out as the button.
  useCommand('project.back', () => onBack?.(), !!onBack);
  const api = useApi();
  const [recents, setRecents] = useState<RecentProject[]>([]);
  // The recent project the running REAPER has open, when the host knows one; null draws no banner (a failed read draws none either).
  const [running, setRunning] = useState<RunningDawProject | null>(null);
  const [recentsFailed, setRecentsFailed] = useState(false);
  // False until the host has answered: an unanswered list is unknown, not empty, so the empty state waits for the answer.
  const [recentsLoaded, setRecentsLoaded] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  // The paths of recent projects removed from the list but not yet from the host: their Undo is still on offer.
  const [hidden, setHidden] = useState<string[]>([]);
  // The row an Undo brought back is highlighted once, so the narrator sees where it returned.
  const restored = useJustChanged();
  const overlay = useOverlay();
  const removalTimers = useRef(new Map<string, number>());

  useEffect(() => {
    let active = true;
    void api
      .projectRecents()
      .then((next) => {
        if (active) {
          setRecents(next);
          setRecentsLoaded(true);
        }
      })
      .catch(() => {
        if (active) setRecentsFailed(true);
      });
    void api
      .projectRunningDaw()
      .then((next) => {
        if (active && next.linked) setRunning(next);
      })
      .catch(() => {
        if (active) setRunning(null);
      });
    return () => {
      active = false;
    };
  }, [api]);

  // A successful switch/create emits the native "system:attached" event,
  // which App.tsx's existing subscription already turns into a bootstrap
  // refresh - this component only needs to surface a refusal, if any.
  // A refusal keeps the picker open with its reason. A switch that went through is told to the app with the folder chosen: the app closes the picker at once only when that is the project
  // already open (the host may spell its folder another way, so no folder changes for it to close on); another book closes it when the new project arrives.
  const applyResult = (result: ProjectSwitchResult, path: string) => {
    setReason(result.switched ? '' : (result.reason ?? ''));
    if (result.switched) onSwitched?.(path);
  };

  // Every action funnels through here so a failed IPC call (e.g. the dialog
  // rejecting, or the host not being ready) surfaces as visible text instead
  // of an unhandled promise rejection, and so overlapping clicks can't fire
  // two switches/creates against the same backend state machine at once.
  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setReason(describeApiError(error));
    } finally {
      setBusy(false);
    }
  };

  // By the normalised folder: the host spells one folder two ways (#4099).
  const isOpen = (path: string) => !!openFolder && isSameProject(path, openFolder);
  const openRecent = async (entry: RecentProject) => {
    if (isOpen(entry.path)) onBack?.();
    else await runAction(async () => applyResult(await api.switchProject(entry.path, entry.name), entry.path));
  };

  // Pinned projects first, each group in the host's most-recent-first order.
  const visible = [...recents.filter((entry) => entry.pinned), ...recents.filter((entry) => !entry.pinned)].filter((entry) => !hidden.includes(entry.path));
  // The list says which are pinned with a heading over each group, not only with the pin's tint (alignment audit XPJ-3).
  const pinnedRows = visible.filter((entry) => entry.pinned);
  const recentRows = visible.filter((entry) => !entry.pinned);
  // The project the running REAPER has open is marked on its own row, whose Open is the one to press; the banner keeps an Open only
  // when that project is not in the list (XPJ-7).
  const runningListed = running !== null && visible.some((entry) => isSameProject(entry.path, running.path));
  const togglePin = async (entry: RecentProject) => {
    try {
      setRecents(await api.setProjectPinned(entry.path, !entry.pinned));
    } catch (error) {
      setReason(describeApiError(error));
    }
  };

  const removeButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const removal = useRowRemoval();
  const listRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<string | null | undefined>(undefined);

  // After a row is hidden or brought back, its focused button is gone or new: move focus to the entry that slid into its place (or the
  // previous one, if it was last), or to the list when none is left, so keyboard and screen-reader users keep their place.
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (target === undefined) return;
    pendingFocusRef.current = undefined;
    const button = target === null ? undefined : removeButtonRefs.current.get(target);
    (button ?? listRef.current)?.focus();
  }, [hidden]);

  // Sends one pending removal to the host. A refusal puts the row back and says why.
  const commitRemoval = useCallback(
    async (path: string) => {
      const timer = removalTimers.current.get(path);
      if (timer === undefined) return;
      window.clearTimeout(timer);
      removalTimers.current.delete(path);
      try {
        setRecents(await api.removeRecentProject(path));
      } catch (error) {
        setReason(describeApiError(error));
      } finally {
        setHidden((current) => current.filter((candidate) => candidate !== path));
      }
    },
    [api],
  );

  // Going away (a project was opened) settles what is still waiting, so a removed entry does not come back the next time.
  useEffect(() => {
    const timers = removalTimers.current;
    return () => {
      for (const path of [...timers.keys()]) void commitRemoval(path);
    };
  }, [commitRemoval]);

  const undoRemoval = (entry: RecentProject) => {
    const { path } = entry;
    const timer = removalTimers.current.get(path);
    // The picker closed (a project was opened) and sent the removal while this Undo was still on screen: say so rather than do nothing.
    if (timer === undefined) {
      notify(`${isolatedIfRtl(entry.name)} was already removed from recent projects.`);
      return;
    }
    window.clearTimeout(timer);
    removalTimers.current.delete(path);
    pendingFocusRef.current = path;
    restored.mark(path);
    setHidden((current) => current.filter((candidate) => candidate !== path));
    // Answered as every message's Undo is (#4791): the journal holds no entry for this one.
    overlay.sayUndone(`Removed ${isolatedIfRtl(entry.name)} from recent projects`, undefined, true);
  };

  const removeRecent = (entry: RecentProject) => {
    const index = visible.findIndex((candidate) => candidate.path === entry.path);
    pendingFocusRef.current = (visible[index + 1] ?? visible[index - 1])?.path ?? null;
    removalTimers.current.set(
      entry.path,
      window.setTimeout(() => void commitRemoval(entry.path), REMOVE_UNDO_MS),
    );
    setHidden((current) => [...current, entry.path]);
    setReason('');
    notify(`Removed ${isolatedIfRtl(entry.name)} from recent projects. Its files are kept.`, 'info', { label: 'Undo', onAction: () => undoRemoval(entry) });
  };

  const browse = () =>
    runAction(async () => {
      const selection = await api.selectProjectFolder();
      if (!selection.selected || !selection.path) return;
      applyResult(await api.switchProject(selection.path), selection.path);
    });

  const projectCreated = (result: ProjectSwitchResult) => {
    setNewProjectOpen(false);
    applyResult(result, '');
    onCreated();
  };

  const now = new Date();
  return (
    // tabIndex -1 like AppShell's <main>: a dialog that closes with nothing to give focus back to sends it here, not to <body>.
    <CommandScope kind="page">
      <div className="flex h-full flex-col overflow-hidden">
        <ExtensionBanner />
        <main id="main-content" ref={mainRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto p-6 focus:outline-none">
          {/* min-w-0: the column otherwise grows to its longest nowrap child (a project path) and overflows narrow screens. */}
          {/* Top-aligned: centred, the mark landed at a different height for every list length and banner (alignment audit XPJ-1, R3PJ-1). */}
          <div className="mx-auto flex w-full max-w-[47.5rem] min-w-0 flex-col gap-5 pt-[min(6vh,3rem)]">
            <div className="flex items-center gap-[0.625rem]">
              <Brand />
              {onOpenSettings && (
                // The hint wraps the button in a span, so the span is the flex item that takes the row's free space.
                <span className="ml-auto flex">
                  <IconButton ref={settingsButton} action="gear" label="Settings" onClick={onOpenSettings} />
                </span>
              )}
              {onBack && (
                <Button variant="secondary" className="ml-auto" onClick={onBack} aria-label={currentName ? `Back to ${currentName}` : 'Back'}>
                  Back
                </Button>
              )}
            </div>
            {/* The two ways to a project sit together (XPJ-4), on the title's baseline (XPJ-11); below sm they go under the title, which
              then has the row to itself (XPJ-10). */}
            <div className="flex flex-col items-start gap-x-4 gap-y-3 sm:flex-row sm:items-baseline">
              <div className="min-w-0 flex-1">
                <Heading title="Choose your project" size="display">
                  Open the book you’re working on, or start a new project.
                </Heading>
              </div>
              <div className="flex flex-none flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void browse()} disabled={busy}>
                  Open folder…
                </Button>
                <Button variant="primary" onClick={() => setNewProjectOpen(true)} disabled={busy}>
                  New project
                </Button>
              </div>
            </div>
            {reason && (
              <p className="text-sm" role="alert" style={{ color: 'var(--danger-text)' }}>
                {reason}
              </p>
            )}
            {running && (
              <div
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-button)] border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3 text-sm"
                role="status"
              >
                <span className="min-w-0 flex-1">
                  REAPER is running with a project linked to <b>{running.name}</b>.{runningListed && ' Its row is marked below.'}
                </span>
                {!runningListed && (
                  <Button
                    variant="secondary"
                    aria-label={`Open ${running.name}`}
                    onClick={() => void openRecent({ path: running.path, name: running.name, lastOpened: '', pinned: false })}
                    disabled={busy}
                  >
                    Open
                  </Button>
                )}
              </div>
            )}
            <Panel title="Pinned and recent" flush>
              <div tabIndex={-1} ref={listRef} className="focus:outline-none">
                {recentsFailed ? (
                  <p className="p-4 text-sm" style={{ color: 'var(--danger-text)' }}>
                    Couldn&apos;t load recent projects.
                  </p>
                ) : !recentsLoaded ? null : visible.length === 0 ? (
                  // An empty list offers the way forward where the eye is, not only in the header row (XPJ-8).
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm">
                    <p className="min-w-0 flex-1" style={{ color: 'var(--text-muted)' }}>
                      No recent projects yet.
                    </p>
                    <Button variant="secondary" onClick={() => setNewProjectOpen(true)} disabled={busy}>
                      New project
                    </Button>
                  </div>
                ) : (
                  <>
                    {[
                      { label: 'Pinned', rows: pinnedRows },
                      { label: 'Recent', rows: recentRows },
                    ]
                      .filter((group) => group.rows.length > 0)
                      .map((group) => (
                        <section key={group.label} aria-labelledby={`picker-${group.label}`} className="border-t border-[var(--border)] first:border-t-0">
                          {pinnedRows.length > 0 && (
                            <SectionLabel as="h3" id={`picker-${group.label}`} className="block px-4 pt-3 pb-1">
                              {group.label}
                            </SectionLabel>
                          )}
                          <ul aria-labelledby={pinnedRows.length > 0 ? `picker-${group.label}` : undefined}>
                            {group.rows.map((entry) => {
                              const open = isOpen(entry.path);
                              const inDaw = running !== null && isSameProject(running.path, entry.path);
                              const mark = open ? (inDaw ? 'Open here and in REAPER now' : 'Open here now') : inDaw ? 'Open in REAPER now' : '';
                              return (
                                <li
                                  key={entry.path}
                                  data-just-changed={restored.changed === entry.path ? '' : undefined}
                                  aria-current={mark ? 'true' : undefined}
                                  className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--border)] px-4 py-[0.8125rem] first:border-t-0 sm:flex-nowrap ${mark ? 'bg-[var(--accent-soft)] shadow-[inset_3px_0_0_var(--accent)]' : ''} ${restored.changed === entry.path ? CHANGE_HIGHLIGHT_CLASSES : ''}`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="flex size-9 flex-none items-center justify-center rounded-[var(--radius-button)] bg-[var(--surface-2)] text-[var(--text-muted)] max-sm:hidden"
                                  >
                                    <FontAwesomeIcon icon={faBook} />
                                  </span>
                                  {/* Below sm the name takes the whole first line and the date and buttons wrap under it, so the name is readable (XPJ-2). */}
                                  <div className="min-w-0 flex-1 max-sm:basis-full">
                                    <div className="truncate font-semibold" title={entry.name}>
                                      {entry.name}
                                    </div>
                                    {mark && <div className="text-xs text-[var(--accent-strong)]">{mark}</div>}
                                    <div className="truncate font-['IBM_Plex_Mono',ui-monospace,monospace] text-sm text-[var(--text-muted)]" title={entry.path}>
                                      {entry.path}
                                    </div>
                                  </div>
                                  <span className="flex-none text-sm text-[var(--text-muted)] max-sm:mr-auto">{recentWhen(entry.lastOpened, now)}</span>
                                  <Button variant="secondary" aria-label={`Open ${entry.name}`} onClick={() => void openRecent(entry)} disabled={busy}>
                                    Open
                                  </Button>
                                  <IconButton
                                    action={entry.pinned ? 'unpin' : 'pin'}
                                    label={`${entry.pinned ? 'Unpin' : 'Pin'} ${entry.name}`}
                                    aria-pressed={entry.pinned}
                                    // Pinned reads louder than unpinned: the glyph takes the accent, not the muted grey on the accent tint (R4SM-16).
                                    className="aria-pressed:text-[var(--accent-strong)]"
                                    onClick={() => void togglePin(entry)}
                                  />
                                  <IconButton
                                    ref={(node) => {
                                      if (node) removeButtonRefs.current.set(entry.path, node);
                                      else removeButtonRefs.current.delete(entry.path);
                                    }}
                                    label={`Remove ${entry.name} from recent projects`}
                                    data-row-remove
                                    onClick={(event) => removal.remove(event, () => removeRecent(entry))}
                                  >
                                    <FontAwesomeIcon icon={faXmark} />
                                  </IconButton>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      ))}
                  </>
                )}
              </div>
            </Panel>
            <p className="text-sm text-[var(--text-muted)]">Project files stay in the folder you choose.</p>
          </div>
          {newProjectOpen && <NewProjectDialog onClose={() => setNewProjectOpen(false)} onCreated={projectCreated} />}
        </main>
      </div>
    </CommandScope>
  );
}
