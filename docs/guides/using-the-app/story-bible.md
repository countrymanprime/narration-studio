[Using the app](README.md) › Story Bible

# Story Bible

Story Bible tracks every character, place, and organization extracted from the manuscript,
with pronunciation, aliases, and narration notes. The page is a small table of entries on the left, about 30% of the width, and the open entry beside it as the main area (the entry under the table on a window narrower than 1024 px). The table has two columns: **Name** and **Kind** (in the kind's colour, which you set for the type in Settings; an entry whose kind the host could not tell says "Type not set"). An entry with a pronunciation has a **Hear** button at the end of its row (Script's **In this chapter** rows play the same preview): press it (or press Space on the row) to hear the name said, and again to stop. It plays the same preview as the entry's own play button, which wears the same speaker icon, and does not open the entry. If the voice it needs is not installed yet, the app asks over the list to download it, the open entry stays as it is with anything you typed in it, and the name plays once the download is done. **Enter** in the open entry's **Name**, or in a property's name or value, saves the entry. When the table is narrow (under about 320 px), the Kind column shows only the colour dot. Press a header to sort by it and again to reverse it; the arrow shows the direction, and the column you sorted by before breaks ties. The sort is kept for next time. Over the table, the search box (its placeholder says how many entries it searches) finds an entry by its name or any of its other names, every word you type having to match. The letters it matched are marked, and a row found by another name shows it after the name (also “Mad Hatter”). Down in the box moves to the first row; Esc clears the box, and a second Esc leaves it. Beside the search, the **Filter** button opens a menu of three choices, each with its count: **Kind** (tick as many kinds as you like; none ticked shows every kind), **Pronunciation** (**Any**, **None yet** or **Has one**) and **Show** (**All entries**, **Needs review** or **Needs verification**, the last two offered only while some exist). The menu stays open while you choose. The button shows how many filters are on, and each filter on is a chip under the search: press a chip to remove that filter, or **Clear all**. When the entry open beside the table is not among the rows left, a line under the filters says so. The **Sort** button beside it orders the list by **Name** (the order it opens in, which puts near-duplicate names side by side), **Kind**, **Book order** (by the chapter each entry first appears in, the most mentioned first within a chapter: the names you will meet next in the book, in the order you will meet them) or **Most mentioned** (the main cast first); its name says the order in force, and the order is kept for next time. Press a row to open its entry. Up and Down move between rows, Home and End go to the first and last, Enter opens the row, and Space opens it when it has nothing to play; Tab leaves the table. A book of hundreds of entries draws only the rows in view. Tick the box at the start of a row to select it for deleting (see the end of this page). Right-click a row (or press the Menu key on it) for **Open**, **Find in the manuscript**, **Mark reviewed** (when the entry needs it) and **Delete entry**; Delete asks first, and a locked entry says it has to be unlocked. **Add entry** at the top right is the page's one main action. The button beside it, **More actions**, holds **Scan the manuscript**, **Import entries**, and **Voice data**. While a scan runs, its progress and **Cancel scan** show under the search, so nothing else moves, and the menu has no scan item. The progress line says which stage is running: reading the book, looking up how to say the new names, adding what a source found to the Story Bible, then finding the quoted lines. Under it, at the right, is how long the scan has run. **Show scan activity** (the list button beside the bar) opens a window with the stages so far, the elapsed time, **Cancel** and **Continue in background**, which only closes the window. If nothing changes for 3 minutes (30 while a source reads the book with no parts to count, as BookNLP does), the line turns amber and says **No change for** that long; if the app stops answering about the scan for a minute, it says **Not answering for** that long. The activity window then says the stage, and what you can do. A scan that took a while also sends a system notification when it ends. **Cancel scan** stops the stage that is running; a suggestion found but not yet added waits under **Needs verification**, and the next scan adds it. Stopping the reading keeps what each source had finished reading, and the quoted lines are still matched to the entries the scan added. A source stopped partway adds nothing: run the scan again for the rest. When a scan ends with a source that did not run, a message that stays 20 seconds or until dismissed says which and why (a very long reason is cut), and what the other sources found stays listed. With no manuscript imported the page asks for one, and its **Import manuscript** opens the import on this page. If the list of kinds or the chapters cannot be read, a line under the search says so with **Retry**, and an entry that cannot tell whether its type speaks says the same; the rest of the page keeps working.
While the entries are being read, the table and the detail pane show grey blocks. A book with no entries says "No entries yet" and where to start; a search or filter that finds nothing says "No entries match." with **Clear filters**; an unreadable Story Bible says so with **Retry**. If the entries, the suggestions, the names of their sources or the state of the scan cannot be read once the page is open, the app reads them again by itself (after about 2 and 10 seconds, then once a minute, and when you come back to the window). If the first two of those fail too, a message with no button says which and why; when more than one of them failed, it is one message, "Parts of the Story Bible could not be read. The app keeps trying.", with the first reason. The message leaves after a while; **Read again what could not be read** stays beside **Filter** until all of them are read. It is one button for those reads, the entry types and the chapters. Until the suggestions are read, an entry that shows none says "The suggestions for this entry could not be read.", and **Needs review** or **Needs verification** with nothing to list says "The suggestions could not be read.". While a scan runs, its state is read again every second, so it needs no button. This app produces one book at a time, so the page has no series view.

