import { plural } from '../../plural';
import { searchOrder } from '../../nameSearch.selectors';
import { useUnsavedDraft } from '../../studio/drafts/unsavedDrafts';
import { useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';
import type { GuideEntity, GuideType } from '../../types';
import { entryColour } from '../../kinds/entityColour';
import { Icon } from '../primitives/Icon';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { SearchList } from '../primitives/SearchList';
import { Dialog } from '../primitives/Dialog';
import { Dot } from '../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { TextField } from '../primitives/TextField';
import { handFocusAfterPress } from '../primitives/echoGuard';
import { TooltipTarget } from '../primitives/Tooltip';
import { kindLabel } from './entryList';
import { useRowRemoval } from '../../hooks/useRowRemoval';

/** Suggestions offered while typing how two entries relate (the mock's `REL_SUGGESTIONS`). */
const REL_SUGGESTIONS = ['is married to', 'hates', 'loves', 'lives in', 'serves', 'rules', 'is afraid of', 'is a friend of', 'works for', 'owns', 'finds'];
const SUGGESTIONS_ID = 'story-bible-relation-suggestions';
const PICKER_MATCHES_ID = 'story-bible-relation-picker';
const PICKER_LIMIT = 50;

/** One row of the Relationships table: the relationship and the other entry. The host holds a relationship on the entry it was written from. */
export type RelationRow = { key: string; label: string; otherId: string; otherName: string; incoming: boolean; holderId: string; targetId: string };

/** The rows of `entity`'s table: what it holds, then what the other entries hold toward it. */
const relationRows = (entity: GuideEntity, entries: readonly GuideEntity[]): RelationRow[] => [
  ...entity.relationships.map((rel) => ({
    key: rowKey(false, rel.id, rel.label),
    label: rel.label,
    otherId: rel.id,
    otherName: rel.name,
    incoming: false,
    holderId: entity.id,
    targetId: rel.id,
  })),
  ...entries
    .filter((other) => other.id !== entity.id && other.category !== 'Draft')
    .flatMap((other) =>
      other.relationships
        .filter((rel) => rel.id === entity.id)
        .map((rel) => ({
          key: rowKey(true, other.id, rel.label),
          label: rel.label,
          otherId: other.id,
          otherName: other.canonical_name,
          incoming: true,
          holderId: other.id,
          targetId: entity.id,
        })),
    ),
];

/** A search box over the entries, because a book can have hundreds: 50 matches, the arrows move the highlight and Enter picks it, the current one is marked. */
function EntryPicker({
  entries,
  types,
  current,
  onPick,
}: {
  entries: readonly GuideEntity[];
  types: readonly GuideType[];
  current?: string;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const matches = (
    query.trim()
      ? searchOrder(
          entries,
          query,
          (entry) => entry.canonical_name,
          (entry) => entry.aliases.map((alias) => alias.text),
        )
      : entries
  ).slice(0, PICKER_LIMIT);
  return (
    <SearchList
      id={PICKER_MATCHES_ID}
      label="Matching entries"
      searchLabel="Search entries"
      query={query}
      onQueryChange={setQuery}
      options={matches.map((match) => ({
        id: match.id,
        label: match.canonical_name,
        description: kindLabel(match),
        leading: <Dot color={`var(${entryColour(types, match.category).line})`} />,
      }))}
      selectedId={current}
      onPick={onPick}
      empty="No entries match."
    />
  );
}

/**
 * The "To" cell while editing: the other entry's name on a button that opens the picker. The picker is a dialog over a dimmed page that
 * names the relationship it is choosing for, so it never floats over the form detached from its row (alignment audit R4SB-2).
 */
function PickButton({
  name,
  relationship,
  entries,
  types,
  current,
  onPick,
}: {
  name?: string;
  /** The row's relationship text, for the dialog's title ("" while a new row has none yet). */
  relationship: string;
  entries: readonly GuideEntity[];
  types: readonly GuideType[];
  current?: string;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={opener}
        variant="secondary"
        aria-label={name ? `To: ${name}` : 'To: choose an entry'}
        aria-haspopup="dialog"
        data-relation-control="to"
        className="w-full min-w-0 justify-between"
        onClick={() => setOpen(true)}
      >
        <span className={`min-w-0 flex-1 truncate text-left normal-case ${name ? '' : 'text-[var(--text-muted)]'}`} title={name ?? 'Choose an entry'}>
          {name ?? 'Choose an entry'}
        </span>
        <Icon name="openMenu" />
      </Button>
      {open && (
        <Dialog
          title={relationship ? `Related entry for “${relationship}”` : 'Choose the related entry'}
          size="confirm"
          placement="top"
          dismissOnOutsidePress
          onClose={() => setOpen(false)}
          returnFocus={() => opener.current}
          actions={null}
        >
          <EntryPicker
            entries={entries}
            types={types}
            current={current}
            onPick={(id) => {
              setOpen(false);
              onPick(id);
            }}
          />
        </Dialog>
      )}
    </>
  );
}

/** The relationship text: typed in place, kept when the field is left or Enter is pressed, put back when emptied. */
function LabelInput({ value, disabled, clearable, onCommit }: { value: string; disabled?: boolean; clearable?: boolean; onCommit: (label: string) => void }) {
  const [text, setText] = useState(value);
  const commit = () => {
    const label = text.trim();
    // A saved relationship cannot have no words, so emptying its box puts them back. A row still being filled in can be emptied: the box stays empty and the row holds
    // nothing again, instead of refilling with what was deleted and holding the entry's Save (#3457).
    if (!label) {
      if (clearable) {
        setText('');
        if (value !== '') onCommit('');
      } else setText(value);
    } else if (label !== value) onCommit(label);
  };
  return (
    <TextField
      label="Relationship"
      data-relation-control="label"
      list={SUGGESTIONS_ID}
      placeholder="for example: hates"
      disabled={disabled}
      value={text}
      onChange={setText}
      onBlur={commit}
      onEnter={commit}
    />
  );
}

type Draft = { key: number; label: string; otherId: string };

type Control = 'label' | 'to';

const rowKey = (incoming: boolean, otherId: string, label: string) => `${incoming ? 'in' : 'out'}:${otherId}:${label}`;
const draftKey = (key: number) => `draft:${key}`;

/**
 * A change writes a relationship as a new row and removes the old one, so the control the narrator is on is taken off the page with it.
 * Focus goes to the same control of the row that replaces it, and only when the removal left it nowhere (#4401). `moving` is called when
 * a change is sent; the returned `onFocus` keeps track of the control the narrator is on while the old row is still drawn.
 */
function useRowFocusFollows(list: RefObject<HTMLDivElement | null>) {
  const move = useRef<{ from: string; to: string; control: Control }>(undefined);
  const row = (key: string) =>
    [...(list.current?.querySelectorAll<HTMLElement>('[data-relation-row]') ?? [])].find((found) => found.dataset.relationRow === key);
  // Looked at after every draw: the host writes the new row and removes the old one when it answers.
  useLayoutEffect(() => {
    const pending = move.current;
    if (!pending || row(pending.from)) return;
    const target = row(pending.to)?.querySelector<HTMLInputElement | HTMLButtonElement>(`[data-relation-control="${pending.control}"]`);
    // The new row's box is off until the whole change is over: wait for the draw that switches it on.
    if (!target || target.disabled) return;
    move.current = undefined;
    if (!document.activeElement || document.activeElement === document.body) handFocusAfterPress(target);
  });
  return {
    moving: (from: string, to: string, control: Control) => {
      move.current = { from, to, control };
    },
    onFocus: (event: FocusEvent) => {
      const pending = move.current;
      const control = (event.target as HTMLElement).closest<HTMLElement>('[data-relation-control]')?.dataset.relationControl as Control | undefined;
      const from = (event.target as HTMLElement).closest<HTMLElement>('[data-relation-row]')?.dataset.relationRow;
      if (pending && control && from === pending.from) pending.control = control;
    },
  };
}

/**
 * The first column of the entry's two tables, the same in read and edit view so nothing moves on Edit (SBX-5, SBX-10): a relationship's
 * other entry and a property's value start at one x, and the column holds a relationship typed in full ("is afraid of").
 */
export const ENTRY_LABEL_COLUMN = '15rem';
const RELATION_COLUMNS = [ENTRY_LABEL_COLUMN, 'auto'];

/**
 * The relationship text with a fixed slot before it for the incoming arrow, blank on a row written from this entry, so every row's text
 * starts at one x and the arrow says which rows are the other entry's, in edit view too (R3SB1-1).
 */
function RelationText({ incoming, sentence, children }: { incoming: boolean; sentence?: string; children: ReactNode }) {
  const slot = (
    <span className="inline-flex w-[1.125rem] flex-none justify-center text-[var(--text-muted)]">
      {incoming && (
        <span role="img" aria-label="Incoming">
          <Icon name="incomingRelationship" />
        </span>
      )}
    </span>
  );
  return (
    <span className="flex min-w-0 items-center gap-1">
      {incoming && sentence ? <TooltipTarget text={sentence}>{slot}</TooltipTarget> : slot}
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </span>
  );
}

/** The other entry's picker and the row's Remove right after it, the picker at most 14 rem wide. */
function OtherCell({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2 [&>:first-child]:max-w-[14rem] [&>:first-child]:min-w-0 [&>:first-child]:flex-1">{children}</div>;
}

/**
 * The relationships of the entry being viewed: what it is to another entry, so each row is the relationship and the other entry. Editing
 * is in place (the mock's Relationships): the text is an input with suggestions, the other entry opens a picker, a trash removes the row,
 * and one plus starts a blank row that is written once it has both. The host holds a relationship by (entry, other, text), so a change is
 * written as the new relationship and then the old one removed, and a blank row is only here until it is complete.
 */
export function Relationships({
  entity,
  entries,
  types,
  editing,
  isPending,
  isBlocked,
  onChange,
  onAdd,
  onRemove,
}: {
  entity: GuideEntity;
  entries: readonly GuideEntity[];
  types: readonly GuideType[];
  editing: boolean;
  isPending: (key: string) => boolean;
  isBlocked: (key: string) => boolean;
  onChange: (row: RelationRow, change: { label?: string; otherId?: string }) => void;
  /** Writes a complete relationship from this entry; resolves true when the host took it. */
  onAdd: (otherId: string, label: string) => Promise<boolean | undefined> | undefined;
  onRemove: (row: RelationRow) => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const removal = useRowRemoval();
  const follow = useRowFocusFollows(removal.ref);
  const rows = relationRows(entity, entries);
  const others = entries.filter((row) => row.id !== entity.id && row.category !== 'Draft');
  const update = (draft: Draft, change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    // A write sent while another runs is refused, so it moves nothing: the move already waited for stays.
    const free = (key: string) => !isPending(key) && !isBlocked(key);
    if (next.label && next.otherId) {
      if (free('relate')) follow.moving(draftKey(draft.key), rowKey(false, next.otherId, next.label), change.label === undefined ? 'to' : 'label');
      void onAdd(next.otherId, next.label)?.then((ok) => ok && setDrafts((all) => all.filter((row) => row.key !== draft.key)));
    }
    setDrafts((all) => all.map((row) => (row.key === draft.key ? next : row)));
  };
  const showing = editing ? drafts : [];
  const rewrite = (row: RelationRow, change: { label?: string; otherId?: string }) => {
    const key = `rerelate:${row.key}`;
    if (!isPending(key) && !isBlocked(key))
      follow.moving(row.key, rowKey(row.incoming, change.otherId ?? row.otherId, change.label ?? row.label), change.label === undefined ? 'to' : 'label');
    onChange(row, change);
  };
  // A relationship row half filled in is written once it has both its words and its other end, so until then it is held text with nothing to save (#3400).
  const started = drafts.filter((row) => row.label.trim() !== '' || row.otherId !== '').length;
  useUnsavedDraft('story-bible-relationship-rows', {
    dirty: editing && started > 0,
    label: `${started === 1 ? 'a relationship' : plural(started, 'relationship')} you started`,
    brief: started === 1 ? 'a relationship' : plural(started, 'relationship'),
    kind: 'relationship-rows',
    needs: 'an entry chosen under To',
    many: (n) => `${plural(n, 'relationship')} you started`,
    discard: () => setDrafts([]),
  });
  return (
    <div ref={removal.ref} onFocus={follow.onFocus}>
      <div className="mb-2 text-[0.82rem] font-medium text-[var(--text-muted)]">Relationships</div>
      <Table label="Relationships" textEdges columns={RELATION_COLUMNS}>
        <TableHead>
          <TableRow>
            <TableHeader>Relationship</TableHeader>
            <TableHeader>To</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} data={{ 'data-relation-row': row.key }}>
              <TableCell>
                <RelationText incoming={row.incoming} sentence={`${row.otherName} ${row.label} ${entity.canonical_name}`}>
                  {editing ? (
                    <LabelInput value={row.label} disabled={isBlocked(`rerelate:${row.key}`)} onCommit={(label) => rewrite(row, { label })} />
                  ) : (
                    row.label || '—'
                  )}
                </RelationText>
              </TableCell>
              <TableCell>
                {editing ? (
                  <OtherCell>
                    <PickButton
                      name={row.otherName}
                      relationship={row.label}
                      entries={others}
                      types={types}
                      current={row.otherId}
                      onPick={(otherId) => otherId !== row.otherId && rewrite(row, { otherId })}
                    />
                    <TooltipTarget text="Remove this relationship">
                      <IconButton
                        action="remove"
                        label="Remove relationship"
                        variant="danger"
                        disabled={isBlocked(`unrelate:${row.key}`)}
                        pending={isPending(`unrelate:${row.key}`) || isPending(`rerelate:${row.key}`)}
                        data-row-remove
                        onClick={(event) => removal.remove(event, () => onRemove(row))}
                      ></IconButton>
                    </TooltipTarget>
                  </OtherCell>
                ) : (
                  row.otherName
                )}
              </TableCell>
            </TableRow>
          ))}
          {showing.map((draft) => (
            <TableRow key={draftKey(draft.key)} data={{ 'data-relation-row': draftKey(draft.key) }}>
              <TableCell>
                <RelationText incoming={false}>
                  <LabelInput clearable value={draft.label} disabled={isBlocked('relate')} onCommit={(label) => update(draft, { label })} />
                </RelationText>
              </TableCell>
              <TableCell>
                <OtherCell>
                  <PickButton
                    name={others.find((row) => row.id === draft.otherId)?.canonical_name}
                    relationship={draft.label}
                    entries={others}
                    types={types}
                    onPick={(otherId) => update(draft, { otherId })}
                  />
                  <IconButton
                    action="remove"
                    label="Remove relationship"
                    variant="danger"
                    data-row-remove
                    onClick={(event) => removal.remove(event, () => setDrafts((all) => all.filter((row) => row.key !== draft.key)))}
                  ></IconButton>
                </OtherCell>
              </TableCell>
            </TableRow>
          ))}
          {!editing && rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={2} style={{ color: 'var(--text-muted)' }}>
                —
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {/* Add sits under the table, where Properties' Add sits (SBX-13). */}
      {editing && (
        <div className="mt-3">
          <TooltipTarget text="Add a relationship">
            <IconButton
              action="addRelationship"
              label="Add a relationship"
              data-row-add
              disabled={isBlocked('relate')}
              pending={isPending('relate')}
              onClick={() => {
                setDrafts((all) => [...all, { key: nextKey, label: '', otherId: '' }]);
                setNextKey((key) => key + 1);
              }}
            ></IconButton>
          </TooltipTarget>
        </div>
      )}
      <datalist id={SUGGESTIONS_ID}>
        {REL_SUGGESTIONS.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
    </div>
  );
}
