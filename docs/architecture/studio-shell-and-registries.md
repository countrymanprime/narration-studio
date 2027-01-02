# Studio shell and registries

**Status: implemented.** The app shell draws the rail and header, and a page adds a command, a search source, a context menu or an overlay by calling one registry or service, never by editing the shell. The decisions are Command providers and "Go to" (catalogue, providers, jump menu, context menus, help), (overlay service) and [Layout rules](../design/design-system.md#layout-rules) (widths, icons, key caps). Studio shell and registries set the command model they extend and [Verification and code-health tooling](../operations/verification-tooling.md) the rule that an import boundary is a lint or test rule that names its ADR.

All paths are under `src/studio/ui/src/`.

## Map

| Piece | Folder or file | What it holds |
| --- | --- | --- |
| Command catalogue | `input/commands.catalog.ts` | Every command that has a key, as static data |
| Surfaces | `input/surfaces.ts` | `commandsFor(surface)`: the catalogue rows one surface lists |
| Command providers | `input/commandProviders.ts` | Commands that depend on live data and carry no key |
| Router, keymap, scopes | `input/router.tsx`, `input/keymap.ts`, `input/scopes.ts` | Which handler a gesture runs |
| Help hints | `input/hints.ts` | Key-cap labels and the footer specs |
| Search sources | `registries/search.ts` | Functions the jump menu asks for hits |
| Context providers | `registries/context.ts` | Functions that answer "what menu for this element" |
| Overlay service | `overlay/` | Imperative dialogs, confirms, toasts, announcements |
| Shell | `components/layout/AppShell.tsx` | Rail, header, `<main>` |
| Jump menu, context menu host, history panel | `components/layout/JumpMenu.tsx`, `ContextMenuHost.tsx`, `HistoryPanel.tsx` | The views built on the pieces above |
| Layout widths | `layoutBreakpoints.ts`, `hooks/useLayoutClass.ts` | The width vocabulary |
| Icons and key caps | `icons.catalog.ts`, `components/primitives/KeyCap.tsx` | The icon and key-cap vocabularies |

## Command catalogue

`COMMAND_CATALOG` in `input/commands.catalog.ts` is the one list of commands that have a key. A row is a `CommandDescriptor`: `id`, `label`, `scope`, `defaults` (gestures), and optionally `noisy`, `group`, `hint`, `surfaces`, `shadows` and `fieldsKeep`.

- **Scope** is `global`, `page`, `booth` or `dialog`. The catalogue has 70 rows: 16 global, 41 page, 14 booth, none dialog.
- **Surface** is `jumpMenu`, `help` or `settings`. All 70 rows list on `help` and `settings`; 11 list on `jumpMenu`: `nav.back`, `nav.forward`, `nav.settings`, `zoom.in, `zoom.out`, `zoom.reset`, `companion.open`, `help.shortcuts`, `history.open`, `undo.last`, `project.save`. A page key is not a jump menu row because the menu could not run it from another page.
- **Groups** (the jump menu heading and the help and Settings grouping): Go to, Zoom, Editing, Bookmarks, Script, Story Bible, Proof, Booth, View, Edit.
- **Id format** is `area.thing` or `area.thing.direction` (`editing.word.extend.prev`, `proof.decide.waive`). An id is the key the narrator's saved bindings use, so a renamed id loses the binding.
- **Shell rows** `jump.open` (Ctrl/Cmd+K), `jump.page` (Ctrl/Cmd+F, the menu scoped to the page), `history.open` (Ctrl+Shift+H), `undo.last` (Ctrl+Z, `fieldsKeep`), `toasts.focus` (F6, and Ctrl/Cmd+F6 from a text field: focus to the top toast's first button, then the next toast down, then back to where focus was, `focusToasts` in `Toast.tsx`, #4246), `toasts.leave` (Shift+F6: to the toast above, from the top one back to where focus was, `focusPreviousToast`; both rows carry `throughLayers`, so the router runs them behind an open menu or dialog and under the dialog scope) and `project.save` (Ctrl/Cmd+S, saves from a text field too since none answers it, not `noisy`: a save while recording is the DAW's refusal, said in a toast; it also runs with a dialog open, since a save is harmless there, and is inert only behind the shortcuts sheet, which owns the global keys) are global. `project.save` runs `useSaveShortcut` in `App.tsx`, the same one-at-a-time save as Editing's button (`useSaveInDaw`). No page row takes Mod+F, so Ctrl+F searches the page on every page (#2251 item 23; `commands.catalog.test.ts` `ctrl-f-everywhere`); Proof offers its notes as a search source.
- **Behaviour** is attached with `useCommand(id, handler, enabled)` (`input/useCommand.ts`). A feature never listens for a key.

| Rule | Enforced by |
| --- | --- |
| No duplicate id, every row has a label and a default, F13 to F24 stay unbound, every row has `group` and `surfaces` | `input/commands.catalog.test.ts` |
| The default keymap has no conflict between rows whose scopes overlap, except a `shadows` pair | `input/commands.catalog.test.ts`, `input/findConflicts.ts` (tested in `input/findConflicts.test.ts`) |
| A row added with `surfaces` shows on every surface it names with no other edit | `input/surfaces.test.ts` |
| No feature adds a `keydown` listener for a command; each exception names a reason | `listenerGuard.test.ts` |

### Router

`CommandRouter` (`input/router.tsx`) subscribes to an `InputSource` (`input/KeyboardSource.ts`, `MidiSource.ts`, `HidSource.ts`). For a gesture it:

0. **Claim pass.** `KeyboardSource` offers each key down to the router twice: first in the document's capture phase, marked `early`, then in the bubble phase (the steps below). A gesture bound to a row whose catalogue entry says `beatsFocus` (`reading.toggle` and `booth.mode.switch` in the `booth` scope, and `nav.back` and `nav.forward`, which claim only while a popup is open, to close it: a dialog or a menu keeps the arrow keys to itself) is offered to the claim its hook registered (`useCommand(id, run, enabled, claims)`; the Booth's is `takeKeyClaim` in `input/takeKeys.ts`) before the control that has focus has acted. The claim answers `take` (stop the event, run the handler once, swallow its key up) or `null` (leave it to the ordinary pass). A pedal that is not the keyboard (MIDI, HID) is offered the same claim. This is why a focused button never takes the take key (#4175, owner rule). An open picker (a menu, a list, or a popover built round one) keeps Enter and the numpad's Enter, which the claim leaves to it, or swallows when focus is outside it (#4339); Space still takes; a row without `beatsFocus` is never claimed.
1. Takes the active scopes from the mounted `CommandScope` boundaries (`activeScopes`). A dialog hides `global`; a dialog, the Booth or a page claims the surface and the others do not.
2. Leaves a plain key to a focused field or widget (`input/targets.ts`).
3. Walks `SCOPE_PRIORITY` (`input/scopes.ts`: dialog, booth, page, global) and runs the first row bound to the gesture that has a handler registered.
4. For a `noisy` row while the DAW records, consumes the gesture, skips the handler and says "<DAW> is recording, so nothing plays. Stop recording first." in a toast (every `noisy` row plays something). No app audio is left for such a key to stop: the app stops its own players when a recording starts and starts none while it lasts (`playback/appAudio.ts`; `useStopAppAudioOnRecording` hears the DAW session). A new player of app audio registers there.

The keymap (`input/keymap.ts`) is the catalogue defaults with the narrator's overrides on top. `Mod` resolves to Cmd on macOS and Ctrl elsewhere. Tests: `input/router.test.tsx`, `input/routerClaim.test.tsx`, `input/takeKeys.test.tsx`, `input/KeyboardSource.test.ts`, `input/keymap.test.ts`, `input/scopes.test.ts`.

## Command providers and "Go to"

A command that exists only while data does ("Go to chapter 3") is a provided command: `{ id, group, label, hint?, run }` with no `defaults`. `registerCommandProvider` or `useCommandProvider` (`input/commandProviders.ts`) adds a function that is called each time the jump menu opens. `providedCommands` throws for a result that carries `defaults` or reuses a catalogue id. Provided commands appear in the jump menu only, not in `help`, `settings` or the keymap.

`components/layout/useGoToCommands.ts` registers the "Go to <page>" commands (group "Go to") and "Go to <chapter>" commands (group "Chapters"). `App.tsx` passes the pages from `shellPages({ hasManuscript, dawFileLinked })` in `AppShell.tsx` and the chapters from the `chapters` slot of the store (`studio/slots.ts`).

Tests: `input/commandProviders.test.ts`, `components/layout/useGoToCommands.test.tsx`.

## Page commands

A page offers the jump menu what it has now, under "On this page" (`input/pageCommands.ts`). `usePageCommands({ id, label, supersedes? }, items, load?)` registers a `PageItem` list (`id`, `label`, `group?`, `keywords?`, `hint?`, `icon?`, `disabledReason?`, `run`) while the page is mounted. `items` is read each time the menu opens, so it follows the page's state; an item that cannot run stays in with its `disabledReason`. `load` returns items that need the host: the menu opens first and adds them when the promise resolves, and a rejection is logged and skipped. `supersedes` names global groups the page replaces ("Chapters"), so a chapter is listed once. `currentPageContext()` merges the registrations and throws for a duplicate id.

| Page | Registered in |
| --- | --- |
| Script | `components/script/page/registry/useScriptRegistry.ts` |
| Production | `components/production/useProductionPageCommands.ts` |
| Booth | `components/booth/page/useBoothPageCommands.ts` |
| Editing | `components/editing/page/useEditingPageCommands.ts` |
| Proof | `components/proof/useProofPageCommands.ts` |
| Pickups | `components/pickups/usePickupsPageCommands.ts` |
| Settings | `components/settings/page/SettingsPage.tsx`, items built by `pageItems.ts` |

Test: `input/pageCommands.test.tsx`.

## Jump menu

`openJumpMenu` (`components/layout/JumpMenu.tsx`) opens the menu through the overlay service as a headerless dialog that closes on a press outside. The header button "Jump to or run…" and `jump.open` call it.

| Input | List |
| --- | --- |
| Nothing typed | One row per page group under "On this page", then one row per command group under "Commands"; choosing a group lists its rows, and the back row or Backspace on an empty field goes back |
| A term | The page's items whose label, group, hint or keywords contain every word (a label that starts with the term first), then search hits, then the catalogue and provided commands that match. `components/layout/jumpMenuModel.ts` ranks them |
| A term starting with `>` | The page's items and commands, no search hits |
| `scope: 'page'` (`jump.page`, Ctrl+F) | Page items and search hits only; Backspace on an empty field widens to everything. With no page registered the whole menu opens |

The text field keeps focus and names the active option with `aria-activedescendant`; the list is a `Listbox` primitive. A catalogue row draws the first gesture of the narrator's keymap as key caps. The field is described by the page's name and a live region says the result count, with "so far. Still searching." while a source that answers later is waited for. The menu opens and filters from memory without waiting for the host ([The standard](interaction-feedback.md#the-standard)); only an asynchronous search source's hits come later, in their own place. The active row is kept by id, so an answer that lands above it does not move it. A catalogue row runs through `shellCommands` in `App.tsx`, the same action as its key or header button.

Tests: `components/layout/JumpMenu.test.tsx`, `JumpMenu.pageContext.test.tsx`, `JumpMenu.async.test.tsx`; stories in `JumpMenu.stories.tsx`.

## Search sources

A `SearchSource` is `(term) => SearchHit[]` with `SearchHit = { group, title, sub?, snippet?, run }`; `snippet` splits the title around the match so the menu marks it. `registries/search.ts` keeps them: `registerSearchSource` and `useSearchSource` add one, `searchAll(term)` asks every source in registration order. A term under two characters asks nobody, and a source that throws is skipped with a console warning so the others still answer.

An `AsyncSearchSource` is `(term, signal) => Promise<SearchHit[]>`, for a search the host runs; `registerAsyncSearchSource` and `useAsyncSearchSource` add one under the group its hits use. `searchAll` leaves it out. The jump menu asks it through `components/layout/useJumpSearch.ts`:

- At once, the menu draws a "Searching…" row, off, in the source's place in registration order. Synchronous sources answer in the same render, as before.
- Once the typing pauses for 150 ms (`SEARCH_DEBOUNCE_MS`), the menu asks the source. A new term aborts the earlier `signal`, and an answer to a term no longer typed is dropped.
- A source that has not answered in 8 s (`SEARCH_WAIT_MS`), or that fails, gets an error toast naming its group. Its waiting row goes and the other hits stay.

| Source | Registered in |
| --- | --- |
| The whole book ("In the script", asynchronous: the host's `manuscriptSearch` through `bookSource`), marks, prep words | `components/script/page/registry/useScriptRegistry.ts` |
| Bookmarks | `components/script/bookmarks/model/useBookmarkCommands.ts` |

Test: `registries/search.test.ts`.

## Context menus

A `ContextProvider` is `{ match(target), items(target), tail? }` (`registries/context.ts`). `registerContextProvider` and `useContextProvider` add one. `contextItemsFor(target)` runs `items` of the first provider whose `match` is true. `tail: false` keeps the shell's tail off a picker such as the Add FX list.

`ContextMenuHost` (`components/layout/ContextMenuHost.tsx`) wraps the content of `<main>` in the `ContextMenu` primitive. On open it takes:

1. The first matching provider's items, then the shell's `tail`.
2. With no provider, the shell's `fallback` alone (empty space in `<main>`: a Go to submenu with the current page checked, Jump menu and Find with their keys, a View submenu of zoom and theme). It lists the tail's two items itself, in the mock's order, so the host adds none.
3. With neither, or inside a text field, the browser's own menu.

The Menu key and Shift+F10 arrive as a `contextmenu` event on the focused element (or its `aria-activedescendant`); the host re-sends it from that element's box. It binds no key and adds no listener on `document`. `App.tsx` supplies `fallback` and `tail` ("Jump menu…", "Find a page, chapter or command") to `AppShell`. Providers today: Editing words and FX (`components/editing/menu/useEditingWordMenu.ts`, `components/editing/range/fx/useFxWords.tsx`), Booth (`components/booth/page/useBoothPage.ts`), Proof notes (`components/proof/useNoteContextMenu.ts`), Master & QC files (`components/masterqc/files/FilesTable.tsx`), Production chapters (`components/production/useChapterTools.tsx`), Script (`components/script/page/registry/useScriptRegistry.ts`, `components/script/bookmarks/ui/bookmarkContextMenu.ts`), Story Bible (`components/storybible/Guide.tsx`) and Pickups (`components/pickups/list/usePickupsContextMenu.ts`).

| Rule | Enforced by |
| --- | --- |
| No page renders its own `<ContextMenu items>` and nothing listens for `contextmenu` privately; both ceilings are empty | `contextMenuSites.test.ts` |
| Provider order, lazy `items`, unregister | `registries/context.test.ts` |
| Provider items then tail, fallback, keyboard open, Escape returns focus, no `document` or `window` listener | `components/layout/ContextMenuHost.test.tsx` |

## Help as data

Help is derived, not written twice.

| Surface | File | Reads |
| --- | --- | --- |
| Shortcut sheet (`?`, Shift+Slash) | `components/help/ShortcutSheet.tsx` | `commandsFor('help')`, the narrator's keymap, grouped by scope |
| Settings key list | `components/settings/page/KeysPanel.tsx`, `components/settings/KeyboardPanel.tsx` | `commandsFor('settings')` |
| Booth and Proof footers | `input/hints.ts` | `FOOTER_SPECS`: per footer, the command ids to show, their order, a short label and an optional condition |

`footerHints(surface, keymap)` builds a page's key hints from the narrator's first gesture per command, so a remapped key shows its new cap and a command with no gesture is left out. `nonKeyHints` adds hints that are not a bindable gesture (the Booth "Right-click") next to the command they follow. `codeLabel` and `gestureKeys` turn a physical key code into the cap text (`Slash` to `/`). Each page (Booth, Script, Editing, Proof) gives its hints a `place`, and `components/keys/KeysLayer.tsx` shows each where it acts; while Alt holds them up, the router looks a shown key up without its Alt (`input/heldAlt.ts`).

Tests: `components/help/ShortcutSheet.test.tsx` (the sheet lists exactly `commandsFor('help')` and shows remapped keys), `input/hints.test.ts` (every id in a footer spec is a catalogue row).

## Overlay service

`overlay/overlayService.ts` holds specs and callbacks as state and draws nothing. `overlay` is the app's one instance; `createOverlayService()` makes a private one for a test or story.

| Call | Result |
| --- | --- |
| `overlay.confirm(spec)` | Promise of the narrator's answer, drawn as `ConfirmDialog` |
| `overlay.open({ kind: 'dialog' \| 'slideOver', ... })` | Function that closes it, drawn as `Dialog` or `SlideOver`; a dialog sets `dismissOnOutsidePress` |
| `overlay.toast(text, { tone?, action?, topic? })` | A toast; a newer toast on the same `topic`, or with the same text, tone and action (or none), replaces the older one; at most 4 show, information toasts drop first |
| `overlay.toastUndo(text, undo)` | A toast whose Undo calls `undo()` and toasts the journal's refusal sentence if it refuses |
| `overlay.announce(text)` | Writes the one polite live region |
| `overlay.dismissToast(id)`, `overlay.dismissTopic(topic)` | Remove a toast, or a message that stopped being true |

`overlay/OverlayHost.tsx` renders the snapshot in the primitives (`ConfirmDialog`, `Dialog`, `SlideOver`, `ToastRegion`) and the `aria-live` region outside any dialog. `overlay/OverlayProvider.tsx` mounts the host and gives components `useOverlay()`; `App.tsx` mounts it once. Focus return, stacking and Escape order stay in the primitives ([Base UI wrappers](../design/design-system.md#base-ui-wrappers), [Design system reference](../design/design-system.md)). The jump menu, the history panel and the Booth leave guard's confirm all open through it.

| Rule | Enforced by |
| --- | --- |
| `overlay/` imports `components/primitives/`, React and itself only | `.dependency-cruiser.mjs` rule `overlay-imports-primitives-only` (proved by `architectureRules.test.ts`); `overlay/importsPrimitivesOnly.test.ts` |
| `overlay/`, `studio/` and `ports/` never import `api/wailsClient` | `.dependency-cruiser.mjs` ([The store: host reads, cached](ui-state-and-journal.md#the-store-host-reads-cached)) |
| State, each kind opens, primitives' focus and Escape behaviour unchanged | `overlay/overlay.test.tsx` |

## Registry import direction

`registries/` takes `components/primitives/` types, `input/` and itself, and no feature folder; features import registries. `.dependency-cruiser.mjs` rule `registries-import-no-feature` enforces it, and `architectureRules.test.ts` proves the rule fires ([Verification and code-health tooling](../operations/verification-tooling.md)). `JumpMenu` and `ContextMenuHost` are built from the `Dialog`, `Listbox` and `ContextMenu` primitives, so Base UI is imported only inside the primitives ([Base UI wrappers](../design/design-system.md#base-ui-wrappers), `baseUiBoundary.test.ts`).

## History panel and leave guard

`openHistoryPanel(overlay, journal, dawName)` (`components/layout/HistoryPanel.tsx`) opens a slide-over "Undo history" listing the journal's entries newest first. Each row has its label, a pill naming the DAW or "App", and Undo; a row the journal would refuse shows the journal's sentence and a disabled Undo. A successful undo is answered by a toast, as a refusal is; `namesUndone` gives the service the journal's name for a change, for the answer to a message's own Undo. It opens from the jump menu's "Open the undo history" command and `history.open` (Ctrl+Shift+H); neither anchors to a header button, since the header has none. `useJournalEntries.ts` reads the journal.

The journal is `studio/journal/createJournal.ts` ([The journal and undo](ui-state-and-journal.md#the-journal-and-undo)); it also holds the leave guard (`studio/journal/leaveGuard.ts`): a page calls `setLeaveGuard` and the shell asks `checkLeave(next)` before it navigates. The verdict is `'allow'` or `{ ask: ConfirmSpec }`, and the Booth sets one while a take records (`components/booth/leave/useBoothLeaveGuard.ts`).

Tests: `components/layout/HistoryPanel.test.tsx`, `studio/journal/createJournal.test.ts`, `studio/journal/leaveGuard.test.ts`.

## Unsaved drafts

Text a page holds that is not saved yet, and that leaving the page or switching what the editor shows would drop, goes through one registry (`studio/drafts/unsavedDrafts.tsx`, #3400). An editor with a Save of its own calls `useUnsavedDraft(id, { dirty, label, save, discard })`; `save` is left out for a draft that cannot be saved from where it is (a draft that needs a choice made first). `App.tsx` asks the registry before every exit it guards (the nav, Back and Forward, the jump menu, Switch project, the project picker, a browser `popstate`) and puts one question: **Save & continue**, **Discard & continue**, **Keep editing** (and no Save & continue when any held draft cannot be saved). A change inside a page that would unmount or replace an editor (another Settings category, another row) wraps itself in `useGuardedAction`, and a link that leaves the page uses `useGuardedNavigate`, or `GuardedLink` where it is an anchor (the router's own `Link` navigates by itself and skips the question), so all ask the same question. Settings' own edited fields keep their separate registry (`SettingsFormsProvider`), because they save as a form; they save with the question's Save & continue. The question names them only beside a draft that cannot be saved (see the last rule below). The registry's provider sits above the overlay provider, because the overlay host draws after the app's tree: a dialog it hosts (Check recordings) reaches `useGuardedNavigate` only if the registry is above it.

Rules the mechanism keeps:

- **Text is dropped only by an action whose own label says it discards or deletes that text, and an exit asks** (decided by the coordinator under the owner's D1, #3400). **Discard & continue**, an editor's own **Discard changes** or **Discard** button and a **Delete** of the thing the text belongs to are the narrator's decision to drop it, so they ask nothing (or only their own confirm). An exit is not: navigating (every shell exit asks) and, in an editor that holds text, switching to another entry or tab, a jump of the reader, Escape and closing a panel. The shell does the first; each screen's editor does the rest, and the screen guides say which. A save that lands after `SAVE_LIMIT_MS` still takes the exit unless the narrator pressed Keep editing (accepted; follow-up under #3400).
- **Save & continue never drops text, and saves all or nothing.** While any draft that cannot be saved is held (for example a half-filled row), nothing is saved at all and the question offers only Keep editing and Discard & continue: saving an editor can close it, and a draft beside it that cannot be saved goes with it. Otherwise it saves every draft that can be saved, one after another (one that says it did not save is named and the rest are still tried). It then waits `SETTLE_AFTER_SAVE_MS` (30 ms) for the editors to render what the saves cleared and looks again: anything still held that did not fail (a draft that became held meanwhile, or one dirty again) keeps the narrator, with "... changed while saving". A save that returns false, a save that throws and a save that does not answer within `SAVE_LIMIT_MS` (15 s) keep the narrator where they are with the text; a message says which. Only **Discard & continue** drops. **The contract on a holder's `save`:** it resolves only once the editor renders clean, because the registry reads the editor 30 ms later and a holder that turns clean after that blocks Save & continue every time. Each screen proves its own holder meets it.
- **One save at a time.** An editor wraps its save in `useSharedSave`, so its own Save button and the question share one request; a save the question stopped waiting for is not sent again.
- **Exits decide after the focused field has reported.** A box that saves when it loses focus keeps its text as a draft until the caret leaves, and a page that goes away never sends that blur. The shell blurs the focused text field and decides 40 ms later (`SETTLE_MS`), so the exit sees the edit the blur committed. A browser Back while a dialog is open is put back.
- **The sentence is bounded.** `draftQuestion` (`studio/drafts/draftSentence.ts`) builds the question so it fits the dialog at 320 x 300: names are cut, identical kinds are counted, and past that it falls back to a count.
- **The title follows the page, the sentence follows what is held (D4).** The title is "Unsaved changes" on every page. With edits in Settings' own fields held, the sentence is Settings' own: "Save or discard changes before leaving Settings?" for an exit and "... before you continue?" for a move inside the page (a Back or Forward between Settings categories is one), and Save & continue saves them with any draft held beside them; if a draft that cannot be saved is held beside them, the question is Discard-only and names both ("Discard settings edits and <the other draft> before leaving?"). With only a draft held, on any page, the sentence names it ("Save or discard <what it is> before leaving?", or "before you continue?" inside a page).
- **Closing the window asks the same question (#3526); a reload asks through the engine's own prompt (#3455).** `App.tsx` tells the host whether the page holds what the in-app question would ask about (`pageHolds`: Settings' edited fields, or a registered draft, or a take the app claims) with `WindowCloseGuard`. The host's `WindowClosing` hook (`wailsapp.go` `watchWindowClosing`, Wails v3.1.0 `RegisterHook`; hooks run before the listener that closes the window and `event.Cancel()` keeps it open) asks `closeGate` (`windowclose.go`): with nothing held and no take the close goes through; with a draft held, or a take of this app's running or starting (`Host.takeRunningOrStarting`), it is cancelled and the host emits `window:close-requested` with `taking` (the host holds a take: one starting, a DAW take whose heartbeat does not say the DAW stopped recording, or the built-in recorder's) and `starting`, so the page reads nothing back from the host. The page (`hooks/useWindowClose.ts`) says it received it (`WindowCloseAsked`), closes any open popover, menu or list as its Escape would (`closeSoftLayers`, `input/takeKeys.ts`), puts the same question through the shell's guarded move, and answers with `WindowCloseAnswer`: Save & continue or Discard & continue answer yes and the host closes the window for real (the close it then sees is let through); Keep editing answers no and the window stays. A yes closes the window only while a question is open, so the page cannot close the window at will. **Bounded waits:** until the page says it received a request the host waits `closeAskTimeout` (3 s) and then closes anyway, so a page that has not loaded never traps the window; once it has said it received it the host waits for the narrator as long as they take, and only an explicit Discard & continue drops what they typed. **A take (#4769)** is asked about before the draft (`askTakeBeforeClose`: the open Booth's leave question with `TO_CLOSE` as the destination, else the same question for a take no Booth holds, stopped as the header's Stop does so it is saved with its Undo); a take started in the DAW is not asked about. A second press of the close button while the take's question is open does nothing more. A second press while the draft's question is open sends the request again: the page says it received it and adds nothing, and a page that died after the first request closes 3 s after the second press. **What can still lose text:** a live page that does not say it received the request within 3 s (a long script on the page) is closed over, and a field that saves on blur reports its edit only when the focus leaves it, so while the caret is in a text box the page tells the host to ask (`useWindowClose`), and the question's own settle step blurs the box and closes at once when nothing turns out to be held. **Not covered:** `app.Quit` (the update install, `update_install.go` through `quitApplication`) destroys the window without emitting `WindowClosing`, so an update that restarts the app asks nothing about a held draft. **Not verified on Windows:** the hook and the close were tested in Go behind `closeGate` and in the page against the mock, not in the running Wails window. The new bindings add no trust boundary: the page is already the app's own code in its window, and a yes closes the window only while the host has an open question. **Reload:** Wails v3.1.0 turns WebView2's browser accelerator keys off (`PutAreBrowserAcceleratorKeysEnabled(false)`) and the app turns the context menu off, so F5, Ctrl+R and the right-click Reload should not reach the packaged window (read in the source, not tried on Windows). The page does reload when Wails recovers a crashed renderer, with no prompt possible, so `Bootstrap` answers `takeChapterId` while the host holds a DAW take, and `App.tsx` takes the claim back, once per page load and only if the DAW does not answer that it is not recording, and opens that chapter's Booth. Its `beforeunload` handler covers a reload in a browser and the dev mock, for a held draft or a take.

`studio/drafts/draftHolders.guard.test.ts` keeps the class closed: a component that draws a text box must register or be listed in `EXEMPT` with the reason leaving it loses nothing, a router `navigate` that leaves a page must be `useGuardedNavigate` or listed, a router `<Link>` must be a `GuardedLink` or listed in `LINK_EXEMPT`, and every registered holder lists the controls that replace it, each of which must ask. Editors that are not registered yet are listed in `PENDING` under the screen whose change registers them; the entry is deleted in that change.

Tests: `studio/drafts/unsavedDrafts.test.tsx`, `studio/drafts/draftSentence.test.ts`, `studio/drafts/draftHolders.guard.test.ts`, `App.test.tsx` (Save & continue over a slow, failing and silent save), `App.exits.test.tsx` (every exit against a probe holder), `tests/visual/unsaved-drafts.spec.ts`.

## Rail and layout bands

`AppShell` (`components/layout/AppShell.tsx`) draws the rail, the header and `<main>`. The same `navigation` markup fills the wide rail and the `NavDrawer` primitive used below `md`.

| Group | Items |
| --- | --- |
| Production | Production (`/`), Schedule (`/schedule`) |
| Prep | Script, Story Bible |
| Record | Booth |
| Edit | Editing |
| Review | Proof, Pickups |
| Finish | Master & QC, Delivery |

Settings is pinned at the foot with the theme toggle, not in a group. Groups follow production stages ([Design principles](principles.md)); [Navigation](../guides/using-the-app/navigation.md) and [Editing](../guides/using-the-app/editing.md) added Schedule, Delivery and Editing.

The page list is one `<nav aria-label="Primary navigation">` in all three shapes (the sidebar, the icon rail and the drawer, which render the same markup), so a screen reader's landmark list is the same at every width. In the sidebar and the rail it sits in an unnamed `<aside>` (`data-nav-rail`) with the theme toggle and Settings, which are outside the list; the drawer is the named dialog "Navigation" holding the same `<nav>` (#159; `tests/aria/snapshots/navigation-*.aria.yml`).

- **Availability.** `navigation/navAvailability.ts` is the one table of what each rail page needs. The rail and the drawer (`AppShell.tsx`) and the jump menu (`shellPages`, then `useGoToCommands`) read it through `navAvailability(path, { hasManuscript, dawFileLinked })`. With no manuscript Schedule, Script, Story Bible, Booth, Editing, Proof, Pickups, Master & QC and Delivery are off: `NavButton` draws them `aria-disabled` (still focusable, named, with the reason as its description, hint and a note a press opens), and the jump menu lists them off with the reason. A routed page keeps its own "import a manuscript" state for an address reached any other way. Tests: `navigation/navAvailability.test.ts`, `components/layout/AppShell.test.tsx`, `components/primitives/NavButton.test.tsx`.
- **Counts.** `useNavCounts(pathname, hasManuscript)` (`components/layout/useNavCounts.ts`) gives `{ proof?, pickups?, master? }`: open notes from `findingsSummary` through `proofProgress`, open lines from `pickupsList`, and for Master & QC the chapters whose measured file fails a check (`measureState` and the chapters through `masterByChapter`, the Production pipeline's QC verdict). It reads again on every page move and on pickup changes. A key is absent when the host gives no count, and with no manuscript there is none; the rail draws no badge, never an invented number. No other item has a count. The rail's children (brand, groups, group headings, foot) are 2 px apart, as the mock's `.rail-in`; `<main>` pads 16 px at every width and no page caps its width or zeroes the padding. Test: `components/layout/useNavCounts.test.tsx`.
- **Booth.** With a manuscript, `/booth` draws no rail, header or drawer, only the page in its own `<main>`. Test: `components/layout/AppShell.test.tsx`.
- **Rail width.** 216 px from 1360 CSS px; below it 64 px of icons that open over the page to 236 px on hover or keyboard focus, labels kept in the markup. Below 860 px (the width the mock turns its rail into a tab bar) the hamburger and drawer replace the rail. The first group, Production, has no heading, as in the mock.
- **Header.** The mock's top bar and nothing else: the "Project" crumb, the project name as a "Switch project" button (opens the project picker over the open project), a zoom chip only while zoom is not 100% (opens the jump menu at its Zoom commands; left of the jump button, #2251 item 25, so it shifts nothing), "Jump to or run…" with its key chord, the engine chip. **Footer.** Under the scrolling content, full width like the header: the page's `KeyHints`, portalled there through `PageFooterProvider` (#2251 item 35); empty, it takes no height. Back, Forward, Undo, "Open the undo history", the zoom steps and "Switch project…" are jump-menu commands (Back, Forward, Undo and the zoom steps list off with a reason through `openJumpMenu`'s `disabledReasons`); the running timer is drawn by the Production page beside Stop timer.

## Width, icon and key-cap vocabulary

| Vocabulary | Where | Rule | Enforced by |
| --- | --- | --- | --- |
| Widths: rail collapses below 1360, strip fits from 1360, medium at 1280 and below, narrow below 1180, tiny below 860 | `layoutBreakpoints.ts` (`layoutClassFor`, `LAYOUT_QUERIES`), `hooks/useLayoutClass.ts` | Layout reads the reported CSS width, so host zoom ([Zoom](../guides/using-the-app/navigation.md#zoom)) moves a window across a threshold | `layoutBreakpoints.test.ts` (the numbers); `layoutQueries.test.ts` (a Tailwind `min-[Npx]` or `max-[Npx]` between 860 and 1440 is one of 8 variants or a listed gap in `OFF_VOCABULARY`, whose counts only fall) |
| Icons: an action name maps to one icon and one tooltip (117 rows) | `icons.catalog.ts` (`iconFor`, `tooltipFor`), `components/primitives/Icon.tsx`, `IconButton.tsx` | The key is the action, not the glyph; a tooltip starts with a verb from `TOOLTIP_VERBS`; two meanings never share an icon; a page icon is worn only by a page or page-link row | `icons.catalog.test.ts`; `iconImports.test.ts` ceilings on direct `FontAwesomeIcon` and icon imports outside the primitives, which only fall |
| Native controls: a page builds a control from a primitive | `components/primitives/` | Raw `<button>`, `<input>` and table elements outside the primitives are counted per file; a file's ceiling only falls | `rawNatives.test.ts` |
| Key caps: arrows, Enter, Esc, Tab, Backspace, Space and Right-click are pictures; every other key is text | `components/primitives/KeyCap.tsx` (`KeyCap`, `KeyChord`, `KEY_GLYPHS`), `Kbd.tsx`, `KeyHint.tsx`, `components/keys/KeysLayer.tsx` | A glyph cap carries its name as accessible name and tooltip; `Kbd` stays text ([Design system reference](../design/design-system.md)) | `components/primitives/KeyCap.test.tsx` |

The ratchet reasons that `rawNatives.test.ts` and `iconImports.test.ts` accept are in `ratchetReasons.ts`.
