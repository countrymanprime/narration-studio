import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { describeApiError } from '../../../api/errorMessage';
import { Button } from '../../primitives/Button';
import { ConfirmDialog } from '../../primitives/ConfirmDialog';
import { handFocusAfterPress } from '../../primitives/echoGuard';
import { HelpButton } from '../../primitives/HelpButton';
import { IconButton } from '../../primitives/IconButton';
import { StatusBadge } from '../../primitives/StatusBadge';
import { TooltipTarget } from '../../primitives/Tooltip';
import { useSettingsStore } from '../data/SettingsStore';
import { useBrowserSettingsVersion } from '../../../browserSettings';
import { choiceLabel, computerValue, isAnyChanged, isBrowserChanged, isChanged, overrideValue, projectValue } from '../data/values';
import { PAGE_LABEL, PAGE_PATH, type Scope, type SettingMeta } from '../registry/types';
import { rowOf } from '../registry/rows';
import { needsProject, NEEDS_PROJECT_REASON } from '../registry/projectNeeds';
import { useHasProject } from './SettingsHost';
import { AssetNote } from './AssetNote';
import { OpenLogFolderButton } from './OpenLogFolderButton';
import { useRowReset } from './RowResetContext';
import { useLocalModelMissing } from '../data/useLocalModel';
import { useSettingsHost } from './SettingsHost';
import { useSettingsNav } from './SettingsNav';
import { ValueControl } from './ValueControl';
import { WorkerPlanNote } from './WorkerPlanNote';

const SCOPE_LABEL: Record<Scope, string> = { computer: 'This computer', project: 'This project', both: 'All projects', browser: 'This computer' };

/** Whose the setting is, and where this project differs. */
function ScopeBadge({ row, overridden }: { row: SettingMeta; overridden: boolean }) {
  return (
    <span data-scope={row.scope} className={row.scope === 'project' ? 'text-[var(--accent-strong)]' : ''}>
      {SCOPE_LABEL[row.scope]}
      {overridden && <b className="font-semibold text-[var(--accent-strong)]"> · overridden here</b>}
    </span>
  );
}

/** The pages that read this setting; each link goes there. The setting is changed here, once. */
function UsedBy({ row }: { row: SettingMeta }) {
  const { go } = useSettingsNav();
  const hasProject = useHasProject();
  if (row.used.length === 0) return null;
  // With no project open the pages are not there to go to: they are named, not linked.
  if (!hasProject) return <span>Used by {row.used.map((page) => PAGE_LABEL[page]).join(', ')}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      <span>Used by</span>
      {row.used.map((page) => (
        <Button
          key={page}
          variant="link"
          size="sm"
          data-used={page}
          aria-label={`Used by ${PAGE_LABEL[page]}. Go to ${PAGE_LABEL[page]}`}
          onClick={() => go(PAGE_PATH[page])}
        >
          {PAGE_LABEL[page]}
        </Button>
      ))}
    </span>
  );
}

// A label column and a control column (docs/design/design-system.md#settings-rows): stacked in a narrow page, a fixed 12 rem label column
// from 761 px of page width, `minmax(12rem,16rem)` from 860 (a width in `layoutBreakpoints.ts`). Two equal halves left a tall control's left half empty and pushed every
// control a different distance from its label (alignment audit cause E). Stacked, 12 px part the meta line from the control under it (R3SE2-15).
/** A control another switch governs says why it is off in its hint, as a disabled control does; the wrapper stays so the control is not drawn again. */
function Governed({ by, reason, children }: { by: SettingMeta['governedBy']; reason: string; children: ReactNode }) {
  if (!by) return children;
  return (
    <TooltipTarget className="flex w-full max-w-80 min-w-0" text={reason}>
      {children}
    </TooltipTarget>
  );
}

/** "Saved", fading after a moment; the caller keys it by the save, so the next save of the same row starts it again. */
function SavedWord() {
  return <span className="flex-none text-[0.8125rem] text-[var(--ok-text)] motion-ok:animate-[settings-saved_2.5s_forwards]">Saved</span>;
}

