[Using the app](README.md) › Master & QC

# Master & QC

Master & QC is where a book is finished: it checks your rendered chapter files against the delivery
profile of the platform you upload to, rule by rule, says why a file fails, and masters and encodes the
files to spec. [Delivery](delivery.md), beside it in the navigation, builds the platform's package. Out of
the box every project is judged against **ACX (September 2026)**, ACX's audio submission requirements as
the app recorded them. Your files are only read, never changed: mastering, encoding and packaging each write
new files. Master & QC is always in the navigation, under **Finish**, and needs no DAW project. It needs an imported
manuscript: without one the page says **This project has no manuscript yet** and offers to import one.
While the profile and the chapters are being read, the **Delivery package** panel shows grey blocks in place of its checks and its count of failing and not-ready chapters, so a count of zero never appears before anything has been read. If the chapters or the delivery profile cannot be read, the app reads them again by itself, and the page stays as it is until the answer is in.

![Master & QC before anything is checked: the ACX profile pill, Check files…, the built-in mastering chain and the delivery package](../../images/ui/master-empty.webp)

The header of the files panel holds the title, the chapter bar, a pill naming the profile the files are
judged against (**ACX** for the built-in profile, a custom profile by its name) and one icon button,
**Check the files again**. Pressing the pill opens [Delivery](delivery.md), where the profile is chosen and
edited. The run buttons are icon buttons beside it, named by their tooltips (**Master all to spec…**, **Check files…**; the same button is on [Delivery](delivery.md#before-you-build), over the same measurement). The main column holds the files and their checks, **Book consistency**, the
[mastering chain](#the-mastering-chain), [Diagnostics](#diagnostics) and the [report](#exporting-a-report);
the column on the right holds the [delivery package](#the-delivery-package). Building the packages, for one platform or several, is on [Delivery](delivery.md#building-packages-for-several-platforms-at-once); this page keeps the package counts and **Open Delivery**.

## Common tasks

This page is a reference to everything Master & QC shows. To do one thing, start here:

- **Check rendered chapter files against the profile**: [Checking files](#checking-files).
- **Find out why a file fails**: [Why it fails](#why-it-fails).
- **See how far the chapters' levels spread across the book**: [Book consistency](#book-consistency).
- **Set up the mastering chain, then master and encode to spec**: [The mastering chain](#the-mastering-chain) and
  [Mastering to spec](#mastering-to-spec).
- **Build packages for more than one platform**: [Building packages for several platforms at once](delivery.md#building-packages-for-several-platforms-at-once), on the Delivery page; while its **Build N packages** is off, hovering or focusing it says why.
- **Check for clipping, level shifts, room-tone changes and long pauses**: [Diagnostics](#diagnostics).
- **Save the last check and diagnostics to files**, to send to a producer or QA checker: [Exporting a report](#exporting-a-report).

## Checking files

When REAPER is not answering, a **REAPER is not connected.** toast says so, and its **Show details** opens the dialog described on [Production](production.md), with **Link project file…** and **Check again**. Measuring files and reading reports keep working.

Before any file has been measured, a wrench icon button (**DAW tools**) sits beside **Check files…** with the same **Structure** menu as [Editing's](editing.md#the-daw-tools-menu): **Create chapter regions…** and **Prepare chapter render…** are what come before there are rendered files to check. When a tool cannot be used it stays in the menu, greyed, with the reason under its name: the DAW is not answering, the DAW has a different project open than the one linked here, the REAPER project has no tracks yet, no chapter is linked to a REAPER track yet (link one on [Production](production.md)), or the project records in Audacity, which has neither regions nor render setup to write. The menu reads the project the first time you open it, so for a moment both entries say **Reading tracks…**; on a later launch of the project it has the tracks of the last read at once, and the entries are live without waiting for REAPER.

![Master & QC with nothing measured and REAPER not answering: the DAW tools menu beside Check files, both entries off with REAPER's own sentence under each](../../images/ui/master-daw-tools.webp)

Press the **Check files…** icon button and pick one or more rendered chapter files. Only WAV files are measured for now;
a file in another format, or one that cannot be read, is listed with the reason and does not stop the
others. The bar, in the table's card under the button, shows how much of the audio has been read so far,
with the file being measured (its row reads **Measuring**), and **Cancel** stops the check: files already measured keep their results. You can leave the page while it
runs; Master & QC shows the last check when you come back. If the app stops hearing how the check is going,
the page shows an error message, **Can't tell how the measurement is going. The app keeps trying.** with the reason, and keeps
trying every couple of seconds (the message goes when the host answers, and **Read again what could not be read** stays above the table until then); the check itself keeps running. Once files are checked its tooltip reads
**Re-check 3 files** and it checks the same files again (after a new render, say); the **Choose other files…** icon button
picks others. With a project open, a file whose content has not changed since it was last measured is not measured again, also after you
close and reopen the app: the app reads the whole file to make sure it is the same audio, which takes a fraction of the time, and shows the
measurement it kept. A file that changed in any way is measured again.

![A check in progress, with its real progress and Cancel](../../images/ui/master-running.webp)

The chapter stepper (Alt+Up and Alt+Down) reaches the opening and closing credits like any chapter, and stepping scrolls the table to the chapter's file without moving the page; a double click on one of its arrows moves one chapter. **Go to** a chapter from the jump menu (Ctrl+K) shows it here too, without leaving Master & QC, with the keyboard on its row so the arrow keys go on from there. A screen reader hears the new chapter's name once when the bar moves to another chapter. The table is 26 rem tall at most and scrolls inside its card once its rows fill that, under a header that stays put; in a card narrower than 44 rem (a narrow window) each file is a block, its name and **Result** on one line and its measurements, each labelled, under them. The files table has a row per chapter, then one for the opening and closing credits and one for the retail
sample, whether or not each has a file, so it is never empty. A row with no file shows a neutral **Waiting**
pill and says what it waits on in place of its values: **Waiting on 3 pickups · not mastered** when the
chapter has open pickups (the number the Pickups page lists), else **No file measured yet · not mastered**.
What several rows have in common is said once, above the table, not on each row: **Nothing measured yet**
before any check, then lines such as **12 rows marked Waiting: no file measured for them yet · not mastered.** or,
after a check that stopped, **2 rows marked Not measured: the check stopped before these files**. A row
whose reason is its own (its pickups, a file that could not be read) keeps it in the row.
A row with a file shows its **Length**, **RMS**, **Peak**, **Noise floor** and the room
tone at its **Head / tail** in seconds, then its **Text** and its **Result**: **Pass**, **Fail**, **Not judged** (a value the
profile needs could not be measured), or **Waiting** / **Not measured**. **Text** is the share
of the chapter's words the [recording check](production.md) found in its recording ("Text present"), judged by that
check's own thresholds; a figure under them is red with a cross. The measurement itself does not compare the audio with
the text: the figure is the chapter's current check, read back, and Master & QC never runs one. A file is paired with a chapter by its name, a chapter's title as whole words or its number, the longest title
winning ("Chapter 10.wav" is Chapter 10, not Chapter 1). A file that fits no chapter, or two equally well, or whose chapter has no current check (never run, or out of date since the recording changed), says **Not checked**,
never a guess; one whose check could not be read says **Not read**. A red Text figure does not change **Pass** or **Fail**, which come from the profile's rules alone. The table has no Clicks column. A value that misses the
profile's rule is red with a cross; a value the app could not measure (a silent render, or a file too
short) is a dash, never a number, and never counted as met. A file not measured yet, or one that could not
be read, says so in place of its values. If the measurement itself breaks on a file, its row says the
measurement stopped unexpectedly on that file, and the technical error goes to the app's run log, not
the screen. A long reason wraps inside its own columns: the columns stay where they are whatever the rows say.
If the chapters, the delivery profile, the last check, the pickups or the recording checks cannot be read, the app reads them again by itself, after about 2 and 10 seconds, then once a minute, and at once when you come back to the window. If it still cannot, one message with no button says what could not be read and that the app keeps trying; with one thing unread it says why too. A press of a button that reads again and fails says so at once. **Read again what could not be read**, one button for all of them, stays above the table until the read works, and shows that it is busy while it reads. The **Master to spec**, **Mastering chain** and **Diagnostics** cards keep the same kind of button when they cannot be read. Until then the page says **could not be read** or **not read**, not that something is missing: a file whose recording check could not be read shows **Not read** under **Text**, and with the last check unread no file is listed as unmeasured. If your own delivery profiles cannot be read, or the one this project chose is gone, the files are judged by another profile: a message says so, and the profile pill beside the title turns to the warning colour and names the reason on hover. Pressing it still opens Delivery, where you can choose another. With no file asked for, the page opens on the project's last chapter (the one you last chose on Editing, Proof, Master & QC, Pickups or the Booth) when the book still has it, and a link that names a file or a chapter shows it (the click that opened a link naming a chapter made it the project's last chapter; a link that names a file by its path saves no chapter, and the page itself writes nothing). With none kept, the table opens on the first file that fails, else on the first file (with nothing measured nothing is selected and no chapter bar shows), and does not remember that opening pick: only your own pick or step, or the click on a link, makes a chapter the last one; the arrow keys move between files and Enter
selects one. Right-click a row for the same actions as the buttons below it.

![Three files checked against ACX: a 48 kHz render selected with why it fails](../../images/ui/master-measured.webp)

![The Text column: 100%, a red 65% under the recording check's thresholds, and Not checked](../../images/ui/master-text-column.webp)

### Why it fails

Below the table, the selected file shows **Why it fails** (or **Checks** when it passes, **Not mastered**
when it has no measurements): every rule the app measured for it with **Pass** or **Fail**, the value
measured and the profile's limit. A rule the app could not measure has no row here. Under a failed check, one line names the stage
that puts it right and says how:

| The line starts with | For a failed |
| - | - |
| **Mastering** | RMS or peak level ([Mastering to spec](#mastering-to-spec)) |
| **Recording** | noise floor, which mastering does not lower |
| **Editing** | room tone at the head or tail, or a length: split a long chapter, choose another passage for the retail sample |
| **Render** | sample rate or channels: render the file again |

Of the buttons
beside the heading, **Play the quietest 5 s** plays the 5 seconds around the quietest stretch the measurement found, through your DAW
without adding anything to the project, and **Open in** your DAW shows the file in the DAW's own file browser without
importing it. If REAPER turns out to be off when you press one, the dialog with **Start REAPER** opens instead of a message. Both are on while the DAW is linked and answering; while it is not, or with a DAW that cannot do it, they stay
off with the reason on hover. A file with no quiet stretch says so, and a file from an earlier
check asks you to check the files again. Pressing either button twice while the DAW has not answered sends one request. The buttons
follow the DAW as it connects or changes, and when the window regains focus; if the app cannot read what the DAW can do, the buttons stay
off and the page says **Can't tell what your DAW can do right now**, with **Check again**, which is busy while it asks.

Under it, the same file against the profile rule by rule: the result (**Met**, **Not met**, or why it was
not judged), this file's value, and what the platform requires with its source under it: whether that requirement was
**Verified** on the platform's own page, is still **To verify**, or has **Conflicting sources**. Met is
green, Not met is red, To verify and Conflicting sources are amber, and a rule the app does not check is grey, as the same words are on every page. The
rules the app could not judge are listed too. Integrated loudness (LUFS) and the true peak are shown at
the top for information: ACX's page, as recorded, sets no LUFS rule. **Close** hides it until you select
another file.

![One file against ACX, rule by rule](../../images/ui/master-file-rules.webp)

### Book consistency

**Book consistency** draws each measured file's RMS as a tick against the profile's RMS range, with a
failing file's tick in red, and says how far the files spread in dB. The retail sample is left out. With
nothing measured it says **No measured files yet** rather than a zero, and **The last check could not be read** when that is not known.

### The delivery package

**Delivery package** on the right lists the package checks drawn from the profile's rules (chapters as one
file each, every file under the profile's longest length, the channels, sample rate and MP3 format), the files that
fail and how many checks each fails, and how many chapters are not ready (the same count Delivery's **Before you
build** gives: the opening and closing credits files count like a chapter). A retail sample that is measured is checked against the profile's range and named with it, as **Retail sample 4:40 (1 to 5 min)**; a profile that gives only a maximum reads **(up to 5 min)**. A rule the profile lacks or
has turned off has no row. When the chapters, the last check or the last export could not be read, the card says so in place of the count it would give (**Chapters: not read**, **Encoded: not read**). The MP3 format cannot be judged from a WAV render, so that row waits (with "the MP3
format is checked on the MP3 you upload") instead of showing a tick. A check not judged yet has a hollow circle (**○**)
where a tick or a cross will go. **Open Delivery** goes on to build the package; it waits while the profile and the
chapters are still being read. The card stays in view at the top of the right column as you scroll the page; in a
narrower window, where the page is one column, it comes straight after the files and their checks.
On a very wide window the page stays one centred column about 1,500 px wide, the same as Pickups and Delivery.

A link from another page can name a file. If that file is not in the check (or nothing is measured yet), the page
says so in a **Link not found** note with **Show the first file instead**, and a link followed while the page is open
moves the selection to the file it names.

![Master & QC judged by a custom profile based on ACX, named on the profile pill](../../images/ui/master-custom-profile.webp)

## The mastering chain

**Mastering chain** shows the chain the book masters with, as its steps in order: the built-in chain's
**EQ** (a high-pass at 80 Hz), **Limiter** (peaks held 0.5 dB under the platform's peak limit) and **Gain**
(toward the platform's RMS target). It is one chain for the book, the same for every platform, with each
platform's own numbers; a **?** in the panel's header says so. The built-in chain's steps are fixed and cannot be edited. The app does not yet play a file raw and mastered
side by side.

**Master with** chooses the project's chain: **Built-in chain (EQ, limiter, gain)**, **Your DAW's FX chain** (your DAW renders
each chapter's region through the project's own track and master FX) or **Audacity's effect macro** (Audacity applies a macro of
yours). Each export through the last two asks your approval first ([Mastering to spec](#mastering-to-spec)).
The choice moves once the project has saved it. A chain this computer cannot use is off; rest the pointer on it, or move to it with
the keyboard, to read why. While an export starts or runs, the choice is held, and while a choice is being saved, **Master & encode** waits. If the project's saved chain cannot be used, the card says so
and the built-in chain is used until it can.

![The Mastering chain card with Master with: the built-in chain chosen, the DAW's FX chain and Audacity's effect macro beside it](../../images/ui/master-chain-choice.webp)

## Mastering to spec

The **Master to spec** card is always on the page. Before you pick anything it holds **Choose files to master…** and the
**Master before encoding** checkbox; with the checkbox off the button reads **Choose files to encode…**. The button picks
the rendered files to master and encode; the **Master all to spec…** icon beside **Check files…** at the top of the page
does the same. The card then lists a row per file; **Add files…** adds more and **Remove** drops one. Give each its
**Role** in the package (**Chapter**, **Opening credits**, **Closing credits** or **Retail sample**) and
each chapter its **Title** (the other roles take none, shown as a dash), then press **Master & encode**, at the top
of the panel beside **Add files…**: with **Master before encoding** on (the
default; its **?** says the file is brought to the platform's RMS window and peak limit) each file is mastered by the [chain](#the-mastering-chain) to the chosen platform's numbers, then
encoded; turn it off and the button reads **Encode**.

When the project masters with your DAW's FX chain or an Audacity effect macro, **Master & encode** first asks your approval for
this export. For your DAW's FX chain, **Approve this render?** lists first the effects that render runs, as your DAW names them:
a line says how many effects on how many tracks and how many are switched off, then a numbered row per effect in signal order,
each track's top to bottom and then the master's (marked **Master**). A switched-off effect is dimmed and has an **Off** badge.
The **i** beside the count says what your approval covers: each effect's name, whether it is on or offline, its order and its
settings, and each track's mute, solo, volume, pan and routing (its sends and receives) and whether its effects are switched on,
the master's too, and tracks with no effects as well. It also says what is not covered: automation (the app reads each setting's
value as it is now, not an envelope that moves it during the render) and presets, or a file a plug-in has loaded, that the
plug-in does not show as a setting. In a small window, or once you have scrolled past them, the effects can be out of what the dialog shows; a small chip
over the bottom of the dialog's contents then says how many there are and which way (**↓ 2 effects below** when the dialog opens in a
short window, **↑ 2 effects above** once you have scrolled past them, with how many are off), and pressing it
brings the first one into view (at the smallest window sizes, about 320x300, only a strip of it shows, #2998). The chip floats over
whatever is at the bottom of the dialog's contents (it can cover part of the last line there until you press it or scroll) and takes
no room, so the buttons and the lists stay where they are as it comes and goes with scrolling or resizing. Under the effects, each file is listed with the region it renders
from (a chapter's title, **Opening credits** or **Closing credits**).

If the app cannot read the chain from your DAW, or your DAW is not connected, the export is refused before the dialog opens,
with what to do instead. If the app's script in REAPER is older than the app, it can't check those settings, so the export is
refused until you import the script again from the app's REAPER folder. A project with more plug-in settings than the app can
check in one go is refused too, and the message says so. A retail sample has no region, so an export through your DAW's FX chain that includes one is refused
the same way, naming the file: remove it, or untick **Master before encoding** to encode it without mastering. A chapter with
no title is refused too. For Audacity, type the macro's name as Audacity's Macro Manager lists it (letters, digits, spaces,
hyphens and underscores); a name Audacity cannot run is refused in the dialog. With a name
typed, **Cancel**, Escape and the close button ask before they drop it (**Keep editing** or **Discard**).

**Approve and master** starts the export; **Cancel** sends nothing. The approval covers this one export and the chain you were
shown, so the next export asks again. If the chain changes in your DAW after you approve (an effect's setting, a track muted or soloed, a send added or a
volume moved count too), the export stops at the next file,
keeps the files already prepared, and a message names the file; if your DAW stops answering, it stops the same way. Press
**Master & encode** to approve the chain as it is now. If the project's mastering row changed after the dialog opened, the
export is refused with a message saying so. The bar shows the files' progress, **Cancel** stops it, and each row's **Status**
pill says whether it waits, is mastering, is encoding, is ready or failed, with the reason under a failure. Every stage writes a
new file next to the app's own output: your renders are never changed. When it ends, the line under the bar says how many
files were prepared. They are new copies, so the chapter table and [Delivery](delivery.md) still go by the files you checked:
the check icon beside that line (its tooltip reads "Check the prepared files so Delivery counts them") opens the file picker to
check the copies, and a chapter counts as mastered once its file passes.

From the press of **Master & encode** until the export ends, the files, **Add files…** and **Master before encoding**
are locked, and **Cancel** shows it is busy until the app answers. When the export ends, finished, cancelled or failed,
they unlock: each row keeps its **Status** from that run until you remove it, and you can change the files, the roles,
the titles or the checkbox and press **Master & encode** again. If you come back to Master & QC while the app is still
open, the last export's files are listed again with their status. If the app cannot read the export, a message says so and **Read the export again** stays in the card's title until it can. Remove them to dismiss that run. Picking a file that
is already listed adds no row, and a message says so.

![The Master to spec card before any file is picked: Choose files to master… and Master before encoding](../../images/ui/master-to-spec-empty.webp)

![Master all to spec with five files picked and given a role](../../images/ui/master-to-spec-picked.webp)

![Master & encode asking approval to master with the DAW's FX chain, naming the regions it renders](../../images/ui/master-to-spec-approve.webp)

![The approval with a long FX chain scrolled past its first effect: a chip over the list says 23 effects are above, 1 off](../../images/ui/master-to-spec-approve-pointer.webp)

![A cancelled export: each file Cancelled, and the files and Master & encode back to run it again](../../images/ui/master-to-spec-cancelled.webp)

## Diagnostics

**Diagnostics**, below the chain, checks the same kind of files for clipping, level shifts, room-tone
changes and long pauses. Press **Check the 3 measured files** (named for how many you measured) to check
what you just checked, or **Choose files to check…** to pick others. First say what the files are, **Rendered chapters** or **Raw
recordings**: room tone and level mean different things in each, because a render may have been gated or
cleaned on purpose, so a room-tone change in a render is only information. The choice is kept for the project, so it is still **Raw recordings** when you come back from another page. While a check runs, the switch and the two buttons are off, hovering them says **A check is running**, and the switch shows the kind being checked; your choice returns when the check ends. The bar shows the audio read so
far, and **Cancel** keeps what was already checked.

Each file gets a line with its length, how many clip regions and level shifts it has and how much of it is
silence. Pacing and the speaking rate need the transcript's word timing, so a file checked here says **Not
available** with the reason, and no long pause is guessed from silence alone.

A file not checked because the check stopped first says **Not checked**; when several do, the line above the
table says why once.

Under it, each finding gives its time in the file, what it is with its severity (**Warning** or **Info**) and why it was raised, what was measured, the
threshold that raised it, and the file and the kind of source it was measured in. Listen at those times in
REAPER: the section plays nothing, changes nothing and saves nothing, so every finding is a candidate to
listen to, not a verdict. When nothing reaches a threshold, the section says so without calling the file
a pass. **Thresholds**, below it, lists every threshold the check uses, even before you check anything (**The thresholds could not be read** when the diagnostics could not be read). They are
fixed in this version; only the silence cleanup values below can be changed. Each of these cards has a **?** by its buttons that says in a
line what it lists; the rest is here, not on the page.

**Silence cleanup candidates**, below that, lists the silences, breaths and clicks the same check found in
each file, each a candidate to cut. Nothing is cut from here. The values the check used are listed under the
candidates. Their thresholds are set in Settings, under Recording & DAW, in Editing checks; **Open Settings**, at the top of the card, goes there. For this project
only, **Jump to or run** (Ctrl+K) has **Open Silence cleanup options**, a dialog with the hold kept at each side of a
cut silence, the shortest and longest run read as a breath, how far below the speech level a breath sits and how far
above the silence around it a click stands. Each box has its range under it, and a number outside the range becomes the nearest allowed value. A change is saved at once and applies to the next check, not to the
one on screen; **Reset** on a changed setting hands it back to the computer-wide value or the default.

![Master & QC, Diagnostics - the Silence cleanup options dialog opened from Jump to or run](../../images/ui/master-cleanup-options.webp)

![The checked files diagnosed: each file summarised, and each finding with its time, what was measured, the threshold that raised it and the source](../../images/ui/master-diagnostics-findings.webp)

## Exporting a report

The **?** in **Report**'s header says what the files are and where they go. **Export report**, at the foot of **Report** at the bottom of the page under its one option, is off until some files are
measured (the reason is written beside it, and the option is off with it), then writes the last check and the last diagnostics to two files
in your project's <!-- brand:identity.projectFolder -->narration-studio<!-- /brand -->/delivery folder: an HTML page a reviewer can open in any browser without
the app, and a JSON file with the same findings for tools. Each export gets its own name from the time it
was made (`delivery-report-20260923-140000Z.html`), so an earlier report is never overwritten, and nothing
is ever written next to your audio.

The report lists every file you checked, and says for each one whether it was measured and checked, and if
not, why. It names the profile and its version, and lists every rule with what the platform requires, how
the app checked it, how it was verified and how many files met it. Each finding has an ID, its file, its
time in the file, what was measured against which threshold, and its review state. The HTML and the JSON
use the same IDs, and the rules not met in the files table are those same findings: they are on
[Proof](proof.md#delivery-checks) too, so a decision you make there is the report's decision. It is a
measurement, not a distributor's approval.

Files are named only by their file name unless you tick **Include each file's full location** (off, with the reason beside **Export report**, until some files are measured). No audio and
no manuscript text is ever written into the report. Export needs a project open and files measured, and
is refused while a check or diagnostics run is running.

![Export report wrote an HTML and a JSON report into the project's delivery folder, with file names only](../../images/ui/master-report-exported.webp)

## What next

- [Delivery](delivery.md): build the platform's package from the files you mastered here.
- [Pickups](pickups.md): record the lines a failing chapter is waiting on.
- [ACX delivery requirements](../../reference/acx-delivery-requirements.md): what ACX asks for, rule by rule, with its sources.

---

[← Pickups](pickups.md) · [Index](README.md) · [Delivery →](delivery.md)
