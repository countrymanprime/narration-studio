# Security policy

## Supported versions

The app is pre-1.0. Only the latest release (including the latest pre-release candidate) receives fixes. Windows x64 is the only supported platform ([Supported platforms](README.md#supported-platforms)): a report that applies only to a macOS or Linux build is out of scope, because no such build is released.

`<app>` and `<launcher folder>` stand for values in `config/brand.json` ([Product and technical names](docs/architecture/codebase-map.md#product-and-technical-names)).

## Reporting a vulnerability

Please report it privately through GitHub: **Security → Report a vulnerability** on this repository, or
<https://github.com/countrymanprime/narration-studio/security/advisories/new>. Do not open a public issue for a
vulnerability.

Include what you found, the version, and steps to reproduce. There is one maintainer, so expect an acknowledgement
within about a week and a fix or a plan as soon as practical. Reports are credited unless you ask otherwise.

## What is in scope

The app runs locally and processes your manuscripts and audio on your machine. Reports about these are
especially welcome:

- Anything that sends manuscript, audio, or project content off the machine without an explicit action.
- Downloads of models, voices, the reader's offline dictionary or binaries (the MP3/M4B/FLAC encoder's FFmpeg build,
  [encoder-assets.json](config/encoder-assets.json)) that skip the integrity checks described in
  [first-use dependency provisioning](docs/architecture/first-use-dependency-provisioning.md), a downloaded executable that runs without matching its pinned hash, and a downloaded dataset or the lookup index
  the app builds from it (the dictionary, [Dictionary look-up](docs/architecture/dictionary-thesaurus-integration.md))
  that can crash the app, exhaust its memory or reach outside its install folder when it is parsed or read. This covers the optional
  Story Bible analysis tools (GLiNER and BookNLP weights and their Python wheels): a download that starts without the narrator's
  install, a row that installs before every file is pinned, a wheel that is run or imported at download time, or a scan that starts a
  tool's sidecar from anything but the registry's verified install of a pinned row is in scope.
  Moving the models folder (Settings > Models & downloads > Change location) is in scope too: a move that writes outside the folder the narrator chose, copies into itself,
  mixes with or overwrites files already there, follows a link out of the folder, switches to a copy that was not verified, or an offer to delete the old copy
  that removes anything but the downloads in it or the folder in use.
- The in-app update ([ADR 0002](docs/adr/0002-local-models-and-tools-come-first-so-the-app-is-free-to-use.md)): once a day the app asks GitHub for the list of releases of this repository (it sends no identifier beyond the program name and version, and it can be switched off in Settings). Reports about that request revealing more than that, about the app trusting the release list beyond what it validates, or about an update being applied without the narrator's click are in scope.
- Path traversal, command injection or unsafe file handling when the app opens a project, a manuscript, an archive, a REAPER
  project or the audio it names, or when a sidecar reads the audio and writes the files an analysis manifest names: a read or
  write outside the files the narrator chose or the project names, or a parsed file that runs code or exhausts memory (threat model
  rows 4e, 6a to 6e, 6g, 6j and 1g).
- A file the app writes for the narrator to share (the Delivery report, the production status report) that lands outside the
  folder it is meant for, overwrites an existing file, carries a path, an amount or text the narrator did not choose to include,
  or holds a cell that runs as a formula in a spreadsheet (row 6h;
  [Status report](docs/guides/using-the-app/production.md#status-report)).
- The run log every tool run writes (`logs/run.jsonl`, `logs/runs/*.stderr.jsonl`; [Reading a run](docs/operations/verification-tooling.md#reading-a-run)) and the diagnostics bundle Settings can save (`SystemSaveDiagnostics`, a zip of the activity trace and an allow-listed run log) or the folder it can open (`SystemOpenLogFolder`): manuscript, audio or transcript text, a user name or a file path reaching either is in scope, as is the export landing anywhere but the folder the narrator picked in that session's file picker.
- A file the app keeps in a project or user folder (the Editing records in `<app>/editing/`, `stacks.json` among them, are
  such files) that makes it run, open, fetch or write anything else, or puts markup into
  the page ([data files](docs/reference/data-files.md); threat model row 6i, and rows 6m and 6zc for a file that names a path
  the host opens). A hand-edited copy that only changes the narrator's own notes, marks, decisions, dates or verdicts crosses no
  boundary and is not a vulnerability.
- The Story Bible import (`ExtractionImportPreview`, `ExtractionImportCommit`; the
  [storybible-import format](docs/architecture/storybible-import-format.md)): the page sends the text of a file the narrator chose. A file
  that makes the host open a path, fetch a URL, evaluate a formula or run anything, that gets past the size, UTF-8 or NUL checks, or that
  makes a commit store rows the preview of the same text did not show, is in scope; a file that only offers wrong suggestions is the
  documented residual risk (threat model row 6zb).
- Weaknesses in the release pipeline (for example an installer or checksum that does not match the reviewed build, or a release asset without valid build provenance). What the pipeline promises, and what it does not: every release asset has a SHA-256 file (it detects a damaged download, not a tampered one) and a build-provenance attestation you can check with `gh attestation verify` ([Build provenance](docs/operations/ci-and-releases.md#build-provenance)); the releases are **unsigned** by decision, so Windows SmartScreen warns and that warning alone is not a vulnerability; and the owner-only settings that back the pipeline (rulesets, the `production` environment, immutable releases, action pinning) are listed in [Tracking work on GitHub](docs/operations/github-workflow.md#repository-settings-that-only-the-owner-can-change).
- The arguments and session files the app hands its local sidecars and the FFmpeg encoder, for example a value from the interface becoming a
  sidecar option, a file path FFmpeg reads as an option or a URL, an encode that writes over its source or an existing file, or the teleprompter's stop, control and credits-text files in the session folder
  ([Manuscript Teleprompter](docs/architecture/manuscript-teleprompter.md)).
- The built-in recorder (rows 4g and 4h): a take that overwrites, truncates or deletes an existing file, a device opened that the
  narrator did not choose or left open after they stop, a file written outside the project's `Recordings` folder, or captured
  audio leaving the machine.
- A file from someone else for Replace audio (row 6t): the app reading a file other than the one the narrator picked, writing,
  moving or copying it, opening a network path, or measuring or using a file that changed after it was picked.
- The Master & QC export (rows 6q, 6r and 6s): a file written to a path the narrator did not choose, inside the project's own
  `<app>/` folder, over an existing file or over its own source, or a package subfolder that escapes the chosen root.
- The file protocol between the app and REAPER (the session folder under REAPER's resource path, the command files the Lua bridge
  reads and the paths it opens), the arguments a DAW or a shortcut starts the app with, and the local `/media` route that plays a
  project's audio: a command that another process can forge into opening or writing a path, running an action or code, rendering,
  changing the project beyond what the narrator approved (a `hide_takes` that deletes, moves or re-sources a take rather than
  muting it, or mutes a take of an item it was not named; a `resolve_pickup` or `reopen_pickup` that renames a marker other than the
  one pickup marker nearest the position it was sent; a `list_pickup_markers` list the app reads from a path other than the one it
  named; a `delete_range` that deletes audio rather than moving it to the muted
  Cuts track, or that cuts an item it was not named; an `apply_fx_range` that loads a chain from a path rather than a name REAPER's
  `FXChains` listing holds, or a `remove_fx_range` that joins pieces that do not play the same audio; a `choose_range_fx` that runs any action but 40638 under its checked text, loads or adds a plug-in itself, opens the dialog on a take other than the piece it split, or leaves the narrator's selection changed; a `range_fx_chosen` that changes anything or sends a plug-in's file path; a `stack_takes` or
  `unstack_takes` that opens a file other than the payload the app wrote in the session folder, reads past its size and count
  bounds, deletes a read rather than moving it to the Cuts track, or removes a take it did not stack; a `reduce_range_gain` or `repair_click` that runs any action but the one fixed take-volume-envelope action or changes a source file, an item or another take; an `undo_last` that undoes a point whose label is not the app's own cut), changing a REAPER preference, or restarting a recording the
  app did not start (`roll`), or stopping one with no press of Stop by the narrator (`record_stop`, whose `any` argument is that press); a `preview_file_range` or `reveal_file` that plays or shows a file the narrator did not pick, opens a
  network share, adds the file to the project, makes an undo point, or plays longer than its stretch; a `monitor_level` that sets anything but the master track's first hardware output send, or a value outside 0 to 100; a `daw_meters` that arms a track, sets anything or adds an undo point; a `save_project` that saves a project other than the one the app is linked to, saves as, or runs without the narrator's click; a `replace_range` that opens a path the host sent, changes the other narrator's item or track, or deletes any of the narrator's audio; a `restore_replacement` that deletes any item but the one `replace_range` added; an `import_audio_track` that opens a network share or a file other than the one the narrator picked in the app's dialog, adds it unmuted, or changes anything else in the project; a `play_from`, `stop_play` or `set_cursor` that acts while REAPER records, adds an undo point, selects a track, runs an action other than Play or Stop, or takes a time that is not plain decimal seconds, or a `watch_transport` lease that outlives ten seconds; or a route that serves a file
  the project does not name (rows 5a to 5o, 5r, 5v, 6b, 6e and 6f).
- What the app writes into REAPER's own resource folder so REAPER runs the bridge at every start (row 5s): a write outside
  `Scripts/<launcher folder>/` other than the app's marked block in `Scripts/__startup.lua`, a change to the narrator's own lines in
  that file, a replaced file that was not backed up first, a write to `reaper.ini` or `reaper-kb.ini`, or a block that runs
  anything but the app's own startup script, is a vulnerability. So is the host starting REAPER on anything but the project's
  linked `.rpp`.
- The Audacity scripting pipe (`mod-script-pipe`, [The DAW port](docs/architecture/daw-integration.md#the-daw-port)): a label text, path or other value from the app that changes the command Audacity runs, an export that writes anywhere but a local file with an audio extension, or a reply from the pipe that the app uses as anything but data; and a mastering-port render through Audacity's Macro Manager (`ApplyMacro`, the mastering port's `audacity` row; [Provider ports](docs/architecture/provider-ports.md), [`macro_render`](docs/reference/daw/capabilities.md#macro_render); Experimental, and not yet sent by any screen in this version), which imports the source to master as its own new track and applies the narrator's named macro only to that track, never to whatever else is open, and only after the narrator approves that one render, with a one-time approval: a macro applied without approval, applied to more than the imported track, or an exported file written outside the run folder this app made or over an existing file, is a vulnerability. Audacity backups (`backups`, [Audacity 3.x: what the app relies on](docs/reference/daw/audacity-3.md); Experimental): a restore that pastes audio outside the window its row names or onto a track the row does not name, a prune that removes a track the app did not make for a pruned row, a `<app>/backups.json` that makes the app open a path or send text from the file to Audacity, or a backup's label from the page that reaches Audacity as anything but a row in that file, is a vulnerability. The edits Audacity makes in steps after a backup (a roll, a cut, an effect on a range with the narrator's macro, a stack and an un-stack; Experimental): an edit sent to Audacity before its backup was made, an edit on a track or time other than the request's, or an un-stack that removes a track that is not one of that stack's take tracks, is a vulnerability.
- The desktop shell itself: it runs on Wails v3, pinned at v3.1.0 ([ADR 0001](docs/adr/0001-the-app-is-written-in-go.md)). A way for the page, or anything else, to call the app beyond its own bindings, or to reach the app's Wails runtime endpoint from anything but its own window, is in scope.
- Device input the webview reads directly: a MIDI footswitch or controller through the Web MIDI API, or a HID pedal or button device through the WebHID API, feature-detected and read only where a webview exposes them ([the Web MIDI/WebHID spike](docs/research/web-midi-hid-webview-spike.md); [Studio shell and registries](docs/architecture/studio-shell-and-registries.md)). What either produces is a command already reachable from the keyboard; a malformed, oversized or out-of-range device message crashing the app or reaching further than a normalised press instead of being dropped is in scope.
- A one-click web pronunciation lookup (Forvo, YouGlish, Merriam-Webster, Howjsay; `PronunciationLookupOpen`) opens the narrator's default browser to one of four fixed URL templates with the manuscript's own word path-escaped into it; the app never fetches, scrapes or caches any of the four sites and sends no request of its own. A fifth destination (`PronunciationCommonsAudioOpen`) opens a Wikimedia Commons recording named by the locally installed Wiktextract pronunciation index, never a word the narrator typed into a URL. A lookup that reaches a host other than that site's own, or that is usable to run or replace something outside the browser, is in scope.
- The optional Merriam-Webster online dictionary (`PronunciationOnline*`, [ADR 0002](docs/adr/0002-local-models-and-tools-come-first-so-the-app-is-free-to-use.md)): on the narrator's own free API key, pasted once and kept sealed with Windows' DPAPI in the per-user `credentials.json`, a press of Look up online sends one word to `www.dictionaryapi.com` and caches the answer on the computer. The key leaving the machine to any other host, or appearing in a log, an error, a diagnostics export or the page; a request carrying more than the one word (a passage, a file name, a project id); a request the narrator did not ask for; or a crafted answer doing more than offer a pronunciation, is in scope.

Problems in a third-party dependency belong upstream, but tell us if we ship a version that is affected. A Wails advisory that affects the pinned version counts.

## What the app does on the network

There is no telemetry, no account and no listening port. The only requests the shipped program makes are the once-a-day release check above (off with one setting), the downloads of models, voices, the offline dictionary, the MP3 encoder and an update that you confirm with a click. If you save your own Merriam-Webster key, pressing Look up online on a name sends that one name, with your key, to Merriam-Webster's dictionary API, once: the answer is kept on your computer. Encoding to MP3, M4B or FLAC, and measuring an MP3's levels, all run the downloaded FFmpeg on your computer, on files only: it is given no network protocol. Looking a word up in the manuscript reader reads that dictionary on your computer: it sends nothing. The interface's fonts ship with the program, so opening it contacts no font host ([#238](https://github.com/countrymanprime/narration-studio/issues/238)). The Teleprompter's Moonshine engine (Windows) comes with a library that has a downloader of its own; the shipped program never uses it and runs Moonshine only from a model installed and hash-checked through Settings > Local assets ([Manuscript Teleprompter](docs/architecture/manuscript-teleprompter.md)), so a request from it to Moonshine's servers is a vulnerability. The [threat model](docs/architecture/threat-model.md) lists every boundary, what protects it in the code and what risk is left with its owner; a report about a risk it already lists is still welcome, but it is a known limit, not a new vulnerability.
