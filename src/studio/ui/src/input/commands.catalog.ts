import type { DefaultGesture, GestureSource } from './gestures';
import type { Scope } from './scopes';

export type CommandId = string;

/** Where a static row is listed: the jump menu, the shortcut sheet, the Settings key list (docs/architecture/studio-shell-and-registries.md#command-providers-and-go-to). */
export type CommandSurface = 'jumpMenu' | 'help' | 'settings';

/**
 * One command a narrator can run, as static data (docs/architecture/studio-shell-and-registries.md): an id, its scope, whether
 * it is `noisy` (suppressed while the DAW reports recording) and its default gestures. A feature attaches
 * behaviour at runtime with `useCommand(id, handler, enabled)` and never listens for a key itself.
 */
export type CommandDescriptor = {
  id: CommandId;
  label: string;
  scope: Scope;
  /** Plays or previews audio, so it is silenced while the DAW records (docs/architecture/studio-shell-and-registries.md). Absent means not noisy. */
  noisy?: true;
  defaults: DefaultGesture[];
  /** The jump menu heading the row sits under (docs/architecture/studio-shell-and-registries.md#command-providers-and-go-to). */
  group?: string;
  /** A short note the jump menu shows beside the label. */
  hint?: string;
  /** Where the row is listed. A row with `[]` shows nowhere and says why in a comment. Read through `commandsFor` in `surfaces.ts`. */
  surfaces?: readonly CommandSurface[];
  /**
   * Rows whose gesture this page row takes while its page is mounted. The catalogue cannot tell pages apart, but only one page
   * is mounted at a time: there this row wins by scope priority, and on every other page the router falls through to the
   * shadowed row. `findConflicts` skips each named pair and still reports any other row on the gesture.
   */
  shadows?: readonly CommandId[];
  /**
   * A held key keeps running the command at the keyboard's repeat rate. Absent means press-only: a held key runs it once, so a footswitch that
   * holds its key down cannot fire it twice. Only the rows that step through the text and have no side effect set it.
   */
  repeats?: true;
  /**
   * Runs with a menu, popover or dialog open too, as a `dialog` row does (the router lets no other plain key past a popup): only F6 to the toasts, which stand above every layer
   * and must be reachable from any (#4246, keyboard walkthrough of #4253).
   */
  throughLayers?: true;
  /** Runs from a field or a widget too, while its key is Escape, unless that one used it (`preventDefault`). */
  fromFields?: boolean;
  /** A modified gesture that a text field already answers (Ctrl+Z is the field's own undo): the router leaves it to the field and runs the command from anywhere else. */
  /** Or `'typing'`: a field keeps the key only while it has typing of its own to take back (`fieldKeepsUndo`, #4695). */
  fieldsKeep?: true | 'typing';
  /**
   * The Booth's take keys: the router offers the gesture to the command in the document's capture phase, before the control that has focus acts on it, and the command answers whether it takes it
   * (`takeKeys.ts`). Only a `booth` row may set it, so no key outside the Booth is claimed ahead of a focused control (`commands.catalog.test.ts`).
   */
  beatsFocus?: true;
};

function key(code: string, modifiers: DefaultGesture['modifiers'] = [], source: GestureSource = 'keyboard'): DefaultGesture {
  return { source, code, modifiers };
}

/**
 * Every shortcut the app binds by default, gathered from the three hand-written listeners the router replaced (
 * docs/design/design-system.md). `code` is `Mod` where the shortcut is Cmd on macOS (`resolveGesture` turns it into `Meta` or `Ctrl`);
 * F13-F24 stay unbound by default so a programmable pedal can use them with no conflict.
 *
 * Each row names its jump menu `group` and the `surfaces` it shows on. Page and booth commands are keys that act on
 * the open page, so they list in the sheet and Settings but not the jump menu, which could not run them from
 * another page. A later slice adds a row with both fields and appears on every named surface with no other edit.
 *
 * `commandCatalog.test.ts` fails on a duplicate id and on the default keymap it builds (`keymap.ts`) having any
 * conflict (`findConflicts.ts`).
 */