`Ctrl+F` opens the jump menu searching this page: it lists the entries under **Entries**, each with its kind, found by its name or any of its other names. Choose one to open it; a search or filter that hides its row is cleared, so the table shows it.

Leave the page and come back with **Back** (or **Forward**) and it is as you left it: the search and filter, the entry that was open, and the list and the entry scrolled where they were. If that entry has been deleted since, the first one opens, at the top. Choosing **Story Bible** from the menu starts afresh.

![Story Bible - Ctrl+F then "mad": the Hatter under Entries, found by its other name](../../images/ui/storybible-jump-entries.webp)

![Story Bible - a search for "mad hat": the Hatter, found by its other name, with the matched letters marked](../../images/ui/storybible-search.webp)

![Story Bible - the Sort menu on Book order: the entries in the order they first appear in the book](../../images/ui/storybible-book-order.webp)

![Story Bible - the Filter menu keeping the Character kind: its chip under the search, the button counting one](../../images/ui/storybible-characters.webp)

Selecting an entry opens its detail panel, read-only at first: its names and how you say each, its
description, for a type that can speak **How they talk**, **How they act** and **What they know**, its
properties, its **Relationships** to other entries, and **Appears in**, the chapters it is in (never the opening or closing credits, which hold no names), each with a
button that opens it in the [Script](script.md). **Rescan** beside the Appears in heading looks for the entry's names in the text again. The kind beside the name is a plain label until you press Edit, when it becomes a menu that changes it, and the
magnifier button lights the name in the Script's text. Press Edit (the pencil) to change the entry, then Save
(or Discard changes); leaving the Story Bible, Find in the manuscript, **Add entry**, or opening another entry with an edit unsaved asks **Unsaved changes** first, with **Save & continue**, **Discard & continue** and **Keep editing**. A new entry whose name you typed before choosing a category is not made until you choose one, so it cannot be saved: the question then offers only **Keep editing** and **Discard & continue**, and says "Discard" where the others say "Save or discard". A note typed beside **Approve as reference** on a voice reference is the same: approving is your decision, so the question ("Your approval note still needs you to press Approve as reference. Discard it before leaving?") offers only **Keep editing** and **Discard & continue**. A name typed in **Add a name** and not added is the same (**Add name** is the decision), and so is a note typed after you press **Approve as reference** (it stays for the next one). Escape in **Add a name** or in a suggestion's edit box with text typed asks **Discard ...?** (**Keep editing** or **Discard**); a name typed in **New type** on Settings > Project > Entry types and not added yet is held the same way (Enter or **Add type** adds it; **Save & continue** adds it too; Escape in the box does nothing and keeps the text, since there is nothing to cancel); the **Discard changes** button is you discarding the entry's edit, including a name typed in **Add a name**. Escape on the entry's own Description or a new entry's name box is left alone and keeps the text. An Enter you keep holding down after answering the question with it does not repeat into the box the focus goes back to (adding the name or accepting the suggestion); release it and press again, and the box takes it like any other key. Space, letters and a new press are never held back. Several Escape presses in a row ask once. A suggestion's text edited and not yet accepted is the same: **Save and accept** on the suggestion is the decision, so the question never accepts it for you. When an edit to an entry sits beside something that cannot be saved (a relationship row with its words typed and no entry chosen), nothing is saved from the question, because saving the entry would close the editor and take the row with it: it offers **Keep editing** and **Discard & continue**, and only **Discard & continue** drops what you typed. Press **Save** on the entry yourself once the row is complete. Pressing **Save** on the entry itself while such a thing is held does not save and says why in one sentence, in a message: "A relationship you started still needs an entry chosen under To, so the entry was not saved.", "The name “…” you are adding still needs you to press Add name, so the entry was not saved." or "Your approval note still needs you to press Approve as reference, so the entry was not saved." Read-only, the entry shows no add-a-name box and no add-a-relationship row; Edit brings them in. Read-only, **How they talk**, **How they act** and **What they know** with nothing written share one "Not written yet" line, and an entry with no properties says "No properties yet." with no table. Locked entries can't be edited until
unlocked. The scan is deliberately strict: it favors missing a name over listing ordinary
words, so add unusual names by hand with the + button.

