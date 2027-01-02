import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';
import { KeyAlternatives, KeyChord } from '../primitives/KeyCap';
import type { CommandDescriptor } from '../../input/commands.catalog';
import { codeLabel, gestureKeys, nonKeyHints, type FooterSurface } from '../../input/hints';
import { CommandScope, useCommandRegistry } from '../../input/router';
import type { Scope } from '../../input/scopes';
import { commandsFor } from '../../input/surfaces';
import { useUserKeymap } from '../../input/useUserKeymap';

// Grouped the same way the Keyboard & pedals Settings panel groups them. This order is display-only, unrelated to
// `SCOPE_PRIORITY` (router.tsx), which orders scopes by specificity for gesture lookup, not for reading.
const SCOPE_ORDER: readonly Scope[] = ['global', 'page', 'booth', 'dialog'];
// In the Booth its own rows lead (Record or stop is what the narrator opened the sheet for).
// The pages whose commands carry their own group in the catalogue, by that group's label, and the path of the page that runs them (`pageOfPath`).
const PAGE_OF_GROUP: Readonly<Record<string, string>> = {
  Editing: '/editing',
  Proof: '/proof',
  Script: '/script',
  'Story Bible': '/story-bible',
};
// The chapter keys sit in Editing's group (Settings lists them there) and run on every page with a chapter stepper (#4395).
const CHAPTER_KEY_PAGES: readonly string[] = ['/editing', '/master', '/pickups', '/script'];
// The bookmark keys are global (the Booth shuts page rows off) but only these two pages run them (#4995).
const BOOKMARK_PAGES: readonly string[] = ['/script', '/booth'];
// Booth keys that work only while a pickup session runs: the sheet lists them only then.
const SESSION_KEYS: ReadonlySet<string> = new Set(['booth.pickup.next', 'booth.pickup.prev']);
/** Whether the sheet lists a row on a page: a page-scope row of a page's own group only there, the Booth's rows only on the Booth and its companion, the bookmark rows where bookmarks are, every other row (global, Go to) on every page. */
export function rowShowsOn(command: CommandDescriptor, onPage: string): boolean {
  if (command.scope === 'booth') return onPage === '/booth' || onPage === '/companion';
  if (command.group === 'Bookmarks') return BOOKMARK_PAGES.includes(onPage);
  if (command.id === 'project.back') return onPage === '/';
  if (command.id === 'editing.chapter.next' || command.id === 'editing.chapter.prev') return CHAPTER_KEY_PAGES.includes(onPage);
  return !(command.scope === 'page' && command.group && PAGE_OF_GROUP[command.group] !== undefined && PAGE_OF_GROUP[command.group] !== onPage);
}

/** `rowShowsOn`, less what nothing runs now (the session keys anywhere; on the Companion, any key): what the sheet lists and the page's first-time guide hands on. */
export function rowRunsOn(command: CommandDescriptor, onPage: string, has: (id: CommandDescriptor['id']) => boolean): boolean {
  const onlyIfRun = onPage === '/companion' || SESSION_KEYS.has(command.id);
  return rowShowsOn(command, onPage) && (!onlyIfRun || has(command.id));
}

// The Companion's two Booth keys say what they do there, as its own Hotkeys list does: it does not record (#4995).
const COMPANION_LABELS: Readonly<Record<string, string>> = { 'reading.toggle': 'Play or pause', 'booth.exit': 'Full app (press twice)' };

// Keys a list handles itself, on the line that has the keyboard: not commands, so they cannot be changed in Settings. By the page that holds the list.
const LIST_KEYS: Readonly<Record<string, { heading: string; rows: readonly { label: string; codes: readonly string[] }[] }>> = {
  '/pickups': {
    heading: 'On a line of the list',
    rows: [
      { label: 'Previous or next line', codes: ['ArrowUp', 'ArrowDown'] },
      { label: 'A page of lines up or down', codes: ['PageUp', 'PageDown'] },
      { label: 'First or last line', codes: ['Home', 'End'] },
      { label: 'Include the line in the session, or leave it out', codes: ['Space'] },
      { label: 'Open the line in the Booth', codes: ['Enter'] },
      { label: 'Close what is open under the line', codes: ['Escape'] },
    ],
  },
};

const BOOTH_FIRST: readonly Scope[] = ['booth', 'global', 'page', 'dialog'];
const SCOPE_LABEL: Record<Scope, string> = { global: 'Global', page: 'Page', booth: 'Booth', dialog: 'Dialog' };

const HEADING_CLASS = 'mb-2 text-[0.75rem] font-semibold tracking-[0.04em] text-[var(--text-muted)] uppercase';
const ROW_CLASS = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1';
const KEYS_CLASS = 'flex flex-wrap items-center justify-end gap-x-0 gap-y-0.5 text-xs text-[var(--text-muted)]';

