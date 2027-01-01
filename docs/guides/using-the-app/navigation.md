[Using the app](README.md) › Navigation

# Navigation

The sidebar on the left is grouped by production stage, the way a narrator's week runs: **Production** ([Production](production.md), [Schedule](schedule.md)),
**Prep** ([Script](script.md), [Story Bible](story-bible.md)), **Record** ([Booth](booth.md)), **Edit** ([Editing](editing.md)),
**Review** ([Proof](proof.md), [Pickups](pickups.md)) and **Finish** ([Master & QC](master-and-qc.md), [Delivery](delivery.md)).
From 1360 px wide each group but the first shows as a heading over its pages; Production and Schedule sit straight under the logo. Below that the rail shrinks to icons, grouped by a thin line,
and below 860 px it hides behind a hamburger menu that opens it as a slide-in drawer with the headings back. [Settings](settings.md) lives at the bottom of the sidebar, in every layout, below every group, under a **Dark theme** / **Light theme** item that switches the theme. **Proof** carries a count of
the notes still open (the figure the Proof page draws as Open; pickups have their own badge), **Pickups** the open lines of the Pickups list and **Master & QC** the chapters whose file fails a delivery check; a zero, or a count the app cannot read, shows no badge. The Proof and Pickups counts move as soon as you decide a note on Proof or change the Pickups list, not only when you leave the page.

![Primary navigation sidebar at desktop width](../../images/ui/nav-sidebar-desktop.webp)

Settings and the theme item stay on screen however short the window is: only the list of pages above them scrolls. Below 800 px high the list draws tighter first (smaller gaps, then shorter rows), so it fits without scrolling in the smallest window. Shorter still (zoomed in), the group names give way to a small gap. Where it still does not fit (you have zoomed in, say), it fades at its bottom edge while more pages lie below, and the page you are on is scrolled into view.

A screen reader lists one navigation landmark, **Primary navigation**, at every window width (the sidebar, the icon layout and the drawer); the theme item and **Settings** sit just below it in the same panel, outside that list.

The page you are on is marked with an accent-coloured bar down the left edge of its item, on a slightly darker background; in the icon layout the bar still shows beside the icon.

In the icon layout the rail shows only the icons, centred, with a thin line where each group's heading would be.

![Collapsed navigation rail at rest: icons centred, a thin line between the groups](../../images/ui/nav-rail-collapsed.webp)

![The same rail in the Dark theme](../../images/ui/nav-rail-collapsed-dark.webp)

Hover the rail (or tab into it) and it opens over the page with every label; nothing moves. Choosing an item closes it to its icons at once, so it does not cover the page; it opens again when the pointer leaves it and comes back, or when keyboard focus moves in it.

![Collapsed navigation rail opened over the page on hover](../../images/ui/nav-rail-open.webp)

With no manuscript yet, the pages that need one are shown off, with a small lock: **Schedule, Script, Story Bible, Booth, Editing,
Proof, Pickups, Master & QC** and **Delivery**. **Production** (where the import is), the theme item and **Settings** stay on.
Rest the pointer on an off item for under half a second, or tab to it, and a hint says "Import a manuscript to unlock this page." Press it (or press Enter on it) and a
small note opens beside it with the same reason; nothing on the page moves, and Escape closes the note. An off item is still in
the tab order and keeps its name, so a screen reader reads "Proof, Import a manuscript to unlock this page." The jump menu lists the
same pages off, with the reason under each, and choosing one does nothing.

![With no manuscript, the pages that need one are shown off with a lock and a note explains what unlocks Proof](../../images/ui/nav-off-note.webp)

