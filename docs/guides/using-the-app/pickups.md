[Using the app](README.md) › Pickups

# Pickups

Pickups lists every line to record again, so you can gather them into one session in the [Booth](booth.md). It sits
under **Review** in the sidebar, after [Proof](proof.md). The page records nothing itself: it has no punch. Each line
opens in the Booth, where you record it. With one chapter chosen, the DAW selects that chapter's track, and the tracks
inside it, and puts its cursor where the chapter's audio starts (turn off **DAW follows your chapter** in
[Settings](settings.md) to leave the DAW alone); with all chapters it moves nothing. This page records nothing, so it quiets no chapter; with REAPER, the [Booth](booth.md#where-the-booth-opens-in-your-daw) does while it records a take the app started, which is where you record a pickup. When you come back to the app after selecting something else in the DAW, the DAW's selection is put back on that chapter (your cursor stays); the app asks only when the window gets focus back and never while the DAW records. The chapter you choose here becomes the project's last chapter, so Editing, Proof, Master & QC and the Booth open on it; the page itself still opens on all chapters, which follows nothing.
While the list is being read, the table shows grey rows shaped like its lines under the page title, **Add a pickup by hand** is off, and the Pickup session panel shows blocks for **Lines** and **Length**, not a count; if it cannot be read, the page says so with **Check again**.

## Record your pickups

This page is a reference to the Pickups list. Here is the usual round, start to finish; the sections after it have the
detail.

1. **Collect the lines.** Mark a note **Needs pickup** on [Proof](proof.md#a-note-and-your-decision), let the recording
   check find gaps, or press **Add a pickup by hand**. Each one appears here, grouped by chapter, with where it came from under its type
   ([Where the lines come from](#where-the-lines-come-from)).
2. **Choose what goes in this session.** Every open line is in it unless you clear its box (or press Space on it). The
   **Pickup session** panel counts the **Lines** and the **Length**, about how many minutes they take to record.
3. **Record them.** **Open N in Booth** opens the Booth on those lines, starting with the first line's chapter. Record
   each one there ([A pickup session](booth.md#a-pickup-session)).
4. **If you work in the DAW instead,** **Add N as markers in** your DAW puts a pickup marker at each line's place, and
   **Copy the pickup script** copies the lines as "chapter · time: line" to paste elsewhere.

## Where the lines come from

The list is built each time the page opens, and again whenever you come back to the window, from four places. The words under a line's type say which:

- **Speech**: a gap the [recording check](proof.md#one-chapter) found in a chapter (a missing passage, extra words, a
  misread), with the check's score, or **no score** and why. Only a chapter whose check is current adds lines; an unread
  start or end of a chapter is unfinished recording, not a pickup. A gap whose note you marked **Fix in edit** is not listed.
- **Proof note**: a note you marked **Needs pickup** on [Proof](proof.md#a-note-and-your-decision).
- **Audio**: a note about a sound (a mouth noise, a plosive, a breath) that you marked the same way.
- **You**: a line you added by hand.

A gap you accepted on Proof's recording check card is one line, not two. The proofer's CSV sheet is imported and
exported on [Proof](proof.md#the-notes).

## The list

![Pickups - all chapters: the chapter stepper, Check recordings and Add a pickup by hand in the head, the lines grouped by chapter, and the Pickup session panel](../../images/ui/pickups-list.webp)

The chapter stepper at the top shows every chapter or one (Alt+Up and Alt+Down step it, and a double click on one of its arrows moves one chapter; from All chapters a step goes from the chapter of the selected line, or of the first line on screen, to the chapter beside it; with no line listed, to the chapter this page last had, else the project's last chapter. If the keyboard was on a line that goes, it moves to the new chapter's first line, or to the list when the chapter has none). A screen reader hears the new chapter's name, or **All chapters**, once after a step. In a very narrow window the bar has a line of its own and a long name is cut, so the arrows do not move. Choosing a chapter here saves it as the project's last chapter for the other pages, but Pickups itself reopens on All chapters. The opening and closing credits are chapters in the stepper too, named by title, and show no pickup lines because a credits file has no text to re-read. Chapters are named by number and
title ("Chapter 3: A Caucus-Race and a Long Tale"). The lines are grouped by chapter, each group with how many lines are open, and each line has:

- a box that includes it in the next session, or leaves it out (Space on a selected line does the same); a line left out has its time and words greyed, and a recorded line's box is off and says why;
- its time in the recording, its type, the line to re-record, where it came from (a speech check's score under **Speech**) and its status (**Open** or
  **Recorded**). The type is drawn as that kind is everywhere in the app: a misread, a left-out line, extra words,
  a repeat and a long silence are red; a breath, click, noise or plosive is amber; a pronunciation is blue. **Open** is amber, a thing
  still to do, and **Recorded** is green;
- **Hear the original in context**, which plays the recording at this line with 3 seconds either side (press it again to
  stop; it is off, with the reason in its tooltip, for a line that has no place in the recording yet and for a chapter that is not linked to a track, or to a folder in a Voice folders project). With REAPER linked it plays through
  REAPER; when REAPER cannot play now, the app plays the line's recording and a message says why; when nothing can play, a dialog, **It did not play**, says why and asks: **Retry** or **Cancel**. While REAPER is recording
  nothing plays, and if a recording starts while the app is playing (or a slow REAPER says so only afterwards), the app stops at once and says so;
- **Open in Booth at this line** (Enter on a selected line), **Show in REAPER** (**Show in Audacity** with Audacity: the same button as on Editing, Proof and Production), which selects the note the line came from in your DAW and puts the edit cursor on its spot, **Mark recorded** (or **Mark open again**) and, set apart after a
  rule, **Remove from pickups**. With the built-in recorder there is no DAW, so **Show in** is not drawn. Otherwise it is off, with its reason in the hint, while the DAW cannot move to a place or when the line did not come from a note (a line you added by hand has no recording to show).

As a long list scrolls, the card's head (the chapter stepper and its buttons) and the column headings stay at the top of
the page, and the headings say where you are, "Line 412 of 1,700": the selected line while it is on screen, else the first
line on screen. In a window too narrow for column headings, or a very short one, they scroll away with the list. While the
chapter stepper has the keyboard, Home and End do not scroll the page.

A screen reader hears each row button with its line's time and first words ("Mark recorded: 00:05:12 Alice was beginning to get…"), so tabbing down the list says which line a button acts on.

On a very wide window the page stays one centred column about 1,500 px wide, the same width as Master & QC and Delivery, so a line's
status and buttons stay beside its words instead of at the far edge of the screen.

Each line is a tall row with 36 px buttons on its first line of text, and each chapter's group row is tinted. The columns keep
their places when a line is recorded or left out. In a window narrower than the tablet width each line is a block instead: its box,
time, type, source, status and buttons on one line and the words under them (on a phone width the buttons take a line of
their own). The blocks still share their columns, so every line's source and status start at one place.

Select a line and, under it, **In the script** shows where it is: its paragraph with the line's words marked, and the
paragraphs before and after it, greyed. With it are two buttons for a line that came from a note on [Proof](proof.md):

- **Fine, not a pickup**, when you hear it and it was right after all. The note is marked **Fine as read** on Proof and the
  line leaves the list; **Undo** on the message puts the note back as it was. A line from a recording check's gap that a
  note was attached to leaves the list too, and stays off it as **Remove** would.
- **Go to the note in Proof**, which opens Proof on that note.

A line that came from no note (added by hand, or a check's gap no note was made for) has both off, with the reason; **Remove**
takes it off the list.

![Pickups - a selected line: its paragraph in the script with the ones before and after, Fine, not a pickup and Go to the note in Proof](../../images/ui/pickups-show-where.webp)

When the app could not check REAPER's tracks, a line of a chapter whose linked track the saved project does not have
says **Can't tell**, with why, instead of saying the track is gone (see
[the audio engine panel](navigation.md#the-audio-engine-panel)).

**Jump to or run…** lists the open lines too: picking one selects it and scrolls to it. With every chapter shown the list stays as it is; from another chapter's view it changes to the line's chapter.

Right-click a line for the same actions (**Hear the original in context** too), **Open this chapter in Script**, **Fine, not
a pickup** and **Go to the note in Proof** for a line that came from a note. Up and Down move between lines (from a line's buttons and box too, and from the two buttons under an open line), Page Up and Page Down to the first line not wholly in sight that way (so no line is passed over), and Home and End to the first and last line; the selection moves with them, and the list scrolls so the line and what opens under it are in view. Press the open line again, or **Esc** on it, to close what is under it; the keyboard stays on the line, and Up and Down go on from there. A line that did not come from a note has **Fine, not a pickup** and **Go to the note in Proof** dimmed, and each says why. The keyboard shortcuts sheet (`?`) lists these keys on this page, with `Alt+Up` and `Alt+Down` for the previous and next chapter. When you change chapter, the selected line stays on screen if the new list holds it; otherwise nothing is selected and the list starts at its top. When you come back from the Booth with **Esc** or the browser's Back button after
opening one line, that line is selected again and has the focus, on the chapter you were viewing. After **Open N in Booth** the focus is on that button.

A line is recorded once its pickup marker in the DAW says so: the marker is the record of what is done, and marking a
line recorded renames its marker. While the DAW is not answering, the app keeps the change and the line reads
**Recorded** with **Not in the DAW yet** under it; it writes the change to the marker the next time it reads the list with the DAW
answering.

After [Stop and leave](booth.md#undoing-a-take) from a pickup session, the message here says the take is saved, what it marked and any suspected lines it added. Its **Undo** opens those lines
again in the list and in the sidebar's **Pickups** count, then takes the take back.

![Pickups - a line marked recorded while the DAW has not taken the change yet](../../images/ui/pickups-recorded-waiting.webp)

Pressing a line's button again before the first press is answered does nothing, so a line is never removed or
flipped twice. A refusal appears as a sentence in a message at the bottom of the window.

Removing a line hides it from this list only; its note or check keeps its own record. A line you added by hand can be put
back with **Undo** on the message that follows; a line from a check or a note cannot, and its message says so. Several such
removals in a row are one message that counts them ("Removed 3 lines from pickups."). After a removal the focus moves to the next line as the page draws it (the previous one after the last), and to the Pickups region when no line is left. If you have scrolled a focused **Remove** out of sight, pressing it from the keyboard first scrolls back to its line and removes nothing; press it again to remove the line (a double press does nothing more than the first).

### When REAPER is not connected

A **REAPER is not connected.** toast says so, with **Show details**, which opens the dialog described on [Production](production.md): **Link project file…** when no REAPER project is linked yet, **Start REAPER**, and **Check again**. The list stays readable and editable; markers and checks wait until REAPER is running. When REAPER cannot play the line itself and the tracks could not be read, Hear the original says **The tracks could not be read** and why. A **Saved project** mark beside it says the chapters' tracks are the project file's as last saved, not REAPER's now (hold the pointer on it for why and when they were read); it goes away when REAPER answers.

### When the list cannot be read

If the list cannot be read, the page says why and offers **Retry**; it never shows "No pickups queued" for a list
it could not read. If a later read fails while a list is showing, the list stays and a line above it says **Can’t tell if
this list is current**, with the reason and when it was last read. The page tries again by itself every few seconds
while it cannot read, and whenever you return to the window.

![Pickups - the list could not be read: the reason and Retry](../../images/ui/pickups-unreadable.webp)

**Check recordings** opens the recording check on the chapters whose check is not current, so their gaps can join the
list. It is off when the DAW is not reachable. An off button stays in the Tab order: focus it and the reason appears, and
a screen reader reads it as the button's description. **Add a pickup by hand** asks for the time in the
recording (`00:05:12`, or `5:12`; seconds run 00 to 59; a time typed with tenths or milliseconds, `5:12.5` or a position pasted from Proof, is kept to the nearest second, `00:05:13`; the longest is `99:59:59`) and the line to re-record (one line, up to 500 characters), and
adds it to the chapter in view (with every chapter shown, a **Chapter** list under the title starts on the last chapter you
stepped to, or the first, and you can pick another); with one chapter in view the form names it, and **Close** or Escape leaves it. A line that is added says so (**Added to** and the chapter) and is selected, with the keyboard on it. What you typed stays in the form when it closes and is there when you open it again, still for the chapter you typed it for (the **Chapter** list shows if you have since stepped to another). Leaving Pickups with something typed there asks first: **Save & continue** adds the line, **Discard & continue** drops it, **Keep editing** stays. If **Save & continue** cannot add the line (no time, say), you stay on Pickups and the form opens again with what is missing marked. The time box shows the shape, `hh:mm:ss`, in
grey until you type, and `5:12` becomes `00:05:12` when you leave the box. A line over 500 characters is refused under its box. A time or line the app cannot use is said once, under its box, which is marked as wrong until you change
it; the keyboard goes to that box and the form keeps what you typed. If the app refuses a line that looks right, a short message says why.

![Pickups - Add a pickup by hand: the time in the recording and the line to re-record](../../images/ui/pickups-add.webp)

![Pickups - Add a pickup submitted empty: the one message under the line box, and the time box's hint](../../images/ui/pickups-add-empty.webp)

With no lines at all, the page says **No pickups queued**, with a **Go to Proof** button; a chapter with none says **No pickups
for this chapter**. If a chapter you were viewing is no longer in the manuscript, the page shows every chapter.

![Pickups - no pickups queued, with the way to Proof](../../images/ui/pickups-empty.webp)

## Pickup session

The **Pickup session** panel beside the list counts the open lines in view that are not left out: **Lines** (**not known** while the list cannot be read), and
**Length**, about how many minutes they take to record, from the recordings' measured times (it says when there is no measured
figure, or **no lines** when the session is empty; hold the pointer on **not measured yet** to read why). In a wide window the panel stands beside the list and stays in view as you scroll; in a narrower one it is a band
above the list, so its buttons are on screen without scrolling. From there:

- **Open N in Booth** opens the Booth on those lines, starting with the first line's chapter (see
  [A pickup session](booth.md#a-pickup-session)). With no lines in the session it is off (outlined). Its tooltip and a screen
  reader's description say why, and beside the list so does a line under the buttons: there are no pickups yet (with one chapter chosen that has none: **No pickups in** that chapter), every line in view is recorded, or every open line is left out.
- **Add N as markers in** the DAW (the same button as **Add marker in** on [Proof](proof.md#going-to-a-note-in-the-daw) and on Editing's flag cards), the flag beside it, puts a pickup marker at each line's place and says "Pickup markers for N lines are in
  REAPER." (or that those markers were already there). It is off, with the reason, when the DAW cannot add markers, and with REAPER when no project file is linked (its tooltip and a screen reader's description say "Link a REAPER project (.rpp) file to add markers.", the same ask as the top bar's badge). With
  Audacity the markers are labels on a label track named "<!-- brand:identity.audacityLabelTrack -->Narration Studio<!-- /brand -->", written `[nu:pickup open] …` (and
  `[nu:pickup done] …` once resolved): one label per line, with no colour. Audacity must be
  [linked and answering](settings.md#daw-integration). Edit one by hand and the
  app reads it as it stands; delete the `[nu:pickup …]` start and it is no longer a pickup.
- **Copy the pickup script** copies the lines, one per line as "chapter · time: line", to paste elsewhere. If the window
  does not allow the clipboard, it says so.

![Pickups - one line left out of the session: the session panel counts one fewer](../../images/ui/pickups-left-out.webp)

## In the Booth's companion panel

The companion panel's **Pickups** section shows how many of the DAW's pickup markers are still open, out of the total. It
does not change them: jump to a pickup or mark it done on this page in the full app.

## What next

- [Booth: A pickup session](booth.md#a-pickup-session): recording the lines you sent from here.
- [Proof](proof.md): mark more notes **Needs pickup**, or check the recording again after the session.
- [Master & QC](master-and-qc.md): check the finished files once the pickups are in.

---

[← Proof](proof.md) · [Index](README.md) · [Master & QC →](master-and-qc.md)
