[Using the app](README.md) › Proof

# Proof

Proof gathers what the app's checks found into one list of notes, so you can work through them in one place: the
differences a check heard between the script and the recording (the [recording check](#one-chapter) and the
[comparison](#comparing-the-recording-with-the-script)), the [Story Bible](story-bible.md) entries and pronunciations that
need a look, and the delivery rules your measured files did not meet ([delivery checks](#delivery-checks)). Each note waits
until you mark it **Needs pickup** or **Fix in edit**, **Fine as read** or defer it, and your decision is kept with the project.
Running a check again keeps your decision on a note whose evidence did not change.

The page has three parts: the Proof panel at the top (the chapters, and one chapter's recording), the notes under it, and
the Inspector on the right for the selected note. Hold **Alt** for a moment, or click **Keys** beside the title, to see the keys where they act ([Keys](#keys)).

![Proof - all chapters: the cleared ring, the chapter strip of open notes, the notes queue grouped by chapter and the Inspector on the first note](../../images/ui/proof-default.webp)

Proof is always in the navigation. Until a manuscript is imported it asks you to import one. Until a check has found
something, there is no ring, every chapter in the strip is empty and the Inspector is one line, **A note shows here once a check finds one**.

![Proof - no notes yet](../../images/ui/proof-empty.webp)

While Proof reads its chapters and notes, it keeps its title and shows grey blocks where the chapter strip, the notes and the
Inspector will be, and says **Reading the chapters and notes…**. A link to a chapter the list does not have first shows the same blocks with **Checking this link…** while the chapter list is read once more.

If the page's chapters or notes cannot be read when it opens, Proof keeps its title and says "This page could not be
loaded" with the reason and a **Retry** button, which reads them again. The rest of the app keeps working.

If the chapters, the notes or the open pickups cannot be read again later (after a decision, another sort or a new track
link), the page keeps what it shows and the app reads them again by itself (after about 2 and 10 seconds, then once a minute, and when you come back to the window); if the first two of those fail too, a message with no button says which and why. A Retry
stays until the read works: **Read the notes again** at the end of the **Sources** line above the notes (in the bar over an empty list), and **Read again what could not be
read** beside the title for the chapters and the pickups. Until the pickups are read, the ring stays below 100%.

The first time you open the page, a guide dims it and shows the note you are on, the decision keys and the **Keys** button ([First-time guides](script.md#first-time-guides)).

## Work through a note

This page is a reference to everything Proof shows. Here is one note from finding to decision, as an example; the
sections after it have the detail.

Say the recording check heard "the white rabbit hurries" in Chapter 3, where the script says "the White Rabbit
hurried".

1. **Select the note** in the list, or its pin on the waveform. The Inspector on the right shows what the script says
   and what was heard, with the difference marked: "hurried" struck through on red, "hurries" on green, and the
   paragraph around it under **In the script**.
2. **Listen.** **Hear it** (or Space) plays the spot with 3 seconds either side.
3. **Decide**, with a button or its key:
   - **Needs pickup** (P): you will record the line again. It goes on the [Pickups](pickups.md) list.
   - **Fix in edit** (E): the audio can be fixed in the edit. It stays off the Pickups list.
   - **Fine as read** (W): you heard it and the line stays as it was read.
   - **Defer** (D): decide later.

   Add an optional note in the box first if the reason helps later ("tense changed; author wants past").
   The decision buttons stay at the bottom of the Inspector while you scroll. In a short window, or with large text, where they would fill more than 40% of the window, they scroll with the panel instead, so they never hide a control you tabbed to.

4. **The next note is selected** and a message says what was saved ("00:00:12.400 · Needs pickup") with **Undo**. Ctrl+Z,
   or **Undo the last change** in the jump menu, takes the decision back too.

If the check runs again while you look and the evidence changes, the decision is not saved: Proof shows **Before** and
**Now**, and you decide again after **Use the new evidence** ([A note and your decision](#a-note-and-your-decision)).

## All chapters or one chapter

The chapter stepper beside the title shows **All chapters** or one chapter. On **All chapters** the notes run in book order, chapter by chapter, and **J**/**K** follow that order. While another chapter's notes are read, the list and the decisions wait: no note of the chapter you left is shown or decided, and after a moment the list says "Reading the notes…". If they cannot be read, the list says so with the reason and a **Retry** button. Opening a chapter leaves the page where it is, so the arrows stay under the pointer; moving between notes brings the selected one into view. If neither the selected note nor its panel is on screen, the first press of **P**, **E**, **W** or **D** only brings the note into view; the next press marks it. If a chip or **Find in notes** hides the selected note, the first listed one is selected (none when nothing is listed), and clearing them goes back to it unless you chose or decided a note meanwhile. The selection stays when the note panel holds typed text, the note is being heard, **Undo** has just returned to it, or only **In view** hides it; a decision key on a note that is not listed then selects the first listed one and marks it on the next press. A double click on one of its arrows moves one chapter. A screen reader hears the new chapter's name, or **All chapters**, once after a step. The keyboard stays where its keys were: from the page it stays on the page, so **↑ ↓**, **Space** and the decision keys work at once; from a note's row it goes to the selected note's row of the chapter you are now on (or to the page where that chapter has no notes); a button that is still there keeps it; and when the control that had it has gone, the chapter list's button takes it. **Enter** on a tile under the chapter strip goes to the selected note's row of that chapter. A chapter opened again selects the note you last chose there, if it is still listed. In a very narrow window the bar has a line of its own and a long name is cut, so the arrows do not move. Choose a chapter from it, or step with its
arrows or the Left and Right keys. From All chapters, a step opens the project's last chapter (the first chapter with text until you have chosen one). The list shows how far each chapter is recorded after its name (**45%**, **~30%**
for an estimate from the track's length, **Complete**), the same figure as the [Booth](booth.md#where-you-stopped) (a chapter with a recorded second on its track never reads 0%). The chapter is in the page's address (`/proof?chapter=<id>`), and Esc goes
back to All chapters from any control, once anything that control has open (a tip, a list, a question) is closed; over a half-typed vocabulary term the first press adds it; with a reply or an edit of a note typed it asks first, and a note typed for a decision is kept with its finding. Each change of chapter is a step in the browser's history, so Back returns to the chapter or to All chapters you came from.

Proof opens on the project's last chapter, the one every chapter page shares ([Editing](editing.md), the [Booth](booth.md), [Master & QC](master-and-qc.md), [Pickups](pickups.md)): leave for another page and come back (or restart) and it shows that chapter. The note you chose there is still selected (until you close the app), however you chose it, the keyboard is on the page, so **Space** and the note keys work at once, and the note is brought into view. **Back** instead returns the page exactly as you left it. A project with no chapter chosen yet shows All chapters.

- **All chapters holds.** If you chose All chapters, it opens on All chapters until you close the app, or until another page of the project has you pick or step to a chapter, or follow a link into a chapter page. Picking the chapter that is already kept counts. Merely opening a page, a typed or reloaded address, a Back or a Forward does not, and a link that names only a note is not a choice of All.
- **Your choice of All chapters lasts while the app runs.** A reload or a relaunch opens on the last chapter.
- **Opening a chapter from All chapters is your click.** Clicking a note in All chapters opens that note's chapter and saves it as the last chapter, and so does **Open this chapter in Booth** from All chapters.
- **Back and Forward show the entry as you left it.** A Back onto an All chapters entry shows All chapters and does not rewrite it to the last chapter.
- **The sidebar shows All chapters at `/proof` without choosing it.** Clicking Proof in the sidebar while you are on Proof opens `/proof` as it is: it shows All chapters but does not record that as your choice, so a later visit opens on the last chapter again.
- **A link that names a chapter opens that chapter.** The page itself writes nothing: the click that opened the link made that chapter the project's last one. A chapter in an address you typed or pasted is shown and not remembered.

On the right of the title, a ring and two counters say how far the notes in view have got: **12 of 14 cleared · 13
decided**, for example. A note is cleared once it is marked fine as read; a deferred note, or one waiting for its pickup, is decided
but still open. A pickup on the [Pickups](pickups.md) list that no note stands for (a gap the recording check found, or a
line you added) also keeps the ring from filling while it is open.

### All chapters

Under the title, **Open notes, by chapter** draws one tile per chapter with how many of its notes are open, with **Open** and **Close** tiles
for the opening and closing credits at the ends. Choose a tile to open that chapter; the credits are chapters, so a credits tile opens that credits file in Proof
like any other. In a narrow window the tiles keep their
size and the strip scrolls sideways, with a shadow on the side that has more; **Open** and **Close** keep their words at any width.

### One chapter

A chapter shows its **Recording check** card and its recording:

- The card says whether the chapter's check is current, stale (and what changed since), running or not done yet; how much
  is recorded against the script's estimate (worked out at the same pace as [Production](production.md): the standard rate, or your own once you choose it there); and what the check counted, against the script and in the audio. **Check
  recordings** runs it (with **Stop checking** while it runs). Under **Last check** it says what the last check found and when. While the chapter's check is still being read, the card says **Reading…** and shows no counts. It is off, with the reason, when the chapter has no recording or
  no text, or the DAW is not reachable. A chapter with no measured recording shows no check result, only why (no track
  linked, more than one, the linked track not in the saved project, or no saved project; a Voice folders project says folder
  for track), with **Link track** (**Link folder**) where a link fixes it: it opens the same
  [question](editing.md) Editing and the Booth use, to link a track or have the DAW add one, without leaving Proof. A track REAPER has that
  the saved project does not yet (one just created) is not missing: the card says so and offers **Save in REAPER**, and no link. **Show the findings** lists what the check found, each with the suggested
  decision: **Accept** turns one into a note with that decision, and **Ignore** keeps it out of your notes and is
  remembered. Words that say the script beside them again (a retake or a restart) are listed as **Said twice**, with the
  words said again and **Fix in edit**, not as extra words: they are a second take. **Open in Editing** opens the line on
  [Editing](editing.md#a-line-said-twice), where you hear both reads, delete one, or split the line into two takes when
  it is one take the DAW can split. A paragraph you read again after the last audio is listed the same way, on that
  paragraph, as **Read again after the last audio** with the first and last words; its note names the paragraph and the time, as in "¶ 12 was read again after the last audio, at 00:14:02.000." (a retake that stops half way also says the word it got to), so you can hear it from the note. **Open in Editing** opens the paragraph's takes, where the retake is listed last as [**Retake after the last audio**](editing.md#takes). Once you have used it there, its note reads that the new read is in the old read's place, with **Put the old read back**. If REAPER turns out to be off when you press it, the dialog with **Start REAPER** opens instead of a message.
  A retake of something further back is also listed as a **Said twice** note as soon as the check finishes, so it is not lost if
  you never open the card. **Accept** and **Ignore** on the card decide that note, and a later check that hears the same retake
  keeps your decision.
  Nothing is listed for it when the same words stand twice in the book, when the paragraph was never read in its place,
  or for a retake too short to tell apart. Several retakes read one after another at the end are each listed on their own. A chapter checked before this version needs checking again.

  ![Proof - the recording check's findings: a line said twice listed as Said twice, suggesting Fix in edit, with Open in Editing](../../images/ui/proof-check-findings.webp)

- A kind of finding is the same colour everywhere in the app, here in the card's counts, the findings, the notes' Type
  column and the waveform pins: red when the words are wrong (misread, skipped, extra, repeat, a long silence), amber when
  the recording is in doubt (breath, click, noise, plosive) and blue for a pronunciation. The word on the chip says which.
  A decision keeps its own tone: **Needs pickup** copper, **Fix in edit** blue, **Fine as read** green, **Defer** grey.
- The waveform window draws the chapter's recording with a pin at each note that has a time. Press a pin to select its
  note. It opens on a minute of the chapter; zoom in and out, or drag the window's edges, to see more or less of it. Zooming, with the buttons or by dragging an edge, never selects another note; the buttons also keep a selected note in view. Moving the whole window off the selected note selects the earliest note there. A press on a pin asks first when you have text that is not sent, and moving the window then leaves your note selected. The
  window follows the selected note. A press or drag anywhere on the overview, on the window or beside it, moves the window there and gives it the keyboard. With the window or one of its edges focused, the arrows move it (Shift for a large step), **Page Up** and **Page Down** take a large step, and **Home** and **End** go to the start and the end; every other key, **Space** and the decision keys too, works as anywhere else on the page. The keys at the foot of the page then read **← → Window** (**Edge** on an edge) where they read **Chapter**, and **K J** for **Notes**. While the window is moved off that note, a button after the times shows its time and an
  arrow for which way it lies; press it to bring the window back. A press on a pin scrolls the list to the note, never the page.
  Pins that would lie over each other are one pin with a count; its tooltip names the times and which is selected, and each
  press selects the next note in it. In a window narrower than 1180 px the line above the waveform also names the selected
  note: its time, type and first words.
- When the selected note's spot has more than one take, the take that plays is a see-through band on the waveform, named
  with whether it is kept, and the others are lanes along the bottom of the waveform. One or two other takes show their
  names; with more, the lanes are thinner and a lane's tooltip names it.

A chapter with no recording yet says **No recording for this chapter yet** where the waveform goes.

**Compare with the script**, beside **Check recordings** in the card, opens the **Compare** panel under it for the chapter in
view; press it again to close it. The panel has three tabs, shown one at a time: **Differences** (the comparison of the
recording with the chapter's text: set up, start, watch its progress, cancel, and read what it found), **Preview** (the chapter's
audio against the script) and **Native takes** (the takes the app's own recorder made for the chapter; it says so when there are none). They are the same
panels the [chapter view](#the-chapter-view) draws one under the other, so a comparison you start here is the one that view shows, and the
other way round. **Compare with the script** is off, with the check's reason, when the chapter has no measured recording. Another chapter
opens with the panel closed. Starting a comparison needs a linked project file; the panel says so when there is none
([Comparing the recording with the script](#comparing-the-recording-with-the-script) has the setup and the options).

![Proof - Compare opened under the check card: its three tabs and the comparison's setup](../../images/ui/proof-compare-panel.webp)

![Proof on Chapter 1: the recording check card, the waveform and the chapter's notes](../../images/ui/proof-chapter-linked.webp)

![Proof - a recording check marked out of date: the recording changed since this check](../../images/ui/proof-check-stale.webp)

![Proof - a note whose spot has several takes, the playing take marked on the waveform](../../images/ui/proof-takes.webp)

## The DAW tools menu

When REAPER is not answering, a **REAPER is not connected.** toast says so, and its **Show details** opens the same dialog as on [Production](production.md), where **Link project file…** and **Check again** live.

The wrench icon button at the end of the header opens the same **Structure** menu as [Editing's](editing.md#the-daw-tools-menu): **Prepare chapter render…** and **Create chapter regions…**, for when proofing is done and the chapters are next rendered. When a tool cannot be used it stays in the menu, greyed, with the reason under its name: the DAW is not answering, the DAW has a different project open than the one linked here, the REAPER project has no tracks yet, no chapter is linked to a REAPER track yet (link one on [Production](production.md)), or the project records in Audacity, which has neither regions nor render setup to write. The menu reads the project the first time you open it, so for a moment both entries say **Reading tracks…**; on a later launch of the project it has the tracks of the last read at once, and the entries are live without waiting for REAPER.

![Proof - the DAW tools menu open at the end of the head: the Structure heading over Prepare chapter render and Create chapter regions](../../images/ui/proof-daw-tools.webp)

## The notes

The notes panel lists the notes in view, **Notes · 14** for example, with:

- chips that narrow the list: **All**, **To review**, **Open**, **Pickups** and **Decided**, each with its count;
- **In view**, on one chapter while the waveform window shows only part of it, set apart after the chips because it works
  with any of them. It starts on, so the list keeps to the notes in the window, and a note with no time in its recording
  always stays listed; press it to list the whole chapter;
- the sort: **By time**, **By confidence** (lowest first, so the least certain come up first) or **By severity** (most
  serious first);
- **Check recordings**, over all chapters only (on one chapter the check card has it): the same check, starting with the chapters not checked as of the last save;
- **Find in notes**, which keeps only the notes whose text matches what you type; Esc closes it;
- **Words treated as the same**, the equals button, which opens [the list of those words](#the-same-word-said-your-way);
- **Import proofer sheet** and **Export for proofer** (the sort, Check recordings, Find and these two sit at the right of the
  panel; the sort and Find are left out while there are no notes): the proofer's CSV sheet. Import adds each row as a pickup marker in
  the DAW and, when the DAW has answered, says how many pickups it added, how many were there already and how many rows
  it skipped. Export saves the pickups still open as `pickups-for-proofer.csv` and says how many it wrote; a pickup on the Pickups page with no
  marker in the DAW yet is not in the sheet, and the message says how many are missing and to add them as markers there first. Both need the
  DAW.

Under them, **Sources** names the checks the notes came from, with a count for each, before any chip or search narrows
the list. The table lists Time (hours, minutes, seconds and milliseconds, `00:02:14.600`), Type, Script vs heard, From and Resolution (**To
review**, **Needs pickup**, **Fix in edit**, **Fine as read** or **Defer**) for every note. Script vs heard is the note's headline
sentence with the words in question marked in the note's own colour and form, for example “are” read as “our”; a note whose
spot has more than one take also has a takes badge at the right of that column. A note still to review shows its Resolution
as an outline; a decision is filled. The columns keep their widths in every chapter and filter, and Script vs heard takes
the rest of the row. With All chapters the table groups the notes by chapter, each group a tinted row with the chapter's
open count; with no notes it says **No notes yet**, and in one chapter **No notes for this chapter**. Beside the
Inspector, the notes panel runs down to where the Inspector ends.

![Proof - the To review chip: "Notes · 3 of 4", the note marked fine as read left out](../../images/ui/proof-notes-filtered.webp)

![Proof - find in notes on "rabbit", with the two matching notes](../../images/ui/proof-find.webp)

`Ctrl+F` opens the [jump menu](navigation.md#jump-to-or-run) searching this page, as on every page. Type two or more letters and
the notes whose script or heard text holds them are listed under **Notes**, with the chapter and time of each and the matched
part marked. Choosing one opens **Find in notes** on what you typed, clears the chips so the note shows, and selects it.

![Proof - Ctrl+F then "rabbit": the jump menu lists the matching notes under Notes, the matched word marked](../../images/ui/proof-search.webp)

## A note and your decision

In a window narrower than about 40 rem of table, each note is a block instead of a row: its time, type and resolution on one line, the sentence under them and its source under that, so **Resolution** is never off-screen.

Select a note in the table, or its pin on the waveform, and the Inspector shows it. In a window narrower than 1180 px the
Inspector sits under the notes; clicking a note scrolls the page down to it, and stepping with the arrow keys does not.
Beside the notes, the Inspector stays in view while the page scrolls: the time, type and buttons stay at its top, the
rest scrolls under them, and each new note starts at what the script says.
The Inspector shows:

- its time and its type. The type is a list: if the check named the wrong kind of problem, choose the right one, and your
  choice is kept with the note;
- the arrows to step to the previous or next note on the list (a chip, the search or the In view filter can hide notes; the keys skip them; from a note with no time, which the waveform window cannot place, In view is not counted);
- **Hear it** (Space), which plays the note with 3 s either side (see [Hearing a note](#hearing-a-note)), **Show in** and
  **Add marker in** your DAW, each followed by your DAW's name (see [Going to a note in the DAW](#going-to-a-note-in-the-daw)), on a
  misread of one word for one word the equals button (see [The same word, said your way](#the-same-word-said-your-way)), **Open this
  chapter in Script** and **Open this chapter in Booth**, and **Reopen** once the note is decided. The row stands right under the
  time and type, so **Hear it** is in the same place for every note; what a press did is said in a message that floats over
  the page;
- what the script says and what was heard, on a shaded background (they are quotes, not boxes to type in), with the
  difference marked: a word the reading lacks struck through on red, a word heard instead on green;
- **In the script**: the note's paragraph with its words marked, and the paragraphs before and after it, shorter and greyed,
  so you can see where the note sits without leaving Proof. When the script no longer has that paragraph, it says so;
- for words said twice, **Said twice** with the words said again, and **Open in Editing**, which opens the line's
  [Read twice card](editing.md#a-line-said-twice);
- **Takes at this spot**, when the spot has more than one take: each take is a bordered card with **Play** (from its own recording, without
  the DAW), its length and whether it is active or kept; the kept take's card is tinted green. **Manage takes in Editing** opens the chapter on
  [Editing](editing.md) with the note's words selected and the takes of its line open, where takes are chosen;
- **Trim the gap to 1.2 s**, on a gap note not decided yet (see [Trimming a gap](#trimming-a-gap));
- the decisions, **Needs pickup**, **Fix in edit**, **Fine as read** and **Defer** (keys P, E, W and D) as four equal buttons in two
  columns, each with its key, the decision taken outlined; an optional note with the decision (a box with a placeholder,
  up to 2,000 characters), and the check's confidence, or why it has none. All four work on any note, and the note
  reads as the one you pressed, whatever kind it is: **Fix in edit** on a misread takes it off the re-record list, and
  **Needs pickup** on a repeat puts it on. **Fix in edit** on a gap from the recording check takes its line off Pickups.
  A decision saved by an earlier version did not keep which of the two you pressed: it still reads by its kind, so a
  misread stays a pickup until you press **Fix in edit** again;
- **Notes on this finding**, the conversation about the spot (see [Notes on a finding](#notes-on-a-finding)).

A decision is saved at once and the next note is selected. After a mouse press (a decision, **Reopen**, **Undo**, **Previous** or **Next note**, a chapter from the list) the keyboard goes to the selected note's row, so **Space** plays that note; a press made with the keyboard leaves focus where it is, and from a note row it moves with the selection. When the keyboard is not on a row, a screen reader is told which note is current now ("Next note: misread, 00:00:31.900."), or that it was the last one or that none are left. For a note key that is when the key comes up, so a held key says only the note it stops on. After **Reopen** with the keyboard it goes to **Hear it**. **Previous note** and **Next note** stay in place at the ends, off with the reason. A decision picked in the jump menu, with the mouse or **Enter**, leaves the keyboard on the selected note's row. A decision or **Reopen** that is not saved says why in a message that floats over the page. A message says what was saved, with **Undo** to put the
note back as it was; a note with no time is named by the words it marks, or its type ("White Rabbit · Defer"), and there is one such message at a time, so its **Undo** is for the newest decision. The message floats over the page and moves clear of the decision buttons and every other button, beside the notes or above the buttons when the panel sits under the notes on a narrower window. `F6` moves focus to the message, so its **Undo** is one key away, and after it focus is back on the button you came from. The four decision buttons stay at the bottom of the panel while you scroll the evidence and the takes above them, so a decision is always one click or key away. The decision is also in the app's undo history, so Ctrl+Z, **Undo the last change** in the jump menu and the
[undo history](navigation.md) take it back too, as "Decision “Fine as read” at 00:00:12.400"; from another chapter, the undo opens the note's own chapter and selects the note. This holds after you have left Proof and come back; pressed on another page, the decision is taken back and you stay on that page. **Fine as read** says you heard it and the line stays as it was read: the note is cleared, and it is no longer a pickup. **Reopen** puts a decided note back
to review, and you stay on that note while the list still shows it (with the **Decided** chip on, it leaves the list and another note is selected).

Leaving Proof for Booth, Script or Editing and coming Back opens the note you had selected, with the note you had typed for
it and not yet saved.

A note typed for a decision and not saved is kept only while the app is running, so closing the window or switching project first
asks, once for all of them: “Your note on 1 finding was not saved. Discard it before leaving?” **Keep editing** goes to the first
such note and puts you at the end of your text in its box, and **Discard & continue** drops the text and goes on. A reload of the page asks too, with
the browser's own question. Moving inside the app never asks about it.

![Proof - switching project with a note typed for a decision and not saved asks Unsaved changes, with Keep editing and Discard & continue](../../images/ui/proof-decision-note-leave-confirm.webp)

A decision is always made on the evidence you are looking at. If the check ran again after the note was shown and the
evidence changed, the decision is not saved: **The evidence changed** shows what you saw (**Before**) and what the check
hears **Now**, and keeps your note; when the check heard the same words and only their timing or confidence moved, it says
so instead of showing the same words twice. The decision buttons wait until you press **Use the new evidence**; look again
and decide.

![Proof - a decision refused because the evidence changed since the note was shown: before and now, with the typed note kept](../../images/ui/proof-evidence-changed.webp)

Right-click a note in the table, or its pin, for the same actions: **Hear it**, the four decisions (the one that does not fit the note
says why), **Reopen**, **Show in** your DAW, **Add marker in** your DAW, **Trim the gap** on a gap note, and open its chapter in Script or the Booth.

## The same word, said your way

When the check hears one word as another every time, a name you say your own way or a word your accent changes, the equals button
on that note, **Treat these as the same in later checks**, stops the next comparisons flagging it. It shows on a recording
check note where one word was heard as one other word, or as two (a name like Dormouse heard as "door mouse"). The pair is added to the project's word equivalences
(`TranscriptCompare/equivalences.csv`), and a message says **Later checks treat “Dinah” and “Dina” as the same. Notes you already
have stay.** with **Undo**. The note itself keeps whatever you decided about it: mark it **Fine as read** too if this reading is
right. The button is then tinted and named **Stop treating these as the same**, also after you restart the app: press it to flag the
word again. It shows only for words the equivalences file can hold: not for a word with a comma, a # or a space in it (the heard
side may be two words), nor for the same word in another case. A pair the checks would still flag is not added, and the
message says so: a hyphenated name heard as two words, for example. Add only the part that was heard wrong.

![Proof - the equals button, Treat these as the same in later checks, on a one-word misread](../../images/ui/proof-treat-as-same.webp)

To see all of them, open **Words treated as the same**: the equals button above the notes, **Show the list** in
**Settings > Speech to text > Recording check**, or **Words treated as the same** in **Jump to or run…**. Then:

- Add a pair: type the script's word under **Script** and what was heard for it (one word or two) under **Heard as**, then press
  Enter or the plus button.
- Find one: type in **Find a word**, which looks at both columns.
- Remove one: press the trash button on its row. A group of several words written in the file by hand is one row and goes as one.

A removal does not ask first. Its message has **Undo**, and Ctrl+Z and History take an add or a removal back too. A word you
remove is flagged again the next time its chapter is checked; the notes you already have do not change.

![Proof - Words treated as the same, with one pair](../../images/ui/proof-same-words.webp)

## Notes on a finding

Under the decision, **Notes on this finding** keeps a thread of notes on the spot: questions for yourself, or a
proofer's replies. Choose **Proofer replied** to paste in what the proofer wrote, or **My note** for your own, type it
and press **Add note**, which sits beside the box. A screen reader is told it was added. Each note has a line with who wrote it, when (the date and time as
the rest of the app writes them) and the pencil and bin, and the note under it at the full width; edit it with the pencil, or delete it, with **Undo** to
bring it back where it was. The notes are kept with the project beside your decisions, are not a decision themselves,
and stay with the note when a check runs again. A note typed and not yet added, or an edit of one not yet saved, is asked about when you leave Proof, and also when you pick another note or chapter, or step to the next note after a decision, which would replace the note box (**Unsaved changes**, with **Save & continue**, **Discard & continue** and **Keep editing**). **Undo** of a decision asks too when it would return to another note or chapter than the one you are on. The X beside an edit being typed is **Discard edit**: it drops the edit at once, without asking. An edit of a note that you cleared to nothing cannot be saved, so its question reads "Your note edit can't be saved yet. Discard it before leaving?" and offers only **Keep editing** and **Discard & continue**.

![Proof - leaving with a note typed and not added asks Unsaved changes, names the note, and offers Save & continue, Discard & continue and Keep editing](../../images/ui/proof-note-leave-confirm.webp)

![Proof - Notes on this finding: a note of your own and a proofer's reply, with Proofer replied chosen for the next](../../images/ui/proof-note-thread.webp)

## Trimming a gap

A note about a long pause (a gap) that is not decided yet has **Trim the gap to 1.2 s** (on or off as the DAW starts or stops, without reopening the page) in the Inspector and in its
right-click menu. It shortens that one gap the way [Editing](editing.md)'s Clean up does: the extra silence goes to the
muted Cuts track in your DAW as one change, and the note is then decided **Fix in edit**. One message says both, and its **Undo** (your Undo key does the same) takes back the trim and the decision together. It is
off, with the reason, when the DAW cannot cut a range or the gap is already 1.2 s or shorter.

## Hearing a note

**Hear it** plays the note with 3 s of the recording before and after it, so you can judge by ear whether it needs a pickup
or is fine as read. With a DAW that can loop a note (REAPER, Audacity), it loops there, through your DAW's own output, until
you press the button again (it reads **Stop hearing it** while it plays) or select another note. Playing, stopping or recording from
the app while it loops also puts back the time selection, loop points and repeat you had. When the DAW is not
connected, cannot place the note or refuses, the app plays the note's recording itself, once. A message says
where it is playing. When the app plays it in the DAW's place, a message says why; when nothing can play, the app asks **Retry** or **Cancel**, saying why; while you are typing in a box, the question waits until you have pressed nothing for a moment, and it never opens over another question. While the DAW is recording nothing plays, and that message says so; a recording that starts while the app plays stops it at once; a note with no time in its
recording cannot be heard, and the button says why.

![Proof - Hear it on a note: Stop hearing it while it loops in REAPER with 3 s either side, and the note's paragraph in the script with the ones before and after](../../images/ui/proof-hear-it.webp)

## Going to a note in the DAW

**Show in** your DAW selects the note's item there and puts the edit cursor on its spot; a message says where it
went. **Add marker in** your DAW puts one marker on the note's spot, whatever you decided about the note. The marker is
named like the ones a chapter's [comparison
export](#comparing-the-recording-with-the-script) adds, so Export markers does not add it a second time, and if the spot
already has one nothing is added: a message says "A marker is already at 00:03:41.000." It is the one button the Editing flag card and the Pickups panel use too, so its label and its reason when it is off are the same on all three; in the right-click menu the entry is off for the reason the button is. Apart from **Trim the gap**, it is the only control here that changes your project, and one Undo in
the DAW removes it.

With Audacity there are no items: **Show in Audacity** selects the compared track and puts the cursor at the note's time.

### Repairing a click, breath or plosive in REAPER

On a note whose type is **mouth** (a click), **plosive** or **breath**, **Repair in REAPER** (an icon button in the Inspector's row) opens a menu headed **Repair** with **Cleanup tools…**, the dialog that is also in the audio engine panel's REAPER tools. Press **Show in REAPER** first: it selects the note's item, and the repair tools open on the items selected in REAPER. Choosing the type of a note yourself changes whether the button is there. The repair is REAPER's own, and you apply or cancel it there. The entry is off, with the reason under it, when the project records in Audacity, the DAW is not answering or has another project open, or the project has no tracks. Which item is selected, whether Magnolius DeClick is installed and whether REAPER has the Repair Pops/Clicks dialog (REAPER 7.80 or later) are only known when you press **Open**, so the dialog says so there.

![Proof - a click note: Repair in REAPER in the Inspector's row, its menu open on Cleanup tools](../../images/ui/proof-repair-in-reaper.webp)

Each follows what your DAW offers: when it does not offer one, or is not answering, the control is off and its hint says
why. A note found by an older check that did not record its item cannot be placed; run the check again. A note
with no time in its recording has no spot to show, so **Show in** is off too. When
the DAW refuses (the note's item was deleted or trimmed, or the DAW is recording), nothing changes and an error message says
why.

## Keys

| Key                     | Does                                                                      |
| ----------------------- | ------------------------------------------------------------------------- |
| Up and Down, or K and J | Previous and next note                                                    |
| Home and End            | First and last listed note, from a note's row                             |
| Left and Right          | Previous and next chapter (from All chapters, the project's last chapter) |
| Space                   | Hear the selected note, 3 s either side; again to stop                    |
| P, E, W, D              | Needs pickup, Fix in edit, Fine as read, Defer on the selected note       |
| Esc                     | Back to All chapters                                                      |
| Ctrl+F                  | Search this page in the jump menu, the notes included                     |
| Ctrl+Z                  | Undo the last change, a decision included                                 |

Held **Alt** or the **Keys** button shows them where they act (the chapter's beside its arrows, the decisions' on their buttons, and the rest in a row along the foot of the window under the notes, **↑** **↓** and **Space** first), Ctrl+Z as Undo; kept open with **Keys**, they take the first Esc to close. **All shortcuts** (**Shift** **/**) has the whole list, and you can change them in [Settings](settings.md). The notes list moves by your keys too (hold one to walk on), and a pair with one key taken away still shows the other. The decision buttons, the chapter arrows' hints and the jump menu's **Next chapter** and **Previous chapter** rows show your keys too; a command with no key shows none. A key too wide to fit beside a decision button's name is not drawn on it: the button's hint says it.

Choosing between takes is on [Editing](editing.md), not here.

## Delivery checks

When you check rendered files on [Master & QC](master-and-qc.md), each rule a file did not meet, and each value the app
could not measure, becomes a **Delivery check** note here: one per rule per file, found by **Delivery measurement**. It
names the file where other notes name a chapter, and says the rule, the value and how it missed ("RMS −24.1 dBFS, below
the minimum of −23"). A rule's advice (a true peak above ACX's advice, for example) stays on Master & QC.

Pickup (here **Fix in edit**), Fine as read and Defer work as for every other note, and change nothing but your decision: not the
profile and not the measurement. Your decision holds while the same audio is judged against the same rule. After a new
render, or if you change that rule's numbers in a custom profile, the check comes back to review with your note kept.
When a file meets the rule again, its check is no longer in the latest run. Choosing another delivery profile judges the
last measurement again, and the list follows it.

## The chapter view

A chapter's Proof view, at `/proof/:chapterId`, holds what the chapter page had besides its workspace, which the
[Editing](editing.md) page replaced: the recording check's state, the comparison with the manuscript, the Preview
panel, the readiness panel and, with the built-in recorder, the native takes. It has no nav item of its own; open it from a
linked chapter's **Open in Proof** in the [audio engine panel](navigation.md#linking-chapters-to-tracks), or by its address. A
chapter's Proof cell or **Open Proof** in its row's menu on [Production](production.md) opens [Proof](#one-chapter) at that chapter
(`/proof?chapter=`), where **Compare with the script** draws the same panels. Its
notes and its recording check card are on [Proof](#one-chapter); listening to the chapter against its script, its flags, effects and
takes are on [Editing](editing.md).
The view runs the full width of the page, like Proof, with its breadcrumb and title in the same place in every state.
While the chapter is being read, the view shows the breadcrumb, the page title and grey blocks; an address for a chapter the manuscript does not have says so instead. If the chapter or its check cannot be read, the view says "This page could not be loaded" with the reason, **Retry** and **Back to Proof**; Retry shows the grey blocks again while it reads, then the chapter or the reason again.

If the chapter hasn't been checked yet, the title row says **Not checked yet**. **Check recordings** beside it opens
[Check recordings](production.md#checking-a-chapters-recording), the same dialog every page opens, with this chapter ticked. When REAPER's tracks could not be read at all, the line under the check card says **The tracks could not be read** and why, the same sentence Editing and Pickups give, instead of leaving the waveform's place empty. When the tracks are the saved project's, not REAPER's now, a **Saved project** mark in the title row says so (hold the pointer on it for why). A chapter with no linked REAPER track says so in a line
under the title, with **Link track** (**Link folder**), which links one or has the DAW add one there and then. A linked track the
saved project does not have, while REAPER's tracks could not be checked, says **Can't tell** with why there instead of
**Track missing** (see [the audio engine panel](navigation.md#the-audio-engine-panel)).

![Proof chapter view - a linked chapter that hasn't been checked yet](../../images/ui/proof-chapter-never.webp)

Under the heading "Proof · <chapter name>" the header names the check's state (current, or stale if an item changed
since) and **as of last save**: the check reads the DAW project as it was last saved, not whatever is open live in
the DAW right now. **Check recordings** checks it again; when the dialog closes the state is read again.

![Proof chapter view - the recording check's state with Check again, above the compare run](../../images/ui/proof-chapter-default.webp)

**Native takes.** With the built-in recorder, the chapter view has a Native takes panel beside the Recording check card. It lists the chapter's native takes grouped by line, each take's buttons next to its name, and lets you mark one take of a line as its keeper (a click; mark it again or choose another take to undo, and choosing one clears the others on that line). While the project records with the built-in recorder it also offers to assign a take that has no line to one of the chapter's paragraphs. A take already assigned, and its keeper mark, stays visible whichever recorder the project uses now. The panel never edits audio.

## Comparing the recording with the script

**Compare the recording with the script**, on the chapter view and in Proof's Compare panel, transcribes the chapter's recording and
compares it against this chapter's text. The Setup step picks the transcription model, piece length,
and number of transcriptions at once before starting a comparison.

![Proof chapter view - the compare run's setup before starting a comparison](../../images/ui/proof-chapter-compare-setup.webp)

Model, piece length, and transcriptions at once are independent selections — picking a slower, more
accurate model can force other settings to adjust (here, transcriptions at once dropped to 1 because the
Large model doesn't support Auto).

![Proof chapter view - a different model, piece length, and number at once selected](../../images/ui/proof-chapter-compare-setup-alt.webp)

**Jump to or run** (Ctrl+K) has **Open Compare options**, a dialog with this project's defaults for a run: the **piece length** a run starts
with and the colours of the three kinds of marker a comparison exports to REAPER (**misread**, **skipped** and **extra**,
each a colour picker and a box of six hex digits). A colour you type is saved when you press Enter or leave the box, and text
that is not six hex digits stays in the box with a red edge and is not saved; a hint on the box says what it takes. A change is saved at once for this project; a reset button (the undo icon, named **Reset** and the setting) appears on one this project
changes and hands it back to the computer-wide value or the built-in default. Settings, **Compare marker colours** under Speech to text, has the same
colours with a **Global** / **This project** switch, and **Compare piece length** under Speech to text in Settings sets the
computer-wide value. The setup starts on that piece length, or on the longest the chosen model can take when it cannot take it. A stored length that is not one of the choices (30 s, 60 s, 300 s, 600 s) is not used: the setup starts on 60 s and a notice names the stored length as Settings does, "abc (invalid)" for one that is not a whole number. The transcription model is not here: it is the
one default in Settings under Speech to text.

![Proof chapter view - the Compare options dialog opened from Jump to or run](../../images/ui/proof-chapter-options.webp)

Vocabulary hints teach the transcription model unusual names it's likely to mis-hear. The pills box is
the input: type a name and press Enter or a comma to add it, click elsewhere to commit whatever you were
typing, or press Backspace in an empty box to remove the last term added. Pasting a list with
commas or line breaks adds every name in it at once. A name already there in any case is not added twice,
and a term over 64 characters is capped. The sparkle icon inside the box, "Suggest from manuscript",
proposes candidates from the [Story Bible](story-bible.md); accepted hints render as solid pills,
suggested-but-not-yet-accepted candidates as dashed outlines you click to accept. Names you locked or
added by hand are always offered; names the build was unsure about (Needs Review) are not, so review or
lock one to make it suggestible. The message after each click says what happened: no names found (build
the Story Bible or add entries), everything found is already accepted, the suggestions are already shown,
or how many new ones were found. While the saved hints are
being read, and if they cannot be, the box says so and is off, so nothing saved is replaced: no hint can be added,
removed or suggested. The app reads them again by itself, a message with no button says why if they still cannot be read, and **Read the saved hints again** stays in the box
until they are. If they stay unreadable, **Start a new hints list** beside it asks first,
then keeps the old file beside a new, empty one. If the list can be read by then, it is shown and kept instead.

![Proof chapter view - vocabulary hint chips: an accepted term alongside suggested (pending) candidates](../../images/ui/proof-chapter-hint-chips.webp)

**Start comparison** needs a linked REAPER project and a connected REAPER; without either it is off,
with the reason beside it. Once it's running, its progress is real, from the transcription itself,
with **Cancel** to stop it.

When it finishes, a summary reads "N discrepancies in \<chapter>", with how many more are in other chapters.
**Export N markers** adds a take marker in REAPER for each discrepancy not already marked, the same
marker [Add marker in the DAW](#going-to-a-note-in-the-daw) adds for one accepted note, so the two never
mark a spot twice; when it is off, the reason is beside it. While a comparison is being started, or the markers are being exported, the button you pressed spins and a second press does
nothing. **New comparison** starts over. **Review last run**, at the
bottom of the setup beside the take's name, audio items and time, reopens the last completed comparison; Export markers is
off while you review it. The steps across the card's header (Setup, Running, Results) show where the run is; they are not
buttons.

**With Audacity,** the comparison reads the audio track you have selected in Audacity (click its name), exports it whole to a
WAV in the project's <!-- brand:identity.projectFolder -->narration-studio<!-- /brand -->/audacity-session folder (for a long chapter that takes a while), and compares that. The
project must be [linked in Settings](settings.md#daw-integration) and Audacity must be answering. **Export N markers** adds a label for each discrepancy to the
"<!-- brand:identity.audacityLabelTrack -->Narration Studio<!-- /brand -->" label track, named like `[nu:f0-12500] MISREAD: …`, and skips a discrepancy whose label is already there.
Labels have no colour, so the three marker colours in Settings do not apply. Audacity reports no unsaved-changes count, so the
"project may have changed" notice never shows. The label of **Add marker in Audacity** has the finding's words in it, not the
`[nu:…]` identity, so adding it for a spot an export already labelled can put a second label there.

Leaving the chapter view while a run is under way or showing results resets the run.

Below the compare run, the Preview panel suggests up to three five-minute excerpts from the manuscript
— one per chapter — so you don't have to scan the whole book to find a stretch worth listening to or
sharing. Each candidate lists its chapter, paragraph range, estimated length (at the same pace as [Production](production.md)) and word count, alongside
the reasons it was chosen (a mix of narration and dialogue, the Story Bible characters it touches, hard
words, starting and ending on a paragraph boundary); a reason every candidate shares is said once under the table.
A candidate that falls short of the target length even using the whole chapter says so on its own line under it, in
words and an icon rather than colour alone. While the suggestions are computed the panel shows grey rows; with no
manuscript it offers **Open Production** to import one, and a failed read offers **Retry**. Open a candidate
in the manuscript reader, or copy its range and length to paste elsewhere; neither changes anything — a
suggestion is recomputed fresh every time you visit the page, never applied, exported or stored.

**Jump to or run** (Ctrl+K) has **Open Preview options**, which sets how the suggestions are made for this project: the target length, the tolerance around it, the preset (**Sample** or **Spot check**) and how much of each chapter's ending to leave out. A choice is saved at once and a number when you press Enter or leave its box (the range is written under the box, such as "From 60 to 3600 s", and a number outside it becomes the nearest allowed value; an emptied box hands the number back, as its reset button does), and the suggestions are computed again; the reset button on a line (the undo icon) hands that setting back to the computer-wide value or the default.

![Proof chapter view - the Preview panel suggesting three candidate excerpts from the manuscript](../../images/ui/proof-chapter-preview.webp)

Pin a candidate to settle on it: the pin icon on a row keeps that window, shown in its own "Pinned
preview" section below the table with the same evidence, and the pin button on its row turns into
"Unpin". Move its edges by one paragraph at a time with the Start and End + and − controls — extending
or shrinking is disabled, not hidden, once an edge already reaches the chapter's own boundary or the
range is down to one paragraph. There is one pin per book: pinning another candidate replaces it. If the
manuscript text under a pinned paragraph changes since it was pinned or last adjusted, the section says
so in words and an icon, alongside its still-recomputed length and evidence; if a re-import drops the
paragraph entirely, the section names that instead and offers only to clear it. Clearing the pin (the ✕)
removes it; like everything else here, nothing is applied, exported, or ever changes the manuscript,
project, or audio.

Below the Preview panel, **Proofing readiness** shows only while this chapter's own status is Proofing:
its suggestion for Finalized — a badge if the evidence says it's ready, "Not ready" if a pickup is still
open, or "Can't tell yet" with what to check next. Confirm, Dismiss, and Revert work the same way they
do on [Production](production.md#stage-readiness); Why opens the same evidence view, listing what was checked
(pickups from every tracked analyzer, and any delivery check the narrator turned on) — an open pickup's
**Open this note** opens it on [Editing](editing.md), its words selected, and an unmapped chapter
links to the [audio engine panel](navigation.md#the-audio-engine-panel).

Beside the suggestion (under it in a narrow window), **Rendered file** shows which file the delivery checks measure, when you chose it and when it was last measured, on one line, and lets you change
it: **Choose rendered file** (**Change** once one is chosen) opens a file picker and attests the file was made
from the chapter as it is now; **Clear** removes the choice; **Measure** runs the same measurement job [Master & QC](master-and-qc.md)
uses, with its real progress, and needs no second file picker. If the file changes on disk, or the
chapter's recorded audio changes, after you chose it, the section says so ("changed since you chose it")
and every delivery check reads unknown until you choose the file again and measure it — a stale render
never counts as a pass.

![Proof chapter view - the readiness panel's Rendered file section with a render chosen: Change, Clear and Measure](../../images/ui/proof-chapter-render-chosen.webp)

## What next

- [Pickups](pickups.md): every line marked **Needs pickup**, grouped by chapter, and the pickup session that records them.
- [Editing](editing.md): fix in the edit what you marked **Fix in edit**.
- [Master & QC](master-and-qc.md): check the finished files once the notes are cleared.

---

[← Editing](editing.md) · [Index](README.md) · [Pickups →](pickups.md)
