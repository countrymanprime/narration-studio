[Using the app](README.md) › Settings

# Settings

Settings is a page of eight categories, one shown at a time. The list sits at the left in three groups: **Shared
tools** (Recording & DAW, Speech to text, Voice & pronunciation, Models & downloads, Delivery), **This project**
(Project) and **This computer** (Appearance & keys, App & updates). In a narrow window the list folds into one **Category** button that names the current category and opens the
list. **Settings** is the page's one title; the category you are in is named by a smaller title above its sections.

![Settings - Recording & DAW, with the category list at the left and the search and filters above](../../images/ui/settings-recording.webp)

**Ctrl+,** opens Settings from any page. When a link from another page brings you here (the Booth's DAW settings,
a "fix credits" link, Master's silence cleanup), Settings opens on the setting, lights it up for a moment and
offers **Back to** the page you came from, which returns to the place you left it, at the top of the category list so it stays in view as you scroll (above the page in a narrow window, where the list is a drop-down). Opened any other way, Settings returns to the category you last had open in the project (Recording & DAW the first time), and after you switch project it opens on that project's own category, whatever link the old project's Settings was opened from. After you [switch project](navigation.md#the-header), **Back to** returns to that page, not to a chapter of the old project.

This page is a reference to every setting, category by category. If you came to do one thing, start from the list
below; each line goes to the section that has the steps.

## Common tasks

- **Record in REAPER**: [link your REAPER project](#link-your-reaper-project). Choose **REAPER**, **Audacity** or the
  **Built-in recorder** under **Record with** in the Recording & DAW category ([Choose REAPER](#choose-reaper)).
- **Choose the microphone** the Booth listens to: **Microphone** in the Recording & DAW category. With a DAW it
  follows the DAW's own input and needs nothing set.
- **Download a transcription model, a voice or the Story Bible language model**: [Models and downloads](#models-and-downloads).
  Nothing downloads until you press **Download**.
- **Change the model that checks your recordings, or the one the Booth follows you with**:
  [Speech to text](#speech-to-text).
- **Replace the manuscript**: **Replace manuscript…** in [Project](#project).
- **Set up the opening and closing credits**: [Credits](#credits).
- **Change the theme, or the reader's font and text size**: Appearance & keys, under **This computer** in the category list.
- **Check for an update**: **Check now** in [About and updates](#about-and-updates).
- **Move the downloaded models to another disk**: [Models folder](#models-folder).
- **Find any other setting**: type in **Search settings** at the top right ([Find a setting](#find-a-setting)).

## Before a project is open

Settings does not wait for a project. On **Choose your project** the **Settings** button (the gear at the top right) opens
the same page in place of the picker, and **Ctrl+,** or **Settings: <category>** in the jump menu (**Ctrl+K**) opens it
there too. There is no navigation rail, since every page of the app needs a project. **Back to project picker** returns to
the picker.

![Settings opened from the project picker - the project rows say "Open a project to change this." and are off, the computer's rows work](../../images/ui/settings-no-project.webp)

- Every row that is **This computer** or **All projects** works as it does with a project open: the microphone, the speech
  and voice settings, the Merriam-Webster key, the delivery default, appearance and keys, and updates.
- **Models & downloads** is the same list. Download, check, repair and remove a model or voice here before you choose a project.

![Models & downloads opened from the project picker](../../images/ui/settings-no-project-models.webp)

- **Check now** and **Download update** under **App & updates** work too. **Install and restart** brings the app back to the
  picker, or to the project it was started with.
- A **This project** row (Record with, the chapter layout, the project's manuscript and credits, its delivery profile) stays in
  its place, described as "a project's", and says **Open a project to change this.** It shows no value, since there is no project to hold one. A **Used by** list names the pages without
  links, **Also set in** is left out, and the **In this project** filter is off.
- A panel row (such as **Recording check rules**) that has a computer value and a project value edits the computer's, and says **Open a project to
  set these for a project.** Audacity's backups are read from the open project's recording tool, so they say **Open a project to change this.** A value is saved for every project unless the project already has its own.

## Every setting says whose it is and who uses it

Each row has a name, one line on what it does (a **?** beside the name opens the details, where there are more), and under it:

- **This computer**, **This project** or **All projects**. A setting for **All projects** is one value for the
  computer that a project may override: under the control it says **This project uses the computer setting.** with
  **Override for this project**; once overridden the row says **overridden here**, shows **This project uses** with its
  own control, and **Use computer setting** goes back. From the keyboard, focus goes to this project's control after the
  first and back to **Override for this project** after the second. A **This project** setting belongs to the open project
  only, and the **In this project** filter lists every one.
- **Used by** and the pages that read it. Each name goes to that page; the setting is changed here, once.
- **Also set in** where a quick control for the same value sits (the rail's theme button, the Script's Words tab).

A change applies at once, with no Save button. The row says **Saved** beside the value that changed. A row that differs from its
default shows **Changed**, a bar at its edge and a reset button that puts it back (spaces around a value, and the capitals in an engine's name such as Piper, do not count as a change; the reset button is busy until its save is done); a category with changed rows shows
how many in the list and a **Reset to defaults** button beside its title. **Reset to defaults** puts back every changed row in the category: the computer's values, this project's overrides, the choices this window keeps (theme, text sizes, orders and the like), the shortcut list, the recording tool (back to REAPER) and the project's delivery profile (back to the global default). What you entered is not counted as changed and is never reset here: which character each voice track records, your own delivery profiles and your Merriam-Webster key. Each of those is changed or removed in its own row. **Reset to defaults** also leaves five changed rows to their own panels, because putting them back is not a value write: the **Models folder location** (it moves gigabytes and asks first, with its own reset), the default delivery profile, the Story Bible types, the mark types and the credits (it would erase what you wrote). A changed row of the choices this window keeps also has its own **Reset** button (named for the row, for example “Reset Booth text size to its default”) that puts back that one row and leaves focus on it. With **Changed** on, a row you reset leaves the list and focus moves to a neighbouring row, or to the page heading when none is left. A value edited by hand that the row does not list shows its unit (“240 s”) or “(invalid)”. A change that costs something asks first: changing the
transcription model says earlier checks are marked out of date and run again. A number is saved when you press Enter or leave its box, never while you type; one outside its range, which is written under the box, or between its steps becomes the nearest allowed value, the Up and Down arrow keys change it a step at a time, and an emptied box is not set. A value the host refuses keeps
the previous value, and a message names the setting and says why.

Rarely changed settings sit under **Advanced** at the foot of a category, closed until you open it; the heading
says how many it holds. Closing **Advanced**, going to another category, searching or going Back to another category asks **Unsaved changes** first when something typed in them (a pasted key) is not saved yet; **Keep editing** keeps it, and the search box then reads what the results are for.

![Settings - a project overriding a setting that is otherwise for all projects](../../images/ui/settings-override.webp)

## Find a setting

At the top right, the **Search settings** box (a magnifier inside it, at its left) and the **All** / **Changed** / **In this project** control sit on one line (on a narrow window they take the full width). **Search settings** matches the name, the description, its details and words you might use instead (typing "whisper" finds the
transcription model; "breath" finds silence cleanup). Results are grouped under their category, each with a table icon (**Show the
whole category**) at the right of its header, and include matches from the Advanced sections. **Changed** lists every setting that differs from
the default: the host's settings, what this window keeps (Theme, Motion, Start tone, the waveform arrow step, Reader text), and Zoom, the
Shortcuts, the Merriam-Webster key, the recording tool (anything but REAPER), the delivery profiles (your own, or one chosen for this project), the default delivery profile
(when it is not the one the app ships with), the Story Bible types and the mark types (when they are not the six each starts with), and the credits (when a
shipped template was edited, deleted or added to, or this project has credit values of its own). It does not list
the rows that are not settings with a default: the capabilities list, the sync log, the manuscript, the Story Bible data and Delete project data. **In this project** lists the settings this project owns or overrides. Each says so
when nothing is there; on a narrow window the folded category button reads **Search results** while results show. **Escape** clears the search. However you empty it, the keyboard stays in the box for the next word; only picking a category moves to its heading.

![Settings - searching for "whisper"](../../images/ui/settings-search.webp)

## Recording & DAW

**Record with** chooses where this project's takes are recorded: **REAPER**, **Audacity** or the **Built-in
recorder** (see [Choose REAPER](#choose-reaper)). The choice is saved with the project. A refused choice (no project open,
a take running, or the built-in recorder not available) says why in a message, and the choice stays where it was. An option that cannot record yet, such as Audacity, says so under its radio, and the **?** beside it adds that choosing it still switches the project to it.
While REAPER or Audacity is linked, choosing the **Built-in recorder** first asks **Stop recording with REAPER?** (or
Audacity): new takes would go to the project's own folder, takes already in the DAW stay there and the Booth, Editing and
Proof stop reading them, and the link is kept, so choosing the DAW again brings them back. **Keep REAPER** leaves the
project as it was. Use it only when the DAW cannot be used at all; the **?** beside the **Built-in recorder** option says so.

![Settings - Recording: the confirm before a project linked to REAPER switches to the built-in recorder](../../images/ui/settings-recording-builtin-confirm.webp)

Under it, **Connection** says what the app can reach right now, with **Test connection**; what a test finds comes up as a message ("Connected. Answered in 40 ms.", or "No answer from REAPER."), and a choice or link that is refused says first what was not changed.

You set nothing up in REAPER. The app puts its bridge in REAPER's Scripts folder by itself, and REAPER starts it each
time it opens; the **?** beside **Record with** says so, and when something stopped it a message says what, and the card shows a **Bridge problem** badge with a **?** that keeps the sentence. When a project linked to REAPER opens and
REAPER is not running, the app opens REAPER on the linked project: **Connection** reads **Starting REAPER** until
REAPER answers, and the **?** beside it says how long ago it opened. If you close REAPER later the app does not reopen it; **Start REAPER** does, and it turns on the launcher first, as **Open in REAPER and
connect** does on the Booth.
If REAPER was already open before the app put its bridge there, the app runs the bridge in it for you.

![Settings - Recording: the app opening REAPER on the linked project, connecting on its own](../../images/ui/settings-recording-starting.webp)

With **Audacity** chosen, **Connection** is **Audacity connection** instead: a status, one sentence that says what to do next, when Audacity was last heard from, and a **Set up Audacity** checklist. Audacity must be Audacity 3 with its scripting turned on. While Audacity is closed the app turns scripting on by itself and then starts Audacity on the linked project, once each time the project opens. Two things it cannot do for you, and the sentence says so: Audacity saves its settings when it closes, so if it is open with scripting off you close it and the app does the rest; and the first start of a new Audacity makes its settings and cannot load scripting, so that first time you close Audacity once after it opens. **Turn on scripting** and **Start Audacity** are still there to do either by hand. Once Audacity answers, **Link the open Audacity project** marks the project open in Audacity as this project's, with one label in a track named "<!-- brand:identity.audacityLabelTrack -->Narration Studio<!-- /brand -->"; **Choose Audacity project file** records the `.aup3` so **Start Audacity** opens it; **Unlink** forgets both and leaves the label in Audacity. **Check again** asks Audacity now and shows "Checked" with the time beside it, even when Audacity is not running or the answer is the same as before, so a check always reads as done. If Audacity may be waiting on a dialog, the card says so; close the dialog in Audacity and the app reconnects by itself. The same status shows on the header's engine chip and in the engine panel.

Also here: **Microphone**, the one the Booth listens to. With a DAW it shows the DAW's own input read-only (**Same as REAPER:**
and the device, with what REAPER records from and plays on) and needs nothing set; **Choose a different one** keeps another
microphone over it until **Use REAPER's input**, and when the DAW's input could be several microphones, one button picks each. **Ask REAPER again** asks once more and then shows when it last got an answer ("Checked 3:42:07 PM"), even when the answer is the same. **Test sound** is busy for the half second the tone plays.
Audacity cannot report its input, so with Audacity, and with the built-in recorder, it is a list of the computer's inputs with
**Refresh the list** (**Automatic** is the first one listed; see [The microphone the Booth listens to](booth.md#the-microphone-the-booth-listens-to)). With REAPER chosen, **Start the launcher script with REAPER** and, under Advanced, **REAPER program** (neither is shown
for Audacity or the built-in recorder). **DAW follows your chapter** (on by default) makes the DAW select a chapter's track, and the tracks inside it, when you go to that chapter in the Booth, on Editing, or on Pickups with one chapter chosen, and, in the Booth, arms only your voice and turns its input monitoring on until you leave ([how](booth.md#where-the-booth-opens-in-your-daw)); off, the DAW stays where you put it and nothing is quieted. The Booth puts the DAW's cursor at the end of what is recorded (or at the line you went to); Editing and Pickups put it where the chapter's audio starts. With REAPER, while the Booth records a take it also quiets the other chapters, and the stop ends it; the [Booth](booth.md#where-the-booth-opens-in-your-daw) guide says more. When you come back to the app after selecting something else in the DAW, the DAW's selection is put back on the app's chapter and your cursor stays. After a restart the Booth and Editing take the DAW to the chapter you were on (the Booth tries for about 20 seconds after it opens; a DAW that starts later is brought back the next time the app window gets focus). Nothing moves while the DAW records (the quieting above is the one change made for a take) or is not connected. Master & QC has no chapter in view, so it follows nothing. These are settings of this computer; a project has no override for them. **Voice sample output** names the
recorder the project uses (for example "Audacity's own audio device is not used or changed").

**Chapter layout** (under **Chapter sync**, REAPER only) is **Flat** or **Voice folders**, saved with the project. Flat makes a chapter one
track (a chapter linked to a folder that holds only tracks of its own, none another chapter is linked to, still records on one of them); Voice folders makes a chapter a folder with one child track per voice. It is the same switch as the Layout row of the
[audio engine panel](navigation.md#the-audio-engine-panel): change it in either place and the other shows it at once. The **?** beside it says what each means.

![Settings - Recording & DAW: Chapter layout under Chapter sync, with Flat and Voice folders](../../images/ui/settings-chapter-layout.webp)

**Sync chapters to tracks** (also under **Chapter sync**) is a switch, saved with the project. On, the app links each chapter to
the track named for it when the project is saved in the recording tool; off, nothing is linked on its own. Until you choose, it shows
**Off**, which is what happens until then, and the app asks the first time it could sync. It is the same choice as **Turn on** and **Turn off** on the Chapter sync card of the
[audio engine panel](navigation.md#the-audio-engine-panel) and the question the app asks, and each shows the others' change at once.

**Voices** (REAPER only, under **Chapter sync**) is the Voices card of the engine panel on the page: with the **Voice folders** layout it
lists the voices of one chapter's folder with their keys, and the pencil beside a voice chooses the characters that track records, or, for
the Narrator, the one character it also voices. A last **No track** row names the chapter's speakers no voice records and offers to add a track for each or to put them on one the folder has, as [on the engine panel](navigation.md#voice-folders); if the speakers, the characters or the saved voice setup cannot be read, that row says so and keeps **Read again what could not be read** until they are. The **Voice** switch on a voice's row turns it off for a track that is not a voice (a music bed): the row stays, dimmed and marked **Not a voice**, and the Booth never records on it. With the **Flat** layout the row lists the tracks of a folder a chapter is linked to, except any that another chapter is linked to, since the Booth records on one of them; with no such folder it says each chapter records on one track. Its tracks are the ones REAPER has now, as in the engine panel and the Booth, so a voice you rename in REAPER shows here before you save. After the app is reopened the list comes from the tracks it last read, marked **Last read … · refreshing**, until REAPER's project is checked or read again.

![Settings - Recording & DAW: Sync chapters to tracks and the Voices of a chapter folder](../../images/ui/settings-chapter-voices.webp)

**New chapter folder** (REAPER only, under **Chapter sync**, with the **Voice folders** layout) lists what creating a chapter's folder also makes: the **Narrator**, always, then the project's known voices and **Extras**, a track for sound that is not a voice (the Booth never arms it and record progress does not ask for a take on it; a project that already gives characters to a track named Extras keeps it as a voice). Untick a voice or Extras to leave it out; a change is kept as you tick it, and the create dialog in the [Booth](booth.md) shows the same list and remembers what you leave out. A voice that appears later starts ticked. With the **Flat** layout the row is empty. It counts as changed while a voice or Extras is left out, and **Reset to defaults** ticks them all again.

![Settings - Recording & DAW: the New chapter folder row, with the Narrator and the voices and Extras a new chapter folder is made with](../../images/ui/settings-new-chapter-folder.webp)

**Effects coverage cap** (under **Effects**) is how much of a chapter effects may cover before the [Editing](editing.md) Effects tab warns, a whole percent from 1 to 100 (10 until you change it). Set here it is this computer's value; **Override for this project** gives a project its own. The Effects tab's cap box always sets the project's own value, so typing there creates that override; **Use computer setting** removes it. The **?** says more.

![Settings - Recording & DAW, Effects: the Effects coverage cap row after Override for this project, with its own project box](../../images/ui/settings-effects-cap.webp)

**Start tone** (under **Take cues**) is a switch, **Off** at first. On, the Booth plays a short beep when you press Record, for recording by foot pedal without looking at the screen, and the take starts when the beep ends, a fraction of a second later, so the beep is not on the recording. Turning it on plays it once. It is kept in this window, as Theme and Motion are, and there is no tone to stop a take.

**Voice sample storage** chooses, for this project, where a new [voice sample](editing.md#marking-a-voice-sample) is kept: **In the project folder** (the default) copies its audio into the project, **In the DAW** keeps only a region in REAPER's project, named for the character and label, and plays the audio under that region, and **Both** does both. Moving the region in REAPER moves the sample; deleting it ends the sample, and a region REAPER has not saved yet reads as "Not saved in REAPER yet". A recording tool that cannot keep a region (Audacity today) shows the two DAW choices off; hover or focus one to see why.

![Settings - Recording & DAW with REAPER: Voice sample storage with In the project folder, In the DAW and Both, and Both chosen](../../images/ui/settings-sample-storage.webp)

**Voice sample output** chooses where [voice samples](editing.md#marking-a-voice-sample) play, and is kept with the project. With the **Built-in recorder** it lists this computer's outputs after **System default**; **Refresh the list** reads them
again, and **Test sound** plays a short tone on the one chosen so you can tell where a sample will come from. A sample always plays
in the app's own audio, so with a DAW the row is **Test sound** with a **?** beside it: samples play on this computer's default output and the DAW's own audio
device is not used or changed. An output that is not connected stays chosen, shown as "Not connected: <name>" ("Could not check: <name>" when the computer would not list its outputs; the state comes first, so a long name cut off by a narrow window never hides it); **Check again** says in a message that samples play on the system default
until it is back; the list is read again when the window gets focus and every few seconds while the output is missing. If the audio
system gives an output no name, it is listed as Output 1, Output 2 in the order the system gives them. If the audio system will not list its outputs at all, the list holds only
**System default** and each press of **Check again** says so in a message. The **?** beside **Test sound** says the same for the built-in list. Taking and read-aloud keep using the microphone and output
you chose elsewhere, and the row does not check whether a take is recording.

![Settings - Recording & DAW: Voice sample output with the built-in recorder and an output chosen, with Refresh the list and Test sound](../../images/ui/settings-sample-output.webp)

![Settings - Recording & DAW: the REAPER path under Advanced](../../images/ui/settings-daw.webp)

### Choose REAPER

Each radio says whether that program was found on this computer, or what stops it. A project folder holding a REAPER
project file (`.rpp`) starts on REAPER; pick another radio to change it.

### Link your REAPER project

Under the radios is the project's REAPER file. With one `.rpp` in the project folder it reads **REAPER not
linked** and offers **Link** with the file's name; **Choose a project file** opens a file dialog for any other
`.rpp`.

![Settings - Recording: REAPER chosen and not linked yet, with Link Alice.rpp and Choose a project file](../../images/ui/settings-recording-link.webp)

The file can be in the project folder, in a subfolder of it, or anywhere else, such as a folder or drive you keep
for REAPER. A file inside the project folder keeps working when you move the whole project. For a file elsewhere,
a note says where the file and the project are. Only a file that is not an `.rpp`, or no longer exists, is
refused. Linking also chooses REAPER. Once linked, the card names the file and reads **REAPER linked** while REAPER answers, or
**Not running** while it is closed; the **?** beside that says what it means and what to do. **Start REAPER** stays in
the card and is off while REAPER answers or is starting. When REAPER stops answering or comes back while Settings is open, the
same toast as on the other pages says so ("Connecting to REAPER…", "REAPER is not connected.", "REAPER is connected."), with no
**Show details**: this card is where the state is shown and REAPER is started.

![Settings - the REAPER project file linked, with Start REAPER](../../images/ui/settings-recording-linked.webp)

### DAW Integration

When REAPER is not installed, the card offers **Get REAPER**, which opens its download page in your browser; the
app never downloads or installs it for you. **Check again** looks again. A running REAPER has been heard from in
the last 5 seconds, and the card says whether its open project matches the linked one.

- **REAPER program** (Advanced): the full path to `reaper.exe`, for a REAPER the app does not find by itself. A
  value that is not a path to `reaper` or `reaper.exe` is refused with a message, and the old one stays.
- **Start the launcher script with REAPER** (on by default): the app keeps its bridge in REAPER's Scripts folder and
  REAPER starts it each time it opens, so REAPER connects with no step in REAPER. Off, the app writes nothing into
  REAPER and REAPER does not connect.

**Favourite effects** (beside the effects coverage cap), **Audacity backups** (only while the project records with Audacity), **Silence cleanup thresholds** (under Editing checks) and **Punch pre-roll** (under Take cues) are rows here too; [Editing](editing.md), the Booth and Master & QC have a shortcut to the same settings.

**Editing checks** are three limits the [Editing](editing.md) page measures a chapter against: **Longest empty gap** (silence between words), **Longest leading silence** and **Longest trailing silence**, each in seconds. They are empty until you choose them, and an empty limit is not checked. Each is for this computer, and a project may use its own.

![Settings - Editing checks under Recording & DAW: the longest empty gap, leading silence and trailing silence, each in seconds and empty until chosen](../../images/ui/settings-editing-checks.webp)

## Speech to text

**Transcription model** is the one default for comparing and checking recordings: Production's recording check,
[Proof](proof.md), [Pickups](pickups.md) and [Editing](editing.md) all use it. It is for all projects, and a project may override it.
Changing it asks first. Choosing a model that is not on this computer shows **Not on this computer** in the row, with **Download** and a link to **Models & downloads** on the line under it.

**Compare piece length** (under Advanced) is how long a piece a [Proof](proof.md) comparison transcribes at a time (30, 60, 300 or 600 seconds; the default is 60). A run starts with it and can change it for itself. It is separate from **Recording check piece length** below, which the recording check uses.

**Live reading in the Booth** holds the **Live engine** (Whisper, or Moonshine on Windows) and the **Live model** (`tiny`
or `small`) the [Booth](booth.md) follows your voice with. Under Advanced, **Recording check** holds **Look again with a larger model**, its **First model** and
**Larger model**, **Run both models together**, **Transcriptions at once** and **Recording check piece length** ([how it works](../../utilities/recording-coverage.md#the-model-cascade)).
**Recording check piece length** cuts a long recording into pieces of that many seconds (60 by default; 0 checks each file whole) so they are checked side by side. **Transcriptions at once** is how many recordings, or pieces of one long recording, a check transcribes side by side; each holds a copy of the
transcription model in memory. 0 is Automatic: half this computer's processors, fewer when the chosen model's copies would not fit in the free memory. The
line under the box says what the value shown runs on this computer and what set it, for example "Automatic: 4 transcriptions at once, using 8 of
8 processors for the small model. Set by the processors: half of them, so each transcription has 2 processors." A number you type is kept up to
the processors and the memory, and the line says when it was cut down. The same number is how many chapters a Story Bible scan with GLiNER reads at once; BookNLP always reads the whole book, and when it runs beside GLiNER the scan keeps a quarter of the processors and BookNLP's memory for GLiNER's workers (on 4 processors GLiNER then reads whole).

**Words treated as the same** (Recording check) counts the pairs the open project's checks do not flag; **Show the list** opens
[the list](proof.md#the-same-word-said-your-way), where you add and remove them.

**Recording check rules** (in the same section) holds the values only the recording check reads: **Share of each paragraph that must be read**, **Longest run of missing words allowed** and the others the host sends that no row above draws. The grey box above them says the values are proposed and not yet calibrated, and its **?** says why. It is the same store as Production's **Open Recording check rules**, with a **Global** / **This project** switch and **Save** and **Discard**. In a panel like this one, a number outside its range becomes the nearest allowed value when you leave its box, text that is not a number stays in its box, marked, as an unsaved change that **Save** waits on, and under **This project** a value the project overrides has a reset button (the undo icon, named **Reset** and the setting) on its line that hands it back to **Global**. **Compare marker colours** (under Transcription) are the colours a Proof compare run marks a misread, skipped or extra word with, set the same way.

![Settings - Speech to text, Recording check rules: the row and its panel](../../images/ui/settings-speech-rules.webp)

**Background checks** holds **Check recordings in the background**, the **Model for background checks** (`tiny`) and the
**Double-check model for background checks** (`small`, or **None (one model)**), and under Advanced the **Processors for background
checks** (0 lets the app choose half of this computer's). These apply only to checks the app starts on its own
([Checking what you recorded](booth.md#checking-what-you-recorded)); a check you start in **Check recordings** keeps the models above. A larger
model, or more than half of the processors, shows a **Heavy** badge beside the choice, with a **?** that says why: it makes each check slower and keeps the computer busy
for longer.

![Settings - Speech to text, asking before the transcription model changes](../../images/ui/settings-speech-confirm.webp)

## Voice & pronunciation

- **Preview voice** is the voice that says a name or word when you ask for a [preview](story-bible.md#hearing-a-name). It does not narrate anything. The list holds every approved voice: LJ Speech (US English, the default), Cori (British English), Kristin (US English) and Norman (US English). Choosing one downloads nothing: a voice that is not on this computer shows **Not on this computer** with **Download**, and is also listed under [Models and downloads](#models-and-downloads).
- **Preview voices are made by** says Piper, the engine that speaks previews. It is the only engine the app has, so it is a fact with nothing to choose. It is marked **Changed** only if a hand-edited settings file stores a different value, so that stray value is not hidden. Its **?** says more. It becomes a choice if a second engine is added.
- **Show definitions from** chooses where the Script page's **Words** tab shows definitions: the web page (the default), the local dictionary or the online
  service. The choice is the same one as the Words tab's **Definitions from** menu. The local dictionary shows **Installed** or **Not installed** with a button to download or remove it; the online service
  shows **Online**, **Offline**, or **No key saved**.
- **Pronunciation source for new names** is what a new name tries first (Automatic, CMU, Wiktionary or eSpeak); it never limits generating or replacing a pronunciation by hand for an entry.
- **Merriam-Webster key** (Advanced; its **?** says what a lookup sends): an optional free key of your own (**Get a free key**, **Save key**, **Test key**, **Remove key**) that Look up online uses when no dictionary on this computer knows a name. It is kept apart from the other settings and never shown again after you save it; only the word you look up is sent. After **Save key** the keyboard is on **Test key**, and after **Remove key** it is in the key box. A key entered and not yet saved is asked about when you leave Settings (the navigation, Back, the jump menu, **Switch project**), when you pick another category or follow a link to one (the engine panel's **Recording settings**), and when **Search settings** or its filter would replace the page it is on: the question is **Unsaved changes** with "Save or discard the key you entered before leaving?" for an exit and "... before you continue?" for a move inside Settings (another category, the search, the filter, closing **Advanced**), **Save & continue** saves the key, **Discard & continue** drops it and **Keep editing** keeps it in its box.

![Settings - leaving with a Merriam-Webster key pasted and not saved asks Unsaved changes, names the key, and offers Save & continue, Discard & continue and Keep editing](../../images/ui/settings-key-leave-confirm.webp)

## Models and downloads

One list of everything the app can keep on this computer: transcription models, Moonshine models, the preview voices, the Story Bible language models, the dictionary, the wiktionary pronunciations and the MP3 encoder. Nothing downloads by itself, and
removing one never touches your projects. Above the list, the disk the installed ones use, and under it the **Models folder location** row, which shows the folder they are kept in, has an **Open the folder** icon to show it in the file manager and [moves them to another folder](#models-folder). When the list cannot be read, **Retry** and **Open the folder** stay under the heading, and the app keeps reading it; if the next two tries fail too, a message says why.
Which one is *used* is chosen in the category that uses it; here you only get, check and remove them.

![Settings - Models & downloads: the disk used and each download with its state, size, what uses it and its actions](../../images/ui/settings-models.webp)

Each row says what it is, its type and size, its **Status**, **Used by** (pages) and **In use** (the settings that choose it), with its buttons at the right end of the row. On a narrower window each row is a card with its buttons beside the name. The status is one of:

- **Not installed**: **Download** starts the download. A bar shows the real bytes so far and **Cancel** stops it while bytes are arriving; the checks after the last byte cannot be cancelled. A download that is already running when you open the page (started by a Story Bible build, a preview or a comparison) is shown too, and leaving the page does not stop it.
- **Downloading** and **Checking the download**: the download itself, then the check of every file against its approved size and checksum.
- **Installed · checked**: **Check the files** (the check icon) reads every file of the asset again and compares it with its approved size and checksum; use it when a model that was working fails to load. A large model takes a few seconds, during which the row shows **Checking the files** and the check icon spins. If every file matches, the status reads **Installed · checked** with the time of the check. If a file is damaged, the row turns to **Needs repair** and the keyboard focus moves to **Repair**; if the files are gone, it turns to **Not installed** and the focus moves to **Download**. A screen reader hears each result. A check that cannot be made, or that gets no answer within two minutes, says so in a message, and the status then reads **Installed** without "checked" until a check passes or the asset is downloaded again. **Remove** is hidden while a check runs. **Remove** deletes that one asset after you confirm. **Remove** is off for the only installed choice a setting uses, and its tooltip names the setting: download another one first. The confirm names the settings that use it; each switches to the smallest other choice you have, which the question names, and checks made with it are marked out of date.
- **Needs repair**: some files are missing or no longer match, so the app will not use the asset. **Repair** downloads it again; **Remove** deletes it.
- **Download failed**: the row says so, the reason (no connection, not enough disk space) comes up as a message that stays 20 seconds or until dismissed, and the row has **Retry** and **Dismiss**.
- **Not available yet**: the app lists the asset but does not offer it in this version. The **?** beside its status says why, and the row has no buttons.

![Settings - Models & downloads checking the files of a transcription model: Checking the files in its row and the check icon spinning](../../images/ui/settings-models-checking.webp)

With nothing downloaded, the page (its **?** gives the size, about 600 MB) offers **Download the recommended set** (the Small transcription model and the preview voice). Below the list, **Story Bible analysis tools** lists the optional tools that make the Story Bible scan better (GLiNER, BookNLP small and large), each with what it does, its size, where it downloads from and the memory it needs, and the **Offer better analysis when scanning** box. GLiNER (about 730 MB) finds the names of characters, places and things, including invented ones; BookNLP groups the ways a character is named and works out who speaks each line. **Download** asks first, with focus on **Cancel**; a Story Bible scan then runs the basic rules and each tool you have (with both BookNLP sizes, the large one). **Remove** deletes a tool, and the scan goes back to the rules and whatever else is installed. A tool whose download failed says why in a message that stays 20 seconds or until dismissed, and its row has **Try again** and **Dismiss**; when the files arrived and matched but could not be unpacked or saved, the **?** beside the tool's status names the file and what went wrong, which is what to quote in a report. The download dialog that other pages open shows the same line under **Live activity**.

### Models folder

Under the disk bar, **Models folder location** is where the downloads are kept: the folder in use, the **Open the folder** icon, **Change location…** and, once you have moved them, a reset button. It is also found by searching for "location" or "folder", and by the **Changed** filter once it is not the default. Its **?** says what a move does.

**Change location…** asks first (the question is below), then opens your computer's folder dialog. Choose an empty folder (make a new one in the dialog if you like; a folder inside the current one, or one that already holds files, is refused). The app copies everything it has downloaded, checks every copied file against the original, and only then uses the new folder, at once and for every kind of download. A bar shows the bytes of both passes and **Cancel** stops the move. A move is refused while a download runs, and no download starts during one.

![Settings - Models & downloads: Change location asks before it opens the folder dialog](../../images/ui/settings-models-folder-asking.webp)

![Settings - Models & downloads while the downloads are being moved: a progress bar and Cancel](../../images/ui/settings-models-moving.webp)

While a move runs the bar counts the bytes of the copy and then of the check, each against the size shown as used. When it ends, the dialog is titled by how it ended (**The models were moved**, **The move failed** or **The move was cancelled**) and has only **Close**. If you cancel, or anything fails (the folder is read-only, the disk is full, a disk is unplugged, a copied file does not match), the dialog says why and your models are exactly where they were: nothing is deleted, nothing changes, and a half copy is removed.

When a move has finished, the old copy is still on your disk. The row says so, with **Delete old copy…** and **Keep it**. Deleting asks first and removes only the downloaded models, voices and tools in that folder, never anything else you keep there. It is refused while something that may still read the old copy is running. **Keep it** leaves the folder alone and stops asking, and a message says where it is: there is no way back to the question, so delete that folder yourself when you no longer need it. Until you answer, **Change location…** and the reset button are off, with a tooltip and a line under the row saying why.

![Settings - Models & downloads after a move: the new folder in use and the old copy waiting for an answer](../../images/ui/settings-models-moved.webp)

The reset button next to **Change location…** moves the downloads back to the default folder (the per-user cache folder) the same way: copy, check, switch, then offer to delete the copy you left.

## Delivery

- **Delivery profile** picks the profile this project is judged against, on [Master & QC](master-and-qc.md) and [Delivery](delivery.md), the same choice as Delivery's own menu, with the limits of the chosen profile listed under it.
- **Render length tolerance** (under **Checks**) is how many seconds a chapter's rendered file may differ in length from the chapter before [Proof](proof.md)'s render length check is not met. It is empty until you choose it, and then that check is not required; a project may use its own.
- **Preview suggestion** (under **Checks**) holds how Proof's sample preview of a chapter is chosen (the sample length, its tolerance and how a spot check is picked), with a **Global** / **This project** switch and **Save**.
- **Default profile for new projects** is what a project that has not chosen its own is judged against (ACX until you change it).
- **Custom profiles** (Advanced) lists your profiles and the built-in ones to copy. **Duplicate** makes a custom copy and opens it in the editor, where you can rename it, untick a rule to turn it off, and change the lowest and highest of a rule that has a range (a length is in minutes); a rule with a fixed value can only be turned off, and a copy cannot add a kind of rule the app does not check. While a copy is made, or refused, the keyboard stays on the button you pressed. **Edit** and **Delete** work on a custom profile; a project that chose a deleted profile goes back to the default. Escape and the close button ask **Discard your profile edit?** once the name or a number was changed (**Keep editing** or **Discard**); the footer button reads **Close** while nothing is changed and **Discard changes** once something is, and that button is you dropping the edit. While a save runs every way out is off; a save the host does not answer within 15 seconds gives the editor back with **The save did not finish. What you typed is still here.** and the numbers you typed, and pressing Save again then waits for the first save instead of sending a second; what you type while a save runs stays in the editor as an edit still to save.

![Settings - a copy of ACX open in the delivery profile editor](../../images/ui/settings-delivery-profile.webp)

## Project

![Settings - Project: the manuscript, the Story Bible rows, the marks and the narrator](../../images/ui/settings-project.webp)

- **Manuscript** says when the manuscript was imported and how many words it has (or **No manuscript yet**), with **Replace manuscript…** (or **Import manuscript** when there is none). **Replace manuscript…** opens the same two steps as the [import](production.md#importing-the-manuscript); step 2 names what the replace clears, the same [list](production.md#importing-the-manuscript) as on Production; the audio in REAPER, your rendered files, your voice samples and your dictionary are not changed.
- **Stage suggestions** (under **Production board**) holds the readiness signals Production requires or ignores before it suggests a chapter's next stage, with a **Global** / **This project** switch and **Save**; Production's **Open Stage suggestion options** edits the same values for this project.
- **Words per page** (250 by default, 50 to 1000; one number for all projects, which **Override for this project** replaces for the open one) is where the [Booth](booth.md) marks a page break: at the end of the paragraph in which a page reaches that many words, counted from the start of each chapter, so a page never breaks inside a paragraph.
- **Schedule basis** (this project, **Standard** until you choose) is which pace the hours on [Production](production.md) and [Schedule](schedule.md) use: the standard words per finished hour, or **Your pace**, which takes effect once enough chapters have a measured length (until then the standard is used). It is the same choice as the Schedule basis toggle in Production's target popover, so a change in either shows in the other. If the schedule cannot be read, the row says so and its choices stay off.
- **Build the Story Bible after import** and **Language model for the Story Bible** are for all projects, and a project may override them. **Build the Story Bible after import** (on by default) builds the Story Bible when a manuscript import ends and the Story Bible has no entries yet ([Built after an import](story-bible.md#built-after-an-import)).
- **Entry types** lists the kinds of [Story Bible](story-bible.md) entry, each with its name, its colour (the swatch at the start of the line is the colour the entries of that type are drawn in on every page, and the box after the name shows that swatch and the colour's name), a **Can speak** box (entries of that type can be picked as the speaker of a quoted line, and the next Story Bible build attributes dialogue to them) and how many entries it has, on one line in a wide window (in a narrow one the colour, **Can speak**, the count and the remove button take a second line under the name). A type you add with **New type** does not speak until you tick the box. Rename a type in its box and every entry of it moves with it. To change its colour, press the colour box and press a swatch to choose (Green, Blue, Violet, Amber, Teal, Rose); the chosen one has a ring and a check, the box shows it, and the swatches stay open so you can choose again. Press outside them or press Escape to close them. With the keyboard, choose with the arrow keys and close them with Enter, Escape or Tab. In a very narrow window (about 320 px) the box shows the swatch alone; point at it to read the name. To remove a type, press its remove button: the remove button stays off while entries use the type, and the last type cannot go. A taken or reserved name is refused, and a message says why. A name typed in the **New type** box and not added yet is held: leaving Settings asks **Unsaved changes** first (**Save & continue** adds the type, **Discard & continue** drops the name). A type no entry uses can be removed with the remove button; the message it leaves has **Undo**, and **Ctrl+Z** and History take the removal back too, putting the type where it stood with its colour and **Can speak**, for as long as the project stays open. **Enter** in an empty **New type** does nothing, and a name that draws nothing (only spaces or invisible characters) is refused. The colour swatches close if a scroll or a smaller window takes their box out of view. Searching Settings for "colour", "category" or "kind" finds this row.
- **Unknown speakers** holds the local model that suggests a speaker for the quoted lines **Find who speaks each line** leaves unknown ([A local model for unknown speakers](script.md#a-local-model-for-unknown-speakers)). All three are kept for every project on this computer. **Ask a local model about unknown speakers** is off until you turn it on; while no local model is installed the switch stays off and says **No local model is installed.** beside it, and this version of the app has none to install. **Local model for unknown speakers** is which model is asked (**Qwen3 4B**, the only one). **Lines the local model may take per run** (20 at first, 1 to 200) is the most unknown lines one run asks about. These two are off until the switch is on, each saying why in its hint: **No local model is installed.** while there is none, and **Turn on the local model above to change this.** once there is.

  ![Settings - Project, Unknown speakers with no local model installed: the switch and its two rows off, each saying why](../../images/ui/settings-unknown-speakers-no-model.webp)

  With a model installed and the switch on, the section looks like this:

  ![Settings - Project, Unknown speakers: the switch turned on, the model and the lines per run](../../images/ui/settings-unknown-speakers.webp)

- **Marks** lists your mark types, each with its colour, and **tracks a reply** on a type that asks for one. **Edit marks…**, the pencil at the right of the marks, opens the same **Define how you mark up** dialog as the Script page.
- **Narrator name** fills the narrator's name in the credits, for all projects, and a project may override it. The first-time **Set up the credits** dialog saves to it: for this project, or, if you tick **Use for all my projects** (it is not ticked beforehand), for all your projects. Under Advanced, **Room tone per credits file** (a whole number of seconds from 0 to 10, 0 by default) is the silence the [Production](production.md#the-credits) credits estimate adds to the opening and to the closing credits file, head and tail together (ACX asks for 1 to 5 seconds at each end of every file).
- **Credits**: see [Credits](#credits).
- **Delete Story Bible data** (Advanced) deletes this project's Story Bible and nothing else: the confirm names the project and counts every entry and every suggestion the manuscript scan made (accepted and rejected ones too, so a later scan offers them again), and says that the entries' names, pronunciations, notes, relationships, review flags and speaker colours, the types you added or changed (the default types come back) and who speaks each line of dialogue go with them. It opens on **Cancel** and there is no undo. The script, takes, recordings, settings, voice samples and voice references stay; a character's samples show in **Voice data** as samples for a character no longer in the Story Bible, and an entry added again under the same name has them again. It is refused, with a message, while a scan or a Story Bible build runs. This is the only place the Story Bible's data is deleted.
- **Clear derived data** (Advanced) asks first, with the keyboard on **Cancel**. It deletes the current project's manuscript, your voice
  samples and your dictionary, and clears everything made from the manuscript: the Story Bible and its voice references, notes,
  bookmarks, marks, script prep, the pickup list, statuses, editing records, recording checks, Proof findings, comparison results,
  vocabulary hints, words treated as the same, which rendered file each chapter uses, and the links to chapter tracks. The link to the REAPER project file is removed too;
  it comes back by itself if the project folder holds just one. The audio in REAPER and your rendered files are not changed. Other
  settings stay. It cannot be undone.

![Settings - Entry types with the colour box of Place opened: six swatches, Blue ringed and checked](../../images/ui/settings-entry-type-colour.webp)

![Settings - Schedule basis under Schedule: Standard or Your pace, with Your pace chosen](../../images/ui/settings-schedule-basis.webp)

![Settings - Replace manuscript, step 2 of 2: the chapter outline, with the line that names what a replace clears](../../images/ui/settings-manuscript.webp)

![Settings - Clear derived data asks first](../../images/ui/settings-project-data.webp)

## Credits

**Credits**, under Project, shows in three lines whether the opening and closing credits can be read as they stand and whether a retail sample is chosen, each with a badge, and **Edit credits…**. The editor opens in place and holds the audiobook's opening and closing credits, an optional chapter announcement, and the retail sample. The templates are shared by every project; the filled-in values belong to this project.

- **Templates**: pick a template to edit its **Name**, **Kind** (Opening, Closing or Chapter announcement)
  and **Body**, then **Save template**. **New** starts a blank one, **Duplicate** copies the selected one
  and **Delete** removes it. Text typed in the template waits for **Save template**, so leaving Settings with it unsaved
  (the navigation, Back, the jump menu or **Switch project**), or closing the editor, picking another template, **New**,
  **Duplicate**, another category, or any change of **Search settings** (or of the filter beside it) that shows, changes or clears the
  results, which swap the pane, asks **Unsaved changes** first: **Save & continue** saves the template, **Discard & continue** drops
  it, and **Keep editing** keeps the editor and the text. If a double click raised the question, its second click presses nothing, whatever button opened under the pointer. **Delete** asks first, with **Cancel** focused, then removes the template for all your projects, with the text typed for it; there is no way to bring it back, a template that came with the app included. If a save of a template or of the project values, or **Clear credits**, fails, the app tries once more by itself and then asks, saying what was not done and why, with **Retry** and **Cancel**; what you typed stays. Project values save as you type, so a failure there waits until you stop typing for a moment or leave the values, then tries again with what the fields hold and asks. A failed delete or duplicate, a new template, and a save that got no answer are not sent again by themselves: the app asks at once. **New** shows **New template** in the picker and puts you in **Name**; a name left empty is named by its kind, and a name of only spaces cannot be saved (**Save template** is off and says **Give the template a name.**; with no text it says **Type the template's text.**). While **Save template** runs the template picker, **New**, **Duplicate** and **Delete** are off; text typed meanwhile is kept and saved by a second save of its own, and a new template whose save answers late takes its place in the picker instead of being created twice. A saved or duplicated template is in the picker at once, even if the list cannot be read again.
  If a save does not answer within 15 seconds, a message says saving is taking too long and **Keep editing** and **Discard &
  continue** work again; the text is still in the editor, and a second **Save & continue** waits for the same save and
  does not send it again. If the save lands while the question is still open, the question closes and you stay where you are. When only a draft is held, the question names it ("Save or discard your credit template edit
  before leaving?", or "before you continue?" for a move inside the page); with edits in Settings' own fields it keeps "Save or discard changes before leaving Settings?" (or "before you continue?" inside the page). A template with no text cannot be saved: **Save template** is off, and the question then says the edit "still needs some text" and offers only **Keep editing** and **Discard**.

  ![Settings - leaving with a credits template edited and not saved asks Unsaved changes, names the credit template edit, and offers Save & continue, Discard & continue and Keep editing](../../images/ui/settings-credits-leave-confirm.webp)

  ![Settings - Delete on a credits template asks first, names the template, and has Cancel focused](../../images/ui/settings-credits-delete-confirm.webp)
- **Tokens**: bracketed tokens in the body, such as `[Title]`, `[Author]` and `[Narrator]`, are filled
  from the project values. Wrap a part in braces to drop it, punctuation and all, when a token in it has no
  value: `[Title]{: [Subtitle]}` reads just the title for a book with no subtitle.
- **Chapter announcement**: what you read at the head of every chapter. `[Chapter]` is the chapter's
  heading as the manuscript names it ("Chapter 1") and `[Chapter Title]` its subtitle ("Down the
  Rabbit-Hole"), so `[Chapter]{: [Chapter Title]}.` reads "Chapter 1: Down the Rabbit-Hole." and just
  "Prologue." for a chapter with no subtitle. You record it inside each chapter file, so keep it to the chapter
  heading and subtitle: Proof expects the spoken chapter title there, and any other words are reported
  as extra.
- **Preview** shows the body with the values filled in, its word count, and any token that has no value
  yet, highlighted and listed as unresolved. A chapter announcement is previewed for the first chapter
  ("Shown for Chapter 1, one of 12 chapters"); it needs an imported manuscript.
- **Project values**: Title, Subtitle, Author, Series, Book number, Copyright, Year, Copyright holder and
  Publisher. Beside them, **Narrator** shows the name the credits use and whether it is for all projects or this one, or **Not set**.
  **Change narrator name** (or **Add narrator name**) takes you to the **Narrator name** row above, the one place it is typed, and leaves the editor open. A value
  is saved as you type, and its field stays on while it saves, so on a slow save you can keep typing: what you typed meanwhile is saved when that save ends (if a save fails or gets no answer in 15 seconds, a notice says so and **Retry** saves what the fields hold, which stay as typed until then). Leaving, or switching project, while typed values are still waiting to be saved asks **Unsaved changes** first, and so do the template actions that ask about an unsaved template. **Clear credits** is off while a value is being saved. Until the project's values have been read the fields are dimmed and the section says "Reading this project's values..." (if the read fails or the host does not answer, a notice says so and **Retry** reads them again). The templates work the same way: until the list has been read the editor is dimmed and off, so nothing typed there is lost when it arrives, and it is off again while a **Duplicate** or **Delete** is out. If the list cannot be read, a notice says so and **Retry** (also beside the hint) reads it again. Where the manuscript suggests a title or author, the check icon (**Use this suggestion**) fills it in.
- **Clear credits** empties every project value at once, after asking. The narrator name and the templates in your library stay,
  so the credits show their tokens in brackets again until you fill them in. While the clear is still running, the values and **Use this suggestion** are held. If it is taking too long and you close the
  question, a line beside **Clear credits** says the credits are still being cleared.

The first opening and closing templates appear in the [Script](script.md) reader and as the
credits rows on [Production](production.md#the-credits).

![Settings, Project, Credits: a chapter announcement previewed for Chapter 1](../../images/ui/settings-credits-chapter-announcement.webp)

### Retail sample

**Retail sample** is the stretch of the book you pick for the retailer's sample (from the book's text, so the opening and closing credits are not offered): up to 5 minutes, from
anywhere in the book. Choose the chapter and line it **starts in** and **ends in** (the line numbers the
[Script](script.md) reader shows) and **Save sample**. The panel says where it runs ("Chapter 3: A Caucus-Race and a Long Tale, lines 1 to 3", naming a chapter once) and how long it
is at about 155 words a minute; a range longer than 5 minutes is refused with a message that gives its length, and the sample
you had is kept. **Clear sample** removes it. The sample is a marker in the Script page's reader only: it adds
no time to the estimate, since it is read again from the finished chapter. It is kept with the project, so
replacing the manuscript keeps it; if its lines are gone, the panel says so and you pick it again.

![Settings, Credits, the retail sample on Chapter 3, lines 1 to 3](../../images/ui/settings-credits-retail-sample.webp)

## Appearance & keys

- **Theme** sets **Match my system**, **Light** or **Dark**. The **Dark theme** / **Light theme** item at the foot of the sidebar switches it too. It is kept in this window, so the page calls it **This computer**.
- **Motion** is **Follow Windows** or **Reduce**. **Reduce** stops the app's slides, fades and highlights: menus, drawers and messages appear at once (a message's thin time-left bar then steps down once a second instead of sliding), and the Booth's cursor jumps from line to line. **Follow Windows** does that only when Windows' **Animation effects** setting is off. Like Theme, it is kept in this window.
- **Waveform arrow step** (under **Editing**) is how far an arrow at either end of the [Editing](editing.md) waveform moves it, from 15 to 30 seconds (20 until you change it). A click moves one step; holding scrolls at that many seconds a second. It is kept in this window, as Theme and Motion are.
- **Reader font**, **Reader text size**, **Line spacing** and **Column width** set how the [Script](script.md) reader draws the text, one row each, with a quote drawn in all four under **Column width**. These are the Script's own text settings, so a change here shows there and the other way round. The Booth uses the font and column width chosen here, and keeps its own text size: **Booth text size** (24 to 72 px in steps of 4, 40 until you change it) sets it, and the Booth's **Text settings** and its larger and smaller text keys change the same size. It is kept in this window, as the reader text is.
- **Story Bible order** (under **Look**) is which entries the [Story Bible](story-bible.md) lists first: **Name, A to Z** (until you change it), **Name, Z to A**, **Kind**, **Book order**, **Most mentioned**, and the reverse of each. The list's column headers and **Sort** menu keep the same order, so a change in either shows in the other, and a choice here replaces any header clicks that broke ties. It is kept in this window, as the Booth text size is.
- **Editing playback** (under **Listening**) is the sound the [Editing](editing.md) page plays: the speed (0.75× to 2×, the pitch kept), the volume, the **Silence playback** switch, and the output it plays on. They are the same choices as the Editing page's **Output** controls beside the transport bar, kept in this window as Theme and Motion are; the Editing page reads them when it opens. A saved output that is not connected stays chosen as "Not connected: <name>", with **Check again**, which says again that it is gone; the sound plays on the system default until it is back. An output the computer gives no name is listed as Output 1, Output 2, and a computer that will not list its outputs offers only the system default and says so in a message when you press **Check again**. With a DAW linked, Editing plays through the DAW and its own level, so these choices are for the sound the app plays itself.
- **Note colour** is the colour that marks reader notes in the text; a project may override it. Press the coloured square to choose with the colour picker, or type six hex digits (`B85C1E`, with or without a `#`) in the box beside it and press Enter or leave the box. The colour is saved then, and the box shows it while it is being saved; text that is not six hex digits stays in the box with a red edge and is not saved (a hint on the box says what it takes), and Escape puts the saved colour back.
- **Zoom** scales the whole window (100% to 200%, the steps the jump menu's zoom commands and **Ctrl+plus**, **Ctrl+minus** and **Ctrl+0** use); it follows those and sets the same level.
- **Shortcuts** lists every command you can run without the mouse, grouped by where it works, with a **Find a shortcut** box; each command's keys and its keyboard icon (**Change the shortcut**) sit at the right of its line, and the list is as long as the card. **Change the shortcut** opens a recorder under the command: press the key or pedal (a USB footswitch that types a key works like a keyboard). When the key is free, **Add** gives the command that key as well, and **Replace all keys** leaves it only that one, naming what goes first. Each of its keys after **now** has its own remove button (removing one moves focus to the next key's; removing the last closes the recorder), **Remove all keys** takes them all, and **Reset to default** puts its first keys back. A key Windows keeps for itself (Alt+F4, say) is refused, and a key the command already has says so. **Tab** moves to those buttons and is never recorded; to record **Enter** or **Space**, press it before you Tab away. Once you Tab or click to another control, keys and pedals do what they normally do until you come back to the recorder. Closing the recorder puts focus back on the keyboard icon. A key another command already uses is named, including a key the shortcut sheet lists but this page does not (Shift+Enter and Shift+Space in the Booth are **Press the focused control**, which cannot be taken, even when another command holds the key too). **Move it here** takes any other such key off every command that has it and keeps this command's own keys; **Replace all keys** also drops those. Before you press either, the line above the buttons names every command that loses a key. The message after a change names each key that moved and any command left with none. A changed command shows **Changed** and its own **Reset**; where another command now holds its default key, **Reset** shows that clash and waits for **Replace**. **Reset all to defaults** undoes every change. Each change saves at once, and its message has **Undo**; the next message, or opening a recorder, takes the last one down.

![Settings - Waveform arrow step under Editing: a slider from 15 to 30 seconds, 20 s by default](../../images/ui/settings-wave-scroll-step.webp)

![Settings - the reader rows: Reader font, Reader text size, Line spacing and Column width, with the preview quote](../../images/ui/settings-reader-text.webp)

![Settings - Booth text size under Look: a slider from 24 to 72 px, 40 px by default](../../images/ui/settings-booth-text-size.webp)

![Settings - Story Bible order under Look: a select of eight orders, Name, A to Z by default](../../images/ui/settings-story-bible-order.webp)

![Settings - Editing playback under Listening: speed, volume, silence and output device](../../images/ui/settings-editing-playback.webp)

![Production in the Dark theme](../../images/ui/theme-dark.webp)

![Settings - Shortcuts: every command by scope, with its key or pedal](../../images/ui/settings-keyboard.webp)

![Settings - Shortcuts recording a new key for Record or stop](../../images/ui/settings-keyboard-recording.webp)

## App & updates

**Check for updates on startup**, **Update channel**, **Tell me when a long task finishes** (a Windows notification when a long job ends while the app is not in front; on by default) and, under Advanced, **Debug logging**, which writes the reasons behind the app's decisions to the run log (turn it on when asked to send a log), and **Activity trace**, which records how the app behaved (the DAW connection, tool runs, crashes it survived) to `logs/trace.jsonl` and never your text, names or file paths. A build run from source has the trace on. The folder button beside Debug logging (**Reveal the log folder in the file manager**) opens the folder the run log is in, so you can attach the log to a bug report. **This version** follows them (see [About and updates](#about-and-updates)).

![Settings - App & updates, Advanced: Debug logging with the Reveal the log folder in the file manager button beside it](../../images/ui/settings-diagnostics.webp)

**First-use tips** (under **Tips**) shows how many [first-time guides](script.md#first-time-guides) you have closed, and the lightbulb icon button (**Show tips again**) forgets them all, so each shows once more. It is the same list for every project on this computer, and the icon is off while none are dismissed, with the reason in its tooltip. If the list cannot be read, the row says so and offers **Retry**.

![Settings - First-use tips under Tips after a tip was dismissed: 1 dismissed, and the Show tips again icon](../../images/ui/settings-first-use-tips.webp)

### Capabilities

The **Capabilities** row (under **Recording tool**) says in one line how much of what the app asks of a recording tool the linked tool does now ("REAPER does 36 of 42 things the app asks of it now."). **See what each tool can do** opens the whole list in a dialog; the **Show what each recording tool can do** icon button at the top of the [audio engine panel](navigation.md#the-audio-engine-panel) opens the same one. Each row is one thing the app can ask a recording tool to do, with a sentence on what it is for and the pages that use it, a **Yes**, **Not yet** or **No** for REAPER, Audacity 3, Audacity 4 and the built-in recorder, and a **Now** column for the linked tool: **Available**, or **Unavailable** with the tool's own reason beside it (REAPER not answering, or something that tool cannot do, such as "Audacity cannot set an audio interface's input gain"). Nothing in it turns a capability on or off: what the linked tool can do is on, all the time. If the list cannot be read, the dialog says so and offers **Retry**; the columns for each tool still show.

![Settings - App & updates, Capabilities: the dialog that lists what each recording tool can do](../../images/ui/settings-capabilities.webp)

### Diagnostics

Below **This version**, the **Diagnostics bundle** section has one row, **File for a bug report**, with two icon buttons. **Preview the
diagnostics bundle** opens a window that lists the files the bundle would hold, what it leaves out and why (plain sidecar
output and the host log are not included), and how many lines the leak check dropped for naming
you or your project. It writes nothing. **Save the diagnostics bundle** asks for a folder, saves one zip there and copies its path;
attach the zip to a GitHub issue yourself, since the app sends nothing. The bundle holds how the app behaved (screens,
tool runs, the DAW connection, failures) and never your text, names or file paths. The **Activity trace** row above records
it to disk; with it off, the bundle holds only what the app kept in memory since it started.

![Settings - the diagnostics bundle preview](../../images/ui/settings-diagnostics-preview.webp)

### About and updates

Under the rows of **App & updates**, the **This version** section has two rows: the version of the app you are running,
and **Updates**, which says what the last check found in one line (the release, its size, whether it is downloaded and
the day the app last looked), and the buttons in one row with **Check now** last. A check that failed shows a
**Check failed** badge there (with a **?** that says why) and a message; press **Check now** to try again; a release notes page or downloaded file
that cannot be opened is told in a message.

![Settings - App & updates with a newer version found](../../images/ui/settings-about-updates.webp)

- **Check for updates on startup** (a row above, on by default): once a day, when the app starts, it asks GitHub which releases exist. That
  request sends nothing about you, your projects or your computer, and it never downloads anything by itself. Switch it off
  if you would rather look yourself with **Check now**. When that check finds a newer version, a message also pops up
  ("Version 0.2.7 is available. See Settings, App & updates.").
- **Update channel** (a row above): *Candidates and stable* (the default; every release so far is a release candidate) or *Stable only*.
- **Download update** asks first, then downloads the new version with a progress bar showing the megabytes received, and
  checks it against the release's checksum. You can cancel while it downloads; the checks and unpacking after it cannot be
  cancelled, and the dialog says so. If the download fails, the dialog says why and offers **Retry** beside **Close**,
  which starts the download again.
- **Install and restart** asks again, then closes the app and starts it again on the new version with the same
  project. It will not install while an import, a Story Bible build, a download, a comparison or a teleprompter session is
  running: finish or stop it and try again. If the new version does not start, the previous one comes back by itself.
- If the app is installed somewhere it is not allowed to change (for example under Program Files) it says so and
  offers **Show the downloaded file**, so you can replace the program yourself. It never asks for administrator rights.
- **Release notes** opens the release page in your browser.

The app runs on Windows only, for now, so updates are for Windows.
Releases are not yet signed, so Windows SmartScreen or your antivirus may ask about a new version the first time.

If the app will not start after an update and the program file is missing from its folder, rename
<!-- brand:identity.executable -->narration-studio<!-- /brand -->.exe.old back to <!-- brand:identity.executable -->narration-studio<!-- /brand -->.exe.

## When something is wrong

- While the settings are read, the pane shows grey blocks under its title and says **Reading your settings…**.
- If the settings file cannot be read, the controls are disabled until the file is read; the app keeps reading it, and a message says **Your settings could not be read** if the next two tries fail too; a **Settings not read** badge (its **?** says why) and a **Retry** button stay beside the search box.
- If a change cannot be saved, a message names the setting and says why; the previous value is still in use.
- If a row cannot read what it shows (how the project records, the delivery profiles, the credits summary, the retail sample, whether a Merriam-Webster key is saved, the credit templates and this project's values, the backups settings, the update status), the row keeps a line saying there is nothing to show, with its own **Retry**, and the app reads again by itself (after about 2 and 10 seconds, then once a minute, and when you come back to the window). A message with no button says so only if the first two of those fail; once that read answers, the keyboard moves to what appeared. If only the saved retail sample cannot be read, the chapter and line choices are still offered. A change the app could not make says first what did not happen ("The retail sample was not saved: …"). A message saying a change was not saved goes once that change saves, or when you discard it.
- If an action in a row is refused (a key not saved or removed, a project file not linked, the dictionary not removed), a message says which did not happen and why. A failed dictionary download keeps **Download failed** with a **?** that says why.
- If saving a change fails (a setting, an override, a shortcut, the zoom, a backups rule), the app tries once more by itself. If it fails again, it asks: **Retry** saves the same change, **Cancel** leaves what you typed where it is. **Reset to defaults** and moving a removed model's uses try every row first and then ask once, naming the rows that were not saved; **Retry** saves only those.
- A models folder the app cannot use shows a message and a **Folder problem** badge beside **Change location…**; a problem with the delivery profiles (custom ones that could not be read, a chosen one that is gone, old limits that could not be moved) shows **Profile problem** beside **Default profile for new projects**, or under it in a narrow window. The **?** beside each says what is wrong.
- If the list of downloads cannot be read, the app keeps reading it and a message says so if it still cannot; your downloads are not touched.
- If moving the models folder fails or you cancel it, your models are still in the folder they were in. The dialog says why; choose another folder, or free some space, and try again. If the new folder is on a disk that is later unplugged, the models read as not downloaded until it is back.

## What next

- [Getting started](getting-started.md): the first project from install to the first take, if you came here to set up.
- [Booth](booth.md): record with the recorder and microphone you chose.
- [Using the app](README.md): every page of the guide, and where each reader starts.

---

[← Delivery](delivery.md) · [Index](README.md)
