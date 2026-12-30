/**
 * The icon vocabulary as data (docs/design/design-system.md#layout-rules A16, SNF-Q1): an action name to the icon that draws it and the tooltip that
 * names it, from `icon-audit.md` sections 5 and 6 of the research mock. The key is the action, never the glyph, so
 * two pages that ask for "markDone" cannot draw it differently. `Icon` and `IconButton` read it; `icons.catalog.test.ts`
 * checks it.
 *
 * Add-only: a page slice that needs an action appends a row and touches no other. A concept with no unambiguous icon is a
 * `text` row (audit rule 6). A page icon may be worn by a `pageLink` row ("Open in Script") and by nothing else (rule 1).
 */
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import type { CommandId } from './input/commands.catalog';
import {
  faArrowLeft,
  faArrowUp,
  faArrowDown,
  faKeyboard,
  faTableList,
  faArrowsRotate,
  faDiagramProject,
  faFilm,
  faPaperclip,
  faScrewdriverWrench,
  faScrewdriver,
  faTag,
  faArrowRightArrowLeft,
  faBroom,
  faEraser,
  faLinkSlash,
  faRulerHorizontal,
  faPenToSquare,
  faTags,
  faToggleOff,
  faToggleOn,
  faBandage,
  faFilter,
  faRightLeft,
  faArrowDownWideShort,
  faArrowRight,
  faArrowUpRightFromSquare,
  faBackwardStep,
  faBook,
  faBookmark,
  faCommentDots,
  faBookOpen,
  faBookOpenReader,
  faBullseye,
  faCalendarDays,
  faCaretDown,
  faCaretLeft,
  faCaretRight,
  faCheck,
  faLightbulb,
  faChevronDown,
  faChevronRight,
  faChevronUp,
  faCheckDouble,
  faMagnifyingGlassChart,
  faClipboardCheck,
  faCircle,
  faCircleCheck,
  faClockRotateLeft,
  faCopy,
  faDownload,
  faEarListen,
  faEye,
  faEyeSlash,
  faFileExport,
  faFileCircleCheck,
  faFileCirclePlus,
  faFileImport,
  faFileLines,
  faFlag,
  faFlagCheckered,
  faFolder,
  faFolderOpen,
  faFolderPlus,
  faFont,
  faForwardStep,
  faGauge,
  faGear,
  faGlobe,
  faHeadphones,
  faHighlighter,
  faHouse,
  faLayerGroup,
  faListOl,
  faListUl,
  faLocationCrosshairs,
  faPuzzlePiece,
  faMagnifyingGlass,
  faMagnifyingGlassMinus,
  faMagnifyingGlassPlus,
  faMicrochip,
  faMicrophone,
  faMicrophoneLines,
  faCircleHalfStroke,
  faMoon,
  faPen,
  faPlay,
  faPause,
  faAngleLeft,
  faAngleRight,
  faPlus,
  faLink,
  faRotate,
  faRotateLeft,
  faArrowsLeftRightToLine,
  faScissors,
  faSliders,
  faTimeline,
  faStop,
  faSun,
  faTableColumns,
  faThumbtack,
  faTrashCan,
  faComment,
  faUpRightAndDownLeftFromCenter,
  faUpload,
  faHammer,
  faWrench,
  faUserTag,
  faVolumeHigh,
  faVolumeXmark,
  faWandMagicSparkles,
  faWaveSquare,
  faXmark,
  faListCheck,
  faClipboardList,
  faEllipsis,
  faEquals,
  faStar,
  faTriangleExclamation,
  faPlugCircleCheck,
  faPlugCircleExclamation,
  faPlugCirclePlus,
  faPlug,
} from '@fortawesome/free-solid-svg-icons';
import { faCircleCheck as faCircleCheckRegular } from '@fortawesome/free-regular-svg-icons';

/**
 * `page` is a rail or navigation icon, `pageLink` a button that opens that page, `action` anything else a button does. `figure` is a glyph that
 * labels a number the screen shows (an `ActivityPanel` figure): it is information, never a control, so it has no button tooltip (the figure
 * carries its own hint). A `text` row has no icon.
 */
type CatalogKind = 'page' | 'pageLink' | 'action' | 'figure';

