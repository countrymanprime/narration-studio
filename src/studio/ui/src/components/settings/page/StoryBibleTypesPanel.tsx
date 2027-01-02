import { useCallback, useEffect, useRef, useState } from 'react';
import { useReadAgain } from '../../layout/useReadAgain';
import { overlay } from '../../../overlay/overlayService';
import { apiErrorMessage } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import { GUIDE_TYPE_COLOURS, type GuideType, type GuideTypeColour } from '../../../types';
import { onProjectDataChanged, projectDataChanged } from '../data/projectDataSignal';
import type { Result } from '../../../studio/journal/createJournal';
import { named } from '../../../studio/commands/named';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import { kindSwatch } from '../../storybible/entryList';
import { typeHueColour } from '../../../kinds/entityColour';
import { Checkbox } from '../../primitives/Checkbox';
import { ColourField, type ColourChoice } from '../../primitives/ColourField';
import { UnreadLine } from '../../layout/UnreadLine';
import { IconButton } from '../../primitives/IconButton';
import { Panel } from '../../primitives/Panel';
import { Swatch, type SwatchColour } from '../../primitives/Swatch';
import { TextField } from '../../primitives/TextField';
import { TooltipTarget } from '../../primitives/Tooltip';
import { plural } from '../../../plural';
import { shortName } from '../../../studio/drafts/draftSentence';
import { useUnsavedDraft } from '../../../studio/drafts/unsavedDrafts';
import { hasVisibleText, isolatedIfRtl } from '../../../visibleText';
import { useRowRemoval } from '../../../hooks/useRowRemoval';

const COLOUR_LABELS: Record<GuideTypeColour, string> = { green: 'Green', blue: 'Blue', violet: 'Violet', amber: 'Amber', teal: 'Teal', rose: 'Rose' };
// A type's hue is drawn from the token its chips use (`typeHueColour`), so the choice and the chip cannot differ.
const COLOUR_CHOICES: readonly ColourChoice<GuideTypeColour>[] = GUIDE_TYPE_COLOURS.map((colour) => ({
  value: colour,
  token: typeHueColour(colour).line.slice(2) as SwatchColour,
  name: COLOUR_LABELS[colour],
}));
const NEW_NAME = 'Give the type a new name.';
const TOPIC = 'story-bible-types';

export type StoryBibleTypesViewProps = {
  /** The host's types, in order; absent while they are read. */
  types?: readonly GuideType[];
  /** How many entries each type has; absent while the entries are read, and Remove waits for it. */
  counts?: Readonly<Record<string, number>>;
  busy?: boolean;
  /** A failed read or a refused change, in the host's words: it marks the New type box and is told by a toast, not drawn here. */
  error?: string;
  /** Resolves true when the host renamed the type, false when it refused (the field then goes back). */
  onRename: (name: string, to: string) => Promise<boolean>;
  onColour: (name: string, colour: GuideTypeColour) => void;
  onSpeaks: (name: string, speaks: boolean) => void;
  onRemove: (name: string) => void;
  /** Resolves true when the host added the type, so the field is cleared. */
  onAdd: (name: string) => Promise<boolean>;
  /** An empty name, refused before it reaches the host. */
  onRefuse: (message: string) => void;
  /** Reads the types again after a failed read. */
  onRetry?: () => unknown;
};

