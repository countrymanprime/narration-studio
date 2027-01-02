[Using the app](README.md) › Editing

# Editing

Editing is where you hear a chapter against its script and edit it. The chapter's script is the editor: each word
shows how it was heard, each line has its takes under it, and what you select is what you play, delete or put an
effect on. Open it from **Editing** in the sidebar's Edit group, from a linked chapter's **Open in Editing** in the
[audio engine panel](navigation.md#linking-chapters-to-tracks), from a recording check finding's **Open in Editing** on
[Proof](proof.md#one-chapter), or from **Manage takes in Editing** on a note in
[Proof](proof.md#a-note-and-your-decision). Its address is `/editing/<chapter>`; `/editing` opens the project's last chapter (a chapter in an address you typed, pasted or came Back to is shown but is not remembered), the one you last chose on Editing, Proof, Master & QC, Pickups or the Booth ([switching project](navigation.md#the-header) opens it on that project's own remembered chapter), or
the first chapter with text when none is remembered.

With no manuscript imported yet, the page says so and offers **Import manuscript**, which goes to
[Production](production.md#importing-the-manuscript).

The first time you open the page, a guide dims it and shows the words you picked, the play and step buttons and the **Keys** button ([First-time guides](script.md#first-time-guides)).

## The keys

Hold **Alt** for a moment, or click **Keys** in the bar under the script, and each key shows with its name where it acts: a button's key over or under that button (the buttons of selected words all in their toolbar, or all in the bar where the toolbar has no room), the keys that select more words by the line you are on, the keys of that line's takes beside its takes button, and **Esc** with **All shortcuts** at the lower right. Nothing moves, and nothing lies on the line you are on or the one after it; where a label has no room it is left out, and **All shortcuts** (**Shift** **/**) has the whole list. While **Alt** is down, a key you see does what its label says (**←** is the word back, not the app's Back). Let go of **Alt** and they are gone; after a click on **Keys** they stay until **Esc** or **Keys** again. A menu or dialog that opens closes them, and they do not show while the drawer lies over the script.

![Editing - the keys shown: each button's key over it, in the selection toolbar and in the bar](../../images/ui/editing-keys.webp)

## Common tasks

This page is a reference to everything Editing shows. To do one thing, start here:

- **Hear a line against its script**: [select the words](#selecting-words) and play them.
- **Choose between takes of a line**: [Takes](#takes).
- **Fix a line said twice**: [A line said twice](#a-line-said-twice).
- **Cut words and their audio**: [Deleting words and their audio](#deleting-words-and-their-audio).
- **Put an effect on some words**: [Effects on words](#effects-on-words).
- **Find clicks, breaths, plosives, noise and long gaps** in the chapter: [Cleaning up](#cleaning-up).
- **Patch in another narrator's read**: [Replacing words with another narrator's audio](#replacing-words-with-another-narrators-audio).
- **Mark a voice sample for a character**: [Marking a voice sample](#marking-a-voice-sample).
- **When nothing plays or the DAW is not answering**: [When the DAW is not connected](#when-the-daw-is-not-connected)
  and [When the chapter has no audio](#when-the-chapter-has-no-audio).

## The page

The header sits inside the one bordered card that holds the script, so the title, the chapter step (the previous and
next chapter buttons (a double click moves one chapter), Alt+↑ and Alt+↓, and the chapter list), a legend of the marks in the text with how many of each,
the model that heard the words (**Flagged by the small model**, or whichever size it was, written out when the card is wide enough and always in the legend's name and hint), the **Check recordings** icon (off, with its reason, while the chapter has no audio or the DAW cannot check), the timeline strip button (a timeline icon, on a window 1360 px
wide or more) and the button that opens the drawer are all in it. Where the header is too narrow for the whole legend, the kinds with nothing marked are the ones left out.
While the chapters and the chapter's lines are being read, the header stays and the script is drawn as grey blocks; if the chapters cannot be read, the page says "This page could not be loaded" with the reason and **Retry**, and if one chapter cannot be read, the same appears under the header and the chapter stepper. Retry shows the grey blocks again while it reads, then the page or the reason again; after a failure the keyboard is back on **Retry**. When the host's answer is in a shape the app cannot read, the reason is the plain sentence "The app received data it could not read."; the technical text is behind **Details** on the card, with a copy button, and in the host log. A link to a chapter the list does not have shows the title and the same blocks with **Checking this link…** while the chapter list is read once more. Once the lines are read the script is on the page, even if the project's tracks are not: until they have been read the legend reads **Reading tracks…**, no mark says the chapter has no audio, and Play stays off with the same words. A page opened by a link to a place in the chapter (a pickup, a finding, a time) waits for the tracks before it opens there. While the chapter's tracks are still being read (the page paints from the last run's copy first), **Play from here**, **Add FX**, **Mute, keep the audio**, **Replace with another narrator's audio** and **Delete words and audio** are off with **Reading tracks…** as their reason, and the waveform strip says the same, never that there is no audio; when the tracks could not be read they say that instead.

The chapter list starts with **Opening credits** and ends with **Closing credits** (when your credit templates have them): they are chapters like
any other, so you can open them here, from [Production](production.md#the-credits), [Proof](proof.md) or Engine's chapter links. The page opens on the project's last chapter (the one you last chose on Editing, Proof, Master & QC, Pickups or the Booth), or the first
chapter with text when none is remembered (with or without a DAW connected, and whatever **DAW follows your chapter** says). A credits file reads as its template's rendered text, one paragraph, with the tracks and takes it has.

The chapter stepper's list shows how far each chapter is recorded after its name (**45%**, **~30%** for an estimate from the
track's length, **Complete**), the same figure as the [Booth](booth.md#where-you-stopped) (a chapter with a recorded second on its track never reads 0%).
After a step or a choice from the list, the keyboard stays on the arrow or the list button you used, and a screen reader hears the new
chapter's name once (only the last one when you step quickly). While you go through chapters this way, the dialog for a chapter that is
not linked to a track does not open by itself: use the **Not linked to a track** mark in the header.
A chapter list you open while a chapter is being read stays open on the same line when the page arrives. The dialog for
a chapter that is not linked never opens over the list. After you close the list, the mark in the header opens it; if you
closed the list with a press on empty space, the dialog can also open by itself.

The script is one centred column, 64 characters of text a line (the Script and Booth's default measure) with the times at its left, so on a wide
window the text stays one comfortable line length and does not run across the whole card; in a narrow window it takes the card's width.

Words carry what the last [recording check](production.md#checking-a-chapters-recording) heard. Each kind is drawn the
same way on every page of the app, and the legend shows a sample of each beside its count, so the shape tells two red kinds apart
without the colour:

- **Not in the script** (Extra): words heard that the script does not have, in italics on a red tint with a red bar at their left;
- **In the script, not read** (Not read): words of the script nothing was heard for, in muted text inside a dashed red box;
- **Misread**: a word heard differently, with a wavy red underline and what was heard on hover. Its card's **Confidence** is how likely
  it is a real misread: a word heard as one that sounds like it ("MBA" as "NBA") scores low, because the recogniser may have
  misheard a correct read, and a word heard as something unlike it scores high;
- **Low confidence**: a word the recogniser was unsure of, with a thin amber underline.

A flagged word's card can keep it as read: **It is right, accept** for a script word, **Keep this addition** for words that are not in the script. The flag goes, **Undo** brings it back, and it stays gone after you reopen the project. A kept addition is remembered as that word at that place in the recording, so after a new check or take a different word there is flagged again. Words added inside the chapter's spoken title cannot be kept; a message says they were not.

Red means the words are wrong, amber means the recording or the recogniser is in doubt. The same colours mark the matching
spans on the waveform, the kind chip on a word's card, the rows of the drawer's found list and, in a take's line, the words
the take left out (as not read) and added (as extra). A cut word is struck through, and a selected or playing word keeps its own fill;
the mark's underline stays under both.

Each line starts with its time in the chapter (a chapter with nothing heard yet has no times, and its text starts at the
card's edge). Every line that has takes, one with a single take included, has a takes chip under it: how many takes, a bar for each take with
the playing one filled (once you keep a take, the kept one), the name of that take, which stays at every window width, and where the choice stands: **Kept**, **Stacked** (the later reads sit on the
first read's spot), **Duplicate read** (the take reads the line twice) or **To choose** (no take is active in the DAW). **Kept** is the take the DAW plays, the same take Proof marks Kept, so it reads the same after you reopen the project. Tab visits one chip, the one on the
line the cursor is on (the first before there is a cursor), so the script is not forty stops; **T** opens the takes of the
cursor's line (and folds them again on a line with one take), and a click on a chip opens any other. The takes list
lays every take out in the same columns: its name and state, a bar for its length, how much of the script it read as
written, then Play and Keep.

The script also shows what the Story Bible and your marks say about it, read from the [Script page](script.md)'s data. A
quoted stretch starts with a chip naming the speaker, in the character's colour (dashed when the Story Bible only suggests
the speaker, grey with a question mark when it does not know, and grey reading **Narration** where you said the quoted words are not speech); the speaker is changed on the Script page. A word that is
part of a Story Bible name is tinted and underlined in its entry type's colour, a word you marked wears the colour and line
of its mark type, and the notes you left on a line show under it as the mark type's name and the note.

![Editing - Chapter 1 linked to its track: the chapter step and the legend, the script with each line's takes chip and time, the bar and the Keys button](../../images/ui/editing-default.webp)

The bar at the foot plays the chapter in the app, from its recorded audio with each item's trims, so it works with the
DAW closed. It shows the time, and what is selected with its start, end and length. The **Keys** button in it shows [the keys](#the-keys).

**Previous word** and **Next word** move the cursor to the nearest word with audio; at the first or last one a message says there is no earlier or later word with audio. **Play** is off, with its reason in the hint, on a chapter that has no audio to play (no linked track, a track that is gone or empty, or nothing recorded yet). With the cursor on a word that was not recorded, such as the chapter heading, Space says so instead of playing on from the next word. Space on a play of a selection pauses it and keeps the selection; selecting other words while it plays plays them instead. If the DAW stops answering during a play, the bar goes back to **Play** and the DAW dialog says why.

Beside the clock, the **Output** group sets what you hear, not what is recorded. **Silence output** mutes the app's sound; it is not the
**Mute** that silences the selected words in the recording. **Show volume and output device** opens a popover with the speed (0.75× to 2×, with the pitch of the voice kept), the volume and the output device: the system
default, or one of this computer's outputs. A speed other than 1× is also written beside the buttons. The choices apply to the chapter and to a take you play on this page, and are kept for this
computer, not for the project. A saved output that is not connected stays chosen as "Not connected: <name>" ("Could not check: <name>" when the computer would not list its outputs; the state comes first so a long name cut off by a narrow window never hides it), the sound plays on the system default meanwhile, and **Check again** reads the list; opening the page with that output saved and unusable says so once in a message, and nothing else is said until you press **Check again**; an
output the computer gives no name is listed as Output 1, Output 2 in the order the computer gives them, and a computer that will not list its outputs says so in a message when you press **Check again**, and leaves the system default. With REAPER connected and **Set the monitor level** on in [Settings](settings.md), the popover also has REAPER's monitor level,
which sets REAPER's own output when REAPER plays and does not change the app's sound.

![Editing - the Output popover open over the bar: the speed, the volume, the output device and REAPER's monitor level](../../images/ui/editing-output.webp)

The word playing is lit, and the text scrolls to keep it in sight until you scroll by hand; the next play scrolls it
again. When you play the project in the DAW instead, the lit word follows the DAW's play position, as long as the DAW
reports one and the app is not playing its own audio. When the DAW stops, its last word stays lit until you move the
cursor, and the bar reads **Play** again: Space plays from the cursor, not from the lit word.
Editing reads where each word sits in the DAW again after each edit there, and when the DAW opens another project.

A chapter has to be linked to a track (see [Linking chapters to tracks](navigation.md#linking-chapters-to-tracks)) for
its words to carry the times they were heard at. A chapter with no audio to edit shows the script plain, with no word marked
"not read". When the cause is a link (no track linked, or the linked track is not in the saved project), a dialog opens by
itself, once for the chapter. It never opens over another dialog, menu or popover: it waits for that to close, and if the
keyboard is then on a button, the mark in the header is left to open it. The dialog names the chapter, offers the REAPER tracks the app found in a dropdown, with the best match chosen, and
**Link track** links the one you pick, after which the page reads the chapter at once. **Create a new track** has REAPER add a
track named after the chapter and links it instead (the main button when the project has no tracks); REAPER arms the new track at once and disarms every other track, so it is the one armed track and Record has exactly one to record on. In a Voice folders project the dialog lists, above **Create a new folder**, the voices and Extras the folder is made with after its Narrator (the [Booth](booth.md) guide has the list). Save the REAPER project
so the page can read the new track. When the Booth has already read this chapter's tracks, or the app has the tracks it read on its last run, the dialog lists them at once (nothing chosen until its own check answers), reads them again behind the list and says when it last checked; (if **Check again** fails, a message says what was not read and why, and the last tracks stay; if the app's own read fails, it reads again and says so only if that keeps failing) a read the host is slow to answer does not hold the list back. Otherwise **Link track** says on its tooltip that it is still reading them. If you close it with the X, the
**Not linked to a track** mark in the header opens it again (**Not linked to a folder** and **Link folder** in a Voice folders project); for a chapter whose track is no longer in the project the mark reads **Track missing** (**Folder missing** in a Voice folders project), as in the audio engine panel (**Can't tell** or **Checking the tracks…** while REAPER's list cannot be checked), and the dialog's footer says it is waiting for the chapter to be linked to a track that is in the project). When the tracks could not be read at all, the app keeps reading them (a message says so, with why, if that keeps failing), and an **Audio not read** mark in the header opens a dialog with the reason and **Read again**; the script shows without what was heard (a chapter whose alignment already names audio in the project keeps playing it). A **Saved project** mark beside it says the tracks are the project file's as last saved, not REAPER's now (hold the pointer on it for why). The page also reads the chapter again whenever you come back
to its window, so a link made in REAPER or the audio engine panel shows without a reload. The editing check's own panel, opened from the audio engine panel for a chapter with no link, offers the same kind of track picker and refuses a track another chapter holds, naming that chapter. When the track is empty, or with the
built-in recorder (which has no track to link), a **Not recorded** mark in the header opens a dialog that says to record the chapter, with **Read again**.
A chapter
that was never checked has no heard words: the page shows its script plain, with a **Not transcribed yet** note. The
**Check recordings** icon in the page's header, once the chapter has loaded, whether or not it was checked (off, with its reason, while the chapter has no audio), opens [Check recordings](production.md#checking-a-chapters-recording), the one recording
check every page opens, with this chapter ticked: run it again after a new take or a pickup. When the dialog closes the page reads the chapter again (and draws its waveform again), so
what the check found shows without a reload. Opening Editing never starts a check.

A chapter you recorded since its last check may be checked in the background, whatever page is open
([Checking what you recorded](booth.md#checking-what-you-recorded)). While one runs, a **Checking** chip in the
header shows how far it has got; press it for the chapter, the models and how many chapters wait, with **Pause** and
**Cancel**. When it finishes, the
words it heard show the next time you open the chapter.

![Editing - a background check in progress: its header chip opened, with Pause and Cancel](../../images/ui/background-check-running.webp)

## The DAW follows the chapter

Opening a chapter on Editing selects that chapter's track, and the tracks inside it, in the DAW and puts the DAW's cursor where the chapter's audio starts (the start of the project when the chapter has no audio yet). It happens once each time you open a chapter, while the DAW can follow (a DAW that connects later is followed then, and one that drops and returns is not moved again). It changes no mute, solo or arming and starts no playback; a DAW that cannot follow is left alone. When you come back to the app after selecting something else in the DAW, the DAW's selection is put back on the chapter and your cursor stays where it is. Nothing moves if the DAW is already on the chapter or is recording. Opened with no chapter named, Editing opens on the project's last chapter, the one every chapter page shares (it is made by your own pick or step on any of them, never by merely opening a page or an address), so after a restart the DAW goes back to it when it connects; a chapter named in the address always wins, and one the book does not have opens the first chapter. A chapter with no linked track leaves the DAW where it was. To keep the DAW where you put it, turn off **DAW follows your chapter** in [Settings](settings.md) (Recording & DAW).

## The DAW tools menu

When REAPER is not answering, a **REAPER is not connected.** toast says so (nothing is drawn in the header); its dialog has **Link project file…** while no REAPER project file is linked, then **Start REAPER** and **Check again** ([Production](production.md) describes it). A press refused because REAPER is off (Delete, **M**, **F**, **Ctrl+S**, keeping a take) opens that dialog at once, with no message, and closing it puts the keyboard back where it was. Nothing is run again by itself: once REAPER answers, press again. While you are typing or another question is open, the press gets the message only.

The wrench icon button at the right end of the header (its tooltip is **DAW tools**) opens a menu headed **Structure** with **Prepare chapter render…** and **Create chapter regions…**. They are the same two dialogs as in the audio engine panel's REAPER tools: create the chapter regions REAPER renders one file per chapter from, then set up the render. Closing **Prepare chapter render** with an output folder of your own not yet configured asks first (**Keep editing** or **Discard**). When a tool cannot be used it stays in the menu, greyed, with the reason under its name: the DAW is not answering, the DAW has a different project open than the one linked here, the REAPER project has no tracks yet, no chapter is linked to a REAPER track yet (link one on [Production](production.md)), or the project records in Audacity, which has neither regions nor render setup to write. The menu reads the project the first time you open it, so for a moment both entries say **Reading tracks…**; on a later launch of the project it has the tracks of the last read at once, and the entries are live without waiting for REAPER.

![Editing - the DAW tools menu open on a linked chapter: the Structure heading over Prepare chapter render and Create chapter regions](../../images/ui/editing-daw-tools.webp)

![Editing - the DAW tools menu on a project that records in Audacity: both entries off, each saying what Audacity cannot do](../../images/ui/editing-daw-tools-audacity.webp)

## Selecting words

Click a word to place the cursor there. Double-click selects the word and triple-click the whole line it is in. Shift+click another, drag across the text or press Shift+← and Shift+→ to
select a run of words. Hold ← or → (with Shift to select) and the cursor keeps travelling along the text; Up and Down hold
the same way, a phrase at a time. Every other key does its job once, however long you hold it. A toolbar floats over the first line of the selection (under it when the selection starts at the top of the view) with **Play**, **Add FX**, **Voice sample**, **Mute**, **Takes of this
line** (on a line with more than one take) and **Delete**; the bar offers the same actions, with **Delete words and
audio** in full on a wide window. In a narrow window the bar keeps them at the right of the transport and moves what is
selected to a line of its own under it. **Delete**, **Mute** and **Add FX** stay on the bar but are off while the DAW cannot make
the change (it is not answering, or it cannot do that edit); the buttons' hints then say why
and why, the same sentence is in each button's hint, and [the keys](#the-keys) name none for Delete, Mute and Add FX. An edit a slow DAW has taken is waited for, up to about 25 seconds; if the DAW still has not confirmed it, the app says "REAPER took the command but did not confirm it in time, so what it did may not match. Check REAPER." and the edit may still land, so look in the DAW before trying again. The chapter's audio is the waveform docked above the bar, always in view (see [The waveform](#the-waveform)). Right-click a word for its
menu, in groups under headings: the word count over play the selection; **Edit** (**Add FX**, which opens a list beside it,
mute, delete or replace the words, remove an effect); **Mark** (**Mark as**, add a note, mark them for a pickup, **Mark as
voice sample…**); **Takes** (show or keep the line's takes, hide the others, and **Split into takes** on a line whose one
take reads it twice); then copy. A row's key, such as **T** or **H**, is drawn at its right end.

When a key takes the cursor, or the end of a selection, out of sight, the script scrolls just far enough to show it with about a line of room; this goes for the arrows and the keys that step between flagged words. For those two keys the flag's card is shown whole too, and the word with it where both fit; if they do not, the card. Nothing scrolls while the word is in sight, and a click never scrolls. After scrolling away by hand, your next cursor key brings you back. While something plays and the script is following it, the cursor and flag keys leave the script with the voice.

Each chapter keeps the word your cursor was on: coming back from another page, or from the next chapter, opens it there. A link that asks for a place of its own goes to that place, and moving the cursor in a linked DAW still takes the page with it. The DAW is not moved to the kept word until you click it or move the cursor.

With a screen reader, the script is one read-only text box. Each time the cursor stops, the screen reader says the word it is on
(with ", not in the script" for a word that was only said), or "3 words selected, 00:00:23.100 to 00:00:24.050" for a selection, and "Selection cleared"
when Esc lets the selection go. It waits for a quarter of a second without a key before it speaks, so holding ← or → says where the
cursor stopped, not every word it passed. A flagged word says what its card says instead. When a dialog opened from the text closes
(**Add note…**, **Mark as voice sample…**, and the delete, mute and effects dialogs), by Esc, **Cancel** or **Save** (**Cancel** and Esc ask first when a note or label is typed: **Keep editing** or **Discard**), focus is back on the text
and the selection is as you left it. Playback says "Playing" when it starts and "Stopped" when it ends.

The screen reader also says **Not linked to a track** (or what else is wrong with the link) when that mark appears without its
dialog, and **Finished reading the tracks** when the page has read them. After a step to another chapter it is said with the chapter, the
name first: "Chapter 4: …. Not linked to a track."

[The keys](#the-keys) name what **Enter** does where the cursor is: **Open flag card** on a flagged word, and **Keep take** on any other word and once T has opened the line's takes. Enter on a word that is not flagged keeps the take the keys are on, or the line's active take if T has not been pressed.

A flagged word opens its card: what the script says and what was heard, and the choice to keep the word as read, which
clears the mark (with Undo in the message that confirms it). When [Proof](proof.md) has a note on the same words, keeping
them as read marks that note **Fine as read** too, so it is cleared on Proof and leaves [Pickups](pickups.md); the message
says so, and Undo puts the note back as it was. This holds for a note already decided **Needs pickup** too: its line
leaves Pickups.

**Mark for pickup** on a word that Proof has a note about decides that note **Needs pickup**, so the line on Pickups is the
note's own and Pickups can take you back to it; the message says "Added to Pickups, with its note on Proof." A word with no
such note, or one whose note is fixed in the edit (words said and not written), is added to Pickups as a line of its own. A
note you had marked **Fix in edit** on Proof becomes **Needs pickup** the same way, and **Undo** gives Fix in edit back.

The flag card's last button, an icon with the flag, is **Add marker in** your DAW: it puts one marker in the DAW on the note Proof has about the flagged words, the same button, label and gate as on [Proof](proof.md#going-to-a-note-in-the-daw) and [Pickups](pickups.md). A word with no note on Proof has nothing to put a marker on, so the button is off and its hint says so; it is off too, with the DAW's reason, while the DAW cannot add markers.

![Editing - a flagged word's card with its Add marker icon button at the end of the row](../../images/ui/editing-flag-card.webp)

### A line said twice

Words heard that say the script beside them again are a second take, not words outside the script: a retake of the end of a
line ("once more", then the last words again), or a restart (the first words, "sorry", then the line in full). At least three
words of the script must be said again, or a whole line, so a stutter is not one. The recording check finds them, and a take
of its own is checked the same way. Their card says **Read twice** and when the second read starts, and offers:

- **Stack as 2 takes**: splits the take at the pause before the second read, in the DAW. A line that is not one take the DAW
  can split (a chapter recorded in one pass) says so and changes nothing. Where your DAW can take the split back, the message has **Undo**.
- **Hear both reads**: plays the second read with as long again on either side, so both reads are heard.
- **Leave in place**: closes the card.
- **Delete second read…**: asks first, then cuts the second read's words and audio. Only that read goes: a retake of
  another paragraph that you read straight after it stays.

Proof lists the same words as **Said twice** with an **Open in Editing** link, which opens this card.

![Editing - words said again found by the recording check: the Read twice card with Stack as 2 takes, Hear both reads, Leave in place and Delete second read](../../images/ui/editing-read-twice.webp)

![Editing - four words selected: the floating toolbar over them, the bar naming the selection with its times, and the waveform below](../../images/ui/editing-selection.webp)

## The waveform

The page has one waveform, docked above the bar so it is always in view. It shows the chapter's audio and opens on the line the cursor is on;
when the cursor moves to a line that is not on screen, or playback reaches one, the waveform moves to it. Its first row names the take that
plays (or "Recording"), the stretch it shows, a **?** that lists the waveform's gestures when you point at it or Tab to it, and **Zoom out**
and **Zoom in**. Nothing is written under the waveform: a range is the shaded stretch with a handle on each edge, and pointing at it shows its time, length and word count.

Each thin bar is how loud that moment is, drawn from the middle line. The height is in decibels against the chapter's own loud level (the
level 99 in 100 of its sounding moments stay under), over 30 dB: a loud syllable fills the lane, a quiet one is still a clear bar, and a pause
is a hairline. A chapter recorded quietly draws as tall as one that was normalised, the way REAPER's view looks once you normalise, and one
click or plosive does not make the rest small. Each bar is two layers, as in REAPER: a faint bar for the peak (the highest and lowest sample in each 20 ms) and a solid core inside it for the RMS (the average loudness of that 20 ms), on the same scale. The core is always shorter than the peak, and it shows how loud a word is as against how sharp its loudest sample is.
While the chapter plays, the bars already played are in the accent colour and the rest grey, and a swell travels with the playhead, like a
stadium wave: the bars just ahead of it rise, the ones under it stand up to half again their own height and the ones behind settle back, so
the shape of the audio stays the same under it. A long recording the host is still reading shows the grey reading row in place of its waveform, and the page asks again every 15 seconds until it is there. The chapter you asked for last is read before the ones still being read for an earlier ask, and opening another project stops the reads of the one you left. While the waveform is still being read, a low row of grey bars stands in its place with a
swell crossing it from left to right about every second and a half. With **Motion** set to reduce in Settings (or Windows asking for
it), nothing moves.

**Scrolling.** Hold the right button and drag to move the audio along, or use the wheel or two fingers on a trackpad or touch screen. The
arrows at either end move what shows back or forward by one step, 20 seconds unless you change it in
[Settings](settings.md) (**Waveform arrow step**, 15 to 30 seconds). A click moves exactly one step, easing into place,
and never a whole window. Hold an arrow and the waveform scrolls on smoothly at one step a second until you let go; with Motion set to
Reduce, a press jumps and a hold repeats whole steps. The arrow turns off at the start or end of the chapter, and a selected range stays on
its audio while the view moves; there is no scrollbar. With the waveform focused (Tab to it), **←** and **→**
scroll a tenth of what shows, **Shift** or **Page Up** and **Page Down** a whole window, **Home** and **End** go to either end of the
chapter, and **+** and **-** zoom. While the waveform has the keyboard the shown keys read **Scroll** for the arrows. While you scroll, the script marks the lines now on screen in the waveform (a blue bar at their left) and
brings them into view; the cursor stays where it was, and moving it lets the waveform return to its line. Drawing or moving a range keeps
the waveform where you scrolled it. Where the part that shows has no audio to draw (past the end of the recording, say), the waveform keeps its place and says **No audio to draw** inside it: its keys, the wheel and its menu still work, so **Home** takes you back to the start. Positions on the waveform and the timeline strip (the window's span, a range's edges, **Play from**) are written to the millisecond, `hh:mm:ss.fff` ("00:00:05.540"), with a dot before the milliseconds so they are not read as frames.

**The waveform's menu.** A right click without a drag (a long press on a touch screen, or the menu key or **Shift+F10** with the waveform
focused, or one of a range's handles) opens its own menu: **Play from** that moment, **Make a range of the selected words**, **Play the range** and **Clear the range** when there is one, **Put the cursor on**
the word there, **Select this line**, **Zoom in** there, **Zoom out**, **Show the whole line** and **Show the whole recording**.

![Editing - the waveform dragged with the right button to the next line: the script marks the line now on screen and brings it into view](../../images/ui/editing-wave-scrolled.webp)

![Editing - a right click on the waveform: its own menu](../../images/ui/editing-wave-menu.webp)

## Choosing a range on the waveform

The waveform is also a place to choose by time. **Drag** on it with the left button (or one finger) to draw a range with a handle on each edge; the
words it covers are selected in the script (a word is selected when the range lies over at least half of it). Selecting words alone draws no
range: **Make a range of the selected words**, in the waveform's menu and in the jump menu, draws one from the start of the first selected word
that has audio to the end of the last, in place of any range already there, and puts the keyboard on its start handle. It is off, and says why,
with no words selected or none that has audio; in the jump menu also while the waveform is still being read or has no audio to draw. It has no key of its own; you can give it one in **Settings** (pressed while the command is off, it shows the reason as a message). **Escape** clears the range and
the selection; from a handle, the keyboard goes to the waveform. **Drag a handle** to move one edge, or **drag inside the range** to move all of it; a drag stops at the
edge of what is on screen, a range can cross from one line to the next, and it never gets narrower than 50 ms. Hold **Alt** while dragging to snap to the nearest word boundary (the start or
end of any heard word). A tap without a drag puts the cursor on the word under it.

With a handle focused, **←** and **→** move that edge by a hundredth of what is showing (at least 10 ms), **Shift** by ten times
that, and **Alt** to the next word boundary. **↑** and **↓** do as **→** and **←**, **Page Up** and **Page Down** take the large step, and **Home** and **End** take the edge as far as it goes; every other key, **Space** too, works as anywhere else on the page. While a handle has the keyboard, [the keys](#the-keys), held up with **Alt**, read **← → Edge** and **Shift ← → Edge, large step** where they read **Word** and **Select words**. The handles are sliders named "Start of range" and "End of range"; each announces its time, the range, its length
and its words. Letting go of a drag announces the range with its length, then how many words are selected, with their own times where those differ; keys on a handle leave it to the slider to say its value.

**Zoom in** and **Zoom out** step the view from the whole chapter down to one second; **Ctrl+wheel** (or a trackpad pinch) zooms about the
pointer. The view follows the playhead; scrolling it by hand while the chapter plays stops that until playback stops. One second is the
closest view because the host keeps 50 peaks a second, 20 ms each: closer, the picture would only get bigger.

**Delete** and **Add FX** still work on whole words, because the DAW takes a range as its first and last word. When an edge is inside a word, the question before a cut or an effect shows "Sub-word edge, shown as a preview" with
both ranges; the cut or effect goes on the whole words. Making it exact needs a time-based command in the DAW bridge, which is not built.

![Editing - a range drawn on the waveform with an edge inside a word, zoomed in: the two handles, the arrows at its ends, the partly covered word and the sub-word preview](../../images/ui/editing-range.webp)

## Deleting words and their audio

The words of the chapter’s spoken title cannot be deleted, muted, given an effect or replaced here: those buttons are off
for a selection that includes one. Leave them out of the selection, or change them in the DAW.

With no range selected, the buttons of the bar under the script act on the word under the cursor, as their keys do.

**Delete words and audio** (Delete) asks first. The question names the words, where the cut starts and ends (moved to
the nearest zero crossings), the track, and what happens to the gap: close it, so later audio on the track moves up, or
leave room tone of the same length so the timing does not move. You also choose the crossfade at the join, how much audio to keep at each
edge of the cut, and whether the cut audio is kept on a muted track named Cuts. The DAW makes the cut as one undo step; the recording file is not
touched. The message that says what was cut has **Undo** with your Undo key beside it (`Ctrl+Z` unless you changed it), which takes the cut back from wherever you are; `F6` moves focus to the message. **Mute** keeps the audio and silences the words. A word that was only said (in italics, not in the script), such as the first try of a word you said again, is cut the same way, on its own or with the words beside it, with the same choices and the same **Undo**. When you select only some of several such words said in one place, the question warns that where the cut starts or ends is an estimate, so listen to the join. A few added words have no known place in the audio (for example, ones said across the join of two recordings), and words added inside the chapter's spoken title cannot be cut; at the edge of a selection they are left out and the question says so. If another project opens before the DAW has finished a change, the app does not finish recording it and offers no Undo; a message says to check the earlier project in the DAW, where **Edit > Undo** takes the edit back if the DAW made it.

Every question on this page keeps **Cancel** at the bottom left and its action at the bottom right, in view however far the
question scrolls; while more of the question is below them, a shade just above them says so.

![Editing - Delete on four selected words: the question names the words, the cut and what the DAW will do](../../images/ui/editing-delete-dialog.webp)

## Effects on words

**Add FX** (F) lists your FX chains from the DAW; from the bar the list opens upward, over the script. Choose one and the question shows how the item will be split around
the words, where the splits fall, the fades at the joins and what the DAW does: it splits the item at both ends and puts
the chain on the middle piece only. Nothing else moves, and one undo step in the DAW takes it off. The words with an
effect are underlined and end with an effects marker: click it to select the words or remove the effect. The question
also has **A/B**, which plays the words in the DAW without the chain and then with it, and puts the chain back as it was.
A/B compares a chain that is already on the words, so it is off, with the reason beside it, until the chain you picked is
on them; the Effects tab's **Compare** does the same for any effect in the list. The word menu (right-click) has **Add FX**
with your chains in a list beside it, and **Remove** with the chain's name on words that carry an effect. The drawer's
Effects tab lists them.

![Editing - Add FX on four selected words: the DAW's effect chains](../../images/ui/editing-fx-menu.webp)

![Editing - the word menu's Add FX list on four selected words](../../images/ui/editing-word-menu-fx.webp)

The Effects tab shows how much of the chapter effects cover against a cap, 10% unless you change it in the tab's **Cap**
field (a whole percent from 1 to 100, kept for the project). Over the cap the figure is marked **Over the cap**; the question **Add effect** opens then says first what
coverage goes from and to, and its button reads **Add anyway**. Turning a bypassed effect back on over the cap asks first too.
With no words selected, or when the DAW cannot add one to them, **Add effect** and **Choose in REAPER…** are off and their
hints say why. A cap or a favourite that was not saved is a message that says so. A read that fails (the cap, the favourites
or the DAW's list) is tried again by the app, and a message says which if that keeps failing; **Check again** reads the DAW's
list now. While the cap has not been read its field is empty and off, nothing is judged against it, and a
**Retry** button stands beside the coverage; favourites that have not been read have their own under the list.

**FX in REAPER** lists the plug-ins on the project's tracks and its master track as REAPER holds them now: where each one
sits, its name, and whether it is switched on there. It reads REAPER and changes nothing, so a plug-in you add or bypass in
REAPER shows here when you come back to the app or press **Check again**; the list says when REAPER last answered. If REAPER
cannot be read a message says why: a list already read stays, under the time it was read. The **?** beside the heading says how a plug-in gets onto words:
use **Choose in REAPER…** (below), or save it in REAPER as an FX chain, which **Add an effect** then lists.

### Choose any plug-in in REAPER

**Choose in REAPER…**, beside **Add effect** in the Effects tab, puts any plug-in REAPER has on the selected words, chosen
in REAPER's own FX window. Select the words first; they must come from one take of one paragraph, as for Add FX. The app
asks REAPER to split the item at both ends of the words, which is one undo step in REAPER, and REAPER opens its FX window on
the middle piece. For words with no plug-in yet, that is REAPER's **Add FX** browser, with every plug-in you have installed:
pick one there and click **Add**. If the item already had plug-ins, REAPER shows its FX chain window instead: click **Add**
in it. You can add more than one, and set them up there as you would any plug-in in REAPER.

While REAPER's window is open, the Effects tab shows what REAPER has chosen so far and checks every second or two, and when
you come back to the app. Close REAPER's FX window when you are done (the **?** in the panel says so), and the app adds what you chose to the words as an
effect, named after the plug-ins. **Keep it** adds it straight away with the window still open. **Cancel** takes off
anything you chose and joins the item back together, and the app records nothing. **Check again** asks REAPER now. If
REAPER stops answering, the panel says it cannot tell what is chosen and when REAPER last answered, rather than showing an
old answer.

An effect chosen in REAPER works like any other in the Effects tab: Compare, bypass, its settings and **Remove this
effect** act on the plug-ins you chose, not on any the item already had. Undo in the app takes it off and joins the words
back. Removing it can only be undone in REAPER (Edit > Undo), because only REAPER knows the plug-in and its settings.

On a slow connection, Undo of a change made in REAPER waits for REAPER to answer and says it is waiting. If it cannot check, nothing is undone and you can try again. If REAPER took the undo and did not confirm it, the app does not send it again: look in REAPER, and use Edit > Undo there if it is still needed.

![Editing - Choose in REAPER: REAPER's FX window is open for the selected words, and the panel names what is chosen there, with Keep it, Cancel and Check again](../../images/ui/editing-drawer-effects-choose.webp)

![Editing - an FX chain chosen for four words: how the item is split around the words](../../images/ui/editing-fx-dialog.webp)

## Replacing words with another narrator's audio

In a duet, or where a stand-in read a line, you can play another narrator's audio in place of some of your words. Select the
words and choose **Replace with another narrator's audio** on the toolbar, or **Replace with another narrator's audio…** in the
word menu. It needs REAPER linked and answering; with another DAW the action is off and says why.

The first time in a project, the dialog asks for the other narrator's name. You name each one once for the project; their name
is what the script shows on the words their audio replaces. To add a name, type it in **Name another narrator** and press **Add** or Enter. **Add a file of theirs…** opens a file dialog for their recording
(WAV, FLAC, MP3, OGG or AIFF). REAPER puts it on a muted track of its own, named for them, and plays it from where it is: the
file is not copied into the project folder, so keep it where it was. A file that was moved or changed since is marked in the
list, and Replace stays off until you put it back or add it again.

To take a name off the list, a name typed wrong for instance, choose it under **Other narrator** and press the remove button
beside it. A narrator whose audio is in the project stays on the list: the button is off for them, and its tooltip says why.

Under **Their stretch**, drag across their waveform to choose the part of their file that replaces your words, or type **From**
and **To** in seconds. A file that is not a WAV shows a ruler instead of a waveform. The stretch can be 50 ms to 5 minutes long.

The app then measures their stretch and shows its loudness against the project's target (**Loudness another narrator's audio is
set to**, in Settings > Editing, -20 LUFS unless you change it), with the level change that brings it there. You can change the
level, up to 24 dB either way. When their level cannot be measured, for an MP3 without the audio encoder or a stretch too short
or too quiet, the dialog says why and their stretch keeps its own level unless you set one. **Length** compares your words with
their stretch: when they differ, the later audio on the track moves earlier or later by the difference. **Fade at each seam** is
10 ms unless you choose another.

**Replace** moves your audio for those words to the muted Cuts track and plays theirs in its place, in one undo step in REAPER.
Your recording and their file are not changed. Words that are cut, already replaced, or were only said and are not in the script
cannot be replaced, and the toolbar says which. With a name typed or anything changed in the dialog, **Cancel**, Escape and the close
button ask before they drop it (**Keep editing** or **Discard**).

![Editing - Replace with another narrator's audio on four selected words: the other narrator, their file, their stretch, and the loudness and length](../../images/ui/editing-replace-dialog.webp)

After the last replaced word the script shows the other narrator's name. Click it, or reach it with **Tab** and press
**Enter**, for their stretch, the level change and **Put my audio back**. A dashed name says the words changed since their
audio was put there. **Undo** takes a replacement back while it is still REAPER's last action; after that, and after a restart,
**Put my audio back** (on the name, the toolbar or the word menu for the replaced words) puts your audio back where it was.
A replaced stretch is not a take: it does not appear in the line's takes.

![Editing - the other narrator's name after four replaced words, opened: their stretch, the level change and Put my audio back](../../images/ui/editing-replace-mark.webp)

## Marking a voice sample

Select the words where a character's voice came out right and press **V** (or **Voice sample** on the toolbar, or **Mark as
voice sample…** in the word menu). The dialog offers the characters who speak in this chapter first, with the speaker of the
first word chosen, then every other character, then **Narration**. Under the character it counts that character's samples ("3 of
20 samples"); a character with 20 has to lose one first. **Play range** plays the words from the recording. Give the sample a
label and a note if you like ("Furious, to the court", "pitch up, no breaths"), and leave **Make primary** on if this should be
the one that plays first for that character; it is on by default for a character's first sample. **Enter** saves, **Ctrl+Enter**
saves from the note, and **Esc** closes. So with the right character already chosen, marking a sample is **V**, then **Enter**.

![Editing - Voice sample on four selected words: the character, the words with Play range, the label and note, and Save sample](../../images/ui/editing-voice-sample-dialog.webp)

With a label or note typed, **Cancel**, Escape and the close button ask before they drop it (**Keep editing** or **Discard**). Under **Make primary** a short line says where the sample will be kept ("Kept in the project folder", "Kept in the DAW" or "Kept in the project folder and the DAW"), from **Voice sample storage** in the Recording & DAW section of [Settings](settings.md); the **?** beside it says what that means. If Settings cannot be read, the dialog says so and shows the project folder. With a region, saving adds a region named for the character and label to REAPER's project (one undo step in REAPER) and the sample plays whatever lies under it, so save the project in REAPER before expecting it to play; if REAPER cannot add it (it is recording, or not linked) nothing is saved and the dialog says so. If the sample cannot be saved after REAPER added the region, the region is deleted again; if REAPER will not delete it, a notice says the region stays.

Saving copies the raw recording of those words, as it was before editing, with a short margin either side cut at a quiet point,
into <!-- brand:identity.projectFolder -->narration-studio<!-- /brand -->/voice-samples in the project folder. Nothing leaves your computer, and the clip does not change if you
later cut, re-record or move the chapter. A message says "Saved voice sample for" the character, with **Undo** for ten seconds, which removes
the sample again. Marking the same words again for the same character says it is already a sample instead of making a second. If you changed **Voice sample storage** since, that sample gains what it lacked (the region in the DAW, or the clip in the project folder), keeps what it had, and is then kept in both; the message says "is now kept in the project folder and the DAW" and has no **Undo**.

The dialog says why it cannot save, in one sentence, and saves nothing: the words are not in the recording, they run across two
takes ("Choose words inside one take"), the recording changed since the chapter was checked ("Check it again, then mark the
sample"), some of the words are cut ("Restore the cut words or choose words without them"), the clip would be under half a
second or over 30 seconds, the recording is not a WAV file, the audio file is missing, the saved REAPER project cannot be read,
the character has 20 samples, or samples already use the 200 MiB a project may hold. Play, rename and manage a saved sample under
**Voice samples** on the character's entry in the [Story Bible](story-bible.md#voice-samples), and hear them in the
[Booth](booth.md#voice-samples).

### Samples in the script

A small dot after the last word of a marked stretch says it is a voice sample. It is grey for Narration, and a number in it says
how many samples end on that word. **Tab** reaches it in reading order; **Enter**, **Space** or a
click opens what was marked there: the character, the label, the length, the words that were marked and any note, a play button, and **Open in Story
Bible** for a character who has an entry. The play button plays the saved clip, not the recording as it is now, and stops
Editing's own playback while it plays; the same button reads **Stop** and ends it, and **Esc** closes the list. Rename, move and delete
stay in the Story Bible.

![Editing - the dot after a marked stretch, opened: the character, the length and a play button, with Open in Story Bible](../../images/ui/editing-voice-sample-mark.webp)

A dot with a hollow ring says the words changed since the sample was marked; the sample still plays. A dashed ring says the audio
file is missing or changed; it cannot play, and the Story Bible has **Check again** and **Delete**. A sample whose last word is no
longer in the chapter is drawn once above the script as "A voice sample whose words moved". If a recording starts while a
sample plays, it stops and the app says so; nothing plays while the recording lasts. Pressing any play button then, the
bar's **Play** included, says "REAPER is recording, so nothing plays. Stop recording first." at once, and the message goes when the
recording ends.

## Takes

When the takes, or their measurements, cannot be read, the app reads them again by itself, and a message says so if that keeps failing. **T** on a line whose takes are not known says so too: **The takes are still being read.** while they are read, and after a failed read reads them again at once, with the message if that fails too. It says **This line has no takes.** only once they are read and there are none. Click a line's takes chip or its badge (T steps to the next take) to open its takes under it. Escape folds them again and leaves focus on the chip. A take that reads its line twice says so at the top of the takes, with where the second read starts. The suggested take comes first, with
why it is suggested and the steps that would make the comparison surer: **Trim white space**, **Trim breaths** and
**Normalise**, each asking before it changes anything in the DAW. **Trim white space** shortens each pause longer than 1.2 s inside the line to 1.2 s, and **Trim breaths** cuts each breath inside it; both use what **Editing check…** found (the chapter's row menu in Production), and move what they cut to the muted Cuts track. With none listed for the chapter, the button is off and says so. You can trim one line after another: the app finds each stretch where the earlier trims moved it. Audio that was cut or changed since the check is left alone, with a message. Where your DAW can take a step back, the message after a step has **Undo** (your Undo key does the same), and the figures are measured again. Then each take, with its waveform, what share of the
script it read as written, and its pause, level, noise, clarity and breaths. A take's second line says where it begins, how long it lasts and what the DAW calls it
(a REAPER take, an Audacity clip or a recorder take). A take reads **Kept**, **Active**, **Muted** or, once you hide the others and look at them again, **Hidden**; the first read of a stacked line wears **First read**. Play a take to hear it: with REAPER linked it plays through REAPER, outside the project and without changing it, so you hear its output and level; if REAPER cannot preview it now, the app plays it and a message says why. With the built-in recorder or Audacity the app plays it. Nothing plays while REAPER is recording. A take longer than a minute plays its first minute. While a take plays, its bar fills and its line says where it is, such as **at 0:06 of 0:24**, or **at 0:16 of the first 1:00** when only the first part of a long take plays. A line with more than one take has **Play every take** above them, which plays them in order, and two pickers with **A then B**, which plays the two you pick. **A then B**'s hint says why it is off, or how far apart in level the two takes are (too far to compare by loudness or noise); takes **Play every take** had to leave out are named in a message. While takes play this way, the button you pressed reads **Stop comparing** and ends it, and so do a take's own Stop, playing another take, playing the script or a voice sample, and Escape on these controls. One thing plays at a time on this page: starting the script, a take, a voice sample or an effect's **Compare** stops whichever of the others is playing. A **Compare** also stops when you close its effect: another effect, another tab or a closed drawer. If a take cannot play, a message says why and offers **Retry**. **Keep take**
(Enter) makes it the one that plays, and **Hide others** (H) hides the other takes from the lanes. Hiding mutes them in your DAW after a question and deletes nothing, and focus moves to **Look at N hidden takes**; where your DAW can take that back, the message has **Undo** (your Undo key does the same). **Show in REAPER** (it names your DAW)
moves the DAW to the line, on a DAW that can move to a place in the project.

Retakes recorded into REAPER's fixed item lanes are listed with the line's other takes, each as **Retake on lane N**, and are chosen the same way. **Keep take**
on one makes that lane the only one playing on its track; a lane plays across the whole track, so the other lanes go silent for every line of that track. Nothing else
changes, and one Undo in REAPER puts the previous lane back. The app never turns lanes on, converts takes to lanes or builds a comp: if the track is not in fixed-lane mode,
or the retake changed since the project was last saved, a message says so and nothing changes. What plays is read from the project as last saved in REAPER.

A paragraph you read again after the chapter's last audio, as the recording check found it, is listed last, as **Retake after the last audio** (with a number when there
are several, in the order they stand in the project). Its line says where it starts. **Open in Editing** from its note brings it into view. Play it, and compare it with the other takes, as any take. It is not kept beside the old read: **Use the new read…** puts it in the old read's place. The app asks first, saying which paragraphs it replaces and how far the later audio moves; the old read goes to the muted Cuts track, nothing is deleted, and one Undo puts both back. The button is off, and says why, when the DAW cannot do it now, when the chapter's voices are on tracks of their own, when the track uses fixed item lanes, and for a retake listed by an earlier version (check the recording again). It is not drawn on the takes timeline, hidden or suggested.

Later, even after a restart, the retake's note in Proof offers **Put the old read back**: the old read returns to its place and the new read goes after the last audio, and the message says where.

![Editing - Normalise from a suggestion's steps: the question says what it will change in the DAW](../../images/ui/editing-suggestion-step.webp)

Stacking a line read again later in the chapter, as a take of the first read, is not offered for now. A stack made earlier has **Un-stack the
takes** under the line's takes: its question names each take and where it returns to, and nothing moves until you confirm. Where your DAW can
take a step back, the message after an un-stack has **Undo** (your Undo key does the same).

![Editing - a line's takes opened under it: the suggested take with the steps that would make it surer and each take's evidence](../../images/ui/editing-takes.webp)

## The drawer

The drawer button (Ctrl+Shift+C) opens the drawer beside the text, or over it on a narrower window. Over the text, the toolbar on selected words and the bar under the script move into the part the drawer leaves free, wrapping onto more rows where they must, and their buttons still work (the keyboard stays with the drawer after a press, so **Space** still plays and pauses; **Esc** on either bar closes it, and so does **Takes of this line**, to show the takes under their line); in a very narrow window, where nothing useful is left free, the drawer covers them until you close it. **Esc** closes it,
from the text once nothing is selected or from the drawer itself, and leaves focus on the button when it was pressed inside the drawer.
The drawer's close button and a press on the dimmed text put focus on that button too. Where the drawer is over the text, it takes
the keyboard as it opens (**Space** still plays and **Enter** keeps the take, there and on the tab that is already chosen) and `Tab`
goes round inside it until you close it. Closing it then (**Esc**, its close button, a press on
the dimmed text, or **S** for the timeline) puts you back where you were when it opened: in the script if a key opened it, on the
button if you pressed the button.

### Cleaning up

**Clean up** lists what was found in the chapter (words not in the script, not read, misread and of low confidence, each
with the kind's sample mark and **Review** to step through them) and, under **In the audio**, the clean-up findings by kind: gaps,
breaths, clicks, plosives and noise. The tab's count adds the words found to the findings that pass the thresholds, and the
Backups tab counts this chapter's backups. When the backups cannot be read, the app reads them again by itself, and the tab has no count and says so, with
**Retry**, never that there are none.
The kinds sit in three equal columns; under them, the chosen kind's heading says how many are left to fix, then its
findings. Two items that share an item ID (a track copied in from another project) still get findings of their own, each on its own recording. The app tells the two apart by their order in the project, so if you delete or reorder one, check the decisions on the other. Pick a strength, **Preview** to hear the first three findings with two seconds either side, and apply the change to
the findings you selected. What you applied is marked **Fixed** and is no longer ticked, so a second press cannot treat the same sound again; Undo brings it back. For breaths, plosives, noise and clicks you can also tick a **Fixed** row yourself to treat it again (after an undo made in your DAW, which the app cannot see), and the app remembers what is Fixed only until you close it. After a gap apply the message has **Undo**, which takes the trims back in your DAW and in the chapter (your Undo key does the same). After breaths, plosives, noise or clicks it has **Undo** too where your DAW can take a step back; elsewhere those are undone with the DAW's own Undo. **Preview** and **Apply** stay at the foot of the drawer while the settings above them scroll. A gap reads **Fixed** once the chapter's cuts hold its trim (from here or from **Trim the gap**
on Proof), so a gap is never trimmed twice. A finding decided **Needs pickup** or **Fix in edit** on Proof is still to be fixed, so it stays in the list. A clean-up action
the DAW cannot do is off, with the DAW's reason in **Apply**'s hint. If the findings cannot be read, the app reads them again by itself
(a message says why if that keeps failing) and the tab says so with **Retry**, never an empty list.

![Editing - the drawer on Clean up: what was found in the chapter and the findings by kind](../../images/ui/editing-drawer-cleanup.webp)

Under the findings, **Match levels…** brings the items on this chapter's linked track onto one level. It is the same action as in the editing check on [Production](production.md): it first lists how many items differ from -20 dBFS RMS by more than 2 dB, and **Match** then sets each item's volume in REAPER so it comes to the level, in one undo step. It replaces a volume you set on those items by hand, counts the take's own volume, and matching again changes nothing. REAPER must be answering even to list them, since the volumes are read from it. Take envelopes and FX are not counted. An item changed in REAPER since the project was saved (or with another take active) is left alone, and the app says to save the project; an item turned all the way down is left as it is, and the app says that too. A toast says how many items it matched, with **Undo** where your DAW can take a step back; when every item is already within 2 dB of the target it says so and changes nothing, and when the items moved on in REAPER since the preview it says that nothing was changed and to match again. It is off, with the DAW's reason under the button, while REAPER is not answering or the DAW cannot change an item's gain. If the levels cannot be listed, the app tries once more by itself and then asks in a dialog, **Retry** or **Cancel**; the editing check's **Analysis source** and **Check editing** ask the same way when they fail.

![Editing - the drawer on Clean up scrolled to Match levels, under the findings](../../images/ui/editing-drawer-cleanup-levels.webp)

For clicks, breaths and plosives, **Repair in REAPER** (an icon button after **Apply**) opens a menu headed **Repair** with **Cleanup tools…**, the dialog that is also in the audio engine panel's REAPER tools. It opens REAPER's own Repair Pops/Clicks or Magnolius DeClick on the items selected in REAPER. **Apply** repairs in the app; these open REAPER's own tool, and you apply or cancel the repair there, where one Undo takes it back. The entry is off, with the reason under it, when the project records in Audacity, the DAW is not answering or has another project open, or the project has no tracks. Which item is selected, whether Magnolius DeClick is installed and whether REAPER has the Repair Pops/Clicks dialog (REAPER 7.80 or later) are only known when you press **Open**, so the dialog says so there.

![Editing - Clicks chosen in Clean up: Repair in REAPER beside Apply, its menu open on Cleanup tools](../../images/ui/editing-drawer-cleanup-repair.webp)

### Effects, Backups and Timeline

**Effects** lists the effects on words in this chapter and adds one. Under **Add an effect** the DAW's own chains and plug-ins are listed under their source, each name with a **Favourite** button at its right. A favourite is listed first here, in the Add FX menu and in the question that asks before an effect goes on; the buttons edit the global list, the same one as **Favourite effects** under Recording & DAW in [Settings](settings.md), which can also set it for one project. A name with a comma in it cannot be a favourite. Pick an effect in the list to see it under the list; with words selected in the text, the effect on them is the one shown, and its row is marked. Its header has **Previous effect** and **Next effect** (off at the first and last), and **Show in REAPER** (or your DAW's name), beside **Preview** and **Compare**, moves the DAW to the effect's first word, or says why it cannot. **Backups** shows only with a DAW that keeps
backups of its project; with one that edits the audio itself, the app backs the words up before each delete, effect or
stack, and refuses the edit if the backup fails. The Backups tab is also where this project's backup settings can be changed (the window either side of an edit, and **Keep backups for (days)**; Audacity keeps backups whenever it answers). It is a shortcut to the same settings as the Audacity backups under Recording & DAW in [Settings](settings.md), which has the same two values; a change made in the tab is kept for this project only, while Settings keeps a value for every project unless a project has its own. **Timeline** shows the takes of the line the cursor is on, one lane each,
on one time axis (the line's audio is the waveform above the bar). On a window 1360 px wide or more it is a strip under the text, which the header's
timeline button (S) shows and hides; on a narrower window it is a tab of the drawer. Each lane names its take with
the take's state (**Active** or **Muted**) under the name.

![Editing - the Clean up and effects panel on Effects: no effects yet, and Add effect waiting for a selection](../../images/ui/editing-drawer-effects.webp)

![Editing - the Effects tab with REAPER not connected: FX in REAPER says it could not be read, with Check again](../../images/ui/editing-drawer-effects-daw-unread.webp)

![Editing - the Effects tab with a DAW that lists its chains: each has a Favourite button, and the favourites are listed first](../../images/ui/editing-drawer-effects-chains.webp)

![Editing - the Effects tab with two effects on words: the inspector with its Previous and Next arrows and Show in REAPER](../../images/ui/editing-drawer-effects-inspector.webp)

![Editing - the Timeline strip under the text: the takes of the line the cursor is on](../../images/ui/editing-drawer-timeline.webp)

## Playing with REAPER

With REAPER linked and open on this book's project, the page and REAPER's transport follow each other (no setting turns this on):

- Clicking a word, or moving the cursor to it, puts REAPER's edit cursor at that word. Moving REAPER's edit cursor puts the page's cursor on the word there.
- **Play** (Space) starts REAPER from the cursor and the app stays silent: the sound comes through REAPER's output and level. The lit word and the waveform follow REAPER's play head, about four times a second. **Stop** stops both.
- Pressing Play or Stop in REAPER lights the word it is on, or stops the page, the same way.
- One sound at a time: playing from a word stops a take that plays under a line (in REAPER, being asked, or in the app), and playing a take stops the script. A held Enter on a take's Play button presses it once, not with every key repeat.
- A word with no place in the project (the audio before a trim, a stretch after a cut, a gap between paragraphs) moves nothing, and REAPER's cursor on such a place moves nothing on the page.

While REAPER can play, the page plays the chapter through REAPER and never through the computer's output, so what you hear has REAPER's FX and level. The same holds for a take under a line and for the Voice sample dialog's **Play range**. If REAPER cannot play now (it is not connected, it has another project open, the switch is off, the word is not in its project, or it refuses), the app plays the same words itself and a message says why, for example "REAPER is not answering. Played in the app instead." While REAPER is recording nothing plays, so the room stays quiet. If a recording starts while the app is playing, the app stops at once and says so; nothing starts while it lasts. The same holds when a slow REAPER says it is recording only after the app has started. Playing from a word, or a take under a line, never waits on a check: it asks REAPER at once. A take that REAPER has not answered after 3 seconds plays in the app, with a message that REAPER did not answer. Playing from a word stops and asks **Retry** or **Cancel**, saying REAPER could not be followed, when REAPER goes quiet for 3 seconds while the page follows it (10 seconds when the page is not yet following it, because a slow REAPER may still start the play). If REAPER answers after the app took over, the app stops REAPER's play so the two do not sound together. The same holds when a newer press is refused, or when its word has no place in REAPER's project: REAPER's older play is stopped before the app plays. While a Play is still waiting for REAPER's answer, a Stop pressed in REAPER at that moment ends the play about half a second after the answer (if the answer takes 3 seconds or more, the page says REAPER stopped answering), and a Play pressed in REAPER within 2 seconds after the app stopped a late answer, or within 10 seconds after a Stop while a Play was still waiting for REAPER, is not followed. After the app has given up a Play that REAPER never answered (REAPER stopped answering), a Play pressed in REAPER is not shown for about 20 seconds. A play that did nothing is asked about, saying why, with **Retry** and **Cancel**; while you are typing in a box, the question waits until you have pressed nothing for a moment, and it never opens over another question. If REAPER stops answering while it plays for the page, playback stops and says so. With the built-in recorder, or Audacity, the app plays the audio itself, with no message.

## When the DAW is not connected

The project file is linked by one action wherever it is offered (the connection dialog's Settings link, the audio engine panel and the Booth): only one file picker is open at a time.

A dialog says the DAW is not connected, in the app's own words: the DAW's reason ("REAPER is not running."), what the host
knows (the project is linked but REAPER has not connected; it connected before and stopped answering; no project file is
linked, so it cannot be started from here), what still works, and when the app last checked. **Start REAPER** runs the
launcher, and **Check again** asks the DAW now. It opens by itself once per lost connection, only after the app has had its time to start REAPER (a second after it stops answering the toast reads "Connecting to REAPER…" for the first ten seconds and "Starting REAPER…" while the app opens it, for up to 90 seconds), so a DAW that connects on its own never shows it; nor does it open while the app is playing, then or when you pause, so **Space** stays the play key; the X closes it, and the toast's **Show details**
opens it again for as long as the toast stays (it is said again when you close the dialog); after that the engine chip in the header is what stays, and it opens the audio engine panel, not this dialog. Every control that waits on the DAW (Delete, Mute, Add FX, Keep take, Clean up, Backups and the rest) follows the DAW's report as it changes: start the DAW with the page open and they turn on with the header, with no reload. A setting that keeps Delete, Mute and Add FX off is said in their hints, never by this dialog. You can still
read, select and play; the actions that change the DAW (delete, mute, effects, keeping a take) wait until it is back.

![Editing - the dialog when the DAW (here Audacity) is not connected, with Start Audacity and Check again](../../images/ui/editing-daw-off.webp)

![Editing - the dialog closed: the header and the page are as they were, with Delete and Add FX off](../../images/ui/editing-daw-off-closed.webp)

## When the chapter has no audio

With no track linked to the chapter there is nothing to edit yet. The legend reads **No audio to edit**, the script shows no
word as not read, and the dialog described above lists the tracks to link.

A chapter linked to a folder of voice tracks (the Voice folders layout) has its audio on the folder's tracks, nested folders included, so the page reads and plays what is on any of them. Only when none of them holds audio does it say the folder has no audio on any of its voice tracks, and to record the chapter onto a voice track inside the folder and save the project.

A chapter whose audio is missing for want of a recording has a mark in the header (**No audio**, **Unsaved audio**, or
**Not recorded** with the built-in recorder); press it for the reason and what to do, in a dialog with **Read again**.
Nothing is drawn over the script.

The page reads the saved project, so a take recorded since the last save is not in it yet. When the chapter has no audio there and the DAW has changes it has not saved, the dialog says so ("has no saved audio, and REAPER has unsaved changes. A recording may be waiting there. Save the project in REAPER, then read again."). It offers **Save in REAPER and read** beside **Read again**. If the linked track is not in the saved project the dialog says that instead ("…’s track is not in the saved project, and REAPER has unsaved changes"), and if REAPER does not say whether it has unsaved changes the dialog says so and asks for a save; it never tells you to record again on a guess.

![Editing, the no-audio dialog for a recording still unsaved in REAPER, with Save in REAPER and read beside Read again](../../images/ui/editing-unsaved-take.webp)

A chapter that has audio can still be behind: a take recorded since the last save is in REAPER and not in what the page read. The header then shows **Unsaved audio**, and its dialog says "REAPER has audio for this chapter that is not saved yet." with the same **Save in REAPER and read** and **Read again**. **Read again** reads without saving; while the take is still unsaved, a message says so. Only new audio counts: a cut, an effect or a move that you have not saved does not bring the mark up.

![Editing - a chapter with a take recorded since the last save: the header's Unsaved audio mark opens a dialog that says so, with Save in REAPER and read beside Read again](../../images/ui/editing-newer-take.webp)

**Save in REAPER and read** saves the project REAPER has open, the one this app is linked to, then reads the chapter again, so the take is there to edit. It only saves when you ask: press the button, or press `Ctrl+S` (`Cmd+S` on macOS) on any page, which runs the same save with the same toast and, on Editing, the same read. The button shows a spinner and ignores presses while REAPER answers. A toast says what was saved, such as "Saved the project in REAPER: 4 tracks and 1 item."

When REAPER cannot save, nothing is written, a toast says why and the button is ready again: REAPER is not answering; REAPER is recording (stop first); the project in REAPER was never saved (a save would open REAPER's file dialog, so save it once in REAPER, then read again); a different project is open in REAPER than the one this app is linked to; REAPER is waiting to record or playing one track while a chapter is soloed (let it start or stop, then save again); or the project file is read-only or missing. The page offers **Save in REAPER and read** only for a DAW that can save from the app, and when the chapter's track has no audio; for a recording REAPER has not saved, it replaces the dialog's sentence about saving, and for any other empty track the dialog still says to record the chapter first. **Read again** reads without saving, as before.

After the save the chapter has its audio, and the page may then say **Not transcribed yet**: that is the recording check, which you run on the chapter as usual.

In that layout the edits that act on a take where it is (splitting a double read into takes, lowering breaths, repairing a click, an effect on a range, a cut that leaves a gap) work on the voice that read the words. Closing a cut, shortening a gap, replacing words, putting them back, stacking takes and unstacking them move the audio after them on every voice of the folder together, in one undo step, and are refused when another voice has audio inside the stretch that would be removed or replaced, or where stacked reads sit.

![Editing with no track linked - the dialog naming the chapter and with its track dropdown, the best match chosen](../../images/ui/editing-unlinked.webp)

![Editing with no track linked, dialog closed - the Not linked to a track mark, and the legend](../../images/ui/editing-unlinked-closed.webp)

## What next

- [Proof](proof.md): every check's notes on the chapter, and your decision on each.
- [Pickups](pickups.md): the lines to record again, when the edit cannot fix them.
- [Master & QC](master-and-qc.md): check the finished files against a delivery profile.

---

[← Booth](booth.md) · [Index](README.md) · [Proof →](proof.md)