**Ctrl+S** while editing an entry saves it, with the DAW project, and keeps it open so you can go on typing; see [Keyboard](navigation.md).

![Story Bible entity detail panel](../../images/ui/storybible-entity.webp)

Pressing Edit switches the entry to edit mode: the name in the header turns into a large input with a light border, as wide as the name (there is no separate Name field; while a save runs, "Saving…" shows beside Save), and Save, Discard changes and a red Delete appear on the far
side of the header, set apart from Save so it can't be mis-clicked. Lock only appears in the read
view: an entry can never be locked while it is being edited, so unlocking always returns you to a
read-only entry, never back into an edit in progress. Locked entries show only Unlock; a brand-new
entry starts unlocked and can be locked once it has been saved. The buttons move as the mode changes, so the
second click of a double click on them does nothing: press again to press what is now there. Edit puts you in the name, and Save and
Discard changes put you back on Edit. You can open
another entry while a change is still being saved: the answer does not move you back or touch what you are typing, and its message names the
entry it was for (with **Open** when it failed and the entry is still there). This covers Save (the speaker colour and cue speakers go with it), Lock, Rescan, a relationship,
a merge, Delete, Mark reviewed and a new entry. Back on an entry whose lock has not been answered yet, **Edit** and **Lock** wait until it is. While an entry is being saved, **Discard changes** is off and says to wait.

**When a Save fails after you have left the entry**, what you typed is kept. Its row says **Not saved**, and opening it (from the message's
**Open** or from the list, also after visiting another page) shows it in edit mode with your text, to save again or discard. A new entry that was
not created keeps its name the same way: **Open** on the message, or **Add entry**, brings its form back. The text is kept only while the app is
running, so closing the window or switching project first asks “Your changes to Alice were not saved. Discard them before leaving?”:
**Keep editing** opens the entry with your text, and **Discard & continue** drops it and goes on.

![Story Bible - a Save that failed after another entry was opened: the row says Not saved and the message offers Open](../../images/ui/storybible-save-failed-late.webp)

![Story Bible - switching project with text a failed Save left unsaved asks Unsaved changes, with Keep editing and Discard & continue](../../images/ui/storybible-kept-leave-confirm.webp)
**Accept**, **Reject** and **Mark reviewed** each say which suggestion, and on which entry, with **Undo** (“Rejected “Bill” on White Rabbit”). History and “Undone: …” use the same words, and “Undone: …” shows on screen, so **Ctrl+Z** from another entry says what came back. A long one is cut short in the messages; History shows it whole (up to about 200 characters). **Undo** after **Save and accept** brings the suggestion back as it was suggested, without what you typed over it. A double click on a suggestion’s button presses it once, although another
button may then take its place.

Each entry also has **Properties**: a list of labelled facts, such as "Codename: Wren" or "Abilities: flight",
that you keep in the order you give them. In edit mode each property is a row with a name and a value, buttons to
move it up or down or remove it, and an Add button below. A value needs a name, and no two properties may share
one (capital letters do not make a name different); Save says which row to fix. A row you add and leave blank is
dropped. Properties are kept when you scan the manuscript again, and the summary of an entry that opens from the
Script lists them too.

![Story Bible - an entry in edit mode, with Save and Discard changes shown](../../images/ui/storybible-entry-editing.webp)

![Story Bible - leaving an entry with an edit not saved asks Unsaved changes, with Save & continue, Discard & continue and Keep editing](../../images/ui/storybible-entry-leave-confirm.webp)

Entries the scan isn't sure what kind they are get the **Needs Review** kind, in amber (the colour of anything still to check);
choose the right kind from the menu beside the name. An entry or a name the scan flagged shows a
**Review** badge in its header and **Needs review** with a **Mark reviewed** button in its header. The
**Needs review** choice under **Show** in the **Filter** menu keeps only these entries and the ones with suggestions waiting.
An entry with suggestions still to verify shows **Mark reviewed** switched off, with the reason, until each is verified or rejected.

![Story Bible - an entry of the Needs Review kind, with its relationships and the chapters it appears in](../../images/ui/storybible-needs-review.webp)

In edit mode, **Add a name** sits under the names: type a name and press Enter, or **Add name**, to add it as an alias; with nothing typed (or only spaces and characters that draw nothing, such as a zero-width space) **Add name** is off, and hovering or focusing it says to type a name first; pressing Enter says the same beside the box. If another entry
already has that name, the line beside it says so and offers **Merge into this entry**, so a name mentioned under a
different spelling is merged into the entry it already belongs to instead of creating a duplicate. The merge can be undone from its toast. A name the
entry already has is refused with a line saying so.