function TypeRow({
  type,
  count,
  last,
  busy,
  onRename,
  onColour,
  onSpeaks,
  onRemove,
  removal,
  onRefuse,
}: { removal: ReturnType<typeof useRowRemoval>['remove']; type: GuideType; count?: number; last: boolean; busy: boolean } & Pick<
  StoryBibleTypesViewProps,
  'onRename' | 'onColour' | 'onSpeaks' | 'onRemove' | 'onRefuse'
>) {
  const [value, setValue] = useState(type.name);
  useEffect(() => setValue(type.name), [type.name]);
  const commit = () => {
    const to = value.trim();
    if (to === type.name) return setValue(type.name);
    if (!to) {
      setValue(type.name);
      return onRefuse(NEW_NAME);
    }
    void onRename(type.name, to).then((renamed) => {
      if (!renamed) setValue(type.name);
    });
  };
  const blocked = count === undefined ? 'Reading the entries…' : count > 0 ? `${type.name} is in use` : last ? 'The last type stays' : undefined;
  return (
    // From 456 px of the list's own width a type is one line. Narrower, the name takes the first line and the rest the second, indented to
    // start under the name box, with less room inside a type than between two (alignment audit R3SE1-2, XSE2-10, XSE1-15). Under a 24 rem list
    // (the 390 px window) the indent goes: indented, the line was 16 px wider than the type and Remove hung past the name box (A4).
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 @[28.5rem]:flex-nowrap">
      <span className="flex min-w-0 basis-full items-center gap-3 @[28.5rem]:flex-1 @[28.5rem]:basis-auto">
        <Swatch colour={kindSwatch([type], type.name)} />
        <TextField
          label={`Type name: ${type.name}`}
          value={value}
          dir="auto"
          className="min-w-[8rem] flex-1 @[28.5rem]:min-w-[6.75rem]"
          disabled={busy}
          onChange={setValue}
          onBlur={commit}
          onEnter={commit}
        />
      </span>
      <span className="flex w-full items-center gap-2 pl-6 @max-sm:pl-0 @[28.5rem]:w-auto @[28.5rem]:gap-2 @[28.5rem]:pl-0">
        <ColourField
          mode="palette"
          form="popover"
          label={`Colour for ${type.name}`}
          className="w-[100px]"
          choices={COLOUR_CHOICES}
          value={type.colour}
          pending={busy}
          // `pending` alone leaves the box looking live and lets the swatches open, where a pick is then dropped; disabled is the visible refusal.
          disabled={busy}
          onChange={(colour) => {
            if (colour) onColour(type.name, colour);
          }}
        />
        <TooltipTarget text="Entries of this type can be picked as the speaker of a quoted line">
          <Checkbox checked={type.speaks} disabled={busy} onChange={(speaks) => onSpeaks(type.name, speaks)}>
            <span aria-hidden="true" className="whitespace-nowrap text-[var(--text-muted)]">
              Can speak
            </span>
            {/* One node, so it is read as "Can speak: Place" and not with a space before the colon. */}
            <span className="sr-only">{`Can speak: ${type.name}`}</span>
          </Checkbox>
        </TooltipTarget>
        <span data-type-count={type.name} className="ml-auto min-w-[60px] text-right text-sm whitespace-nowrap text-[var(--text-muted)] @[28.5rem]:ml-0">
          {count === undefined ? '' : `${plural(count, 'entry', 'entries')}`}
        </span>
        <IconButton
          action="remove"
          label={`Remove ${type.name}`}
          variant="danger"

          disabledReason={blocked}
          pending={busy && !blocked}
          data-row-remove
          onClick={(event) => removal(event, () => onRemove(type.name))}
        />
      </span>
    </li>
  );
}

/** The mock's "Story Bible types" panel: a row per type (name, colour, Can speak, its entry count, Remove) and a New type field. Takes props only. */
export function StoryBibleTypesView(props: StoryBibleTypesViewProps) {
  return (
    <Panel title="Story Bible types">
      <StoryBibleTypesList {...props} />
    </Panel>
  );
}

/**
 * The key of each type's row. The host knows a type by its name alone, and a row keyed by the name is thrown away and drawn again when the
 * type is renamed: the press that left the name box (which sends the rename) then lands on a colour box that is replaced under it, and its
 * swatches close or never open. A row has a number instead, which the new name takes over while the rename is out and keeps once it is in.
 */
function useRowKeys(types: readonly GuideType[] | undefined) {
  // Not state: a name gets its number the first time it is drawn, and no draw depends on a number changing.
  const [keys] = useState(() => ({ byName: new Map<string, number>(), made: 0 }));
  return {
    of: (name: string): number => {
      if (!keys.byName.has(name)) keys.byName.set(name, keys.made++);
      return keys.byName.get(name)!;
    },
    /** Hands the row of `from` to `to` for the rename that is out; `to` gives it back if the host refuses. */
    carry: async (from: string, to: string, renamed: Promise<boolean>): Promise<boolean> => {
      const row = keys.byName.get(from);
      // A name another type has is one the host refuses, and that type keeps its own row.
      const free = row !== undefined && !types?.some((type) => type.name === to);
      if (free) keys.byName.set(to, row);
      const done = await renamed;
      if (free) keys.byName.delete(done ? from : to);
      return done;
    },
  };
}