const FOOTER_SURFACES: readonly FooterSurface[] = ['booth', 'proof'];

// The ways to do a command that are not keys ("Right-click" to mark the start), by the command they follow.
function extrasByCommand(): Map<string, { keys: string[]; label: string }[]> {
  const extras = new Map<string, { keys: string[]; label: string }[]>();
  for (const surface of FOOTER_SURFACES) {
    for (const { after, keys, label } of nonKeyHints(surface)) extras.set(after, [...(extras.get(after) ?? []), { keys, label }]);
  }
  return extras;
}

function groupByScope(commands: readonly CommandDescriptor[]): Partial<Record<Scope, CommandDescriptor[]>> {
  const groups: Partial<Record<Scope, CommandDescriptor[]>> = {};
  for (const command of commands) (groups[command.scope] ??= []).push(command);
  return groups;
}

// The "?" (Shift+Slash) shortcut sheet: the rows of the catalogue that list on `help` (`commandsFor`), grouped by scope,
// each with the narrator's gestures for it (their remaps over the defaults) drawn as key caps, the ways told apart by
// "or" (the mock's `help.tsx`). Its content claims the router's `dialog` scope (docs/architecture/studio-shell-and-registries.md): while it is open, a
// `global` command like Back/Forward no longer matches (`activeScopes`, router.tsx), the same way any other open dialog
// already stops them through `App.tsx`'s own `isModalOpen` check. `catalog` is for a test's fake rows.
export function ShortcutSheet({
  onClose,
  onShowAll,
  onShowGuide,
  catalog,
  onPage,
}: {
  onClose: () => void;
  onShowAll: () => void;
  /** Shows the page's first-time guide again; absent where the page has none. */
  onShowGuide?: () => void;
  catalog?: readonly CommandDescriptor[];
  /** The page the sheet was opened on, as `pageOfPath` gives it (`/booth`, `/editing`). Another page's rows (Editing's Space and Enter) do not show, and the Booth's own rows lead on the Booth. Absent: every row. */
  onPage?: string;
}) {
  const keymap = useUserKeymap(undefined, catalog);
  const all = commandsFor('help', catalog);
  // A page-scope row of a page's own group belongs to that page's path: only that page can run it, so the sheet shows it there alone.
  const registry = useCommandRegistry();
  const shown = onPage === undefined ? all : all.filter((command) => rowRunsOn(command, onPage, registry.has));
  const groups = groupByScope(shown);
  const order = onPage === '/booth' || onPage === '/companion' ? BOOTH_FIRST : SCOPE_ORDER;
  const extras = extrasByCommand();
  const list = onPage === undefined ? undefined : LIST_KEYS[onPage];

  return (
    <CommandScope kind="dialog">
      <Dialog
        dismissOnOutsidePress={true}
        takeKey="close"
        bodyLabel="Keyboard shortcuts list"
        title="Keyboard shortcuts"
        onClose={onClose}
        actionsAlign={onShowGuide ? 'between' : 'end'}
        actions={
          // Focus opens on the sheet's content, no button, so Enter there is the take key; Show all shortcuts is pressed on purpose, with a click or Shift+Enter.
          <>
            {onShowGuide && (
              <Button variant="secondary" onClick={onShowGuide}>
                Show the guide for this page
              </Button>
            )}
            <Button onClick={onShowAll}>Show all shortcuts</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {list && (
            <section>
              <h3 className={HEADING_CLASS}>{list.heading}</h3>
              <ul className="flex flex-col gap-2">
                {list.rows.map((row) => (
                  <li key={row.label} className={ROW_CLASS}>
                    <span>{row.label}</span>
                    <span className={KEYS_CLASS}>
                      <KeyAlternatives chords={row.codes.map((code) => [codeLabel(code)])} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {order
            .filter((scope) => groups[scope]?.length)
            .map((scope) => (
              <section key={scope}>
                <h3 className={HEADING_CLASS}>{SCOPE_LABEL[scope]}</h3>
                <ul className="flex flex-col gap-2">
                  {groups[scope]!.map((command) => (
                    <li key={command.id} className={ROW_CLASS}>
                      <span>{(onPage === '/companion' && COMPANION_LABELS[command.id]) || command.label}</span>
                      <span className={KEYS_CLASS}>
                        {keymap[command.id]?.length ? <KeyAlternatives chords={keymap[command.id]!.map(gestureKeys)} /> : 'No key'}
                      </span>
                      {(extras.get(command.id) ?? []).map((extra) => (
                        <span key={extra.label} className="flex basis-full items-center justify-end gap-2 text-xs text-[var(--text-muted)]">
                          <span>{extra.label}</span>
                          <KeyChord keys={extra.keys} />
                        </span>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </div>
      </Dialog>
    </CommandScope>
  );
}