type CatalogFields = {
  /** What the control does, in words. Two rows that wear one icon must share it (an alias); `page:<name>` for a page and its links. */
  meaning: string;
  /** Sentence case, verb first, no full stop. The shortcut is not written here. */
  tooltip: string;
  /** Shown in parentheses after the tooltip. */
  command?: CommandId;
  /** `rec` draws the icon in `--rec-text` inside an outlined `IconButton`, the research mock's `.ibtn.rec`: a record disc in the text colour read as a status light. */
  tint?: 'rec';
};

type IconRow = CatalogFields & { kind: CatalogKind; icon: IconDefinition };
type TextRow = CatalogFields & { kind: 'text'; icon: null };
export type CatalogRow = IconRow | TextRow;

const action = (icon: IconDefinition, meaning: string, tooltip: string, command?: CommandId): IconRow => ({ kind: 'action', icon, meaning, tooltip, command });
const figure = (icon: IconDefinition, meaning: string): IconRow => ({ kind: 'figure', icon, meaning, tooltip: '' });
const page = (icon: IconDefinition, name: string, tooltip: string): IconRow => ({ kind: 'page', icon, meaning: `page:${name}`, tooltip });
const pageLink = (icon: IconDefinition, name: string, tooltip: string): IconRow => ({ kind: 'pageLink', icon, meaning: `page:${name}`, tooltip });
const text = (meaning: string, tooltip: string): TextRow => ({ kind: 'text', icon: null, meaning, tooltip });

/** The first word of every tooltip. A page slice that needs another verb adds it here with its row. */
export const TOOLTIP_VERBS = [
  'Accept',
  'Add',
  'Cancel',
  'Change',
  'Check',
  'Clear',
  'Close',
  'Compare',
  'Copy',
  'Create',
  'Delete',
  'Dismiss',
  'Download',
  'Edit',
  'Embed',
  'Export',
  'Find',
  'Go',
  'Hear',
  'Hide',
  'Import',
  'Jump',
  'Link',
  'Keep',
  'Look',
  'Master',
  'Manage',
  'Mark',
  'Open',
  'Pause',
  'Pin',
  'Play',
  'Prepare',
  'Read',
  'Record',
  'Reject',
  'Remove',
  'Repair',
  'Reopen',
  'Reset',
  'Retry',
  'Save',
  'Scan',
  'Scroll',
  'Show',
  'Start',
  'Stop',
  'Toggle',
  'Treat',
  'Turn',
  'Trim',
  'Undo',
  'Unlink',
  'Unpin',
  'Use',
  'Zoom',
] as const;

