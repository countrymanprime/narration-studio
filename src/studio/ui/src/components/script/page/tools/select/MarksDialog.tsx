import { useEffect, useRef, useState } from 'react';
import { MARK_COLOURS, MARK_STYLES, MARK_TYPE_NAME_MAX, type MarkColour, type MarkStyle, type MarkType } from '../../../../../api/contracts/marks';
import { HANDS_BACK_MS } from '../../../../../studio/drafts/exitGuard';
import { overlay } from '../../../../../overlay/overlayService';
import { Button } from '../../../../primitives/Button';
import { Checkbox } from '../../../../primitives/Checkbox';
import { ConfirmDialog } from '../../../../primitives/ConfirmDialog';
import { ColourField, type ColourChoice } from '../../../../primitives/ColourField';
import { Dialog } from '../../../../primitives/Dialog';
import { Icon } from '../../../../primitives/Icon';
import { IconButton } from '../../../../primitives/IconButton';
import { SectionLabel } from '../../../../primitives/SectionLabel';
import { Select } from '../../../../primitives/Select';
import { Swatch } from '../../../../primitives/Swatch';
import { TextField } from '../../../../primitives/TextField';
import { useMarks } from '../../data/useScriptData';
import { markSwatch } from '../../rail/threads/markSwatch';
import { plural } from '../../../../../plural';
import { useRowRemoval } from '../../../../../hooks/useRowRemoval';

const COLOUR_LABELS: Record<MarkColour, string> = { copper: 'Copper', info: 'Blue', ok: 'Green', warn: 'Amber', bad: 'Red', violet: 'Violet' };
const COLOUR_CHOICES: readonly ColourChoice<MarkColour>[] = MARK_COLOURS.map((value) => ({ value, token: markSwatch(value), name: COLOUR_LABELS[value] }));
const STYLE_LABELS: Record<MarkStyle, string> = {
  highlight: 'Highlight',
  underline: 'Underline',
  double: 'Double line',
  dotted: 'Dotted',
  wavy: 'Wavy',
  box: 'Box',
};
// One grid for the column heads and every mark (the rows are subgrids of it, so the heads sit over their columns whatever the
// Asks and remove cells hold): swatch, name, colour, line, Asks, remove. Below 640 px a mark takes two lines, swatch, name and
// remove on the first, colour, line and Asks under the name, so remove never drops onto a line of its own.
const GRID = 'grid gap-x-2 grid-cols-[18px_minmax(8rem,1fr)_7.5rem_8.5rem_auto_auto] max-[639px]:grid-cols-[18px_minmax(0,1fr)_minmax(0,1fr)_auto_auto]';
const ROW_GRID = 'col-span-full grid grid-cols-subgrid items-center gap-y-2';
const NARROW = {
  name: 'max-[639px]:col-span-3',
  colour: 'max-[639px]:col-start-2 max-[639px]:row-start-2',
  line: 'max-[639px]:col-start-3 max-[639px]:row-start-2',
  asks: 'max-[639px]:col-span-2 max-[639px]:col-start-4 max-[639px]:row-start-2',
  remove: 'max-[639px]:col-start-5 max-[639px]:row-start-1',
};
const ASKS_HINT = 'Tracks a reply, like a question for the author';
export const KEEP_ONE = 'Keep at least one mark.';

/** The types on show, each with the id its row is keyed by, and how many ids have been handed out. */
type Rows = { types: MarkType[]; ids: number[]; made: number };

/**
 * `next` on show, each type keeping the row it had. A type is its key; a new mark has none until the host answers its save, so a type with no
 * key, or with a key not seen before, takes the row of a mark that was waiting for one, in order. A row keyed by the type's key would be
 * thrown away and drawn again when that answer came, which closes whatever the narrator had open in it (its colour swatches).
 */
function rowsFor(before: Rows, next: MarkType[]): Rows {
  const keyed = new Map(before.types.flatMap((type, index) => (type.key ? [[type.key, before.ids[index]!] as const] : [])));
  const waiting = before.ids.filter((_, index) => !before.types[index]!.key);
  let made = before.made;
  const ids = next.map((type) => (type.key ? keyed.get(type.key) : undefined) ?? waiting.shift() ?? made++);
  return { types: next, ids, made };
}

export type SaveMarkTypes = (types: MarkType[], removeUses: boolean) => Promise<MarkType[] | null>;