An alias's **Remove** takes the name off at once. **Undo** in the message, Ctrl+Z or History puts it back where it was, with its
pronunciation, its occurrences and its mark to review. If the entry has the name again, or was deleted, the app says so and takes the step out of History.
A refusal names the name and why. If another entry has the name now, the entry is called by it, or the entry is locked, the step stays, so you can put that right and
undo again. Removals are kept until you close the app or open another project.

![Story Bible - a typed name another entry already has, with Merge into this entry](../../images/ui/storybible-name-clash.webp)

## Relationships

**Relationships** lists what this entry is to another entry, one row each: the relationship (for example "serves") and the entry it is to.
A relationship written from the other entry's side ("The gardeners serve Queen of Hearts") shows an arrow, in edit mode too, and its hint gives the whole sentence.
In edit mode a row changes in place:

- Type in the relationship box, or pick one of the suggestions (loves, hates, lives in and so on), and press Enter or leave the box. An emptied box goes back to what it was.
- Press the entry's name to open the picker, a small window titled for the relationship ("Related entry for “follows”"): type to search by name or alias (it lists up to 50), move the highlight with the up and down arrows and press Enter to take it, or press a row. Picking an entry, or changing the words, leaves you on the same box or button of the changed row. The current one is marked; Esc, the close button or a press outside closes it without a change.
- The trash beside the entry removes the row. The **+** below the table adds a blank row; nothing is saved until it has both a relationship and an entry, and its trash drops it.

A change is saved at once, like the other edits to names and relationships, not with Save. It is written as the new relationship and then the old one is removed.

![Story Bible - a relationship in edit mode, choosing the other entry from the picker](../../images/ui/storybible-relationship-picker.webp)

## Hearing a name

The play button (a speaker icon) beside a name, or beside one of its aliases, speaks it with the local preview
voice chosen in **Settings > Voice & pronunciation > Preview voice**; while it plays the button shows stop, and pressing it again stops it. It only works once a pronunciation exists: with none, the button is dimmed and a hint
(reachable by keyboard, not just the mouse) says so. Only one preview runs at a time: while one is being prepared, the other names' play buttons are dimmed and say "Another preview is still loading." The first time you press it, the app asks
before it downloads the voice. If the preview fails, the message says why, and pressing it
again tries again; a failed run never leaves a broken recording behind.

| The message says | What happened, and what to do |
| --- | --- |
| "… could not be spoken: the voice produced no audio for it." | The name is only punctuation or symbols. Give it a pronunciation the voice can say. |
| "The preview voice could not be loaded (…)." | The voice's files did not load. In [Settings, Models and downloads](settings.md#models-and-downloads), Repair it, or remove it and download it again. |
| "The preview could not be saved (…)." | The recording could not be written. Close anything that has the file open and try again. |
| "The preview took longer than 2m0s and was stopped" | The voice did not answer in time; the first preview after starting the app is the slow one. Try again, and restart the app if it keeps happening. |
| The question about downloading the voice | The voice is not installed yet. |

## How you say each name

An entry lists **the names the app links in the text, and how I say each**: its first name, then each alias, one row
each, the entry's own name in bold. The rows share their columns, so names, pronunciations, sources and play buttons line up down the list, and every row's buttons end at the right edge: an alias's **Remove** and a flagged name's **Mark reviewed** come before its play button. Read-only, a row shows how you say the name and where that came from. If the pronunciation sources cannot be read, the app keeps reading them by itself and **Read the dictionaries again** stays on the entry's own name until the read works; a message says so if the reads keep failing. The dictionaries' answers for a word and the voice samples are read again the same way. In edit mode a row has a **How I say**
field, a source tag, and beside the play button **Record my own clip**, which is dimmed with "Recording your own clip is not available yet." (for your own recording of the name):

- Type in the field and press Enter (or leave it) to use your own; the tag then reads **Entered by me**.
- Press the tag to choose a source instead: the CMU dictionary, Wiktionary (when it is installed), eSpeak NG, or
  Merriam-Webster online. The source is asked for that name alone; one with nothing for it says so and the value stays.
- When you replace a dictionary's answer with your own, or the other way round, the one replaced is kept: the tag's
  menu offers **Use mine** or **Use the dictionary's** to switch back.
- **From the dictionaries** lists what each local source says for the name, each with its source: the CMU dictionary, Wiktionary (when
  it is installed), eSpeak NG, and your own dictionary (**My dictionary**, and **Script (imported)** for words an older version kept on the
  Script page). **Hear** plays a value before you choose it; **Use** makes it the name's.
- Each change is one step in the history: **Undo** puts the name's earlier pronunciation back.