export const CATALOG = {
  // Pages: the rail (audit section 5, "Go to page").
  home: page(faHouse, 'production', 'Open Production'),
  calendar: page(faCalendarDays, 'schedule', 'Open Schedule'),
  script: page(faFileLines, 'script', 'Open Script'),
  book: page(faBook, 'storyBible', 'Open Story Bible'),
  microphone: page(faMicrophone, 'booth', 'Open Booth'),
  scissors: page(faScissors, 'editing', 'Open Editing'),
  wave: page(faWaveSquare, 'proof', 'Open Proof'),
  pickups: page(faListCheck, 'pickups', 'Open Pickups'),
  gauge: page(faGauge, 'master', 'Open Master and QC'),
  delivery: page(faUpload, 'delivery', 'Open Delivery'),
  gear: page(faGear, 'settings', 'Open Settings'),

  // Buttons that open a page, wearing that page's icon and nothing else's.
  openInScript: pageLink(faFileLines, 'script', 'Open in Script'),
  openInStoryBible: pageLink(faBook, 'storyBible', 'Open in Story Bible'),
  openInBooth: pageLink(faMicrophone, 'booth', 'Open in Booth'),
  manageTakes: pageLink(faScissors, 'editing', 'Manage takes in Editing'),
  openSchedule: pageLink(faCalendarDays, 'schedule', 'Open the schedule'),
  openInMaster: pageLink(faGauge, 'master', 'Open in Master & QC'),

  // Finding and moving.
  find: action(faMagnifyingGlass, 'find', 'Find in the manuscript', 'jump.page'),
  jumpTo: action(faMagnifyingGlass, 'find', 'Jump to a page or run a command', 'jump.open'),
  locate: action(faLocationCrosshairs, 'locate in text', 'Show in text'),
  showAbove: action(faArrowUp, 'show what is above', 'Show what is above'),
  showBelow: action(faArrowDown, 'show what is below', 'Show what is below'),
  // The way back to the page left (Settings' Back to <page>).
  back: action(faArrowLeft, 'go back', 'Go back to the page you came from'),
  previous: action(faChevronUp, 'previous item', 'Go to the previous item'),
  next: action(faChevronDown, 'next item', 'Go to the next item'),
  backToTop: action(faArrowUp, 'show what is above', 'Go back to the top of the chapter', 'booth.top'),
  recordingEnd: action(faArrowDown, 'show what is below', 'Go to where the recording ends', 'booth.end'),
  previousChapter: action(faBackwardStep, 'previous chapter', 'Go to the previous chapter', 'editing.chapter.prev'),
  nextChapter: action(faForwardStep, 'next chapter', 'Go to the next chapter', 'editing.chapter.next'),
  goTo: action(faArrowRight, 'go on', 'Go to the next step'),
  // Proof's way back to the selected note, by which side of the waveform window it lies (#4763).
  noteEarlier: action(faArrowLeft, 'go back', 'Show the selected note, earlier'),
  noteLater: action(faArrowRight, 'go on', 'Show the selected note, later'),
  list: action(faListUl, 'show a list', 'Show the results'),
  chapters: action(faListOl, 'chapter list', 'Show the chapter list'),
  levels: action(faMicrophoneLines, 'recording levels', 'Show the recording levels'),
  sidePanel: action(faTableColumns, 'side panel', 'Toggle the side panel'),
  openFullApp: action(faUpRightAndDownLeftFromCenter, 'open the full app', 'Open the full app'),

  // Making and removing.
  add: action(faPlus, 'add', 'Add'),
  edit: action(faPen, 'edit', 'Edit'),
  close: action(faXmark, 'close', 'Close'),
  delete: action(faTrashCan, 'discard', 'Delete'),
  remove: action(faTrashCan, 'discard', 'Remove'),
  copy: action(faCopy, 'copy', 'Copy'),
  addNote: action(faComment, 'add a note', 'Add a note'),
  // The Booth's character with no track goes on a track the chapter has (docs/research/mockups/booth-voices/, #notice).
  useExistingTrack: action(faLink, 'use an existing track', 'Use an existing track'),
  markText: action(faHighlighter, 'mark text', 'Mark the selected text'),

  // Audio.
  play: action(faPlay, 'play', 'Play', 'workspace.play'),
  pause: action(faPause, 'pause', 'Pause', 'workspace.play'),
  previousWord: action(faAngleLeft, 'previous word', 'Go to the previous word', 'workspace.word.prev'),
  nextWord: action(faAngleRight, 'next word', 'Go to the next word', 'workspace.word.next'),
  stop: action(faStop, 'stop', 'Stop'),
  silenceOutput: action(faVolumeXmark, 'silence output', 'Toggle silence for the output'),
  outputAudio: action(faHeadphones, 'output audio', 'Show volume and output device'),
  hear: action(faVolumeHigh, 'hear a reference', 'Hear the reference clip'),
  record: { ...action(faCircle, 'record', 'Record my own clip'), tint: 'rec' },
  zoomIn: action(faMagnifyingGlassPlus, 'zoom in', 'Zoom in'),
  zoomOut: action(faMagnifyingGlassMinus, 'zoom out', 'Zoom out'),
  scrollWaveBack: action(faCaretLeft, 'scroll the waveform back', 'Scroll the waveform back'),
  scrollWaveForward: action(faCaretRight, 'scroll the waveform forward', 'Scroll the waveform forward'),
  checkPreparedFiles: action(faClipboardCheck, 'check prepared files', 'Check the prepared files so Delivery counts them'),
  checkRecordings: action(faEarListen, 'check recordings', 'Check recordings'),
  problem: action(faTriangleExclamation, 'problem', 'Show the problem'),
  // The status of a chapter's link to a DAW track, drawn as an icon with the words in its tooltip so the Chapter links row keeps its width for the
  // track name (#3274). A status is information, never a control, so these are `figure` rows: the badge that draws one carries its own hint.
  statusLinked: figure(faPlugCircleCheck, 'chapter linked to a track'),
  statusNotLinked: figure(faPlug, 'chapter not linked to a track'),
  statusTrackMissing: figure(faPlugCircleExclamation, 'chapter linked to a track that is gone'),
  statusSeveral: figure(faPlugCirclePlus, 'chapter linked to several tracks'),
  // The recording check's activity panel: the figures it labels, drawn with `Icon`. Each figure shows its own hint as its tooltip.
  chunksTranscribed: figure(faPuzzlePiece, 'pieces transcribed'),
  transcriptionsAtOnce: figure(faMicrochip, 'transcriptions at once'),
  largerModelRecheck: figure(faCheckDouble, 'looked again by the larger model'),

  // State: outline is off, solid is on (audit rule 3).
  markDone: action(faCircleCheckRegular, 'mark done', 'Mark done'),
  keepTake: action(faCircleCheckRegular, 'mark done', 'Keep this take'),
  markedDone: action(faCircleCheck, 'marked done', 'Mark open again'),
  pin: action(faThumbtack, 'pin', 'Pin'),
  unpin: action(faThumbtack, 'pin', 'Unpin'),
  themeDark: action(faMoon, 'theme:dark', 'Use the dark theme'),
  themeLight: action(faSun, 'theme:light', 'Use the light theme'),
  appearance: action(faCircleHalfStroke, 'appearance', 'Open the appearance settings'),

  // Files and the DAW.
  import: action(faFileImport, 'import', 'Import a file'),
  export: action(faFileExport, 'export', 'Export a file'),
  download: action(faDownload, 'download', 'Download'),
  // A model or voice that is on disk but damaged: its own icon, so it is not read as another Download.
  repairAsset: action(faScrewdriver, 'repair a download', 'Repair'),
  openFolder: action(faFolderOpen, 'open a folder', 'Open the folder'),
  // Master & QC's toolbar: the page's own words as the `label`, these as the hint.
  masterAllToSpec: action(faBullseye, 'master all files to spec', 'Master all files to spec'),
  checkFiles: action(faFileCircleCheck, 'check files', 'Check files'),
  recheckFiles: action(faMagnifyingGlassChart, 'check the files again', 'Check the files again'),
  // REAPER's folder tracks in the track picker.
  trackFolder: action(faFolder, 'a folder of tracks', 'Show the folder'),
  trackFolderOpen: action(faFolderOpen, 'open a folder', 'Show the open folder'),
  // Chapter links: the DAW adds a chapter's track (Flat) or its folder with a Narrator track (Voice folders), named after it, and links it (#2840).
  createChapterTrack: action(faPlus, 'add', 'Create a track for this chapter'),
  createChapterFolder: action(faFolderPlus, 'add a folder of tracks', 'Create a folder for this chapter'),
  folderCaret: action(faChevronRight, 'expand or collapse a folder', 'Toggle the folder'),
  undo: action(faRotateLeft, 'undo', 'Undo', 'undo.last'),
  history: action(faClockRotateLeft, 'undo history', 'Open the undo history', 'history.open'),
  retry: action(faRotate, 'try again', 'Retry'),
  newHintsList: action(faFileCirclePlus, 'start a new list', 'Start a new hints list'),
  capabilities: action(faClipboardList, 'what a recording tool can do', 'Show what each recording tool can do'),
  openInReaper: action(faArrowUpRightFromSquare, 'go to REAPER', 'Open in REAPER'),
  showInReaper: action(faArrowUpRightFromSquare, 'go to REAPER', 'Show in REAPER'),
  addMarker: action(faFlag, 'REAPER marker', 'Add a marker in REAPER'),
  trimGap: action(faArrowsLeftRightToLine, 'trim a gap', 'Trim the gap'),
  // Proof's note inspector on a one-word misread (#2736): the script word and the heard word count as a match in later checks.
  treatAsSame: action(faEquals, 'treat two words as the same', 'Treat these two words as the same in later checks'),

  // Script, Story Bible and the extraction tools (SN-B60): the actions those pages draw in the research mock. A catalogue key
  // is the action, so a row that wears an icon another action already wears shares that action's meaning (an alias).
  bookmark: action(faBookmark, 'bookmark', 'Add a bookmark here', 'bookmark.here'),
  bookmarks: action(faBookmark, 'bookmark', 'Show the bookmarks'),
  // The narrator's stopping place in a chapter ("Read to here"), a bookmark of kind stop: it only marks the place.
  stoppingPlace: action(faFlagCheckered, 'stopping place', 'Mark where you will read to'),
  textSettings: action(faFont, 'text settings', 'Edit the text settings'),
  openMenu: action(faCaretDown, 'open a menu', 'Open the menu'),
  incomingRelationship: action(faArrowLeft, 'go back', 'Show an incoming relationship'),
  showExample: action(faEye, 'show an example', 'Show the format example'),
  hideExample: action(faEyeSlash, 'hide an example', 'Hide the format example'),
  recordHere: { ...action(faCircle, 'record', 'Record from here'), tint: 'rec' },
  goToChapter: action(faArrowRight, 'go on', 'Go to the chapter'),
  addMark: action(faPlus, 'add', 'Add a mark'),
  addRelationship: action(faPlus, 'add', 'Add a relationship'),
  editBookmark: action(faPen, 'edit', 'Edit the bookmark'),
  editMessage: action(faPen, 'edit', 'Edit this message'),
  editSuggestion: action(faPen, 'edit', 'Edit this suggestion'),
  deleteBookmark: action(faTrashCan, 'discard', 'Delete the bookmark'),
  deleteNote: action(faTrashCan, 'discard', 'Delete the note'),
  deleteMessage: action(faTrashCan, 'discard', 'Delete the message'),
  deleteEntry: action(faTrashCan, 'discard', 'Delete this entry'),
  copyQuery: action(faCopy, 'copy', 'Copy the note'),
  copyPrompt: action(faCopy, 'copy', 'Copy the prompt for your own LLM'),
  copyExample: action(faCopy, 'copy', 'Copy the example'),
  recordInBooth: pageLink(faMicrophone, 'booth', 'Record in Booth'),
  addToStoryBible: pageLink(faBook, 'storyBible', 'Add to Story Bible'),
  // The mock draws accept as a check and reject, dismiss and cancel-a-download as an X (audit rule 4 asks for text on cancel; the mock wins, D98).
  accept: action(faCheck, 'accept', 'Accept this suggestion'),
  saveAndAccept: action(faCheck, 'accept', 'Save and accept'),
  saveNote: action(faCheck, 'accept', 'Save the note'),
  // The second press of a two-press remove: the check that answers the question the delete icon asked.
  confirmRemove: action(faCheck, 'accept', 'Remove it with its uses'),
  markReviewed: action(faCircleCheckRegular, 'mark done', 'Mark reviewed'),
  reject: action(faXmark, 'close', 'Reject this suggestion'),
  dismiss: action(faXmark, 'close', 'Dismiss'),
  cancelEdit: action(faXmark, 'close', 'Cancel the edit'),
  clearSelection: action(faXmark, 'close', 'Clear the selection'),
  cancelDownload: action(faXmark, 'close', 'Cancel the download'),
  // Where a pronunciation or an extracted suggestion came from (PronSource, Suggested, the Analysis tools list).
  sourceAuto: action(faWandMagicSparkles, 'source:rules', 'Use the automatic source'),
  sourceRules: action(faWandMagicSparkles, 'source:rules', 'Use the rules source'),
  sourceDictionary: action(faBookOpen, 'source:reference', 'Use the local dictionary'),
  sourceBookNlp: action(faBookOpen, 'source:reference', 'Use BookNLP'),
  sourceOnline: action(faGlobe, 'source:network', 'Use the online service'),
  sourceLocalModel: action(faGlobe, 'source:network', 'Use the local model'),
  sourceManual: action(faPen, 'edit', 'Use my own entry'),
  sourceImported: action(faFileImport, 'import', 'Use the imported file'),
  sourceGliner: action(faLocationCrosshairs, 'locate in text', 'Use GLiNER'),

  // Editing: the mock's sliders for effects, on Add FX and on the clean-up and effects drawer.
  addFx: action(faSliders, 'effects', 'Add FX', 'editing.fx'),
  cleanUpAndEffects: action(faSliders, 'effects', 'Show clean up and effects', 'editing.drawer'),
  // The mock draws a wave for it, which is the Proof page's icon (audit rule 1), so a voice sample wears the speech bubble.
  primarySample: action(faStar, 'primary sample', 'Mark the primary sample'),
  moreActions: action(faEllipsis, 'more actions', 'Show more actions'),
  // The tools that act on the DAW project (chapter regions, render prep), offered on the pages where a chapter is finished.
  dawTools: action(faWrench, 'DAW tools', 'Show the DAW tools'),
  // The REAPER repair launchers, beside the defect: they open REAPER's own repair on the items selected there, where Clean up's Apply repairs in the app.
  repairInReaper: action(faBandage, 'repair in REAPER', 'Open the repair tools in REAPER'),
  // Script: finds who speaks the quoted lines; a line the narrator confirmed is never changed.
  attributeSpeakers: action(faUserTag, 'attribute speakers', 'Find who speaks each line'),
  voiceSample: action(faCommentDots, 'voice sample', 'Mark a voice sample', 'editing.voice-sample'),
  // The mock's wave is the Proof page's icon (audit rule 1), so the takes of a line wear the layers.
  showTakes: action(faLayerGroup, 'takes', 'Show the takes of this line', 'editing.takes.next'),
  // Replace audio (#2251): the mock's two arrows, one stretch of audio out and another in.
  replaceAudio: action(faRightLeft, 'replace audio', "Use another narrator's audio for these words"),
  // The mock's wave is the Proof page's icon (audit rule 1), so the strip wears the timeline.
  timelineStrip: action(faTimeline, 'timeline', 'Show the timeline strip', 'editing.strip'),

  // The Engine panel and the other pages that read the DAW (icon-button audit, #2836): a secondary action in a card header, a row or a tool grid
  // is an icon with this hint, never a text button. `checkAgain` is the forced fresh read; `retry` stays the try-again of a failed call.
  checkAgain: action(faArrowsRotate, 'check again', 'Check again'),
  linkFile: action(faPaperclip, 'link a project file', 'Link a project file'),
  linkChapters: action(faDiagramProject, 'link chapters to tracks', 'Link chapters to tracks'),
  changeLink: action(faPenToSquare, 'change the linked file', 'Change the linked file'),
  // The pick in a Chapter links row, the same check as every accept; its pair is `cancelEdit` and the row's Change is `changeTrack`, so a row never mixes a word with icons.
  confirmTrack: action(faCheck, 'accept', 'Use this track'),
  showTipsAgain: action(faLightbulb, 'show tips', 'Show tips again'),
  changeTrack: action(faArrowRightArrowLeft, 'change the track', 'Change the track'),
  unlink: action(faLinkSlash, 'unlink', 'Unlink'),
  clearLink: action(faEraser, 'clear', 'Clear the link'),
  turnOn: action(faToggleOn, 'turn on', 'Turn on'),
  turnOff: action(faToggleOff, 'turn off', 'Turn off'),
  // A Story Bible pronunciation candidate (the one name a narrator picks from a list): a check, the same accept as a suggestion's.
  usePronunciation: action(faCheck, 'accept', 'Use this pronunciation'),
  // Settings (icon-button audit, #2836).
  useSuggestion: action(faCheck, 'accept', 'Use this suggestion'),
  changeShortcut: action(faKeyboard, 'change the shortcut', 'Change the shortcut'),
  showCategory: action(faTableList, 'show a whole category', 'Show the whole category'),
  readStamps: action(faTag, 'read the stamps', 'Read current stamps'),
  repairPopsClicks: action(faHammer, 'repair pops and clicks', 'Open Repair Pops/Clicks'),
  magnoliusDeclick: action(faScrewdriverWrench, 'declick with Magnolius', 'Open Magnolius DeClick'),
  // REAPER tools grid (Engine panel): one icon per tool, each opens its dialog.
  prepareRender: action(faFilm, 'prepare the chapter render', 'Prepare the chapter render'),
  createRegions: action(faRulerHorizontal, 'create chapter regions', 'Create chapter regions'),
  embedTags: action(faTags, 'embed chapter tags', 'Embed chapter tags'),
  cleanupTools: action(faBroom, 'cleanup tools', 'Open the cleanup tools'),

  // No unambiguous icon: text (audit rule 6).
  cancel: text('cancel', 'Cancel'),
  save: text('save', 'Save'),
  // Look up the selected words (#2251 item 19: an icon button in the selection toolbar, not text). The dictionary's open book,
  // distinct from `find`'s magnifying glass and the Story Bible page's `faBook`, as `locate` took its own icon from the magnifying glass too.
  lookUp: action(faBookOpenReader, 'look up', 'Look up in the dictionary or the Story Bible'),
  compare: text('compare', 'Compare without and with the effect'),
  clearFilters: text('clear filters', 'Clear filters'),
  filterList: action(faFilter, 'filter the list', 'Show only some of the list'),
  sortList: action(faArrowDownWideShort, 'sort the list', 'Show the list in another order'),
  reopen: text('reopen', 'Reopen'),
  scan: text('scan', 'Scan the manuscript'),
  // A setting, a shortcut or a list put back to its default: no icon says it without also saying undo or retry.
  resetToDefault: text('reset to default', 'Reset to default'),
  importFromFile: text('import from a file', 'Import from a file instead'),
} as const satisfies Record<string, CatalogRow>;

