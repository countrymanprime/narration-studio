import { cueIsConfirmed } from '../manuscript/dialogueCues.selectors';
import { shortName } from '../../studio/drafts/draftSentence';
import { confirmDiscard } from '../../studio/drafts/confirmDiscard';
import { keptTopic, useGuardedNavigate, useSharedSave, type StayingSave, useUnsavedDraft, useUnsavedDrafts } from '../../studio/drafts/unsavedDrafts';
import { NEVER_PUT_BACK } from '../../api/contracts/storyBible';
import { apiErrorMessage, describeApiError } from '../../api/errorMessage';
import { goneForGood } from '../../studio/commands/renames';
import { statusLabel, statusTone } from '../../kinds/statusTone';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode, useLayoutEffect } from 'react';
import { useInRouterContext } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faCodeMerge, faFloppyDisk, faLock, faLockOpen, faPen, faRotate, faTrash, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { GuideEntity, GuideType, GuideDialogueCue } from '../../types';
import { canSpeak, isCharacter } from '../../storyBibleTypes.selectors';
import { entryRowElement } from './entryRowElement';
import { categoryLabel, CREATABLE_CATEGORIES } from '../../state';
import { entryColour } from '../../kinds/entityColour';
import { kindChipColors } from '../../kinds/kindMap';
import { useApi } from '../../api/ApiContext';
import { usePort } from '../../ports/usePort';
import { overlay } from '../../overlay/overlayService';
import { usePendingAction } from '../../hooks/usePendingAction';
import { Icon } from '../primitives/Icon';
import { PreviewVoicePrompt, type PreviewAssetRequired } from './PreviewVoicePrompt';
import { hearNameAction } from '../../icons.catalog';
import { Dot, StatusBadge, badgeClass, badgeStyle } from '../primitives/StatusBadge';
import { Button } from '../primitives/Button';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { Menu } from '../primitives/Menu';
import { Panel } from '../primitives/Panel';
import { TooltipTarget } from '../primitives/Tooltip';
import { previewKey, usePreviewAudio } from './usePreviewAudio';
import { PropertiesSection } from './PropertiesSection';
import { EntryVoiceSamples } from './voicesamples/EntryVoiceSamples';
import { VoiceReferencesSection } from './VoiceReferencesSection';
import { DialogueCueAttribution, type CuePicks } from './DialogueCueAttribution';
import { attributeCue, UNKNOWN_SPEAKER } from '../../studio/commands/attributeCue';
import { useJournalOrOwn } from '../../studio/StudioProvider';
import { SpeakerColourField } from './SpeakerColourField';
import { NamePronunciation, NAMES_GRID } from './source/NamePronunciation';
import { nameRows } from './source/pronunciationRows';
import { usePronunciationSources } from './source/usePronunciationSources';
import { AppearsIn } from './AppearsIn';
import { useEntryReads } from './useEntryReads';
import { chaptersOf, type ChapterRef } from './appearsInModel';
import { addressPath } from '../../navigation/address';
import { aliasFlagged, entryFlagged, reviewFlags, typeUnknown } from './entryList';
import { EntryText } from './EntryText';
import { ReadNotice } from './ReadNotice';
import type { SamplePlayer } from '../voicesamples/useSamplePlayer';
import {
  draftFrom,
  NO_TALK,
  propertiesFrom,
  propertyProblem,
  findPropertyProblem,
  sameProperties,
  splitTalk,
  TALK_FIELDS,
  withTalk,
  type DraftProperty,
  type TalkDraft,
} from './propertyDraft';
import { HIT_AREA } from '../primitives/hitArea';
import { IconButton } from '../primitives/IconButton';
import { handFocusAfterPress, holdFocusOnSecondClick, isSecondClick } from '../primitives/echoGuard';
import { TextField } from '../primitives/TextField';
import {
  PANEL_BODY_CLASS,
  PANEL_ENTRY_TITLE_CLASS,
  PANEL_FRAME_CLASS,
  PANEL_HEADER_CLASS,
  PANEL_SCROLL_BODY_CLASS,
  PANEL_SUBTITLE_CLASS,
} from '../primitives/panelStyles';
import { Relationships, type RelationRow } from './Relationships';
import type { Notify } from '../primitives/Toast';
import { useErrorToast } from '../../hooks/useErrorToast';
import { hasVisibleText, isolatedIfRtl, visibleKey } from '../../visibleText';
import { useRowRemoval } from '../../hooks/useRowRemoval';
import { useCloseWhenEnded, useRequestOut } from '../../hooks/useRequestOut';

// What the form holds while an entry is being edited: the entry's own values, until the narrator changes them.
// The says, does and knows properties of an entry whose type can speak are fields of their own (`talk`), so `properties` holds the rest.
// The speaker colour (0 is Automatic) and the cue speakers picked are part of the edit too (#3447): nothing is written until Save, and Cancel drops them.
type Draft = {
  name: string;
  description: string;
  personality: string;
  context: string;
  properties: DraftProperty[];
  talk: TalkDraft;
  speakerColour: number;
  cues: CuePicks;
};
const propertiesOf = (entity: GuideEntity, speaks: boolean) => (speaks ? splitTalk(entity.properties) : { rest: entity.properties, talk: NO_TALK });
const draftOf = (entity: GuideEntity, speaks: boolean): Draft => ({
  name: entity.canonical_name,
  description: entity.description.text,
  personality: entity.personality_notes.map((note) => note.text).join(' '),
  context: entity.context || '',
  properties: draftFrom(propertiesOf(entity, speaks).rest),
  talk: propertiesOf(entity, speaks).talk,
  speakerColour: entity.speaker_color ?? 0,
  cues: {},
});

/** What a draft would send: a space at the end of the name or an untouched empty property row is not an edit. */
const fieldsOf = (draft: Draft, speaks: boolean) => ({
  canonical_name: draft.name.trim(),
  description: draft.description,
  personality: draft.personality,
  context: draft.context,
  properties: speaks ? withTalk(propertiesFrom(draft.properties), draft.talk) : propertiesFrom(draft.properties),
});
/** The fields, which are the entry's own edit, and the choices beside them (`saveChoices` writes those). */
const valuesOf = (draft: Draft, speaks: boolean) => ({ ...fieldsOf(draft, speaks), speakerColour: draft.speakerColour, cues: draft.cues });

const NO_TYPES: GuideType[] = [];
/** How long a late failure's message waits to hear whether its entry is still there. */
const ENTRY_STILL_THERE_MS = 1_000;

/** The entry's fields were saved and a choice beside them (the speaker colour, a cue's speaker) was not. */
class ChoicesNotSaved extends Error {
  constructor(
    cause: unknown,
    /** What was not written, to follow "was saved, but": "its speaker colour was not". */
    readonly part: string,
  ) {
    super(apiErrorMessage(cause));
    this.cause = cause;
  }
}

/** The choices still unwritten, as the message names them. */
const unwritten = (colour: boolean, cues: number): string => {
  if (colour) return cues > 0 ? 'its speaker colour and cue speakers were not' : 'its speaker colour was not';
  return 'a cue’s speaker was not';
};

/** A draft as the editor compares what is on screen with what a Save sent: the Save writes the cue picks and the reload empties them. */
const typedOf = (draft: Draft): string => JSON.stringify({ ...draft, cues: {} });

/** An entry's typed text whose Save failed after its panel had gone: what was typed, and what it was typed over. */
type KeptEntry = { draft: Draft; base: Draft };

/** Why a control waits while another change saves: its tooltip, a keyboard reaches it (#3339). */
const BUSY_REASON = 'Another change is still saving.';
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The Story Bible's types, read again whenever the entries are (a reload after a change) or the page's own list of them, so the page's Retry covers this read; none until read or when the read fails,
 * so nothing speaks then, and `failed` says so for the entry to show. */