/** The rows and the New type field without a panel: the Settings page's Entry types row draws this. */
export function StoryBibleTypesList({
  types,
  counts,
  busy = false,
  error,
  onRename,
  onColour,
  onSpeaks,
  onRemove,
  onAdd,
  onRefuse,
  onRetry,
}: StoryBibleTypesViewProps) {
  const rowKey = useRowKeys(types);
  const removal = useRowRemoval();
  const [name, setName] = useState('');
  // A name whose add is on its way is not an unsaved draft, and is added once: a Save & continue over it would send a second add that the host refuses as a duplicate (#3457 B12).
  const [adding, setAdding] = useState(false);
  // The name the host last refused to add: its box is marked while it still holds that name.
  const [refused, setRefused] = useState<string>();
  const send = async () => {
    const added = await onAdd(name);
    if (added) setName('');
    setRefused(added ? undefined : name);
    return added;
  };
  const add = () => {
    if (adding) return;
    if (!hasVisibleText(name)) return onRefuse(NEW_NAME);
    setAdding(true);
    void send().finally(() => setAdding(false));
  };
  // A name typed in New type is added by Enter or the Add type button, not by leaving the box: blurring commits nothing, so leaving the page asks, and Save & continue adds it (#3457).
  useUnsavedDraft('story-bible-new-type', {
    dirty: hasVisibleText(name) && !adding,
    label: `the new type “${isolatedIfRtl(shortName(name, 18))}”`,
    brief: 'a new type',
    save: send,
    discard: () => setName(''),
    whyNot: () => (hasVisibleText(name) ? error : undefined),
  });
  return (
    <>
      <div ref={removal.ref} className="@container flex w-full min-w-0 flex-col gap-3">
        {types ? (
          <ul className="m-0 flex list-none flex-col gap-5 p-0 @[28.5rem]:max-w-[42rem] @[28.5rem]:gap-2">
            {types.map((type) => (
              <TypeRow
                key={rowKey.of(type.name)}
                type={type}
                count={counts && (counts[type.name] ?? 0)}
                last={types.length < 2}
                busy={busy}
                onRename={(from, to) => rowKey.carry(from, to, onRename(from, to))}
                onColour={onColour}
                onSpeaks={onSpeaks}
                onRemove={onRemove}
                removal={removal.remove}
                onRefuse={onRefuse}
              />
            ))}
          </ul>
        ) : (
          <UnreadLine failed={Boolean(error)} reading="Reading the Story Bible types…" unread="No types to show." retry={() => Promise.resolve(onRetry?.())} />
        )}
        {types && (
          <div className="flex items-center gap-3 pl-6">
            <TextField
              label="New type"
              // Marked so a failed Save & continue can bring it into view (#4634).
              aria-invalid={error && name === refused ? true : undefined}
              placeholder="New type"
              value={name}
              className="min-w-[8rem] flex-1 @[28.5rem]:min-w-[6.75rem]"
              disabled={busy}
              onChange={setName}
              // Enter in an empty box does nothing: after an add the box is empty, and a second Enter is not a mistake to answer.
              onEnter={() => name.trim() !== '' && add()}
            />
            <IconButton data-row-add action="add" label="Add type" pending={busy} onClick={add} />
          </div>
        )}
      </div>
    </>
  );
}

function countByType(entries: readonly { category: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) counts[entry.category] = (counts[entry.category] ?? 0) + 1;
  return counts;
}

/**
 * Settings > Story Bible types (SN-M53): the host's list of types (`guideTypes`, SN-B95), changed with its calls and read again after
 * each, so the Story Bible list, its chips and the Script's speaker choices follow. The host refuses a taken or reserved name, a type in
 * use and the last type; its sentence is told in a toast.
 */
export function StoryBibleTypesPanel() {
  return <StoryBibleTypesView {...useStoryBibleTypes()} />;
}