Off only decides what the rail offers. A page you reach another way (a typed address, Back, a link) opens and says so itself, with
**Import manuscript**, which goes to [Production](production.md#importing-the-manuscript); none opens the import or moves you by itself.
If the manuscript goes while you are on one of these pages, the page stays and asks for it, its rail item turns off where it is, and the
rail shows no note counts, since the notes and pickups the project still holds belong to an earlier manuscript.

## One press, one action

**Enter** in a single-line box that has a **Save** does what that button does (the Merriam-Webster key, a credit template's name, a delivery profile's name and limits, the first-time **Set up the credits** dialog, a Story Bible entry); where Save is off or refuses, the reason is said and what you typed stays. It never sends, starts or deletes anything.

Holding **Enter** or **Space** on a button presses it once; let go and press again to repeat. Arrows that step, zoom or scroll
keep going while held, and take every quick click (the chapter arrows move one chapter for a double click). A double click acts once where the first click changed what is under the pointer: it chose an item in a
menu, or the button went away or now says something else (**Mark recorded** turning into **Mark open again**). The second click
then does nothing, and a separate click a moment later works as usual.

A mouse press on a button, link, tab, switch or tick box that you drag off before letting go does nothing, and the keyboard goes back to where it was, a text box with its cursor included. On **Editing** and **Proof**, where **Space** plays, a click with the mouse on one of the page's buttons does the same: the keyboard goes back to the text, waveform, list or box it was in, and otherwise to the page, so **Space** plays instead of pressing the button again. A button that opens a menu, a dialog or the drawer keeps it, and so does one you press with **Enter**. **Tab** goes on from the button you clicked. One exception on Proof: a click that ends your typing in a note, **Save the note** or **Discard edit**, leaves the keyboard beside that note, on **Edit this note**. When a question holds up a chapter arrow or a chapter picked on the strip and you answer it, the selected note's row takes the keyboard, not the arrow (an arrow pressed and answered with the keys keeps it). Accepting or ignoring a check finding, or deleting a note, with the mouse also leaves no button holding it.

## Skipping the sidebar and changing page

The first `Tab` on any page lands on **Skip to content**, a link that is hidden until it has focus and then shows at the top left. Press `Enter` on it and focus moves into the page, past the sidebar and the header.

When you move to another page (a sidebar item, **Jump to or run…**, `Alt+Left` or `Alt+Right`, `Ctrl+,` for [Settings](settings.md), or the drawer), the window title becomes the page's name, for example "Proof · <!-- brand:name -->Narration Studio<!-- /brand -->", and a screen reader announces the name. Focus moves into the page, so the next `Tab` goes to the page's own controls rather than the item of the page you left. Opening a different chapter on the same page changes neither the title nor focus. From the drawer, focus goes back to the hamburger button as before, and the title and the announcement tell you where you are.

## Something still running

If something is still running that the page you are on does not show, the header says so just left of the engine chip:

- **REAPER is recording** (or your DAW's name): a take the app started is still recording, for example after **Leave anyway** in the Booth.
- **Microphone on**: a listening session is still open. A recording is named first when both run.

Press the words to open the Booth. The stop button beside them is **Stop the recording** or **Turn the microphone off**. A stopped take is kept, and a **Take saved** message offers **Undo** when the DAW can take the take back. A pickup the take ran over is not marked recorded from here. Suspected lines flagged before you left the Booth are added to Pickups when the take ends, however it ends while the app can hear it, and one **Undo** covers them; see [the Booth](booth.md). A take you stop with the DAW's own Stop button while no Booth is open gets the same **Take saved** message and a place in the History. If the stop is refused or not answered, the mark stays and a message says so (also when the DAW has another project open). If the DAW turns out to be recording something the app did not start, nothing is stopped, the message says to stop it in the DAW, and the mark goes. **Stop and close**, asked when you close the window with a take running and the Booth not open, stops the take the same way (see [the Booth](booth.md)).

The mark is not shown in the Booth or the Companion, which show this themselves, nor for a take you started by hand in the DAW. It goes when the recording or the listening ends; a recording the Booth stops following (on another track, or with another project open) keeps its mark until the DAW stops recording.

## The header and the footer

What an undo did, or why it could not, comes in front of any message already showing. Messages that come and go (the toast with **Undo** or **Retry**) float over the page, at the bottom centre, above the bars along the bottom (the Booth's footer, Editing's playback bar, the key hints). The page keeps its whole height and nothing on it moves when one comes. A message never covers a button, a field or a row you can press (a table row on Proof, the Story Bible or Master & QC), though it may float over the text you read or edit (Editing's script, the Booth's reading): where one is under it, including the button you just pressed, it moves along the bottom, up, or to a narrower width until it is clear. In a window at least 960 px wide where no full message fits, one shows on a single line, as wide as fits down to 16 rem, in any clear gap; its whole text shows when you point at it or move focus to its buttons, and a screen reader reads all of it. Where not even that fits anywhere in the window, the message waits, read out and counted, and shows as soon as a spot is clear; `F6` shows it on a single line and moves focus to it. Below 960 px a message stands where it covers the least. It never stands over the header, the sidebar, an open menu, a popover or the navigation drawer, at any width: while a menu or popover leaves it no room it waits, read out and counted, and `F6` shows it. Up to three show at once, by rank: errors first, then a message with **Undo**, then one with another button, then a plain notice. They stand in that order, the newest first within a rank, so the Booth's **Take saved** stands above its **Check this recording** offer. More wait, with a small **1 more** count on the top message, and show as the others go. A message that shows stays until its time is up or you close it, unless one of a higher rank needs its place (an error over any other, the newest **Undo** over an older notice) or the page leaves it no room clear of the buttons. Then it waits again, and when it shows again its time goes on from where it was. The message that has focus keeps its place. Over an open dialog, and in a window less than 500 px tall, one shows at a time (in the Booth, below 700 px). While the jump menu is open no message shows: they wait for it to close, their time held, and focus that was on a message goes back to it when the menu closes. The top message shows the key that reaches it (`F6`, or the key you set in Settings) where its text leaves room, not on a one-line message and not while you type in a text box (`Ctrl+F6` works there); a screen reader hears it on the top message's first button, where `F6` lands. `F6` moves focus to the top message from anywhere, a menu or a dialog included; from a text box press `Ctrl+F6`. The jump menu is the exception: it keeps the keys while it is open. So a message's **Undo** or **Retry** is one key away (in the Booth, Space and Enter stay the take's keys even on a message's button, so there press **Undo** with the pointer or the Undo key). After **Retry** in a message, the keyboard never goes back to a button that starts a check: in **Check recordings** it goes to the first chapter in the list; if every message is waiting (no clear spot, or an open menu or popover), `F6` shows the top one on a single line and moves focus to it. `F6` again goes to the next one (an error that arrived meanwhile first), and past the last back to where you were; `Shift+F6` goes to the message above, and from the top one back to where you were; `Tab` walks the messages in the order they stand and, past the last, goes on to the control after the one you were on, so it keeps going round the page; `Shift+Tab` before the first goes back to where you were. A screen reader hears each message once, and how many wait once a burst has settled. A message that a page could not read something goes when you leave that page. While the pointer is on a message, none of them goes and no other joins them, so the one under it stays where it is (a menu or popover that opens under it, or from 960 px wide a button the page draws under it, still moves it aside); while focus is in one, none of them goes, and the one with focus stays where it is: a new message joins above it, or waits until focus leaves; the messages still never stand over a button, and when focus leaves they are placed again. With focus in a message, `Esc` closes it and nothing else, and focus goes to the next message, or back where it was once none is left. Only the message of the newest change offers **Undo**. An undo is said in one sentence whichever way you undo it, the message's **Undo**, `Ctrl+Z` or the undo history: the message's own ("Undone: Deleted 3 words and their audio in REAPER."), or "Undone:" and the change's name when it had no message. In the Booth, taking back a take also shows **Removed the last take.** A long message shows two lines and scrolls inside the message (Tab reaches it).

The header is short, and the same on every page. Left to right: the **Project** label (hidden on a narrow window), the project's name, a zoom chip when you are zoomed,
the engine chip, and **Jump to or run…** (`Ctrl+K`) at the right end. The zoom chip appears on the left of the engine chip, in the header's empty middle, so nothing else moves when it comes or goes; the engine chip is just left of the jump button, so its width changing with the DAW's state ("REAPER", "REAPER: Not running") moves only the chip and the controls to its right keep their place. Below 860 px a hamburger button at the far left opens the sidebar as a drawer.
The project's name, with a down arrow after it, is a button (**Switch project**): it opens the project picker over the project you have open, with **Back** to return to it (Escape does the same), and opening a
recent project there switches to it. While the app is still writing to the open project (an import and the Story Bible work after it, a Story Bible edit or build, a reading session starting, or other running work such as a download) the switch is refused with "The app is busy, so the current project was left unchanged.": wait for it to finish and open the project again. Like every other way out of a page, it asks first when the page holds something: unsaved changes in [Settings](settings.md) (**Unsaved changes**), text typed in an editor that has not been saved yet (**Unsaved changes**; each page's own guide says which of its editors do this), or a take recording in the Booth (**Stop recording?**, which names the page you are going to, by the name the rail gives it: "Leaving the Booth for Script stops it."; after **Stop and leave** stops the take, **Take saved** shows on that page, with its **Undo** unless the take marked pickups or added suspected lines to them, see [the Booth](booth.md)). **Save & continue** never drops anything: when a save fails it keeps you where you are, with what you typed, and says so (with the reason, when the form knows it, and the field at fault brought into view and focused; for a Story Bible entry with no one field at fault, its own Save is focused); when a save does not answer within 15 seconds it stops waiting and gives you **Keep editing** and **Discard & continue** back. If that save lands after all while the question is still open, the question closes and you stay on the page: what you typed is saved, and you choose again where to go. When something typed cannot be saved from the question at all, the question says so in one sentence ("... still needs ...") and offers only **Keep editing** and **Discard & continue**; a page's guide names which of its editors can be in that state. A way out that is not a button saying it discards (going to another page) asks; where an editor holds text, its own Escape and closing its panel ask the same way (each page's guide says which editors do); a button that says it discards or deletes (**Discard changes**, **Delete**, **Discard**) does not. Only **Discard & continue** drops what you typed. **Keep editing** puts you back in the text box you were last typing in, with the cursor where it was, when that box is still on screen (a form that closed for the question, such as **Add a pickup by hand**, stays closed). The question ends "before leaving?" when you are going to another page or closing the app, and "before you continue?" for a change inside the page (another category, entry or note), or names the change. Closing the app window asks the same question when unsaved changes or text in an editor are held (not for a take that is recording): **Keep editing** keeps the window open with what you typed, **Save & continue** saves and then closes it, and **Discard & continue** closes it and drops what you typed. Closing the app to install an update does not ask: save or discard before you accept it.

A question that asks before it acts (a delete, a clear, a reset) is busy while the app does it. If the app has not answered after
10 seconds, **Cancel** reads **Close** and works again, as do the close button and Escape, and the question says "This is taking
longer than it should. You can close this; it may still finish." Closing it stops nothing: what the app then answers is still shown or said. The **Unsaved changes** question is the
exception: it has its own 15-second limit, described above. A manuscript offered by the app that you close this way is not imported. If you ask again for an entry or
delivery profile delete, a clear of the project's data or a level match that has not answered yet, even after leaving its page, the
question says it is still running and will not send it twice.

Switching project reopens the Booth, Editing and the [Companion](booth.md#companion-mode) on the new project. The Booth and the Companion take
the chapter of a running reading session first. Otherwise every chapter page reopens on that project's last chapter, the one you last chose
on any of them (a pick or a step, or the click on a link into a chapter page), then falls back on its own: the Booth and the Companion to the chapter the DAW is on,
else the chapter you last had open in the Script, else the first chapter with text; Editing to its first chapter with text; Proof to All chapters (it also
opens on All chapters when that was your last choice there); Master & QC to its first failing file, else its first file (with nothing measured nothing is selected and no chapter bar shows). Pickups opens on All chapters, or on the chapter you left it on when you come Back to it from the Booth; a chapter chosen on Pickups is saved for the other pages, but Pickups itself reopens on All chapters.
A chapter named only by a typed or pasted address, or reached with Back or Forward, is shown but not remembered.

A page you open from the navigation, the jump menu or a link starts at its top. Back and Forward return to the place you were on it; on the Story Bible that is the entry you had open, with the list and the entry scrolled as you left them.

In [Settings](settings.md), edited fields and the settings panels (such as **Recording check rules** under Speech to text), a key pasted into the Merriam-Webster box, a [credit template](settings.md#credits) edited and not yet saved, and credit project values still waiting to be saved (a slow or failed save), are held this way. Changing the category, the search or the filter, or closing **Advanced**, over one of them asks too (**Unsaved changes**, "... before you continue?"), and **Keep editing** keeps the text, with the Search box showing what the results are for. While that question is open, a save that fails is only said in a message: no second question opens over it, and the text is still held. A message saying something did not save when you tried to leave goes once nothing is left unsaved.

On [Proof](proof.md), a note typed on a finding and not yet added, or an edit of one not yet saved, is held this way.

In the [Story Bible](story-bible.md), an entry being edited, a relationship, a name typed in **Add a name**, a note beside **Approve**, a suggestion's edit and a name typed in **New type** (Settings) are held this way; a new entry before a category is chosen and the ones that cannot be saved from the question say so ("... still needs a category chosen." or "... can't be saved yet.").

On the [Script](script.md), a reply or an edit of a note message typed and not yet saved, and a pronunciation typed under **Save to my dictionary**, are held this way, and so is a note being written in the Mark dialog.

On a page with keys of its own (Script, Proof, Editing), the keys are listed in a footer along the bottom of the window, the full width of the page like the header, under the page's own content. It stays put while the page scrolls. The Booth fills the window, and its keys are the bottom row of the Booth.

![Proof: the key reminders in the footer, the full width of the page under the notes and the Inspector](../../images/ui/nav-page-footer.webp)

There are no Back and Forward, Undo or History buttons, folder icon or always-visible zoom controls in the header, and no timer chip. Reach them from **Jump to or run…** or by key: Back and Forward are `Alt+Left` and `Alt+Right`, Undo is `Ctrl+Z`, the undo history is `Ctrl+Shift+H`, and zoom is `Ctrl+=`, `Ctrl+-` and `Ctrl+0` ([the table below](#jump-to-or-run) lists each command and when it is off). The undo history shows each change's name on as many lines as it takes; a name shortened in a message is fuller there.

### Jump to or run

Jump to or run… opens the jump menu: type to find a page, a chapter or a command, or type `>` to list commands only. In `Ctrl+K`, a page whose name you type (from three letters, or a short whole word such as "qc") comes before anything found in the text. Escape, or a press anywhere outside the menu,
closes it, and focus returns to where it was. A second Enter within half a second of picking a row does not start a take in a Booth the row opens; the Booth says it was ignored. The menu is a list box: a screen reader hears the page's name when it opens ("On the Script page"), then the number of results as you type. The header has no other buttons, so everything else you might look for there is a command in the menu, with its key beside it; a command that cannot run now stays listed, off, with the reason under it. The menu draws the first 100 matches and says "Showing 100 of 5000" below them when a long book has more; type more of the name to narrow the list. A name too long for its row is cut at the row's edge. With no project open the menu offers Settings and no page or chapter, and the commands that need a project (Import and Replace manuscript, Open Companion) are off with the reason "Open a project first". Over the project picker, choosing a page, a chapter or Settings closes the picker and opens it:

| Command                                              | Key                                                                           | Off when                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Back, Forward                                        | `Alt+Left`, `Alt+Right`, or the mouse's back and forward buttons              | there is no earlier or later page                                           |
| Undo: <the last change>, named                       | `Ctrl+Z` (in a text box you have typed in, it takes back your typing instead) | the journal has nothing to undo (it reads plain Undo)                       |
| Save the open form and the DAW project               | `Ctrl+S` (`Cmd+S` on macOS), also in a text box                               | never: the message says what was saved and why the rest was not (see below) |
| Open the undo history                                | `Ctrl+Shift+H`                                                                | never                                                                       |
| Zoom in, Zoom out, Reset zoom to 100%                | `Ctrl+=`, `Ctrl+-`, `Ctrl+0`; also Ctrl+scroll                                | already at the largest or smallest size, or already at 100%                 |
| Switch project…                                      | none                                                                          | never                                                                       |
| Settings: <category>, one for each Settings category | none                                                                          | never                                                                       |
| Import manuscript…, Replace manuscript…              | none                                                                          | the project already has a manuscript (Import), or has none (Replace)        |
| Toggle dark theme                                    | none                                                                          | never                                                                       |
| Set zoom to N%, one for each zoom step               | none                                                                          | already at that level                                                       |

If the bookmarks cannot be read on Script or in the Booth, the menu shows **The bookmarks could not be read** with **Retry**; choosing it reads them again and leaves the menu open.

**Ctrl+S** saves a Story Bible entry you are editing and the DAW project together. The entry stays open, with your cursor where it was, and afterwards counts as saved. One message says both, the problem first: **Saved “Alice” and the project in REAPER.**, or for example **“Alice” was not saved: …** with the field marked, while the project is still saved. With no REAPER project linked it says so. Other unsaved text is not saved by it, and the message says which ("Your reply is not sent yet."). With nothing typed it saves the project, as before.

![The jump menu open over the page: type to find a page, a chapter or a command](../../images/ui/nav-jump-menu.webp)

A group opens in place of the list. The second click of a double click on a group, or on the way back, chooses nothing.

### On this page

The menu knows the page you are on. What the page offers right now is listed first, under **On this page**, one row per group (with nothing typed) or the matching items (when you type), and the commands above come after it. What a page offers follows what is on it, not only which page it is, and an item that cannot run now stays listed, off, with the reason. A chapter the page lists is not listed again under **Chapters**.

| Page        | Offers                                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production  | **Chapters** (scrolls to its row), **Checks** (check recordings, read the stage suggestions again), **Actions** (export the status report, start a session, stop the timer, off while none runs)                                         |
| Script      | **Chapters**; **Story Bible** entries (found by any of their names); **Mark types** (mark the selected text; off until some is selected); **Search**, while a search is showing ([Searching the script](script.md#searching-the-script)) |
| Story Bible | **Entries**, found by any of their names; choosing one opens it, and clears a search or filter that hides its row                                                                                                                        |
| Booth       | **Chapters** (off during a take), **Transport** (record or stop, roll again during a take, next and back one phrase), the pickup steps when a pickup session is open                                                                     |
| Editing     | **Chapters**; **Selection** (delete, mute and add FX, off with the reason until words are selected or when the DAW cannot); **Checks** (check the recording); **Drawer** tabs the DAW offers                                             |
| Proof       | **Chapters** with their open-note counts; **Selected note** (needs pickup, fix in edit, fine as read, defer; off until a note is selected); **Checks**                                                                                   |
| Pickups     | the open **Pickups** lines (shows and selects the line), **Chapter** (show every chapter or only one), **Actions** (check recordings, open in the Booth, add as markers in the DAW)                                                      |
| Settings    | **Categories**, and every setting by its label under its category, including the settings that live on another page; a setting that does not apply to this project's recording tool is off with the reason                               |

![Editing - the jump menu typed "selected": the selection actions under On this page, each off with its reason](../../images/ui/nav-jump-menu-editing.webp)

![Settings - the jump menu typed "microphone": the setting under its category in On this page](../../images/ui/nav-jump-menu-settings.webp)

`Ctrl+F` opens the same menu searching only the page: its items and its text, no pages or commands. `Backspace` on an empty field widens it to everything. On a page that offers nothing, `Ctrl+F` opens the whole menu. It does the same on every page; on [Proof](proof.md) the page's search includes the notes. Items that need the DAW or the host are added a moment after the menu opens, and the menu never waits for them.

Undo takes back the last change you made in the app, and a message's own **Undo** takes back the change it is about. A message shows the Undo key only while the key would take back that same change; after a newer one, its **Undo** button still takes back its own change, except where that change is in the DAW (a take, cut words), which is undone newest first: the app says which change to undo first. Either way a message says what was taken back ("Undone: …"), naming the thing, such as the words a mark or a bookmark is on or the chapter of a take, so you know even from another page. One such message shows at a time, and it says why when a change could not be undone; the page does not move to the thing. The undo history lists the changes you can undo, each with the time it was made, in a panel that slides in from the right; it keeps the newest 40 and says so when it is full, and `Ctrl+Z` works with the panel open too, and the list follows. Undoing a change made in the DAW waits for the DAW to answer, which on a slow connection can take most of a minute; a message says it is waiting, and the change's **Undo** in the history is busy until then. If the DAW took the undo and did not confirm it, the history offers a **Remove from history** button in place of **Undo**: it changes nothing in the DAW, and lets you undo your other changes again. Older changes of the same kind are then offered it too; undo those in the DAW. In the Booth the take keys start and stop a take even with a button in the panel focused, so the panel's last line also names the key that presses it (**Shift Enter**).
The **Undo** on a message beside a change goes away once it would no longer be true: when you undo that change another way (`Ctrl+Z`, the jump menu or the history), open another page or chapter, or switch project.
A running [production stage timer](production.md#the-stage-timer) is not in the header: its clock and chapter ("0:42:07 · timer on Chapter 6") sit beside **Stop timer** at the top of the Production page, and only there.

Right-clicking empty space in a page opens a menu with a **Go to** submenu of the eleven pages (the one you are on is checked), **Jump menu…** (`Ctrl+K`), **Search this page** (`Ctrl+F`) and a **View** submenu of the zoom steps and the theme.

The engine chip, just left of **Jump to or run…**, names the audio engine the project records with (REAPER, Audacity or Built-in), with a
dot for how it is doing, and says in words when something needs you. Hover it for the detail (the tooltip ends with where a press goes), and click it to open the
[audio engine panel](#the-audio-engine-panel), where the project's `.rpp` file is linked or changed:

- **Green dot, "REAPER"**: the DAW is running with the linked project open.
- **Amber dot, "REAPER: Not running"**: the DAW is not running. Open it to carry on. The panel says so too, with when the app last checked and **Check again**. After you choose REAPER in [Settings](settings.md) the chip shows REAPER's own state from the first moment, never Audacity's.
- **Amber dot, "REAPER: Starting"**: the app is opening the DAW on the linked project and is waiting for it to answer. Hover it for "The app is starting it"; the panel says "REAPER is starting." Nothing needs you yet.
- **Amber dot, "REAPER: Other project"**: the DAW has another project open than the linked one. Link the open project instead,
  or switch the DAW to the linked file.
- **Quiet dot, "REAPER: Not linked"**: nothing is linked yet.

On a narrow window the chip drops the DAW's name and keeps the words ("Other project").

- **Audacity**: the chip follows the project's choice the moment you change **Record with** in [Settings](settings.md) or open another project, and until Audacity has answered it reads "Audacity: Not running", never REAPER's state. The dot follows the Audacity link. The chip's hover text gives the next step (turn scripting on, start Audacity on the linked project, close and start it from the app, or close the dialog it may be waiting on). The panel then shows the Audacity link card instead of the REAPER project and tools, with the [track list](#linking-chapters-to-tracks) read from Audacity.
- **Built-in**: the project records in the app. Clicking this chip opens Settings > Recording & DAW, not the panel, since there is no DAW to link. Choose it with the **Recording** radios in [Settings](settings.md), where it can be chosen only when the app can capture audio.

## Moving around: Back and Forward

Two jump-menu commands walk the pages you have visited in this project, the way a browser's Back
and Forward do: **Back** (`Alt+Left`, or your mouse's back button) returns to the page you came from; **Forward**
(`Alt+Right`, or your mouse's forward button) goes there again after a Back. Each is listed off — with the reason
under it — when there is nowhere to go: Back on the first page you opened in this project, Forward until you
have gone Back at least once. Switching to a different project starts a fresh history; Back does not cross into
the project you left.

Back and Forward respect the same checks the nav does: leaving unsaved changes in [Settings](settings.md) asks
first, and leaving a chapter's [Proof view](proof.md#the-chapter-view) while a comparison is under way or
showing results resets it the same way. Otherwise they only move between pages: the previous
chapter, or the previous Story Bible entry, is not a Back step.

During a take in the [Booth](booth.md), Back and Forward ask **Stop recording?** first. The question does not name a page, because a step in the history does not know where it lands ("Leaving the Booth stops it and saves the take.").

With a panel, dialog, menu or popover open, Back and Forward close the top one, as `Esc` or its Close button would, and you stay on the page. This goes for `Alt+Left` and `Alt+Right`, the mouse's buttons and the browser's own Back and Forward; focus goes where `Esc` sends it, and what asks before it drops your text on `Esc` asks here too. The next press moves as usual. A question (**Stop recording?**, **Unsaved changes**) stays as it is, and so does a dialog that cannot be closed while it works; **Approve this render?** with a macro name to type closes as a form does. A held key moves once. After a press that closed something or met a question, a second press within half a second does nothing, so a double press closes a panel and never also leaves the page; with nothing open, two quick presses are two steps. A side panel that is part of a page is not one of these: Back leaves the page.

A box that saves when you click or Tab out of it saves what you typed before any of these moves, even when the move comes from a key and the cursor is still in the box.

A link the app cannot open (a typed address it cannot read, or one that names a chapter or line the book does not have) shows
**This link could not be opened** with **Open** _page_ (the solid button) and **Go to Production** (quieter); both replace the link, so Back does not return to it. While a take records in the Booth, such a link does not replace the Booth: a chapter the manuscript lacks asks **Stop recording?** like any other chapter, and a malformed address says what is wrong in a message and is put back and ignored, so the take goes on and ending it does not show the card.
A link to a chapter the list does not have yet is checked first: the list is read once more, and meanwhile Proof, Editing and the Booth show their title and grey blocks with **Checking this link…** (the Booth, which has no sidebar, adds **Go to Production**). If the chapter turns up the page opens; if the list cannot be read, the page opens as well.
The [Booth](booth.md#the-credits) fills the window and has no rail, so there Escape also leaves the message: for [Pickups](pickups.md) when the link still names pickups, otherwise for [Script](script.md).

## Zoom

The jump menu has three zoom commands that make the whole app bigger or smaller: **Zoom out** (`Ctrl+-`), **Zoom in** (`Ctrl+=`) and
**Reset zoom to 100%** (`Ctrl+0`). They step through 100%, 110%, 125%, 150%, 175% and 200%; zoom out is off at 100%, zoom in at 200%, and reset at 100%, since there is
nothing to reset. The numpad's `+`, `-` and `0` keys do the same as their main-row equivalents.

While the zoom is anything but 100%, a **zoom chip** with the level ("125%") appears in the header, left of the engine chip. Press it and the
jump menu opens already on the Zoom commands. At 100% the chip is not there.

![The header at 125% zoom: the chip just left of the jump button](../../images/ui/nav-zoom-chip.webp)

This is the app's real zoom — the same one a Ctrl+scroll or a touchpad pinch already does — not a text-size
setting, so it reflows the whole layout through the sidebar, icon rail and drawer breakpoints exactly as a
narrower window would. Ctrl+scroll and pinch keep working at any level, including below 100%; the chip
follows them. A level pushed above 200% by Ctrl+scroll or pinch is brought back to
200% automatically, since layouts below the app's minimum window width get cramped past that point. A change is
announced once, for a screen reader, after the level settles — not on every wheel notch.

Zoom is one setting for the whole app, not a page or a project. It is not [Script](script.md)'s own text settings (font, size, line spacing and column width),
which stay independent and multiply with app zoom.

The level is remembered across launches: quit at 125% and the app opens at 125% next time, with no flash at
100% first. It is a machine-wide setting like the microphone the Booth listens to ([Settings](settings.md)), not a project one, so it
follows you between projects rather than resetting when you switch.

## The audio engine panel

Click the engine chip in the header (just left of **Jump to or run…**), or the recording-setup chip in the [Booth](booth.md), to open the audio engine panel over whatever page you are on: every chip that names the DAW leads here. Its gear button at the top (**Recording settings**) opens Settings > Recording & DAW, where the project's engine is chosen; **Show what each recording tool can do** (an icon button) opens the [capabilities list](settings.md#capabilities): what each recording tool can do, and what the linked one does now.
It holds everything about the REAPER project itself rather than one stage of the work: the linked project
file, the REAPER tools, chapter sync, the project's tracks and each chapter's link to its track. Close it
with its close button, Escape or a click beside it. Every "Open the audio engine panel" pointer in the app, in a message or a dialog, opens it over the page you are on and closes the dialog it was in. (It replaced the Tracks page; an old link to that page
opens [Proof](proof.md) with this panel open over it.)

![The audio engine panel open over the Production home](../../images/ui/engine-panel.webp)

### The REAPER project

The panel reads the project's REAPER project file (`.rpp`) directly, so it needs neither REAPER running
nor an imported manuscript; its [REAPER tools](#reaper-tools) are the exception. It shows the file it read
and, beside the heading, a link icon (**Link a project file**, or **Change the linked file** once one is linked): the link a chapter's [Proof view](proof.md#comparing-the-recording-with-the-script) needs,
and the same one [Settings](settings.md#daw-integration) makes. The file can be anywhere: in the project
folder or a subfolder of it (the link then survives moving the whole project), or in a separate folder or
drive kept for REAPER (a short note says where the file and the project are). When REAPER has a different project
open than the linked one, a warning box in the card says so. **Open this book's project** brings the linked project in front
in REAPER, in the tab that holds it or a new one, changing no open project; if it cannot, a message says why. **Link the open
project…** picks the file REAPER has open, and **Check again** reads the project's state from the app again at once. The box
says what it is waiting for ("Waiting for REAPER to open the linked project") and when the app last checked ("Last checked 4 s
ago").

![The audio engine panel when REAPER has a different project open: the notice with Open this book's project, Link the open project and Check again](../../images/ui/engine-panel-wrong-project.webp)

If the project folder holds more than one `.rpp` file, the panel asks which one to read: each file is a row with its name
first and its folder under it, and pressing the row reads that file. Backup copies
(`.rpp-bak`, or files inside a subfolder such as Backups) aren't offered. The choice is remembered for the
project.

![The audio engine panel asking which of two REAPER project files to use](../../images/ui/engine-panel-rpp-picker.webp)

If the project folder cannot be read, the card says "The project file was not read.", a message says why, and **Read the project again** stays beside the
heading until the read works. An Audacity project's card says "Tracks not read" and keeps the same button until they are.

If the folder has no `.rpp` file at all, the panel says so. Save the REAPER project into the project folder
and open the panel again.

![The audio engine panel explaining that no REAPER project file was found](../../images/ui/engine-panel-no-project-file.webp)

### An Audacity project

When the project records with Audacity, the **Audacity project** card replaces the REAPER project section and the REAPER tools are not shown.
The Chapter links list below it comes from the snapshot the app takes while Audacity answers, and refreshes when the card hears from Audacity (a
change, or **Check again**, which shows "Checked" with the time beside it once it has asked). Until Audacity has answered with the project open, the panel says no tracks have been read from Audacity yet.

### Tracks

The panel lists the project's tracks once, in [Chapter links](#linking-chapters-to-tracks): each chapter with the track it is linked to, and
every track of the project in a row's picker. There is no separate list of tracks to scroll, so the panel scrolls as one. To hear a
chapter, open it on [Editing](editing.md).

A linked track whose audio cannot play (a source file missing on disk, or an item that is not audio, such as MIDI) shows a warning triangle beside its name in Chapter links; hold the pointer on it for the reason. The panel no longer shows a track's mute state or how many of its items play.

### REAPER tools

The first time a project is opened on a computer, this panel draws the tools from the saved project file's tracks while the app is still reading them from REAPER, so a slow REAPER does not hold them back. Chapter links appears once the app has also read which tracks the chapters are linked to. Until REAPER answers, the tools are off (hold the pointer on one: **Reading tracks…**) and creating a track waits. If the read fails, those tracks stay, the tools stay off and give the reason, and the refresh button beside Chapter links tries again.

If REAPER stops answering after the tools have read its tracks, the tools go off and say the tracks could not be read again; they come back when a read succeeds.

When the project has tracks, the REAPER tools sit in their own card under the project, one icon each; hold the pointer on one for its name. **Link chapters to tracks** and
**Prepare the chapter render** change the project open in REAPER, through the app's bridge
REAPER starts when it opens; nothing is written until you press the dialog's action button. The app puts the
bridge in REAPER and connects to it without you running anything in REAPER.

**Link chapters to tracks** (shown once a manuscript is imported) stamps each chapter's identity onto the REAPER
items that hold its recording. It reads REAPER's tracks again when it opens, and has its own **Refresh**, so a track you
have just added in REAPER can be picked. It opens with the links the **Chapter links** list shows, the opening and
closing credits included, and the two stay in step: choosing a track here links the chapter, **Not linked**
clears the link, and either shows in the other at once. A track links to one chapter: choosing a track another chapter holds moves it. The track's name in the pick list says who holds it first (“Click Track (linked to Chapter 2: The Pool of Tears)”), by the chapter's name as the manuscript has it now, the same in every pick list and in the message after a pick, and a toast says which chapter is now not linked, from the dialog and from the Chapter links list alike; if the change was made but the list could not be read again, the message says so; the dialog's Read current stamps button waits while a stamp runs, and Stamp waits while a read runs. In this dialog a folder is named with how many it holds: voices in a Voice folders project (“Chapter 1 · 3 voices”), tracks in any other, as the track picker counts them (“Chapters · 8 tracks”). A folder in that dialog's list reads "name · N voices", the way the Chapter links list names it, so it is not taken for a single track. **To stamp** shows how many of that track's items (for a folder of voices, the items on every voice inside it, except those on a track linked to another chapter) will
carry the chapter's identity, and **Stamp N items** writes it. While the items are still being read, **Stamp items** and the dashes in the count column say **Reading tracks…** (or that the tracks could not be read, when they could not), and with nothing to stamp the button says so on its tooltip. A folder that holds a track another chapter is linked to still links when chosen, and a line under the table says the folder also holds another chapter's track: the items on that other track stay with the other chapter. A chapter linked to a track inside another chapter's folder is its own chapter for stamping, so its items carry its identity and not the folder chapter's; the folder chapter's recorded length and recorded end still count that track. While a stamp runs the pickers are off, and the button reads **Close**, which leaves the dialog without stopping the stamp. The credits are linked here but not stamped. What the stamp did, or why it failed, shows at the top
of the dialog. An item already stamped with a
different chapter is left alone unless you tick **Overwrite items already stamped with a different
chapter**, and items REAPER no longer has are listed as stale. **Read current stamps** lists what the
project carries now, with each item's status (OK, Text changed since stamping, Manuscript re-imported
since stamping, Chapter no longer in the manuscript, and so on); if reading fails, the reason shows there, under
the button. A stamp does not fill the list: press **Read current stamps** to see what it wrote, and the list says "Nothing is stamped yet" only after a read that found nothing. This is not the same as the
[Chapter links](#linking-chapters-to-tracks) list below: that list is kept by the app and changes
nothing in REAPER, and the dialog starts with every chapter Not linked whatever the list says.

The lines to record again have their own page, [Pickups](pickups.md); a proofer's CSV sheet is imported on
[Proof](proof.md#the-notes).

**Prepare the chapter render** sets REAPER's render to every chapter region, names each file after its
region, and saves into the **Output folder** (a `renders` folder in the project to start with). Press
**Configure render** and it lists the files the render will create. It never renders anything itself:
press Render in REAPER (Ctrl+Alt+R or File > Render) to create the files. Once it is configured, **Close** is the main
button. If the project has no chapter regions yet, it warns you and offers **Create chapter regions…**, which opens
that tool in its place.

**Create chapter regions** plans one REAPER region per chapter with a confirmed track link, plus an
**Opening credits track** and **Closing credits track** you choose in the dialog, and shows the plan
before writing anything: each row's title, track, start, end and status (New region, Already exists,
Moves an existing region, or Several regions share this title). A chapter or credits track with nothing
to plan is listed under **Not planned**, one line per reason naming its chapters (for example, "No track is linked to this
chapter. Chapter 2, Chapter 3").
Tick **Move an existing region that shares a chapter's title, instead of adding a second one** to move a
same-titled region instead of adding another; left unticked, a region that would move or is ambiguous
still gets a new one alongside it. **Create N regions** writes the plan in one step and reports what
happened, naming only the counts that aren't zero ("Sent 3: 2 created, 1 already existed."); **Close** then becomes the
main button. While REAPER is not answering, **Create N regions** stays disabled and says why. The plan's column names stay in view while you scroll a long plan, as they do in
**Link chapters to tracks**.

**Embed chapter tags** is not here: it writes into the finished book MP3 and never talks to REAPER, so it sits beside the build on [Delivery](delivery.md#embedding-chapter-tags).

**Open the cleanup tools** opens a repair tool in REAPER on the items you have selected there. Select the items
in REAPER first, then press **Open** beside the tool. **Repair Pops/Clicks** is REAPER's own dialog
(REAPER 7.80 or later); **Magnolius DeClick** is a free third-party script for mouth clicks, and works only
if you installed it in REAPER yourself (ReaPack, or Actions > Load ReaScript). The app never
installs it. Opening a tool changes nothing: you apply or cancel the repair in its own window, and REAPER's
Undo takes it back. What happened shows under the tool you opened; if nothing is selected, the tool is missing, or
your REAPER is too old, it says so there.

### Linking chapters to tracks

Chapter links, below the REAPER tools and Chapter sync, shows every narration chapter (not a chapter removed from recording) with the track it's confirmed
to, so checks that need to know "which audio is this chapter" (the [editing check](#editing-check)
below, an evidence view) don't guess by name. Each row is the chapter, its status, its track and its actions. The status is an icon (a plug with a check for **Linked**, a plain plug for **Not linked**, a plug with an exclamation mark for **Track missing**; hover or focus it for the words, which say folder where the project has Voice folders: **Folder missing**, **Several folders**), so the track gets the room to show its name; hover a name that is cut off for the rest. A chapter
starts **Not linked** with its track list on **Choose a track** (**Choose a folder** in a Voice folders project): pick a track, then press the check icon (**Use this track**), which stays off until you
have picked one. Hover or focus the check to see what it will do with your pick before you press it: which track it links and what that is (a single track, or a folder of 3 voices, or of 3 tracks in a project without Voice folders), the link it replaces (for a chapter linked to several, how many it replaces), and any chapter that would lose the track. A track another chapter already has is marked in the list with the chapter that has it, and a folder's row in the list says how many it holds (**3 voices**, or **3 tracks** in a project without Voice folders); a single track needs no words, its mark says it is not a folder, and the closed list's tooltip names what you picked. When the project has folders, the list is the same tree in a popover: the matcher's best match comes first with its folder path, a search box flattens the list to the matches with their paths, and a folder with no audio of its own is shown but can't be chosen (a folder that holds audio can), unless the project uses [Voice folders](#voice-folders). A confirmed chapter shows the Linked icon with the track's name, and an arrows icon (**Change the track**) and an eraser icon (**Clear the link**). Change
replaces the chapter's link, so a chapter is never left linked to two tracks; a track already
linked to another chapter moves to this one. Clear removes every link the chapter has. A chapter that holds more than one link (left by an older version) shows **Several tracks** (**Several folders** in a Voice folders project), here, in the Booth and in the **Link chapters to tracks** dialog, which will not record on it until you press Change and choose one; Editing, Proof and the Pickups list go on using the first of its tracks. Clearing a link leaves the row on **Choose a track** with the check off. If the
confirmed track is deleted, or the project points somewhere else, the chapter shows **Track
missing** until it's relinked or cleared. The list starts with **Opening credits** and ends with **Closing credits** (when the Script page has them), which link, change and clear the same way; their menu is a chapter's (**Open in Editing**, **Open in Proof**, **Editing check…**). These links are kept in the app's own project data and never
change the REAPER project.

![The audio engine panel's chapter links list with one chapter confirmed to a track](../../images/ui/engine-panel-chapter-links.webp)

To check a link again, press Change and then the check on the track it already has; the check is named **Check the link … again** there, and nothing is written. The app reads the tracks and the link again and says what it found: "Chapter 1 is linked to “Ch 1” (a single track). Nothing changed.", what a folder holds, that the track was renamed, or that it is no longer in the project (the row then shows **Track missing**, and the picker stays open on **Choose a track**). When REAPER does not answer, the message says it is going by the saved project, and "Nothing changed" is only said after a read of REAPER's own tracks. If a read fails, a message says so and the picker stays open. After you rename a track in REAPER, this also reads the link again. A track you delete in REAPER shows **Track missing** by itself. In an Audacity project the tracks come from the saved project, so only the link is read again.

To add a track for a chapter that has none, press the **+** button on its row (**Create a track for this chapter**). REAPER adds a track
named after the chapter after every other track, the chapter is linked to it, and a message says what was made. The new track is armed and every other track is disarmed, so it is the one armed track; nothing else in the
project changes, the project is not saved, and one Undo in REAPER takes the track back (whether it also puts the earlier arm back is not yet recorded). While REAPER records or waits to record, no track is added. The button is only on a row with no link: a chapter
whose track is missing keeps Change and Clear. Until you save the project in REAPER, the row reads **Not saved yet** beside the track's name,
as do the chapter's **Rec.** column on [Production](production.md) and its track panel; so does any linked track REAPER has and the saved project
does not. It reads **Track missing** once REAPER's list no longer has the track. When the app could not check REAPER's
list, a linked track the saved project does not have reads **Can't tell** instead, with why: **REAPER did not
answer**, **REAPER is not connected to this app**, **REAPER cannot list its tracks to this app**, **the app's script
in REAPER is out of date**, **REAPER has more tracks than the app can list** or **REAPER has another project open**.
While the first read is still out it reads **Checking the tracks…** (**Checking…** where only a label fits). The track may well be in REAPER. The **Rec.**
column, the track panel, the Booth, Editing, Proof, Pickups and the **Link chapters** dialog follow the same rule.
While REAPER records, or when it is closed or not answering, nothing is added and a
message says why. Nothing is added either when the chapter is already linked to a track, or when a track or folder already has the
name the new one would get: link that one with the track picker instead. While one track is being added, the other rows' buttons are off.
If the project's last folder was left open in REAPER, that folder is closed on its last track first, so the new track is never inside
it. With [Voice folders](#voice-folders) the button is **Create a folder for this chapter**: REAPER adds a folder named
after the chapter with its tracks inside it, the **Narrator** and then the voices and **Extras** you last chose (the Booth's create dialog and the **New chapter folder** row in [Settings](settings.md) set that choice; every known voice and Extras until you choose otherwise), and the chapter is linked to the folder. The Booth's and Editing's link dialog
says **Create a new folder** in a Voice folders project and makes the same folder.

![Chapter links after Create a track for this chapter: the first chapter linked to its new track, and a message saying it was made](../../images/ui/engine-panel-chapter-track-created.webp)

The tracks here are REAPER's own, saved or not, while REAPER has the linked project open: a track or folder you add in REAPER shows
without saving. Chapter links' header says in one line whose tracks they are and when they were read (**REAPER now · read 3 s ago**);
point at it for the whole sentence. The panel reads them again when it opens, after **Check again**, when you come back to the window
and when a track is added, removed, renamed or moved in REAPER, so the time in the header grows while nothing changes there. With a
REAPER script loaded before this version (until REAPER is restarted), or while REAPER is not answering, it reads every few seconds
while it is in front instead. The **Refresh** button beside the header (also in the Link chapters dialog) reads them at
once and answers each press with a message ("Read 5 tracks from REAPER.", or "Read the tracks in the saved project."), even when nothing changed. While REAPER is closed, not answering or has another project open, the header reads **Saved project** and the tracks are as of
the project's last save; its sentence says why. Save the project in REAPER after adding a track: Chapter links sees it at once, but
Editing, Proof and Pickups read the same tracks, and while they are the saved project's each shows a **Saved project** mark.

![Chapter links when REAPER is not answering: the header says the tracks are the saved project's](../../images/ui/engine-panel-live-tracks-saved.webp)

After the app is reopened, the header shows the tracks it last read straight away, as **Last read 2 min ago · refreshing**, until the app has checked that REAPER's project is unchanged or has read it again. The age is always that of the last real read: a check that finds nothing changed does not make it newer, and the line then reads **Unchanged since the last read 2 min ago**, not "REAPER now", since nothing was read. If the read that follows fails, the line says **Last read 2 min ago · not refreshed** and a message says why. It reads again only when something changed, and checks at launch and every few minutes, or on **Refresh**. Voices, the engine panel's list and the link fix need only the track list, so they work from that copy; what also needs the items says **Reading tracks…** until the read answers.

A slow read is not an error: while the app is busy (just after it opens, on a big book) a read can take many seconds, and the header, the tracks and the links stay as they are, with no message. After a failed read, pressing **Refresh** or a page's **Retry** makes the header say **Refreshing the tracks…** while that read runs; the reads the app makes on its own do not change the header. A read that never returns is given up after a minute and tried again, without a message. If a read fails after a good one (REAPER or the app answers with an error), the header reads **REAPER did not answer** with when the tracks were last read, the
tracks stay as they were and the app keeps reading them by itself. If two more of its reads fail too, a message says **The tracks could not be read. The app keeps trying.** and why, once; it goes when a read works. To try at once, press **Refresh** in the header, or come back to the window: if a press fails, a message says at once what was not read. If the first read fails, the card shows only that header, with **Refresh**, until a read answers.

![Chapter links after REAPER stopped answering: the header says when the tracks were last read, and a message says the tracks could not be read](../../images/ui/engine-panel-live-tracks-stale.webp)

![A chapter's track picker open on a project with folders: the tree, with a search box](../../images/ui/engine-panel-folder-picker.webp)

#### Chapters inside another chapter's folder

If a linked chapter's track sits inside another linked chapter's folder in REAPER, the app reads it as one of that chapter's voices.
An earlier version of the app could leave a project like this: when the last folder in a project was left open at the end, each
chapter track it added afterwards landed inside that folder. Chapter links' header then shows how many chapters are nested, and
**Move them out…**, whose tooltip names them and the folder they sit in. The app checks again when the panel opens, when a link changes
and when you come back to the window.

Press **Move them out…** to see every track the move changes before anything happens in REAPER: each chapter, and any track that comes
after one inside the same folder, with the folder it leaves and where it goes. Confirm to move them. Only the folder setting of the track
just before each chapter changes, so a chapter's own voices stay inside it, and one Undo in REAPER takes the whole move back. If the
tracks changed in REAPER since the check, nothing is moved and the app checks again. Save the project in REAPER to keep the move.

![Chapter links' header: two chapters nested in REAPER, and Move them out](../../images/ui/engine-panel-nested-chapters.webp)

![The confirmation listing every track that moves out of the chapter's folder](../../images/ui/engine-panel-nested-chapters-confirm.webp)

The **More actions** button (**⋯**) at the end of each row holds the rest. For a linked chapter it has **Open in Editing**, which opens
the chapter on [Editing](editing.md) to hear it against its script and edit it, and **Open in Proof**, into the chapter's
[Proof view](proof.md#the-chapter-view), where its recording is compared with the manuscript. Every row's menu has
**Editing check…** ([below](#editing-check)).

In a narrow window each row takes two lines: the chapter and its status, then the track and the actions.

When one or more chapters have a [Production](production.md#stage-readiness) stage suggestion that can't be
computed because its track link is missing or not yet confirmed, a line above Chapter links says so
("N chapters can't get a stage suggestion until their track links are confirmed below") and points
at this same list - link or confirm the chapter there to let its suggestion be computed on the next
read.

### Voice folders

Chapter sync's **Layout** row sets how the project's chapters sit in REAPER. While Chapter sync shows nothing (before you have answered
whether to use it), the Voices card carries the same switch. **Flat**, the default, is one track per chapter; a chapter linked to a REAPER folder that holds only tracks of its own, none another chapter is linked to, still records on one of them. **Voice folders** makes
each chapter a REAPER folder whose child tracks are its voices, one per character, so an effect on a character's track covers every line
that character speaks. Switching changes no track in REAPER.

A chapter linked to a track REAPER no longer has gets one message in either layout (the track is not in the project; link the chapter again in the panel). The layout is one setting for the whole project, so every message that names where a chapter records follows it: with Voice folders the link dialogs, chips and notices in the Booth and Editing say folder (**Not linked to a folder**, **Link folder**, **Create a new folder**), and with Flat they say track. An engine with no folder tracks, such as Audacity, is always flat.

The app reads this setting when a project opens, and remembers the answer for the next launch. If it cannot be read, the app keeps reading it by itself, and a message says so if the reads keep failing. Until a read works, the Chapter links rows and the link dialog say **track or folder**, **Create** and the **Flat** / **Voice folders** switch are off (the app cannot tell a track from a folder). You can still link a chapter to a track or folder yourself.

![Chapter sync's Layout row on Voice folders, above Chapter links](../../images/ui/engine-panel-voices-layout.webp)

With Voice folders, Chapter links' last column is **Folder**: a chapter links to its folder, named with how many voices it holds
("Chapter 1 · 3 voices"), and a track inside such a folder can't be chosen, since it is one of that chapter's voices.

![A chapter's folder picker: the Chapter 1 folder can be chosen, its voice tracks can't](../../images/ui/engine-panel-voices-folder-picker.webp)

![Chapter links after Create a folder for this chapter: the chapter linked to its new folder with its Narrator and Extras voices, and a message saying the folder was made](../../images/ui/engine-panel-chapter-folder-created.webp)

The **Voices** card, below Chapter links, lists the folder's tracks for the chapter picked in its header, in REAPER's order. The first
track named **Narrator** gets number-pad key 0 and the others 1 to 9; a track past the ninth gets no key. Each row shows the characters
the track records: a track named for a character, or for one of its aliases in the [Story Bible](story-bible.md), records that character
with no setup. The edit button at the end of a row opens the Story Bible's characters with the ones the track records ticked; tick or
untick to change them, several on one track for an "Extras" track. A character already on another voice of the folder says which. On the
Narrator row the list picks the one character the narrator also voices, for a book told in the first person. A change is saved at once
and holds for every chapter folder with a track of that name. A track with no name, or a name over 120 characters, can't be given
characters until it is renamed in REAPER.

The card lists the folder's tracks in either layout: in Flat too, when a chapter is linked to a folder with tracks of its own (a track another chapter is linked to is left out), since the Booth records on one of them. Every track in the folder is a voice unless you say it is not. The **Voice** switch on a row is on for each; turn it off for a track that
is not a voice, such as a music bed or room tone. The row stays in the list, dimmed and marked **Not a voice**, with no key and no
characters to choose, and the Booth does not offer it: Record never arms it, and a folder whose tracks are all turned off is refused in either layout: Record says to turn one back on in this card (in Flat, or to link the chapter to a track of its own). Turning a voice off or on says so in a message, and when keys moved it names the voices whose key changed ("Keys now: 1 Hatter"), says key 0 has no track when the Narrator goes with no other, and says when no voice is left. Hovering the **i** on the Voice column, the **Not a voice** badge or a marked row's disabled edit button says what each means. The **?** beside the chapter picker says what the switch does (it is there once a chapter is linked to a folder). Turn the switch back on and it is a voice again. The mark follows
the track if you rename it in REAPER, and it holds for every chapter folder that track is in. In a window 30 rem (480 px) wide or less the Key column goes, a track's characters sit under its name, and the switch sits beside the edit button. While a take is recording the Voice switches are disabled (a tooltip says why): stop the take first.

When a character speaks in the chosen chapter and no voice records them, the last row of the card reads **No track** and names them. Its
first button adds a track in REAPER for each (and a **Narrator** track if the folder has none); the voice the chapter records on stays as it
was. Its second button puts all of them on a track the folder already has: pick the track from the list. To move only one character, use the
pencil on a voice's row. A message says what was done, and both buttons are off, with the reason on hover, during a take or when REAPER is
not answering. Save the project in REAPER to keep new tracks.

If the chapter's speakers or the Story Bible's characters cannot be read, a message says why and that last row reads **No track**, "Could not be read", with
**Read again what could not be read** beside it until they are read. The same row holds that button when the project's saved voice setup cannot be read. While the characters or the setup are unread, a track that needs them says "Not read" and
its edit button is off (with the setup unread, so is its **Voice** switch).

![The Voices card for a Voice folders project: Chapter 1's tracks with their keys and characters](../../images/ui/engine-panel-voices.webp)

![A track's character list open on the Voices card](../../images/ui/engine-panel-voices-picker.webp)

![The Voices card with the Extras track turned off: it has no key and says Not a voice](../../images/ui/engine-panel-voices-marked.webp)

An Audacity project has no folders, so the card is not shown for it.

### Editing check

Each chapter's **More actions** menu in Chapter links has **Editing check…**, opening its own panel over this one, as wide as it, with **Back to the audio engine** at its top: whether
empty space, clicks and breaths still need trimming out. The same panel opens from
a chapter's [stage suggestion](production.md#stage-readiness) on Production when the editing signal
names it as the way to resolve what's unknown.

The panel never starts a check on its own: opening it only reads what the last check already
found. **Check editing** (**Check again** once one has run) runs the scan with real progress and
**Cancel** on the same line as the progress; items already checked are cached, so re-checking after a small edit is
fast. A cancelled check says how far it got ("Stopped after 1 of 3 items"), and while a check runs the results under it
are headed **Previous result**. When the chapter has no linked track, or more than one, **Check editing** asks for the link in a dialog of its own over
the panel; with the dialog closed, the reason stands where the results would be, and **Check editing** asks again. A source
choice that cannot be saved or read, a refused check, a check's progress and a last result that cannot be read are
messages; a result never read says so with **Retry**.
A line under the source choice says what the analysis includes: for items, "Analysis
of source audio; take FX, item gain and fades are not applied", since REAPER's own processing isn't part of what's
analyzed.

![Production - the editing check with empty space not met and its open candidates](../../images/ui/production-editing-check.webp)

A chapter's analysis source is your choice: **Track items** (the default) or **Rendered file**, a
toggle at the top of the panel. Editing happens on items, so items stay the default; choosing the
render is an explicit second check, and the render check needs a rendered file already chosen for the
chapter (see [Proof](proof.md#delivery-checks) for choosing one). If the render changes, or
becomes older than a later edit to the chapter's items, the render's own check reads "Can't tell
yet" until you check it again. A choice reads "Saving the source choice…" until the app answers. If it has not answered
in 15 seconds the panel stops waiting and says the choice could not be saved. A save that fails after you have closed
the panel says so in a message, with **Retry**. While another chapter is being checked, **Check editing** comes back
on its own when that check finishes.

The results list one row per class — Empty space, Click, Breath — each with a badge for its state: **Met** (checked, no
open candidate remains), **Not met** (one or more open candidates), or **Can't tell yet** with why
(not checked yet, changed since the last check, no track linked, a maximum gap not set in
[Settings](settings.md), an item this build can't analyze, or the check running). Click and
breath share one row reading "Not yet validated on the corpus" until their detectors are validated on a labeled
corpus — a class this build cannot vouch for is never shown as done. Once a check has run, one line under the list
says which saved REAPER project it was based on.

Outside the Editing stage a class shows how many candidates the last check found instead of a state. The candidates
themselves are heard and worked on the [Editing](editing.md#cleaning-up) page's Clean up tab: **Clean up in Editing**,
in the Empty space row whenever it has candidates, opens the chapter there with the drawer on Clean up. **Match
levels…** stays in the panel: it previews the linked track's items that are off the level target and, after you
confirm, sets their volume in REAPER in one undo step, replacing a volume you set by hand. While it is off, the reason shows under the button.

If the chapter isn't linked to a track yet, the panel shows only the same track picker the recording
check does, right in place; the check and its results come back once the chapter is linked. A track another chapter holds is refused there, with that chapter's name, and nothing is linked.

### Chapter sync

The first time a REAPER project is linked with a manuscript already imported, a dialog asks **Sync
chapters to tracks?**. It shows what would happen without changing anything yet: which chapters will
be linked by a confident, matching track name, which need you (two tracks look alike, or the closest
one isn't a confident match), which have no track yet, and which tracks name no chapter. **Sync**
turns chapter sync on and links the confident matches; **Not now** leaves every chapter as it was and
asks again only if you unlink and relink the project. The same question can come up from any of the
ways to link a project (this panel's link button, choosing a project here, an import, or reopening a linked
project).

Once on, the Chapter sync section lists one fact per row: **Status** (On), **Last synced** (when, and from which
saved project file: "10:42, from the saved Alice.rpp"; for an Audacity project, the linked Audacity project: "10:42, from
Book One.aup3 in Audacity", or "from the open Audacity project" when none is linked), **Links** (how many chapters it linked on its own and
how many you linked: "8 chapters linked automatically, 1 by you"), **Background checks** while they are waiting
("Waiting: REAPER is recording.", or Audacity for an Audacity project), and **Not chapters** (below). The toggle icon (**Turn off**), beside the heading, stops it (chapter
links you already made are kept); while it is off the same place has **Turn on**, drawn as the switch's other position, which asks again. If what sync found cannot be read, a message says why, **Read what chapter sync found again**
stays beside the toggle until it is read, and **Needs you** says "Could not be read" (or the last list stays). Its own Needs you list
says why each chapter wasn't linked ("Two tracks match: … A chapter is checked from one track.", or
"Closest track … is not a confident match, so it was not linked on its own.") and lets you pick the
right track from every track of the project (the sync's own suggestion first, and a track another chapter holds says so, “Click Track (linked to Chapter 2: The Pool of Tears)”) and press **Link**, the same link Chapter links below records; if another chapter held that track, the message names it and says it is now unlinked. A track sync doesn't
recognize as any chapter's is listed under **Not chapters** so it isn't mistaken for a
missing link. When REAPER has changes you haven't saved yet, a line says so: sync reads the saved
project, so it picks them up when you save.

What each sync did is not listed in the app: the app keeps it in the project folder for diagnostics. Right after a sync links a track, a message says so with **Undo**, and a link can be removed any time in the chapter links table.

## What next

- [Production](production.md): the page a project opens on, with the import and what to work on next.
- [Settings: Link your REAPER project](settings.md#link-your-reaper-project): link the project the audio engine panel reads.
- [Booth](booth.md): record a chapter.

---

[← Getting started](getting-started.md) · [Index](README.md) · [Production →](production.md)