/** The first control of the override line: this project's own control, or the button that gives it one. */
const FIRST_CONTROL = 'select, [role="switch"], [role="combobox"], input:not([type="hidden"]):not([aria-hidden="true"]), button';

const SETTING_ROW_GRID =
  'grid gap-x-8 gap-y-3 @min-[761px]:gap-y-1.5 @min-[761px]:grid-cols-[12rem_minmax(0,1fr)] @min-[860px]:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]';
const CELL = `${SETTING_ROW_GRID} border-t border-[var(--border)] px-5 py-4 first:border-t-0`;

/**
 * One setting: what it is, whose it is, who reads it, and its control. A change applies at once; a changed row says so in words and can be
 * reset; a row that allows a project override shows whether this project uses the computer value or its own. A row with `children` draws
 * that control instead of the host field's (the setting is more than one value); a `wide` one draws it under the label across the whole row,
 * for a table or a form that needs the width (alignment audit XSE2-4, XSE2-11).
 */
// Rows whose body already carries its own way back: the layout, sync, zoom and order controls draw a Reset beside them, the tips row's button is
// the reset, and the shortcut list has Reset all to defaults.
const OWN_RESET = new Set(['daw.layout', 'daw.sync', 'look.zoom', 'look.entrySort', 'app.tips', 'keys.map']);

/**
 * Rows with a body of their own whose one value is this computer's host field and nothing else: Changed and Reset work for them as
 * for a plain field. Not every custom body over a field: the microphone row has a second setting, and the voice sample rows
 * write the project's value, so the computer's field does not say whether they changed.
 */
const OWN_FIELD: ReadonlySet<string> = new Set(['project.speakerFallback']);