export type ActionName = keyof typeof CATALOG;
/** An action that is drawn as an icon. */
export type IconName = { [K in ActionName]: (typeof CATALOG)[K]['icon'] extends null ? never : K }[ActionName];

const NEUTRAL: IconName = 'list';

const hasIcon = (name: string): name is IconName => Object.hasOwn(CATALOG, name) && (CATALOG as Record<string, CatalogRow>)[name]!.icon !== null;

/** An icon by a name that comes from data (a source list); an unknown name falls back to the neutral key. */
export const iconNamed = (name: string): IconName => (hasIcon(name) ? name : NEUTRAL);

/**
 * The one icon for hearing a name or word said (owner, 2026-10-26: the Story Bible's list and its entry drew two): the speaker of
 * `hear`, as the research mock draws it in the entry editor and the Words tab, and `stop` while it plays. Every button that speaks
 * a name asks this for its `action` (`hearName.test.ts` fails one that draws its own glyph).
 */
export const hearNameAction = (playing = false): IconName => (playing ? 'stop' : 'hear');

/** The Font Awesome definition a key draws. */
export const iconFor = (name: IconName): IconDefinition => CATALOG[name].icon;

/** The hint a button shows: the tooltip, then `key` in parentheses, the key its command has now (none, and the tooltip alone). */
export const tooltipWithKey = (tooltip: string, key: string): string => (key ? `${tooltip} (${key})` : tooltip);

