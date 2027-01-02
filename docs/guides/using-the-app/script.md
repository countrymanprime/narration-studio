[Using the app](README.md) › Script

# Script

The Script page is where you prep the book before recording, under **Prep** in the navigation. On a wide window it has
three parts side by side:

- **Chapters** on the left: every narration chapter, the one in view marked, its title with its subtitle under it in smaller, dimmer type, each with a dot for how far its prep is
  (**Not started**, **In progress** or **Prepped**; the key is under the list). Press a chapter to go to it. When the project has opening credits, an
  **Opening credits** row comes first, and when it has closing credits, a **Closing credits** row comes last; each goes
  to those credits in the reader, and its dot is the prep state you set on them. The credits are chapters of the book everywhere else in the app (Editing, Proof, the Booth, Production), but here they are drawn once, as these cards, and Find and bookmarks cover the manuscript's text only.
- **The reader** in the middle: the whole book as one scrolling text. Each chapter starts with a dashed line that ends
  the one before ("End of chapter 1 · 2,140 words", the same dashed line the [Booth](booth.md) draws at each page break), then a card with the chapter's title in larger type and its subtitle under it, smaller and dimmer (a chapter with no subtitle has no empty line), its word count,
  its finished audio (worked out at the same pace as [Production](production.md): the standard rate, or your own once you choose it there), its notes, and **My prep**, where you set the chapter's prep state.
  A chapter still to be recorded whose finished audio would be longer than one file may be under your [delivery profile](delivery.md) says so under those facts (**Over ACX’s 120 min limit for one file.**), so you can plan where to split it.
  Your marks are drawn in the text in their own colours and lines. A Story Bible name is tinted and underlined in its
  type's colour, the same as in the Booth, and a name still marked Needs Review or Draft is amber. A speaker's lines carry a chip with their name in the speaker's own
  colour: a dashed border means the speaker is only suggested, and a grey dashed chip with a question mark means nobody
  is set. Speakers are the Story Bible's characters (the entries whose type speaks, and names still in Needs Review or Draft), and every speaker the app finds is
  a suggestion: a speech tag ("Ada said"), the other of two people taking turns, or a character's name within a few words
  of the line. It turns solid once you confirm it or pick someone in the chip's menu. The menu closes if you scroll the text past its chip or resize the window. The menu is the Booth's speaker list: the characters the chapter names or gives lines to first, under **In this chapter**, then **Everyone else**, a character the Story Bible has not filed yet (**Needs Review**, **Draft**) among them, one row per character (type a nickname to find its character); confirming adds nothing to the Story
  Bible. The same list sets a line to **Narration** or **Unknown** ([the Booth's speaker picker](booth.md)). Confirming who speaks a line is one history entry (**Confirmed a speaker**), the same one the Story Bible's cue list and the Booth's speaker chip make. The **Find who speaks each line** button in the header runs the search again whenever you like, the first time or
  after you add a character: it fills the lines nobody has confirmed, never changes one you confirmed or picked, and says
  how many lines it attributed, with **Undo**. Run again with nothing new, it says so and changes nothing. To also have a model on this computer suggest a speaker for the lines this search leaves unknown, see [A local model for unknown speakers](#a-local-model-for-unknown-speakers). A name still in Needs Review is never a speaker until you file it under a type that speaks. Search matches are lit in their own yellow-green, and the current match has a ring. The header names the chapter in view and the line you are on, and has the **text settings** (font, size, line spacing, 1.7 at first, and column width: **Narrow**, **Medium**, **Wide** or **Full**, each the width's characters a line or the whole text area, whichever is less, in a column centred in the text area, the same column the [Booth](booth.md) reads in; the column grows and shrinks with the window up to that width and fills a text area too narrow for it). There is no search button: `Ctrl+F` searches the page through the [jump menu](navigation.md#jump-to-or-run) (see [Searching the script](#searching-the-script)). The reader opens where you left it in this project; a project you have not read yet opens at its first chapter. Marks that draw a line each take their own step under or around the words, so none hides another. Where three highlights or names land on the same words, two keep their tint and the text stays readable: a Story
  Bible name gives up its tint first, a third highlight shows as an underline, and the line you have just gone to from a
  bookmark keeps one tint while it is lit.
- **The rail** on the right, with three tabs: **Words**, **Story Bible** and **Notes**. Bookmarks are not a tab: go to one from the [jump menu](navigation.md#jump-to-or-run) (`Ctrl+K`, then type *bookmark*), and add, edit or delete one from the right-click menu (see [Bookmarks](#bookmarks)).

While the manuscript is being read, the page shows the same three columns as grey blocks; if it cannot be read, the page says so with **Retry**. If the text is read but something drawn over it is not (who speaks each line, your marks, the Story Bible's names, the prep states), the text is shown without it and a message says why, with **Retry**, which reads again what could not be read. The message leaves after about 20 seconds; the **Read again what could not be read** button stays in the header, first in its row, until the read works, and shows that it is busy while it reads. A chapter whose own text cannot be read says so where the text would be, with the reason and **Retry**, and keeps saying it until the text is there. After **Retry** fails again the keyboard is back on it; after it works that chapter's heading is at the top of the text, with the keyboard on it. The other chapters are not affected.

![Script - the dialogue cues could not be read: the text without speaker chips, and a message that says why, with Retry](../../images/ui/script-cue-read-failed.webp)

The first time you open the page, a guide dims it and shows where you are in the text and where the keys are ([First-time guides](#first-time-guides)).

Hold **Alt** for a moment, or click **Keys** in the reader's header, and the keys show where they act, as on [the Booth](booth.md#the-keys). **↑** **↓** scroll;
**←** **→** change the prep state of the chapter in view; **Shift+←** **Shift+→** select words (see [Select text](#select-text)); **Alt+↑** **Alt+↓** go to the previous or next chapter (the
credits included) and say where you land, such as "Chapter 2, The Pool of Tears, ¶ 1 of 26"; **B**
bookmarks the line, says "Bookmark added." and opens the bookmark's label and note (the selection toolbar's **Bookmark here** adds it with Undo instead), or says the spot already has one (the credits cannot be bookmarked, and it says so); **Ctrl+F** searches the script; **F3** **Shift+F3** step the matches. A key you rebind
under **Keyboard & pedals** in [Settings](settings.md) shows its new key there. **Alt+[** **Alt+]** go to the previous or
next bookmark and are listed with the other shortcuts. While words are selected the keys shown are the ones that work on them.

When you go to a chapter from the [jump menu](navigation.md#jump-to-or-run) or with **Alt+↑** **Alt+↓**, focus moves to that chapter's heading in the reader and the place is announced, so the next **Tab** and a screen reader start there. The heading shows a focus ring while you are using the keyboard. A chapter chosen in the chapter list beside the text leaves focus in the list, so **↓** steps to the next chapter; where the list is a drawer, choosing one closes it and puts focus on that chapter's heading. Closing the Booth, the side panel or the credits dialog gives the keyboard back to the text too: the line in view, or the **Fill in** button that is left.

Each chapter card has its own prep buttons and **Record in Booth**, so a keyboard user would pass four stops per chapter on the
way to the rail. The first Tab stop after the reader's header is **Skip to the side panel**, which is seen only while it has focus:
Enter moves focus to the open tab of the rail (or opens the rail, where it is a drawer).

![Script - the Skip to the side panel button under the reader header, with focus on it](../../images/ui/script-skip-to-side-panel.webp)

## A local model for unknown speakers

Some quoted lines have no speech tag and no character's name near them, or the name beside them is not yet a Story Bible entry that speaks, so the search leaves them with the grey question-mark chip. A model that runs on this computer can read the paragraphs around such a line and suggest who speaks it. It is off until you turn it on, and nothing it reads leaves this computer.

This version of the app has no local model to install yet, so the switch in Settings is off and says **No local model is installed.** The steps below are how it works once a model is installed.

1. Open [Settings](settings.md#project), choose **Project**, and under **Unknown speakers** turn on **Ask a local model about unknown speakers**.
2. On the Script page, press **Find who speaks each line**. The message says how many lines were attributed and how many of them the local model suggested, with **Undo**.
3. Go to a line it filled and click its chip. **Confirm** is first in the menu, with **Suggested by the local model:** and the model's one-sentence reason beneath it. Rest the pointer on the reason to read all of it when it is cut short.
4. Press **Confirm** if the model is right, or pick someone else. Either way the line is yours from then on and the reason goes.

![Script - a line the local model suggested a speaker for: Confirm with the model's reason beneath it](../../images/ui/script-speaker-suggested-by-model.webp)

What to expect:

- The model's speaker is a suggestion like any other: a dashed chip, never a confirmed one. Rest the pointer on a dashed chip to see **Suggested by the local model** on the ones it filled; the lines it filled can be in any chapter. A line you confirmed, picked or cleared is never asked about and never changed.
- The reason is the model's own sentence, shown as plain text. It says why the model chose that speaker; it is not checked for being true.
- One run asks about at most the number of lines set in **Lines the local model may take per run** (20 at first). When more lines are unknown than that, the message says how many it asked about; press the button again for the rest. A line the model could not answer is not asked again until you add or rename a character, change the text around the line, or reopen the project.
- If the model stops or runs out of time, the message says so. What it had answered is kept, and the lines the search attributed stay as they are.
- A later search keeps the model's suggestion until the search itself finds the speaker (which then replaces it) or the character is deleted or stops being a type that speaks (the line is then unknown again).
- **Undo** takes the run back, the model's lines included: each line it filled or changed goes back to what it was, except that a line which already held a model's suggestion before the run goes back to unknown (the model's reason is not kept for undo).
- The switch is read when a run starts: turning it off while a run is under way does not stop that run.
- The picture above is from the demo book, where a stand-in for the model picks the speaker of the nearest attributed line; it is wrong there, which is why its answer is only ever a suggestion.

## Searching the script

`Ctrl+F` opens the [jump menu](navigation.md#jump-to-or-run) searching only this page. Type at least two letters and the menu lists, in this order:
what the page offers that matches (**On this page**: chapters, Story Bible entries and the mark types), then **In the script** and **My marks**.
**In the script** searches the whole book, including chapters you have not scrolled to yet, but not front matter or chapters taken out of recording.
Typing *bookmark* lists your bookmarks, under **Bookmarks**.
Until the answer comes, **Searching…** holds its place. Each match is its own row, with the words around it, the matched part marked, and its chapter and
paragraph (**Chapter 3 · ¶ 12**). The first 50 are listed, and a last row gives the exact number of the rest. Case does not matter, and accented
letters, right-to-left text, emoji and characters such as `(` `*` `.` are matched as typed. A term longer than 500 characters is refused with a message.

Choose a match (`Enter` or a click) and the menu closes. Every match of the word is lit in the text, and the one you chose is ringed and brought into
view, even in a chapter the page had not read yet. **F3** and **Shift+F3** move to the next and previous match, wrapping at the ends. While a search is
showing, the jump menu has the same steps under **Search**, with "3 of 12 for “alice”", and **Clear the search**. A screen reader hears the same count.
A word found more than 1,000 times lights and steps through the first 1,000, and the count says so ("3 of the first 1000 of 4210"). `Esc` clears the search. `Ctrl+K` opens the whole menu, with **On this page** first, and `Backspace` on an empty field in `Ctrl+F` widens the search to every page and command.

![Script - Ctrl+F then "Alice": the menu lists the matches under In the script, the matched word marked](../../images/ui/script-search.webp)

![Script - a search showing, then Ctrl+F and Search: Next match and Previous match with where you are (1 of 397 for “alice”), and Clear the search](../../images/ui/script-search-steps.webp)

**Find in the manuscript** on a Story Bible entry and **Find** in the right-click menu light the matches in the text the same way, without opening the menu.

At 1280 px and narrower the rail opens as a drawer over the text from the header's side panel button, and below 1180 px the
chapter list does the same from its **Chapters** button. A drawer opens inside the page, under the navigation, so the
navigation stays usable; a press anywhere outside the drawer, or on the navigation, closes it. A double click in a drawer acts once: its second click does not reach the text behind the drawer as it slides away.

An old link to the Manuscript page (`/manuscript`, with a line or chapter after `#`) still works: it opens the Script
page at the same place, as do the links from Proof and the Story Bible. A link or bookmark into a chapter far from where you are reading reads that chapter, then goes to the line; if you scroll or choose another place while it reads, the reader stays where you went.

However you get to a line (a link, a bookmark, a search match or **Show in text** on a note), the reader brings it into view and marks it for a moment (a still tint with reduced motion). The keyboard is then on that line, so `Tab` goes on from there and a screen reader reads it, and the header names it until you scroll.

**By keyboard.** `Tab` never moves your place: in the text it stops only on what is on screen, then goes on to the side panel; scroll first to reach a control further down. **Look up** opens the side panel on what it found and puts the keyboard on its heading (if you have already pressed a key or clicked, the keyboard stays where you are); `Esc` or **Close** takes you back to the same words, still selected. Where the panel or the chapter list is a drawer over the text, `Tab` goes round inside it until you close it, also after a press on an empty place in it.

![Script - the reader on Chapter 1, the chapter list beside it and the rail on its Words tab](../../images/ui/script-reader.webp)

![Script - the chapter list, for jumping between chapters](../../images/ui/script-chapter-list.webp)

Changing the text's font, size, line spacing or column width keeps your place: the line you were reading, or the words you have selected, stay where they are on screen.

![Script - the text settings: font, size, line spacing and column width](../../images/ui/script-reader-large.webp)

## Select text

Select words in the reader and a dark toolbar appears over them; a triple click selects the whole line.

To select by keyboard, press **Shift+→**. It takes the first word on screen of the line the keyboard is on (the line **B** would
bookmark), or the search match itself when you are on one, and each further press takes one more word; **Shift+←** gives one back.
While words are selected, **←** **→** move to the word before or after (into the next line at a line's end) and leave the prep
state alone, however you selected them. A selection made with Shift stays in one paragraph, because a mark does. In right-to-left
text the arrow that points along the reading goes forward. **Enter** or **Tab** goes to the toolbar, where **←** **→** move along
its buttons and **Escape** goes back to the words; a second **Escape** drops the selection, and the next **Shift+→** starts again
on the words you left. **Shift+F10** or the menu key opens the right-click menu at the words. After a mark is saved or cancelled,
a bookmark is added from the toolbar or **Look up** is closed, the keyboard is back on the words. **Ctrl+Enter** saves a note,
in the **Mark** dialog and in the **Notes** tab. A screen reader hears the words after each step, and *Selection cleared*.

The toolbar holds:

- **Mark** puts one of your marks on them, with a note (a question for the author is a note you can reply to), adds a word for its
  pronunciation (**Pronunciation (a word)**, below), or opens **Define marks…**, where you name your marks (a name is saved at **Enter** or when you leave its box) and choose each
  one's colour, its line and whether it **Asks** (tracks a reply), and **Add a mark** adds one. A mark's **Colour** box shows
  its swatch and the colour's name; press it and press a swatch to choose (Copper, Blue, Green, Amber, Red, Violet). The
  box shows your choice and the swatches stay open; press outside them or press Escape to close them, which leaves the
  dialog open. With the keyboard, choose with the arrow keys and close them with Enter, Escape or Tab.
  Escape with a name still being typed asks **Unsaved changes** first (**Save**, **Discard** or **Keep editing**).
  The note dialog is titled **Mark** and the words you selected.
- **Story Bible** makes a new entry of the kind you choose from the words; the kinds are the Story Bible's own types,
  including any you added there.
- **Bookmark here** (the bookmark button).
- **Record from here** (the record button) opens the [Booth](booth.md) on the chapter, starting at the words you selected.
- **Look up** opens the words in the rail: a Story Bible name on its **Story Bible** tab, any other word on **Words**.

**Pronunciation (a word)** opens the words on **Words**, with what the dictionaries say for them. Only a character, place or other story
element is in the Story Bible: add one with **Story Bible** (above). Any other word is never added there. Its card lists what each
dictionary says, each with its source and **Hear**. When no dictionary has the word, **Save to my dictionary** keeps how you say it in your
own dictionary for this project, which then offers it as a candidate labelled **My dictionary**.

![Script - Define how you mark up: each mark type with its name, colour and line](../../images/ui/script-define-marks.webp)

Removing a mark type that the script uses asks first, then removes those marks too. **Undo** in the message, Ctrl+Z or History puts the
type back where it was with every mark it had, even if you have made another type of the same name since. A refusal says the type was not
put back and why, and changes nothing. If the text under a mark has changed, the step stays in History, so you can put the text right and
undo again; if the type or one of its marks is already there, the step is taken out.

Right-click the text for the same actions. The menu opens just under the words you clicked (above them when there is no room
below), so it never hides them. **Mark as** (your marks and **Pronunciation (a word)**) and
**Add to the Story Bible as** open their choices beside the menu (left out when the words are already an entry's name or alias, where the entry's own row finds them),
then **Look up**, **Find** (lights the matches in the text), **Copy**, **Bookmark here** and **Record from here**. Where you click adds more: on a speaker's line, **Speaker: …** to change who
speaks it (an alias such as "Rabbit" is its own row, with its entry, "White Rabbit", beneath it; picking either row sets the same speaker); on one of your marks, open it, change its type (**Change type** opens the types beside it), resolve or reopen its thread, or delete it; Right-click a chapter in the list or its card in the reader to go to it,
record it in the Booth or set its prep state (**My prep** opens the states beside it), and a word on the **Words** tab to show it.

![Script - the selection toolbar on one word: Mark, Story Bible, Bookmark here, Record from here and Look up](../../images/ui/script-selection-popup.webp)

![Script - the right-click menu on a selected word, opened under it, with Mark as and Add to the Story Bible as as submenus](../../images/ui/script-context-menu.webp)

![Script - the mark composer after selecting text](../../images/ui/script-add-note.webp)

## The rail

- **In this chapter** is the same list on **Words** and on **Story Bible**: who and what the chapter has, one row each with the name, its
  kind where it has one, and a **Hear** button where there is a pronunciation to play. It lists who is in the chapter, not who speaks,
  and it has no status column: a row without a **Hear** button has no pronunciation yet. **Hear** plays the name itself (an alias plays the alias) and plays the same preview as the Story Bible's list and stops on a second press; if the preview voice is not installed yet, a message says to open the name in the Story Bible and press play there to install it.
- The names, kinds and speakers on this page are read again each time you open it, so an entry you renamed or retyped in the [Story Bible](story-bible.md) shows here at once.
- **Words** lists every Story Bible name that appears in the chapter in view. A row opens its card: **How I will say it** is the same row as
  in the Story Bible entry, with the value, its source (a dictionary, eSpeak or the one you typed), **From the dictionaries** (each source's
  value with **Hear** and **Use**) and **Look up elsewhere**, and a change made there is one step **Undo** takes back. The card also has the **Definition**, **Forvo** and **YouGlish** pages for
  it, and its definition from where **Definitions from** says: the web page (the default), the offline dictionary
  ([Settings, Models and downloads](settings.md#models-and-downloads)) or the online service on your own key. The choice is saved
  for every project, and Settings' **Definitions and pronunciations** panel changes the same one. A look-up that fails, or a dictionary that
  cannot be read, is a message; the card says so on one line with **Retry**.
- **Story Bible** lists the entries met in the chapter, one row each with its type's swatch, its type, the chapter it first appears in (**Chapter 1**) and **Hear** where the entry has a pronunciation; a row opens the entry's summary. The entry's header is one row:
  its name, its type, **first:** and its chapter, then **Find in the manuscript**, **Add a note** and **Open in Story Bible**, which goes there.
  **Look up** on selected words with no entry shows them as a card instead, with their definition from where **Definitions from** says, **Create an entry**
  (the kinds are the Story Bible's own types) and the **Definition**, **Forvo** and **YouGlish** pages.
- **Notes** lists the chapter's marks, each a thread you can reply to, resolve or reopen, with the note and the replies; one goes to its
  place in the text. A question for the author is a note like the others. A reply or an edit not yet saved, and a pronunciation typed under **Save to my dictionary** and not yet saved, are asked about when you leave the Script, open another chapter in its list, switch the side panel's tab (the arrow keys move along the tabs, and Enter or Space opens one), pick another word, or look something else up in the text, which would replace the card they are typed in (**Unsaved changes**, with **Save & continue**, **Discard & continue** and **Keep editing**).

While a reply or an edit is typed, the list stays on the chapter it was typed in even when the text scrolls into the next one, and says so in a line above the cards (*Showing the chapter you are typing in.*, in a line that is always there so the list does not move) until it is added, saved or discarded. The open edit stays on its own message when an earlier message is deleted or its deletion is undone. One jump does not ask: a note in another chapter chosen in the jump menu (`Ctrl+K`) while a reply is held opens that note in the reader, the list stays on the held chapter, and the note shows once the reply is added or discarded.

A mark keeps its replies and their times through a change of type and through an Undo that brings it back. **Delete the note** (the bin) with a reply, or an edit of one of its messages, typed and not saved yet asks **Delete the note?** first (**Cancel** or **Delete the note**, drawn in red with the focus on Cancel), because Undo brings the note back but not the text; with nothing typed it deletes at once, as before. Deleting a message above the one you are editing asks too (**Unsaved changes**: save or discard it before the message is deleted), and the open edit stays with its own message. After you delete the last note of a chapter, the keyboard focus is on the **Notes** tab. Any other jump of the reader to another place (a chapter in the list or the jump menu, a link, **Show in text** on a note of another chapter) asks the same way while something is typed, and the note you are typing under stays in the list while you scroll the reader into the next chapter. In the **Mark** dialog, Escape and the close button ask **Discard your note?** when a note is typed (**Keep editing** or **Discard**); the footer button reads **Close** while nothing is typed and **Discard note** once something is, and that button is you discarding it; **Discard edit** (the cross beside the message's Save tick) does the same for an edit being typed.

![Script - Delete the note with a reply typed under it asks first: the reply is not added yet and goes with the note](../../images/ui/script-note-delete-confirm.webp)

![Script - leaving with a pronunciation typed and not saved asks Unsaved changes, names it, and offers Save & continue, Discard & continue and Keep editing](../../images/ui/script-rail-leave-confirm.webp)

![Script - the rail's Story Bible tab: the entries met in this chapter](../../images/ui/script-rail-story-bible.webp)

![Script - a word looked up in the rail's Words tab that is no story element: what the dictionaries say, or Save to my dictionary, and the web look-ups](../../images/ui/script-word-lookup.webp)

![Script - a Story Bible name chosen on the Words tab: How I will say it is the entry's own row, the same as in the Story Bible](../../images/ui/script-word-name.webp)

![Script - the rail's Notes tab](../../images/ui/script-note-sidebar.webp)

## Bookmarks

Press **B** to bookmark the line you are on (or use **Bookmark here** on the selection toolbar or the right-click menu). A ribbon in the reader's margin marks it; press the ribbon to edit its label and note (**Tab** goes round them and the delete button; **Escape** closes), or right-click it for **Edit bookmark** and **Delete bookmark**. A delete says "Bookmark deleted." with **Undo**, which brings back its label and note, and the keyboard stays on the bookmark's line. It goes there too when **Ctrl+Z** takes away the bookmark whose ribbon or editor has it. In a very small or strongly zoomed window where that line is out of view, the first line you can see takes the keyboard. **Alt+[** and **Alt+]** go to the previous and next bookmark, counted from the line the header names. The [jump menu](navigation.md#jump-to-or-run) lists every bookmark under **Bookmarks**, with **Bookmark here**, **Next bookmark** and **Previous bookmark**, so a bookmark is one search away. Until its chapter's words are read, a bookmark with no label is listed as **Bookmark in** and the chapter's name. Choosing a bookmark whose text is no longer in the script says "The text this bookmark marked is no longer in the script."; the bookmark is kept until you delete it.

A stopping place you set in the [Booth](booth.md#pages-and-your-stopping-place) with **Read to here** shows here too, as a chequered-flag ribbon, and in the jump menu as **Read to here: …**. Press it to give it a label and note, like any bookmark; its right-click menu and editor offer **Clear stopping place**, with **Undo** on the message.

![Script - B pressed in the reader: the bookmark's ribbon in the margin and the Bookmark added message](../../images/ui/script-bookmark.webp)

With nowhere to go, **Alt+[** and **Alt+]** say why: no bookmarks yet, that you are at your only bookmark or your stopping place (its ribbon pulses, and the message says when others are on lines that have changed), or that all your bookmarks are on lines that have changed.

If your bookmarks cannot be read, **B**, **Alt+[** and **Alt+]** say why, and the [jump menu](navigation.md#jump-to-or-run) shows "The bookmarks could not be read" with **Retry**, which reads them again with the menu still open. The app also reads them again by itself. It is never reported as having no bookmarks.

## First-time guides

The Booth, Script, Editing and Proof each explain themselves once. The page dims, the places it explains stay lit, and a card stands by each: what the keys act on, and the **Keys** button. **Got it**, **Esc** or a press on the dimmed page closes it. A press on a lit place, or any key that does something on the page (a take key in the Booth, an arrow, **Space**), closes it and does that at once, and holding **Alt** closes it and shows the keys. Any of these counts as seen, and it does not come back by itself. It only opens as a page opens: once you have pressed a key, clicked or scrolled there, it waits for your next visit. **Show the guide for this page** in the shortcuts list (**Shift** **/**) shows it again, and [Settings](settings.md) can show every guide again. No guide is drawn in a window smaller than 360 by 500, and the shortcuts list offers none there.

![Script - the first time it opens: the page dimmed, a card by the text and one by the Keys button, with Got it](../../images/ui/script-first-time-guide.webp)

The reader follows the Light, Dark or System theme.

![Script reader in the Dark theme](../../images/ui/script-reader-dark.webp)

## Importing, credits and the retail sample

Importing keeps the storytelling formatting from a Word, Markdown, plain-text or EPUB manuscript —
italics, bold and underline — and line breaks inside a paragraph (verse, addresses), so the reader
matches the original. Chapter titles and subtitles that Word (or an EPUB's own table of contents)
stores separately are shown as a title with its subtitle. An EPUB's title pages, table of
contents and back matter (endnotes, glossary, and the like) are recognized from the book's own
markup and never imported as chapters; the title and author in them are offered when you set up
the credits. A Word document's title pages are treated the same way. A
plain-text file with no chapter markings, or an EPUB with no table of contents or headings,
still imports as one narration chapter rather than failing or importing nothing narratable — the
import log says so. Pages your manuscript heads as a Title Page, Half Title, Copyright, "Praise for…", "Also by…" or Opening Credits
are not imported, because an audiobook doesn't read them; the title and author in them go to the credits. A Dedication,
Epigraph, Foreword, Preface, Introduction, Prologue, Acknowledgements or About the Author stays a chapter, and you can
switch any chapter off in the import review. Those pages don't replace the Opening credits row below: that row stays above
Chapter 1. Replace the manuscript (**Replace manuscript…** under Manuscript in [Settings](settings.md)) to pick this up in an older project.

**Opening credits** sit above the first chapter and **Closing credits** after the last chapter's text, when the
credit template library (Settings, This Project, [Credits](settings.md#credits)) has an opening or a
closing template. The reader draws them as it draws a chapter: a dashed line ending what comes before, a
**Credits** card with the word count, the finished audio and **My prep** (kept with the project like a
chapter's), then the credits text with the project's values filled in. A token with no value yet stays in
brackets, in the amber of an entry still to review, and a chip beside **Credits** counts the unresolved tokens (its hint names them); press it
to open the same "Set up
the credits" dialog Production offers — see [Production](production.md#importing-the-manuscript) for what it asks
and when. If you close the dialog while its save is still running, the banner and the cards catch up when the save finishes. A banner above Opening credits does the same while any token stays unresolved and setup has not been
dismissed for the project; while it shows, the Opening credits card leaves its own chip out, so the values are asked for once. The credits are read-only and are not chapters: the search does not look in them. Record the
credits as their own files, as ACX expects, not inside a chapter file: a chapter's Proof view compares a
chapter's recording with that chapter's text only, so credits recorded inside it are reported as extra
words. Each credits card has a **Record in Booth** button once it has anything to read (see below).

![Script - the Opening credits card, folded, above Chapter 1](../../images/ui/script-credits.webp)

The [retail sample](settings.md#retail-sample), once picked, is marked where it is: a **Retail sample**
tag above each chapter it is in, and a bar in the margin beside each of its lines.

A heading that isn't really a chapter (a part title, an epigraph or a false split your source read in
as one) is removed from recording from its track panel on [Production](production.md#a-chapters-track), not from here: choosing
**Not a chapter** takes it out of this chapter list and search too. Its text is untouched and **Restore** on Production brings it back as a
chapter.

![Script, the retail sample marked on lines 1 to 3 of Chapter 3](../../images/ui/script-retail-sample.webp)

Each narration chapter's card has a **Record in Booth** button (the microphone), as do the Opening
credits and Closing credits cards once they have something to read. It opens the [Booth](booth.md) on that
chapter or those credits.

The reader shows only the manuscript's narratable chapters. A table of contents or a Characters
section the importer recognized stays in the project's data (the Story Bible has the readable form
of Characters) but is never a page you page through in the reader, and a saved or shared link into
one tells you so instead of landing there.

## What next

- [Story Bible](story-bible.md): the characters, places and how you say each name.
- [Booth](booth.md): record the chapter you prepared; **Record in Booth** on its card opens it there.
- [Production: Importing the manuscript](production.md#importing-the-manuscript): replace the manuscript the script comes from.

---

[← Schedule](schedule.md) · [Index](README.md) · [Story Bible →](story-bible.md)
