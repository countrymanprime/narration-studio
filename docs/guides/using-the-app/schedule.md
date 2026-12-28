[Using the app](README.md) › Schedule

# Schedule

Schedule answers one question: will the book be done by its due date. It holds the due date, how the book pays, the
recorded audio against the plan, the work left and how it is worked out, and the book's milestones. It sits after
[Production](production.md) in the navigation. With no manuscript it asks you to import one first. Every change is one
step you can undo from the toast that follows it or from the undo history.
While the plan is being read, the page shows its title and empty cards where the chart, the contract, the worked-out sums and the milestones will be; if the plan or the book's chapter list cannot be read, it says so with **Retry**.

![Schedule - the verdict, the recorded audio against the plan, how the book pays, the work left and the milestones](../../images/ui/schedule-on-pace.webp)

## The verdict

The pill on the line under the title, after the due date, says **On track**, **Tight** or **Behind**, with when the work would finish at the pace ("at current pace done Oct 3", the 1.5 hours a day under **How this is worked out**) and, when you
are behind, the daily pace the due date needs. The days left to the due date set it: with three days to spare or more it is
on track, with less than three it is tight, and once the work needs more days than are left it is behind. (The milestone table's **at risk** is its own, narrower rule: the estimate lands on the date or the day before it.) A book whose chapters
are all finalized and no pickup is open reads **Finished**, whatever the date. With no due date there is no pill: the line says **No due date set**.

The line under the title reads the days plainly: **8 days left**, **1 day left**, **today** (after the date), **2 days overdue**; Production's header and **Due** tile say them the same way. Once the due
date is today or past, no daily pace can reach it, so the pill says how late instead of a pace.

![Schedule - a due date that has passed: how many days overdue, Behind, and when the work would finish at your pace](../../images/ui/schedule-overdue.webp)

## How it is worked out

**How this is worked out** (its **?** gives the arithmetic: words per finished hour, the recording, editing and proofing multiples, and the hours a day it assumes) lists the recording, editing and proofing left, the pickups still open, and their sum, **Work left**. Each is hours and minutes with their units ("2h 52m"), as on Production, so a figure of hours is not read as minutes and seconds; each is floored to the whole minute (under a minute reads "<0h 01m"), and **Work left** is floored from the exact sum of the hours, not added up from the four figures above it, so those four can add up to a minute or two less than **Work left**. Like Production, it counts the narration chapters only; a chapter removed from recording is not work. **Recording left** follows how much is recorded: a chapter recorded to 50% counts for half its recording, one the host reports recorded to the end for none (that marks nothing done: the stage, the milestones and the **Finished** verdict stay as you set them), while a track whose length merely reaches the estimate stays at 99% until you mark recording done (its stage moves to Editing), and the figure is the same words as Production's **Not recorded yet** at the recording multiple. A phase counts as done only when you have marked it, by the chapter's stage: recording is done from Editing, editing from Proofing and proofing from Finalized. A passing master in Master & QC marks nothing done. The verdict reads **Finished** only when every chapter is Finalized and no pickup is open.
With no due date, **Pace needed for the due date** says **Set a due date**; once the date is today or past, it says **Due today** or **Past the due date**. The numbers behind it are fixed, not measured from your sessions, so the page labels **Your pace** and **At your
pace, done** as estimates and says what they assume: finished audio is words ÷ 9,300 per hour (or your own measured rate, once you choose **Your pace** in Production's finished-hour target; every hours figure on Production and Schedule follows that choice), recording takes 3×
the finished hours, editing 2.1× and proofing 0.94×, a pickup takes 0.06 hours (3.6 minutes), and your pace is 1.5 hours a day. **At your
pace, done** is today plus the work left divided by that pace.
Every line of the panel is rounded down to the minute, so together they can come to a little less than **Work left**, which is
rounded down once.

The chart, **Recorded audio vs plan**, shows where the recording stands against the plan. A dot marks today at the recorded audio on the page (exactly [Production](production.md)'s **Recorded audio**, the other half of **Recording left**): each chapter counts for how far it is recorded, whole once you mark recording done (Editing or later), a chapter the host reports recorded to the end counts whole whatever audio is on its track, and a measured length counts under one second as nothing and is capped at 99% until recording is marked done. A dotted line runs from the dot to **done … (est.)**, the day the whole book is estimated done, which is the date on the pill and **At your pace, done**. The dashed line is the plan, which spreads all the work to the due date; with no due date there is no plan or due line, and the chart's **?** says **Set a due date to see the plan line.** The labels on the drawing (**due** and **done**) are short dates with no year, as on the axis; the year is on the dates written in text (the pill, the Due tile, the milestone estimates and the chart's spoken summary) when it is not this year's. A finished book says **done** with no date.

## Contract

**Paid** is how the book pays: per finished hour, a royalty share, or none or unspecified. Only a rate per finished hour carries
an amount (the box has no unit of its own: the **Paid** choice above it is the unit). Type it in the **Amount** box and press Enter or leave the box; **Value at this rate** is the rate times the book's finished
hours. An empty box clears the amount. An amount is digits with an optional decimal part, and thousands commas only in groups
of three (`1,250.50`), up to 1,000,000,000,000. Anything else, such as `-5`, `1e3`, `1,5` (which could mean 15) or a rate larger than that, is
refused with a message (a toast, and a note for a screen reader on the box). The refused text stays in the box, with a red border, until you edit it; leaving the box again without an edit puts the stored amount back. A refusal's message goes away when a later change is saved. The amount has no currency: it is a number in whatever currency the contract uses, and a typed `1,250.50` is shown back as `1250.5`, the same number. Choosing a royalty share or none clears the amount.

## Milestones

The table lists your milestones by date, with the **Final delivery** row, the book's due date, at the end. With no other milestones, a line above it says so. The columns stay where they are whatever the milestones are called: a long name stops at two lines (hover it for the whole name, or open **Edit**). In a window narrower than 1024 px, what a milestone measures moves under its name; in a card narrower than about 35 rem (a phone), each row stacks, with the name and status on the first line and the date and the buttons under them, so nothing needs a sideways scroll; in between, the table scrolls sideways inside its card, with a shadow on the edge that has more to see, and Tab reaches it. Each row has:

- a name, what it **measures** (a custom milestone measures nothing), and its date.
- a status cell. A measured milestone reads **est. 3 d after due** (the estimate is 3 days after the milestone's date; the header's "days overdue" counts days since the date, so the two numbers can differ), **est.** and a date in amber when the estimate lands on the date or the day before it (at risk), or **est.** and a date in green when it lands earlier (on track). A custom milestone measures nothing, so it reads **—** (**Not estimated**) until its date has passed and it is not marked done; then it reads **Past due**. Hover or focus a cell for the full sentence. A tick you set with the row's own **done** toggle always shows a tick (**Done** on hover), whatever the chapters say. A measure whose work is all done shows a tick once you have marked every chapter it reaches (**All recorded**: each at Editing or later; **All edited**: Proofing or later; **All proofed**: Finalized); **Whole book** and **Final delivery** show a tick when every chapter is Finalized, even past their date. A tick the app works out from the chapter marks says so in its tooltip ("worked out from the chapter marks"; the toggle stays your own mark). When nothing is left but a stage is not marked (a chapter the host says is recorded, still at Recording), the cell shows **nothing left** before its date, with the full sentence **On track (nothing left to do; not marked done yet)** on hover, and after its date it shows **Past due** in red with the reason (nothing left to do, not marked done yet) only on hover. A measure the page does not know reads **Not estimated**. Chapters with no words are left out of every measure and of **Finished**, and a measure with none left reads **Not estimated**; **First N** counts chapters by position among those with words, so **First 1** can measure the third chapter when the first two are empty. A **First N** measure with no chapter in it reads **Not estimated**. **Final delivery** reads **No date** until a due date is set. Two milestones may share a date. A **First N chapters recorded, edited and proofed** milestone counts the recording still to do as well as the editing and proofing of those chapters, and the opening credits too (hover the measure for what it counts), so it reads late while the credits are not recorded even when chapters 1 to N are finalized; open pickups do not hold it open (only **Whole book** and **Final delivery** wait for them). A **First N minutes** milestone counts a chapter it cuts for the share of that chapter's whole work left, which errs late. A milestone's estimate includes the work of every stage before its own (editing a chapter needs it recorded first), so **All edited** is never estimated before **All recorded**, nor **All proofed** before **All edited**. Because proofing a chapter needs it edited first, **All proofed** and **All edited and proofed** are estimated the same date.

![Schedule - milestone statuses: a done milestone, a custom one past its date (Past due), a custom one ahead and Final delivery with its estimate](../../images/ui/schedule-milestone-statuses.webp)
- at the right, a **done** toggle (a done milestone reads **Done** and is never estimated), a note button (hover it to read the note; with no note it offers to add one), **Edit** and **Remove**. Removing offers Undo; after a removal focus stays in the list (or goes to **Add milestone** when none is left), and after Undo it goes to the **Edit** button of the milestone that came back.

![Schedule - the Add milestone dialog: name, due date, what it measures, a note and Done](../../images/ui/schedule-milestone-dialog.webp)

**Add milestone**, at the top of the table, opens a dialog for the name, due date (a date field: type the parts or open its calendar), what it measures, a note
and Done (beside Cancel, on the button row). Ctrl+Enter (Cmd+Enter on a Mac) saves from any box, the note too, where Enter alone is a new line; Escape, the close button and **Cancel** close it. If you have typed a name, date, note or number, they ask first (**Keep editing** or **Discard**). A date after Dec 31, 2100 is refused. The first-N measures (chapters, finished minutes) take the number you type, a whole number from 1 to what the book has (the chapters it numbers, the credits left out, and at most 9,999), and save it as typed: a number outside that range, a decimal or an empty box is refused with the book's size, shown under the box, which is marked and takes the focus (a refused name or date takes the focus instead), and the arrow keys stop at the book's size; and a book of one chapter says **Write 1.** A new milestone starts at 6 chapters or 15 minutes, held to the book's size when the book is smaller; a number you typed is never replaced. The range follows the book as it is when you save, and a milestone whose number is now more than the book has still saves a changed note. One chapter reads **First chapter** and one minute **First finished minute**. The 15-minute checkpoint is offered only when the project's delivery profile asks for it. A book can have at most 100
milestones, a name is at most 200 characters and a note 2,000; when a save is refused the dialog says why and nothing changes.

## The due date

Set the date in the **Final delivery** row: it reads like the other dates until you point at it or Tab to it, then shows its box; type its parts or open the calendar. A whole, real date is saved as soon as it is written
or picked, and a screen reader hears the saved date and the verdict it gives ("Due date saved: Oct 10. Behind · done Oct 27, due Oct 10 · 9 days overdue."); a date still being typed, or a year before 1000, is not saved, and leaving the field puts the saved date back. A date after Dec 31, 2100 is refused with a message (a due date years away would stretch the chart's axis): the date stays in the box with a red border, nothing is saved, and leaving the field puts the saved date back. To clear the due date, empty the field and press Enter, and the page says **No
due date set**, and a screen reader hears **Due date cleared**. A due date in the plan that is not a real date (the file was edited by hand) is named in the header and treated as no
due date.

![Schedule before a due date is set: no verdict, and the Final delivery milestone with no date](../../images/ui/schedule-no-due-date.webp)

## Staying current

The page reads again when you switch back to the app (at most every 30 seconds) and every minute while it is open, so a change
made elsewhere, and the day turning over at midnight, show up without a reload. If a later read fails, the page keeps what it
had and says so: **Couldn't read the schedule again**, why, how long ago it was read, and **Retry**. Every change
starts from what the project holds at that moment: a change to a row that was edited somewhere else since you saw it is refused with a
message instead of overwriting it, and two quick presses on the same row are one change.

## What next

- [Production](production.md): the hours logged, the figures and what to work on next.
- [Settings: Project](settings.md#project): the schedule basis, standard pace or your own.
- [Booth](booth.md): record the chapters the plan needs.

---

[← Production](production.md) · [Index](README.md) · [Script →](script.md)