This row is also the **How I will say it** row on the [Script](script.md#the-rail) page's **Words** card, and both edit the same value: a change
made on either page shows on the other. The Story Bible holds story elements only: a word that is none goes to your own dictionary instead.

A new scan keeps all of this. Which source a *fresh* pronunciation tries first (at scan time, or when you add an alias)
follows **Settings > Voice & pronunciation > Pronunciation source for new names**. A note written on a pronunciation shows under its
name. A question for the author is a mark on the [Script](script.md#select-text) page.

## Looking a name up online (Merriam-Webster)

When no dictionary on your computer knows a name, you can ask Merriam-Webster's online dictionary,
on your own free key. Get one from **Settings > Voice & pronunciation > Merriam-Webster key > Get a free key** (it opens
Merriam-Webster's sign-up page in your browser), paste it into **Your key** and press **Save key**.
On Windows the key is kept encrypted for your Windows account; **Remove key** deletes it.

Then, in edit mode, open **Look up elsewhere** under a name: **Look up online** sends that one name, and nothing else
from your book, to Merriam-Webster, and shows its answer in Merriam-Webster's own respelling (for example \krō-ˈkā\).
**Use this** puts it in the name's field. Every answer is kept on your computer, so looking the same name up again sends
nothing and works offline ("from this computer's copy"). **Look up elsewhere** also has the name's recordings on
Wikimedia Commons.

![Story Bible - Look up online for a name: a dictionary's respelling with Use this](../../images/ui/storybible-pronunciation-online.webp)

| Message | What it means | What to do |
| --- | --- | --- |
| "Add your own free Merriam-Webster key in Settings > Voice & pronunciation first." | No key is saved. | Save your key in Settings > Voice & pronunciation. |
| "Merriam-Webster refused the key ..." | The key was mistyped, or is not for the Collegiate Dictionary. | Copy it again from your dictionaryapi.com account page and save it. |
| "An online lookup sends one word or name only ..." | The name is longer than three words or has symbols. | Look up a shorter alias, or one word of the name. |

## Suggestions: scan and import

**Scan the manuscript** (in **More actions**) reads the book and suggests new entries and facts about the ones
you have: what a character says, does and knows, and details. The first time, when no analysis tool is installed, it
asks whether to use the basic scan now, download better analysis, or import from a file instead; the prompt says what
the tools add (GLiNER labels characters, places, items and groups; BookNLP groups the ways a character is named), and nothing downloads until you agree. A name either tool finds is kept only if it can be a name: it needs a word with a capital that is not a pronoun or an article (Mara, Mr Darcy, the Hatter, de la Cruz), so a lower-case word or phrase (map, concrete, the old man), a pronoun (she, they) and a phrase made of them (His mother) never become entries. The price: a real name written in lower case (d'Artagnan, bell hooks), one with a lower-case word before it (old Mr Darcy, poor Alice) and one that starts with a digit (3PO) are missed, and a word or phrase with a capital that is no name (a common noun, Suddenly, Chapter One, a title-cased She Said, a title before a pronoun (Miss You), a shouted THE OLD MAN, a pronoun in a script without capitals) can still get through. When a scan ends having added suggestions, the
toast has a **Show them** button that opens the list on **Needs review**; remove that filter chip to see every entry again. The basic scan reads English and would rather miss a name than suggest a word that is not one: it
never suggests a pronoun or a contraction (I, I'm, We'll), a word that only starts a sentence (However, Because I), a title on
its own (Mr, Sir, Ma'am), a shouted word, a chapter heading, a day or a month. It suggests a name once something shows it is
one: a title before it (Mr Darcy), a speech verb beside it ("said Clara"), or a capital in the middle of sentences in more than
one paragraph. Mr Darcy, Mr. Darcy and Darcy's are one suggestion; Mr. Bennet and Mrs. Bennet are two. Names with de la or van
der stay whole. A name it misses can be added by hand or found by the
better analysis. **Import entries** opens a dialog headed Story Bible, Import entries, with Close at its right (it reads Discard import once something is pasted or chosen, and then drops it; Escape asks **Discard your import?** first with something pasted or chosen, **Keep editing** keeps it, with nothing pasted Escape closes at once, and choosing a file over typed or pasted text asks **Discard the text you entered?** first, where **Keep editing** keeps it): a CSV or JSON file of entries you made elsewhere, shown as what it would add
before it adds anything. **Copy prompt** copies the prompt to give your own LLM with the manuscript, and **Show example** shows the format it answers in. If the prompt and the example cannot be read, the app reads them again by itself, a message with no button says why if they still cannot be read, and **Read the prompt and the example again** stays beside **Copy prompt** until they are. Apart from the import's own build (below), nothing builds the Story Bible on its own. The quoted lines are
found on their own, though: after a manuscript import and at the end of every scan, each quoted line is matched to a
speaker where a speech tag names an entry whose type speaks ("Ada said"). Such an entry's name within 70 characters of
the line is suggested too, as a weaker guess. The scan never picks a name still in Needs Review; you can give a line to one yourself. Every one of these is a
suggestion, drawn dashed on Script, the Booth and Editing, until you confirm it; the rest are left without a speaker. The
scan's log says how many it found. Filing an entry under a type that speaks (or out of one), renaming it, changing its
aliases, merging or deleting it finds the quoted lines again in the chapters its names appear in; turning **Speaks** on
or off for a type finds them again everywhere. Your own corrections stay. Choosing a speaker for a quoted line, here, on Script or on a Booth chip, is the same change everywhere: one **Confirmed a speaker** entry in the history, which Undo reverses: the line goes back as it was, so a suggested speaker is a suggestion again.

![Story Bible - the Import entries dialog (CSV or JSON)](../../images/ui/storybible-import.webp)

A suggestion the app is sure of is accepted on its own; one it is not sure of waits for you. **Needs verification**
in the filters shows only the entries with suggestions waiting, and lists above them the suggestions that have no
entry yet, each on one line with its kind and score; pressing one opens it as **Suggested new entry** (or the kind it is). An entry with suggestions waiting has a **Verify** count under **Show** in the **Filter** menu, its accepted facts, and a **Suggested**
list where you accept, edit or reject each one, with the quote it rests on (press the quote to go to the line in the
Script; a quote whose line the book no longer has is plain text that says so). An entry cannot be marked reviewed while it has suggestions waiting.

With **Needs verification** on you can work through the list by keyboard or mouse. While the open row still has suggestions, the keyboard stays with
them. When you decide its last one, the next row opens and takes the keyboard (the row before, after the last); when none is left, it goes to **Clear
filters**. Removing a filter chip moves to the next chip, else the one before, else the **Filter** button; **Clear all** and **Clear filters** go to
**Filter**. While an entry's form holds text you have not saved, deciding does not move you on: the entry stays open with your text, even when it has nothing left to verify, and saving or cancelling later does not move you either.

![Story Bible - Needs verification: the suggestions not in the Story Bible yet, each with its score](../../images/ui/storybible-verification.webp)

## Built after an import

When you import a manuscript into a project whose Story Bible has no entries, the app builds it for you, unless
**Build the Story Bible after import** is off ([Settings](settings.md), **Project**, under **Story Bible**). It reads
English, and it would rather leave a name for you than file it wrongly:

- A name is a **Character** only when the book shows it is one: it speaks ("said the Hatter"), it has a title (Mr. Darcy),
  or a verb follows it ("Montmorency barked").
- A name is a **Place** when its name ends with a word for a place (Toad Hall, Lucas Lodge) or people are at, in or from
  it (at Kingston).
- Every other name it finds three times or more waits under **Needs review**, for you to file or delete.
- A name mentioned only once or twice gets no entry. The message at the end lists the first of them.
- Words that only look like names never become entries: "I'm", "Oh", "However", "Mr", a day or a month.

The message when it ends says what it did, for example "Story Bible built from the import: 12 characters and 3 places;
4 names to check under Needs review. Left out, named only once or twice: Bill, Pat and 6 more." Press **Show them** to
open the list on **Needs review**. It uses the language model when it is installed, and the rules alone when it is not
(the message then ends "Built without the language model"); it never downloads anything. A Story Bible that already
has entries is never rebuilt by an import (the message says so): **Scan the manuscript** suggests what is new instead.
A book it finds no clear names in says so, and a Story Bible file it cannot read is left as it is, with a message. On five public-domain
books, 99 of the 100 characters it filed were real characters, and it filed about three in four of the main cast; on
the one book it was not tuned on, 18 of 19 without the language model and 23 of 24 with it
([the benchmark](../../research/story-bible-build-benchmark.md)).

## Voice references and dialogue cue attribution

An entry whose type can speak (Character, unless you change it under **Story Bible types** in [Settings](settings.md)) has three more sections below
Personality notes: **Voice samples** ([below](#voice-samples)), **Reference clips** and **Dialogue cues**. None of them judges your reading - they only
track what you've marked or approved and who a line of dialogue is attributed to; there is no acoustic comparison or "drift" flag in the app yet.

Read-only, an entry shows its speaker colour and each cue's speaker as text, and the reference clips have no approve row or Revoke; press Edit to change any of them. In edit mode **Speaker colour** is a row of swatches: **Auto** first (the colour the app gives this speaker, named in its hint, for example "Automatic (Brown)"), then Green, Blue, Violet, Red, Brown, Teal and Rose. Press one, or move along the row with the arrow keys; the chosen one has a ring and a check. In edit mode the speaker colour and a cue's speaker are part of your edit: **Save** writes them with the text fields, and **Discard changes** drops them. Approving or revoking a reference clip applies at once, with a message.

![Story Bible - Speaker colour in edit mode: a row of swatches, Auto first, the chosen one ringed and checked](../../images/ui/storybible-speaker-colour.webp)

**Reference clips** lists the REAPER regions you've approved as a voice reference for this
character. In edit mode, choose a region from the picker (the regions of the saved REAPER project), add an
optional note such as "anchor take, chapter 1", and press **Approve as reference**, which is off, with its reason in the hint, until a region is chosen. Approving the
same region again for the same character just updates its note in place. **Revoke**, also edit mode only, removes a
reference outright. If the region's name or time range changed in REAPER since you approved it, the
reference shows a **Changed since approval** badge - re-approve it once you're happy with the new
region, or revoke it. A reference clip has no play button; open the region by name in REAPER to hear it. To
hear how you voiced a character in the app, mark a [voice sample](#voice-samples) instead.

**Dialogue cues** lists the quoted lines the scan attributed to this character, plus
any line left unattributed (three or more speakers active in a scene, or no speaker tag at all, are
left `unknown` rather than guessed). A line whose speaker a [local model suggested](script.md#a-local-model-for-unknown-speakers) shows **Suggested by the local model:** and the model's reason under it until you confirm or change it. In edit mode, press the speaker's name beside a cue for the same speaker list as
Script and the Booth: type to find a character or a nickname, with this chapter's characters first; confirm a suggestion; or choose **Narration**
or **Unknown**. The line says **Not saved yet** until you press **Save**. A correction survives the next scan - it is never
silently overwritten by a fresh, possibly-wrong, extraction.
A line set to **Narration** (the quoted words are not speech) leaves every entry's list.

**Voice data**, in **More actions**, opens a panel
for what isn't about one character: **Narration voice samples** and a reference for **plain narration**
(useful as a baseline separate from any character), any samples of a character who left the Story Bible, and at the end the space the project's voice samples use, **Remove voice samples…** and
**Remove voice data…**, which revokes every approved reference in the project - for every character and for narration - in one
action, after you confirm. Neither removal touches the manuscript, dialogue cues, or anything else in the Story Bible.

![Story Bible - the Voice data slide-over: choosing a region to approve as a reference, and Remove voice data](../../images/ui/storybible-voice-data.webp)

## Voice samples

A voice sample is a stretch of your own recording that you marked in [Editing](editing.md#marking-a-voice-sample) as how a character
sounded. Each character's entry lists its samples under **Voice samples**, above **Reference clips**: the primary one first (marked with a
star, and the one the Booth will play), then the newest. A row shows its label, its length, the chapter and the words it was marked on, and
your note. Press the play button to hear it, **Stop** to stop it (so does **Esc**); one sample plays at a time, and playing another stops the
first. **Open in Editing** goes to the sample's chapter.

A sample or a pronunciation preview stops when your DAW starts recording, and the app says so; none plays while the recording lasts.

![Story Bible - the Queen of Hearts entry with four voice samples: the primary, one whose passage changed, one whose audio file is missing](../../images/ui/storybible-voice-samples.webp)

A sample kept in REAPER (**Voice sample storage**, in the Recording & DAW section of [Settings](settings.md)) is a region in REAPER's project. A badge on the row says what REAPER's saved project holds, and hovering it says why: **Region removed** (the sample has ended), **Not saved in REAPER yet** (it plays once you save in REAPER), **Audio missing** or **Project unreadable**. A region you moved plays the audio now under it. A sample kept in both places keeps playing its copy and shows **Region moved**, **Region removed**, **Not saved in REAPER yet** or **Region unchecked**. Removing a sample kept in REAPER also deletes its region from REAPER's project (one undo step in REAPER). If REAPER is recording, not connected or does not answer, the sample is removed anyway, the region stays, and a notice says so: delete the region in REAPER if you no longer want it. A character's list scrolls inside its own box once it is long.

![Story Bible - the Queen of Hearts with samples kept in REAPER: Not saved in REAPER yet, Region removed and Region moved](../../images/ui/storybible-voice-samples-daw.webp)

The **⋯** menu on a row has **Rename…** (the label and the note) and **Make primary**, and both work on any entry, locked or not. **Move to a
character…** and **Delete…** appear only after you press **Edit** on the entry, so a stray click cannot remove a sample; unlock a locked
entry first. Delete asks first and says that the sample's audio is
removed and the recording it was copied from is not touched; afterwards the focus moves to the next sample. A character may have 20 samples,
and the section says so when it has them; moving a sample to a character that has 20 is refused.

When you merge an entry into another, its samples go with it: they are listed under the entry it was merged into, and that entry
keeps its own primary sample (an entry that had none takes the merged entry's primary). If the entry it merged into would have more
than 20, the primary and the newest move and the rest stay where they were, under **Samples for a character that is no longer in the
Story Bible** in **Voice data**. **Undo** on the merge moves them back, all but any you moved or deleted yourself since.

A row says what is wrong with it:

| Shown | What it means | What to do |
| --- | --- | --- |
| **Passage changed** | The words in that chapter are not the words the sample was marked on. The sample still plays. | **Open in Editing** goes to the chapter and tells you the marked words may have moved. |
| **Chapter removed** | The chapter is no longer in the manuscript. The sample still plays. | Nothing; delete it when you no longer need it. |
| **Audio file missing** or **Audio file changed** | The sample's audio in the project's <!-- brand:identity.projectFolder -->narration-studio<!-- /brand -->/voice-samples folder is gone or is not the file that was saved. It cannot play. | **Check again** reads the folder again. Then **Mark again in Editing** (offered while the words are as they were), or delete it: after **Edit** on the entry, or from **Voice data** on any entry, a locked one too. |
| "Couldn't read the voice samples." | The host could not read the list. The last list that was read stays. | **Check again**, which then shows when it last read the list (**Checked 3:42:07 PM**), even if nothing changed. |

Renaming a voice sample opens a dialog that asks **Discard your changes to the voice sample?** before it closes with something typed and not saved. An entry with none says "No voice samples yet" with **Open Editing**, which opens the first chapter the character appears in (where Editing was left, if the entry is in none); its **?** tells how to mark one (in Editing, select words you voiced well and press V). **Check again** beside the heading looks at every sample's file
again. The list also follows the project by itself: a sample marked in Editing, or deleted from another window, appears or goes without
you doing anything.

In **Voice data**, **Narration voice samples** work the same way, and **Move to a character…** and **Delete…** are always there. Under
**Samples for a character that is no longer in the Story Bible** are the samples of a character who was deleted, or whose type no longer speaks,
and any a merge could not move because the other entry already had 20; they are kept until you move them to a character or delete them. **Remove voice samples…** deletes
every sample in the project, with its audio, after you confirm, and says how many it removed and how much space came back.

![Story Bible - the Voice data slide-over with Narration voice samples, the space the samples use, and the sample of a character who left the Story Bible](../../images/ui/storybible-voice-data-samples.webp)

## Deleting the Story Bible

![Story Bible - three entries ticked: the header row shows the count, Delete 3 entries and Clear the selection](../../images/ui/storybible-entries-ticked.webp)

To delete several entries at once, for example when an import pulled in junk, tick them: every row starts with a checkbox, and the box in the header ticks every entry the list shows (a dash means some). Shift-click a box to tick the range from the last one you ticked. While any entry is ticked, the header row shows the count (with the word “selected” when the list is wide enough), **Delete N entries** and an **X** button (**Clear the selection**) in place of the column headers; ticking opens no entry and plays nothing. A ticked entry the search or filter hides is not counted or deleted. **Delete N entries** asks first, naming the count and saying the aliases, evidence and relationships go with them. A locked entry is kept, and the question says how many; unlock it to delete it. The toast says how many went, and if the host refuses one part way, how many were deleted and why the first failure was (those before it stay deleted). To delete this project's Story Bible and nothing else, use [Settings, Delete Story Bible data](settings.md#project); to delete one entry, use **Delete** in its edit mode or **Delete entry** in its right-click menu.

The app keeps a copy of the Story Bible from before its last save. If the file is ever damaged, that copy takes its place and a message says so: check your latest change. **Delete Story Bible data** removes the copy too.

| Message | What it means | What to do |
| --- | --- | --- |
| "... could not be spoken: the voice produced no audio for it" | The name is only punctuation or symbols, so the voice has nothing to say. | Preview an alias that has letters in it, or ignore the preview for this name. |
| "The preview voice could not be loaded" | The downloaded voice is damaged or missing files. | In Settings, under TTS, choose "Remove local voice", then press play to download it again. |
| "The preview took longer than 2m0s and was stopped" | The helper that speaks the name did not finish. | Try again. If it keeps happening, restart the app. |
| "configure the Manuscript Guide executable" | The helper that builds the Story Bible was not found. | Reinstall the app. A build run from source needs its Manuscript Guide sidecar built first. |

## What next

- [Script](script.md): mark the text and confirm who speaks each line.
- [Booth](booth.md): record, with each character's notes beside the text.
- [Settings: Models and downloads](settings.md#models-and-downloads): the language model the scan uses, and the preview voices.

---

[← Script](script.md) · [Index](README.md) · [Booth →](booth.md)