export const COMMAND_CATALOG: readonly CommandDescriptor[] = [
  {
    id: 'nav.back',
    label: 'Back',
    scope: 'global',
    defaults: [key('ArrowLeft', ['Alt']), key('BrowserBack'), key('BracketLeft', ['Mod'])],
    group: 'Go to',
    surfaces: ['jumpMenu', 'help', 'settings'],
    // Over a popup they close it (`closeLayerForBack`, #4771): claimed ahead of it, since a dialog or menu keeps the arrow keys to itself.
    throughLayers: true,
    beatsFocus: true,
  },
  {
    id: 'nav.forward',
    label: 'Forward',
    scope: 'global',
    defaults: [key('ArrowRight', ['Alt']), key('BrowserForward'), key('BracketRight', ['Mod'])],
    group: 'Go to',
    surfaces: ['jumpMenu', 'help', 'settings'],
    // Over a popup they close it (`closeLayerForBack`, #4771): claimed ahead of it, since a dialog or menu keeps the arrow keys to itself.
    throughLayers: true,
    beatsFocus: true,
  },
  // Settings from anywhere (the VS Code binding); the page offers Back to where the narrator was.
  {
    id: 'nav.settings',
    label: 'Open Settings',
    scope: 'global',
    defaults: [key('Comma', ['Mod'])],
    group: 'Go to',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  // The zoom steps (the header shows a chip off 100%, and the jump menu holds the commands): `Equal` is both the unshifted "="
  // (Ctrl+=) and, on a US layout, "+" held with Shift (Ctrl++), so both chords are bound to the same physical key;
  // the numpad's own +/-/0 keys are separate physical codes, bound alongside. `Mod` resolves to Cmd on macOS.
  {
    id: 'zoom.in',
    label: 'Zoom in',
    scope: 'global',
    defaults: [key('Equal', ['Mod']), key('Equal', ['Mod', 'Shift']), key('NumpadAdd', ['Mod'])],
    group: 'Zoom',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  {
    id: 'zoom.out',
    label: 'Zoom out',
    scope: 'global',
    defaults: [key('Minus', ['Mod']), key('NumpadSubtract', ['Mod'])],
    group: 'Zoom',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  {
    id: 'zoom.reset',
    label: 'Reset zoom to 100%',
    scope: 'global',
    defaults: [key('Digit0', ['Mod']), key('Numpad0', ['Mod'])],
    group: 'Zoom',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  {
    id: 'project.back',
    label: 'Back from the project picker',
    scope: 'page',
    defaults: [key('Escape')],
    shadows: ['editing.escape', 'script.escape', 'proof.escape'],
    group: 'Go to',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'workspace.play',
    label: 'Play or pause the chapter',
    scope: 'page',
    noisy: true,
    defaults: [key('Space')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'workspace.word.prev',
    label: 'Previous word',
    scope: 'page',
    defaults: [key('ArrowLeft')],
    group: 'Editing',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'workspace.word.next',
    label: 'Next word',
    scope: 'page',
    defaults: [key('ArrowRight')],
    group: 'Editing',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'workspace.paragraph.prev',
    label: 'Previous paragraph',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowUp')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'workspace.paragraph.next',
    label: 'Next paragraph',
    scope: 'page',
    defaults: [key('ArrowDown')],
    group: 'Editing',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  { id: 'workspace.flag.prev', label: 'Previous flag', scope: 'page', defaults: [key('BracketLeft')], group: 'Editing', surfaces: ['help', 'settings'] },
  { id: 'workspace.flag.next', label: 'Next flag', scope: 'page', defaults: [key('BracketRight')], group: 'Editing', surfaces: ['help', 'settings'] },
  // The Editing page's keys (SNE-3, mock `Editing.tsx` `registerKeys('editing')`). The seven `workspace.*` rows above keep their ids so a saved binding
  // survives the swap; the new page drives them (Up and Down step a phrase, `[` and `]` step flags) and the group label becomes "Editing" in the swap.
  // The rows below are new, page scope, and repeat no default of an existing page row. Handlers come from `useEditingKeys`; a row whose handler the page
  // has not supplied is inert. The Delete row also takes Backspace as the mock does. The router keeps a plain key out of a field or a widget.
  {
    id: 'editing.word.extend.prev',
    label: 'Extend the selection one word left',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowLeft', ['Shift'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.word.extend.next',
    label: 'Extend the selection one word right',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowRight', ['Shift'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.phrase.prev',
    label: 'Previous phrase',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowLeft', ['Mod'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.phrase.next',
    label: 'Next phrase',
    scope: 'page',
    defaults: [key('ArrowRight', ['Mod'])],
    group: 'Editing',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.delete',
    label: 'Delete the selected words and audio',
    scope: 'page',
    defaults: [key('Delete'), key('Backspace')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.mute',
    label: 'Mute the selected words (keep the audio)',
    scope: 'page',
    defaults: [key('KeyM')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  { id: 'editing.fx', label: 'Add FX to the selected words', scope: 'page', defaults: [key('KeyF')], group: 'Editing', surfaces: ['help', 'settings'] },
  {
    id: 'editing.voice-sample',
    label: 'Mark the selected words as a voice sample',
    scope: 'page',
    defaults: [key('KeyV')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  { id: 'editing.takes.next', label: 'Next take of the line', scope: 'page', defaults: [key('KeyT')], group: 'Editing', surfaces: ['help', 'settings'] },
  {
    id: 'editing.takes.prev',
    label: 'Previous take of the line',
    scope: 'page',
    defaults: [key('KeyT', ['Shift'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.keep',
    label: 'Keep the take the keys are on, or open the card of a flagged word',
    scope: 'page',
    defaults: [key('Enter')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.hide-others',
    label: 'Hide or show the other takes',
    scope: 'page',
    defaults: [key('KeyH')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  { id: 'editing.strip', label: 'Show or hide the timeline', scope: 'page', defaults: [key('KeyS')], group: 'Editing', surfaces: ['help', 'settings'] },
  {
    id: 'editing.drawer',
    label: 'Open or close the cleanup drawer',
    scope: 'page',
    defaults: [key('KeyC', ['Mod', 'Shift'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.escape',
    label: 'Close the card, clear the selection, then close the drawer',
    scope: 'page',
    defaults: [key('Escape')],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  // No default key: it is rare, and in the jump menu and the waveform's menu (#4844).
  { id: 'editing.range.make', label: 'Make a range of the selected words', scope: 'page', defaults: [], group: 'Editing', surfaces: ['settings'] },
  {
    id: 'editing.menu',
    label: 'Open the menu of the cursor word',
    scope: 'page',
    defaults: [key('F10', ['Shift'])],
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  // A field or a list of choices keeps the chord: Alt+Down opens a select (#4703).
  {
    id: 'editing.chapter.next',
    label: 'Next chapter',
    scope: 'page',
    defaults: [key('ArrowDown', ['Alt'])],
    fieldsKeep: true,
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'editing.chapter.prev',
    label: 'Previous chapter',
    scope: 'page',
    defaults: [key('ArrowUp', ['Alt'])],
    fieldsKeep: true,
    group: 'Editing',
    surfaces: ['help', 'settings'],
  },
  // Bookmarks (SNB-6a). The Script page and the Booth register the handlers with `useBookmarkCommands`; until then these rows are inert.
  // `global`, not `page`: the Booth claims the `booth` scope, which shuts `page` off, so a page row would never fire there (SN-O103).
  // `B` is a plain key, so typing in a field never fires it. The mock binds plain `[` and `]` too, but `workspace.flag.*` holds those in page
  // scope (the Proof page) and the catalogue cannot tell two pages apart, so the steps are Alt+[ and Alt+] until the flag keys move. They list in the sheet and Settings and not the jump menu,
  // whose "Bookmark here", "Next bookmark" and "Previous bookmark" entries come from the provider only while a page has the handlers.
  { id: 'bookmark.here', label: 'Bookmark here', scope: 'global', defaults: [key('KeyB')], group: 'Bookmarks', surfaces: ['help', 'settings'] },
  {
    id: 'bookmark.next',
    label: 'Next bookmark',
    scope: 'global',
    defaults: [key('BracketRight', ['Alt'])],
    group: 'Bookmarks',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'bookmark.prev',
    label: 'Previous bookmark',
    scope: 'global',
    defaults: [key('BracketLeft', ['Alt'])],
    group: 'Bookmarks',
    surfaces: ['help', 'settings'],
  },
  // The Script page's keys (SNB-7b; mock `pages/script/keys.ts`, `Reader.tsx` and `app/keys.ts`). `useScriptRegistry` registers the handlers while the
  // page is mounted. Each takes a key another row holds, named in `shadows`: on Script these win by scope priority, and on every other page the router
  // falls through to the shadowed row. Left and Right act only while the reader itself has focus. F3 and Shift+F3 step the matches of the search the jump
  // menu chose (Ctrl+F, `jump.page`); they do nothing while no search is showing.
  {
    id: 'script.search.next',
    label: 'Next match in the script',
    scope: 'page',
    defaults: [key('F3')],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'script.search.prev',
    label: 'Previous match in the script',
    scope: 'page',
    defaults: [key('F3', ['Shift'])],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'script.prep.prev',
    label: 'Previous prep state of the chapter in view',
    scope: 'page',
    defaults: [key('ArrowLeft')],
    shadows: ['workspace.word.prev'],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'script.prep.next',
    label: 'Next prep state of the chapter in view',
    scope: 'page',
    defaults: [key('ArrowRight')],
    shadows: ['workspace.word.next'],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  // Selecting words by keyboard (#4382), on the keys Editing extends its selection by. They act only while the reader or a line of it has focus.
  {
    id: 'script.select.shrink',
    label: 'Select one word less in the script',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowLeft', ['Shift'])],
    shadows: ['editing.word.extend.prev'],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'script.select.extend',
    label: 'Select words in the script, one more at a time',
    scope: 'page',
    repeats: true,
    defaults: [key('ArrowRight', ['Shift'])],
    shadows: ['editing.word.extend.next'],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'script.escape',
    label: 'Close Find, or the drawer',
    scope: 'page',
    defaults: [key('Escape')],
    shadows: ['editing.escape'],
    group: 'Script',
    surfaces: ['help', 'settings'],
  },
  // The Story Bible list's keys (SN-B94; mock `Bible.tsx` arrow keys): Up and Down move focus through the entries while focus is in the list. Each takes a key
  // other page rows hold, named in `shadows`: only one page is mounted at a time.
  {
    id: 'storybible.entry.next',
    label: 'Next entry',
    scope: 'page',
    defaults: [key('ArrowDown')],
    shadows: ['workspace.paragraph.next', 'proof.note.next'],
    group: 'Story Bible',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'storybible.entry.prev',
    label: 'Previous entry',
    scope: 'page',
    defaults: [key('ArrowUp')],
    shadows: ['workspace.paragraph.prev', 'proof.note.prev'],
    group: 'Story Bible',
    surfaces: ['help', 'settings'],
  },
  // The Proof page's keys (SNQ-9; mock `Proof.tsx` `registerKeys('proof')`). `useProofKeys` registers the handlers while the page is mounted.
  // Like the Script rows, each that takes a key another page row holds names it in `shadows`.
  {
    id: 'proof.note.next',
    label: 'Next note',
    scope: 'page',
    defaults: [key('ArrowDown'), key('KeyJ')],
    shadows: ['workspace.paragraph.next'],
    repeats: true,
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'proof.note.prev',
    label: 'Previous note',
    scope: 'page',
    defaults: [key('ArrowUp'), key('KeyK')],
    shadows: ['workspace.paragraph.prev'],
    repeats: true,
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'proof.chapter.next',
    label: 'Next chapter on Proof',
    scope: 'page',
    defaults: [key('ArrowRight')],
    shadows: ['workspace.word.next', 'script.prep.next'],
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'proof.chapter.prev',
    label: 'Previous chapter on Proof',
    scope: 'page',
    defaults: [key('ArrowLeft')],
    shadows: ['workspace.word.prev', 'script.prep.prev'],
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'proof.note.hear',
    label: 'Hear the note, 3 s either side',
    scope: 'page',
    noisy: true,
    defaults: [key('Space')],
    shadows: ['workspace.play'],
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  { id: 'proof.decide.pickup', label: 'Needs pickup', scope: 'page', defaults: [key('KeyP')], group: 'Proof', surfaces: ['help', 'settings'] },
  { id: 'proof.decide.edit', label: 'Fix in edit', scope: 'page', defaults: [key('KeyE')], group: 'Proof', surfaces: ['help', 'settings'] },
  { id: 'proof.decide.waive', label: 'Fine as read', scope: 'page', defaults: [key('KeyW')], group: 'Proof', surfaces: ['help', 'settings'] },
  { id: 'proof.decide.defer', label: 'Defer', scope: 'page', defaults: [key('KeyD')], group: 'Proof', surfaces: ['help', 'settings'] },
  {
    id: 'proof.escape',
    label: 'Back to all chapters',
    scope: 'page',
    defaults: [key('Escape')],
    shadows: ['editing.escape', 'script.escape'],
    // The way out of a chapter is the same from its sliders, lists and note boxes (#4023).
    fromFields: true,
    group: 'Proof',
    surfaces: ['help', 'settings'],
  },
  // Not noisy: it starts or pauses the live listening/transcription session (`useTeleprompterSession`), which plays
  // no audio of its own - unlike `workspace.play`, a recorded-audio player (docs/architecture/studio-shell-and-registries.md).
  // The Booth's keys (mock `Booth.tsx` `registerKeys('booth')`). They act on the open page, so they list in the sheet and Settings
  // and not the jump menu. Handlers come from `useCommand` in the Booth; until then these rows are inert. There is no F or P
  // binding (nothing is flagged or sent to Pickups from the Booth) and no Ctrl or Meta default, so a modified press is never theirs.
  // Space stays the one record action: a pedal's only default is Space. "+" is Shift+Equal, which would also fire while typing, so
  // the larger-text keys are Equal and the numpad plus.
  // Enter and numpad Enter do what Space does, for a narrator working from the numpad (#3039). They start or stop the take whatever has focus or is open: a button, a chip, the engine panel
  // (`beatsFocus`, `takeKeys.ts`). An open picker keeps Enter (#4339), a question the narrator has to answer keeps both, and a text field keeps Space (it types); Shift+Enter or Shift+Space presses the focused control.
  {
    id: 'reading.toggle',
    label: 'Record or stop',
    scope: 'booth',
    defaults: [key('Space'), key('Enter'), key('NumpadEnter')],
    group: 'Booth',
    surfaces: ['help', 'settings'],
    beatsFocus: true,
  },
  // Ctrl+Alt+Space switches the main button to the other mode and starts it at once (Record to Cold read, Cold read to Record); nothing new while a take or a cold read runs.
  // It was Alt+Space (#3445), which Windows keeps for the window menu: the menu opened whatever the page did with the key (#3744). A Booth key never uses a combination
  // the system takes (`reservedKeys.guard.test.ts` lists them).

  {
    id: 'booth.mode.switch',
    label: 'Switch between Record and Cold read, and start',
    scope: 'booth',
    defaults: [key('Space', ['Alt', 'Ctrl'])],
    group: 'Booth',
    surfaces: ['help', 'settings'],
    // AltGr arrives as Ctrl+Alt: AltGr+Space typed in a text field belongs to the field (it may be a no-break space), so the switch steps aside there.
    fieldsKeep: true,
    beatsFocus: true,
  },
  // Shift+Enter and Shift+Space are not the take keys: in the Booth they press the control that has focus (a button, a trigger, a list row), which the browser and the control do themselves. The row has no
  // handler: it is here so the keys sheet tells a keyboard narrator how to open a popup trigger now that a plain Enter or Space is the take (#4175). It is on the sheet only (`surfaces: ['help']`): a row
  // in Settings offers a rebind button, and a key bound to nothing would be a control that does nothing.
  {
    id: 'booth.focused.press',
    label: 'Press the focused control',
    scope: 'booth',
    defaults: [key('Enter', ['Shift']), key('Space', ['Shift'])],
    group: 'Booth',
    surfaces: ['help'],
  },
  {
    id: 'booth.phrase.next',
    label: 'Next phrase',
    scope: 'booth',
    defaults: [key('ArrowDown')],
    group: 'Booth',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'booth.phrase.prev',
    label: 'Previous phrase',
    scope: 'booth',
    defaults: [key('ArrowUp'), key('Backspace')],
    group: 'Booth',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  { id: 'booth.top', label: 'Back to top', scope: 'booth', defaults: [key('Home')], group: 'Booth', surfaces: ['help', 'settings'] },
  { id: 'booth.end', label: 'Go to where the recording ends', scope: 'booth', defaults: [key('End')], group: 'Booth', surfaces: ['help', 'settings'] },
  {
    id: 'booth.word.next',
    label: 'Next word in the booth',
    scope: 'booth',
    defaults: [key('ArrowRight')],
    group: 'Booth',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'booth.word.prev',
    label: 'Previous word in the booth',
    scope: 'booth',
    defaults: [key('ArrowLeft')],
    group: 'Booth',
    repeats: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'booth.menu',
    label: 'Open the menu of the word you are on',
    scope: 'booth',
    defaults: [key('F10', ['Shift']), key('ContextMenu')],
    // A text field's own menu (cut, copy, paste) stays the field's.
    fieldsKeep: true,
    group: 'Booth',
    surfaces: ['help', 'settings'],
  },
  { id: 'booth.roll', label: 'Roll again', scope: 'booth', defaults: [key('KeyR')], group: 'Booth', surfaces: ['help', 'settings'] },
  { id: 'booth.view.down', label: 'Scroll the text down', scope: 'booth', defaults: [key('PageDown')], group: 'Booth', surfaces: ['help', 'settings'] },
  { id: 'booth.view.up', label: 'Scroll the text up', scope: 'booth', defaults: [key('PageUp')], group: 'Booth', surfaces: ['help', 'settings'] },
  // Num + and Num − are the next and previous voice (docs/research/2026-10-30-booth-sub-track-recording.md, section 8, decision 4): the text size keeps = and −.
  { id: 'booth.text.larger', label: 'Larger text', scope: 'booth', defaults: [key('Equal')], group: 'Booth', surfaces: ['help', 'settings'] },
  {
    id: 'booth.text.smaller',
    label: 'Smaller text',
    scope: 'booth',
    defaults: [key('Minus')],
    group: 'Booth',
    surfaces: ['help', 'settings'],
  },
  // The voices of a chapter linked to a REAPER folder (Voice folders, docs/prds/booth-voice-tracks.prd.md): Num 0 is the Narrator track,
  // Num 1 to Num 9 the others in REAPER's order, Num + and Num − the next and previous voice, Num . the list. During a take a voice key
  // switches the recording live; in a flat chapter the keys say why they do nothing.
  ...Array.from({ length: 10 }, (_, n) => ({
    id: `booth.voice.${n}` as const,
    label: n === 0 ? 'Record the Narrator voice' : `Record voice ${n}`,
    scope: 'booth' as const,
    defaults: [key(`Numpad${n}`)],
    group: 'Booth' as const,
    surfaces: ['help', 'settings'] as const,
  })),
  // Shift with a number adds ten: Shift Num 1 is the 11th voice, Shift Num 0 the 10th. Past nine a voice has no key of its own.
  ...Array.from({ length: 10 }, (_, n) => ({
    id: `booth.voice.${n + 10}` as const,
    label: `Record voice ${n + 10}`,
    scope: 'booth' as const,
    defaults: [key(`Numpad${n}`, ['Shift'])],
    group: 'Booth' as const,
    surfaces: ['help', 'settings'] as const,
  })),
  { id: 'booth.voice.next', label: 'Record the next voice', scope: 'booth', defaults: [key('NumpadAdd')], group: 'Booth', surfaces: ['help', 'settings'] },
  {
    id: 'booth.voice.prev',
    label: 'Record the previous voice',
    scope: 'booth',
    defaults: [key('NumpadSubtract')],
    group: 'Booth',
    surfaces: ['help', 'settings'],
  },
  { id: 'booth.voice.list', label: 'Show the voices', scope: 'booth', defaults: [key('NumpadDecimal')], group: 'Booth', surfaces: ['help', 'settings'] },
  {
    id: 'booth.voice-sample',
    label: "Hear the current speaker's voice sample",
    scope: 'booth',
    defaults: [key('KeyV')],
    group: 'Booth',
    surfaces: ['help', 'settings'],
  },
  { id: 'booth.exit', label: 'Leave the Booth', scope: 'booth', defaults: [key('Escape')], group: 'Booth', surfaces: ['help', 'settings'] },
  { id: 'booth.pickup.next', label: 'Next pickup', scope: 'booth', defaults: [key('KeyN')], group: 'Booth', surfaces: ['help', 'settings'] },
  { id: 'booth.pickup.prev', label: 'Previous pickup', scope: 'booth', defaults: [key('KeyN', ['Shift'])], group: 'Booth', surfaces: ['help', 'settings'] },
  // Mock 03 fills the whole window (owner call, 2026-09-29): F11 also takes the window fullscreen, the platform's own key for it.
  { id: 'booth.fullscreen', label: 'Toggle full screen', scope: 'booth', defaults: [key('F11')], group: 'Booth', surfaces: ['help', 'settings'] },
  // SNO-10a: the Companion has its own route, opened from the jump menu (no rail item; Mod+Alt+C is its only key). The app shell runs it.
  {
    id: 'companion.open',
    label: 'Open Companion',
    scope: 'global',
    defaults: [key('KeyC', ['Mod', 'Alt'])],
    group: 'Booth',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  // "?" is Shift+Slash on a US layout (gestures are bound by physical key, so ShortcutSheet.tsx labels it back from
  // `code` for display). `global` so it opens from any screen; `findConflicts.test.ts`'s zero-conflicts
  // check over the real catalog covers it against every other command.
  // #5144: the key strips' place. Holding Alt shows the keys with no command; this one keeps them shown, for a narrator who gives it a key or a pedal.
  { id: 'keys.toggle', label: 'Show or hide the keys', scope: 'global', defaults: [], group: 'View', surfaces: ['help', 'settings'] },
  {
    id: 'help.shortcuts',
    label: 'Show keyboard shortcuts',
    scope: 'global',
    defaults: [key('Slash', ['Shift'])],
    group: 'View',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  // F6 moves focus to the newest message (#4246): a toast's Undo or Retry was 16 to 26 Tab presses away and gone before a keyboard got there. F6 is the platform's key
  // for the next pane; Ctrl+F6 does the same from a text field or over a dialog, where a plain key stays theirs. Not in `jumpMenu`: the menu would take focus back as it closes.
  // Pressed again it goes to the next message down, and past the last back to where focus was; Shift+F6 goes to the message above, and from the top one back to where focus was. Escape with focus in a message dismisses it (a key of
  // the toast itself, not a row). Over a dialog only the Ctrl chord reaches it: a plain key there is the dialog's.
  {
    id: 'toasts.focus',
    label: 'Go to the messages: the top one, then the next (Esc dismisses one)',
    scope: 'global',
    defaults: [key('F6'), key('F6', ['Mod'])],
    group: 'View',
    throughLayers: true,
    surfaces: ['help', 'settings'],
  },
  {
    id: 'toasts.leave',
    label: 'Back to the message above, then to where you were',
    scope: 'global',
    defaults: [key('F6', ['Shift']), key('F6', ['Mod', 'Shift'])],
    group: 'View',
    throughLayers: true,
    surfaces: ['help', 'settings'],
  },
  // Ctrl+K opens the jump menu everywhere. Ctrl+F opens it scoped to the page (its items and its text, no global commands) on every page, Proof
  // included (#2251 item 23: no page row takes Mod+F; Proof's notes are a search source in it). Neither is in `jumpMenu`: the menu would list the
  // command that opened it.
  {
    id: 'jump.open',
    label: 'Open the jump menu',
    scope: 'global',
    defaults: [key('KeyK', ['Mod'])],
    group: 'View',
    surfaces: ['help', 'settings'],
  },
  {
    id: 'jump.page',
    label: 'Search this page',
    scope: 'global',
    defaults: [key('KeyF', ['Mod'])],
    group: 'View',
    surfaces: ['help', 'settings'],
  },
  // The History panel (SNR-Q5): opened from the jump menu and from its key.
  {
    id: 'history.open',
    label: 'Open the undo history',
    scope: 'global',
    defaults: [key('KeyH', ['Mod', 'Shift'])],
    group: 'View',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  // Ctrl+S saves the DAW project, the same save as Editing's **Save in REAPER and read** button (#3334). Not `noisy`: a save while recording is the DAW's
  // refusal, said in a toast, not a silent "Not while recording". No text field in the app answers Ctrl+S, so there is no `fieldsKeep`: it saves from a field too, and preventDefault stops the webview's own save.
  {
    id: 'project.save',
    label: 'Save the open form and the DAW project',
    scope: 'global',
    defaults: [key('KeyS', ['Mod'])],
    group: 'Edit',
    surfaces: ['jumpMenu', 'help', 'settings'],
  },
  // Undo the last change in the journal, as the mock's Ctrl+Z and its "Undo" jump row do. The router lets a modified gesture through a text
  // field, which would take the field's own undo, so `fieldsKeep` makes it step aside where there is typing to take back (`fieldKeepsUndo`, #4695).
  {
    id: 'undo.last',
    label: 'Undo the last change',
    scope: 'global',
    defaults: [key('KeyZ', ['Mod'])],
    group: 'Edit',
    // Not in `jumpMenu`: the shell's provider lists it as "Undo: <last change>" (components/layout/useShellCommands.ts), with the journal's label.
    surfaces: ['help', 'settings'],
    fieldsKeep: 'typing',
  },
];

export function findCommand(id: CommandId): CommandDescriptor | undefined {
  return COMMAND_CATALOG.find((command) => command.id === id);
}
