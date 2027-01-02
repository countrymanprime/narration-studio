[Using the app](README.md) › Production

# Production

Production is the page a project opens on, the first item in the navigation. It answers "am I on
pace?" for the book you have open: how much finished audio there is and how much recording,
editing and proofing is left, the open pickups, the due date and whether the pace reaches it, and
what to work on next. Its **Chapter pipeline** has one row per chapter and one column per stage; a chapter's name reads "Title: Subtitle" with the subtitle dimmed.
The book's dates, payment and milestones are on [Schedule](schedule.md), the item after Production in
the navigation.
While the production log is being read, the page keeps its title and buttons and shows grey blocks where the chapter and word counts, due date, verdict, figures, cards and pipeline will be (it never says "0 chapters" or "No due date set" before it knows); if it cannot be read, or the book's chapter list cannot be read, the page says so with **Retry**.

![Production - the figures, the chapter pipeline and Next up, with a stage timer running in the page header](../../images/ui/production-home.webp)

The header names the book's chapters, words and due date ("12 chapters · 29,189 words · delivery
due Oct 14 (18 days)"). The pill beside them is the verdict for the due date in a word and a mark
(on track, tight or behind, or "No due date set"); it opens [Schedule](schedule.md). **Export status report** (the export icon) opens the
[status report](#status-report), and **Start session** opens the [Booth](booth.md) on the chapter
being recorded. It stays on while REAPER is closed or not answering: **Record** in the Booth offers to start it.

With no manuscript imported yet, the page is the import: **Import manuscript** opens the file
picker (see [Importing the manuscript](#importing-the-manuscript)), and the calendar icon opens
[Schedule](schedule.md) to set a due date first. To replace a manuscript later, use
[Settings](settings.md).

![Production with no manuscript imported: the page is the import](../../images/ui/production-no-manuscript.webp)

The app connects to the REAPER you have open by itself. A second after REAPER stops answering (a blip shorter than that says nothing) a toast reads
"Connecting to REAPER…", and while the app is opening REAPER on the linked project it reads "Starting REAPER…" (the app
waits up to 90 seconds for REAPER to answer); nothing asks you meanwhile, the header's engine chip reads **REAPER: Starting**, and the sentences the page prints about the DAW say it is starting instead of telling you to open it. A project with no REAPER project file linked does not wait: its dialog opens at once with **Link project file…**. If you open the dialog from the toast's **Show details** while REAPER is starting, it is titled **Starting REAPER** and its **Start REAPER** waits with it. If REAPER has not come up by then, a **REAPER is not connected.** toast takes its place, and a dialog opens once: the DAW's reason ("REAPER is not running."),
that progress that comes from it may be out of date until it is running again, and when the app last checked. The toast is a problem notice, drawn in the toast area so the page does not move. Its **Show details** reopens this dialog for as long as the toast stays (about twelve seconds; closing the dialog says the toast again). A press refused because REAPER is off opens this dialog by itself, in place of a message, so **Start REAPER** is right there; while you are typing, another question is open or the Booth is reading, it gets the message only. Where **Start REAPER** can be used, the dialog says "REAPER is not running or not connected. Start it here; the app connects by itself." After that the engine chip in the header is what stays: it names the state and opens the [audio engine panel](navigation.md#the-audio-engine-panel), where the linked project file is shown and can be linked or changed (the panel does not start REAPER: **Start REAPER** is in the not-connected dialog and in Settings' Recording & DAW card). The panel does not reopen this dialog, which opens again by itself only for a new loss. The chip stands left of **Jump to or run…**, so when its word changes width only the project name's room changes, and the controls to its right do not move.
**Start REAPER** starts REAPER on the linked project, and **Check again** asks the DAW now. While no REAPER project file is linked to the project, **Start REAPER** is off and **Link project file…** is the main button; it links the file and the dialog reads the answer again. The same toast and dialog appear, worded the same, on [Editing](editing.md), [Proof](proof.md), [Pickups](pickups.md), [Master & QC](master-and-qc.md) and the [Booth](booth.md): a **Check again** or a link on one is the answer on all of them, with no reload. A page you reach while REAPER is still off says so again in a toast, unless it said the same a few seconds before. When REAPER answers, wherever you are, the toast about it being off goes at once, and **REAPER is connected.** says it came back if you had been told it was off; a page you reach afterwards says nothing. **Show details** opens the dialog of the page you are on; Script, Settings and Story Bible have no such dialog, so the toast there has no button (the header chip shows the state). A state that changes faster than once a second is said once for the first change and once for the one that holds. The X closes the dialog and the
toast's **Show details** opens it again; when the engine connects the dialog goes by itself and a **REAPER is connected.** toast says so once. It never offers the built-in recorder:
switching recorders is a choice in [Settings > Recording & DAW](settings.md). Whether Record could work at all
is one answer on Production, the Booth and the Companion: the DAW's own sentence when it cannot.

The page draws as soon as the chapter list and the project's plan are read. A figure whose own read is still out says so rather
than showing a zero or "Not measured yet": **This week**, **Delivery check** and **Next up** say "Reading…", and each **Recording check** count and
pipeline cell shows a grey placeholder, with "Reading…" as its spoken name and the cell's tip (a finished stage keeps its tick).
The timer's figures and the header's timer come last; until then **Start timer** is off ("Reading the timer…").

If the chapter list or the plan cannot be read when the page opens, Production keeps its title and
says "This page could not be loaded" with the reason (a chapter list nobody answers for is given up on after about 15 seconds) and a **Retry** button, which reads both again. Once the page is drawn it stays, and the app reads again by itself what could not be read: after about 2 and 10 seconds, then once a minute, and at once when you come back to the window.
For the plan, the timer and hours, the pickup list and the [credits](#the-credits), a message says "… could not be read. The app keeps trying." only if the first two tries fail too. It has no button. When it is the timer and hours, **Start timer** stays off and
**Read again what could not be read**, in the title row of **Chapter pipeline**, reads them too. A chapter list that failed
after the page was drawn (also on another page, such as the Booth) is read again by itself: when you open Production, after about 2 seconds, then once a minute. Only when
it keeps failing does a message say so, with no button, and the same **Read again** icon appears. The chapter list is
the same one the Booth, Editing and the other pages use, so a rename or a re-split shows here too.

## Common tasks

This page is a reference to everything Production shows. To do one thing, start here:

- **Import the manuscript**: with none imported yet, the page is the import; press **Import manuscript**
  ([Importing the manuscript](#importing-the-manuscript)).
- **Start recording**: **Start session** opens the [Booth](booth.md) on the chapter being recorded.
- **See what to work on next**: [Next up](#next-up).
- **Time a stage of work**: [The stage timer](#the-stage-timer).
- **Check a chapter's recording against its text**: [Checking a chapter's recording](#checking-a-chapters-recording).
- **Link a chapter to its track**: [A chapter's track](#a-chapters-track).
- **Set the due date**: on [Schedule](schedule.md). Before a manuscript is imported, the calendar icon here opens it.
- **Send a progress report to the author or publisher**: **Export status report** ([Status report](#status-report)).

## The figures

The six figures are one card; each opens the page it counts. Every amount of time on this page that counts hours is written with its units, hours and minutes ("3h 30m", "0h 10m"), floored to the whole minute like every other time in the app (under a minute reads "<0h 01m"), so it cannot be read as minutes and seconds and is never ahead of the time it stands for; a length of audio in minutes and seconds, as in the chapter's track panel, is written "10:12".

- **Recorded audio**: the finished hours recorded, out of
  the book's finished length estimated from its words. A chapter counts for how far it is recorded, and whole once you mark recording done (the stage moves to Editing or later). It is the same count as the stage bar's
  segments above **Not recorded yet**, and the finished length is the one every figure on the page is out of.
- **Recording**, **Editing + proof**: the hours of work left at each stage, estimated from the
  words still to do. Under **Recording** is its multiple of the finished audio not yet recorded (**est. 3× not recorded**: a chapter recorded half-way counts for its other half, as the stage bar's **Not recorded yet** does); under **Editing + proof** are its two multiples (**est. 2.1× + 0.94×**: 2.1× the finished audio not yet edited plus 0.94× the finished audio not yet proofed, as the tip says). A phase counts as done only when you have marked it by the chapter's stage, here and on the [Schedule](schedule.md); a passing master marks nothing done, and **Delivered** in the stage bar needs a chapter marked Finalized as well as a passing master. The info icon on **Recording** opens the target pace: the standard rate or
  your own, once enough chapters are measured. It names the chapters your rate was worked out from while they are
  few and short, and says how many they are otherwise. The basis you choose there sets the hours on this page and on
  [Schedule](schedule.md).
- **Open pickups**: the open lines of the [Pickups](pickups.md) list, and the booth time to redo
  them once a pickup session has been timed (the count stands alone until then). Each chapter's **Pickups** cell in the pipeline counts
  the same lines, so the cells add up to the tile.
- **Delivery check**: chapters that pass, fail or are not checked yet. It reads "Not measured
  yet" until the host reports a check per chapter, and **Not read** if the check could not be read.
- **Due**: the due date and what the pace says about it, or **Not set** ("Set it on the Schedule") before one is set. It opens [Schedule](schedule.md).

Under the figures, **Where the book stands** splits the book's finished hours by stage, estimated
from each chapter's own progress in five parts: **Delivered** (the chapters you marked Finalized that are mastered for delivery with their checks passing; a Finalized chapter whose master fails counts as Proofed until it is fixed, and a passing master on a chapter not yet marked Finalized marks nothing done), **Proofed**, **Edited**,
**Recorded** and **Not recorded yet**. A chapter still being recorded counts for the share of its audio measured so far, **This
week** says how much was recorded this week and in the last 24 hours (from the built-in recorder's
take log), and **Recording check** counts the chapters checked as of the last save, out of date,
and never checked; press one that has any to list its chapters over the page (the list scrolls when long), and press Escape or anywhere else to close it. The card's icon opens **Check recordings** with the out-of-date and unchecked chapters
already chosen. **Recorded vs plan** draws the plan, today's recorded audio and the day the whole book is estimated done (the date on [Schedule](schedule.md)'s pill); its calendar icon, **Open schedule**, opens [Schedule](schedule.md). Above 1280 px **Recording check** and **Next up** share the right-hand column, and the chart runs down to the foot of the pipeline, to at most 28 rem; a long book stretches the pipeline, not the chart. In a window 1280 px wide or less the three small cards become two, with **Where the book stands** across both, and below 640 px one; **Next up** and the chart sit side by side above the pipeline, so what to do next comes before the table.
A figure with nothing honest to work from says "Not measured yet" and why, rather than 0.

## The stage timer

The stage timer stays as it was. **Start timer**, on the Next up item of the chapter being
recorded, starts timing that chapter's current stage. While a timer runs, this page's header counts its time and names the chapter ("0:42:07 · timer on Chapter 6")
beside **Stop timer**; the app's top bar has no timer. Only one timer runs at a time: stop it before you start
another. Time is logged only while you run a timer, never from REAPER activity, and starting or
stopping a timer never changes a chapter's status.

Once time is logged, three figures sit at the foot of the page: **Work time logged** (split by stage),
**Hours per finished hour** (hours logged divided by measured audio) and **Effective rate** (the
contracted amount divided by the hours logged). Each stays a dash until it has something to work
from.

## Next up

**Next up** lists what to do next, ranked by the hours of work it puts at risk: finishing the
chapter being recorded (with **Open Booth** and **Start timer**), a pickup session when the
Pickups list has open lines, and the first chapter whose
measured file fails the delivery check, with each failed check, its value and its limit
("noise floor −57.8 dBFS (limit ≤ −60 dBFS)") and **Inspect failed check**, which opens
[Master & QC](master-and-qc.md). It reads "Nothing needs you right now" when there is nothing to list, and "Reading what is next…" while the pickup list or the delivery check is still being read. With nothing to list and the pickup list or the delivery check unread, it says that instead ("The pickups could not be read.", "The delivery check could not be read."); beside other items it says nothing of them. The pickup session is titled "Pickup session · 3 lines" and names the chapters the lines are in, by their short names: "Chapter 3", "Chapter 3 and Chapter 7" or "Chapter 3, Chapter 7 and Chapter 9". When there are more than three, the names would not fit on one line, a name holds "and" or a comma, or two chapters would read the same, it says a count, "6 chapters", which opens the full headings one to a line in a list over the page, which scrolls when long; Escape closes it. A single chapter whose name does not fit the line is shown cut to two lines, with the whole name behind **Full name**. A chapter with a blank heading is listed as "Untitled chapter (3 of 14)", its place in the book, and one the book does not hold as "Unknown chapter". A heading of any length is cut to three lines on an item; the pipeline names the chapter in full. If the pickup list cannot be read, the **Open pickups** figure shows — with **Not read** under it, the pickup session is left out and the app keeps reading the list; if it still fails, a message says so. **Read the pickups again** stays in the title row of **Next up** until the list is read, and the keyboard then goes to the first item. Before you record the pickups, match the mic, gain and position to the first take. Its percent recorded is the
same figure as the chapter's **Record** cell, its tip, the **Rec.** figure's name and the Booth's "Recorded through" note and chapter menus (one number on every page: a chapter with a recorded second on its track is never shown at 0% (audio under one second counts as none: the **Rec.** figure says **None yet**, the cell 0%), and never at 100% until it is recorded to the end). Every total on this page counts the
narration chapters only: a chapter removed from recording, and reference material, are left out here and in [Schedule](schedule.md).

## Chapter pipeline

The pipeline has one row per narration chapter. The cells are one stop in the Tab order (the scroll area and the two column-info marks in the header come before them): Tab enters them on the cell you last used, the arrow keys move between cells (Left and Right along a row, Up and Down in a column), Home and End go to the ends of a row, and the next Tab leaves it. A book of more than 150 chapters draws only the rows near the window, one row height each with the name held to two lines (the full name is in its tip), so a book of thousands of chapters opens in seconds; scrolling draws the rest, and the browser's find-in-page only finds rows that are drawn. In a narrow window the stages scroll sideways under the chapter names, which stay in view, with a shadow on the side that has more. **Rec.** is the audio
on the chapter's confirmed track in the saved project (`1h 12m`, or `<0h 01m` for under a minute), and **Est.** beside it (`1h 20m`; `<0h 01m` for a chapter of a few words, like Opening credits) is the
chapter's finished length estimated from its words. An **Est.** in the warning colour is longer than one file may be under your [delivery profile](delivery.md), for a chapter still to be recorded; its tip says the limit. Every column header is centred; the chapter names under Chapter are left aligned. When Rec. has no length, it says why: **None yet** (linked, nothing recorded),
**Not linked** (no track is linked to the chapter: link one in the chapter's track panel), **Several tracks** (keep one in the track
panel), **Not saved yet** (the linked track is in REAPER but the project has not been saved since: save it to keep the track), **Can't tell** or **Checking the tracks…** (REAPER's list could not be checked yet and the saved project does not have the linked track; see [the audio engine panel](navigation.md#the-audio-engine-panel)), **Track missing** (the linked track is no longer in the project; in a Voice folders project these words say **Several folders** and **Folder missing**), **No project** (no saved project could be read) or **Not
read**. The Rec. cell's tip and its name for a screen reader also say how far the
chapter is recorded, the place the [Booth](booth.md#where-you-stopped) reopens it at: _Recorded through ¶ 12 (38%)_, or _Recorded to
the end_, with _about_ when the figure comes only from the track's length.

The Record cell's tip names the chapter's recording check (_Recording check: …_). Until the track links are known, it says **Reading tracks…**, not that no track is linked. After the app is reopened they are known at once from the tracks last read (the header's **Last read … · refreshing**), so it says that only when the last read has nothing for this project. If the track links cannot be read, the app keeps reading them (if two more reads fail, a message says **The track links could not be read. The app keeps trying.** and why; a **Read again what could not be read** press that fails says so at once), the tip says _Recording check: Not read_, and **Show in REAPER** and **Chapter track…** in the row's menu say so too. The message leaves after about 20 seconds; **Read again what could not be read** stays in the title row of **Chapter pipeline** until they are read. It is one button for the track links, the [credits](#the-credits), and what the Prep, Proof, Pickups, Master and QC cells read. The Rec. and Est. columns come with the page, not from this button.

A ✓ in **Record** beside **Not linked** is not a contradiction: the tick is the chapter's stage, and you can set a stage by hand
on a chapter that has no track, or keep it after unlinking the track. Nothing measures that chapter's audio until you link a track
in its track panel, and the Record cell's tip says so.

A ✓ in **Record** can also stand beside a recording that stops short, for example at paragraph 14 (58%): the tick is still the
chapter's stage, and the cell's tip and name say both. This is said only when the reach was measured, by a recording check or by
the Booth's takes, not from the track's length.

**Record**, **Edit** and **Proof** follow the chapter's stage, which you set (the row's status, or **Confirm** on its
[readiness](#stage-readiness)); the app does not move a stage on by itself. They show a check mark (✓) for a stage done, a half
circle for the stage under way and a dash for one not started. Record is the one exception: once the chapter's track has audio, or the app knows part of it is recorded,
it shows the share recorded, even while the stage still says not started, and its tip says so. The share is how far the chapter is
recorded, the same figure as the Booth's, when the app knows it; otherwise it is the track's audio against the estimate.
**Prep** is the chapter's prep state from [Script](script.md): a check mark when prepped, a half
circle while in progress and a dash when not started. **Pickups** counts the chapter's
open lines once it is recorded to the end (0 when none are open). **Master** and **QC** come from
the files measured on [Master & QC](master-and-qc.md): mastered, and PASS or FAIL. A cell with nothing to
read says "Not measured yet". If the prep, the proof notes, the pickup list or the delivery check cannot be read, their cells say **Not read** instead (a Proof check mark stays, with _Notes: Not read_ in its tip), the app reads them again by itself, a message with no button says why if they still cannot be read, and **Read again what could not be read** stays in the title row of **Chapter pipeline** until they are read. It reads only what failed. A **Pickups** cell says so only for a chapter recorded to the end, and the pickups are also read again from **Next up**: a press on either button reads them for both. A cell's colour is the colour of its status everywhere in the app: green for done or passing, blue for under way,
amber for open pickups, red for a failed check, grey for not started. A cell opens its stage for the chapter: Script, the Booth, the editing
check, Proof, Pickups or Master & QC. The board grows with the chapter list, and the table scrolls sideways in a narrow window.

The round chip inside the chapter's current-stage cell, beside the stage, is its [readiness](#stage-readiness). A chapter that has not started has no chip: its Prep cell's tip says the verdict instead.

Right-click a row (or press the Menu key or Shift+F10 on one of its cells) for the chapter's menu:
**Open prep in Script**, **Open in Booth**, **Open Proof**, **Open Master & QC** (it opens Master & QC on that chapter, and a link like this wins over the chapter the project was last on; the click also makes that chapter the project's last one), **Go to this
chapter in** your DAW (it selects the chapter's linked track there, and says why it is off when the
DAW cannot select a track or no track is linked yet), then the tools
the page kept: **Chapter track…** (see [A chapter's track](#a-chapters-track)), **Recording
check…** (see [Checking a chapter's recording](#checking-a-chapters-recording)), **Editing
check…**, and **Set status:** for each other status, which sets the chapter's status by hand.

The engine chip in the header of every page (just left of Jump to or run…) says whether a REAPER project is linked and opens
the [audio engine panel](navigation.md#the-audio-engine-panel).

### A chapter's track

**Chapter track…** opens what the saved project knows about the chapter's track (its items, span,
recorded length, how the link was found and when, and whether you or chapter sync made it; a track in a linked folder that you marked as not a voice, such as a music bed, is not counted in the recorded length or the recording check), and
**Another track…** and **Unlink**, the same link as in the [audio engine panel](navigation.md#linking-chapters-to-tracks).
A suggested track says it is not linked yet, opens the Link picker on that track so **Confirm** links it, and offers no **Unlink**, which only a confirmed link has; a chapter two tracks look like says so and lists
them; a chapter linked to two tracks offers **Keep this one** on each and nothing else; a linked
track that is no longer in the project's tracks (REAPER's now, or the saved file's when REAPER is not open) says it may have been deleted or the project saved elsewhere,
shows its figures as last known and offers no playback. The panel names the track as it is called now. One line under its header says whose tracks these are and when they were read, as the audio engine panel's does (when the latest read failed it shows the last one and says so), with the icon to read them again; a list of tracks that cannot be read links to the audio engine panel.

When the panel knows the chapter's track, it can play that track's recorded audio right there -
Play/Pause and skip 30 seconds back or forward - and **Show in REAPER** (the icon button, the same one the chapter's row menu has) brings the track into
view in your DAW itself. It is on only for a confirmed link to a track that is in the project, here and in the row menu alike: a suggested track, an ambiguous match or a missing track leaves it off, and a track deleted or renamed in REAPER since the last save counts as missing or shows its new name here as it does in the audio engine panel. Selecting needs REAPER linked and answering, and
changes nothing else: no undo point, and REAPER's own selection is all it touches.
A recording that starts in your DAW stops this playback, and Play starts nothing while it lasts.

![Production - a chapter's track slide-over on a confirmed link, with how the track was found](../../images/ui/production-track-panel.webp)

**Remove from recording…**, under **Chapter**, takes a mis-imported heading (a part title, an
epigraph or a false split that was read in as a chapter) out of the pipeline, the totals, the reader,
the Booth and the navigation, as **Not a chapter**. Nothing is deleted - its text stays in the
manuscript and its track link is cleared - and the last narration chapter can't be removed. A
removed chapter is listed under **Removed from recording**, below the pipeline, with **Restore** to
bring it back with its status and any notes intact.

### The credits

**Opening credits** and **Closing credits** are the first and last rows of the pipeline, before chapter 1 and
after the last chapter. They are chapters like any other, listed everywhere chapters are (the chapter pickers of [Editing](editing.md), [Proof](proof.md) and the [Booth](booth.md), Engine's chapter links, Delivery and Master & QC), and counted in the totals: each is
the first opening and first closing template in
[Settings, Credits](settings.md#credits), each with its own status; a manuscript that brings its own opening-credits chapter
lists that chapter in the opening row's place. Prep is the state you set under **My prep** on the credits' card in [Script](script.md), as for a chapter (an unresolved token is warned about in the **Credits…** panel, it does not change Prep), Record,
Edit and Proof follow the row's status, and a stage nothing measures yet is a dash. Right-click a credits row for the same menu as a chapter's (**Open Proof**, **Editing check…**, **Chapter track…** and the rest) plus **Credits…**, which shows the template's name, words and estimated length (including
room tone), a warning for an unresolved token (`[Author]` never filled in) with **Fill in under
Settings > Credits** (**Settings > Narrator name** when the name is all that is missing), its status, its Recorded length (once its own track is linked - never an
estimate), and a **Check recordings** icon beside **Open in Script**. If the credits cannot be read, the app keeps reading them and a message says so if it still cannot, **Read again what could not be read** stays in the title row of **Chapter pipeline**, and the panel says "The credits could not be read." with **Retry** until they are. When it is the credit templates that cannot be read, the pipeline has no credits rows; they come back once a Retry works. A kind with no template has no row; add one in [Settings, Credits](settings.md#credits).
Checking credits works the same as [checking a chapter's recording](#checking-a-chapters-recording)
below, against the credits template's rendered text rather than a manuscript chapter.

![Production - the Opening credits row opened: its template, words and estimated length](../../images/ui/production-credits-panel.webp)

## Checking a chapter's recording

The recording check transcribes the audio items on a chapter's REAPER track with the transcription model, then compares the words with the
chapter's text in order. Every way to start it opens the same **Check recordings** dialog, with the same options and the same
settings: the Recording check card's icon (with the out-of-date and unchecked chapters ticked), a row's **Check recordings** in
the pipeline's row menu, a credits row's check, **Check recordings** in a chapter's readiness, and the matching buttons on
[Proof](proof.md#one-chapter), [Pickups](pickups.md) and [Editing](editing.md) (each with its chapter ticked). Nothing runs until
you press **Check**. Save the project in REAPER before checking, because the check reads the saved file, not the open session. A chapter with no linked track gets a track picker in its row (and in Editing's check panel); a track another chapter holds is refused there with that chapter's name, so a link is never taken from a chapter unseen. Move a track between chapters from the audio engine panel's **Chapter links**.

**Transcription model** does the first listening. **Look again with a larger model** adds a second: the **Larger model** transcribes again only
what is missing or unclear, the words less certain than **Also look again at words less certain than**. How a recording is cut up and shared
out is under **Advanced**, closed each time the dialog opens: **Piece length** (the same lengths as Settings: 60, 120, 300, 600 or 900 s),
**Overlap between pieces** (0 to 10 s, so that no word is cut in half), **Transcriptions at once** (1 to 8: how many recordings, or pieces of
one long recording, are transcribed side by side; each holds a copy of the model in memory), **Automatic: as many as this computer can run**
and **Chapters at once**. **Do not cut recordings into pieces** turns the pieces off. The line under Advanced says what will run, for example
"Small, in 1 min pieces, as many at once as this computer can run.", whether Advanced is open or not; with it open, the line by the slider says
why, for example "Automatic: 3 transcriptions at once, using 6 of 8 processors for the Large v3 model. Set by the memory: …". A setting the
controls do not offer, such as a 4 min piece edited by hand, shows its real figure and is kept until you change it. **Chapters at once** checks
that many of the ticked chapters together, each with its own share of the processors and the memory, and starts the next as each ends. The options start at the values in Settings, and the check runs exactly what the dialog
shows, so a chapter is checked the same way wherever you start it, including in the background. A model that is not installed yet
is marked **(not installed)** in the lists and named under the options; **Check** then asks before downloading it, with the model's
facts and the real download progress, and checks the same chapters once it is installed. When only the larger model of a second
look is missing, the question also offers **Check with … only**, which checks with the first model alone (untick **Look again with a
larger model** for the same choice up front).

The chapters list each recorded chapter with its check state and last result. The options and the chapters scroll together when they do not fit, with a shadow at the edge that has more; **Audio to check** (the recorded time of the ticked chapters, or **Not measured**), the line that says what a check adds (skipped, changed or unclear lines become pickups) and **Cancel** and **Check** (it names how many chapters, as in **Check 1 chapter**) stay in view
under them. If the chapters, the transcription models or a chapter's result cannot be read, the dialog says which and why where the list or the result would be, with **Retry**. It gives no estimate of how long the check will take. While it runs, a box of fixed size shows what the check is doing, and each chapter has its bar under its name with its own count (its pieces done, and the passages the larger model has looked at again). The box holds the overall bar, the phase (**Transcribing**, **Transcribing and looking again**, **Looking again**, **Finishing**), the models, the time so far and three figures; hover or focus a figure for what it means. **Pieces** is the pieces of audio transcribed so far out of all of them; a recording shorter than the piece length is one piece, and the tooltip says so, because one piece cannot run side by side with anything. **At once** is the transcriptions running now out of the number the check really runs (what **Automatic** chose, or the number you set when fewer can be used). **Looked again** is the passages the larger model has looked at out of those sent to it so far (a trailing **+** means more may still come while the first model runs), **None** when nothing was doubtful, **Waiting** before the first model has found any, and **Off** when the check has no second look. Its tooltip names the model and why: words the first model was unsure of, places where it heard nothing, or, when so much was in doubt, whole recordings. The time is a clock, not an estimate: the passages for the larger model are only known as the first model goes, so no end time is shown. A run of one chapter keeps the box, stopped, above that chapter's result. **Stop checking**, beside the line naming the model, stops the run; the chapter's Recording check card on Proof has the same **Stop checking**. Escape closes the dialog as **X** does, and in the Booth the take key closes it and starts or stops the take. Closing the dialog does not stop the run: chapters still waiting are started as usual, and a **Checking** chip in every page's header, beside your DAW's chip, shows how far it is; press it for what is being checked, **Show** (which opens the dialog on the run again) and **Stop checking**. The Booth has the same chip in its top bar. Each chapter that finishes says so in a message naming it (**Checked Chapter 1: Down the Rabbit-Hole · text present 2,093 of 2,093 words.**). A run of several chapters ends with one more that counts them and gives the totals. A long chapter name is cut with an ellipsis, so the figures after it always show. **Stop checking** anywhere, the card on Proof too, stops the whole run, so no next chapter starts. Opening **Check recordings** for a chapter the run does not have says so, with **Check after these** to add it. If you start a take while it runs, the check stops, says **Waits for your take** in the dialog and the chip, and goes on by itself, the stopped chapter first, once you have not recorded for about 45 seconds; **Stop checking** still ends it, and Record never waits for it. If the window is reloaded, the check in progress is found again and shown the same way; chapters that had not started yet are not. A run of one chapter ends on that chapter's result in the dialog; a run of several closes it with a message giving the totals. A chapter with a stored check has **Show result** in its row. Opened with no chapter in mind (Proof's all-chapters view), the dialog ticks the chapters whose check is not up to date.

![Proof - a recording check running: the activity box with the pieces done, the transcriptions running and the larger model's second look](../../images/ui/proof-check-recordings-running.webp)

![Proof - the Check recordings dialog before a run, with the options shared with every page](../../images/ui/proof-check-recordings-dialog.webp)

When a chapter cannot be checked, its row says why in plain words and where to fix it: a chapter that is not linked to its REAPER
track gets the track picker right there, a missing project file, a chapter linked to more than one track and a linked track that is gone each get an **Open the audio engine panel** button that opens the panel over this page (it does not leave the page),
[audio engine panel](navigation.md#the-reaper-project),
and a missing Transcript Compare tool points to [Settings](settings.md). The dialog stays open on a refused chapter so you can read it.

![Production - a chapter's recording check, with text still to record](../../images/ui/production-recording-check.webp)

A chapter's result names the saved project file it was read from ("Based on the saved REAPER project, file modified ...") and reads
as a **chapter summary first**: "Passes the check", or "Not complete" naming the one thing that fails first ("Not complete:
paragraph 14: 9 words not read"), then an unread start or end stated in plain words ("Recorded to paragraph N of M"), then the
chapter's own figures (text present, paragraphs fully read, audio checked, pace in words a minute), two to a row, with **Check
again** and **Open in Editing** (on Editing, the chapter already on screen has no **Open in Editing**: **Done** closes). Under that, **Pickups** lists only the check's own interior gaps worth reading again on their own —
a skipped block, a short read or different text read — each with its paragraphs, word count, first and last missing words, where
the gap sits in the audio, and **Go to paragraph** to open the manuscript there. An unread start or end is unfinished recording, not
a pickup, so it never appears in that list. Below the check's own gaps, **Pickup notes (Proof)** shows the chapter's other unreviewed
pickup notes as a count with **Open Proof**, which opens Proof on that chapter, or "none waiting", and **Pickup list** shows the open lines of the Pickups list
as one project-wide count with **Open pickups** ("open REAPER to count" when REAPER is not running). **Paragraph detail** stays
folded by default. **Back to chapters** returns to the form and **Done** closes the dialog. On Proof the same check's findings are
on the [Recording check card](proof.md#one-chapter), each to accept or ignore. Misreads, false starts, retakes and a spoken chapter
title never count against you. The check changes nothing: it never edits the project or moves a chapter's status.

![Production - a recording check with a skip and a short read listed as pickups](../../images/ui/production-recording-check-pickups.webp)

A result goes **out of date** when the saved project changes under it (an item added, removed, trimmed, moved, muted or switched
to another take, an audio file changed) or the chapter's text changes. The result says which, keeps the old counts labelled as
from then, and offers **Check again**; only the changed items are transcribed again.

With Settings' **Look again with a larger model** turned on ([Settings](settings.md)), a fast first model transcribes everything, then a larger one looks again only at whatever it
could not find: the result reads "Checked ... with the tiny model; 3 passages looked at again with the
large-v3-turbo model", with each pickup looked at again marked "Confirmed missing by ...".

A changed chapter can also be re-checked on its own, in the background, once REAPER has been quiet for a few minutes and the app
is not otherwise busy (**Check changed chapters in the background**, in Settings, or for this project in Production's **Open
Recording check rules**); starting a check yourself always pre-empts it.

On Production, **Jump to or run** (Ctrl+K) has **Open Recording check rules**: a dialog with what the check judges a chapter by, for this project: **Share of each paragraph that must be read**, **Longest run of missing words allowed**, **Longest misread still counted as read**, **Shortest match that counts as read** and **Check changed chapters in the background**. They are proposed values, chosen on synthetic recordings and not yet calibrated on real narration. Each number box has its range under it, and a number outside the range becomes the nearest allowed value. A change is saved at once and the last check is read again; the first two only change how a stored check is judged, but the next two change which words count, so earlier checks read as out of date and those chapters need checking again. **Reset** hands a rule back to the computer-wide value or the default. Settings, **Recording check rules** under Speech to text, has these rules with a **Global** / **This project** switch, and also the overlap between pieces, how many chapters are checked at once and whether the larger model looks again at unclear words: one store, two ways to reach it.

![Production - the Recording check rules dialog opened from Jump to or run](../../images/ui/production-recording-check-rules.webp)

When the saved REAPER project is older than the recorded audio, the result says so and offers **Save in REAPER and check again**, which saves the project and starts the check. A result that says the saved project file could not be read offers **Save in REAPER**, which writes the file again.

## Stage readiness

The app says when a chapter looks ready for its next stage, from evidence it already has, and never
changes a status on its own. A chapter in Recording is ready for Editing when its current recording
check finds every paragraph of its text in the recording, in order (misreads allowed). A chapter in
Editing is checked against its [editing check](navigation.md#editing-check). Missing evidence never
counts as done: a chapter nobody has checked reads as not checked, not ready.

The chip on a chapter's current-stage cell says the verdict; it opens the chapter's readiness at the
side of the page: the verdict in a sentence, each check with its state and reason, and the saved
REAPER project it was read from. Only the decisions that can be taken are shown, under the evidence. A chapter in Recording that nothing has checked yet reads as not checked and offers a **Check recordings** icon, which opens [Check recordings](#checking-a-chapters-recording) with that chapter ticked. **Confirm** moves the chapter to the next stage and records what
the evidence was, with **Revert** to move it back; **Dismiss** hides the suggestion until the
evidence changes. **Check now** reads the evidence again; it never starts a check. The readiness is
read again when the page opens, after an import, when a recording check ends, after you change a
status by hand, and when you switch back to the app after saving in REAPER (at most every 30
seconds).

If the evidence changes after you confirmed and a check that was met no longer is, the chapter says
the evidence changed since you confirmed and offers **Revert**; nothing moves on its own. If the
evidence changed while you were looking at it, Confirm and Dismiss are refused with a message and the
readiness is read again. If it cannot be read at all, every chapter says **Couldn't check**, with
the reason and **Retry** above the table.

### Choose what a suggestion waits for

**Jump to or run** (Ctrl+K) has **Open Stage suggestion options**, a dialog for this project's say in the suggestions (Settings, **Stage suggestions** under Project, has the same values with a **Global** / **This project** switch): a switch, **Suggest stage advances**, turns them off or on, and each readiness signal (the recording check, the editing signals, the pickups, and each check on the rendered file) is **Required** before a stage is suggested or **Ignored**. A change is saved at once and the suggestions are read again. **Reset** on a signal hands it back to the computer-wide value or the default. A rendered-file check counts only while the project's delivery profile has a limit for it, The two editing signals marked not yet validated, clicks and breaths, are offered like any other.

![Production - the Stage suggestion options dialog opened from Jump to or run](../../images/ui/production-stage-suggestion-options.webp)

![Production - a chapter's readiness slide-over: the evidence behind a suggestion with Confirm and Dismiss](../../images/ui/production-stage-evidence.webp)

![Production - evidence changed since you confirmed: the check that is no longer met and Revert; nothing moved on its own](../../images/ui/production-stage-evidence-changed.webp)

## Schedule

**Schedule**, the item after Production in the navigation, holds the book's due date, how it pays, the recorded audio against the plan, the work left and its milestones: see [Schedule](schedule.md).

## Status report

**Export status report** opens the report dialog in two panes. The form is on the left: an **Include**
checkbox for each section, the format (HTML or JSON) and the path the file will be written to. A tall
live preview of the host's own report is on the right, under the project's name and the date it is "as of".

![The Export status report dialog: the Include checkboxes and format beside the live preview](../../images/ui/production-report-dialog.webp)

The sections are **Words and recorded audio**, **Hours by stage**, **Deadline and milestones**,
**Open pickups and chapters held back** (the lines still to record again, counted by chapter from the [Pickups](pickups.md) list, and
the chapters whose stage is held back, with the reason), **Delivery check and chapter readiness** (the files of the last measurement
made in this session, judged against the project's delivery profile, and the count of chapters by verdict; with nothing measured yet it
says so, and never reads that as a pass) and, when the book pays per finished hour and has an amount, **Contracted amount and effective rate**. Every section but the last is
ticked when the dialog opens. Ticking or unticking one rebuilds the preview, and **Export** writes exactly the sections that are
ticked: a section you leave out is missing from both the HTML page and the JSON file. The JSON file records which sections were
ticked, so a reader can tell a section left out from one that is empty.

**Export** writes the HTML page and the JSON file into this project's <!-- brand:identity.projectFolder -->narration-studio<!-- /brand -->/production/reports folder, under a name built
from when you exported it, and an export never overwrites an earlier one. Once it is written, the open-folder button beside the file names shows that folder in your file manager. If the folder cannot be opened, the app tries once more by itself and then asks: **Retry** or **Cancel**.

![The Export status report dialog after Export: the written files and the open-folder button beside them](../../images/ui/production-report-written.webp)

The contracted amount and effective rate are left out unless you tick their box: a
status report is often handed to someone else — a publisher, a collaborator, a rights holder
checking on progress — who has no need to know what the book pays.

## Importing the manuscript

**Import manuscript** (or **Replace manuscript…** in Settings, Project) first opens step 1 of 2, **Choose your
manuscript**: drop a file on the zone or press **Choose a file…** to pick a .docx, .epub, .md or .txt file. A copy is
kept in your project, and the original is read-only. [Manuscript formats](../../reference/manuscript-formats.md) says how each
format's chapters are found and what to fix in a file before you import it. The app checks a dropped file before it reads it: one
file at a time, in a format
it can import. If it cannot use the file, it says why under the zone; press **Choose a file…** instead.

![Replace manuscript, step 1 of 2: Choose your manuscript, with the drop zone and Choose a file…](../../images/ui/production-import-choose.webp)

Choosing the file opens step 2 of 2. The chips at the top count what was found: chapters, paragraphs,
character suggestions and, when the importer repaired a heading, repairs. **Import options** come
next, above the list so an open list never hides them. For a Markdown file it holds the chapter
heading level (choosing another level reads the file again and drops the choices you made for the old
sections). **Subtitles** reads a heading's second line as the chapter's subtitle for the whole book;
turn it off and a title that was wrapped onto two lines is joined back together, and in a plain-text
file a line such as an epigraph goes back into the chapter's text so it is narrated.

![Import manuscript, step 2 of 2: the import options above one accordion of chapters, character suggestions and repairs, with a sample of the selected chapter below](../../images/ui/production-import-confirm.webp)

If you press **Import** and it turns out the project already has a manuscript the page did not know about, the app asks **Replace the
manuscript?** before anything changes, with the keyboard on **Keep the current manuscript**. **Replace and reset** clears everything made from the old manuscript: the Story Bible and its voice references, notes, bookmarks,
marks, script prep, the pickup list, statuses, editing records, recording checks, Proof findings, comparison results, vocabulary hints, words treated as the same, which rendered file
each chapter uses, and the links to chapter tracks. The audio in REAPER, your rendered files, your voice samples and your
dictionary are not changed. It cannot be undone.

**Chapters** lists every chapter the importer found in two columns, each with a switch to the left of
its name. Switch a chapter off to leave it out of the recording. The chapter's subtitle sits under its
name on a smaller, dimmer line, and the number of words is at the right, level with the name. A heading with a label shows the
label in bold and the chapter's name after it ("CHAPTER VIII. Croquet", "8. Croquet" or "Chapter 8:
Croquet"). The book's title pages and reference material are never listed or asked about: they stay out of the
chapters, and the title and author in them are offered when you set up the credits. The character
suggestions are switches too, each with the number of times the character's first name appears in the
story; **Select all** and **Select none** change them at once. **Review what was found** is always in
view, and under it **Chapters**, **Character suggestions** and, when the importer repaired a heading,
**Repairs** are an accordion in one bordered box: opening one group closes the others. In a window too short
for the whole review, the dialog scrolls as one, so no header or chapter is cut and the last chapter is reachable; the footer
stays in view. A book with hundreds of chapters scrolls its list inside the box, which stops growing at about 22 rem, and the
list's last line fades out while more lies below it. Resting the pointer on a chapter shows how it begins in the sample
under the box, a fixed size so it never jumps, set in the same title and subtitle lines.

The footer has one secondary action, **Back**, and the import itself. The Close button at the top
cancels. Once you press **Import** the import has started and cannot be stopped: **Back**, the Close
button and Escape are off until the app answers. If it has not answered after 10 seconds, a line says it
is taking longer than it should, and you can close the review with the Close button or Escape; the import
may still finish. A message then says how it ended, and pressing **Import manuscript** while it still runs
shows its progress; **Continue in background** or Escape closes that again.

If the import fails, the window says what became of the project and why: **The manuscript was not imported** for a first import, **The manuscript was not
replaced, and nothing was changed** when a replacement failed before anything was cleared, and **The import stopped part way** when something had been
cleared or written by then.

![A replacement that failed: the window says the manuscript was not replaced and nothing was changed, then why](../../images/ui/production-import-failed.webp)

![The import review 10 seconds after Import with no answer: a line says it is taking longer than it should, the Close button is on and Back is off](../../images/ui/production-import-overdue.webp)

**Close when the import finishes** (on by default, an app setting also under Settings, App &
updates) closes the import window as soon as the manuscript is written; turn it off to read the
activity log until you press Close. When the project's Story Bible has no entries yet, the import then builds
it ([Story Bible](story-bible.md#built-after-an-import)) and a message says what it made; turn **Build the
Story Bible after import** off in [Settings](settings.md) to start from an empty Story Bible instead. If your choice for **Close when the import finishes** cannot be saved, the app tries once more by itself and then asks: **Retry** or **Cancel**.

Every dialog in the app can be used from the keyboard. Focus starts inside the dialog (on its
message, outlined when you opened it with the keyboard), Tab and Shift+Tab stay inside it, and the
page behind is hidden from a screen reader until it closes. Escape declines a confirm, and focus
returns to the button that opened it. Clicking the dimmed background closes a dialog that only shows something (the keyboard shortcuts, a
read-only view, a picker that applies each choice at once) and never closes a confirm or a form, so a
stray click cannot discard a decision or typed input. A running job (such as an import) ignores Escape
until it has finished. The red confirm button marks an action that destroys data. A step that
cannot be cancelled (an import while it writes to the project) says
so at the top of its dialog, offers no button while it runs, and shows Close when it finishes.

If the project folder contains a file named `manuscript.docx` or `manuscript.md` and nothing has
been imported yet, the page asks whether to import it. It is only ever an offer — nothing is
imported until you agree, and declining keeps it quiet for the rest of the session. **Import
manuscript** is always available to pick a different file.

![Production - offer to import a manuscript file found in the project folder](../../images/ui/production-manuscript-offer.webp)

Once you confirm, importing runs in the background and reports what it is actually doing — copying
the source into the project, writing the manuscript, adding checked characters to the Story Bible —
in a live activity log, so the progress bar and log always match the real work.

![Production - a finished manuscript import with its real, step-by-step activity log](../../images/ui/production-import-activity.webp)

Once a manuscript is imported you can read it on the [Script](script.md) page.

The first time a project with an imported manuscript loads, and again right after an import
finishes, the page asks you to **Set up the credits** if the opening and closing credits still have
unresolved tokens. The dialog is prefilled from whatever the manuscript's own title page and
copyright line already say, with the source of each guess shown underneath; a field with nothing
detected starts empty. Save only writes the fields you confirm — nothing already set in
[Settings, Credits](settings.md#credits) is changed. **Not now** leaves it for this session;
**Don't ask for this project** stops it until you replace the manuscript. With a field changed and not saved, Escape, the close button, **Not now** and **Don't ask for this project** each ask **Discard what you typed?** first (**Keep editing** or **Discard**); only Save keeps what you typed. While a save is still waiting for an answer, Escape, the close button and **Not now** close the dialog at once and the save carries on (**Don't ask for this project** waits for it). If it then fails, or has no answer after 15 seconds, a message names the book and stays until you dismiss it; **Open credits setup** opens the dialog again with what you typed and says why the save failed. With another book open the message has no button and gives the reason itself. Dismissing it keeps your text: that book's dialog opens with it. Either way, a banner
stays above the figures — and above the [Script](script.md) page's own Opening credits
card — with **Fill in** to reopen the same dialog for as long as a token stays unresolved.

## What next

- [Schedule](schedule.md): whether the book will be done by its due date, and how it pays.
- [Script](script.md): prepare the text you import here.
- [Booth](booth.md): record the chapter Production says is next.

---

[← Navigation](navigation.md) · [Index](README.md) · [Schedule →](schedule.md)