function useGuideTypes(
  entities: readonly GuideEntity[],
  pageTypes?: readonly GuideType[],
): { types: GuideType[]; unread: boolean; failed: boolean; checkAgain: () => void } {
  const storyBible = usePort('storyBible');
  const [types, setTypes] = useState<GuideType[]>(NO_TYPES);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let current = true;
    storyBible.guideTypes().then(
      (read) => {
        if (!current) return;
        setTypes(read);
        setFailed(false);
      },
      () => {
        if (!current) return;
        setTypes(NO_TYPES);
        setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [storyBible, entities, pageTypes, nonce]);
  // `unread`: not answered yet, well or not, so whether the entry speaks is not known.
  return { types, unread: types === NO_TYPES && !failed, failed, checkAgain: () => setNonce((n) => n + 1) };
}

/** Why Add name is off, and what Enter says on a box with nothing in it to add. */
const ADD_NAME_FIRST = 'Type a name to add first.';
const sameName = (a: string, b: string) => visibleKey(a).trim().toLowerCase() === visibleKey(b).trim().toLowerCase();
const hasName = (entry: GuideEntity, text: string) => sameName(entry.canonical_name, text) || entry.aliases.some((alias) => sameName(alias.text, text));
/** The other entry that already has `text` as its name or one of its names, ignoring case; a draft is not an entry yet. */
const nameOwner = (entries: readonly GuideEntity[], text: string, exceptId: string) =>
  entries.find((row) => row.id !== exceptId && row.category !== 'Draft' && hasName(row, text));

/**
 * The entry's card: the panel look (panelStyles.ts) with the name as its heading, or, while the entry is edited, as a bare 26 px input in the
 * header with no label of its own (the mock's EntryEditor). Always the same elements, so turning Edit on does not rebuild the body.
 */
/** The read view's one line for the entry's empty text parts: "Not written yet: How they talk, How they act." */
function NotWritten({ labels }: { labels: string[] }) {
  if (labels.length === 0) return null;
  return (
    <p className="m-0 text-[0.82rem] text-[var(--text-muted)]">
      Not written yet:{' '}
      {labels.map((label, index) => (
        <Fragment key={label}>
          {index > 0 && ', '}
          <span>{label}</span>
        </Fragment>
      ))}
      .
    </p>
  );
}

function EntryFrame({
  place,
  title,
  nameInput,
  leading,
  subtitle,
  actions,
  className,
  busy = false,
  children,
}: {
  /** The body's own scroll place, kept for Back (`PageScroll`). */
  place: string;
  title: string;
  nameInput?: ReactNode;
  leading: ReactNode;
  subtitle: ReactNode;
  actions: ReactNode;
  className: string;
  /** A save is running: the body is `aria-busy` while the entry is written, and the header says Saving (R3SB1-11). Not dimmed: dimmed text fails contrast. */
  busy?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={`${PANEL_FRAME_CLASS} flex flex-col overflow-hidden ${className}`}>
      <div className={PANEL_HEADER_CLASS}>
        {/* PanelHeader's 12 rem basis: beside wide actions the name keeps that much and the actions wrap under it (SBX-7). The name, the
            kind and the status sit on one centred line (SBX-6). */}
        <div className="flex min-w-0 flex-[1_1_12rem] flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="flex flex-none items-center gap-2">{leading}</span>
          {/* The heading stays for assistive technology while the input stands in for it, so the sections below keep their level. */}
          <h2 id={titleId} className={nameInput ? 'sr-only' : PANEL_ENTRY_TITLE_CLASS}>
            {title}
          </h2>
          {nameInput}
          <div className={PANEL_SUBTITLE_CLASS}>{subtitle}</div>
        </div>
        {/* The negative margin lets the 36 px buttons sit in the 50 px header without growing it, as PanelHeader does. */}
        <div className="-my-[0.3125rem] flex flex-wrap items-center gap-2" onMouseDown={holdFocusOnSecondClick}>
          {actions}
        </div>
      </div>
      <div
        className={`${PANEL_BODY_CLASS} ${PANEL_SCROLL_BODY_CLASS}`}
        tabIndex={0}
        role="group"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        data-keep-scroll={place}
      >
        {children}
      </div>
    </section>
  );
}

/** The entry's header button that opens the Script page's Find on its name. Drawn only inside the router, which every page has. */
function FindInManuscript({ name }: { name: string }) {
  const navigate = useGuardedNavigate();
  return (
    <TooltipTarget text="Find in the manuscript">
      <IconButton label="Find in the manuscript" onClick={firstClickOnly(() => navigate(addressPath({ page: 'script', find: name })))}>
        <Icon name="find" />
      </IconButton>
    </TooltipTarget>
  );
}

/**
 * The header's buttons take each other's places (Delete where Edit was, Find where Save was or where Lock was), so the second click of a
 * double click does nothing on whichever one moved under the pointer (#4467).
 */
const firstClickOnly = (act: () => void) => (event: React.MouseEvent) => {
  if (isSecondClick(event)) return;
  // Nor the second press of a double Enter or Space, where the button stays and changes its meaning (Lock becomes Unlock).
  if (event.detail === 0) handFocusAfterPress(event.currentTarget as HTMLElement);
  act();
};

const DISCARD_WAITS = 'Saving. Wait for it to finish.';

/** An Enter this soon after an add is the same keypress arriving twice. */
const SAME_PRESS_MS = 600;

/** What the entry list asks the open entry to do (its right-click menu). `nonce` makes the same command twice two commands. */
export type EntryCommand = { id: string; kind: 'review' | 'delete'; nonce: number };

const NO_CHAPTERS: readonly ChapterRef[] = [];
/** The rule over a titled section of the entry, as Properties, Relationships and Appears in draw it; an empty section draws none. */
const SECTION_RULE = 'border-t border-[var(--border)] pt-4 empty:hidden';
const NO_PRONUNCIATION_REASON = 'No pronunciation exists for this name yet.';
const VERIFY_FIRST_REASON = 'Verify or reject its suggestions first.';

export function GuideDetail({
  entity,
  isNewDraft = false,
  onDiscardNewDraft,
  onOpenEntry,
  onCreatedNewDraft,
  entities,
  reload,
  notify,
  goToManuscript,
  samplePlayer,
  toVerify = 0,
  chapters = NO_CHAPTERS,
  suggested,
  pageTypes,
  command,
  onCommandTaken,
  keptNewKey,
  onOpenNewEntry,
}: {
  entity?: GuideEntity;
  // A brand-new entity with no backend record yet - see Guide.tsx's
  // pendingNewEntity/emptyGuideEntity. Nothing is written until a category
  // is chosen, so navigating away just discards it instead of orphaning a
  // "Draft"-category record.
  isNewDraft?: boolean;
  onDiscardNewDraft?: () => void;
  /** Opens an entry as a press on its row does (asking about unsaved text first). */
  onOpenEntry?: (id: string) => void;
  onCreatedNewDraft?: (id: string) => void;
  entities: GuideEntity[];
  reload: (selectId?: string) => Promise<void>;
  notify: Notify;
  // A method, so Guide's (chapter, paragraph) handler still fits; the Appears in list calls it with a chapter alone.
  goToManuscript(chapter: string, paragraph?: number): void;
  /** The page's one voice-sample player; an entry drawn alone has its own. */
  samplePlayer?: SamplePlayer;
  // How many of this entry's extraction suggestions are still to be verified; Mark reviewed waits until none are.
  toVerify?: number;
  /** The manuscript's chapters, for Appears in; the page reads them once. */
  chapters?: readonly ChapterRef[];
  /** The entry's accepted claims and the suggestions to verify (the mock's EntryEditor), built by the page that holds the suggestion list. */
  suggested?: ReactNode;
  /** The types as the page last read them. */
  pageTypes?: readonly GuideType[];
  /** A command from the entry list's right-click menu for this entry: Mark reviewed runs the button's own action, Delete opens its confirm. */
  command?: EntryCommand;
  /** The command has been taken, so the page can drop it. */
  onCommandTaken?: () => void;
  /** The new entry being named is one that was not created: the key its typed name is kept under (#4540). */
  keptNewKey?: string;
  /** Brings back the form of a new entry that was not created. */
  onOpenNewEntry?: (key: string) => void;
}) {
  const aliasRemoval = useRowRemoval();
  const api = useApi();
  const journal = useJournalOrOwn();
  const { types, unread: typesUnread, failed: typesFailed, checkAgain: checkTypesAgain } = useGuideTypes(entities, pageTypes);
  const speaks = entity ? canSpeak(types, entity.category) : false;
  // The voice samples, the reference clips and the dialogue cues of a speaker: its lower sections wait for the three (#4060). Until the types are
  // read nothing says whether it is one, so they wait for the types too, or they would be drawn, taken away and drawn again.
  const reads = useEntryReads(isNewDraft ? 0 : typesUnread ? 1 : speaks ? 3 : 0);
  // Whether the entry speaks also decides the lines above Properties, so everything from the talk fields down waits for the types (#5240).
  const typed = useEntryReads(!isNewDraft && typesUnread ? 1 : 0);
  /** The dot beside a category: its type's colour (a Needs Review or Draft entry is amber), the same as its chip and its list swatch. */
  const dotOf = (category: string): string => `var(${entryColour(types, category).line})`;
  // The Find button navigates, so it needs the router every page has; a detail drawn outside one (a story, a unit test) has none.
  const inRouter = useInRouterContext();
  const [draft, setDraft] = useState<Draft>({
    name: '',
    description: '',
    personality: '',
    context: '',
    properties: [],
    talk: NO_TALK,
    speakerColour: 0,
    cues: {},
  });
  const [propertyError, setPropertyError] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [aliasQuery, setAliasQuery] = useState('');
  // A name the narrator asked to add that the entry or another entry already has: the Names box says so, and for another entry's offers to merge it in.
  /** When the last add was made (ms, 0 once the box is typed in): an Enter within SAME_PRESS_MS of it is the same press, not an empty name (#3382 f). */
  const justAdded = useRef(0);
  const [nameNote, setNameNote] = useState<{ text: string; ownerId?: string; blank?: boolean }>();
  const [nameError, setNameError] = useState<string>();
  // What Ctrl+S refused is marked on its field and said once, in the shortcut's message.
  // One flag per field: typing in the name must not let a property's old error pop up.
  const [quietName, setQuietName] = useState(false);
  const [quietProperty, setQuietProperty] = useState(false);
  useErrorToast(quietName ? undefined : nameError);
  const [confirmation, setConfirmation] = useState<'delete'>();
  const nameField = useRef<HTMLInputElement>(null);
  const [ttsPrompt, setTtsPrompt] = useState<{ preview: PreviewAssetRequired; aliasIndex?: number }>();
  // Every action that changes the Story Bible goes through this: one at a time, the control that started it says so, and the others
  // wait. Each is a Python process that rewrites the same file, so two at once could lose an update.
  const mutation = usePendingAction();
  // A lock sent from an earlier panel of this entry holds its Lock and Edit too (#4522).
  const requests = useRequestOut(api);
  // A delete sent before this question was asked holds it: its own entry's, or a bulk delete's.
  const deleteKeys = entity ? [`entry-delete:${entity.id}`, 'entry-delete-bulk'] : [];
  const lockPending = entity !== undefined && entity !== null && requests.isOut(`entry-lock:${entity.id}`);
  const heldDelete = confirmation === 'delete' && !mutation.isPending('delete') ? deleteKeys.filter(requests.isOut) : [];
  // Only this entry's own delete does what the question asks. A bulk delete may not have included it, or may have failed on it: that one only
  // lifts the hold.
  useCloseWhenEnded(requests, heldDelete.includes(deleteKeys[0]!) ? [deleteKeys[0]!] : [], () => setConfirmation(undefined));
  const pronunciationSources = usePronunciationSources();
  // This panel is one entry's (keyed by it): a late answer finds it gone when the narrator has opened another. A reload after an action never
  // names an entry, so the answer refreshes the list and leaves open what is open (#4522); what is said then names the entry it was for.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const { playingPreview, loadingPreview, playPreview } = usePreviewAudio({
    resetKey: entity,
    requestPreview: (aliasIndex) => {
      if (!entity) throw new Error('Select a Story Bible entry before previewing it.');
      return api.guidePreview(entity.id, aliasIndex);
    },
    onAssetRequired: (preview, aliasIndex) => {
      setTtsPrompt({ preview, aliasIndex });
    },
    notify,
  });

  // Selecting a different entry always starts read-only; a reload of the same
  // entry (after Save, an alias change, ...) keeps its mode.
  // Done while rendering, not in an effect: an effect also runs on mount, after React may have flushed a click on Edit that came in
  // right after the entry first drew, and it would turn that edit mode off again.
  const [shownId, setShownId] = useState(entity?.id);
  if (shownId !== entity?.id) {
    setShownId(entity?.id);
    setEditing(false);
  }
  // The pressed button goes with the mode it changes, so focus is given where the narrator carries on (#4467): the name field on Edit, Edit
  // on Save and Discard. Only when the press left focus nowhere.
  const editButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<'field' | 'edit' | 'reviewed'>(undefined);
  // Focus waiting on Edit for another panel's lock: when the lock lands Edit goes, and Unlock is what stands in its place (#4523).
  const lockButton = useRef<HTMLButtonElement>(null);
  const onHeldEdit = useRef(false);
  useEffect(() => {
    const target = focusAfter.current === 'field' && editing ? nameField.current : focusAfter.current === 'edit' && !editing ? editButton.current : null;
    if (!target) return;
    focusAfter.current = undefined;
    // Held: the second Enter of a double press on Save or Discard must not open the editor again.
    if (!document.activeElement || document.activeElement === document.body) handFocusAfterPress(target);
  }, [editing]);
  useEffect(() => {
    if (focusAfter.current !== 'reviewed') return;
    focusAfter.current = undefined;
    if (editButton.current && (!document.activeElement || document.activeElement === document.body)) handFocusAfterPress(editButton.current);
  }, [entity]);
  useEffect(() => {
    if (!onHeldEdit.current || !entity?.locked) return;
    onHeldEdit.current = false;
    if (!document.activeElement || document.activeElement === document.body) lockButton.current?.focus();
  }, [entity?.locked]);
  // What was half done for one entry (an offer to merge, a relationship being written) is not carried to the next.
  useEffect(() => {
    setNameNote(undefined);
  }, [entity?.id]);
  // A new entry opens with its name ready to type over (the mock's NameBox); starting another one while it is open does the same.
  // The field holds the draft's name only once the draft has been set from the entry, a render after this one, so the name is selected then.
  const selectName = useRef(false);
  useEffect(() => {
    if (!isNewDraft) return;
    nameField.current?.focus();
    selectName.current = true;
  }, [isNewDraft, entity]);
  useEffect(() => {
    if (!selectName.current || !nameField.current || nameField.current.value !== (entity?.canonical_name ?? '')) return;
    selectName.current = false;
    nameField.current.select();
  }, [isNewDraft, entity, draft.name]);
  // By id: a reload of the same entry (Ctrl+S keeps it open) must not wipe a name typed and not added.
  useEffect(() => {
    setAliasQuery('');
  }, [entity?.id]);
  useEffect(() => {
    setNameError(undefined);
    setTtsPrompt(undefined);
    setPropertyError(undefined);
  }, [entity]);
  // The draft is the entry's, its talk rows split out once the types say it speaks. A change of the types alone (they arrive
  // after the entry) leaves a draft being edited as typed; a new or reloaded entry always replaces it.
  const draftEntity = useRef<GuideEntity>(undefined);
  // What the draft was made from the last time it was set from the entry: a reload of the entry being edited (a relationship completed, a name added, a category
  // changed, a Rescan) only replaces the fields the narrator has not touched since, so typed text is never swapped for the saved text (#3457).
  const draftBase = useRef<Draft>(undefined);
  const editingNow = useRef(editing);
  editingNow.current = editing;
  useEffect(() => {
    if (!entity || (draftEntity.current === entity && editingNow.current)) return;
    const fresh = draftOf(entity, speaks);
    const reloadOfEditedEntry = draftEntity.current?.id === entity.id && editingNow.current && draftBase.current !== undefined;
    draftEntity.current = entity;
    const base = draftBase.current;
    draftBase.current = fresh;
    if (!reloadOfEditedEntry || !base) {
      setDraft(fresh);
      return;
    }
    setDraft((current) => {
      const merged: Record<string, unknown> = {};
      for (const key of Object.keys(fresh) as (keyof Draft)[]) {
        merged[key] = JSON.stringify(current[key]) === JSON.stringify(base[key]) ? fresh[key] : current[key];
      }
      return merged as Draft;
    });
  }, [entity, speaks]);

  // The types answering moves the talk values out of Properties. In the read view that is done before paint, or a written talk field lands a frame
  // after the rest (#5240). Only this: the effect above keeps its own time, which a save's reload depends on.
  useLayoutEffect(() => {
    if (entity && !editingNow.current) setDraft(draftOf(entity, speaks));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the types' answer alone; a new or reloaded entry is the effect above's.
  }, [speaks]);

  // The entry list's menu asked this entry to do something: it does what its own button does, once per command.
  const commandRun = useRef<(kind: EntryCommand['kind']) => void>(undefined);
  const takenCommand = useRef<number>(undefined);
  useEffect(() => {
    if (!command || !entity || command.id !== entity.id || isNewDraft || takenCommand.current === command.nonce) return;
    takenCommand.current = command.nonce;
    commandRun.current?.(command.kind);
    onCommandTaken?.();
  });

  const drafts = useUnsavedDrafts();
  // A name typed in "Add a name" and not added is held text, and nothing can add it from the question: it offers to keep editing or discard it (#3457).
  useUnsavedDraft('story-bible-alias-query', {
    dirty: Boolean(entity && editing && !entity.locked && !isNewDraft && hasVisibleText(aliasQuery)),
    label: `the name “${isolatedIfRtl(shortName(aliasQuery, 18))}” you are adding`,
    brief: 'a name you are adding',
    needs: 'you to press Add name',
    discard: () => {
      setAliasQuery('');
      setNameNote(undefined);
    },
  });
  const draftNow = useRef(draft);
  draftNow.current = draft;
  // A Save that failed after its panel had gone gives the text back to whichever panel of the entry is open next (#4540). It waits for the types, which say
  // whether says, does and knows are fields of their own, and for a lock to go. A field typed in since is left as it is.
  const keptKey = isNewDraft ? keptNewKey : entity ? drafts.keyFor(`story-bible-entry:${entity.id}`) : undefined;
  const kept = keptKey ? drafts.kept(keptKey) : undefined;
  // Text already kept when this panel opened has had its message; text that lands in an open panel has not.
  const openedWithKept = useRef(Boolean(kept));
  useEffect(() => {
    const base = draftBase.current;
    if (!kept || !keptKey || !base) return;
    if (isNewDraft) {
      drafts.forget(keptKey);
      setDraft((current) => ({ ...current, name: kept.text as string }));
      return;
    }
    if (entity?.locked || types.length === 0) return;
    const { draft: typedDraft, base: typedOver } = kept.text as KeptEntry;
    drafts.forget(keptKey, !openedWithKept.current);
    setEditing(true);
    setDraft((current) => {
      const merged: Record<string, unknown> = {};
      for (const key of Object.keys(current) as (keyof Draft)[]) {
        const untouched = JSON.stringify(current[key]) === JSON.stringify(base[key]);
        const typed = JSON.stringify(typedDraft[key]) !== JSON.stringify(typedOver[key]);
        merged[key] = untouched && typed ? typedDraft[key] : current[key];
      }
      return merged as Draft;
    });
  }, [kept, keptKey, isNewDraft, entity, types, drafts]);
  /** Taken as an entry's save is sent; the answer says whether it landed, and keeps the text when it did not and the panel has gone. */
  const keepIfLost = () => {
    const key = drafts.keyFor(`story-bible-entry:${entity!.id}`);
    const since = drafts.savedCount(key);
    const base = draftBase.current!;
    return (ok: boolean) => {
      if (ok) drafts.saved(key);
      else if (!open.current) {
        const entry = { name: entity!.canonical_name, open: () => onOpenEntry?.(entity!.id) };
        drafts.keep(key, { ...entry, text: { draft: draftNow.current, base } satisfies KeptEntry }, since);
      }
    };
  };
  // An entry being edited holds typed text until Save; leaving the page asks first (#3400). An edit put back as it was holds nothing.
  const saveEntryRef = useRef<() => Promise<boolean>>(undefined);
  const saveEntryStayingRef = useRef<() => Promise<StayingSave>>(undefined);
  /** The entry's save now out, from either way of saving: the values it sent, and why it did not save ('' once saved). */
  const sending = useRef<{ sent: string; result: Promise<string> }>(undefined);
  /** The values last saved, so a message said late does not call text unsaved that a later Save stored. */
  const lastSaved = useRef<string>(undefined);
  /** Why the entry's save last failed, for the leave question's message. */
  const whyNot = useRef<string>(undefined);
  /** The save now starting was asked by the leave question. */
  const askedByQuestion = useRef(false);
  // What waited for a save goes on only once its reload is drawn and merged: sooner, it would read the entry from before it.
  const redrawn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const track = (sent: string, result: Promise<string>) => {
    const running = {
      sent,
      result: result
        .then((problem) => {
          if (problem === '') lastSaved.current = JSON.stringify({ ...JSON.parse(sent), cues: {} });
          return problem;
        })
        .finally(() => sending.current === running && (sending.current = undefined)),
    };
    sending.current = running;
  };
  // The entry's own Save and the question's Save & continue share one request (#3404).
  const saveEntryShared = useSharedSave(() => saveEntryRef.current?.() ?? Promise.resolve(true));
  useUnsavedDraft('story-bible-entry', {
    dirty: Boolean(
      entity &&
      editing &&
      !entity.locked &&
      !isNewDraft &&
      JSON.stringify(valuesOf(draft, speaks)) !== JSON.stringify(valuesOf(draftOf(entity, speaks), speaks)),
    ),
    label: `your changes to ${isolatedIfRtl(shortName(entity?.canonical_name ?? 'this entry', 16))}`,
    brief: 'your entry edit',
    // The leave question says why itself (#4634), so this save marks its field and says nothing of its own.
    save: async () => {
      askedByQuestion.current = true;
      // Cleared however it ends: a question that joins a save already running never reaches `saveEntry`.
      try {
        return await saveEntryShared();
      } finally {
        askedByQuestion.current = false;
      }
    },
    whyNot: () => whyNot.current,
    saveStaying: () => saveEntryStayingRef.current!(),
    discard: () => {
      // The panel reopened before a slow failure was said has the message left up: it goes with the text.
      overlay.dismissTopic(keptTopic(drafts.keyFor(`story-bible-entry:${entity?.id}`)));
      setEditing(false);
    },
  });

  // A new entry has no record until a category is chosen, so its typed name has nothing to save: the question offers to keep editing or discard it.
  useUnsavedDraft('story-bible-new-entry', {
    dirty: Boolean(entity && isNewDraft && hasVisibleText(draft.name) && draft.name !== entity.canonical_name),
    label: `the new entry “${isolatedIfRtl(shortName(draft.name, 18))}”`,
    brief: 'a new entry',
    needs: 'a category chosen',
    discard: () => onDiscardNewDraft?.(),
  });

  // Until the types are read the kept text cannot be put back, and an edit saved without it would drop it unseen: Edit waits.
  const keptWaits = Boolean(kept) && !isNewDraft && types.length === 0;
  const editReason = keptWaits ? 'What you typed comes back once the entry types are read.' : mutation.isBusy || lockPending ? BUSY_REASON : '';
  if (!entity) return <Panel>No matching entities. Build the guide to discover names and terms.</Panel>;
  const locked = entity.locked;
  // Entries open read-only: Edit reveals the form controls and Save.
  // A locked entry cannot be edited at all, and a brand-new draft is created by
  // choosing its category rather than through the edit form.
  const canEdit = !locked && !isNewDraft;
  const editingDisabled = !canEdit || !editing;
  const startEditing = () => {
    focusAfter.current = 'field';
    setEditing(true);
  };
  const stopEditing = () => {
    overlay.dismissTopic(keptTopic(drafts.keyFor(`story-bible-entry:${entity.id}`)));
    focusAfter.current = 'edit';
    setEditing(false);
    setPropertyError(undefined);
    setDraft(draftOf(entity, speaks));
    // Discard changes throws the whole edit away, the name typed in Add a name with it: it would be held again, hidden, when Edit opens the entry once more (#3457 B9).
    setAliasQuery('');
    setNameNote(undefined);
  };
  // The properties go with a Save only when they changed, so a Save of a name alone does not rewrite them.
  /** What the entry's Save would send, or why it cannot be saved, with the field at fault marked. */
  const entryToSend = (): { values: Record<string, string> } | { why: string } => {
    const problem = propertyProblem(draft.properties, speaks);
    if (problem) {
      setPropertyError(problem);
      return { why: problem };
    }
    const nameIssue = nameProblem(draft.name);
    if (nameIssue) {
      setNameError(nameIssue);
      return { why: hasVisibleText(draft.name) ? nameIssue : 'it needs a name.' };
    }
    const saved = propertiesOf(entity, speaks);
    const { properties, ...text } = fieldsOf(draft, speaks);
    const values: Record<string, string> = { ...text };
    if (!sameProperties(properties, speaks ? withTalk(saved.rest, saved.talk) : entity.properties)) values.properties = JSON.stringify(properties);
    return { values };
  };
  const saveEntry = async (): Promise<boolean> => {
    // A save Ctrl+S has out is waited for, not reported as a failure.
    if (sending.current) {
      await sending.current.result;
      await redrawn();
      return saveEntryRef.current!();
    }
    const asked = askedByQuestion.current;
    setQuietName(asked);
    setQuietProperty(asked);
    // Saving leaves edit mode and takes along a draft beside this one that cannot be saved (a half-filled relationship row, an approval note): the entry's own Save
    // refuses as the question does (#3400 D1), and says which part cannot be saved. Ctrl+S, which leaves the editor open, takes nothing along.
    const loose = drafts.heldNow().filter((held) => !held.saveable);
    if (loose.length > 0) {
      // One short sentence per case, from what the held thing says it still needs (an entry chosen under To, Add name, Approve); neutral in tone (#3457, ux-reviewer).
      const stuck = loose.find((held) => held.needs) ?? loose[0]!;
      notify(
        stuck.needs
          ? `${capitalize(stuck.label)} still needs ${stuck.needs}, so the entry was not saved.`
          : `${capitalize(stuck.label)} cannot be saved yet, so the entry was not saved.`,
      );
      return false;
    }
    const toSend = entryToSend();
    whyNot.current = 'why' in toSend ? toSend.why : undefined;
    if (!('values' in toSend)) return false;
    const sent = typedOf(draft);
    const answer = keepIfLost();
    // Asked by the leave question, a failure after Discard & continue keeps nothing: the narrator has said to drop it.
    const run = save('save', toSend.values, 'Entry saved.', draft, asked).then((ok) => {
      if (ok || !asked) answer(ok);
      return ok;
    });
    track(
      JSON.stringify(valuesOf(draft, speaks)),
      run.then((ok) => (ok ? '' : 'it could not be saved.')),
    );
    const done = await run;
    // Text typed while the request was in flight was not in it: the editor stays open with it, as an edit still to save, rather than closing over it (#3457).
    if (done && typedOf(draftNow.current) === sent) {
      focusAfter.current = 'edit';
      setEditing(false);
      setNameNote(undefined);
    }
    return done;
  };
  // Ctrl+S (#4617): the same checks and the same values, but the editor stays open and the one message is the shortcut's.
  const saveEntryStaying = async (): Promise<StayingSave> => {
    let partly = false;
    const name = `“${isolatedIfRtl(shortName(entity.canonical_name, 32))}”`;
    // Said by the name it has now: a rename is the one thing the old name would hide.
    const answered = (problem: string): StayingSave =>
      problem === ''
        ? {
            name: `“${isolatedIfRtl(shortName(draftNow.current.name.trim(), 32))}”`,
            since: () => JSON.stringify(valuesOf(draftNow.current, speaks)) !== lastSaved.current,
          }
        : { name, problem, ...(partly ? { partly: true as const } : {}) };
    const out = sending.current;
    if (out) {
      const problem = await out.result;
      await redrawn();
      // The same text is not sent twice: this press gets that save's own answer. Newer text is sent after it.
      return JSON.stringify(valuesOf(draftNow.current, speaks)) === out.sent ? answered(problem) : saveEntryStayingRef.current!();
    }
    setQuietName(true);
    setQuietProperty(true);
    const toSend = entryToSend();
    if (!('values' in toSend)) return { name, problem: toSend.why };
    const sent = JSON.stringify(valuesOf(draft, speaks));
    const answer = keepIfLost();
    const run = mutation
      .run('save', async () => {
        try {
          await api.guideEdit(entity.id, toSend.values);
          await saveChoices(draft);
          draftBase.current = draft;
          await reload();
          answer(true);
          return '';
        } catch (error) {
          answer(false);
          partly = error instanceof ChoicesNotSaved;
          return error instanceof ChoicesNotSaved ? `${error.part}: ${error.message}` : apiErrorMessage(error);
        }
      })
      .then((problem) => problem ?? 'another change to this entry is still being saved.');
    track(sent, run);
    const problem = await run;
    await redrawn();
    return answered(problem);
  };
  saveEntryStayingRef.current = saveEntryStaying;
  saveEntryRef.current = saveEntry;
  // An entry cannot be saved with no name or with one another entry has (the mock's renameEntry).
  const nameProblem = (name: string) => {
    if (!hasVisibleText(name)) return 'Give this entry a name.';
    const owner = nameOwner(entities, name, entity.id);
    return owner ? `“${name.trim()}” is already a name of ${owner.canonical_name}.` : undefined;
  };

  // A failure the narrator has walked away from names the entry and offers the way back, through the usual unsaved-changes question (#4522).
  const called = `“${isolatedIfRtl(entity.canonical_name)}”`;
  const sayFailed = (what: string, error: unknown, { reason = describeApiError(error), openId = entity.id, topic = undefined as string | undefined } = {}) => {
    if (open.current) return notify(reason, 'error');
    const say = (there: boolean) => {
      const open = there ? { label: 'Open', onAction: () => onOpenEntry?.(openId) } : undefined;
      // Passed only when there is a topic, so a message with none is the call it always was.
      const about: Parameters<Notify> extends [string, unknown?, unknown?, ...infer Rest] ? Rest : never = topic ? [undefined, undefined, topic] : [];
      notify(`${what}: ${reason}`, 'error', open, ...about);
    };
    // No Open on an entry that has gone, which a failed delete or merge may be saying. The failure is not held up by the read: a list that cannot be
    // read, or has not answered within a second, still offers it.
    const late = new Promise<boolean>((resolve) => setTimeout(resolve, ENTRY_STILL_THERE_MS, true));
    void Promise.race([
      api.guideEntities().then(
        (list) => list.some((row) => row.id === openId),
        () => true,
      ),
      late,
    ]).then(say);
  };
  /** A relationship by both its ends, where the other one is known. */
  const relationshipWith = (other: string | undefined) =>
    other ? `The relationship of ${called} with “${isolatedIfRtl(other)}”` : `A relationship of ${called}`;

  // `sent`: the draft these values came from. Once saved it is what the reload is merged against, so a field changed since, even back to its old text, is kept.
  const save = async (key: string, values: Record<string, string>, message: string, sent?: Draft, quietFailure = false): Promise<boolean> =>
    (await mutation.run(key, async () => {
      const keptEntryKey = drafts.keyFor(`story-bible-entry:${entity.id}`);
      try {
        await api.guideEdit(entity.id, values);
        if (sent) {
          await saveChoices(sent);
          draftBase.current = sent;
        }
        notify(open.current ? message : `Saved “${isolatedIfRtl(entity.canonical_name)}”.`);
        await reload();
        return true;
      } catch (error) {
        whyNot.current = apiErrorMessage(error);
        // A typed Save's message goes with the text kept for it.
        const what = error instanceof ChoicesNotSaved ? `${called} was saved, but ${error.part}` : `${called} was not saved`;
        // On the open entry the message is the reason alone, so it says here which part was saved.
        const reason =
          open.current && error instanceof ChoicesNotSaved ? `The entry was saved, but ${error.part}: ${describeApiError(error.cause)}` : undefined;
        if (!quietFailure) sayFailed(what, error, { topic: sent && keptTopic(keptEntryKey), reason });
        return false;
      }
    })) ?? false;
  const setAliasTexts = (aliases: string[]) => save('alias', { aliases: aliases.join(';') }, 'Aliases updated.');
  // Removing a name is one journal entry, so the toast's Undo, Ctrl+Z and History bring it back with everything it had (#4531).
  const removeAlias = (name: string) =>
    mutation.run(`alias:${name}`, async () => {
      const { id } = entity;
      const refuse = (reason: string) => ({ ok: false as const, refusal: { code: 'host_refused', reason } });
      const done = await journal.act<string>({
        label: `Removed the name “${isolatedIfRtl(name)}” from “${isolatedIfRtl(entity.canonical_name)}”`,
        touches: [`storyBible/entities/${id}`],
        run: async () => {
          try {
            return { ok: true, value: (await api.guideAliasRemove(id, name)).undoId };
          } catch (error) {
            return refuse(apiErrorMessage(error));
          }
        },
        undo: async (undoId) => {
          try {
            await api.guideAliasRestore(id, undoId);
            await reload();
            return { ok: true, value: null };
          } catch (error) {
            const why = apiErrorMessage(error);
            const reason = `“${isolatedIfRtl(name)}” was not put back: ${why}${/[.!?]$/.test(why) ? '' : '.'}`;
            return NEVER_PUT_BACK.includes(why) ? goneForGood(reason) : refuse(reason);
          }
        },
      });
      if (!done.ok) {
        const why = done.refusal.reason;
        // With the entry open the message is the reason alone, so it says what failed itself; left behind, `sayFailed` puts what
        // failed in front, and it names the entry too.
        sayFailed(`The name “${isolatedIfRtl(name)}” of ${called} was not removed`, undefined, {
          reason: open.current ? `“${isolatedIfRtl(name)}” was not removed: ${why}` : why,
        });
        return;
      }
      const entry = done.value.id;
      overlay.toastUndo(
        `Removed “${isolatedIfRtl(name)}”.`,
        async () => {
          const undone = await journal.undo(entry);
          return undone.ok ? { ok: true as const } : undone;
        },
        { entry },
      );
      try {
        await reload();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  const clearAliasMatch = () => {
    setAliasQuery('');
    setNameNote(undefined);
  };
  // The text in the Names box is a name this entry or another entry already has (ignoring case): adding it would make a copy.
  const typedOwner = () => {
    const value = aliasQuery.trim();
    if (!hasVisibleText(value)) return undefined;
    if (hasName(entity, value)) return { text: value };
    const owner = nameOwner(entities, value, entity.id);
    return owner ? { text: value, ownerId: owner.id } : undefined;
  };
  const addAliasFromQuery = () => {
    const value = aliasQuery.trim();
    // Another action is running: keep what was typed instead of clearing it and adding nothing.
    if (mutation.isBusy) return;
    // Enter on nothing, or on a name that draws nothing, says so (the button is off with the same reason). A second Enter within SAME_PRESS_MS of an
    // add finds the box it just emptied: that is the same press twice, not a blank name; a later one is a new decision.
    if (!hasVisibleText(value)) {
      if (Date.now() - justAdded.current > SAME_PRESS_MS) setNameNote({ text: '', blank: true });
      return;
    }
    const taken = typedOwner();
    if (taken) {
      setNameNote(taken);
      return;
    }
    clearAliasMatch();
    justAdded.current = Date.now();
    void setAliasTexts([...entity.aliases.map((alias) => alias.text), value]);
  };
  const closeVoicePrompt = () => setTtsPrompt(undefined);
  const createNewEntity = (category: string) => {
    const issue = nameProblem(draft.name);
    if (issue) {
      setNameError(issue);
      return;
    }
    const name = draft.name.trim();
    const key = drafts.keyFor(`story-bible-new:${name}`);
    const since = drafts.savedCount(key);
    return mutation.run('create', async () => {
      try {
        const id = await api.guideCreate(draft.name.trim(), category, []);
        drafts.saved(key);
        // Left behind, it is named: the narrator is looking at something else (#4522).
        notify(open.current ? 'Entry created.' : `Created “${isolatedIfRtl(draft.name.trim())}”.`);
        // A draft the narrator has left is not opened over what they are on now.
        if (open.current) onCreatedNewDraft?.(id);
        else await reload();
      } catch (error) {
        const reason = describeApiError(error);
        if (open.current) return notify(reason, 'error');
        const back = () => onOpenNewEntry?.(key);
        drafts.keep(key, { name, open: back, text: name }, since);
        notify(`“${isolatedIfRtl(name)}” was not created: ${reason}`, 'error', { label: 'Open', onAction: back }, undefined, undefined, keptTopic(key));
      }
    });
  };
  const rescanOccurrences = () =>
    mutation.run('rescan', async () => {
      try {
        await api.guideRescan(entity.id);
        notify(open.current ? 'Occurrences rescanned.' : `Occurrences of ${called} rescanned.`);
        await reload();
      } catch (error) {
        sayFailed(`${called} was not rescanned`, error);
      }
    });
  const setLocked = () =>
    mutation.run('lock', async () => {
      try {
        // Held until the entry is read back locked, not only until the host answers: until then the page still shows it unlocked.
        await requests.during(`entry-lock:${entity.id}`, async () => {
          await api.guideSetLocked(entity.id, !locked);
          const now = locked ? 'unlocked' : 'locked';
          notify(open.current ? `Entry ${now}.` : `“${isolatedIfRtl(entity.canonical_name)}” ${now}.`);
          await reload();
        });
      } catch (error) {
        sayFailed(`${called} was not ${locked ? 'unlocked' : 'locked'}`, error);
      }
    });
  /** What Save writes besides the entry's fields, after them: a speaker colour changed, and each cue given a speaker (one journal entry each, so Undo takes
   * it back). On a failure the fields stay saved: they are read again and merged, so nothing later sends the old ones back, and the picks not written stay. */
  const saveChoices = async (chosen: Draft) => {
    const written: string[] = [];
    let colour = false;
    try {
      if (chosen.speakerColour !== (entity.speaker_color ?? 0)) await api.guideSetSpeakerColor(entity.id, chosen.speakerColour);
      colour = true;
      for (const [id, { from, to }] of Object.entries(chosen.cues)) {
        const done = await attributeCue(journal, api, from, to);
        if (!done.ok) throw new Error(done.refusal.reason);
        written.push(id);
      }
    } catch (error) {
      const left = Object.fromEntries(Object.entries(chosen.cues).filter(([id]) => !written.includes(id)));
      draftBase.current = { ...chosen, speakerColour: colour ? chosen.speakerColour : (entity.speaker_color ?? 0), cues: {} };
      setDraft((current) => ({ ...current, cues: Object.fromEntries(Object.entries(current.cues).filter(([id]) => id in left)) }));
      await reload();
      throw new ChoicesNotSaved(error, unwritten(!colour, Object.keys(left).length));
    }
  };
  const pickCue = (cue: GuideDialogueCue, to: string) =>
    setDraft((current) => {
      const others = { ...current.cues };
      delete others[cue.id];
      // Choosing the speaker a line only suggests confirms it, so that is a change too.
      const same = to === (cue.speaker_entity_id ?? UNKNOWN_SPEAKER) && (cueIsConfirmed(cue) || !cue.speaker_entity_id);
      return { ...current, cues: same ? others : { ...others, [cue.id]: { from: cue, to } } };
    });
  // Mark reviewed clears the flags of the entry and every name, or of one name. Undo flags back exactly what the entry carried, so a
  // flag the narrator never had is not invented; the host is the one place that decides what a cleared entry looks like.
  const markReviewed = (aliasIndex?: number) => {
    const id = entity.id;
    const flags = reviewFlags(entity);
    const named = aliasIndex === undefined ? undefined : entity.aliases[aliasIndex]?.text;
    const restore: (number | undefined)[] =
      aliasIndex !== undefined
        ? [aliasIndex]
        : [...(flags.entry ? [undefined] : []), ...entity.aliases.flatMap((alias, index) => (flags.aliases.includes(alias.text) ? [index] : []))];
    // Arguments as an array, so a call for the entry carries no `undefined` alias index.
    const argsFor = (index: number | undefined): Parameters<typeof api.guideMarkReviewed> => (index === undefined ? [id] : [id, index]);
    return mutation.run(aliasIndex === undefined ? 'review' : `review:${aliasIndex}`, async () => {
      const refuse = (error: unknown, say: (error: unknown) => string = apiErrorMessage) => ({
        ok: false as const,
        refusal: { code: 'host_refused', reason: say(error) },
      });
      // Marking reviewed is one journal entry, so Ctrl+Z and History flag the entry back as the toast's Undo does.
      const done = await journal.act<null>({
        label: `Reviewed “${isolatedIfRtl(named ?? entity.canonical_name)}”`,
        touches: [`storyBible/entities/${id}`],
        run: async () => {
          try {
            await api.guideMarkReviewed(...argsFor(aliasIndex));
            return { ok: true, value: null };
          } catch (error) {
            return refuse(error, describeApiError);
          }
        },
        undo: async () => {
          try {
            for (const index of restore) await api.guideFlagReview(...argsFor(index));
            await reload();
            return { ok: true, value: null };
          } catch (error) {
            return refuse(error);
          }
        },
      });
      if (!done.ok) {
        sayFailed(
          named === undefined ? `${called} was not marked reviewed` : `The name “${isolatedIfRtl(named)}” of ${called} was not marked reviewed`,
          undefined,
          { reason: done.refusal.reason },
        );
        return;
      }
      // Mark reviewed, the entry's or a name's, goes with its flag: focus goes on to Edit, if the press left it nowhere (#4523).
      focusAfter.current = 'reviewed';
      const entry = done.value.id;
      overlay.toastUndo(
        `“${isolatedIfRtl(named ?? entity.canonical_name)}” reviewed.`,
        async () => {
          const undone = await journal.undo(entry);
          return undone.ok ? { ok: true as const } : undone;
        },
        { entry },
      );
      try {
        await reload();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  };
  // A relationship is held by the entry it was written from, so an incoming one is removed from the other entry.
  const removeRelationship = (row: RelationRow) =>
    mutation.run(`unrelate:${row.key}`, async () => {
      try {
        await api.guideUnrelate(row.holderId, row.targetId, row.label);
        await reload();
      } catch (error) {
        sayFailed(`${relationshipWith(row.otherName)} was not removed`, error);
      }
    });
  // A change is written as the new relationship, then the old one removed: a failure between leaves both, never neither.
  const changeRelationship = (row: RelationRow, change: { label?: string; otherId?: string }) => {
    const label = change.label ?? row.label;
    const otherId = change.otherId ?? row.otherId;
    const holderId = row.incoming ? otherId : entity.id;
    const targetId = row.incoming ? entity.id : otherId;
    if (holderId === row.holderId && targetId === row.targetId && label === row.label) return;
    return mutation.run(`rerelate:${row.key}`, async () => {
      try {
        await api.guideRelate(holderId, targetId, label);
        await api.guideUnrelate(row.holderId, row.targetId, row.label);
      } catch (error) {
        sayFailed(`${relationshipWith(row.otherName)} was not changed`, error);
      }
      await reload();
    });
  };
  const addRelationship = (otherId: string, label: string) =>
    mutation.run('relate', async () => {
      try {
        await api.guideRelate(entity.id, otherId, label);
        await reload();
        return true;
      } catch (error) {
        sayFailed(`${relationshipWith(entities.find((other) => other.id === otherId)?.canonical_name)} was not added`, error);
        return false;
      }
    });
  const deleteEntry = () =>
    mutation.run('delete', async () => {
      try {
        await requests.during(`entry-delete:${entity.id}`, () => api.guideDelete(entity.id));
        notify(`Deleted “${isolatedIfRtl(entity.canonical_name)}”.`);
        await reload();
      } catch (error) {
        sayFailed(`${called} was not deleted`, error, { reason: apiErrorMessage(error) });
      } finally {
        setConfirmation(undefined);
      }
    });
  // The source is folded into this entry in one step, and the toast's Undo takes that step back (SB-3): both entries, the re-pointed
  // relationships and the names the merge absorbed come back as they were, or the toast says why not.
  const mergeEntry = (source: GuideEntity) => {
    const target = entity;
    return mutation.run('merge', async () => {
      const refuse = (error: unknown, say: (error: unknown) => string = apiErrorMessage) => ({
        ok: false as const,
        refusal: { code: 'host_refused', reason: say(error) },
      });
      // The merge is one journal entry, so Ctrl+Z and History unmerge it as the toast's Undo does.
      const done = await journal.act<string>({
        label: `Merged “${isolatedIfRtl(source.canonical_name)}” into “${isolatedIfRtl(target.canonical_name)}”`,
        touches: [`storyBible/entities/${source.id}`, `storyBible/entities/${target.id}`],
        run: async () => {
          try {
            const { undoId } = await api.guideMerge(source.id, target.id);
            return { ok: true, value: undoId };
          } catch (error) {
            return refuse(error, describeApiError);
          }
        },
        undo: async (undoId) => {
          try {
            await api.guideUnmerge(undoId);
            await reload();
            return { ok: true, value: undoId };
          } catch (error) {
            return refuse(error);
          }
        },
      });
      if (!done.ok) {
        sayFailed(`“${isolatedIfRtl(source.canonical_name)}” was not merged into ${called}`, undefined, { reason: done.refusal.reason, openId: source.id });
        return;
      }
      clearAliasMatch();
      const entry = done.value.id;
      overlay.toastUndo(
        `Merged “${isolatedIfRtl(source.canonical_name)}” into “${isolatedIfRtl(target.canonical_name)}”.`,
        async () => {
          const undone = await journal.undo(entry);
          return undone.ok ? { ok: true as const } : undone;
        },
        { entry },
      );
      try {
        await reload();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  };
  // Merges `source` into this entry; a locked source stays, since the merge would delete it.
  const mergeButton = (source?: GuideEntity) =>
    source?.locked ? (
      <TooltipTarget text="Locked entries cannot be merged because the source would be deleted.">
        <Button variant="secondary" disabled>
          Merge into this entry
        </Button>
      </TooltipTarget>
    ) : (
      <Button
        variant="secondary"
        pending={mutation.isPending('merge')}
        disabled={!source || waiting('merge')}
        onClick={() => source && void mergeEntry(source)}
      >
        <FontAwesomeIcon icon={faCodeMerge} />
        Merge into this entry
      </Button>
    );
  // The others wait while one runs; the one that is running shows it is (`pending`).
  const waiting = (key: string) => mutation.isBlockedFor(key);
  // A control that waits on another change says so (a tooltip a keyboard reaches), not just dimmed (#3339).
  const busyReason = (key: string) => (waiting(key) ? BUSY_REASON : '');
  const onAliasKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      // Escape is a way out, not a decision to drop what was typed: with a name typed it asks (#3457).
      if (!hasVisibleText(aliasQuery)) clearAliasMatch();
      else void confirmDiscard('the name you are adding').then((discard) => discard && clearAliasMatch());
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      addAliasFromQuery();
    }
  };

  // What the list's menu can ask of this entry, set once the handlers exist; the effect above the early return calls it.
  commandRun.current = (kind) => {
    if (kind === 'delete' && !locked) setConfirmation('delete');
    if (kind === 'review' && entryFlagged(entity) && toVerify === 0) void markReviewed();
  };

  // Enter in a single-line box of the entry is its Save button: off, it says why.
  const saveOnEnter = () => {
    const blocked = busyReason('save');
    if (blocked) notify(blocked);
    else void saveEntryShared();
  };

  const kindEditable = !locked && (editing || isNewDraft);
  // The list's word for an entry the host could not type, so the header and the list agree (SBX-21).
  const kindText = typeUnknown(entity) ? 'Type not set' : categoryLabel(entity.category);

  return (
    <EntryFrame
      place={`entry:${entity.id}`}
      title={entity.canonical_name || 'New entity'}
      nameInput={
        (canEdit && editing) || isNewDraft ? (
          // As wide as the name (8 to 24 rem), so the kind stays beside it instead of drifting across the header or under it (SBX-6).
          <div className="min-w-0 flex-[0_1_auto]">
            <TextField
              ref={nameField}
              label="Name"
              aria-invalid={nameError ? true : undefined}
              value={draft.name}
              // A new entry has no Save: choosing its category creates it.
              onEnter={isNewDraft ? () => notify('Choose a category to create the entry.') : saveOnEnter}
              onChange={(name) => {
                setQuietName(false);
                setNameError(undefined);
                setDraft({ ...draft, name });
              }}
              className="[field-sizing:content] size-auto! max-w-[24rem] min-w-[8rem] border-[var(--border)]! bg-transparent! px-1! font-['Barlow_Condensed',sans-serif] text-[1.625rem]! leading-[1.2]! font-semibold hover:border-[var(--line-strong)]! focus-visible:border-[var(--accent)]! aria-invalid:border-[var(--danger)]!"
            />
          </div>
        ) : undefined
      }
      leading={<Dot color={dotOf(entity.category)} />}
      subtitle={
        <div className="flex flex-wrap items-center gap-2" style={{ position: 'relative' }}>
          {kindEditable ? (
            <Menu
              triggerClassName={`${badgeClass('pill')} ${HIT_AREA} flex-none whitespace-nowrap`}
              triggerStyle={badgeStyle(kindChipColors('entity', entryColour(types, entity.category)))}
              disabled={mutation.isBusy}
              items={(types.length > 0 ? types.map((type) => type.name) : CREATABLE_CATEGORIES).map((label) => ({
                key: label,
                label,
                leading: <Dot color={dotOf(label)} />,
                onSelect: () => {
                  if (isNewDraft) void createNewEntity(label);
                  else void save('category', { category: label }, `Category changed to ${isolatedIfRtl(label)}.`);
                },
              }))}
            >
              {kindText}
              <FontAwesomeIcon icon={faChevronDown} />
            </Menu>
          ) : (
            // The mock's read-only kind is a plain pill, not a switched-off button (R3SB1-8): the menu exists only while the kind can change.
            <span
              className={`${badgeClass('pill')} flex-none whitespace-nowrap`}
              style={badgeStyle(kindChipColors('entity', entryColour(types, entity.category)))}
            >
              {kindText}
            </span>
          )}
          {(entryFlagged(entity) || toVerify > 0) && (
            <span className="flex-none whitespace-nowrap">
              <StatusBadge tone={statusTone('needs_review')} label={statusLabel('needs_review')} />
            </span>
          )}
        </div>
      }
      actions={
        <>
          {(entryFlagged(entity) || toVerify > 0) &&
            (toVerify > 0 ? (
              <TooltipTarget text={VERIFY_FIRST_REASON}>
                <Button variant="secondary" disabled>
                  Mark reviewed
                </Button>
              </TooltipTarget>
            ) : (
              <Button
                variant="secondary"
                pending={mutation.isPending('review')}
                disabledReason={busyReason('review')}
                onClick={firstClickOnly(() => void markReviewed())}
              >
                Mark reviewed
              </Button>
            ))}
          {inRouter && <FindInManuscript name={entity.canonical_name} />}
          {/* Lock/Unlock is read-view only: it can never be pressed mid-edit, so an edit is never silently discarded by a lock. */}
          {!isNewDraft && !editing && (
            <TooltipTarget text={busyReason('lock') || (locked ? 'Unlock entry' : 'Lock entry')}>
              <IconButton
                ref={lockButton}
                label={locked ? 'Unlock entry' : 'Lock entry'}
                pending={mutation.isPending('lock') || lockPending}
                disabledReason={busyReason('lock')}
                onClick={firstClickOnly(() => void setLocked())}
              >
                <FontAwesomeIcon icon={locked ? faLock : faLockOpen} />
              </IconButton>
            </TooltipTarget>
          )}
          {canEdit && !editing && (
            <TooltipTarget text={editReason || 'Edit this entry'}>
              <IconButton
                ref={editButton}
                onFocus={() => (onHeldEdit.current = lockPending)}
                onBlur={(event) => {
                  if (event.relatedTarget) onHeldEdit.current = false;
                }}
                label="Edit this entry"
                disabledReason={editReason}
                onClick={firstClickOnly(startEditing)}
              >
                <FontAwesomeIcon icon={faPen} />
              </IconButton>
            </TooltipTarget>
          )}
          {canEdit && editing && (
            <>
              {mutation.isPending('save') && (
                <span role="status" className="text-[0.8125rem] text-[var(--text-muted)]">
                  Saving…
                </span>
              )}
              <TooltipTarget text={busyReason('save') || 'Save changes to this entry'}>
                <IconButton
                  label="Save changes to this entry"
                  pending={mutation.isPending('save')}
                  disabledReason={busyReason('save')}
                  data-entry-save
                  onClick={firstClickOnly(() => void saveEntryShared())}
                  variant="primary"
                >
                  <FontAwesomeIcon icon={faFloppyDisk} />
                </IconButton>
              </TooltipTarget>
              <TooltipTarget text={mutation.isPending('save') ? DISCARD_WAITS : 'Discard changes and stop editing'}>
                <IconButton
                  label="Discard changes"
                  // The save has already gone: Discard cannot call it back, so it waits (#4523).
                  disabledReason={mutation.isPending('save') ? DISCARD_WAITS : ''}
                  onClick={firstClickOnly(stopEditing)}
                >
                  <FontAwesomeIcon icon={faXmark} />
                </IconButton>
              </TooltipTarget>
              {/* Delete only exists in edit mode: unreachable from the read view, and set off from Save/Cancel by a divider
                  so it cannot be mis-clicked beside them (B5). A locked entry never reaches edit mode, so it never has one. */}
              <div className="ml-1 border-l pl-2" style={{ borderColor: 'var(--border)' }}>
                <TooltipTarget text={mutation.isBusy ? BUSY_REASON : 'Delete entry'}>
                  <IconButton
                    label="Delete entry"
                    variant="danger"
                    disabledReason={mutation.isBusy ? BUSY_REASON : ''}
                    onClick={firstClickOnly(() => setConfirmation('delete'))}
                  >
                    <FontAwesomeIcon icon={faTrash} />
                  </IconButton>
                </TooltipTarget>
              </div>
            </>
          )}
          {isNewDraft && (
            <TooltipTarget text="Discard the new entry">
              <IconButton label="Discard new entry" onClick={() => onDiscardNewDraft?.()}>
                <FontAwesomeIcon icon={faXmark} />
              </IconButton>
            </TooltipTarget>
          )}
        </>
      }
      className="min-h-0 flex-1"
      busy={mutation.isPending('save')}
    >
      <div className="space-y-4">
        {locked && (
          <p className="rounded px-3 py-1.5 text-[0.8125rem]" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
            <FontAwesomeIcon icon={faLock} className="mr-1.5" />
            Locked entries cannot be deleted or used as merge sources.
          </p>
        )}
        {typesFailed && (
          <ReadNotice
            what="which entries can speak"
            effect="How they talk, act and know, the speaker colour and dialogue cues are hidden for now."
            checkAgain={checkTypesAgain}
          />
        )}
        {entity.category === 'Draft' && (
          <p className="rounded px-3 py-1.5 text-xs" style={{ background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}>
            Choose a category above to finish setting up this entry.
          </p>
        )}

        <div ref={aliasRemoval.ref} className="@container">
          <div className="mb-1.5 text-[0.82rem] font-medium text-[var(--text-muted)]">Names the app links in the text, and how I say each</div>
          <ul aria-label="Names" className={`${NAMES_GRID.shared} ${canEdit && editing ? NAMES_GRID.edit : NAMES_GRID.read}`}>
            {nameRows(entity).map((row) => {
              const { aliasIndex, name, pronunciation } = row;
              const key = previewKey(aliasIndex);
              const playing = playingPreview === key;
              // One preview at a time: another name's Play says why it waits instead of looking live and doing nothing (#3339).
              const playReason = playing
                ? undefined
                : !pronunciation.ipa
                  ? NO_PRONUNCIATION_REASON
                  : loadingPreview !== undefined && loadingPreview !== key
                    ? 'Another preview is still loading.'
                    : undefined;
              const flagged = aliasIndex !== undefined && aliasFlagged(entity, name);
              return (
                // By name, not place: a name removed or put back above leaves this row, its focus and what is typed in it, as it was.
                // A hand-edited file can repeat a name, so each is numbered among its equals.
                <li
                  key={
                    aliasIndex === undefined ? 'entry' : `alias:${name}:${entity.aliases.slice(0, aliasIndex).filter((other) => other.text === name).length}`
                  }
                  className="col-span-full grid grid-cols-subgrid items-start"
                >
                  <NamePronunciation
                    entityId={entity.id}
                    row={row}
                    editing={canEdit && editing}
                    locked={locked}
                    sources={pronunciationSources}
                    reload={() => reload()}
                    notify={notify}
                    primary={aliasIndex === undefined}
                    badge={flagged && <StatusBadge tone={statusTone('needs_review')} label={statusLabel('needs_review')} />}
                    // A note from before pronunciation statuses were removed: kept readable, no longer edited.
                    note={pronunciation.note && <p className="m-0 text-xs text-[var(--text-muted)]">Note: {pronunciation.note}</p>}
                  />
                  {/* The buttons only some rows have (Mark reviewed, an alias's Remove) come first, then Play and Record, so Play and
                      Record stand in one column and every row's last button ends at the list's right edge (alignment audit A4). */}
                  <div className="flex justify-end gap-2">
                    {flagged && (
                      <TooltipTarget text={busyReason(`review:${aliasIndex}`) || `Mark ${name} reviewed`}>
                        <IconButton
                          action="markReviewed"
                          label={`Mark ${name} reviewed`}
                          pending={mutation.isPending(`review:${aliasIndex}`)}
                          disabledReason={busyReason(`review:${aliasIndex}`)}
                          onClick={() => void markReviewed(aliasIndex)}
                        />
                      </TooltipTarget>
                    )}
                    {aliasIndex !== undefined && canEdit && editing && (
                      <TooltipTarget text={busyReason(`alias:${name}`) || `Remove alias ${name}`}>
                        <IconButton
                          label={`Remove alias ${name}`}
                          disabledReason={busyReason(`alias:${name}`)}
                          pending={mutation.isPending(`alias:${name}`)}
                          data-row-remove
                          onClick={(event) => aliasRemoval.remove(event, () => void removeAlias(name))}
                        >
                          <FontAwesomeIcon icon={faTrash} />
                        </IconButton>
                      </TooltipTarget>
                    )}
                    <TooltipTarget
                      text={
                        aliasIndex === undefined
                          ? playing
                            ? 'Pause pronunciation preview'
                            : (playReason ?? 'Play provider-generated pronunciation')
                          : playing
                            ? 'Pause alias pronunciation preview'
                            : (playReason ?? 'Play this alias pronunciation')
                      }
                    >
                      <IconButton
                        label={
                          aliasIndex === undefined
                            ? playing
                              ? 'Pause preview'
                              : 'Play preview'
                            : playing
                              ? 'Pause alias pronunciation'
                              : 'Play alias pronunciation'
                        }
                        disabledReason={playReason}
                        pending={loadingPreview === key}
                        action={hearNameAction(playing)}
                        onClick={() => void playPreview(aliasIndex)}
                      />
                    </TooltipTarget>
                    {canEdit && editing && (
                      <TooltipTarget text={`Record my own clip for ${name}`}>
                        <IconButton action="record" label={`Record my own clip for ${name}`} disabledReason="Recording your own clip is not available yet." />
                      </TooltipTarget>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {canEdit && editing && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div data-row-add className="w-[12.5rem] max-w-full">
                <TextField
                  label="Add a name"
                  disabled={waiting('alias')}
                  value={aliasQuery}
                  onChange={(value) => {
                    setAliasQuery(value);
                    setNameNote(undefined);
                    justAdded.current = 0;
                  }}
                  onKeyDown={onAliasKeyDown}
                  placeholder="Add a name"
                />
              </div>
              <Button
                variant="secondary"
                // Off with its reason (a tooltip a keyboard reaches), not just dimmed (#3339).
                disabledReason={!hasVisibleText(aliasQuery) ? ADD_NAME_FIRST : busyReason('alias')}
                pending={mutation.isPending('alias')}
                onClick={addAliasFromQuery}
              >
                Add name
              </Button>
              {nameNote && (
                <>
                  <span role="status" className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {nameNote.blank
                      ? ADD_NAME_FIRST
                      : nameNote.ownerId
                        ? `“${nameNote.text}” is already a name of the entry ${entities.find((row) => row.id === nameNote.ownerId)?.canonical_name ?? 'another entry'}.`
                        : `“${nameNote.text}” is already a name of this entry.`}
                  </span>
                  {nameNote.ownerId && mergeButton(entities.find((row) => row.id === nameNote.ownerId))}
                </>
              )}
            </div>
          )}
        </div>

        <EntryText label="Description" value={draft.description} editing={!editingDisabled} onChange={(description) => setDraft({ ...draft, description })} />

        <div className={typed.ready ? 'space-y-4' : 'hidden'} data-entry-held={!typed.ready || undefined}>
          {speaks &&
            TALK_FIELDS.filter(({ key }) => !editingDisabled || draft.talk[key]).map(({ key, label }) => (
              <EntryText
                key={key}
                label={label}
                value={draft.talk[key]}
                editing={!editingDisabled}
                onChange={(value) => setDraft({ ...draft, talk: { ...draft.talk, [key]: value } })}
              />
            ))}
          {/* Read view: the empty ones are one line, not a label and a dash each (R3SB1-9). */}
          {speaks && editingDisabled && <NotWritten labels={TALK_FIELDS.filter(({ key }) => !draft.talk[key]).map(({ label }) => label)} />}

          <PropertiesSection
            saved={propertiesOf(entity, speaks).rest}
            rows={draft.properties}
            editing={editing && canEdit}
            error={propertyError}
            quiet={quietProperty}
            invalidRow={propertyError ? findPropertyProblem(draft.properties, speaks)?.row : undefined}
            onEnter={saveOnEnter}
            onChange={(properties) => {
              setPropertyError(undefined);
              setDraft({ ...draft, properties });
            }}
          />

          {speaks && (
            <>
              <EntryText
                label="Personality notes"
                value={draft.personality}
                editing={!editingDisabled}
                onChange={(personality) => setDraft({ ...draft, personality })}
              />
              {!isNewDraft && (
                <>
                  <SpeakerColourField
                    entity={editingDisabled ? entity : { id: entity.id, speaker_color: draft.speakerColour || undefined }}
                    speaks
                    disabled={mutation.isBusy}
                    readOnly={editingDisabled}
                    onChange={(index) => setDraft((current) => ({ ...current, speakerColour: index }))}
                  />
                  {/* Held until all three have read, then drawn at once (#4060). */}
                  <div className={reads.ready ? 'space-y-4' : 'hidden'} data-entry-held={!reads.ready || undefined}>
                    {/* Each titled section below the fields is set off by the same rule as Properties, Relationships and Appears in (SBX-12);
                    a section with nothing to show draws no rule. */}
                    <div className={SECTION_RULE}>
                      <EntryVoiceSamples
                        entity={entity}
                        firstChapterId={chaptersOf(entity, chapters)?.[0]?.id}
                        entities={entities}
                        types={types}
                        canManage={editing && canEdit}
                        player={samplePlayer}
                        notify={notify}
                        onRead={reads.report}
                      />
                    </div>
                    <div className={SECTION_RULE}>
                      <VoiceReferencesSection
                        characterId={entity.id}
                        characterLabel={entity.canonical_name}
                        notify={notify}
                        readOnly={editingDisabled}
                        onRead={reads.report}
                      />
                    </div>
                    <div className={SECTION_RULE}>
                      <DialogueCueAttribution
                        entity={entity}
                        entities={entities}
                        canSpeak={(category) => isCharacter(types, category)}
                        types={types}
                        chapters={chapters}
                        readOnly={editingDisabled}
                        picked={draft.cues}
                        busy={mutation.isBusy}
                        onPick={pickCue}
                        onRead={reads.report}
                      />
                    </div>
                  </div>
                </>
              )}
            </>
          )}
          {entity.category === 'Place' && (
            <EntryText label="Location context" value={draft.context} editing={!editingDisabled} onChange={(context) => setDraft({ ...draft, context })} />
          )}
          {entity.category === 'Event' && (
            <EntryText label="Timeline context" value={draft.context} editing={!editingDisabled} onChange={(context) => setDraft({ ...draft, context })} />
          )}
          {entity.category === 'Item' && (
            <EntryText label="Item context" value={draft.context} editing={!editingDisabled} onChange={(context) => setDraft({ ...draft, context })} />
          )}
          {entity.category === 'Lore' && (
            <EntryText label="Lore context" value={draft.context} editing={!editingDisabled} onChange={(context) => setDraft({ ...draft, context })} />
          )}

          <div className={reads.ready ? 'space-y-4' : 'hidden'} data-entry-held={!reads.ready || undefined}>
            {suggested}

            <div className="border-t pt-4" style={{ borderColor: 'var(--border)' }}>
              <Relationships
                key={`${entity.id}:${canEdit && editing}`}
                entity={entity}
                entries={entities}
                types={types}
                editing={canEdit && editing}
                isPending={mutation.isPending}
                isBlocked={waiting}
                onChange={(row, change) => void changeRelationship(row, change)}
                onAdd={addRelationship}
                onRemove={(row) => void removeRelationship(row)}
              />
            </div>

            <AppearsIn
              entity={entity}
              manuscript={chapters}
              onGo={(chapterId) => goToManuscript(chapterId)}
              action={
                // Rescan has no mock equivalent: it re-reads where the entry's names occur, so it sits with the list it refreshes.
                !isNewDraft && (
                  <TooltipTarget text={busyReason('rescan') || 'Rescan occurrences for this entry'}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Rescan occurrences"
                      disabledReason={busyReason('rescan')}
                      pending={mutation.isPending('rescan')}
                      onClick={() => void rescanOccurrences()}
                    >
                      <FontAwesomeIcon icon={faRotate} />
                      Rescan
                    </Button>
                  </TooltipTarget>
                )
              }
            />
          </div>
        </div>
        {ttsPrompt && (
          <PreviewVoicePrompt
            preview={ttsPrompt.preview}
            name={ttsPrompt.aliasIndex === undefined ? entity.canonical_name : (entity.aliases[ttsPrompt.aliasIndex]?.text ?? 'this alias')}
            onInstalled={async () => {
              const aliasIndex = ttsPrompt.aliasIndex;
              setTtsPrompt(undefined);
              notify('Preview voice installed.');
              await playPreview(aliasIndex);
            }}
            dismiss={closeVoicePrompt}
          />
        )}
        {confirmation === 'delete' && (
          <ConfirmDialog
            title="Delete entry"
            body={`Delete “${entity.canonical_name}” and its aliases, evidence, and relationships? This cannot be undone.`}
            confirmLabel="Delete entry"
            confirmVariant="danger"
            pending={mutation.isPending('delete')}
            blocked={
              heldDelete.length === 0 ? '' : requests.isOut(deleteKeys[0]!) ? 'This entry is still being deleted.' : 'Another deletion is still running.'
            }
            confirm={() => void deleteEntry()}
            cancel={() => setConfirmation(undefined)}
            // Asked from the row's right-click menu, which closed with its menu: the row is where the narrator was (#3416). From this panel's own Delete button the dialog goes back to that button.
            returnFocus={() => entryRowElement(entity.id)}
          />
        )}
      </div>
    </EntryFrame>
  );
}
