# Editing page and REAPER: two-way transport sync

Status: built, and on whenever REAPER is linked and answering (capability `transport_sync`, not yet through the verification pass). Only the harness and the unit tests have run it; nothing here has run in a real REAPER ([the owner's checklist](#what-only-a-person-in-reaper-can-check)).

## What existed before

| Piece | What it does | Where |
| --- | --- | --- |
| Heartbeat | Every 1.5 s, and at once when the play state changes, REAPER appends `PROJECT_STATUS` with the project path, edit counter, `GetPlayState` and `GetPlayPosition`. It carries no edit cursor. | `src/studio/integrations/reaper/narration_ui_bridge.lua`, `daw.Reachability.Transport` |
| Heartbeat to the UI | `daw_transport_changed` (play, record, position), pushed by the host loop on a change; `DawProjectState` reads the saved project against the live one on demand. The position moves only with the heartbeat. | `bindings_daw_transport.go`, `bindings_daw_projectstate.go` |
| Editing follow of REAPER's play | `useDawPlayPosition` follows the transport event (`daw_transport_changed`, which carries the play position as of the last heartbeat) while the page is visible, with a read of `projectState` every 30 s only as the backstop for a lost event, maps the position to a word and lights it. Playing only; no cursor; the position still steps every 1.5 s. It read the saved project's items; it now reads the word table (below). | `follow/useDawPlayPosition.ts` |
| Booth follow | `useFollowDawOnOpen` asks `DawPlace` once on open, `useMoveDawOnOpen` sends `DawGoToChapter` once. Neither follows afterwards. | `booth/page/useDawFollow.ts`, `bindings_daw_place.go` |
| Transport commands | `arm_only`, `record_start`, `record_stop` (recording), `go_to` and `read_place` (cursor, with a track), `navigate_item`, `loop_context`, `stop_loop` (a finding), `preview_file_range`. None plays the project from a time. | `narration_transport.lua`, `narration_track_select.lua`, `narration_navigation.lua` |
| App playback | One `Audio` element over the playlist's source files, driving `state.playT`. REAPER's sound, level and routing play no part. | `bar/useScriptPlayback.ts` |
| Capability gating | One row per capability in `dawport.Capabilities()`, a level per engine, `useDawStatus` for the banner. | `internal/dawport`, `page/useDawStatus.ts` |

That is why Play in the app sounds different from Play in REAPER and does not move REAPER.

## Decisions

**A new capability, `transport_sync`, on with REAPER.** It starts REAPER's transport, which `follow_position` (read the place, move the cursor) never did, and a narrator who allowed the Booth to follow REAPER has not allowed the app to start it. Audacity declares it Not yet available, the built-in recorder Unsupported. When it is not usable, for any reason the resolver words, the page behaves as before this change: `useDawPlayPosition` keeps following the heartbeat and Play plays the app's audio.

**Four commands, one stream.** `set_cursor`, `play_from` and `stop_play` act (a fifth, `play_range`, plays a stretch and stops itself, [design](play-a-range-in-the-daw.md)); `watch_transport` takes a lease on a `TRANSPORT` stream. A poll of an existing read was the alternative: `projectState` carries no cursor, and a `read_place` round trip is a command file, a defer cycle and an event for every sample. The lease costs REAPER three API reads per defer cycle and, while it plays, four small appends a second ([cost](../architecture/reaper-bridge.md#transport-sync-narration_transportlua)). Four a second is the rate at which a word (about 0.3 s) lights without lagging by more than one; the host and the page add no rate of their own. A stopped REAPER sends only changes.

**The lease is the bound.** The host asks for 6 s and renews every 3 s while the page is open and visible. A renewal is waited for as long as a change is, not taken back at 3 s: on a slow link that read to the page as a refused lease and ended the play it was following (#3752). A DAW gone quiet is still seen from the positions that stop, and the page takes only the newest renewal answer heard. A page that closes, a hidden window, or a dead host stops the stream within 6 s of the last renewal REAPER reads (a slow REAPER can still be reading queued ones for up to 23 s); REAPER caps any lease at 10 s.

## The clock mapping

The document's clock (`state.playT`, the ribbon, every word's `t0`) is the chapter's elapsed time over the played stretches; REAPER's clock is project seconds. The two are mapped word by word through one table the host makes from the alignment's source times and the items REAPER has now ([word-project-times.md](word-project-times.md)): `follow/wordClock.ts` is the pure two-way map, and `useWordClock` asks the host for the table on opening, when the window is shown and after each `daw_project_edited`.

What the map returns null for, and the page then does nothing visible: a gap between words; a word whose audio no item plays now (cut out, trimmed off, muted, its file not on the track); a word the check did not hear; and every second while the DAW cannot make a table. The earlier mapping through the saved project's items, playlist segments and closing cuts is gone; the guard in `wordClock.guard.test.ts` keeps it gone.

## Behaviour

**DAW to app.** While `ready` (the lease was answered), `useDawTransportSync` hears `daw_position_changed`:

- The edit cursor, when it changed and REAPER is stopped, goes to the word at that project time (`place`).
- A play head lights the word it is inside (`play`); a second between words leaves the last word lit. A play the narrator started in REAPER turns following on. When the narrator stops REAPER, the last word stays lit until the cursor moves, as the heartbeat follow did.
- An event with another project open (`sameProject` false: the heartbeat's project is not the book's `.rpp`), a recording, or a position outside the chapter changes nothing.

**App to DAW.** The page's cursor landing on a word is written to REAPER after 80 ms of quiet (`set_cursor`). Play (`playFrom`, Space, the word menu, skip while playing) calls `play_from` at the word's project second, silences the app's `Audio`, and takes `state.playT` from REAPER's head. Stop calls `stop_play` when REAPER plays, whether the app or the narrator started it. The play-a-selection end and the chapter's end are checked against REAPER's head, and stop REAPER.

### Who plays

Every play goes through the playback providers in [`playback/providers.ts`](../../src/studio/ui/src/playback/providers.ts): an ordered list for each kind of play, the linked DAW's first and the app's own player last. Each provider says whether it is ready now and then plays; `playThrough` takes the first that is ready and plays. Every page's plays (the script's Play, a take under a line, Proof's Hear it and Pickups' play original) use `playReadiness`: a DAW that has not yet said what it can do is asked at once, and the app plays when it refuses, so no check stands between a click and the sound. A page may give `playThrough` a `deadlineMs` for each provider's play and for `keepQuiet`: Hear it, Pickups' play original and a take's audition pass `PLAY_DEADLINE_MS` (3 s, so a play click is never silent for the host's 26 s wait); the script's Play passes none and keeps its own limits (with the watch lease held, 3 s without a position from the DAW, counted once the DAW has answered the play, is said with Retry, `SILENT_MS`; without the lease a play answered up to 9 s late still counts and a DAW that stalls is said at 10 s, `UNWATCHED_MS`), because a flat 3 s would hand a slow but working DAW's play to the app. The DAW's transport play is tracked across pages by `playback/dawPlayOwner.ts` (the script, Hear it, Pickups: an answer that comes after the press was given up is stopped, or kept waiting behind a newer press's play); a take's DAW preview is the file preview, not the transport, so it has its own instance of the same owner (`previewPlayOwner`, from `createPlayOwner`). Every stop that fails says where to stop it through the one `playback/stopAndSay.ts`. The script's unbounded "is the DAW recording" read is bounded at 3 s, so a hung read does not leave the app's play without a sound. A DAW that has not answered in time is passed over ("did not answer") and the app plays, saying why; an answer that comes later is stopped (`PlayContext.late`). A late answer, or a late state read, that says the DAW is recording stops the app's play at once and says why (`PlayRule.onLateRecording`; the default on #4117, the owner's to change; Proof's Hear it does not use it yet). A play that did not happen is a toast with Retry, and one the app played in the DAW's place is a toast without it (a Retry would stop the app's play); neither is a line in the row. `playback/playPathsNeverWait.guard.test.ts` lists every caller of `playThrough` and fails a new one that waits.

| Kind of play | DAW provider (capability) | Then |
| --- | --- | --- |
| Play a chapter from a word (Play, Space, the word menu, skip, a selection, the Voice sample dialog's **Play range**) | the transport, `transport_sync`: the lease answered and the word has a project time | the app's `Audio` over the playlist |
| Audition a take | the DAW's file preview, `file_preview` (`previewTake`) | the app's range player on the take's file |
| Proof's **Hear it** | the DAW's loop of the note, `navigate` (`FindingsLoop`) | the app's range player on the note's source file |
| Pickups' **Hear the original in context** | the transport, `transport_sync`, from the pickup's project second less 3 s, stopped after the stretch | the app's range player on the source file |
| A voice sample's play control (the dots after a marked range, the Story Bible) | none: the clip is a file the app wrote, and the DAW's file preview plays only a take the passage offers or a file the narrator measured (`WorkspacePreviewTake`, `MasterPlayQuietest`) | the app's sample player, as before |

The rule, which replaces "a linked DAW is the only player" of #2251 item 32 by the owner's decision on that issue ("we should play something … if a specific capability is not working we should have a fallback if it is not a DAW specific action"):

- A DAW provider that is ready plays, and the app stays silent. A DAW that can play is never passed over, so its FX, routing and level are what is heard.
- No check stands between a click and the play (owner rule, #4043: when the app holds the chapter's track link and the word's time, a click plays). The watch lease does not hold a play back: the play asks the DAW itself and its answer is the truth. A DAW whose capabilities are not yet answered has no word table either, and a word table still being read places nothing, so the app plays at once and says the DAW has not answered, or has not yet said where the words sit (the page stops treating the read as pending after six seconds, `WORD_TIMES_ANSWER_LIMIT_MS`). A read of the DAW's capabilities that failed is said and asked again, and the app plays. A play that did nothing, or audio that could not be played, says why and offers Retry. A play asked before the lease was answered has no position stream: a stretch ends where it does, and an open play that nothing follows is stopped with the DAW after ten seconds and says the app could not follow it.
- A DAW provider that is not usable now (not answering, the switch off, another project open, the word not in its project) or that refuses the play hands the play to the app, from the same word, with one notice: the DAW's reason, then "Played in the app instead." A read of the capabilities that failed does the same and asks again.
- An engine that never declared the capability (Audacity today, the built-in recorder, no recording tool) is passed over without a notice: the app is its normal player. When Audacity builds `transport_sync` or `file_preview`, the same code drives it; nothing in the page names an engine.
- Before the app plays in place of a DAW, the DAW's project state is read: while it records, nothing plays (`quietWhileRecording`).
- A play the narrator stopped, or replaced, while the DAW was being asked is not handed on.
- One sound at a time: a newer press that the DAW refuses, or that never asks it (the word has no place in the project, the DAW is not ready), stops the older play the DAW still plays for the page before the app plays, and a press nothing can play ends that play too (`dawPlayOwner.settle(token, stop)`, `useScriptPlayback`'s `notAsked`). That also stops a play the narrator started in REAPER.
- While a play is being asked, the page does not read a DAW Stop as the narrator's: it may be the page's own earlier stop, which the play follows. The Stop is remembered: when the play's answer comes with no "playing" reading after it within 0.6 s (REAPER sends one every 0.25 s while it plays), the Stop stands as the narrator's and the play ends with no notice. For 10 seconds after the page's Stop of a play still being asked (unbounded once the DAW went quiet), and for 2 seconds after a late answer is stopped, "playing" readings that no play of the page owns are not followed as a play the narrator started in REAPER (`STALE_PLAY_MS`).
- An action that needs the DAW's own FX, routing or project state (`dawSpecific`) never falls back; nothing plays and the notice says it can only be done in the DAW. No play on this page is one; the rule is there for one that is.

## Loop safety and drift

`follow/echoGuard.ts`. Each cursor write gets a generation and is remembered for 2.5 s with its project second. A cursor REAPER reports is **unchanged** (within a millisecond of the last one: a reading from before the write cannot undo it), an **echo** (within 20 ms of a remembered write: nothing happens, and older writes are forgotten) or **moved**. A move forgets every pending write: a move the narrator made in REAPER while the page's write was on its way is not lost, and a write that lands afterwards is then reported as the move it has become, so the page ends where REAPER is. A failed write is forgotten. The page does not write a cursor REAPER put there (`fromDaw`).

Drift. While REAPER plays for the page, the app's audio is silent, so there is one sound clock. The page's playhead is REAPER's last reading, at most 0.25 s old plus the host's 150 ms loop, carried on every 50 ms for at most 0.6 s (`useDawTransportSync`), so the lit word advances word by word; it can still trail the sound by up to one word. When readings stop for 3 s during a play the app started, the page stops, says REAPER stopped answering, and does not guess. When the app plays itself (no DAW that can play) there is no second clock to drift against.

## State matrix

| State | What happens | Tested |
| --- | --- | --- |
| REAPER never answers | `capabilities` says not reachable, so the page never takes a lease; Play plays in the app and says the capability's sentence; the banner is unchanged | `transportSync.test.tsx` (a DAW that is not running) |
| Answers late | The play is asked; the app stays silent until it answers; a refusal or failure then plays the app from the same word and says why. A stop before the answer stops REAPER again on the answer, and nothing is handed to the app | `transportSync.test.tsx` (stopped before the DAW answered; refuses the play; a stop while the DAW is asked) |
| Wrong project open | The watch is refused (`sameProject` false), nothing is moved in REAPER, the page follows nothing, and Play plays in the app and says why; events carry `sameProject` | `transportsync_test.go`, `transportSync.test.tsx` |
| Restarted mid-session | The next renewal (within 3 s) takes a new lease from the restarted script, and its opening event adopts REAPER's cursor. A play the app started stops after 3 s without readings | `transportSync.test.tsx` (goes quiet); the reconnect is not tested |
| Playing while the page opens | The lease's first event carries the play state, and the word lights | `transportSync.test.tsx` |
| Chapter not linked, or no audio | No table or no placed word: every second maps to null; Play plays in the app and says the part is not in REAPER's project; nothing is written | `wordClock.test.ts`, `transportSync.test.tsx` (no word placed) |
| Recording | Reads are ignored, writes are refused with REAPER's sentence; Play plays nothing, in REAPER or the app | Lua and `transportsync_test.go`; the page's toast on a refusal is `transportSync.test.tsx` |
| Capability unavailable (the DAW does not report it) | No lease; Play plays in the app and says the capability's sentence | `transportSync.test.tsx` |
| DAW not answered yet | Play is not held back: the DAW is asked, but with no capabilities there is no word table to place the words, so the app plays at once and says the DAW has not answered yet | `transportSync.test.tsx` |
| Watch lease never answered | Play asks the DAW and plays; no check stands between the click and the play | `transportSync.test.tsx` (plays at once with the link and the word time held) |
| Word table still being read, or never answering | The app plays at once and says the DAW has not yet said where the words sit; a late table applies from the next play | `transportSync.test.tsx`, `useWordClock.test.tsx` |
| A play that did nothing | The notice says why and offers Retry, which plays again | `transportSync.test.tsx` |
| Built-in recorder, no tool, Audacity | The app plays the files itself, with no notice | `transportSync.test.tsx`, `providers.test.ts` |
| Every provider readiness | The DAW ready, waiting, read failed, undeclared or unavailable; its play taken, refused or refused finally; the app ready or not; DAW-specific or not; recording or not: 120 cells | `providers.test.ts` |
| The DAW stopped with its word still lit, then a word is clicked | The word is not a play, so the first cursor move is written to REAPER (`set_cursor`); while the DAW plays again it is not. REAPER holds a `set_cursor` sent at once after a stop, by hand or by `stop_play` | `transportSync.test.tsx`; `scenarios_playtrack.py` (real REAPER) |
| Play, Stop, Play quickly while the DAW is slow | Each answer comes in order; the page's own earlier Stop reading does not end the newer play, and the older play's late answer is dropped when the newer one settles | `transportSync.test.tsx` (held in-order bridge) |
| A newer press refused, or never asked | The DAW's older play is stopped before the app plays; a press nothing can play ends the older play | `transportSync.test.tsx`, `dawPlayOwner.test.ts` |
| A play answered after the page gave it up or stopped it | The late play is stopped; its "playing" readings are not taken as the narrator's play for 2 s, so the bar reads Play | `transportSync.test.tsx` |
| The page left mid-ask and opened again, or a page Stop the DAW has not acted on | What the app let go of is kept app-wide (`dawPlayOwner`): its "playing" readings are not followed while the stop or the abandoned ask is unanswered (at most 10 s). After a silent give-up nothing is hidden, so a Play pressed in the DAW is followed | `transportSync.test.tsx` (#4141, #4142) |
| An old play's `ok` comes late while a DAW play is being followed | It is stopped only if the followed play was first heard within 1.5 s of the answer and within 0.5 s of the place asked for; otherwise it is the narrator's and is left. A stop tells every page to put out the word it lit for it | `transportSync.test.tsx` (#4655, #4654) |
| The narrator stops REAPER while a play is being answered | The stop is remembered; the answer ends the play after 0.6 s unless a "playing" reading follows (the script sends the transport on change only while stopped, which the mock reproduces with `streamChangesOnly`); not tested in a real REAPER | `transportSync.test.tsx` |
| Rapid double-fire, leave mid-play | Cursor writes debounce; unmounting stops the lease and the DAW if the page played it | the first is tested; the second is not |
| Lost, repeated or out-of-order events | A repeated cursor is `unchanged`; a late echo is a move; a lost event delays by one tick | `echoGuard.test.ts` |
| Huge, negative, NaN times | Refused before anything is sent, in Go, in Lua and in the map | all three |
| Right-to-left, emoji | Nothing here depends on text | not applicable |

## What only a person in REAPER can check

The harness drives a fake `reaper`. These are pending with the owner:

1. Clicking a word moves REAPER's edit cursor there, and the arrange view scrolls to it.
2. Moving the cursor in REAPER puts the page's cursor on the word, and the ribbon follows.
3. Play in the app starts REAPER from the cursor (`OnPlayButton` plays from the edit cursor), and the sound is REAPER's, at REAPER's master level and output, with the app silent.
4. Stop in the app stops REAPER; Stop in REAPER stops the page. What REAPER does with the cursor on Stop (it may return to the play start) and that the page then follows it.
5. A take with an offset (a trimmed head, play rate other than 1): the lit word is the word heard, and a click on a word in a trimmed item lands on that word's sound.
6. The lit word trails the sound by no more than a word. `GetPlayPosition` while stopped and while paused.
7. Moving REAPER's cursor with the transport running, and a Play from a paused REAPER (stopped first, then played).
8. Four events a second are not felt in REAPER while it plays.
9. Without saving: move the chapter's item, trim its start, change its rate, delete a pause and ripple, then play from REAPER. The lit word is the word heard each time. Then split an item mid-chapter and play across the split: the lit word carries on past it. The table's places are checked in a real REAPER by audio (`scenarios_wordtimes.py`); the lit word on the page, by ear, is the owner's. The page reads a new table when REAPER reports the edit, so the first moments after an edit made during a play may still light by the old one.

## Not exercised here

The real REAPER (all of the above); the Windows build and `src/studio/desktop`'s root-package tests (the container has no GTK, so the binding in `bindings_daw_transportsync.go` and the wiring in `app.go` were only compiled for Windows, and the logic they call is in `internal/transportsync`, which is tested); the committed `daw-capabilities-*.json` and `settings-*.json` rows, which were written by script from the neighbouring row because the root-package tests that write them could not run (CI's contract tests check them); the scripted real-REAPER CI scenarios (`scripts/ci/real-reaper`) have no scenario for these commands yet.