export function SettingRowView({ row, children, flash, wide }: { row: SettingMeta; children?: ReactNode; flash?: boolean; wide?: boolean }) {
  const store = useSettingsStore();
  const hasProject = useHasProject();
  // No project open: the row stays, says what it waits for, and its control is off. Its body is not drawn at all, so nothing in it can ask the
  // host for a project that is not there.
  const waiting = !hasProject && needsProject(row);
  const uid = useId();
  const [asking, setAsking] = useState<string>();
  // An Override on a number that is not set yet has no value to copy, so it opens an empty project box and saves nothing until one is typed.
  const [opening, setOpening] = useState(false);
  // A Reset while its save is slow would send another save per press and leave the row Changed with no mark (#3231).
  const [resetting, setResetting] = useState(false);
  const { global, project } = store.fieldsOf(row);
  const controlId = `set-${row.id}`;
  const error = store.rowErrors[row.id];
  const hasCustom = children !== undefined;
  const rowEl = useRef<HTMLDivElement>(null);
  // Override for this project and Use computer setting are gone once pressed: the keyboard goes to what took their place.
  const overrideEl = useRef<HTMLDivElement>(null);
  const [focusNext, setFocusNext] = useState<'own' | 'follow' | null>(null);
  const ownReset = useRowReset(row.id);
  const { notify } = useSettingsHost();
  // A custom body in OWN_FIELD is put back as any field is: its saved value cleared.
  const reset = ownReset ?? (hasCustom && OWN_FIELD.has(row.id) ? () => store.write(row, 'global', null) : undefined);
  const comp = computerValue(row, global);
  const own = overrideValue(row, project);
  // A custom body has no host field to compare, except a row this window keeps, which has its own reader.
  useBrowserSettingsVersion();
  // A custom body in OWN_FIELD (a switch that can be off with a reason) is changed when its field is.
  const changed = hasCustom
    ? isBrowserChanged(row) || store.customChanged.has(row.id) || (OWN_FIELD.has(row.id) && global !== undefined && isChanged(row, global))
    : isAnyChanged(row, global, project, store.customChanged);
  const showsOwn = own !== undefined || opening;
  // Override and Use computer setting stay on screen while their save is out: a second press then sends nothing.
  const switching = useRef(false);
  const once = (save: () => Promise<unknown>) => {
    if (switching.current) return undefined;
    switching.current = true;
    return save().finally(() => {
      switching.current = false;
    });
  };
  useEffect(() => {
    if (focusNext === null || (focusNext === 'own') !== showsOwn) return;
    setFocusNext(null);
    const active = document.activeElement;
    // A narrator who has moved on to another control keeps it.
    if (active && active !== document.body && !rowEl.current?.contains(active)) return;
    const control = overrideEl.current?.querySelector<HTMLElement>(FIRST_CONTROL);
    // The second Enter of a double press must not press what the keyboard just landed on.
    if (control) handFocusAfterPress(control);
  }, [focusNext, showsOwn]);
  // A rejected value shows its reason, not a Saved mark left over from the last good one: the fade that hides the mark is a motion animation, so under reduced motion nothing else would.
  const saved = store.saved?.row === row.id && !store.rowErrors[row.id];
  const heavy = hasCustom || !global ? undefined : row.heavy?.(comp);
  // A row another switch governs is off while that switch is, and says so (CS-B4).
  const governor = row.governedBy ? rowOf(row.governedBy.row) : undefined;
  // It follows what that switch shows, not only what is saved: with no local model to use, the switch is off whatever was saved.
  const modelMissing = useLocalModelMissing(Boolean(row.governedBy?.needsLocalModel));
  const governedOff = Boolean(governor) && (Boolean(modelMissing) || store.fieldsOf(governor!).global?.effectiveValue !== 'true');
  const governedReason = governedOff ? (modelMissing ?? row.governedBy!.reason) : '';
  const describedBy = `${uid}d${waiting ? ` ${uid}p` : ''}${governedOff ? ` ${uid}g` : ''}${heavy ? ` ${uid}h` : ''}${error ? ` ${uid}e` : ''}`;

  /** What the host is sent: a value equal to the default clears the setting instead of pinning it, an emptied number is "not set". */
  const toSend = (value: string, scope: 'global' | 'project'): string | null => {
    if (value === '' && global?.kind === 'number') return null;
    return scope === 'global' && value === row.def ? null : value;
  };
  /** Resolves to whether the host kept the value. */
  const commit = (value: string, scope: 'global' | 'project') => store.write(row, scope, toSend(value, scope));
  /** For a write that may take the row out of the list (Changed, In this project): once it ends, a row that is gone hands focus to a neighbour, or the page heading. */
  const keepPlace = (save: Promise<unknown>, after?: (el: HTMLDivElement) => void) => {
    const el = rowEl.current;
    const next = el?.nextElementSibling ?? el?.previousElementSibling;
    void save.finally(() => {
      setTimeout(() => {
        if (el?.isConnected) after?.(el);
        else (next?.isConnected ? (next as HTMLElement) : document.getElementById('settings-heading'))?.focus({ preventScroll: true });
      });
    });
  };
  /** Returns the save it started, so the control can show the value as on its way; nothing when the value is refused here or first asked about. */
  const apply = (value: string, scope: 'global' | 'project'): void | Promise<boolean> => {
    const problem = row.check?.(value);
    store.setRowError(row.id, problem);
    if (problem) return undefined;
    if (row.costly && scope === 'global') {
      setAsking(value);
      return undefined;
    }
    return commit(value, scope);
  };
  const defaultLabel = global?.kind === 'choice' ? choiceLabel(row, row.def) : row.def || 'empty';
  const kindOf = (rowId: string): string => {
    const other = rowOf(rowId);
    return other ? computerValue(other, store.fieldsOf(other).global) : '';
  };

  return (
    <div
      className={`${CELL} relative scroll-mt-24 outline-none ${flash ? 'bg-[var(--accent-soft)]' : ''}`}
      ref={rowEl}
      tabIndex={-1}
      data-row={row.id}
      data-changed={changed ? 'true' : undefined}
      data-scope={row.scope}
      data-needs-project={waiting ? 'true' : undefined}
    >
      {/* The bar runs the row's full height, so it marks the row instead of interrupting the card's edge (R3SE1-16, XSE2-34). */}
      {changed && <span aria-hidden="true" data-changed-bar className="absolute inset-y-0 left-0 w-[3px] bg-[var(--info)]" />}
      <div className="flex min-w-0 flex-col gap-[3px]">
        {/* The title line is as tall as the Changed badge with or without it, so a switch beside it stays level (XSE1-22, XSE2-34). */}
        <span data-title-line className="flex min-h-6 flex-wrap items-center gap-2">
          <label htmlFor={hasCustom || row.fact ? undefined : controlId} id={`${uid}l`} className="text-[0.9375rem] font-semibold">
            {row.label}
          </label>
          {row.more && <HelpButton label={`About ${row.label}`}>{row.more}</HelpButton>}
          {changed && <StatusBadge tone="info" label="Changed" />}
        </span>
        <span id={`${uid}d`} className="max-w-[60ch] text-[0.8125rem] text-[var(--text-muted)]">
          {waiting ? row.desc.replace(/\bthis project(?:’|')s\b/gi, 'a project’s').replace(/\bthis project\b/gi, 'a project') : row.desc}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[0.78rem] text-[var(--text-muted)]">
          <ScopeBadge row={row} overridden={own !== undefined} />
          <UsedBy row={row} />
          {/* Every "also" is a page's or the shell's control, which a narrator with no project does not have. */}
          {row.also && hasProject && <span>Also set in {row.also}</span>}
        </span>
      </div>
      <div className={`flex max-w-full min-w-0 flex-col items-start gap-2 ${wide ? 'col-span-full' : ''}`} data-row-body={wide ? 'wide' : undefined}>
        {waiting && (
          <span id={`${uid}p`} className="text-[0.8125rem] text-[var(--text-muted)]">
            {NEEDS_PROJECT_REASON}
          </span>
        )}
        {waiting ? null : hasCustom ? (
          reset && !OWN_RESET.has(row.id) ? (
            // The wrapper stays whether or not the row is changed, so the body keeps its place and its state when the Reset appears.
            <div data-control-line className="flex w-full min-w-0 flex-wrap items-center gap-1.5">
              {children}
              {changed && (
                <IconButton
                  action="undo"
                  label={`Reset ${row.label} to its default`}
                  className="border-transparent"
                  pending={resetting}
                  onClick={() => {
                    setResetting(true);
                    void Promise.resolve(reset())
                      .catch((failure: unknown) => notify(`${row.label} could not be reset: ${describeApiError(failure)}`, 'error'))
                      // The button is gone once the row is back at its default; keep the place instead of dropping to the page.
                      .finally(() => {
                        setResetting(false);
                        rowEl.current?.focus();
                      });
                  }}
                />
              )}
            </div>
          ) : (
            children
          )
        ) : global ? (
          <>
            {/* The row of the control and its Reset takes the column's width, so the control's own `w-full` has a width to resolve against.
                Saved shows beside Reset, where the change was made (XSE1-22). */}
            <div data-control-line className="flex w-full min-w-0 flex-nowrap items-center gap-1.5">
              {row.fact ? (
                <span id={controlId} data-fact={row.id} className="min-w-0 text-[0.9375rem] [overflow-wrap:anywhere]">
                  {choiceLabel(row, comp)}
                </span>
              ) : (
                <Governed by={row.governedBy} reason={governedReason}>
                  <ValueControl
                    row={row}
                    field={global}
                    id={controlId}
                    value={comp}
                    which={row.scope === 'both' ? 'all projects' : undefined}
                    describedBy={describedBy}
                    invalid={Boolean(error)}
                    disabled={governedOff}
                    onChange={(value) => apply(value, 'global')}
                  />
                </Governed>
              )}
              {/* A warning on the value chosen, beside the control so it takes no line of its own. */}
              {heavy && (
                <span data-heavy={row.id} className="inline-flex flex-none items-center gap-1.5">
                  <StatusBadge tone="warning" label="Heavy" />
                  <HelpButton label={`Why ${row.label} is heavy`}>{heavy}</HelpButton>
                </span>
              )}
              {/* Before Reset, so it does not move when Reset comes and goes. */}
              {row.beside === 'logFolder' && <OpenLogFolderButton />}
              {isChanged(row, global) && (
                <IconButton
                  action="undo"
                  label={`Reset ${row.label} to ${defaultLabel}`}
                  className="border-transparent"
                  pending={resetting}
                  onClick={() => {
                    setResetting(true);
                    const write = store.write(row, 'global', null).finally(() => setResetting(false));
                    keepPlace(write, (el) => el.focus({ preventScroll: true }));
                  }}
                />
              )}
              {saved && store.saved?.scope !== 'project' && <SavedWord key={store.saved?.n} />}
            </div>
            {/* Read with the control; a pointer reads it in the control's hint. */}
            {row.governedBy && (
              <span id={`${uid}g`} data-governed-off={governedOff ? row.id : undefined} className="sr-only">
                {governedReason}
              </span>
            )}
            {global.kind === 'choice' && <AssetNote row={row} value={comp} kindOf={kindOf} />}
            {row.scope === 'both' && !hasProject && (
              <div className="text-[0.8125rem] text-[var(--text-muted)]" data-override-waits={row.id}>
                Open a project to give it a value of its own.
              </div>
            )}
            {row.scope === 'both' && project && hasProject && (
              <div
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.8125rem] text-[var(--text-muted)]"
                data-override={own !== undefined ? row.id : undefined}
                ref={overrideEl}
              >
                {showsOwn ? (
                  <>
                    <b className="font-semibold text-[var(--accent-strong)]">This project uses</b>
                    <ValueControl
                      row={row}
                      field={project}
                      id={`${controlId}-p`}
                      value={projectValue(row, global, project)}
                      which="this project"
                      describedBy={describedBy}
                      onChange={(value) => apply(value, 'project')}
                    />
                    <Button
                      variant="link"
                      size="sm"
                      aria-label={`Use computer setting for ${row.label}`}
                      onClick={() => {
                        const save = once(() => store.write(row, 'project', null).then((kept) => kept && setFocusNext('follow')));
                        if (!save) return;
                        setOpening(false);
                        keepPlace(save);
                      }}
                    >
                      Use computer setting
                    </Button>
                    {global.kind === 'choice' && <AssetNote row={row} value={own ?? comp} kindOf={kindOf} />}
                  </>
                ) : (
                  <>
                    <span>This project uses the computer setting.</span>
                    <Button
                      variant="link"
                      size="sm"
                      aria-label={`Override for this project: ${row.label}`}
                      onClick={() => {
                        if (comp === '' && global.kind === 'number') {
                          setOpening(true);
                          setFocusNext('own');
                        } else void once(() => commit(comp, 'project').then((kept) => kept && setFocusNext('own')));
                      }}
                    >
                      Override for this project
                    </Button>
                  </>
                )}
                {saved && store.saved?.scope === 'project' && <SavedWord key={store.saved.n} />}
              </div>
            )}
          </>
        ) : (
          <span className="text-[0.8125rem] text-[var(--text-muted)]">
            {store.readError.global ? 'Its value has not been read.' : 'This setting is not offered by this version of the app.'}
          </span>
        )}
        {row.effect && <span className="text-[0.8125rem] text-[var(--text-muted)]">{row.effect}</span>}
        {row.live === 'workerPlan' && global && <WorkerPlanNote value={own ?? comp} again={store.saved?.n} />}
        {saved && (hasCustom || !global) && <SavedWord key={store.saved?.n} />}
      </div>
      {/* The reason a value was refused or is heavy, for the control's description. It is told to the eye by the toast and the "?" beside the Heavy badge. */}
      <span id={`${uid}h`} className="sr-only">
        {heavy}
      </span>
      <span id={`${uid}e`} className="sr-only">
        {error}
      </span>
      {asking !== undefined && row.costly && (
        <ConfirmDialog
          title={row.costly.title}
          body={row.costly.body}
          confirmLabel={row.costly.confirm}
          confirm={() => {
            void commit(asking, 'global');
            setAsking(undefined);
          }}
          cancel={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}