/** The host's types, their entry counts and the calls that change them, as the props of `StoryBibleTypesView` and `StoryBibleTypesList`. */
export function useStoryBibleTypes(): StoryBibleTypesViewProps {
  const port = usePort('storyBible');
  const journal = useJournalOrOwn();
  const [types, setTypes] = useState<GuideType[]>();
  const [counts, setCounts] = useState<Record<string, number>>();
  const [error, setError] = useState<string>();
  // Why the list could not be read, while it could not.
  const [unread, setUnread] = useState<string>();
  // Said as it happens, not from the state: the same refusal twice is told twice.
  const say = useCallback((message: string) => {
    setError(message);
    overlay.toast(message, { tone: 'error', topic: TOPIC });
  }, []);
  const clear = useCallback(() => {
    setError(undefined);
    overlay.dismissTopic(TOPIC);
  }, []);

  // `live` is false once the panel is gone, so a late answer is dropped.
  const read = useCallback(
    async (live: () => boolean = () => true) => {
      const [nextTypes, entries] = await Promise.all([port.guideTypes(), port.guideEntities()]);
      if (!live()) return;
      setTypes(nextTypes);
      setCounts(countByType(entries));
    },
    [port],
  );

  const readAgain = useRef<() => Promise<unknown>>(undefined);
  useEffect(() => {
    let live = true;
    const start = (): Promise<unknown> =>
      read(() => live).then(
        () => {
          if (!live) return;
          setUnread(undefined);
          clear();
        },
        (failure: unknown) => {
          if (!live) return;
          setUnread(apiErrorMessage(failure));
          setError(apiErrorMessage(failure));
        },
      );
    readAgain.current = start;
    void start();
    return () => {
      live = false;
      // The toast goes with the panel.
      overlay.dismissTopic(TOPIC);
    };
  }, [read, clear]);
  useReadAgain(Boolean(unread), () => Promise.resolve(readAgain.current?.()), { name: 'the Story Bible types', why: unread });

  // Changes run one at a time, in the order they were pressed (the controls are drawn
  // busy while one is waiting or out, so a second press is answered, not dropped), and a press made while a rename is out waits for it. A rename is
  // committed by leaving its box, often by pressing another control, so it does not draw the others busy itself: that press must still reach them.
  const [waiting, setWaiting] = useState(0);
  const tail = useRef<Promise<boolean>>(Promise.resolve(true));
  const change = (kind: string, call: () => Promise<void>): Promise<boolean> => {
    const counts = kind !== 'rename';
    if (counts) setWaiting((n) => n + 1);
    const run = async (): Promise<boolean> => {
      try {
        await call();
        await read();
        changing.current = true;
        projectDataChanged();
        changing.current = false;
        clear();
        return true;
      } catch (failure) {
        say(apiErrorMessage(failure));
        return false;
      } finally {
        if (counts) setWaiting((n) => n - 1);
      }
    };
    const done = tail.current.then(run);
    tail.current = done;
    return done;
  };
  const busy = waiting > 0;

  // An Undo of a removal (the message, Ctrl+Z or History) changes the list without this panel asking: read it again.
  const changing = useRef(false);
  useEffect(() => onProjectDataChanged(() => void (changing.current || readAgain.current?.())), []);

  /** Removes a type as one change the journal can take back, and offers that in a message. */
  const remove = async (name: string) => {
    const host = async (call: () => Promise<void>): Promise<Result<null>> => {
      try {
        await call();
        return { ok: true, value: null };
      } catch (error) {
        return { ok: false, refusal: { code: 'host-refused', reason: apiErrorMessage(error) } };
      }
    };
    const result = await journal.act({
      ...named(name, (quoted) => `Removed the type ${quoted}`, 'Removed a type'),
      touches: [`guide-types/${name}`],
      run: () => host(() => port.guideTypeRemove(name)),
      undo: async () => {
        const undone = await host(() => port.guideTypeRestore(name));
        if (undone.ok) projectDataChanged();
        return undone;
      },
    });
    if (!result.ok) throw new Error(result.refusal.reason);
    const { id } = result.value;
    overlay.toastUndo(`Removed the type “${isolatedIfRtl(shortName(name, 40))}”.`, () => journal.undo(id), { entry: id });
  };

  return {
    types,
    counts,
    busy,
    error,
    onRename: (name, to) => change('rename', () => port.guideTypeRename(name, to)),
    onColour: (name, colour) => void change('colour', () => port.guideTypeSetColour(name, colour)),
    onSpeaks: (name, speaks) => void change('speaks', () => port.guideTypeSetSpeaks(name, speaks)),
    onRemove: (name) => void change('remove', () => remove(name)),
    onAdd: (name) => change('add', () => port.guideTypeAdd(name)),
    onRefuse: say,
    onRetry: () => readAgain.current?.(),
  };
}
