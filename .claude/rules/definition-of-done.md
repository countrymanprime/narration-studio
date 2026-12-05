---
paths:
  - 'src/studio/ui/src/**'
  - 'src/studio/desktop/**'
  - 'src/studio/integrations/reaper/**'
---

# Definition of done

"Done" has meant a happy path in a default position. The owner has found these in minutes: a context menu opened beside the sidebar was drawn under it; a project created outside the starting folder did not find the DAW project inside it; after linking a project and setting up the launcher, the Booth's setup notice never cleared and Record stayed off with no error and no way forward. Green CI only proves the tests that exist. These seven rules say what has to exist.

Test everything, including what nobody expects: zero, negative, huge, empty, emoji and right-to-left text, a lizard asking for a beer, a pop tart in the floppy drive. If a state can happen, a test drives it or a reader can see why none does.

1. **Fix classes, not instances.** A bug the owner finds becomes a guard over its whole class.
   - **Overlays.** Every menu, popover, tooltip, dialog and slide-over is opened at each window edge and corner, beside the sidebar and the nav, over scrolled content, at narrow widths and while another overlay is open. Each must be the topmost element at its own points (`elementFromPoint`) and fully on screen. An overlay anchored to the shell's top bar (a hint, Jump to, History, the navigation drawer) is the same code path on every page, so it runs on three representative pages; `src/studio/ui/tests/visual/shellOverlayScope.test.ts` fails if a page can draw over it. Every other overlay runs on its own page.
   - **Paths.** Every feature that resolves a file runs one shared fixture set: a project outside the starting folder, nested, with spaces, with Unicode, very long, on a network path, in different case, with trailing dots or spaces, through a junction, read-only, missing.
2. **An independent narrator walkthrough comes before "done" and before merge.** A fresh agent is given the feature's purpose, never the diff. It drives the real app as a narrator would, tries to break it, and reports what it tried with screenshots. The coordinator does not merge without that report.
3. **A new control, page or integration writes its state matrix before the code.** A fix to an existing one checks the states its change touches and what else on screen shows the same thing. For each control in a matrix: empty, one, many, huge, loading, refused, failed, stale, long text, right-to-left and emoji text, rapid double-fire, reload mid-action, leave mid-action. For anything that talks to a DAW or other integration, also: the other side never answers, answers late, answers out of order, loses an event, repeats an event, has the wrong project open, has the wrong version, restarts mid-session. Each cell is tested, or marked "not tested" with a reason a reader can see.
4. **Say what was not tested.** A PR body has an "Exercised" and a "Not exercised" section. Anything unexercised is "unverified", never "done".
5. **A test is deleted only with a one-line statement of what behaviour changed.** A test that covers behaviour that still exists is ported, not dropped.
6. **A guide page a change touched serves its reader.** It passes the [review checklist](../skills/docs-style/references/review-checklist.md), and a newcomer page (Getting started, a tutorial) was followed step by step by a fresh agent in the real app, given only the page; each place it got stuck is fixed or listed under "Not exercised".
7. **A UX change gets a designer review and simulated users (owner rule).** The `ux-reviewer` agent (opus) gives its verdict, and 2 to 10 independent `narrator-walkthrough` runs (opus) report as simulated users, each given only the purpose, the pages and a different persona or setup (keyboard only, a 960x400 window, a first-time narrator, a screen-reader user), never the diff or the author's account. The PR body records the verdict and every run's findings under `## Reviews`, on the final head. The coordinator does not merge a UI PR without both.

## Talking to an integration

Every control that depends on a DAW, a sidecar, a download or a file someone else can change follows these:

- No state without an exit. The narrator can always see what is missing and what to do.
- A reading that has gone quiet is shown as "can't tell, last heard N s ago", never as a stale fact.
- A visible **Check again** forces a fresh read.
- A setup notice shows what it is waiting for and when it last checked.
- A failed host call is visible somewhere. `silent` and `exempt` rows in `src/studio/ui/src/interactionFeedback/` carry a reason a reader can judge.
- State that can change is re-read on focus, on a timer while a notice is up, and on the events that carry it.