/**
 * "Define how you mark up" (the mock's `MarksDialog`): each type's name, colour, line and Asks under named columns, a remove button,
 * and Add a mark.
 * Every change is saved at once through `saveMarkTypes`, which answers the types as the host now has them (a new type has its
 * key) or null when the host refused. Removing a type that marks use asks once, "Remove N uses too?", then removes its marks too.
 * At least one type is kept.
 */
export function MarksDialog({ saveMarkTypes, onClose }: { saveMarkTypes: SaveMarkTypes; onClose: () => void }) {
  const { types: stored, marks } = useMarks();
  const [{ types, ids }, setRows] = useState<Rows>(() => rowsFor({ types: [], ids: [], made: 0 }, stored));
  const setTypes = (next: MarkType[]): void => setRows((rows) => rowsFor(rows, next));
  const [sure, setSure] = useState<string | null>(null);
  const saved = useRef(stored);
  // Changes can follow each other faster than the host answers (an arrow key held across the colours saves each step). Each save has a turn:
  // an answer older than one already kept is dropped, and the rows are redrawn from the host only when the newest save has answered, so a late
  // answer never puts an earlier choice back under the narrator's hand.
  const turns = useRef({ sent: 0, answered: 0, kept: 0 });
  // Names typed and not sent yet, by mark key: Enter leaves the narrator in the box, so the host's answer and the re-read after it must not put the sent name
  // back over what is being typed (#3495).
  const typed = useRef(new Map<string, string>());
  // A Save from the question that the host has not answered.
  const saving = useRef(false);
  // A late answer to that Save must not close a dialog opened since.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const keepTyped = (fromHost: MarkType[]): MarkType[] =>
    fromHost.map((row) => {
      const name = typed.current.get(row.key);
      return name === undefined ? row : { ...row, name };
    });
  useEffect(() => {
    saved.current = stored;
    if (turns.current.answered === turns.current.sent) setTypes(keepTyped(stored));
  }, [stored]);
  const rows = useRowRemoval();
  const used = (key: string): number => marks.filter((mark) => mark.type === key).length;

  const [asking, setAsking] = useState(false);
  // While the question is up the name box has lost focus to it, and that is not leaving the box: nothing is saved until it is answered.
  const held = useRef(false);
  const commitName = (type: MarkType) => {
    if (held.current) return;
    if (type.name !== stored.find((row) => row.key === type.key)?.name) void commit(types);
  };
  const commit = async (next: MarkType[], removeUses = false): Promise<boolean> => {
    const turn = ++turns.current.sent;
    typed.current.clear();
    setTypes(next);
    const answer = await saveMarkTypes(next, removeUses);
    turns.current.answered += 1;
    if (answer && turn > turns.current.kept) {
      turns.current.kept = turn;
      saved.current = answer;
    }
    if (turn === turns.current.sent) setTypes(keepTyped(saved.current));
    return answer !== null;
  };
  const edit = (index: number, change: Partial<MarkType>): Promise<boolean> => commit(types.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const rename = (index: number, name: string): void => {
    const key = types[index]?.key;
    if (key) typed.current.set(key, name);
    setRows((rows) => ({ ...rows, types: rows.types.map((row, i) => (i === index ? { ...row, name } : row)) }));
  };
  // A rename commits when its field is left. Escape and Back close the dialog with the field not left, so a name typed there is asked about (#4826).
  const close = (): void => {
    // Closing now would drop the name if the host then refuses it; Done still closes, so a host that never answers holds nobody.
    if (saving.current) return;
    const unsent = [...typed.current].some(([key, name]) => name !== stored.find((row) => row.key === key)?.name);
    if (!unsent) return onClose();
    held.current = true;
    setAsking(true);
  };
  const keepEditing = (): void => {
    held.current = false;
    setAsking(false);
  };
  // The question hands the keyboard back into the dialog before the dialog goes, so it lands on what opened it; closed in the same pass it lands on the page.
  const handedBack = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, HANDS_BACK_MS));
  const discard = (): void => {
    // `held` stays, so the box that takes the keyboard back saves nothing on the way out.
    setAsking(false);
    void handedBack().then(() => mounted.current && onClose());
  };
  const saveAndClose = async (): Promise<void> => {
    keepEditing();
    const names = [...typed.current];
    saving.current = true;
    const [kept] = await Promise.all([commit(types).finally(() => (saving.current = false)), handedBack()]);
    if (kept && typed.current.size === 0 && mounted.current) return onClose();
    if (kept) return;
    // The host refused (it has said why): the name stays in its box, unless more was typed meanwhile.
    for (const [key, name] of names) if (!typed.current.has(key)) typed.current.set(key, name);
    setTypes(keepTyped(saved.current));
  };
  const remove = (type: MarkType): void => {
    if (types.length < 2) {
      overlay.toast(KEEP_ONE);
      return;
    }
    if (used(type.key) && sure !== type.key) {
      setSure(type.key);
      return;
    }
    setSure(null);
    void commit(
      types.filter((row) => row.key !== type.key),
      used(type.key) > 0,
    );
  };

  return (
    <>
      <Dialog
        dismissOnOutsidePress={true}
        title="Define how you mark up"
        onClose={close}
        actionsAlign="end"
        actions={<Button onClick={() => (saving.current ? onClose() : close())}>Done</Button>}
      >
        <div ref={rows.ref} className="contents">
          <div className={GRID}>
            <div aria-hidden="true" className={`${ROW_GRID} mb-1.5 max-[639px]:hidden`}>
              <SectionLabel className="col-start-2">Name</SectionLabel>
              <SectionLabel>Colour</SectionLabel>
              <SectionLabel>Line</SectionLabel>
              <SectionLabel>Asks</SectionLabel>
            </div>
            <ul className={`${ROW_GRID} m-0 list-none gap-y-2 p-0`}>
              {types.map((type, index) => (
                <li key={ids[index]} className={ROW_GRID}>
                  <span data-testid="mark-swatch" className="inline-flex">
                    <Swatch colour={markSwatch(type.colour)} size={18} />
                  </span>
                  <div className={`min-w-0 ${NARROW.name}`}>
                    <TextField
                      label="Mark name"
                      value={type.name}
                      maxLength={MARK_TYPE_NAME_MAX}
                      // A new mark has no key until the host answers, and a name typed before then is lost when it does.
                      readOnly={!type.key}
                      onChange={(name) => rename(index, name)}
                      onBlur={() => commitName(type)}
                      onEnter={() => commitName(type)}
                    />
                  </div>
                  <ColourField
                    mode="palette"
                    form="popover"
                    label="Colour"
                    className={`w-full ${NARROW.colour}`}
                    choices={COLOUR_CHOICES}
                    value={type.colour}
                    onChange={(colour) => {
                      if (colour) void edit(index, { colour });
                    }}
                  />
                  <Select
                    label="Line"
                    fullWidth
                    className={NARROW.line}
                    value={type.style}
                    onChange={(style) => void edit(index, { style: style as MarkStyle })}
                    options={MARK_STYLES.map((value) => ({ value, label: STYLE_LABELS[value] }))}
                  />
                  <div className={NARROW.asks} title={ASKS_HINT}>
                    <Checkbox checked={type.asks} onChange={(asks) => void edit(index, { asks })}>
                      Asks
                    </Checkbox>
                  </div>
                  <div className={`justify-self-end ${NARROW.remove}`}>
                    {sure === type.key ? (
                      // The question stays as words: what the second press does (N marks in the script go too) is what the narrator decides on.
                      <span className="flex flex-wrap items-center justify-end gap-1.5">
                        <span role="status" className="text-sm">{`Remove ${plural(used(type.key), 'use')} too?`}</span>
                        <IconButton
                          action="confirmRemove"
                          label={`Remove ${plural(used(type.key), 'use')} too?`}
                          variant="danger"
                          data-row-remove
                          onClick={(event) => rows.remove(event, () => remove(type))}
                        />
                        <IconButton action="cancelEdit" label="Keep the mark type" onClick={() => setSure(null)} />
                      </span>
                    ) : (
                      <IconButton action="delete" label="Remove" variant="danger" data-row-remove onClick={(event) => rows.remove(event, () => remove(type))} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div data-row-add className="mt-3">
            <Button variant="secondary" onClick={() => void commit([...types, { key: '', name: 'New mark', colour: 'bad', style: 'box', asks: false }])}>
              <Icon name="addMark" />
              Add a mark
            </Button>
          </div>
        </div>
      </Dialog>
      {asking && (
        <ConfirmDialog
          title="Unsaved changes"
          body="Save or discard the name you typed before closing?"
          confirmLabel="Save"
          confirm={() => void saveAndClose()}
          dangerLabel="Discard"
          danger={discard}
          cancelLabel="Keep editing"
          focusCancel
          cancel={keepEditing}
        />
      )}
    </>
  );
}