/** The accessible name of a button: the tooltip without the shortcut, which a screen reader gets as `aria-keyshortcuts`. */
export const nameFor = (name: ActionName): string => CATALOG[name].tooltip;

const iconId = (icon: IconDefinition): string => `${icon.prefix === 'far' ? 'regular' : 'solid'}:${icon.iconName}`;

type Catalog = Record<string, CatalogRow>;

/** Icons worn by rows with different meanings (audit section 3a). */
export function findSharedIconConflicts(catalog: Catalog): { icon: string; keys: string[]; meanings: string[] }[] {
  const byIcon = new Map<string, { keys: string[]; meanings: Set<string> }>();
  for (const [key, row] of Object.entries(catalog)) {
    if (row.icon === null) continue;
    const entry = byIcon.get(iconId(row.icon)) ?? { keys: [], meanings: new Set<string>() };
    entry.keys.push(key);
    entry.meanings.add(row.meaning);
    byIcon.set(iconId(row.icon), entry);
  }
  return [...byIcon].filter(([, entry]) => entry.meanings.size > 1).map(([icon, entry]) => ({ icon, keys: entry.keys, meanings: [...entry.meanings] }));
}

/** Rows that wear a page's icon without opening that page (audit rule 1). */
export function findPageIconMisuse(catalog: Catalog): { key: string; icon: string; page: string }[] {
  const pages = new Map<string, { key: string; meaning: string }>();
  for (const [key, row] of Object.entries(catalog)) {
    if (row.kind === 'page' && row.icon !== null && !pages.has(iconId(row.icon))) pages.set(iconId(row.icon), { key, meaning: row.meaning });
  }
  const misuse: { key: string; icon: string; page: string }[] = [];
  for (const [key, row] of Object.entries(catalog)) {
    if (row.icon === null) continue;
    const owner = pages.get(iconId(row.icon));
    if (owner === undefined || owner.key === key) continue;
    if (row.kind === 'pageLink' && row.meaning === owner.meaning) continue;
    misuse.push({ key, icon: iconId(row.icon), page: owner.key });
  }
  return misuse;
}
