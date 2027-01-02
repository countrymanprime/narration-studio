[Using the app](README.md) › Booth

# Booth

The Booth is where you record. It shows the chapter's text large, follows your voice through it with a local speech engine, and
starts and stops the take in your DAW (or the built-in recorder). It needs an [imported manuscript](production.md#importing-the-manuscript).
Open it from **Booth** in the navigation, or from **Record in Booth** on a chapter or credits card on [Script](script.md), which
opens it on that chapter. What the Booth is reading is part of its address (`/booth?chapter=…`, `/booth?credits=opening`), so Back
and a link land on the same chapter. The Booth fills the window and follows the app's theme, light or dark.
While the chapters are being read, or for up to three and a half seconds while the Booth waits for the DAW to say which chapter it is on (it says **Opening your chapter…**; a DAW with no chapter selected in it, that has not answered by then, is not linked or refuses is left, and the Booth opens on the chapter you last had open in the Script, else the first chapter with text, and stays there: a late answer from the DAW does not move it), the Booth draws its top bar, text, side panel and footer as grey blocks, and the text appears in their place. If the chapters cannot be read, the page says so instead. The Booth also asks which chapter a running reading session is on and which you read last; it waits no more than three and a half seconds for either, then opens without it. A link to a chapter the list does not have shows the same blocks with the Booth title, **Checking this link…** and **Go to Production** (Esc also leaves) while the chapter list is read once more.

This page is for narrators. [Record a chapter](#record-a-chapter) is the short version; the sections after it describe
each part of the Booth in full, and [If something goes wrong](#if-something-goes-wrong) gathers what stops a take.

## Record a chapter

Before you start: a manuscript is imported, and the project records with REAPER, Audacity or the built-in recorder
([Getting started](getting-started.md) sets these up). The example records Chapter 1 of a book in REAPER.

1. **Open the Booth on the chapter.** On [Production](production.md), **Start session** opens it on the chapter being
   recorded. **Record in Booth** on a chapter's card on [Script](script.md) opens it on that chapter, and **Booth** in
   the sidebar opens it too.
2. **Check the chip at the top right.** It names the recording setup: **REAPER** once connected, with a note such as
   **REAPER · not running** while it is not ready. Click it to open the
   [audio engine panel](navigation.md#the-audio-engine-panel), where you link the project.
3. **The first time you open a chapter, choose its track.** A dialog titled with the chapter's name and "is not linked
   to a track" offers **Link track**,
   with the best match by name chosen, or **Create a new track**, which adds one named after the chapter. Save the
   REAPER project afterwards so a new track is kept. The built-in recorder needs no track.
4. **Press Record** (or Space, or Enter, or a foot pedal mapped to Space) and read. The text follows your voice, dims the
   words behind you, and keeps your place in view. The first take may ask to download the live model; nothing
   downloads until you press **Download model**.
5. **Press Record again to stop.** In a DAW, a **Take saved** message offers **Undo**. The highlight stays on the last word the
   Booth heard, and the next take starts from there.
6. **Fix a mistake as you go.** Roll again (**R**, during a take) is the narrator's retake: the DAW plays a moment of what you read before
   and records again from a chosen word. It rolls from the word you are on: the DAW's cursor goes there and
   recording starts. Click a word to choose where the next take starts; nothing is recorded until you press Record.
7. **Leave** with Esc, which goes to Script. Leaving during a take asks first, and what it asks depends on who started the take.

   - **Which ways out ask.** Esc, the setup chip, a link that opens another chapter, the jump menu (Ctrl+K, **Switch project…** included), Ctrl+, and the other shortcuts that open a page, and the Back and Forward of the browser, the mouse buttons and Alt+Left. For a switch of project the question says **Switching project** stops the take. Closing the window asks too (below), and reloading it shows the browser engine's own question. A Back from the first page the window opened on is not asked, and the take keeps recording.
   - **A take you started with Record** asks **Stop recording?** and names where you are going: "REAPER is recording. Leaving the Booth for Script stops it and saves the take." An address the rail does not own, and Back and Forward, name no page: "Leaving the Booth stops it and saves the take." A link that opens another chapter of the Booth reads "Opening another chapter stops it and saves the take.", and **Stop reading?** names the page too. **Keep recording** stays in the Booth with the take still running. With a panel, dialog or popover open, Back closes it first and asks nothing ([Back and Forward](navigation.md#moving-around-back-and-forward)); a Back pressed while a question is open does nothing.
   - **After Stop and leave.** **Take saved** shows with its **Undo**, as after a plain Stop, and stays up for 5 seconds, or until you move on from the page you land on. In a pickup session it reads **Take saved · 1 pickup marked recorded**, over suspected lines **Take saved · 2 suspected lines added to Pickups**, and both together **Take saved · 1 pickup marked recorded · 1 suspected line added to Pickups**, with one **Undo** ([Undoing a take](#undoing-a-take)). It is an ordinary 5-second message, so it can follow you to the next page for a few seconds.
   - **A Record that is still starting** counts as a take. The question is titled "Leave while a take is starting?" ("Open while a take is starting?" for another chapter), with **Stay** and **Stop and leave** (**Stop and open**). It says the DAW is starting a take, not that it records, and closes by itself if the start ends with no take, leaving you in the Booth with the press's sentence. If the start lands as a take while it is open, it is asked again as **Stop recording?**.
   - **Stop and leave waits for the start to land, then stops it.** The wait for a start and the writing of what the take left behind each give up after 8 seconds; a Stop you had already pressed, and the stop itself, each give up after 27, because a slow DAW that has taken the stop is waited for, as long as the Booth's own Stop is given. A start still out after those 8 seconds is called off instead of reported as a failure, and is stopped if REAPER starts it ([A slow connection to REAPER](#a-slow-connection-to-reaper)). A stop that does not answer ends in **Could not stop the take** below, and a run that is not written in time does not hold you. **Stopping the take…** stays up while it waits, and comes back if you close it and try another way out. A take that the DAW itself reports as ended while it waits leaves with no **Could not stop the take**.
   - **A DAW that stopped answering.** If REAPER stopped answering during the take (the Booth says it can't tell if the take still runs), the question is titled for the page, **Leave for Script?**, not **Stop recording?**, which would claim the take is running. It says "REAPER may still be recording. Leaving tries to stop the take.", with **Stay** (not "Keep recording", which would claim the take is recording) and **Stop and leave**. A link to another chapter, Next chapter, Previous chapter, the chapter picker and a chapter row of the jump menu ask **Open another chapter?** instead, with "REAPER may still be recording. Opening another chapter tries to stop the take." and **Stay** and **Stop and open** (you stay in the Booth, so it does not say leave). A DAW that goes quiet while the question is open, or during the wait, is not taken for an ended take: **Stop and leave** still tries the stop, and the stop's refusal question still asks, because that take may still be recording.
   - **A take that ends while the question is open** (you stopped it in REAPER, with a pedal there, or the DAW's own limit did) changes the question where it is. It says **The take is saved.** when the app knows it was, and **The take has ended.** when it does not. The title is **Leave the Booth for Script?** (the page you were going to; **Leave the Booth?** for Back and Forward), **Open another chapter?**, **Switch project?** or **Close <!-- brand:name -->Narration Studio<!-- /brand -->?**, with **Stay** and **Leave**, **Open**, **Switch** or **Close the app** where the old buttons were. The line about the take key goes, and the take keys do nothing: they never start a take behind the question. For 0.4 seconds no button takes a click, Enter or Space, so a press already on its way does not count. No button is focused. The question never closes by itself. A DAW that stopped answering is not an ended take (above).
   - **A take you started in REAPER** and the Booth follows (see [Starting the take in REAPER](#starting-the-take-in-reaper)) is asked about and stopped like a take you started with **Record**.
   - **The question follows REAPER while it is open.** If REAPER stops answering it is asked again as **Leave for Script?** with **Stay**. If REAPER then answers that it is not recording, the Booth lets go of your take; a take REAPER starts after that is REAPER's, so the question is asked again as **Leave the Booth?** and nothing is sent to stop it. The app never stops a take REAPER started.
   - **Enter and Space** do nothing for the first 0.4 seconds after a question about leaving appears, so a double Enter on a jump menu row does not answer the question that row raised (**Leave while a take is starting?**, **Leave the Booth?**, **Open another chapter?**). **Stop recording?** is the exception: the take key is its answer, so it stops the take at once, inside those 0.4 seconds too, and a double Enter on a jump menu row stops the take unread; only a button you moved to there still waits out the 0.4 seconds. Holding Enter or Space does not answer it either: let go and press again. A key you held to answer it does not go on pressing the button focus returns to (Stop or Record) once the question has closed.
   - **A link to a chapter the manuscript lacks** does not take the Booth away during a take: it asks like any other chapter. A malformed address says what is wrong in a message, is put back to the address the Booth had and is ignored, so ending the take does not turn it into the "could not be opened" card. A second chapter link arriving while a question is open replaces the first, so **Stop and open** or **Open anyway** opens the one asked for last.
   - **When the DAW refuses the stop**, the Booth stays and says **Could not stop the take** with the DAW's words. **Leave anyway** then leaves with the take possibly still recording, the same way from each of those exits. While it records, the header of every other page says so, with a Stop ([Something still running](navigation.md#something-still-running)). From a chapter question it opens the chapter, with no second question: the refusal's button reads **Open anyway**, and **Stay** or Esc on a chapter question puts focus back on the chapter picker.
   - **Changing chapter inside the Booth** during a take is refused: the chapter picker, Next and Previous chapter and the jump menu's chapter rows say "Not while recording. Stop the take first.", whoever started the take. A link that opens another chapter (a Script card, a bookmark) asks instead, and offers **Stop and open**. When REAPER stopped answering it asks the question above instead.
   - **Closing the window** during a take you started with Record asks **Stop recording?**: "REAPER is recording. Closing <!-- brand:name -->Narration Studio<!-- /brand --> stops it and saves the take.", with **Keep recording** and **Stop and close**. The keys, the line about the take key and the 0.4 seconds are the leave question's: the take key stops the take and keeps the window open. While the take is still starting it is **Close while a take is starting?** ("REAPER is starting a take. Closing <!-- brand:name -->Narration Studio<!-- /brand --> stops it once it has started."), and after REAPER stopped answering it is **Close <!-- brand:name -->Narration Studio<!-- /brand -->?** ("REAPER may still be recording. Closing <!-- brand:name -->Narration Studio<!-- /brand --> tries to stop the take."), both with **Stay** and **Stop and close**. **Stop and close** waits for the stop; if it does not happen the question is **Could not stop the take**, with **Close anyway**. Any open popover, menu or list closes first, as Esc would close it, so a bookmark you were typing is saved. With unsaved text as well, the take is asked about first, then the text; an unsaved-text question already open gives way to the take's. A take stopped this way with the Booth not open is saved with its Undo, as the header's Stop saves it, and **Stopping the take…** shows while the app waits. If the app cannot check for a take, it asks **Could not check for a take** ("If REAPER is recording, closing <!-- brand:name -->Narration Studio<!-- /brand --> may leave it recording."), with **Stay open** (focused; Esc does the same) and **Close anyway**; if even that question cannot be shown, the window closes. Pressing the window's close button again while the question is open does nothing more, and if the app's page does not answer at all the window closes after a few seconds and the app asks REAPER to stop. A take started in REAPER is not asked about: closing does not touch it. When you left the Booth with your take still running, the same question is asked, without the take key line.
   - **After a reload** (the app's window reloads itself if the browser engine crashes) the app still knows your take: it opens the Booth on that chapter, and Stop stops the take. It shows it as recording only where it would follow a take: in the linked project with this chapter's track armed.
   - **After you leave and come back** with your own take still running in REAPER, it is still your take and Stop stops it. If REAPER is not recording when the Booth is opened again, the Booth forgets your take, and the next take in REAPER is followed like any other. Away from the Booth it keeps asking too: once the DAW answers that your take is over, the listening that followed it ends and the Booth forgets the take, even if the DAW went quiet for a while in between.

[Recording](#recording) has the detail of each step, [Undoing a take](#undoing-a-take) what Undo can take back, and
[A cold read](#a-cold-read) how to read a passage through without recording it. Recording from the Booth is not
available in Audacity yet.

## The page

The top bar shows the book's name before its tools at the right (cut short when there is no room), so you can see which book is open. In every supported window the bar keeps one row whatever it has to say, so the text does not move: the book's name gives way first, then the chapter's name is cut short. It holds the chapter stepper (previous chapter, next chapter, then the chapter menu with the opening and closing credits; a double click on either arrow moves one chapter, and each further quick click moves one more; a screen reader hears the new chapter's name once, never during a take),
where you are (`¶ 14 of 24 · 57% · ~5:53 to the end`; `At ¶ 14 of 24` once the chapter is recorded to the end), and a chip naming the recording setup (the DAW, or the
built-in recorder). In a window shorter than about 26 rem (416 px), or shorter than 30 rem (480 px) and no wider than 30 rem, the progress line is not drawn (a screen reader still has it), so the side panel has room to read. The chip opens the [audio engine panel](navigation.md#the-audio-engine-panel) over the Booth, as the engine chip does on every other page; the take keeps running. The built-in recorder's chip, like the header's **Built-in** chip, opens Settings > Recording & DAW instead, since it has no DAW to link. The chapter is named by its number and title
(`Chapter 1: Down the Rabbit-Hole`). **Text settings** chooses the font, the same choice as the reader font on
[Script](script.md), the Booth's text size, 24 to 72 px (the same choice as **Booth text size** in [Settings › Appearance & keys](settings.md)), and the **Column width**, **Narrow**, **Medium**, **Wide** or **Full**,
the same choice as **Column width** in [Settings › Reader text](settings.md), drawn by the Script's own reading column: centred in the text area, the width's characters a line or the whole text area, whichever is less, so each choice narrows the text equally on both sides and the column follows the window up to that width; **+** and **-** change the size too, and the Booth opens at the size
and width you last chose. The width is the line length on both pages: **Medium** is 64 characters a line, **Narrow** 48, **Wide** 80 and
**Full** 100, and a line never runs past the text area, so at a large size or in a narrow window two widths can look the same. A change of font, size or width keeps your place: the word you are reading stays at its height, and if you have scrolled away to look ahead, the lines at the top of the view stay. The button at the right shows or hides the side panel, and is drawn pressed while the panel is open; in a window 1280 pixels wide or narrower the panel is a
drawer that starts closed (Escape closes it; with a menu, the jump menu or a question open over it, Escape closes that first, and so it does a hint the keyboard brought up or a note opened from an info icon; a hint that shows only because the mouse rests there goes with the drawer), and the top bar wraps onto a second row when it runs out of room: the status chips, **Text settings** and the
side-panel button move together and stay at the right edge. The chapter picker is as wide as the chapter's name, up to 340 pixels.

![Booth - the Text settings: the font and size of the text you read](../../images/ui/booth-text-settings.webp)

The chip says when the project's DAW is not ready: **REAPER · not linked**, **REAPER · not running**, or REAPER on
its own once connected. Click it to open the [audio engine panel](navigation.md#the-audio-engine-panel), where you link the project; **Recording settings** there leads on to [Settings](settings.md#link-your-reaper-project).

![Booth - the top-bar chip warns REAPER · not linked](../../images/ui/booth-daw-not-linked.webp)

The first time you open the Booth, a guide dims it and shows where **Record** starts, the take keys and the **Keys** button ([First-time guides](script.md#first-time-guides)). A take key closes it and starts the take.

![Booth - the first time it opens: the page dimmed, cards by the current word, Record and the Keys button, with Got it](../../images/ui/booth-first-time-guide.webp)

![Booth - ready to record: the chapter stepper, progress on the top bar, the text with the reading position, the side panel, and Record, the Keys button and the levels in the footer](../../images/ui/booth-setup.webp)

The text opens with the chapter's title, in bold, then its subtitle under it, a little smaller, each on a line of its own and in
the manuscript's own words ("Chapter 7", "Chapter 7: The Road"). These are the first lines you read, and the Booth follows them
like any other line: a take from the start of the chapter starts on the title, the caret moves through it as you say it, and its
words count in the progress line and the pages. A chapter with no subtitle has the title alone, and one with no title starts at
its first paragraph. Reading the heading is optional (see [Suspected lines](#suspected-lines)). It is not a paragraph of the
manuscript: the paragraph numbers start after it, and a bookmark or **Read to here** cannot be put on it (**B** there says so). The credits have no
heading line.

The text fills the middle, fading into the page at the top and bottom edges, with speaker chips beside the lines a character speaks, Story Bible names tinted and the words you
marked on [Script](script.md) drawn in their mark's colour and the line style you chose for it (a tint, a box, or a solid, double,
dotted or wavy underline), as they are on Script; a mark's note shows under its paragraph with a bar in the mark's colour, a **Query for author** note included. Where several marks and names share a word, one keeps its tint (your highlight before a Story Bible name) and each of up to two more draws its own line under the word; with more than that, the paragraph says how many are not drawn ("+1 mark"). Lines never change the line spacing. A
speaker chip takes its character's colour; a suggested speaker's chip is dashed until you confirm it, and a quote nobody is
matched to has a grey dashed **?** chip, by the same rule as on [Script](script.md). The chip's menu lists the entries whose
type speaks. A Story Bible name is tinted in its type's colour here, in the side panel's Reference chip and in the **In this
chapter** chips alike. Lines are left-aligned within the centred column and a paragraph starts at the column's edge, with no indent and a small gap above it, so a page of short paragraphs or
back-and-forth dialogue still shows many lines at the same text size. The word you
are on is marked with a caret; the text scrolls to keep it in view as you read. The mouse wheel and Page Up and Page Down move
the view without moving your place.

### The keys

Hold **Alt** for a moment, or click **Keys** beside the level bar, and each key shows with its name where it acts: what moves the reading just above the line you are on, what goes back along the top of the text, what goes forward along the bottom, and **Record** over its button. Nothing moves, and nothing lies on the line you are reading or the one after it; where a label has no room it is left out, and **All shortcuts** (**Shift** **/**) has the whole list. While **Alt** is down, a key you see does what its label says (**←** is the word back, not the app's Back). Let go of **Alt** and they are gone; after a click on **Keys** they stay until **Esc** (which then only closes them) or **Keys** again. A menu or dialog that opens closes them, and during a take or a cold read nothing shows and **Keys** is not drawn. To give **Keys** a key or a pedal of its own, bind **Show or hide the keys** in [Settings](settings.md).

![Booth - the keys shown by the Keys button: each key with its name where it acts, and Back to top at the top of the text](../../images/ui/booth-back-to-top-button.webp)

### Back to top

To record a chapter again from the start, press **Home**, click **Back to top**, or choose it in the right-click menu or the jump menu under **Transport**. The reading goes to the chapter's first word and that word is your chosen start, as if you had clicked it. Nothing records and no audio is removed. The line beside **Record** says what it will do there (below).

The **Back to top** button shows with [the keys](#the-keys), at the top of the text, once the chapter's first paragraph has left the screen. **Home** works whether it shows or not.

### Where Record will start

The highlighted word is where **Record** starts: a click, an arrow key, **Next phrase**, a find or bookmark jump or **Back to top** chooses it. The mouse wheel, Page Up and Page Down only move the view. When **Record** will do something other than go on, a few words stand right of the clock, before you press:

| Words                                                                                 | The take                                                                                  |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| none                                                                                  | goes on where the recording ends, or where you stopped                                    |
| **Records over ¶ 11** (on a chapter with voice tracks, **Records over ¶ 11 on Hero**) | records over that spot; the old audio is kept as a take                                   |
| **Records over, from the top**                                                        | records over from the start of the chapter's audio                                        |
| **New take, after the last audio**                                                    | goes after the last audio: the place cannot be told, or the audio there would not be kept |
| **New take**                                                                          | is a file of its own (the built-in recorder)                                              |

The Booth looks the place up when you choose it, and again when you come back to the window. A lookup still out after one second shows as **New take, after the last audio**, and a press before the answer is in waits at most that second. A screen reader hears the words as part of **Record**'s description.

![Booth - a word is chosen and the line beside Record says the take records over its paragraph](../../images/ui/booth-back-to-top.webp)

**End** goes the other way: the text goes to where the chapter's recording ends, with no start chosen, so **Record** goes on from there. It is also **Go to where the recording ends** in the right-click menu and the jump menu. It starts no take. With nothing recorded, the row is off and says why, and **End** says the same. In a chapter recorded to the end, **End** lets a start you chose go and puts the text back where the chapter opened; with no start chosen the row is off.

### Finding text in the chapter

**Ctrl+F** opens the jump menu, as on every page. Type two or more letters and the matches in the chapter on screen are listed under **In this chapter**, each with the words around it and its paragraph (**¶ 12**, or **Title** and **Subtitle** for the heading), the same search as on [Script](script.md). Choosing one marks every match in the text, rings the one you chose, and moves your place to it. While a take is recording your place belongs to your voice, so choosing a match only scrolls the text there and the recording is not disturbed; the text returns to your place when you click a word or step, as after the mouse wheel. While a search shows, the jump menu also offers **Next match**, **Previous match** and **Clear the search**.

![Booth after a search for "the": every match in the text is tinted and the chosen one is ringed and being read](../../images/ui/booth-search.webp)

Clicking a Story Bible name, a marked word or a note shows it in the side panel's **Reference**, read-only: the entry, or the
mark with its note and its replies. A word that carries several marks lists every one of them; a note under a paragraph shows that
one alone. A click on another word or on empty space clears it. The side panel also has the suspected
lines of this take, **Last punch**, **In this chapter** (the characters the chapter names or gives lines to, the one with the most lines first, with their voice notes and their
[voice samples](#voice-samples)), **Coming up** (the next names with a pronunciation) and **This session** (how long you have recorded and
how many punches). The tinted names in the text, **In this chapter** and **Coming up** find a name by one rule: a whole word that is a Story Bible
entry's name or alias, spelt as the entry spells it (the speaking types, such as Character, and entries still in Needs Review or Draft are the people in **In this chapter**; **Coming up** looks only at the next phrases). In a [pickup session](#a-pickup-session) the pickup lines come first. Where the panel is a drawer, the text
behind it is dimmed while it is open, and a click on the dimmed text closes it; in a window under 480 pixels wide the drawer
takes the whole width.

The footer has one **Record** button with **Record options** attached to its side (the caret that opens a choice for what the button does, the
microphone in use and two sliders). The take's timer follows it, and in a chapter that records on voice folders the
[voice control](#recording-each-voice-on-its-own-track) sits to its left. A level bar and the room tone of that microphone are at the
right, with **Keys** beside it ([the keys](#the-keys)). In a window 1024 pixels wide or wider, when Record cannot start a
sentence between the controls and the level bar says why, with **Check again** beside it; a narrower window draws no sentence and
says it as a message, so no row is added. When the text cannot follow your voice, **Record options** wears a dot and its hint says the reason (a long one is cut short); if the
listening failed, a message says it too. Neither moves the text you are reading.

The room tone is the level of the room when nobody speaks. The app measures it whenever it listens to the microphone: during a
take, and for as long as the Booth shows, with **Record options** closed or open. The level bar beside it follows the microphone the same way. Once it has heard five seconds, it takes the quietest tenth of the last twenty seconds,
which is the pauses between your phrases while you read and the room itself while you are silent. It keeps the last value for each
microphone, so the chip still shows it after you close **Record options**, record nothing for a while, or restart the app. It reads
**Room not measured yet** until something has measured that microphone; stay quiet for five seconds with the Booth open to measure
it. Point at the chip to see why it has no value. A muted or unplugged input (digital silence) is not counted as a room. If the app cannot read the value, the chip says
**Room tone unavailable**.

![The Booth footer with the room tone kept for the microphone](../../images/ui/booth-room-tone.webp)

In **Record options**, **Monitor level (output)** sets how loud the DAW plays back to you (0 to 100, 70 is its normal
level; REAPER's first hardware output, so the files you render are not changed). **Input level** is shown but off, with the reason:
no DAW can set an audio interface's input gain, so set it in your interface's own control panel.
With REAPER, each slider has REAPER's own meter under it, read four times a second for as long as the Booth shows, so they are already moving when you open the menu. Under **Input level** is
the level of the first track armed for recording in REAPER, with that track's name; with no track armed the menu says so, because
the app never arms a track just to measure it. Under **Monitor level (output)** is what REAPER plays out, which moves while it plays,
records with monitoring on, or monitors the armed track. If REAPER stops answering for two seconds, the meters say how long ago
they last heard it instead of showing an old level. The meters and the monitor slider show whenever REAPER is linked and answering;
while it is not, each says why in REAPER's own words. No setting turns them on.

**Punch** shows the lead-in you hear before a punch. With REAPER it is REAPER's own pre-roll, the one the punch really uses, in
one line: whether it is on and its length, for example **Pre-roll off · 2 measures (4.0 s)**. The seconds are the measures at the
tempo at the edit cursor. Press the **i** beside it (or Tab to it and press Enter) to read what it does under the line: with pre-roll on, REAPER plays from the
bar line at or before that many measures before the word, then records from the word; with it off, a punch records from the word
with no lead-in. Change it in REAPER: "Pre-roll: Toggle pre-roll on record" turns it on or off, and it applies to every project.
The menu reads it again when you come back to the window. It needs no switch: the app only reads it.

![Booth - the pre-roll's info note: what REAPER's pre-roll does and where to change it](../../images/ui/booth-levels-menu-preroll-about.webp)

With a DAW that has no pre-roll of its own, **Punch pre-roll (seconds)** sets how long before the word **R** starts the DAW (0 to
10, in half seconds), for every project on this computer. It is the same setting as **Punch pre-roll** under Recording & DAW in
[Settings](settings.md). The built-in recorder does not punch, so the menu has no Punch part.

![Booth - the Record options menu: the input level, the microphone the text listens to, and REAPER's own meters and pre-roll](../../images/ui/booth-levels-menu.webp)

![Booth - the Record options menu: REAPER's own pre-roll in one line, read from REAPER](../../images/ui/booth-levels-menu-preroll.webp)

## Recording

Press **Record** (or Space, or Enter, or the numpad's Enter, or a foot pedal mapped to Space) to start a take, and again to stop it. Those keys do what the main button says: while **Main button** is set to **Cold read** (see [A cold read](#a-cold-read)), they start and stop a cold read instead of a take. These keys start or stop the take whatever has focus: a focused button does not take them. The one difference is an open picker (a menu or a list: the chapter, voice and speaker lists and the right-click menu): there Enter and the numpad's Enter choose the highlighted item and never start or stop a take, while Space still does (see below). Shift+Enter and Shift+Space are not the take: they press the focused control, which is how the keyboard opens a button such as **Record options**. The shortcut sheet (**?**) lists them as **Press the focused control** (Settings does not, since there is nothing to rebind). Record arms only the chapter's
track. It starts where your last take on that track stopped, as long as REAPER's edit cursor is still there. Otherwise it starts at
the end of the last item on the track, so a take never records over audio from a place you did not choose.

While any take is recording, whether the Booth started it or you started it in REAPER, Windows is asked not to turn the display off or put the computer to sleep, and is let go the moment the take ends, REAPER goes quiet or you quit the app. A cold read is not a take, so it does not hold the screen awake. Only Windows is asked: on other systems the Booth leaves the computer's own idle timers alone. With Audacity, or with REAPER's connection status turned off, the app cannot see a take recording, so it holds nothing then either.

Stop leaves you where you stopped. The highlight stays on the last word the Booth heard, and the next take, **Resume** and a cold
read start from there. In REAPER the edit cursor stays at the end of what you just recorded, whether you press Stop in the Booth or
in REAPER. REAPER on its own would put it back where the recording began, so the app moves it to the end itself and changes none of
REAPER's preferences. Going back is always your own choice: click a word, or roll again (**R**) during a take.
Audacity cannot record from the Booth yet. The built-in recorder has no edit cursor, so only the highlight stays.

Once a take has stopped, a message offers **Check recordings** for the chapter, which opens [the same check](production.md#checking-a-chapters-recording) the other pages run. It is only an offer: it goes after ten seconds, nothing is checked until you press **Check** in the dialog, and it is not shown while a take is recording or when the DAW cannot check.

When Record cannot start, it looks off and the footer says why (in a window 1024 px wide or wider, with **Check again** beside
it), and a message says it once, with no button (below 1024 px the message is the only words, so no row is added under the
text). The app keeps checking, so the message goes when Record works again. The footer's **Check again** answers once REAPER has been read again, even when nothing has changed, with when it was checked; if something could not be read, or has not answered after 20 seconds, it says so instead. You can still press Record: the press opens the dialog that
fixes the problem, or, when there is nothing to fix from the Booth, a message that says why. Nothing
records, and the app does not start listening or play the start tone first. A refusal the DAW gives at the press (a full disk,
REAPER not confirming in time) is a message too.

### A slow connection to REAPER

On a slow connection to REAPER a take can take a while to start. **Record** shows it is busy from the press, and after a
second a message reads **Waiting for REAPER to start the take. Press again to call it off.** The message stays until the
take starts or the start ends, the take timer counts from then, and the highlight stays where the take begins until then, and words read while it waits do not move it: the text follows from what you read once the take runs. What
is heard before the take exists adds no suspected lines. One press starts one take. **Stop** shows it is busy the same way until
REAPER answers, and another press does nothing meanwhile.

The **REC** pill in the top bar shows from the moment the Booth hears that REAPER records, with or without a message on
screen. While a **Stop** waits for REAPER, and while the Booth stops a take you called off, it reads **REC · stopping**.

![Booth - a take on a slow connection to REAPER: Record is busy and a message says the Booth is waiting for REAPER to start the take](../../images/ui/booth-start-waiting.webp)

- **Calling a start off.** The first press starts a take. A further press more than a second later calls the start off,
  whatever it is still waiting on (a voice still changing, the checks before the start, or REAPER): a take key (Space, Enter, the numpad's Enter or a foot pedal) or the busy **Record**
  button, which a screen reader names "Record, starting. Press to call it off". **R** pressed again does the same, in Cold read
  mode too, since with no take running **R** is Record. A message says so and stays until REAPER answers;
  the button is then named "Record, called off. Press to start the take after all", and pressed again before REAPER is seen
  recording, the start stands. Once REAPER records a take you called off, the message reads **REAPER started the take you
  called off. Stopping it…**, and the Booth stops it. It then says **REAPER had started the take you called off, so the Booth
  stopped it. The short recording is kept in REAPER.** The next press starts a take, however soon. Called off before REAPER had
  the start, nothing is recorded, and the next press more than a second later starts a take.
- **Leaving during a start.** **Stop and leave** waits up to 8 seconds for the start. Past that the take is called off, you
  leave, and the Booth stops the take if REAPER starts it. The message says so on every page until REAPER answers. Open the
  Booth again meanwhile and **Record** stays busy, and a press starts nothing.
- **When the Booth cannot tell.** If REAPER takes the start and never confirms it, a message says the app cannot tell
  whether the take started. The app asks REAPER by itself until it knows (after 2 seconds, 10 seconds, then each minute, and
  when the window comes back), and the message then says what is true: **REAPER is not recording now.**, or that REAPER is
  already recording this chapter's take, which the Booth then shows with **Stop**. The app has left a stop for REAPER to
  read, however long that takes. Pressing **Record** or a take key meanwhile asks REAPER first: it stops the take if one is
  running, and starts one if none is. The app stops nothing by itself, because it may be a take you started in REAPER. **Stop** stops it, whoever started it.
- **Stopping a frozen REAPER.** A stop REAPER has not read in time is left for it, so the take stops when REAPER answers
  again. Closing the app with a start or a take out leaves the same stop.
- **A voice key.** A take that a voice key asked for waits at most one second for the voice, then starts, on the voice the
  project has if the one asked for could not be set. A voice key pressed while a take is already starting changes nothing, and
  the message says **A take is starting. Choose the voice once it has started.** (With a start called off, the called-off
  message stays instead.)

Words you have read are dimmed one at a time, not by line or sentence: as the caret moves, every word before it turns grey, in the
sentence you are reading as well as in the ones behind it. The word you are on and everything after it stay in full colour, so the
text reads as a bright stretch ahead of a grey one that grows with you. A click or an arrow key that moves the
caret back brightens those words again.

![Booth - six seconds into a take: the words before the caret are dimmed one by one and the text follows the voice](../../images/ui/booth-following.webp)

A chip on the top bar names a chapter with no track, or another project open, and opens its dialog again. Narrower than 1280 px the chip is a dot, and hovering or focusing it says its words. While it is up the
footer does not repeat the reason, and the setup chip on the top bar warns too (**REAPER · no track**, **REAPER · several tracks**, **REAPER · track missing**, **REAPER · other project**, **REAPER · not connected**, **REAPER · not armed** when no track is armed to record on, **REAPER · recording elsewhere** while REAPER records a take the Booth does not follow (another track is armed, several are, none is, or the Booth could not read which; the tooltip says which; in a window narrower than 1180 pixels the chip says only **REAPER**, beside the **REC** pill), or **not running** for a DAW that is not running):

- **Not linked to a track.** The chapter has no track in the DAW project, or several (the chip then reads **Linked to several tracks**), or the track it was linked to is no longer in the project (**Track missing**, as in the audio engine panel; **Folder missing** and **Linked to several folders** in a Voice folders project, where every word says folder). The dialog opens by itself the first
  time you open the chapter, and again each time you click Record or press Space. Enter (and the numpad's Enter) opens nothing: it says why no take started, in a message with **Show details**, which opens the dialog. The Booth reads the project's tracks in the background as soon as it knows the chapter, and the
  dialog waits for them (a moment at most, with the **Not linked to a track** chip on screen) so it opens with them to choose from; if they are still being read, **Link track** says so on its tooltip until they arrive. It offers two fixes:
  - **Link track**: choose one of the project's tracks (the best match by name is chosen for you). A track linked to another
    chapter says so, and linking it here moves it.
  - **Create a new track**: REAPER adds a track named after the chapter at the end of the project and links it. With no tracks
    to choose from, this is the main button. Save the REAPER project afterwards so the new track is kept; the message after
    creating it reminds you.

  In a project whose layout is **Voice folders** ([Settings](settings.md)) the same messages say folder: **Not linked to a folder**,
  **Link folder**, **Create a new folder** (REAPER adds a folder named after the chapter with its tracks in it, below), the chip
  **REAPER · no folder**, and a message after creating it ("Folder created in REAPER and linked. Save the REAPER project to keep it."). Record then records on that Narrator, and the voice control lists it, before you save the REAPER project.

  Above **Create a new folder** the dialog lists what the folder is made with, in this order: the **Narrator**, which is always made, the
  project's known voices, and **Extras**, a track for sound that is not a voice (a crowd, a door, music). Untick any voice or Extras to leave it out;
  with two or more voices **All N voices** ticks or clears them together, and a long list scrolls inside its own box so the buttons stay in view. What
  you leave out is remembered for the next chapter, and a voice that appears later starts ticked; the same list is a row in [Settings](settings.md).
  Extras is not a voice: the Booth never arms it and the chapter's record progress does not ask for a take on it (a project that already gives characters to a track named Extras keeps it as a voice, so nothing already set up changes). The list holds up to 60 voices, and a line under it says how many more are not listed. What you tick in this dialog is remembered when you press **Create a new folder**; closing the dialog without creating leaves the last remembered choice (the Settings row keeps a tick as you make it). The list is read again when you press **Check again** or return to the window, and keeps your ticks. (The Engine panel's **Create a folder
  for this chapter** button makes the folder with the choice you made last).

  ![Booth - the Chapter 1 is not linked to a folder dialog in a Voice folders project, with the list of what the new folder is made with above Create a new folder](../../images/ui/booth-record-unlinked-folders.webp)

  Either way Record is ready at once. If the DAW cannot add the track (REAPER is recording or not connected), the dialog says
  why and links nothing. Audacity 3 adds the track too; Audacity 4 has no scripting, so there the dialog says to add the track in Audacity and link it.

  ![Booth - the Chapter 1 is not linked to a track dialog, with the project's tracks, Link track, Create a new track and Check again](../../images/ui/booth-record-unlinked.webp)

  ![Booth - the dialog closed: the Not linked to a track chip on the top bar, which reopens it](../../images/ui/booth-record-unlinked-closed.webp)

- **REAPER is not connected.** (the toast and the dialog's title say the same, whether REAPER is closed or has stopped answering). The app records in REAPER through its bridge, a small script
  that runs inside REAPER. You load nothing: the app puts the bridge in REAPER's Scripts folder by itself, and REAPER starts it
  each time it opens. When REAPER opens with the chapter's project, the app connects and Record turns on. When the project opens
  in the app and REAPER is not running, the app opens REAPER on the linked project by itself. Until it connects, a toast
  says so ("Connecting to REAPER…" for the first few seconds, and "Starting REAPER…" while the app opens it, for up to 90 seconds), and a dialog opens by itself once, only if REAPER has not come up by then. While the app is playing something it does not open: the toast's **Show details** opens it. Where **Open in REAPER and connect** can be used, the dialog's first line reads "REAPER is not running or not connected. Start it here; the app connects by itself." The X
  closes it, and the toast's **Show details** (said again when you close the dialog, for about twelve seconds) or a press of Record opens it again. Nothing is drawn above the footer for it. The dialog gives the host's reason, what still works, and what
  the app does. **Open in REAPER and connect** opens the linked project in REAPER, or connects the REAPER you already have open.
  If no REAPER project is linked yet, **Start REAPER** is off and **Link project file…** is the main button: it is the same link action as the one in [Settings > Recording & DAW](settings.md), and every page follows it without a reload. A refusal or a start that never
  answers is written in the dialog. The Booth never offers the built-in recorder while REAPER is linked.

  ![Booth - the REAPER not connected dialog, with the two steps, Open in REAPER and connect and Check again](../../images/ui/booth-record-setup.webp)

  ![Booth - the dialog closed: nothing is drawn for it above the footer; Record stays off, and the toast's Show details or a press of Record reopens it](../../images/ui/booth-record-connect-closed.webp)

  ![Booth - the app opening REAPER on the linked project: a Starting REAPER toast with Show details, nothing above the footer, and no dialog](../../images/ui/booth-record-starting.webp)

  The dialog says what it is waiting for ("Waiting for REAPER to connect") and when the app last looked ("Last checked 4 s
  ago"). The Booth asks again by itself every few seconds while it waits, when you come back to its window, and when you press
  **Check again**. If REAPER stops answering, the dialog says it cannot tell instead of showing an old answer as fact.

  If the app is busy (an import, a Story Bible save or build, or a download is running) when REAPER starts and hands over its project, the app
  keeps the project it has and says so in the dialog, which opens again for it. Finish or cancel what is running, then press
  **Open in REAPER and connect** again.

  ![Booth - REAPER started from the dialog, but the app was busy and turned its project away: the dialog says so and what to do](../../images/ui/booth-record-turned-away.webp)

- **REAPER has a different project open.** REAPER answers, but the project it has open is not the one linked here, so a take
  would not land where the book expects it. The dialog opens by itself (once any dialog, menu or popover you have open is closed), and again when you press Record.
  **Open this book's project** brings the linked project in front in REAPER: the tab that already holds it, or a new tab. Your
  other project stays open and unchanged, and no take starts by itself. If it cannot (REAPER is recording or playing, the file
  is not where it was, REAPER does not answer), the dialog says why; a missing file turns the button into **Find the file…**, and
  no answer into **Retry**. While REAPER records, the button is off, and so it is when REAPER took the request and has not confirmed it. If REAPER asks something of its own while it loads (missing
  media, for example), answer it there; after ten seconds the dialog says REAPER has not opened it yet, and stays up while REAPER is silent. **Link the open project** opens the project
  picker (choose the file REAPER has open). **DAW settings** shows which file is linked. The setup chip on the top bar reads
  **REAPER · other project**. The Booth also asks again every few seconds while the chip is up. Otherwise it hears another project opened at once when REAPER's script reports its track list, and asks by itself once a minute; with an older script it asks every 15 seconds, because
  REAPER then sends no message when another project is opened. The dialog says what it waits for and when the app last looked.

  **Link the open project** is the same action as the link button in the audio engine panel and in Settings: only one file picker is open at a time, so pressing it while another is open does nothing.

  ![Booth - REAPER has a different project open: the dialog offers Open this book's project, Link the open project and DAW settings](../../images/ui/booth-record-other-project.webp)

  When REAPER already has a take running that the Booth does not follow (another project open, or this chapter's track is not the
  only one armed), a press of Record says so as a message with the reason: "REAPER is already recording on another track. Stop it there first." (or "with several tracks armed", "with no track armed", or "REAPER is already recording, and no project file is linked. Link one first."). With another project open the sentence about the project adds "REAPER is recording a take now.", and the dialog says so too. Record is ready again as soon as the
  problem is fixed, without a restart.

  A message floats over the reading, above the footer, and is never drawn over Record, the chips or any other button: it moves sideways or up to stay clear of them, or waits where no spot is clear, and the page does not move when one shows. Up to three messages stack, errors first, then a message with **Undo**, then the others, the newest first within each (so **Take saved** stands above the offer to check that recording, and `F6` reaches it first); more wait with a **1 more** count on the top one, and a message that shows stays until its time is up or you close it, unless a message of a higher rank needs its place (an error over any other, the newest **Undo** over an older notice) or the page leaves it no room clear of the buttons, when it waits again. In a window less than 700 px tall one message shows at a time, so the stack stays off the line you are reading. **Take saved** shows your Undo key beside its **Undo** (`Ctrl+Z` unless you changed it). **Undo** on **Take saved**, or `Ctrl+Z`, takes the take back, shows **Removed the last take.**, puts focus back on Record when it was there, and takes away the offer to check that recording. With focus in a message, `Esc` closes that message and the Booth stays open; `F6` moves focus to the top message, and again to the next. The same sentence is one message however often it is asked
  for, and a message about REAPER starting goes as soon as Record is ready.

### Recording without a DAW

A project can record with the built-in recorder instead of a DAW: choose it in [Settings](settings.md) > Recording. It records on
Windows only. The setup chip reads **Built-in**, Record needs no track or DAW project, and each take is saved as a new audio file
in the project's `Recordings` folder (`Take 001.wav`, `Take 002.wav`, …); an earlier take is never overwritten.

![Booth - a project that records with the built-in recorder: the chip reads Built-in, and Record is ready with no track to link](../../images/ui/booth-builtin-setup.webp)

- **The microphone.** The take records on the microphone you chose in **Record options**. With none chosen it uses the one the project
  last recorded with if it is still plugged in, then the only one the computer lists. **Record options** names that same microphone, so
  what it shows is what the take records on. With several listed and none chosen, **Record options** shows **Choose a microphone…** and
  Record says **Choose the microphone in Record options, then press Record**; with none listed it says **No microphone found** and why. A microphone Windows
  will not let the app open (another program has it, or the privacy setting blocks it) is refused in the recorder's own words and
  nothing records.
- **The recorder's own level.** While **Record options** is open, its **Input** meter shows the level the built-in recorder hears on the
  microphone chosen under it, before a take and during one, and the line under it gives the peak (**Peak −14.2 dB**). No file is
  written. Choosing another microphone moves it to that one; a microphone the recorder does not list is not metered. The recorder
  lets go of the microphone when you close **Record options**, leave the Booth or press Record. While the app is in the background the meter
  is paused, and the line under it says so. If the recorder refuses the microphone, or does not answer within 15 seconds, the line
  says **The meter did not start.** with **Check again** beside it, and a message gives the recorder's reason.

  ![Booth - the Record options menu with the built-in recorder: its Input meter is the recorder's own level](../../images/ui/booth-levels-menu-builtin.webp)

- **A take.** Record becomes **Stop** and the **REC** pill shows, as with a DAW.

  ![Booth - a take recording with the built-in recorder: Stop in place of Record and the REC pill beside the Built-in chip](../../images/ui/booth-builtin-listening.webp)

- **A take that ends by itself.** If the microphone is unplugged or the disk fills, the take stops and a message says why and
  that its audio is kept in the project's `Recordings` folder (a take cut short keeps a `.partial` name and is listed as
  unfinished). Record is ready for the next take.

  ![Booth - the built-in recorder's take ended by itself: Record is back and a message says its audio is kept in the project's Recordings folder](../../images/ui/booth-builtin-take-ended.webp)

- **Leaving.** Leaving the Booth during a take asks "Stop recording?", as with a DAW. Reloading the window during a take picks the
  take up again, and Stop still stops it. Closing the window asks **Stop recording?** too.
- **A chosen start.** A DAW that cannot punch in, the built-in recorder among them, cannot record over the phrase you chose by clicking it.
  Marking records nothing, and the line beside **Record** says where the take will go (see Where Record will start): **New take** with the built-in recorder, **New take, after the last audio** with another DAW. Pressing Space, **R** or Record again while a press is looking the phrase up joins that press. A lookup that fails or does not answer within one second does not stop the take: it goes after the last audio.
- **Not yet.** **R** (roll again) is not available with the built-in recorder, and the footer's Record options cannot set an audio
  interface's input gain: set it in the interface's own control panel.
- **Where the takes go.** The Booth does not link a take to its chapter. Assign it in the native takes of the
  [chapter view of Proof](proof.md#the-chapter-view), which is also where the keeper is chosen.

### Starting the take in REAPER

You can also start the take in REAPER itself. When the project REAPER has open is the linked one and this chapter's track is the one armed, the Booth treats it as a take: it starts listening, the text follows your voice, the REC pill (it reads **REC · REAPER**, so you can see whose take it is) and the clock show, and Record becomes Stop. The clock counts from the moment the Booth found the take, and the passage map starts where REAPER's play head was when the take began, if the Booth heard it start, or where it was when the Booth found the take. **Stop** stops it and saves it as usual, and leaving or closing the window offers the same stop. **R** and the voice keys wait for the take to end: they say "Stop this take first, then roll again." and "Stop this take first, then change the voice." Adding a voice, a cold read and playing a voice sample are off meanwhile ("Not while recording. Stop the take first."). At the end of the chapter the listening stops by itself and REAPER keeps recording; the page keeps showing Stop and the REC pill, with nothing listening, until you stop the take in REAPER. While REAPER records, the Booth only reads from it: it does not move REAPER to the chapter, arm or select anything until the take is over. When you stop the take in REAPER, a short message says "The take ended in REAPER." (a take that read over suspected lines or pickups says "The take ended · 1 pickup marked recorded" with its **Undo**, not "Take saved", since the app did not save it); the take is not in the app's undo history, since the app did not start it.

![Booth - a take started in REAPER and followed: Stop and the REC · REAPER pill, Stop in place of Record](../../images/ui/booth-take-in-reaper.webp)

If another track is armed, several or none, or another project is open, the Booth does not follow the take. The **REC · REAPER** pill still shows that REAPER records, the setup chip says which, and so does the sentence under Record ("REAPER is already recording on another track. Stop it there first."); with another project open the dialog says REAPER is recording a take now. The Booth does not arm a track while REAPER records a take it did not start: it arms the chapter's track once, when that take ends. If REAPER starts recording another track or has another project open while the Booth follows a take, the Booth stops listening and says so in one sentence ("REAPER is recording another track now, so the Booth stopped listening."); REAPER keeps recording and the pill stays. The sentence stays up while the Booth is not listening, and nothing says the take ended: no **Take saved**, no offer to check the recording. When the linked project is open again and this chapter's track is the one armed, the Booth follows the take again.

If you stop a take in the DAW itself, the Booth sees it and says so, and Record is ready for the next take. If the word of that stop is lost, the Booth finds out by asking: it ends the take after two answers in a row that the DAW is not recording (within about eight seconds), so one wrong answer does not end a take the DAW is still recording. If REAPER stops
answering mid-take, the Booth says it can't tell if the take still runs, and to check REAPER, instead of keeping a REC
pill it cannot vouch for. Another project opened in REAPER mid-take does not stop it: for a take you started with Record the footer says what changed, and for a take the Booth follows from REAPER the Booth stops listening (above).

![Booth - a take recording: Stop in place of Record, the REC pill beside the setup chip and the take counted in This session](../../images/ui/booth-listening.webp)

While a take runs, Record becomes **Stop**, a **REC** pill shows beside the setup chip and the timer counts. The timer is the
clock's: a window that slept or sat in the background shows the true time when you look at it again. A question that holds the
reading ("Stop recording?", a menu) does not stop the DAW: the pill then says **REC · reading paused** and the timer goes on. The
chapter cannot be changed until you stop, and the chapter arrows and the chapter list say so when you hover or focus them. Nor can it be changed while a take is still starting (the arrows say "Not while a take is starting."). A link to another chapter (a Script card, a bookmark, Back) asks the same leave question while a take is starting as while one records. A screen reader hears nothing when a take starts, so the Booth never speaks into an open microphone (turn on **Start tone** in [Settings](settings.md) for a beep before each take); once the take stops it says "Stopped. Recorded 00:42." When listening reaches the last word of the chapter and stops, the take stops with it and a message says
**Take saved**. Reading on past the end keeps the take running.

### Undoing a take

When you stop a take in a DAW, a message says **Take saved** with **Undo**, and the take is in the [undo history](navigation.md) as
"Recorded a take of <chapter>", so `Ctrl+Z` or Undo in the jump menu reaches it from any page. Undo takes the take back in the DAW, as
its own Edit > Undo would: the recorded audio is gone, and an earlier read the take split is whole again. The take's length also leaves **This session**, however you undid it. After you undo a take, in the app or with the DAW's own Edit > Undo, the words the Booth followed during it no longer count as recorded, so **Recorded through** goes back and the chapter opens where the audio ends; words another take read still count. The app sees an Undo made in the DAW when you come back to its window, a moment after the page has drawn. It knows a take is gone by its audio file: if the track holds a file it cannot account for, such as a glued item, it takes nothing back. When the take's audio is on the track again, after a Redo or after you undo a newer take recorded over it, its words count again. A take you started in the DAW is not seen this way when you undo it there; Undo of it in the app takes its words back. The app remembers its takes until you close it or change project. It works only while the
take is still the DAW's last action. Once you change something in the DAW after it, Undo leaves the take alone and says to use
Edit > Undo in the DAW. On a slow connection Undo waits for the DAW's answer, which can take most of a minute, and says it is waiting; if the DAW never says whether the take is still its last action,
nothing is undone and you can try again. If the DAW took the undo and did not confirm it, the app does not send it again: look in the DAW, and use Edit > Undo there if it is still needed. A take you started here and stopped with the DAW's own Stop button is in the History too, and Undo takes it back. So is one you stop there after leaving the Booth: the message comes to whatever page you are on. A take you start and stop in the DAW itself is not in the app's History, and neither is a built-in
recorder's take; its file stays in `Recordings`.

In a pickup session, or over suspected lines, the one message also says what the take marked and added (**Take saved · 1
pickup marked recorded · 1 suspected line added to Pickups**). Its **Undo** takes all of it back, the lines first and the take
last, then says what it did (**Removed the last take in Chapter 1: Down the Rabbit-Hole. 1 pickup is open again and 1 suspected line was removed from Pickups.**). If
the DAW will not take the take back, the lines are still taken back, and the message says why the take was left and what was
taken back.

`Ctrl+Z` and the undo history take the same things back one at a time, and the message changes to match: **1 suspected line
removed from Pickups. The take is kept.**, then **1 pickup is open again. The take is kept.** with **Remove the take**, then
**Removed the last take in Chapter 1: Down the Rabbit-Hole.** These messages share one place with what any other undo says (**Undone: …**), so the newest replaces the one before.

![Booth - a take just stopped in the DAW: Record is back and the Take saved message offers Undo](../../images/ui/booth-take-saved.webp)

**R** rolls again. With a take running it records again from the word you are on, keeping the earlier audio as a take. With no take running it is Record: it starts the take from where the text shows (the next paragraphs say how the Booth finds the spot), so you never press Record first. The only lead-in is the DAW's own pre-roll (see **Punch** under Record options); the
Booth adds none. With no take running, the spot is where that passage was recorded before, found in the last recording check and the DAW's items (on a Voice folders project, on the voice that read it, which becomes the voice for the take), and the take records over exactly that spot, as the line beside **Record** said; where REAPER's **New recording that overlaps existing media items** option would not keep the old audio as a take (it trims, or uses lanes), or the track uses fixed item lanes, or the app's script in REAPER is too old to say, the take goes after the last audio instead and the Booth says so ("Recording a new take of ¶ 3, after the last audio."); a passage nobody recorded continues from the end of the chapter's audio on every voice. **A press always starts a take.** When the Booth cannot tell where the passage was recorded (the chapter has not been checked, it changed since its last check, the word is not in that check, part of the passage was cut, two voices read it, or the lookup fails or does not answer within one second), the take starts after the chapter's last audio, which records over nothing. The Booth says "Recording a new take of ¶ 12, after the last audio." only where the line had not already said it. The same when the voice that read the passage cannot be set: the take records on the voice chosen now. The mark is let go, so the next **Record** goes on as usual. A chapter with nothing recorded just starts, with no message. To record over the marked word after all, run the recording check in Proof and press again. Only a DAW that cannot record refuses the start, with its own sentence. To take from the end instead, press **End**, then **Record**. From the press until the take starts, **Record** shows a spinner. Pressing Space, **R** or Record again on the same start meanwhile waits for the same answer and starts nothing more. Where the DAW can punch, while a take is starting, the arrow keys, **Next phrase**, **Back one phrase**, a click on a word, **N** (next pickup) and a jump to a bookmark are ignored too ("A take is already starting, so the reading stays where it is."): the take records at the spot the press chose, so the text stays there. A find jump only scrolls to the match and leaves the reading where it is. They work as before once the take has begun or the start was refused. If you leave the Booth or change chapter while it waits, the press is dropped and no take begins. No wait in a press lasts for ever. The lookup gives up after one second and the take starts; each other wait ends with one error message and **Record** free to press again, as the check that the DAW has the linked project open ("REAPER could not confirm the open project in time, so no take was started."); the choice of the voice a passage was recorded on gives up after one second (the take then goes after the last audio, on the voice chosen now). Starting the listening gives up after 45 seconds: a take REAPER recorded meanwhile is kept, unfollowed (see above); with the app's own recorder no take starts and the Booth says "The take was taken back because the text could not follow your voice in time.", and the DAW's own start after 90 seconds, 35 seconds when the app's own recorder is the engine ("The Booth gave up waiting for REAPER, so it cannot tell whether the take started."). If the DAW starts recording after the Booth gave up, that take is stopped, so the DAW is not left recording behind a take you cannot see; what it recorded in that time stays in the DAW's project. The check that the live model is on this computer never ends a press: a model it found there is not waited for again on the next press (the list is read again behind the press), and a check that has not answered after 54 seconds (the time to read every model in full on a slow disk, once) lets the take go on, since starting the listening says so when the model is missing. A check that gives up never opens its download question afterwards, for a cold read as for a take, so no question appears over a take you started. A press that waits for a voice you have just chosen waits at most one second and never ends without a take: if the choice is refused or not answered in time, the take starts on the voice the project has, and the Booth says which when it is not the one you asked for ("Recording on Narrator. Hero could not be set."). A choice that answers after the take has started does not move the take. A Stop the DAW has taken is waited for, so on a slow DAW the take ends when the stop lands and nothing is said meanwhile; a DAW that is closed or never took the stop says so within about 3 seconds. A Stop the DAW took and has not confirmed after about 23 seconds says "REAPER took the command but did not confirm it in time, so what it did may not match. Check REAPER." (the take may still be recording, or may stop a moment later; pressing Stop asks again). If the app itself gets no answer at all, the Stop gives up after 26 seconds ("Stop did not go through: REAPER did not answer in time. Check REAPER before pressing again."). The stop of a take dropped because its listening failed gives up after 26 seconds too, and taking that short recording back after 29: the Booth then says "The take could not be stopped: REAPER did not answer in time. Stop it in REAPER." or the same for taking it back, and Record is free again. A stop that answers after it gave up leaves that short recording in the DAW, where you were told to look. A roll the DAW never answers gives up after 8 seconds too ("REAPER did not answer the roll. The take may still run; check REAPER, then roll again."), and **R** works again. A roll that lands after that is never answered by the Booth stopping anything, because it cannot tell that recording from your own take: it says "A late roll has landed, so REAPER may be recording and a take may have been cut. Check REAPER." (the same short sentence whatever else the Booth can tell of your takes). It replaces the "did not answer the roll" sentence, which goes by itself when the take ends or you leave the Booth. A roll that answers inside its limit after you pressed Stop, left the Booth or started a newer take says the same sentence and logs no punch, moves nothing and does not say "Rolling again", because the DAW's roll stops, moves and records again and may have left it recording. A roll that fails outright says "Rolling again did not go through: ..."; one that fails or is refused when no take records says nothing, and a roll that times out after REAPER already ended the take does not add that the take may still be recording. A refusal that lands while a take records is said without blaming that take ("A roll the Booth stopped waiting for was refused, so nothing was rolled: ...") and not at all after a later roll went through. When the Booth itself stops a take (its listening failed, or you chose **Stop and leave**), it does not also say that REAPER stopped recording: only the stop you were told about is said; if that stop does not go through, a take that ended meanwhile is said as usual. Each wait that hit its limit is written to the run log as `ui.record.limit` with the stage's name. Pressed again within a moment, it rolls once, not again. Where the DAW would replace the audio instead (Audacity without backups), the Booth asks first ("Roll
again from ¶ n?") and holds the take while it asks. It opens on **Keep recording** (**Cancel** before a take, as **Punch in at ¶ N?** does), so Enter or Space declines it and nothing is recorded over. **R** is always record: with **Main button** set to **Cold read** it still starts a real take, because only the button, Space and Enter follow the mode. A press that ends without a take says why once, as one message: the footer does not repeat the sentence (Record keeps it as its description for a screen reader), the note the press made on the way goes when it ends that way, and a second refusal replaces the first. This holds for the refusals of the phrase lookup (including its limit), of a roll as well; each is an error message that stays until you dismiss it or 20 seconds pass. Starting a take, or pressing again to start one, takes an earlier refusal away, so no "no take was started" (or its **Retry**) is left beside a take that runs; a refusal with no words says a plain sentence in its place (for example "The DAW did not start recording."). In a window narrower than 24 rem (384 px), the only message showing puts its action (**Retry**, **Check again**) and its dismiss button on a row under the text, so the sentence has the whole width of the message; a longer message scrolls inside it, from its first line, and stays inside the window.

Click a word to start from it; the second click of a double click chooses nothing, though the text has moved under the pointer. While a list or panel is open (the speaker or voice list, the chapter menu, **Text settings**, **Record options**, a flag's dialog), a click on the text only closes it, a double click too; the next click chooses the word. A speaker label, a flag or a note in the text still opens its own list or dialog in that one click. A right click closes it and opens the word's menu. **↑** and **↓** move by phrase, **←** and **→** by word, **=** and **-** change the text size, and
**F11** takes the window full screen. Hold an arrow and the reading position keeps travelling; Record and Stop (**Space**, **Enter**, the numpad's Enter and the foot pedal) act once, however long they are held. The second click of a double click on **Record** or **Stop** does nothing and says nothing: the take the first click started keeps running, or stays stopped. A separate press on Stop within a second of the take starting is ignored, and the Booth says "Recording just started. Press Stop again in a moment if you meant to stop." The other way round, only the second half of a double press on Stop is ignored, so a stopped take never starts again by accident: the second click of a double click on Stop, a held take key repeating, or a second press of a take key or pedal within half a second of the one that stopped. Any other press starts a take, however soon after the Stop; a single click is never refused for its timing. The same counts for **R**, a cold read from the button, the jump menu and **Ctrl+Alt+Space**. A take that ends with no Stop of yours in the Booth (at the chapter's last word, or a stop in REAPER the Booth hears) is different: a press within a second was most likely aimed at Stop, so it starts nothing and the Booth says "The take had just ended, so that press started nothing. Press Record to start a new one." An end the Booth only finds on its next check counts for nothing. A take key right after choosing a chapter works at once, except a key at the same instant as the click or press that chose it (within about 80 ms), which is that same gesture. A start pressed while the chapter is still opening (a big book takes a moment) is refused at once, whichever way it is asked (a take key, **Record**, a cold read, **Ctrl+Alt+Space**, which then leaves the mode as it was): the message says **The chapter is opening, so nothing started. Press again in a moment.**, nothing is queued, and the next press, once the chapter is on screen, acts at once, so a take is never in the chapter you left. While a chapter's text is still being read the Booth shows grey bars in its place, with no reading position. A take pressed then is kept: **Record** shows its spinner, after about a second the Booth says "Waiting for the chapter’s text.", and the take starts as soon as the text is there, where the chapter opens; pressing again calls it off. If the text cannot be read, no take starts, the message and the text column offer **Retry**. A take pressed in the first seconds after a chapter opens, while the Booth is still reading the microphone settings and devices, is kept the same way: the Booth says "Getting the microphone ready, then the take starts." if it takes more than about a second, and a read that has not answered after 3 seconds stops counting, so the take starts then. If you change chapter, or leave the Booth with **Esc** or the navigation, before a pressed take has reached REAPER or the recorder, no take starts, in either chapter, and the Booth says so: "No take was started: the chapter changed first. Press Record to start one here." or "No take was started: you left the Booth first. Press Record in the Booth to start one." A take or a cold read that runs is always stopped, whatever the chapter is doing, and once the address is on another page (the Booth is being left) a start does nothing and says nothing. The message goes as soon as a take starts. The press that picked a row, and that same press repeating as a held key, starts nothing (a take key on an open chapter list closes the list and records on the chapter on screen, as it does for any popup). A voice key pressed as the second half of a double press still chooses its voice, but starts no take, however long REAPER takes to accept the voice. One press of **Record** is enough after a take. If REAPER, or the Booth's own recorder, still has something to finish or to say about the last take, **Record** shows its spinner and the take starts as soon as it can; pressing again calls it off. If REAPER does not say within 8 seconds whether it is recording, or the recorder cannot save the last take in about 12 seconds, the Booth says so and starts nothing, then or later. If REAPER really is recording, the Booth follows the take when it is this chapter's and says so, and otherwise says why it cannot start one. If you stop REAPER while **Record** is still waiting on that take, the Booth says so and starts none. When you open the Booth with a button on another page (a chapter's **Record in Booth** on the Script, a pickup's **Open in Booth**, the Booth item in the navigation), the second click of a double click, or a key pressed at the same instant, starts no take and changes nothing else in the Booth (it moves no start point, selects no word and opens no reference card); nothing waits after that, so a single click or a key a moment later starts a take as usual. The same goes for the second click of a double click on any control that then leaves the page, and for a key pressed at the very instant of such a click (a message's Dismiss, say): within about a twelfth of a second a key is taken for the same gesture.

Right-click the text for **Bookmark here** (on a word), **Next phrase**, **Back one phrase**, **Larger text**, **Smaller text** and **Exit Booth**; during a take it also offers **Roll again**. There is no separate "start from here" command: a click on a word chooses where the next take starts, and the word you are on, the one with the caret, is the only mark. A take is held while the menu is open.

One rule decides where a take starts: where you chose, else where the recording ends, else the beginning. Any move of your place chooses the start: a click on a word, the arrow keys, **Next phrase** and **Back one phrase**, a find jump, a bookmark jump (in this chapter or another), a jump to a pickup, **Record from here** on the Script and a pickup session's first line. **Record** (Space) starts from where the text now shows you: it looks the place up and records over it as the Record section describes. The take starts exactly where you chose, on the word the cursor is on, never at the start of its sentence; a click in the space between two words or two sentences, or past the end of a line, chooses the nearest word. If the word you chose was not recorded before, the take starts right after the last word before it in that paragraph that was; when none was, it goes on from the end of the chapter's audio. Proofing later checks the words you said against the script, for accuracy and timing. A move away from a start you chose moves the start with it, and a move that does not move the cursor (an arrow at the end of the chapter) changes nothing; a step to another word of the same sentence chooses that word. In a chapter with nothing recorded, a start you chose stays chosen when you leave the Booth and come back, until a take starts or you close the app. Moving onto the place where your recording ends chooses it like any other place, so **Record** then records over it; a partly recorded chapter opens on that place, and pressing Record without moving continues from there. With no start chosen, a chapter with no recording opens where you last left it, else at the beginning; a place you left a chapter at counts as one you chose. During a take the voice keeps the cursor, so a move then only drops a start you chose before it.

A bookmark's editor stays where it opened while the text moves under it, so you can finish a note. During a take or a cold read it opens above the line being read, over text you have already read, and scrolls if there is little room. A take or cold read that starts while it is open closes it and keeps what you typed. The one exception: a take you start in REAPER while the keyboard is in the editor leaves it open, so your typing is not cut off; if this app's window is not in front, the editor moves above the line being read. During that take **Enter** only saves the note, and you stop the take in REAPER. When it closes, the keyboard goes back to its flag if you can see it, else to the page. Opening the side panel closes the editor, keeps what you typed, and leaves the keyboard on the button you pressed; the panel never leaves it on something it covers.

In a bookmark's editor the take key still works: **Enter** saves what you typed and starts or stops the take. **Shift+Enter** makes a new line in **Note**, and presses **Delete bookmark** when you are on it. The editor says so at its foot. **Space** types a space.

After you delete a bookmark, the keyboard goes to the next flag on screen, or to the page; after **Undo** it goes back to the flag if you can see it. The messages show your Undo key.

**Tab** and **Shift+Tab** reach the speaker labels, notes and bookmark flags that are on screen, clear of the faded top and bottom edges, and never move the text. With none there, Tab goes past the text. To reach one further away, move there first with the reading keys or the wheel. A focused label, note or flag shows its key, for example **Change speaker (Shift+Enter)**; no hint shows during a take. Pressing that key on a label or flag the text has moved past brings it into view first; when its list or editor closes, the text goes back to where it was, unless you scrolled in the meantime.

The take keys (Space, Enter, the numpad's Enter and a foot pedal's Space) win over whatever is focused. With nothing picking open, each starts or stops the take and presses nothing; Enter never opens a picker. With a picker open (a speaker, the voice list, the chapter list, a right-click menu), Enter and the numpad's Enter are the picker's: they choose the highlighted item, or do nothing where there is nothing to choose, and no take starts or stops until the picker has closed. After an Enter has chosen something and closed a picker or a dialog (the jump menu, on another page too when its row opens the Booth, **Who is in**), another Enter within half a second does nothing, and each such press starts the half second again (for at most one second after the choice), so a double or triple press does not start or stop a take or answer a dialog you have not read. **Stop recording?** is the exception: the take key answers it at once. With no take running, an Enter you pressed while a busy computer was still drawing your choice starts nothing either. An Enter ignored this way says so: **Enter came just after a choice, so the take goes on. Press again to stop.** during a take, or **Enter came just after a choice, so nothing started. Press again to record.** with none. Space (and a pedal that sends Space) still closes the picker, as Esc would, and starts or stops the take, so a footswitch that sends Enter chooses in an open picker instead. Record options, Text settings and the engine panel are settings, not pickers: the take keys, Enter too, close them and act. A button focused with no picker open is not pressed by them, a button of the engine panel you clicked or moved to with Tab included: press it with Shift+Enter or Shift+Space (the one place a focused button does act on a take key is the **Stop recording?** question, below). When the Booth cannot take the key (REAPER is not answering, a start is under way, or a take REAPER started), the page says why instead of the focused control acting. Only two things keep a key: a dialog or question is answered with Enter and Space (a dialog opened from the engine panel such as **Show what each recording tool can do** or **Link chapters to tracks**, a question such as **Roll again from ¶ N?**, the jump menu), and Space types a space in a box you can type in (the speaker search, the voice search), where Enter picks the highlighted match. While such a dialog or the jump menu is open the keys belong to it; press Esc and the pedal works again. Two dialogs do not keep the key: the shortcut sheet is information, so a take key closes it and then starts or stops the take like any popup, and **Stop recording?** is answered by the take key, which stops the take (the question closes and nothing is left to answer). Inside **Stop recording?** there is one exception, and it is the only one to the take-key rule: an unmodified Enter, the numpad's Enter and Space with focus on a button you moved to (**Keep recording**, or **Stop and leave** after a Tab) do what that button says, so **Keep recording** keeps recording. Every other take key (a key you rebound Record or stop to, such as F8, which is not a default take key; a chord you bound it to; the mode switch, Ctrl+Alt+Space; and a MIDI or HID pedal) always stops the take, from anywhere in the question, **Keep recording** focused too. A footswitch that sends Space or Enter is that key, so with a button focused it presses the button; and so do Enter, Space and the numpad's Enter anywhere that is not a button (focus opens on the question itself, no button). A message's own buttons (**Retry**, **Undo**, **Dismiss**) do not keep the keys either: Space or Enter on one starts or stops the take and presses nothing; press the button with a click or Shift+Enter, and take a take back with the Undo key (`Ctrl+Z` unless you changed it), which **Take saved** shows beside its **Undo**. A take key right after such a press starts or stops the take like any other. A held key acts once: its repeats do nothing. A Stop within about a second of the take starting is refused with a message; that is the Booth acting on the key (a guard against a bouncing pedal), not a control keeping it, and on a very busy computer it can refuse a little later. When the Booth cannot record (REAPER not answering, a start under way, a take REAPER started), the key still takes: it shows why, and only Shift+Enter or Shift+Space presses a focused control such as the setup chip or a message's **Check again**. After you change **Record or stop** in **Settings** > **Appearance & keys** > **Shortcuts** away from Space, a foot pedal that sends Space records no more: the rebinding wins, so set the pedal to send the key you chose. With the shortcut sheet open the take key closes it and acts; **Show all shortcuts** is pressed with a click or Shift+Enter. A menu that has just closed takes no press for the moment it takes to leave the screen: an Enter pressed then is the take key. Esc closes the one popup on top and returns you to the control that opened it. When a take key closes a popup, focus goes to the page, not back to the button that opened it, so no focus ring or tooltip covers the text. A box in a popup, such as the punch pre-roll, keeps what you typed when a take key closes the popup. In a short window (under about 26 rem tall) the strip gives way to the side panel and the reading text, as it always did, and the keys are in the shortcut sheet and on Record's tooltip. The strip of keys at the bottom shows every key bound to **Record / stop** (Space, Enter, the numpad's Enter and any pedal key you added). The shortcut sheet in the Booth lists the Booth's own keys first and leaves out other pages' keys, such as Editing's Space for **Play or pause the chapter**. **Check recordings** is a dialog, not a question, and a take key does not act while it is open: it is a tool with a live run, so press Esc, then the take key.

The engine and model the Booth listens with are chosen in [Settings](settings.md) › Booth, for a take and a [cold read](#a-cold-read) alike. Nothing you say is sent anywhere.

### The microphone the Booth listens to

Nothing has to be set. Everything that listens (the text following your voice, a [cold read](#a-cold-read), the level bar and the
room tone) uses one microphone:

- **With a DAW, the DAW's own input.** The Booth asks the DAW which input it records from and listens to the same device.
  **Record options** shows it with **Same as REAPER**, what REAPER records from (its audio device and, for a linked chapter, the track's
  input, such as **Focusrite USB ASIO · Mic/Line 1**) and the device REAPER plays on. Change the input in REAPER and the Booth
  follows it the next time it asks: when you open the Booth, change chapter or come back to the window.
- **When the DAW's input could be several microphones** (two inputs of one audio interface), **Record options** says so and shows one button
  for each. Press the one REAPER uses; until then the Booth listens to the first of them.
- **Choose a different one** in **Record options** or in [Settings](settings.md) keeps another microphone over the DAW's, for every project,
  until you press **Use REAPER's input**.
- **When the DAW cannot say** (REAPER has no audio device open, its device matches no microphone here, or the DAW is Audacity,
  which cannot report its input), the Booth listens to the microphone you chose in **Record options**, else the first one this computer lists,
  and **Record options** says why with a list to choose from.

![Booth with no microphone listed: Record options wears a dot because the text cannot follow the voice](../../images/ui/booth-no-mic.webp)

If the live model is not downloaded yet, **Record options** says so in its hint before you press Record ("The text cannot follow your voice yet"),
and the first take asks to download it, says how large it is and where it goes, and
downloads nothing until you press **Download model**. The question opens on **Cancel**, so Enter or Space declines it; Tab to **Download model**, or click it, to download. While the text cannot follow (no microphone listed, or the listening failed
to start), **Record options** says why in its hint, and a failed listening is a message too. Listening starts at the same time as the DAW, so REAPER's pre-roll plays while the live model loads instead of after it. A take is not kept with the text unable to follow, unless you stopped it or the listening hung: if listening fails to start, the Booth stops the recording, takes back anything it recorded, and says why. With REAPER's pre-roll on, the failure comes inside the pre-roll and nothing was recorded. With it off, the first second or so of a take is recorded before the text can follow it. A start that hangs is different: while REAPER records, the take is never taken back for it. After about 10 seconds the Booth says "The text is not following yet. REAPER is still recording.", and when it gives up on the listening it says "The take is kept, but the text will not follow it." With the app's own recorder nothing records until the text can follow, so the first sentence stops at "yet". The built-in recorder has no pre-roll, so it starts once listening has. A second press while a take is starting starts nothing more. **Stop** pressed while listening is still starting stops the DAW at once, and a take you stopped is kept, never taken back: **Record** is ready again at once, without waiting for the listening; if listening comes up afterwards it is let go and nothing is said; if it fails within about 5 seconds and you have not pressed Record again, the Booth says "The take you stopped is kept, but the text could not follow your voice during it." and the take stays in the DAW.

![Booth - Record pressed with the live engine's model not installed: the take runs and the Booth asks about the model](../../images/ui/booth-model-required.webp)

### A cold read

To read a passage through before recording it, open **Record options** (the caret on the side of **Record**) and choose **Cold read** under **Main button**. The button now reads **Cold read**, outlined in blue so it cannot be mistaken for a take, the footer's Space hint reads **Cold read / stop**, and its hint names your take keys, says that they start a cold read and that nothing is recorded. Press the button, Space or Enter to start. Choosing **Record** there again switches the button back. A cold read records nothing and needs no voice: while the button reads **Cold read**, a voice key, a pick from the voice list (a voice or a character with no track), **Num +** / **Num −** and a key with no track change nothing at the DAW, add no track and say so, and the voice control shows no armed dot. Choose **Record** to pick a voice again. The choice is kept while the app runs, for each project: changing chapter keeps it, and so does leaving the Booth and coming back from the navigation. It goes back to **Record** when you restart the app, and when you arrive at a chapter or a line with a button on another page (**Record in Booth**, **Open in Booth**). Changing chapter while a cold read listens ends the cold read, says "The cold read ended because the chapter changed.", and leaves the button on **Cold read**. Choosing **Start cold read** in the jump menu (Ctrl+K) does both steps at once. **Ctrl+Alt+Space** (not Alt+Space, which Windows keeps for the window menu) switches the button to the other mode and starts it at once: from **Record** it starts a cold read, from **Cold read** it starts a take, with the same checks and messages as pressing the button. While a take records or a cold read listens, Ctrl+Alt+Space does nothing; while **Stop recording?** is open it stops the take like any take key. With a popover or menu open it closes that and switches the mode. Holding it starts once. The shortcut sheet (**?**) lists it (the app always names modifiers in the order Alt, Ctrl, Shift, so it shows **Alt Ctrl Space**: the same chord), and **Settings** > **Appearance & keys** > **Shortcuts** can change it. The Booth listens as it does during a take, with the engine and model chosen in Settings, and nothing you say leaves this computer. Nothing is recorded. While it listens, the top bar shows **Mic on · cold read** in the recording colour, drawn dashed.

A second cursor, the **ghost**, follows your voice: the word you have reached has a dashed outline and a muted tint, with a dashed tick above it. The text keeps the ghost in view, so you can read on without touching anything. The real cursor, a filled word with a caret, stays where you left it: the next take starts from there. The progress line follows the real cursor too. A click or an arrow key moves the real cursor, not the ghost. What you read during a cold read is not kept: it never moves the real cursor, sets where you stopped, adds a suspected line or touches a bookmark.

Listening never carries over from a press you walked away from. If you leave the Booth or change chapter while a take's listening is still starting, that listening is ended when it comes up, and it does not cut off the listening of a take you start after it. If you press Record while a session is still ending, the Booth waits for it to end and then listens afresh. If the host never finishes ending it, the Booth gives up waiting after a few seconds and asks for a new session; if that is refused the take is taken back and the Booth says the text cannot follow your voice. A cold read whose speech-model check or start finishes after you left starts nothing, or is ended when it comes up, and says nothing on the page you are on now. A take that starts late in a Booth you left does not stop the take you started after it. If you press Record while listening from an earlier press is still starting, the Booth waits for it: if it comes up, the take goes on; if it fails, the take is taken back and the Booth says why, as for any take whose listening failed; and pressing Stop ends the wait at once. A start the Booth is still owed an answer for after such a Stop is waited for before the next listening is asked for, whether you press Record or **Cold read** or start the take in the DAW. From the press until the text follows, the **Cold read** button shows a spinner; after 10 seconds the Booth says "The cold read has not started yet. Press again to stop waiting.", and a second press (the button or a take key) calls it off, with nothing left listening. A cold read keeps listening until you stop it: press the button, which now reads **Stop**, press Space or Enter, or leave the Booth. It does not stop at a pause or at the end of the chapter. The choice under **Main button** is off while a cold read listens or a take records. Changing chapter ends the cold read, and Esc leaves without asking, since nothing would be lost.

![Booth - a cold read: the dashed ghost on the word you have reached, the real cursor still where the next take starts, and Mic on · cold read in the top bar](../../images/ui/booth-cold-read.webp)

### Recording each voice on its own track

In a project set to **Voice folders** ([the audio engine panel](navigation.md#voice-folders)), or whenever a chapter is linked to a REAPER folder
that holds only tracks of its own (none another chapter is linked to), the chapter records on one of the folder's tracks, its voices, so an effect on a character's track covers every line of that character. The footer then shows the
voice a take records on, after **Record** and the timer: its number-pad key (the number alone, "2") and the track's name, with a ring that is red when REAPER reports that track
armed and gray when it does not or the Booth cannot tell, and a warning sign when REAPER has several tracks armed (Record arms only the voice). **Record** stays where it is whichever voice is chosen; a long track name is cut short, and the voice list holds it in full. Until you choose another, it is the track
named **Narrator**. A track another chapter is linked to is never one of the voices, in either layout, so Record never arms another chapter's track. Nor is a track you turned off with its **Voice** switch on the [Voices card](navigation.md#voice-folders) (a music bed): it is not listed and Record never arms it. When you choose a voice while nothing is recording, REAPER arms that voice's track at once and disarms the others, so the Booth and REAPER agree. If REAPER refuses (it is recording something else, or the track is gone), the Booth still records on the voice you chose and a message says REAPER's armed track did not change. The other way works too, with REAPER (not yet checked by hand in REAPER): arm another of the chapter's voice tracks there, with or without disarming the current one, and within a few seconds the Booth's voice becomes that one. It does not during a take, in a cold read (which needs no voice) or when two other tracks are armed at once (it would be guessing which you meant).

Press the voice control, or **Num .**, for the folder's voices in REAPER's order, each with its key and the characters it records. Type to
narrow the list by key, track or character, and press **Enter** or click a voice to choose it. The list also holds every character, the chapter's first and then every character of the story, whether or not you type, so a wrong attribution never blocks a pick: a character with a track chooses that track, one without asks who records it. When nothing matches, the list offers **Add a track**, which asks who the next new track is for and starts its name as what you typed, so you need not know which keys are taken. **Num 0** chooses the Narrator track, **Num 1** to **Num 9** the others in order (hold **Shift** to add ten: **Shift Num 1** is the 11th voice, **Shift Num 0** the 10th). A voice past nine is drawn with **Shift** and its digit where a number would be (the voice list and control, the side panel's key column, the **on** badges and the new-track question name **Shift + Num 1**); a 20th voice has no key and says **No key**. **Num +** and **Num −** choose the next and
previous voice. With no take running, a voice key (**Num 0** to **Num 9**, **Num +**, **Num −**) also starts the take on that voice once REAPER has accepted it, waiting at most one second (refused or slower, the take starts on the voice the project has and the Booth says which); choosing from the list only selects. Either way the next **Enter** or **Space** is Record's wherever focus is, so it does not reopen the list. The Booth does not move focus to a button you did not click or Tab to: a list you opened with its key leaves focus on the page when it closes. During a take a voice key switches the recording at once and REAPER keeps recording: the take is one item on each voice
and one undo point, and about a twentieth of a second at the switch is recorded on neither track, so press the key in a pause between
lines. A key pressed before the last one is answered is sent next, so the voice you end on is the one you pressed last. The voice control shows the voice you pick at once, even while REAPER is slow to answer; the arm dot comes when REAPER has armed it, and during a take the control shows a spinner until the recording has switched. A voice key that will start a take shows a spinner on **Record** until it does. **Record** pressed before the answer starts the take once the answer is in. If REAPER or the app refuses the voice, the control goes back to the voice it had and a message says why. A take that was waiting on that voice does not start. While a take is starting, **Cold read** cannot be chosen, and while a take is starting on the voice a passage was first read in, a voice key only says so. While the main button reads **Cold read**, the keys name no voice key: a cold read needs no voice, so Num 0, Num + / Num − and Num . only say so, and the list does not open (a click on the voice control says so too). In a chapter with no voice folders the sentence is just that a cold read needs no voice. A key with no track
behind it asks who is in it ([below](#adding-a-voice-track)). Each chapter keeps the voice you chose until you close the app or open another project, and the
control shows the voice the app will record on, also after you leave the Booth and come back. In a
chapter that records on one track, or that is not linked to a folder of voices yet in a Voice folders project, the voice keys say which it is and why they do nothing, and **=** and **-** still change the text size. If the chapter is linked to a folder whose every track you turned off with the Voice switch (see [the Voices card](navigation.md#the-audio-engine-panel)), in either layout, the keys and **Record** say so and name the Voices card, and in a Flat project also say to link the chapter to a track of its own; **Record** starts nothing until one is back on. If the chapter is linked to a track REAPER no longer has (deleted there), the keys say so in either layout, and the Engine panel shows it as **Track missing** (**Folder missing** in a Voice folders project). The Booth reads the tracks from REAPER as they are now, as the Engine panel does, not from the last save, so a voice you rename, add or delete in REAPER shows within a few seconds. The characters you chose for a voice follow the track when you rename it in REAPER to a name no other voice has, and the Narrator stays number key 0 under its new name. A voice's characters are kept by the voice's name, so they are the same in every chapter that has a voice of that name: rename a track to a name another voice already has and it takes that voice's characters.

If the track of the voice the Booth is on is deleted in REAPER while the Booth is open, the Booth moves to another of the chapter's voices and a message names both; during a take it names only the one that went, and says where the Booth is once the take ends. While the track named **Narrator** is turned off as not a voice, the keys name no **Num 0**, the key says why, and **The Narrator, this time** says to turn it on in the Voices card.

![Booth - the voice control on the record bar, with the voice control beside Record](../../images/ui/booth-voices.webp)

![Booth - the voice list: the chapter folder's voices with their keys and characters](../../images/ui/booth-voices-list.webp)

In a Voice folders project the voice control is on the record bar in every state the chapter's link can be in, so there is always a way to the chapter's
voices. When the chapter has no voice to show (its folder holds no track yet, it is linked to one plain track, to nothing or to a track the project no
longer has, or every track of its folder is turned off) the control reads **No voice tracks**. Open it for the reason in a sentence and the next step:
**Create tracks** (under a line that names who gets one: "Adds a Narrator track and 3 tracks for Alice, Hatter and White Rabbit.") adds a Narrator
track when the folder has none and then one track for each character of the chapter with no track, one after another, in the linked folder, and **Link or
create a folder** opens the window of the Record notice. The reason is the sentence the voice keys say too, and **Num .** opens this same prompt. Whenever a
character of the chapter has no track, the voice list has a **Create a track for Alice** (**Create tracks for Alice, Hatter and White Rabbit**) row after the
tracks. Making tracks never changes the voice the take records on, and a toast says what was made. Neither is offered during a take or a cold read.

While the project's tracks are still being read (just after the app opens, or while the app is busy) nothing is missing yet, so the control reads **Reading tracks…** with a spinner, with no warning and no list, and becomes the voice when the read lands. On a later launch of the project the voices of the last read are listed at once, and the read behind them confirms or changes them.

![Booth - the voice control reading No voice tracks, with the reason and Create tracks for the chapter's characters](../../images/ui/booth-voices-none-yet.webp)

#### Adding a voice track

A number key with no track behind it opens **Who is in Num 7?**. During a take, the Booth first stops the take as **Stop** does, so what
you recorded is kept on the voice it recorded on, and then asks. If you press another key before the take has stopped, the Booth uses
that key, and a key with a track is then simply chosen. Choose how to record them:

- **A new track**: tick the characters it is for. The chapter's characters come first, with their lines in the chapter or the key of the
  voice that already records them, and the speakers with no track are ticked for you. The rest of the book follows. The name is the
  character's when one is ticked, else **Extras**; type another if you like. **Add track** adds it in REAPER as the folder's last track,
  so it takes the next free key, not necessarily the one you pressed, and chooses it for the next take.
- **An existing track**: the ticked characters are added to the track you pick, and it is chosen.
- **The Narrator, this time**: the Narrator track is chosen and nothing is assigned.

With anything typed or changed, **Cancel**, Escape and the close button ask before they drop it (**Keep editing** or **Discard**).

A new track is one undo point in REAPER, after the take's own, so undoing it never takes the recording with it. The app lists the track
at once. Save the project in REAPER to keep it: until you do, the saved project does not have it, though the Booth records on it.

The voice list shows every character of the story under the tracks, one list (a character is an entry of a speaking type, or one the Story Bible has not filed under a type yet, in **Needs Review** or **Draft**; a place or an item is not): those known to be in the chapter first, under **In this chapter** (each with the key of its track or its lines), then the rest under **Everyone else**. The speaker picker on a line's chip and the **Who is in** question list the same characters in the same order and under the same two headings; the side panel's **In this chapter** shows the first group, in that order, with each character's voice note. Choosing a character who has no track while stopped asks
**Who records the King of Hearts?**, with the same three answers. During a take it asks nothing: the Narrator track records the
character at once, and the voice control shows **King of Hearts → Narrator** with a warning sign. After the take, two buttons beside it
add a track for the character or put it on an existing one. In the side panel, **In this chapter** shows each character's voice key, or
an add-track button for a speaker with no track.

![Booth - Who is in Num 7?: the chapter's characters to tick, a new track's name and key, an existing track or the Narrator](../../images/ui/booth-voices-who-is-in.webp)

## Where the Booth opens in your DAW

When your DAW is connected and following is on, the Booth and the DAW stay together at the start:

- **Opened with no chapter** (from the sidebar, say): the Booth opens on the chapter of a reading session that is running, else the project's last chapter (the chapter you last chose on Editing, Proof, Master & QC, Pickups or the Booth), at the place [Where you stopped](#where-you-stopped) describes. The chapter it falls back to (the DAW's, then the first) is not remembered: opening the Booth never replaces the project's last chapter, and neither does an address that names a chapter (a typed or pasted one, a Back or a Forward): only your own pick or step in the Booth, or the click that opened a link into a chapter page, does. With none kept (or the chapter gone from the book) and no session running, it opens on the chapter whose track is selected in the DAW; with no track selected, several selected, or a track no chapter is linked to, it opens where it would have.
- **Opened at a chapter** (from the Script, Pickups or a bookmark), or **going to another chapter** inside the Booth (the chapter arrows, the jump menu, a bookmark): the DAW goes to that chapter as well. It selects the chapter's track and, when the chapter is a folder of voices, the tracks inside it, so you see the chapter and its voices together. The chapter the Booth opened on because the DAW was on it is not moved to, since the DAW is already there; the chapter you last left is moved to only when the DAW is not already on it, so coming back from another page keeps the cursor you placed. After a restart the Booth takes the DAW to that chapter if the DAW is running within about 20 seconds of the Booth opening; a DAW that starts later is brought back the next time the app window gets focus. With only a chapter, its cursor goes to the end of the track; with a line, to where that line was recorded before (found in the last recording check, on whichever voice read it; a line nobody recorded goes to the end of the chapter's audio, and when there is no current check the Booth estimates the place from the text's length), so you can punch from it.
- **The other chapters go quiet.** With REAPER, only while REAPER records a take the app started, the app also solos the chapter's track the Booth is on (Audacity does not do this), so the other chapters are silent and none of their tracks is touched. When the recording stops the solo comes off at once; nothing is soloed while you only read or edit. A track you muted stays muted, and one you soloed is left alone. Another chapter you soloed yourself stays audible beside this one. If you solo this chapter again yourself while it records, the stop takes that solo off. Leaving the Booth in the middle of a take, closing the app or turning **DAW follows your chapter** off takes off only the solo the app set, once the take has stopped. If REAPER does not answer when the solo should come off, a message says so; the app tries again when you come back to its window, and the message goes away when it works. If the other chapters stay silent after you leave the Booth, unsolo the chapter's track in the DAW. If you save in REAPER during a take (Ctrl+S or REAPER's autosave), the chapter may still be soloed when you open the project again: unsolo it. If you switch to another project in REAPER and back, the solo comes off while you are away and is not set again until the next recording. If REAPER closes while the chapter is soloed, the solo comes off the next time REAPER opens or the app connects to it, and that includes a solo you made yourself in between. If the app crashes or is forced to quit during a take while REAPER stays open, REAPER takes the solo off itself when that take stops. A pickup session does the same for the chapter of each line.
- **Record** after you click a word, and **Record from here** on the Script, record from that spot (the Booth looks it up and moves the DAW's cursor there), so you never have to find the place in the DAW with the microphone live. The click itself moves nothing in the DAW.

The DAW may still be connecting when the Booth opens; the Booth tries for about 20 seconds and then stays where it is. A DAW that cannot follow is left alone without a message. When you come back to the app after selecting something else in the DAW, the DAW's selection is put back on the Booth's chapter and your cursor stays where it is. Nothing moves if the DAW is already on the chapter or is recording. To keep the DAW where you put it, turn off **DAW follows your chapter** in [Settings](settings.md) (Recording & DAW); the Booth then never moves the DAW or quiets a chapter.

The same switch arms your voice, in REAPER only: Audacity has no record arm or input monitoring to set, so the Booth leaves it alone, and a cold read arms nothing.

- **Entering a chapter:** opening the Booth on a chapter, or going to another, arms the track the next take records on (the voice you chose, else the Narrator voice, or the chapter's one track) and disarms every other track, so only one records. It also turns that track's input monitoring on if it is off, so you hear yourself before you press Record. A track you already monitor, in either of REAPER's modes, is left as it is.
- **Choosing another voice:** it arms that voice and puts the earlier voice's monitoring back.
- **Adding or creating a track:** a voice you add with **Add track** is armed and monitored at once, as if you had chosen that voice (with the switch off it is armed; its monitoring is on anyway, see below). When the track of the chapter the Booth is open on appears (you made it with **Create a new track** (**Create a new folder**), linked it there, or made it from the Engine panel or Chapter links while the Booth stays open), it is armed and monitored once it is linked, as when you enter a chapter; the Booth's own arm needs the switch on, REAPER's does not. Every track **Create a new track**, **Create a new folder** (its first voice) or **Add track** makes is armed the moment it is made, with the REAPER script that has this rule, whichever page made it, and it is then the only armed track, because Record needs exactly one. A track made for another chapter moves the arm to it, and Record in a Booth open on a different chapter still starts a take: Record arms that chapter's track alone as always, and the new track's arm comes back when the take stops. A voice added while you chose another meanwhile is listed and REAPER arms it anyway; one added while a take starts or runs is refused. If REAPER will not arm it, the track is still added and a message says so.
- **New tracks:** every track the app creates for recording (**Create a new track**, **Create a new folder**'s voice, **Add track**) is created with input monitoring on (a track that already monitors in either mode stays as it is), whichever page made it and whatever the switch says; REAPER monitors only the armed track (stated by the owner; not yet recorded in a run). The Booth did not turn that monitoring on, so leaving puts nothing back for it.
- **Leaving:** leaving the Booth, or closing the app, puts back only the monitoring the Booth turned on, and only where you have not changed it since. If you switch a monitored track off and on again yourself, the Booth cannot tell it from the one it turned on and puts it back to off.
- **During a take:** the Booth arms and changes nothing while REAPER records, and says nothing during a take the app runs. A toast appears only when REAPER itself refuses, as it does for a recording you started by hand. A voice you choose during a take is armed as soon as it stops (and monitored, with the switch on). Leaving mid-take puts the monitoring back after the stop, unless you come back to the Booth first.
- **REAPER cannot be reached when you leave:** a toast says your input monitoring may still be on; turn it off in REAPER. If you do not, it goes off when the app's script next starts: when REAPER opens, or with **Start the launcher script with REAPER** off in [Settings](settings.md), when the app next connects. That toast comes once when REAPER cannot be reached at all; if REAPER answers but cannot put the monitoring back, it tells you again each time you leave, until a leave works. It says nothing when the Booth never turned monitoring on.
- **With the switch off:** entering a chapter arms nothing and turns no monitoring on; choosing a voice still arms it, and leaving still puts back whatever the Booth turned on. If you turn it off partway through a visit, a voice the Booth already monitors stays monitored until you leave.

## Where you stopped

Each chapter opens where you left off in it, in this order:

1. **A place you came for**: a pickup session's line, a line a link names (from Script, Pickups, Editing, Proof or a bookmark), or
   a click on a word. It always wins.
2. **Where the recording ends**: the word after the last one recorded, so a chapter recorded half way opens at the half. The app
   reads this from the chapter's current [Proof](proof.md) check, from the takes the Booth followed, or, with neither, from the
   length of the chapter's track against its words, which is an estimate. Takes that skipped ahead (a pickup half way through)
   do not count: it is how far the chapter is recorded from its top. A chapter recorded to the end has nothing left to record and
   opens at the next step instead.
3. **The word you last read to in that chapter**, per project, on this computer: switching chapters, leaving the Booth and
   restarting the app keep it for every chapter, not only the last one. Open the Booth from the sidebar and it returns to the
   project's last chapter ([switching project](navigation.md#the-header) opens it on that
   project's own remembered chapter). A reading session that is running comes first, on its chapter. When none is kept, it opens on
   the chapter the DAW is on, else the chapter you last had open in the Script, else the first chapter with text.
4. **A word you chose**, in a chapter with nothing recorded, else **the top of the chapter**, wherever you last read to in it, and the
   top for one you have not opened before. The chosen word is kept until a take starts or you close the app. The app says nothing is recorded only when it is sure: the chapter's track (and every track inside it) holds no item in
   the saved project, muted ones counted, and no take was ever marked or followed there and no check heard it. A chapter with no linked track, two tracks, a missing track or an unread project opens at
   step 3 instead, as does one you recorded in the Booth and have not yet saved in the DAW.

A chapter edited since it was recorded loses the places that named its old words: the Booth then uses the track's length, or the
word you last read to, or the top. If the browser's storage is blocked, step 3 is skipped.

On a chapter linked to a folder of voices, a track in it that you marked as not a voice (a music bed) is left out of all of this, whether REAPER is open or not: where the Booth reads the chapter's recording to end, where it places you from the recording, which recording a passage mark is stamped with, and the recording the word-times view and a pickup's lookup read. Starting a take at the end of the chapter's audio inside REAPER itself still counts the bed.

The top bar's progress is a row of chips (**¶ 38 of 71**, **~8:10 to the end**); they show the share read (**41% read**) only while the chapter has no recording, so the top bar never says a percent twice. It says how far the chapter is recorded: **Recorded 45%**, or **Complete**, in green, once the recording reaches
the end. A chapter recorded to the end shows only where you are reading (`At ¶ 1 of 24`), with no share or time left. Its tip quotes the last words recorded, for example _Recorded through "said the Queen" (45%)_, and says _about_ when the
figure comes from the track's length. It is one number on every page, the chip, the chapter menus here, on Editing and on Proof, the Companion's resume line and Production's Record cell: a chapter with a recorded second on its track never reads 0% (the host rounds the share of words, so a chapter's first take can be at 0% of its words), audio under one second counts as none and reads 0% (the Companion's **This chapter** says **Recorded 0:00** there, and Production **None yet**), and only a chapter recorded to the end reads 100% (the chip and the menus say **Complete** then). The progress chips (`¶ 1 of 24`, `~13:47 to the end`) say where you are reading, not how much is recorded; their share (`0% read`) is drawn only when there is no **Recorded** chip, so a percent is never said twice.
The chapter menu lists the same figure after every chapter's name, as the chapter menus on [Editing](editing.md) and
[Proof](proof.md) do.

A resume prompt that finds the chapter's track missing or linked twice has a **Link a track** or **check the link** button that opens the audio engine panel over the Booth.

A chapter that is partly recorded opens at the word after the recording ends, so **Recorded through** and the reading position
agree. The Booth reads where the recording ends from the DAW now, the saved project, or its own record of your last reading. Record
continues from there with nothing to choose; to start somewhere else, click the word.

The Booth and the Companion read this again when a take stops. If that read fails, a message says "The recorded amount is from before this
take." It has no button: the app reads the amounts again by itself. The message comes after **Take saved**, and goes when a read answers, when the next take starts, or when you leave the chapter.

## Voice samples

A voice sample is a stretch of your own recording that you marked in [Editing](editing.md#marking-a-voice-sample) as how a character
sounded; the [Story Bible](story-bible.md#voice-samples) lists them. The Booth lets you hear one without leaving the text, so you can sound the same
in chapter 19 as in chapter 3.

- **Speaker picker.** Press a speaker chip. The characters the chapter names or gives lines to are listed first under **In this chapter**, then
  **Everyone else**. A character with samples shows how many, and a play button at the right of the row plays its primary sample (the starred one in the
  Story Bible); a character with none says "no sample". The picker has the arrow keys now: **Up** and **Down** move the highlighted row and
  **Enter** chooses it. **Ctrl+Enter** plays the highlighted character's primary sample without choosing it, and **Esc** stops it.
  Two choices are no character. **Narration** says the quoted words are not speech: the chip stays, reading **NARRATION**, so you can change it
  back, and on a line with no quotation marks the chip goes, the app says **Set to narration.** with **Undo**, and the keyboard goes to the text. **Unknown** leaves the **?** chip. Both stand last, under
  **No character**; while a speaker is only suggested, **Narration** stands right under **Confirm** instead.
- **Side panel.** Each character in **In this chapter** is one row: its speaker chip in the character's own colour, the Story Bible's note on how they talk, and the
  speaker button at the right, **Hear the reference clip**, which plays the primary sample. A voice with a sample also has a count below the row; press the count to list every
  sample with its length, and press one to hear it. A voice with none keeps the button, switched off, and its hint says "No voice sample yet. Mark one in Editing."; pressing it says the same. Press the button, or a sample, again to stop it.

A sample does not play while a take is recording, on this page or on any other. In the Booth, pressing a sample's dimmed play button says why; on the Story Bible and Editing it says what every play button says ("REAPER is recording, so nothing plays. Stop recording first."). The message goes when the take ends, and a sample already playing stops when a take starts, so it never reaches the microphone.

![Booth - the speaker picker with a count and a play button on each character who has voice samples](../../images/ui/booth-voice-samples-picker.webp)

![Booth - In this chapter with voice samples: a play button and count on each voice, one opened to list its samples](../../images/ui/booth-voice-samples-panel.webp)

A sample plays through the computer's own speakers or headphones, never through the DAW, and it does not move the text or REAPER's cursor. Only one plays
at a time, and playing another stops the first. While the text is following your voice, listening pauses for the sample: the Booth asks the session to
pause, starts the sound about a third of a second later, and takes the pause back a third of a second after the sample ends or is stopped, with the note
**Listening paused while a voice sample plays**. A session you paused yourself stays paused. If you press Resume while a sample plays, the Booth leaves it resumed.

If the voice samples cannot be read, the app reads them again by itself, **Read again what could not be read** appears in the top bar, and a message with no button says so if it keeps failing (held back while a take records). A voice's button
says they were not read.

A sample is refused, with a sentence, in two cases:

| Shown                                                                                            | What it means                                                                                                                                      | What to do                                 |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| "Not while recording. Stop the take first."                                                      | A take is recording, and a sample through your speakers would be heard by the microphone. The play buttons are off; their hint and a press say so. | Stop the take.                             |
| "Can't tell whether a take is recording (last heard 12 s ago)." on a press, with **Check again** | The DAW has gone quiet, so the Booth cannot tell whether it is recording. The play buttons are off.                                                | Press **Check again**, or look in the DAW. |

A sample whose audio file is missing is listed with **Audio file missing** and does not play; the Story Bible says what to do. If a sample cannot be loaded, it
stops with a message.

**V** plays the primary sample of whoever speaks the phrase the reading is on, with no need to open the picker; a phrase with no quotation is Narration's. Press **V**
again to stop it. It plays nothing and says why in a message when that speaker has no sample ("No voice sample for Alice yet. Mark one in Editing."), when the phrase's
speaker is not known yet ("Choose who speaks this line first: press its speaker chip."). Choosing a speaker on a chip is a history entry you can undo, as on Script, or during a take. **Esc** stops a sample that is playing; the next **Esc**
leaves the Booth, as it always did. The key is in the shortcut sheet and in **Settings** > **Appearance & keys** > **Shortcuts** under Booth, where you can change it.

When the Booth opens, it loads the primary samples of the characters who speak in the chapter, and Narration's, in the background, so the first press does not wait
for the file; nothing plays by itself, and nothing is loaded while a take records.

## Bookmarks

The chapter's [bookmarks](script.md) show as ribbons in the right margin of the text, beside their words; hover one for its label
and note, and click it to edit it. A bookmark whose line changed since it was made is a warning mark at the top of the margin.
**B** bookmarks the word you are on, with **Undo** on the message. **Alt+]** and **Alt+[** move to the next and previous bookmark,
into another chapter when needed; during a take they move only within the chapter, and a bookmark in another chapter waits until you stop recording. Right-click a ribbon for **Edit bookmark** and **Delete bookmark**; a delete says "Bookmark deleted." with **Undo**.
On a chapter's title or subtitle a step starts from the beginning of that chapter; the opening credits count as before the first chapter and the closing credits as after the last.
With nowhere to go they say why: no bookmarks yet, that you are at your only bookmark or your stopping place (its ribbon pulses, and the message says when others are on lines that have changed), or that all your bookmarks are on lines that have changed.
If your bookmarks cannot be read, **B**, **Alt+]** and **Alt+[** say why, with **Retry**, and the jump menu shows "The bookmarks could not be read" with **Retry**.
In the jump menu, a bookmark with no label in another chapter is listed as **Bookmark in** and that chapter's name.

![Booth - B pressed: the word being read is bookmarked, with a ribbon in the margin](../../images/ui/booth-bookmark.webp)

## Pages and your stopping place

The Booth marks where a page breaks: a dashed line across the text above the page's first line with **Page 2**, **Page 3** and so on in its middle, drawn the same way as the "End of chapter" line on the [Script](script.md) page. A page is at least 250 words, counted from the start of the chapter (the title and subtitle included), and never breaks inside a paragraph: when the count reaches 250 partway through a paragraph, the page runs on to that paragraph's last word and the next page starts with the next paragraph, counting again from there. A paragraph longer than a page makes one long page. The last page of a chapter has no break after it, so a chapter of one page, or of a single paragraph, has none. Change the figure for this project with **Words per page** in [Settings › Project](settings.md#project). Each page's first paragraph has extra space above it for the line, and the line itself takes no room, so nothing moves as you read, record or change the text size.

To mark where you mean to stop, right-click a word, or a page's label, and choose **Read to here**. From the keyboard, move to the word with the arrows and press **Shift+F10** (or the Menu key): the menu starts with **Bookmark here** and **Read to here** for that word, then **Read to page N** for the next page, the same as that page's label (not offered in the last page). The place gets a chequered-flag ribbon, also shown in the Script and in the jump menu (**Read to here: …**), with **Undo** on the message. A chapter has one stopping place: setting another moves it, and **Undo** puts it back where it was. It only marks the place: nothing stops, pauses or ends a take when you reach it. Right-click the flag for **Edit stopping place** and **Clear stopping place**, which says "Stopping place cleared." with **Undo**.

![Booth - a page break: the dashed line with Page 2 in its middle, and the stopping place set there by Read to here](../../images/ui/booth-page-break.webp)

## A pickup session

**Open N in Booth** on [Pickups](pickups.md#pickup-session) opens the Booth on the chosen lines, at the first line's chapter. A
**Pickups · 1 of 3 left** chip on the top bar counts the lines you opened that are still open (with one line, **Pickups · 1 left**, then **Pickups · 1 done**; **Pickups · all 3 done** at the
end; the rest of the list is on [Pickups](pickups.md)), and the side panel lists them first, each with its chapter
and time on a card of its own: a chip says **Open** or **Recorded**, and the line you are on is framed. In the text, each pickup
line has a bar down its left side and starts a little further in. Click a line, or press **N** and **Shift+N**, to go to the next or previous one, in another
chapter when needed (not during a take). If the reading has not been on any of the lines yet, as after a bookmark jump, **N** goes to the framed line and **Shift+N** to the last one. A line the recording check found is tagged **Automatic**; dismissing it removes it from
[Pickups](pickups.md) as well.

![Booth opened from Pickups: the pickup session in the top bar, at the line to record](../../images/ui/booth-pickup-session.webp)

When a take stops, the lines it read over are marked recorded, and the message says how many ("Take saved · 2 pickups marked
recorded") with **Undo**. With a DAW, that **Undo** opens the lines again first, then takes the take back in the DAW. If the
take also added [suspected lines](#suspected-lines), the same message names them and its **Undo** takes them back too. After
the message has gone, `Ctrl+Z` and the [undo history](navigation.md) still take each step back.

In a pickup session **Esc** goes back to [Pickups](pickups.md), and the key hint under Record reads **Exit to Pickups**.

## Suspected lines

While you read, the Booth marks places where listening suspects something went differently from the script, such as skipped
words or a restart. They are listed in the side panel as cards, a chip naming what was suspected above the line, where **Dismiss** removes one from the list. Every
one is only suspected: Transcript Compare over the recording is the authority.

With Moonshine as the listening engine and the tiny transcription model installed, a second listen rechecks each stretch you finish
reading a few seconds later. A suspicion it also hears gets a **Confirmed** chip, and its hint in the text says "A second listen
heard it too." A suspicion it does not hear, because it read the script there, gets a **Not confirmed** chip and a dimmed card
with no Dismiss button, leaves the count, and is no longer marked in the text. A stopped take does not put it on Pickups, and it is
not kept as a finding. Nothing waits on the second listen: the highlight follows you as before, and without the model or with the
Whisper engine a suspicion stays as listening raised it.

A dismissal, and the suspected lines a stopped take puts on Pickups, are each one entry in History, so **Undo** in the toast, Ctrl+Z
and History all take them back.

The chapter heading, its title and subtitle, is the first line you read, and reading it is optional. Nothing you say in it, or
before the chapter's first word, is a suspected line, so "Chapter Twelve, the Storm Breaks" for "Chapter 12: The Storm Breaks"
or leaving the heading out adds no pickup. The checks of the recording on Proof and Editing treat the heading the same way.
The credits have no heading: their first line is checked like any other.

## The credits

The credits are chapters, so the chapter menu lists **Opening credits** first and **Closing credits** last, when your credit template library
([Settings, Credits](settings.md#credits)) has an opening or a closing template. The text is the first template of each kind filled
in with the project's values, exactly as Settings previews it. If a value is missing, for example no narrator name yet, the
placeholder shows in brackets (such as [Narrator]) and a chip on the top bar says how many tokens have no value; it opens the
Credits settings, or the **Narrator name** setting when the name is all that is missing. You can still record.

![Booth - the closing credits, with the warning chip for tokens that have no value](../../images/ui/booth-credits.webp)

If the address asks for credits that have no template (for example an old link to the closing credits after the closing template was
deleted), the Booth shows a panel instead of text: **The closing credits are not set up**, with **Set up credits in Settings** and
**Back to the chapters**, which opens [Script](script.md), the chapter list, as Esc does with a chapter open. A link to a chapter the book no longer has shows the
same panel with **Back to the chapters**. An address the app cannot read at all, or one that names a chapter or line the book lacks, shows "This link could not be opened" with **Open Booth** and **Go to Production**; Esc leaves it as it leaves the Booth: for [Pickups](pickups.md) when the link still names pickups ("Open 3 in Booth"), otherwise for [Script](script.md).

If the book's chapters cannot be read when the Booth opens, it shows "This page could not be loaded" with the reason and **Retry** (an answer the app cannot read is "The app received data it could not read."; the technical text is behind **Details** on the card, with a copy button, and in the host log); Retry shows the Booth's grey blocks again while it reads, then the page or the reason again. **Leave the Booth** beside it goes back (to [Script](script.md), or to [Pickups](pickups.md) for a pickup session). Esc does the same, both from that panel and while the grey blocks are showing.

![Booth - the closing credits with no closing template: the panel that says so and offers Settings and the chapters](../../images/ui/booth-credits-missing.webp)

If the credits are set up but cannot be read, the panel says **The credits could not be read** with the reason and **Retry**, which stays, busy while it reads, until they are read; the Booth then shows them. It asks you to set the credits up only when it could read them and there are none.

![Booth - credits that could not be read: the panel with the reason and Retry](../../images/ui/booth-credits-unread.webp)

If the Story Bible's names, their colours or who speaks each line cannot be read, you can still read and record the chapter: the text is shown without them. The app reads them again by itself, after about 2 and 10 seconds, then once a minute, and at once when you come back to the window. If it still cannot, one message says what could not be read, why, and that the app keeps trying; it has no button. **Read again what could not be read** stays in the top bar, first in the group at its right, until the read works, and shows that it is busy while it reads. It reads all of the Story Bible that is missing, the characters in the voice list included, and the names appear without leaving the Booth. During a take nothing changes on the page: the button is off if it was there, it does not appear if it was not, and names read meanwhile are drawn when the take ends, with the reading still on the word you were on. A read that fails during a take, or while one is starting, says so only after the take, behind **Take saved**, and only if something is still missing. A press of the button that fails again says so at once.

The same button, in the same way, reads two more things:

- **The lines of a [pickup session](#a-pickup-session).** The side panel says **The pickups could not be read.** in place of the list. Until the lines are read a take marks none of them recorded. Once they are, the reading goes to the session's first line, unless you have moved or recorded since, or the Booth was opened at a place of its own (a bookmark, or a link that names a line).
- **The voice the chapter records on**, on a [Voice folders](#recording-each-voice-on-its-own-track) project. The voice control reads **Voice not read** instead of naming a voice that may not be the one in use. You can still open the list and choose one, which also settles it. If the chapter's link could not be read, so that its voices are not known, the control reads **Voices not read** and is off until it is.

With several of these missing there is one button, and it reads all of them. It is busy only while every one of them is being read.

![Booth - the pickups and the chapter's voice could not be read: the side panel and the voice control say so, and one button in the top bar reads both again](../../images/ui/booth-pickups-unread.webp)

![Booth - the Story Bible's names could not be read: the text without them, a message that says why, and the button in the top bar that reads them again](../../images/ui/booth-names-unread.webp)

## Companion mode

The Companion is a narrow panel pinned beside your DAW. Open it with **Open Companion** in the jump menu or with `Ctrl+Alt+C`. It
opens on the chapter a reading session is running on. With none running, it opens on the project's last chapter (the chapter you last chose on Editing, Proof, Master & QC, Pickups or the Booth). With neither, it opens on the chapter your DAW is on, as the Booth does: for up to three and a half seconds the panel
draws grey blocks and says **Opening your chapter…** while the DAW answers. A DAW with no chapter selected in it, with none linked,
that refuses, or that has not answered by then is left, and the Companion opens on the chapter you last had open in the Script, else on the first
chapter with text. As in the Booth, it waits no more than three and a half seconds to hear which chapter a session is running on and which you read last, then opens without it. The panel shows the reading session, with a badge in its header, the script in its own scroll box, the reading controls and the hotkeys that work while the panel has focus.
The badge follows REAPER (**Recording**, **Playhead** with its time, or **Playhead stopped**); while the app reads along and
REAPER is stopped it says **Reading**, or **Paused**. **Play** (or **Pause**) and **Stop reading** are icon buttons; hover one for
its name and key. A chapter recorded part way opens with _Continuing at "…the next words"_, the same place the Booth opens it at
(the word after the last one recorded), and **Play** starts there. **Change** listens to the end of the recording to find a
different start (the choices below), and **Start from the top** reads from the beginning. A chapter with nothing recorded, or
recorded to the end, goes straight to those choices. After **Stop reading**, the "Where you stopped" choices come back above the
text for the next start. **Full app** (or your **Leave the Booth** key twice, Esc unless you changed it) brings the Booth back on the same chapter. **Pickups** in the panel shows
the [Pickups](pickups.md) list: how many are left and the one you last jumped to. The note at the playhead has its place at the
foot of the panel and is coming later. A window that could not be pinned and a listening that failed are messages, so nothing above the script moves. A lookup of where you stopped that failed is
made again by the app, and a message says so if that keeps failing. A chapter whose text could not be read
says **The text was not read.** in the script's box, with **Retry**, and **Play** is off until it is read (the
**Where you stopped** card stays, saying it was not checked); **Play** that cannot start is off and its
hint says why. On the credits, a chip says how many tokens have no value and opens them in Settings. The script's box has a frame and fades at its foot while there is more to scroll. The
script is set in the same reader column as the Script and the Booth, at the Column width you chose in Settings › Reader text. The
chapter's name above the script reads "Chapter 3: Title", the same way as everywhere else in the app. While its chapters are being
read, the panel shows its title and grey blocks, and if the credits you asked for have no text it opens the Booth instead. Under **Companion** at its top is the name of the open book.

![The Companion, the Booth's small window beside your DAW](../../images/ui/booth-companion.webp)

## Checking what you recorded

With **Check recordings in the background** on (Settings > Speech to text > Background checks), the app listens back to each
take you record and marks skipped or misread words for [Editing](editing.md) and [Pickups](pickups.md), so you do not have to
press **Check recordings** chapter by chapter.

- **It asks first.** The first time a recorded chapter is ready to check, **Check recordings in the background?** names the
  models it would use (`tiny`, with `small` double-checking what `tiny` was unsure of). Nothing is checked until you choose
  **Check in the background**; **Not now** turns background checks off.
- **It waits for you.** A take stops a running check, and Record never waits for it; what was listened to is kept. A
  check you started with **Check recordings** says **Waits for your take** and goes on by itself, the stopped chapter
  first, once you have not recorded for about 45 seconds; **Stop checking** still ends it. No background check starts
  while you record, and the question above is not raised during a take. About 45 seconds after a take is stopped and saved, the app checks what you just read, while you read
  ahead, and the Booth keeps following your voice.
- **It checks only new audio.** Earlier takes are not checked again unless you change a model or the recording changes.
- **It stays out of the way.** It uses half of this computer's processors, a quarter while the Booth follows your reading, and
  runs below everything else.
- **You can see and stop it.** A **Checking** chip in every page's header, beside your DAW's chip, shows how far it has got;
  press it for the chapter and how many chapters wait. **Pause** turns background checks off (the message that follows has
  **Resume**), and **Cancel** stops this check until the chapter changes again. The Booth has the same chip in its
  top bar, beside **REC** and the recording setup, so nothing covers the text you read.

![The first-time notice before the app checks recordings in the background](../../images/ui/background-check-notice.webp)

## Leaving the Booth

Esc (when nothing is open on top of the Booth) takes you to Script. A [cold read](#a-cold-read) ends without a question. While a take the app started is recording, the ways out that go through the app ask first (Esc, Back, Forward, the jump menu and the shortcuts that open a page, the setup chip, a link that opens another chapter, and a Record that is still starting); closing the window asks as well, reloading it shows the browser engine's own question, and a Back from the first page the window opened on does not. "Stop recording?" says the DAW is recording and leaving
stops it and saves the take. The take is held while the question is open. Focus opens on the question itself, with no button focused, and the take key (Enter, Space, the numpad's Enter or a pedal) stops the take and closes the question, which leaves you in the Booth with the take saved and focus on the page's main area; a second press within half a second of that stop (a pedal that bounces) starts no new take, as after any stop by key. The question names your take keys under its text, in a line that reads "Stops the take and stays, unless a button has focus: then Enter, Num Enter and Space press it." (built from the keys you have bound: it names only the bound ones of those three, and adds "A rebound key, a chord you bound or a MIDI or HID pedal always stops." when you have bound one) (the shortcut sheet does not open over a question), and shows **Esc** beside **Keep recording**. This is the one exception to the take-key rule: only an unmodified Enter, the numpad's Enter and Space on a button you moved to do what that button says, so Tab to **Keep recording** and press Enter to keep recording, or Tab to **Stop and leave** to stop and leave (**Stop and open** when the way out is another chapter, since you stay in the Booth); Esc and a click on **Keep recording** keep recording too. A rebound key such as F8 (not a default take key), a chord you bound a take key to, the mode switch (Ctrl+Alt+Space) and a MIDI or HID pedal never press a button: they stop the take wherever focus is in the question. A footswitch that sends Space or Enter is that key and presses a focused button. With the default keys a key with Shift, Ctrl or Alt held (Shift+Enter, Ctrl+Space) is not a take key: it does nothing there, or presses a focused button, as everywhere in the Booth. After a take key chose **Keep recording**, no take key acts for a second, so a bounce does not stop the take you kept, and the Booth says "You kept the take going. Press again in a moment if you meant to stop." instead of staying silent; Esc and a click are deliberate and start no such wait. When you keep recording with Esc or a click, focus goes back to where it was before the question opened, which is the page body when nothing had focus, so Enter never moves you to another chapter mid-take; a question asked from the chapter picker puts focus back on the picker. If the DAW was already recording
when you came in and the Booth follows that take (the linked project, this chapter's track the only one armed), leaving asks **Leave the Booth?** and does not stop it; a take the Booth does not follow asks nothing.

If the stop does not go through, the question stays open with the DAW's sentence and **Leave anyway** (**Open anyway** for another chapter), and the take may keep recording. That question opens on **Keep recording** and the take key does not answer it: Enter presses the focused button, so Enter keeps the take, and **Leave anyway** is a click or a Tab to it. Words you read after leaving are not checked. Check the recording against the script to find mistakes in them. What the Booth recorded of where in the text the take was read is kept for the chapter the take began in, up to the moment you left; the chapter you opened gets none for it, whatever the DAW does with the take afterwards. A DAW that is slow has taken the stop and not yet confirmed it: the app waits for it, so the take ends when the stop lands and nothing is reported meanwhile. A stop the DAW took and has not confirmed after about 23 seconds leaves the question open with "REAPER took the command but did not confirm it in time, so what it did may not match. Check REAPER."; if the app gets no answer at all in 27 seconds the sentence is "REAPER did not answer in time." (each with the connected DAW's name). A stop or an undo that cannot reach the DAW at all says "REAPER could not be reached." in the same places. When that way out is to another chapter while the take's listening was still starting, and that listening then fails, never answers, or comes up after you left (and is let go), the other chapter shows the take as recording and, once nothing is listening to it, the Booth says "The text could not follow your voice for this take. Press Stop, then record again." The page decides from what it shows then: it says nothing if the take already ended (in the DAW or by you), if the listening it started for the take is running or is still being started (a take the page picks up from the DAW after the failure gets a listening of its own, after ending a cold read if one is running), if you pressed Record again meanwhile, or if its own listening already said it could not follow. It stops nothing itself, because that take is yours to end, and the sentence goes when the take ends. It says nothing when the way out was to another page (the sentence names a Stop that is not on that page).

![Booth - Escape during a take asks "Stop recording?", with the take held until the narrator answers](../../images/ui/booth-flag.webp)

## If something goes wrong

| What you see                                                                                                                                                                                                                                    | What it means and what to do                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Record looks off and a message, or the footer, says why                                                                                                                                                                                         | Press it anyway: it opens the dialog that fixes the problem, or a message that says why. In a window narrower than 1024 px the footer draws no sentence, so no row is added under the text. Nothing records.                                                                                                                          |
| **Not linked to a track**, **Linked to several tracks** or **Track missing** (**Folder missing** and **Linked to several folders** in a Voice folders project)                                                                                  | The chapter has no track in the DAW project, several, or one the project no longer has (**Can't tell** or **Checking the tracks…** while REAPER's list cannot be checked; see [the audio engine panel](navigation.md#the-audio-engine-panel)). **Link track** or **Create a new track** ([Recording](#recording)).                    |
| **REAPER is not connected.** (a toast; the dialog has the same title)                                                                                                                                                                           | REAPER is closed or its bridge has not answered. **Open in REAPER and connect** starts it on the linked project. With no project linked yet, **Link project file…** is the main button and links one.                                                                                                                                 |
| **REAPER has a different project open**                                                                                                                                                                                                         | **Link the open project**, or open the linked project in REAPER and press **Check again**. **DAW settings** shows which file is linked.                                                                                                                                                                                               |
| "REAPER is already recording on another track. Stop it there first." (or the same with several tracks armed or with no track armed; with no project file linked: "REAPER is already recording, and no project file is linked. Link one first.") | A take the Booth does not follow is running (another track armed, several or none, or another project open). Stop it there; Record is ready again at once.                                                                                                                                                                            |
| "The text cannot follow your voice yet"                                                                                                                                                                                                         | The live model is not downloaded, or no microphone is listed. The first take asks to download the model; see [The microphone the Booth listens to](#the-microphone-the-booth-listens-to).                                                                                                                                             |
| "Listening did not stop, so the microphone may still be open. The app keeps trying." (in the Booth and in the Companion)                                                                                                                        | The Booth asked the listening to stop, was refused, and asked once more. The app keeps asking by itself, after 2 seconds, after 10, then each minute and when you come back to the window, and says "Listening stopped." when it works. It asks only while that listening is still the one running. The message stays up to a minute. |
| **Microphone on** in the header of another page                                                                                                                                                                                                 | A listening session is still open, for example one you left reading, or a stop that was refused. See [Something still running](navigation.md#something-still-running).                                                                                                                                                                |
| **Undo** says to use Edit > Undo in the DAW                                                                                                                                                                                                     | You changed something in the DAW after the take, so the app leaves the take alone ([Undoing a take](#undoing-a-take)).                                                                                                                                                                                                                |
| The Booth does not record in Audacity                                                                                                                                                                                                           | Recording from the Booth is not available in Audacity yet. Record in Audacity, or choose the built-in recorder in [Settings](settings.md).                                                                                                                                                                                            |

## What next

- [Checking what you recorded](#checking-what-you-recorded): let the app listen back to each take in the background.
- [Editing](editing.md): a chapter's takes, what was heard against each word, and clean-up.
- [Proof](proof.md): every check's notes on the recording, and your decision on each.
- [Pickups](pickups.md): the lines to record again, and a [pickup session](#a-pickup-session) back in the Booth.

---

[← Story Bible](story-bible.md) · [Index](README.md) · [Editing →](editing.md)
