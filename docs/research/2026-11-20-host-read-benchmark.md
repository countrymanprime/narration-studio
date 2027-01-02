# Host reads and page loads on seeded books (2026-11-20)

**What it settles:** what each page's host reads cost, and how long the real app keeps reading after a launch or a page change, on books of 1, 17 and 40 hours and of 300 chapters that carry a narrator's work. It is the baseline for the performance work of [#3751](https://github.com/countrymanprime/narration-studio/issues/3751) ([its research page](performance-architecture-2026-11.md)), taken with the committed harness of [#3803](https://github.com/countrymanprime/narration-studio/issues/3803) on `main` at `270bbb7`, so each later change and the owner's own book can be measured the same way.

**Re-run on 2026-12-24** on `main` at `77213b0`: [the new numbers, the comparison and what to fix next](#re-run-on-2026-12-24-77213b0). The sections before it are as measured then.

**Method.** One cloud container: 4 vCPU Intel Xeon at 2.10 GHz, 15 GiB RAM, Linux 6.18, ext4, Go 1.27.3, WebKitGTK under Xvfb. Windows is the supported platform and is not in these numbers; see [Not measured](#not-measured).

- **Books.** `node scripts/dev/host-read-bench.mjs seed <folder> --size 1h|17h|40h|300`: 3, 44 and 103 chapters of 40 paragraphs (3,640 words a chapter) and 300 chapters of 6, each chapter linked to a track of 100 takes. Through the host's own code every chapter gets one complete recording check (a stand-in sidecar hears each word; the host's aligner scores it 100 % present), and the book gets a Story Bible, findings at about 40 per 1,000 words with 45 % decided, marks at about 15 per 1,000 words, a pickup in one chapter of eight and script prep. Two more 17 hour books: 10 of 44 chapters checked (`--checked 10`), and every chapter checked three times (`--checks 3`).
- **Host reads.** `node scripts/dev/host-read-bench.mjs reads <folder>`: each read binding called on a host that has read nothing, then again for a warm median (9 calls, 3 when the first took over a second), with no window and no DAW. Three processes for 1 h and 17 h, one for the others; the cells are medians over the processes.
- **Real app.** The built host under `scripts/dev/real-app/start-host.sh` with `NARRATION_DEBUG=1`, no DAW running, driven by `scripts/dev/real-app/page_times.py`: it reads the launch from the run log and presses each page's navigation button twice over. Three launches for 1 h and 17 h, two for 40 h and 300 chapters; one pass over the pages each. The operating system's file cache was warm for every launch, so each is the warm start.
- Units: KB and MB are 1,000 and 1,000,000 bytes.

## What the seeded books hold

| On disk | 1 h, 3 chapters | 17 h, 44 chapters | 40 h, 103 chapters | 300 chapters |
| --- | --- | --- | --- | --- |
| `manuscript.json` | 88 KB | 1.22 MB | 2.85 MB | 1.27 MB |
| `Book.rpp` (items) | 84 KB (300) | 1.21 MB (4,400) | 2.83 MB (10,300) | 8.25 MB (30,000) |
| Story Bible (entities, cues) | 56 KB (15, 30) | 724 KB (220, 440) | 1.68 MB (515, 1,030) | 756 KB (225, 450) |
| Findings files | 348 KB | 5.00 MB | 11.7 MB | 5.24 MB |
| Recording-check results | 2.45 MB (3 files) | 35.9 MB (44) | 84.1 MB (103) | 43.8 MB (300) |
| Analysis ledger | 172 KB (3) | 2.47 MB (44) | 5.78 MB (103) | 16.8 MB (300) |
| `marks.json` | 48 KB | 672 KB | 1.57 MB | 688 KB |

Checking every chapter three times triples the results (107.7 MB) and the ledger (7.40 MB) of the 17 hour book. Seeding takes 4 s, 70 s, 246 s and 403 s for the four sizes.

## Host reads

Milliseconds, first call on a host that has read nothing | warm median.

| Binding | 1 h | 17 h | 40 h | 300 chapters | Answer, 17 h / 40 h |
| --- | --- | --- | --- | --- | --- |
| `PickupsList` | 52 \| 18 | 1,124 \| 956 | 2,736 \| 2,410 | 3,852 \| 3,489 | 636.3 KB / 1.49 MB |
| `ManuscriptChapters` | 34 \| 9.5 | 712 \| 653 | 1,762 \| 1,514 | 2,378 \| 2,257 | 64.1 KB / 149.6 KB |
| `ProductionOverview` | 37 \| 9.2 | 670 \| 652 | 1,631 \| 1,568 | 2,458 \| 2,444 | 15.3 KB / 34.2 KB |
| `ChapterSyncState` | 28 \| 4.3 | 349 \| 318 | 872 \| 755 | 1,538 \| 1,188 | 18.3 KB / 42.2 KB |
| `FindingsList({})` | 4.9 \| 3.6 | 70 \| 63 | 170 \| 139 | 68 \| 68 | 3.21 MB / 7.51 MB |
| `FindingsSummary` | 3.0 \| 2.0 | 41 \| 36 | 77 \| 86 | 42 \| 41 | 1.9 KB / 4.1 KB |
| `WorkspaceAlignment(c-0001)` | 21 \| 7.7 | 60 \| 19 | 126 \| 39 | 329 \| 87 | 619.4 KB / 619.4 KB |
| `StageRecommendations` | 3.3 \| 0.7 | 32 \| 8.6 | 113 \| 23 | 203 \| 58 | 6.3 KB / 14.6 KB |
| `ChapterTrackLinks` | 4.8 \| 0.7 | 33 \| 9.1 | 88 \| 30 | 304 \| 161 | 55.0 KB / 128.2 KB |
| `TracksLive` | 1.8 \| 0.7 | 31 \| 10 | 80 \| 26 | 221 \| 84 | 1.61 MB / 3.76 MB |
| `VoiceTracksGet` | 0.0 \| 0.0 | 0.0 \| 0.0 | 0.0 \| 0.0 | 0.0 \| 0.0 | 0.1 KB / 0.1 KB |
| `GuideEntities` | 0.6 \| 0.6 | 8.8 \| 7.6 | 21 \| 19 | 11 \| 8.4 | 295.7 KB / 695.1 KB |
| `GuideDialogueCues` | 0.7 \| 0.6 | 7.7 \| 8.0 | 26 \| 19 | 8.4 \| 8.2 | 251.6 KB / 589.0 KB |
| `MarksList` | 1.1 \| 0.6 | 16 \| 12 | 54 \| 44 | 20 \| 13 | 542.7 KB / 1.27 MB |
| `Bootstrap` | 0.5 \| 0.4 | 5.3 \| 4.7 | 14 \| 12 | 5.3 \| 5.7 | 1.2 KB / 1.2 KB |
| `ManuscriptParagraphs(c-0001)` | 0.5 \| 0.1 | 6.5 \| 0.1 | 14 \| 0.1 | 5.5 \| 0.0 | 27.1 KB / 27.1 KB |
| `SystemSettingsForScope(project)` | 6.0 \| 4.0 | 5.6 \| 5.7 | 4.0 \| 4.1 | 4.0 \| 4.0 | 18.7 KB / 18.7 KB |

- The four reads every page waits for (`PickupsList`, `ManuscriptChapters`, `ProductionOverview`, `ChapterSyncState`) cost the same warm as cold: what they compute is not kept between calls.
- At `710bd32`, before the ledger kept its decoded records ([#3759](https://github.com/countrymanprime/narration-studio/pull/3759)), the research for #3751 timed `ManuscriptChapters` at 3.6 s for 17 h, 16.4 s for 40 h and 111 s for 300 chapters. It is 0.71 s, 1.76 s and 2.38 s here.
- After every read the host holds 1.9 to 2.6 MB (1 h), 9.1 to 9.9 MB (17 h), 18.8 MB (40 h) and 38.5 MB (300 chapters) more than a host that has read nothing.
- `TracksLive` answers with every item of the saved project: 1.61 MB at 17 h and 3.76 MB at 40 h, the largest answer after the findings list.

### The work behind the slow reads

Files decoded (first call / warm), record folders listed, and allocations of the first call. These are the kinds of count `TestTheSlowReadsStayInsideTheirBudgetsOnA44ChapterBook` caps in CI, on a 44-chapter book with short chapters (its caps are the lower counts of `f88e387`, [below](#the-same-reads-after-the-first-changes)); they follow the chapters and their checks, so that test sees the 17 hour column's decodes and listings.

| Binding | 17 h | 17 h, 10 of 44 checked | 17 h, checked three times | 40 h | 300 chapters |
| --- | --- | --- | --- | --- | --- |
| `PickupsList` | 528 / 481, 268, 3.26 M | 256 / 243, 132, 1.20 M | 616 / 481, 268, 3.44 M | 1177 / 1071, 622, 8.01 M | 3344 / 3041, 1804, 13.20 M |
| `ManuscriptChapters` | 341 / 298, 178, 2.23 M | 103 / 94, 42, 0.74 M | 429 / 298, 178, 2.36 M | 754 / 652, 414, 5.41 M | 2133 / 1834, 1202, 9.23 M |
| `ProductionOverview` | 391 / 348, 178, 2.26 M | 153 / 144, 42, 0.78 M | 479 / 348, 178, 2.40 M | 863 / 761, 414, 5.49 M | 2439 / 2140, 1202, 9.48 M |
| `ChapterSyncState` | 199 / 155, 88, 1.21 M | 131 / 121, 88, 0.61 M | 287 / 155, 88, 1.29 M | 435 / 332, 206, 2.92 M | 1223 / 923, 600, 5.24 M |
| `FindingsSummary` | 44 / 44, 2, 0.12 M | 44 / 44, 2, 0.12 M | 44 / 44, 2, 0.12 M | 103 / 103, 2, 0.29 M | 300 / 300, 2, 0.14 M |

- One chapter-list read of a 44-chapter book decodes 298 files and lists 178 folders once the ledger is in memory: about 7 decodes and 4 listings a checked chapter.
- A book checked in part pays for its checked chapters: 10 of 44 costs between a quarter and two fifths of the full book's time.
- Earlier checks of a chapter cost a decode each on the first read (88 more for 88 more records) and nothing after it; the time of the four reads is within 20 % of the book checked once, with one process a book.

| Binding | 17 h, every chapter checked | 10 of 44 checked | Checked three times |
| --- | --- | --- | --- |
| `PickupsList` | 1,124 \| 956 | 332 \| 302 | 1,181 \| 1,084 |
| `ManuscriptChapters` | 712 \| 653 | 221 \| 177 | 818 \| 688 |
| `ProductionOverview` | 670 \| 652 | 216 \| 180 | 792 \| 682 |
| `ChapterSyncState` | 349 \| 318 | 128 \| 102 | 384 \| 370 |
| `FindingsSummary` | 41 \| 36 | 36 \| 35 | 38 \| 33 |

### The same reads after the first changes

`main` moved to `f88e387` while this was measured: [#3762](https://github.com/countrymanprime/narration-studio/pull/3762) answers every chapter of a read from one listing of the ledger, [#3796](https://github.com/countrymanprime/narration-studio/pull/3796) decodes the chapter-track map only when its bytes change and [#3777](https://github.com/countrymanprime/narration-studio/pull/3777) decodes only the Story Bible list a read answers. One process a book, milliseconds, first call | warm, at `270bbb7` → at `f88e387`.

| Binding | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- |
| `PickupsList` | 1,124 \| 956 → 744 \| 645 | 2,736 \| 2,410 → 1,794 \| 1,559 | 3,852 \| 3,489 → 1,870 \| 1,446 |
| `ManuscriptChapters` | 712 \| 653 → 335 \| 321 | 1,762 \| 1,514 → 897 \| 824 | 2,378 \| 2,257 → 968 \| 774 |
| `ProductionOverview` | 670 \| 652 → 360 \| 353 | 1,631 \| 1,568 → 874 \| 790 | 2,458 \| 2,444 → 1,053 \| 800 |
| `ChapterSyncState` | 349 \| 318 → 340 \| 308 | 872 \| 755 → 839 \| 749 | 1,538 \| 1,188 → 937 \| 661 |

At 17 h a warm chapter-list read went from 298 decodes and 178 listings to 152 and 1, and the allocations of a first call from 2.23 to 1.22 million. The budget test's rows are the `f88e387` counts. The real-app tables below are from `270bbb7`.

### The saved project's parse by content hash ([#3897](https://github.com/countrymanprime/narration-studio/pull/3897))

`main` at `0c831c2` against the head of #3897, `4ad2987`, on the seeded books, three processes each, warm median of 9 calls, milliseconds, median over the processes. The rule reads and hashes the saved project on each read, so its cost follows the project's size (`Book.rpp`: 84 KB, 1.21 MB, 2.83 MB and 8.25 MB for the 3, 44, 103 and 300 chapter books above; the 200 chapter book has 20 paragraphs a chapter).

| Binding | 3 chapters | 44 | 103 | 200 | 300 |
| --- | --- | --- | --- | --- | --- |
| `ChapterTrackLinks` | 1.0 → 1.2 | 15.8 → 16.3 | 38.3 → 51.7 | 134.2 → 108.1 | 205.0 → 215.0 |
| `TracksLive` | 0.9 → 1.1 | 13.3 → 15.6 | 23.7 → 32.3 | 52.8 → 61.6 | 86.6 → 95.3 |

The rule adds about 1 to 3 ms at 3 and 44 chapters, 8 to 13 ms at 103 and up to 9 ms at 300 (8 MB of project); the 200 chapter book reads faster with it, which is the spread of three processes. The four chapter-list reads do not read the project file: `ManuscriptChapters` 346 → 322 ms, `ChapterSyncState` 319 → 313 ms and `PickupsList` 365 → 380 ms at 300 chapters, within the spread of the processes.

### The saved project's cache at every size, and the two checks that no longer read it ([#3287](https://github.com/countrymanprime/narration-studio/issues/3287))

`main` at `77213b0`, `reads` on the four seeded books, warm median in milliseconds: three processes a book for 1 h and 17 h (the median of the three), one for 40 h and 300 chapters. "Cache off" is the same commit with the cache lookup disabled by a local edit, so every ask reads, hashes and parses the `.rpp`.

| Binding, cache off → on | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| `ChapterTrackLinks` | 1.6 → 0.7 | 27.3 → 11.1 | 65.6 → 33.0 | 259.9 → 159.0 |
| `TracksLive` | 1.5 → 0.6 | 24.9 → 9.5 | 58.1 → 21.2 | 185.0 → 78.3 |
| `PickupsList` | 8.4 → 6.3 | 114.2 → 76.1 | 259.6 → 177.9 | 475.3 → 277.8 |
| `ManuscriptChapters` | 6.8 → 4.6 | 88.9 → 52.3 | 191.5 → 121.1 | 449.7 → 246.3 |
| `ProductionOverview` | 8.9 → 5.4 | 111.3 → 63.5 | 250.8 → 143.5 | 646.4 → 312.2 |
| `ChapterSyncState` | 4.5 → 3.5 | 53.9 → 37.0 | 116.7 → 84.1 | 349.5 → 230.8 |

The four chapter-list reads use the parse at this commit (the #3897 section above found that they did not read the project file then).

The edits' chapter-folder check and the record press's not-voice check then stopped reading the file while the DAW answers with its track list. No read binding calls either, and the same `reads` run on that change is within the spread of `main`. A throwaway test (not committed) timed the two calls alone on the same books, the first chapter made a folder of two voices, with a stand-in track list that answers at once, median of 9:

| Call, `main` → the change | 1 h (84 KB `.rpp`) | 17 h (1.2 MB) | 40 h (2.9 MB) | 300 chapters (8.4 MB) |
| --- | --- | --- | --- | --- |
| Folder check (ripple, stack, unstack, replace) | 0.56 → 0.17 | 7.4 → 2.0 | 18.3 → 4.6 | 43.0 → 2.7 |
| Not-voice check (record press, with a track marked) | 0.36 → 0.02 | 5.5 → 0.02 | 13.4 → 0.03 | 38.4 → 0.05 |

Saved-project reads per call: 1 → 0 at every size. Not measured: a real REAPER's track-list round trip (both versions make one request) and Windows.

### The retention pass ([#3958](https://github.com/countrymanprime/narration-studio/pull/3958))

`node scripts/dev/host-read-bench.mjs retention <book>` runs the ledger retention pass twice over a copy of a seeded book, on a host whose ledger store has decoded nothing, then times three reads on a host before the pass and a new one after it. A book checked once holds nothing to remove (the pass is then its cost to find that out). The `x3` books were seeded with `--checks 3`: each chapter holds three complete checks, so two are superseded. Two runs each; the pass in milliseconds, files and MB are the ledger, results and summaries together.

| Book | First pass, ms (two runs) | Files | MB | Records removed | Second pass, ms |
| --- | --- | --- | --- | --- | --- |
| 3 chapters | 1, 1 | 9 → 9 | 2.67 → 2.67 | 0 | 0, 0 |
| 44 chapters | 13, 15 | 132 → 132 | 39.22 → 39.22 | 0 | 5, 4 |
| 44 chapters, checked three times | 49, 60 | 396 → 132 | 117.66 → 39.22 | 88 | 3, 4 |
| 103 chapters | 41, 32 | 309 → 309 | 91.81 → 91.81 | 0 | 8, 10 |
| 200 chapters of 20 paragraphs | 75, 74 | 600 → 600 | 97.11 → 97.11 | 0 | 17, 17 |
| 300 chapters | 90, 102 | 900 → 900 | 60.80 → 60.80 | 0 | 25, 29 |
| 300 chapters, checked three times | 357, 517 | 2,700 → 900 | 182.40 → 60.80 | 600 | 24, 29 |

On the two books checked three times, the first call of three reads that walk the ledger, before the pass → after it (median of two runs, ms): 44 chapters `ManuscriptChapters` 161 → 109, `ProductionOverview` 112 → 81, `ChapterSyncState` 54 → 59; 300 chapters `ManuscriptChapters` 978 → 682, `ProductionOverview` 561 → 422, `ChapterSyncState` 439 → 311. On the books checked once there is nothing to remove and the reads do not change (differences within the spread of the runs).

### The cache pass (#3816)

`node scripts/dev/host-read-bench.mjs retention <book> --cache-entries N` fills the copy's analysis cache with N entries of each of the six kinds of the retention table (8 KB blobs; a third last used 400 days ago, the others 0 to 39 hours ago, about the same mix for every kind, assigned by position in the folder) and runs the cache step twice. The seeded books' cache holds one entry, so the entries are synthetic: the pass time follows the number of files (it reads the start of each envelope, never the blob), not their size. Two runs each, on the 44 chapter book; milliseconds; files and MB are the whole cache folder.

| Entries of each kind | First pass, ms | Files | MB | Removed | Second pass, ms |
| --- | --- | --- | --- | --- | --- |
| 10 | 2, 3 | 61 → 45 | 0.91 → 0.73 | 16 | 0, 0 |
| 100 | 17, 19 | 601 → 479 | 6.86 → 5.51 | 122 | 3, 4 |
| 1,000 | 319, 271 | 6,001 → 4,478 | 66.39 → 49.60 | 1,523 | 54, 49 |
| 10,000 | 5,079, 5,737 | 60,001 → 28,290 | 661.68 → 312.07 | 31,711 | 274, 288 |

Measured at `4c362abbb`, the head of PR #3986 after its review fixes (the first version, before the per-entry handle check and the time check before each removal, took 1 to 2, 23 to 35, 202 to 281 and 4,455 to 4,761 ms at the same sizes).

What goes at 10,000 is mostly the size caps (80 MB of blobs of each kind against caps of 8 and 64 MB) and the entries past 24 hours and 7 days. A real cache holds far fewer, larger entries (a peaks entry is about 0.9 MB an hour of audio, a take evidence entry about 0.45 KB), so the first pass of a real project is the 100 to 1,000 row at most. The pass asks to stop every 256 entries while it reads and before each removal, so a check starting waits for at most 256 header reads (not timed on their own).

### The previews, the Transcript Compare files and the shared prune helper (#3816)

`node scripts/dev/host-read-bench.mjs retention <book> --files N` adds N TTS previews (64 KB each, none used in the last ten minutes) and N Transcript Compare runs (a diff of 4 KB and two text files of 4 KB, run i being 25+i hours old: past the day a run is left alone) to the copy and runs the two folder steps twice each. The previews are held to 64 MB (1,024 files of 64 KB), the runs to the newest 20 and 7 days. Two runs each, 44 chapter book, milliseconds; files and MB are the whole folder.

| N | Previews: first pass, ms | Files | MB | Removed | Compare runs: first pass, ms | Files | MB | Removed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 0, 0 | 10 → 10 | 0.66 → 0.66 | 0 | 0, 0 | 30 → 30 | 0.12 → 0.12 | 0 |
| 100 | 0, 1 | 100 → 100 | 6.55 → 6.55 | 0 | 6, 9 | 300 → 60 | 1.23 → 0.25 | 240 |
| 1,000 | 3, 6 | 1,000 → 1,000 | 65.54 → 65.54 | 0 | 63, 62 | 3,000 → 60 | 12.29 → 0.25 | 2,940 |
| 10,000 | 299, 279 | 10,000 → 1,024 | 655.36 → 67.11 | 8,976 | 735, 720 | 30,000 → 60 | 122.88 → 0.25 | 29,940 |

The second pass takes 0 to 5 ms for the previews and 0 to 1 ms for the runs at every size. Under 20 runs and under 64 MiB (67.11 MB; the table's MB are decimal) nothing is removed (the 10, 100 and 1,000 preview rows: 1,000 previews of 64 KB are 65.54 MB, 1,024 fit the cap). A real project holds a few dozen previews and as many runs as the narrator has compared: the 10 and 100 rows.

`runlog.Begin` prunes `logs/runs` as every run starts, and now does it with the same helper (`persist.PruneFolder`) in place of its own loop. Cost of one `Begin` with N files in `logs/runs`, `main` against this change, 5 runs of 200 calls each (a folder held at its 20-file cap, the steady state), and the first `Begin` over N stale files (5 runs of one call each); every file is past the hour a written file is left alone, so both versions prune to 20; microseconds and milliseconds:

| Folder | `main` | This change |
| --- | --- | --- |
| 20 files, steady state, µs | 31 to 48 | 43 to 51 |
| 200 stale files, first `Begin`, ms | 1.0 to 1.7 | 2.0 to 2.7 |
| 2,000 stale files, first `Begin`, ms | 10.3 to 16.6 | 25.7 to 35.0 |

The helper costs about 5 to 12 µs more per run start at the cap, and about twice the old loop for the one-time prune of a folder far over it (it removes through an `os.Root`, with a look at each file before it goes). The benchmark is committed: `go -C src/studio/desktop test ./internal/runlog -run xxx -bench BenchmarkBegin -benchtime=200x -count=5` (`-benchtime=1x` for the first `Begin`). After that prune the folder is held at 20 files (a file written in the last hour is never removed, so a burst of more than 20 runs within an hour keeps them until the hour has passed), so the one-time cost is paid on the first run after the upgrade.

### The Editing checks (#3273, #3361)

`node scripts/dev/host-read-bench.mjs editing <book> [--scan N]` moves the first N chapters of a copy to the editing stage and times their Editing checks, a repeat check of the first one and `StageRecommendations`, the read that runs the editing signals (`reads` on a seeded book never reaches them). Seed with `--checked 0` and either `--take-files 1` (each take its own recording) or `--audio 9` (a chapter's takes share one). 100 takes a chapter, one run each, warm page cache, milliseconds, before → after. Before is `main` at `77213b0` with the benchmark added; after is `207e3e2` (#4341, #4346 and #4347). One later commit changes what is measured: `727982f` (#4346) makes a check read a recording shared by its items once, which takes the repeat check with one recording per chapter from 26 to 13 ms at 3 chapters and from 129 to 112 ms at 44; the other rows were not re-run for it.

The 3 and 44 chapter books, with every checked chapter in the editing stage:

| What | Chapters checked (ledger records) | A file per take | One recording per chapter |
| --- | --- | --- | --- |
| Repeat check of one chapter | 3 (900) | 568 → 29 | 558 → 26 |
| | 10 of 44 (3,000) | 1,894 → 53 | 1,822 → 48 |
| | 44 (13,200) | 9,129 → 135 | 9,214 → 129 |
| First checks of all of them | 3 | 2,474 → 2,038 | 3,432 → 3,232 |
| | 10 of 44 | 14,700 → 6,563 | 18,095 → 9,800 |
| | 44 | 228,715 → 28,111 | 247,324 → 40,432 |
| `StageRecommendations`, warm | 3 | 155 → 87 | 142 → 44 |
| | 10 of 44 | 817 → 579 | 778 → 425 |
| | 44 | 3,491 → 2,441 | 3,236 → 1,857 |

The 40 hour (103 chapter) and 300 chapter books, with 10 chapters in the editing stage (3,000 records). Checking every chapter of these was not run: before the change its time grows with the chapters times the records.

| What | Book | A file per take | One recording per chapter |
| --- | --- | --- | --- |
| Repeat check of one chapter | 103 chapters | 1,814 → 60 | 1,909 → 59 |
| | 300 chapters | 1,939 → 97 | 1,877 → 89 |
| First checks of the 10 | 103 chapters | 14,727 → 6,534 | 19,024 → 9,797 |
| | 300 chapters | 15,595 → 6,928 | 19,672 → 9,743 |
| `StageRecommendations`, warm | 103 chapters | 1,230 → 949 | 1,178 → 835 |
| | 300 chapters | 908 → 652 | 834 → 509 |

`reads` on checked 3 and 44 chapter books, warm median, `main` → the change:

| Binding | 3 chapters | 44 chapters |
| --- | --- | --- |
| `ManuscriptChapters` | 4.5 → 4.5 | 49.9 → 51.6 |
| `ChapterSyncState` | 3.5 → 3.5 | 35.5 → 36.2 |
| `WorkspacePeaks(c-0001)` | 3.9 → 3.8 | 25.9 → 26.7 |
| `StageRecommendations` | 0.8 → 0.8 | 9.7 → 10.0 |

- A check still reads and hashes every ledger record once (about 8.5 µs a record, worked out from the repeat-check rows), and a pass still samples every source file it asks about once (about 0.12 ms a file): the content rule of #3863 accepts no unchanged size and modification time in their place.
- Not measured: Windows, where opening thousands of small files costs more.

## The real app

Seconds after the launch command, per launch.

| Book | First answer | Chapter list first answers | Pickup list first answers | Last answer of the first reads |
| --- | --- | --- | --- | --- |
| 1 h | 1.1 to 1.3 | 1.4 to 1.7 | 1.5 to 2.0 | 6.3 to 6.5 |
| 17 h | 1.0 to 1.1 | 3.4 to 3.7 | 3.9 to 4.3 | 6.3 |
| 40 h | 1.0 to 1.1 | 7.2 to 7.5 | 8.4 to 9.0 | 11.4 to 11.7 |
| 300 chapters | 1.1 | 13.6 to 13.9 | 15.4 to 16.1 | 23.4 to 26.9 |

- At launch the page asks for the chapter list three times, the Production overview and the pickup list twice each and the chapter sync state twice, at the same moment. At 17 h each chapter-list call takes 2.5 to 2.9 s against 0.7 s alone.
- At 1 h and 17 h the last answer at 6.3 s belongs to a second set of reads (`TracksLive`, `ChapterTrackLinks`, `VoiceTracksGet`) that the page makes about 5 s after it opens.
- At `710bd32` the research for #3751 saw the chapter list at 13.6 to 14.6 s (17 h) and 59.7 s (40 h).

Seconds from pressing a page's navigation button to its last answer, with the calls made in brackets: first visit | second visit. The launch row is the same measure from the launch command.

| Page | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Launch, on Production | 6.5 (51) | 6.3 (49) | 11.7 (54) | 26.9 (73) |
| Production | 0.2 (32) \| 0.3 (32) | 5.2 (35) \| 5.2 (35) | n/r \| n/r | 17.5 (43) \| 20.6 (48) |
| Schedule | 0.2 (10) \| 0.1 (10) | 2.8 (10) \| 3.3 (10) | 7.3 (10) \| n/r | 12.5 (10) \| 14.1 (12) |
| Script | 0.4 (20) \| 0.3 (15) | 2.0 (20) \| 1.8 (15) | 4.9 (20) \| n/r | 8.1 (20) \| 6.0 (15) |
| Story Bible | 0.3 (20) \| 0.2 (20) | 1.8 (20) \| 1.8 (20) | 3.9 (20) \| n/r | 7.0 (20) \| 7.3 (20) |
| Booth | 20.4 (83) | 3.7 (41) | n/r | 27.8 (84) |
| Editing | 5.2 (77) \| 5.1 (75) | 12.7 (121) \| 12.1 (118) | 30.2 (189) \| n/r | 122.0 (406) \| 115.5 (401) |
| Proof | 6.6 (18) \| 6.9 (18) | 10.2 (18) \| 13.4 (18) | 59.0 (36) \| n/r | 26.2 (27) \| 21.5 (24) |
| Pickups | 7.3 (13) \| 7.2 (13) | 21.6 (16) \| 21.5 (13) | 291.3 (13) \| n/r | 27.6 (19) \| 29.4 (16) |
| Master & QC | 0.1 (9) \| 0.1 (9) | 1.8 (9) \| 2.2 (9) | n/r \| n/r | 7.3 (9) \| 5.9 (9) |
| Delivery | 0.1 (10) \| 0.1 (10) | 1.2 (10) \| 1.5 (10) | n/r \| n/r | 5.8 (10) \| 6.8 (10) |
| Settings | 0.2 (30) \| 0.2 (23) | 1.7 (23) \| 1.5 (23) | n/r \| n/r | 5.9 (23) \| 6.3 (30) |

The slowest call of each first visit, in seconds as the page waited for it:

| Page, first visit | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Production | `ManuscriptChapters` 0.16 | `PickupsList` 4.02 | n/r | `PickupsList` 17.44 |
| Schedule | `PickupsList` 0.13 | `PickupsList` 2.79 | `PickupsList` 7.28 | `PickupsList` 12.46 |
| Script | `PickupsList` 0.16 | `PickupsList` 2.01 | `PickupsList` 4.89 | `PickupsList` 7.86 |
| Story Bible | `PickupsList` 0.11 | `PickupsList` 1.65 | `PickupsList` 3.64 | `PickupsList` 6.36 |
| Booth | `Bootstrap` 0.17 | `PickupsList` 2.41 | n/r | `PickupsList` 8.67 |
| Editing | `WorkspacePeaks` 0.55 | `PickupsList` 2.51 | `PickupsList` 5.30 | `PickupsList` 7.62 |
| Proof | `PickupsList` 0.61 | `PickupsList` 9.20 | `PickupsList` 21.80 | `PickupsList` 16.18 |
| Pickups | `FindingsSummary` 0.27 | `PickupsList` 11.87 | `TracksLive` 139.53 | `PickupsList` 13.61 |
| Master & QC | `PickupsList` 0.07 | `PickupsList` 1.54 | n/r | `PickupsList` 6.76 |
| Delivery | `PickupsList` 0.07 | `PickupsList` 1.14 | n/r | `PickupsList` 5.60 |
| Settings | `PickupsList` 0.12 | `PickupsList` 1.68 | n/r | `PickupsList` 5.87 |

- From 17 h up the slowest call of every first visit but one (Pickups at 40 h) is the pickup list, which the shell reads on each page change. At 17 h it takes 1.1 to 4.0 s on most pages against about 1 s on the host alone, and 9 to 12 s on a first visit of Proof and Pickups (12 to 16 s on the second), where it is asked for several times while findings are read.
- A second visit costs what the first did: nothing a page reads is kept.
- Proof, Pickups and the Booth make reads on timers and after delays, so their last answer at 1 h (6 to 20 s) is not load time; compare a page across sizes, not with another page.
- **40 h.** After the first visit of Pickups the app did not go quiet within the 15 minute limit: its last answer came at 291 s, one `TracksLive` answer took 140 s, and the window then stopped answering the accessibility bus, so the rows after it are "n/r" (not reached). The pickup list at that size is 1.49 MB.
- Editing at 300 chapters makes 406 calls over 122 s.

## The pages on the mock

`node scripts/dev/page-bench.mjs --hours 1,17,40 --runs 5` on the production mock build, where the host answers from memory. Milliseconds to the page's first change / until it is usable, cold (a new browser context on the page's address) | warm (a press on the navigation from another page). The warm Settings cell is filled: the script looked for Settings inside the navigation landmark, where it is not, and printed `NaN`.

| Page | 1 h | 17 h | 40 h |
| --- | --- | --- | --- |
| Production | 431 / 540 \| 52 / 120 | 523 / 730 \| 65 / 246 | 438 / 691 \| 0 / 408 |
| Schedule | 347 / 400 \| 44 / 73 | 478 / 590 \| 46 / 90 | 449 / 516 \| 39 / 73 |
| Script | 347 / 499 \| 50 / 221 | 435 / 770 \| 266 / 268 | 391 / 822 \| 45 / 395 |
| Story Bible | 499 / 615 \| 70 / 131 | 419 / 507 \| 69 / 138 | 408 / 553 \| 51 / 117 |
| Booth | 410 / 924 \| 297 / 488 | 403 / 852 \| 45 / 457 | 439 / 963 \| 40 / 481 |
| Editing | 462 / 706 \| 47 / 241 | 483 / 698 \| 64 / 270 | 446 / 637 \| 59 / 253 |
| Proof | 433 / 602 \| 0 / 159 | 413 / 567 \| 51 / 154 | 457 / 615 \| 51 / 155 |
| Pickups | 475 / 557 \| 64 / 120 | 508 / 628 \| 63 / 109 | 401 / 479 \| 59 / 97 |
| Master & QC | 406 / 476 \| 84 / 118 | 422 / 497 \| 60 / 91 | 415 / 503 \| 69 / 118 |
| Delivery | 556 / 625 \| 0 / 115 | 395 / 448 \| 49 / 78 | 393 / 452 \| 46 / 81 |
| Settings | 480 / 640 \| 72 / 155 | 413 / 541 \| 87 / 152 | 466 / 584 \| 118 / 173 |

A first change of 0 in three warm cells means the script saw no change of the page after its measurement began in most of the five runs; it prints 0 for that. A page's own cost stays under one second at every size; what a narrator waits for on a real book is the host reads above.

### Readers moved onto the shared chapter list (#3658)

Host calls and answer size (calls / KB, `--runs 3`) of the Production page before and after its pipeline cells took the chapter list from the store instead of reading it again. Books of 1, 5, 17 and 40 hours (3, 13, 44 and 103 chapters).

| Production | 1 h | 5 h | 17 h | 40 h |
| --- | --- | --- | --- | --- |
| Cold, before | 53 / 122 | 53 / 167 | 53 / 262 | 53 / 440 |
| Cold, after | 52 / 121 | 52 / 163 | 52 / 253 | 52 / 422 |
| Warm, before | 35 / 64 | 35 / 100 | 35 / 176 | 35 / 321 |
| Warm, after | 34 / 63 | 34 / 96 | 34 / 168 | 34 / 303 |

The saved call is one `ManuscriptChapters` read, whose warm cost on the real host is in the [host read table](#host-reads): 9.5 ms at 1 h, 653 ms at 17 h, 1,514 ms at 40 h and 2,257 ms at 300 chapters. The mock answers from memory, so its milliseconds say nothing about that; the calls and KB do.

Booth and Editing then took the same list (the Editor, the Booth and the Production pipeline through `useReadChapters`; #3994 and #3934 revived on the project record of #3998). Calls / KB on the same rig, built from `main` at 00a3bfc and from the branch, `--runs 5`, run one after the other (the first three-run table had both builds running at once). Nodes are 3,983 (Booth) and 4,098 (Editing) before and after.

| Booth | 1 h | 5 h | 17 h | 40 h |
| --- | --- | --- | --- | --- |
| Cold, before | 63 / 145 | 63 / 155 | 63 / 178 | 64 / 221 |
| Cold, after | 63 / 145 | 63 / 155 | 63 / 178 | 64 / 221 |
| Warm, before | 52 / 107 | 53 / 112 | 53 / 122 | 53 / 140 |
| Warm, after | 52 / 106 | 52 / 109 | 51 / 113 | 51 / 123 |

| Editing | 1 h | 5 h | 17 h | 40 h |
| --- | --- | --- | --- | --- |
| Cold, before | 56 / 260 | 56 / 271 | 56 / 293 | 56 / 337 |
| Cold, after | 56 / 260 | 56 / 271 | 56 / 293 | 56 / 337 |
| Warm, before | 41 / 212 | 41 / 217 | 42 / 342 | 42 / 360 |
| Warm, after | 40 / 211 | 41 / 328 | 41 / 333 | 41 / 342 |

A cold start reads the list once either way. A warm visit makes one fewer call at 17 and 40 h (Booth 53 to 51, Editing 42 to 41). The Editing warm KB cells jump between about 217 and 330 in both builds: a store refresh of the list (an event or a focus, 100 to 150 KB at 17 to 40 h) lands inside the quiet window in some runs and not in others, so the KB of those cells says nothing about the change. The Production pipeline already read the store (#3910); its calls are unchanged (34 warm at every size), and what changed is that its own copy of the read (the generation and refresh-key bookkeeping around `ensure`/`load`) is one call of the shared hook. The goal of these moves is one list for every page, not the call count; the count is reported so a regression would show.
Production's rows, header, pace and Next up then took their chapters from the shared list too (#4058; the host's overview supplies only the per-chapter numbers), and the target popover took its chapters from it. Calls / KB for 1, 5, 17 and 40 h, `--runs 5`, current `main` against this head, run one after the other:

| Production | Calls | KB at 1, 5, 17, 40 h |
| --- | --- | --- |
| Cold, `main` | 52 | 122, 164, 254, 423 |
| Cold, this head | 52 | 122, 164, 254, 423 |
| Warm, `main` | 34 | 63, 96, 168, 303 |
| Warm, this head | 34 | 63, 96, 168, 303 |

Nodes are unchanged, and the call sets of a cold start are the same names and counts in both builds (`?mockCallLog=1`, 17 h). A first version of the change read the list once more on a cold start (53 calls, 441 KB at 40 h): the page's reader started the read before App's `load` of the same list, and `load` does not join a read in flight. App now asks for the list with `ensure`, which joins it. This was done for consistency, not speed: the page has one source of chapter names, order and statuses, so a rename or a failed list read shows on Production as on every other page.

The other readers then moved (Script, Story Bible, Proof, Pickups, Master & QC, Settings, with the rail's Master & QC badge, the Companion and the dialogs). Calls / KB, `--runs 5`, `main` at 00a3bfc against the head of that change, one build after the other; 1, 5, 17 and 40 hours. Nodes are unchanged on every page.

| Page | Cold, before | Cold, after | Warm, before | Warm, after |
| --- | --- | --- | --- | --- |
| Script | 36 / 173, 183, 207, 253 | 35 / 171, 180, 199, 235 | 22 / 124, 130, 141, 162 | 21 / 123, 126, 132, 144 |
| Story Bible | 35 / 90, 100, 123, 166 | 34 / 88, 96, 114, 148 | 21 / 41, 46, 56, 74 | 19 / 39, 39, 39, 39 |
| Proof | 41 / 129, 140, 163, 206 | 40 / 129, 137, 155, 189 | 23 / 77, 82, 92, 110 | 21 / 75, 75, 75, 75 |
| Pickups | 30 / 76, 87, 109, 153 | 29 / 75, 83, 101, 135 | 12 / 22, 27, 36, 55 | 10 / 19, 19, 19, 19 |
| Master & QC | 29 / 89, 100, 123, 166 | 28 / 88, 96, 114, 148 | 15 / 41, 46, 56, 74 | 13 / 39, 39, 39, 39 |
| Settings | 47 / 104, 118, 152, 217 | 47 / 104, 118, 152, 217 | 33 / 56, 64, 86, 126 | 32 / 55, 61, 77, 108 |

(Calls are the same at every size; the four KB figures are 1, 5, 17 and 40 h.) A cold start makes one call fewer on five pages and a warm visit one or two fewer: the pages no longer read the list the store already holds, so after the first read their warm KB no longer grows with the book (Pickups 55 KB at 40 h before, 19 after; Proof 110 to 75). Settings' cold start is unchanged (47 calls); why was not traced. The real-host cost of each saved read is the `ManuscriptChapters` row of the [host read table](#host-reads) (653 ms at 17 h, 1,514 ms at 40 h).

## The track list: a 5 s poll against REAPER's change event

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 1. Before it, every page that shows the project's tracks (`useLiveTracks`, behind the engine panel, Link chapters, Editing, Proof, Pickups and the Booth's voices) read `TracksLive`, `ChapterTrackLinks` and `VoiceTracksGet` every 5 s while the window was visible. With a revision from REAPER's heartbeat it reads on `daw_tracks_changed`, on focus and on Refresh, and every 30 s for a save in REAPER, which sends no event. Same rig and method as [above](#host-reads): `host-read-bench.mjs seed` then `reads --runs 3` (three processes, medians), here with `--tracks N` for the extra empty tracks. The three reads' warm medians are one tick; the poll is 12 ticks a minute, the event idle 2 (the 30 s read), a change 1.

| Book | One tick, warm, ms (`TracksLive` + `ChapterTrackLinks` + `VoiceTracksGet`) | Answers in one tick | Poll, per minute | Event, idle, per minute | Event, per change |
| --- | --- | --- | --- | --- | --- |
| 3 chapters, 3 tracks | 1.9 (0.9 + 1.0 + 0.0) | 115 KB | 23 ms, 1.38 MB | 3.8 ms, 0.23 MB | 1.9 ms, 115 KB |
| 3 chapters, 203 tracks | 5.5 (1.1 + 4.4 + 0.0) | 199 KB | 66 ms, 2.39 MB | 11 ms, 0.40 MB | 5.5 ms, 199 KB |
| 3 chapters, 2,003 tracks | 62 (2.4 + 59.7 + 0.0) | 956 KB | 745 ms, 11.5 MB | 124 ms, 1.91 MB | 62 ms, 956 KB |
| 44 chapters (17 h) | 27 (12.5 + 14.9 + 0.0) | 1.69 MB | 329 ms, 20.3 MB | 55 ms, 3.38 MB | 27 ms, 1.69 MB |
| 300 chapters | 288 (91.7 + 196.1 + 0.0) | 11.6 MB | 3,454 ms, 139 MB | 576 ms, 23.1 MB | 288 ms, 11.6 MB |

- Idle, the page asks 6 times less than the poll did, at every size: the same tick, 2 a minute instead of 12. At 300 chapters that is 2.9 s of host work and 116 MB of answers a minute not done. The cold first tick is 11, 19, 101, 81 and 647 ms, for a page that opens.
- A change in REAPER costs one tick at the moment it happens, where the poll found it up to 5 s late and read every 5 s whether anything changed.
- The size that grows is `TracksLive` with the chapters (every item of the saved project: 1.6 MB at 44 chapters, 11.2 MB at 300) and `ChapterTrackLinks` with the tracks (0.52 MB and 60 ms at 2,003 tracks).
- With no revision (a script from before #3859, REAPER not answering, the saved file's tracks) the page still reads every 5 s, so those rows of the table are the poll's column.
- A host that heard nothing needs no work for the event itself: `pollDawTracksChanged` compares two strings on the existing 150 ms tick.

**Not measured here:** the live path through REAPER (the `tracks_read` round trip in a real REAPER, which these runs have no DAW for: `TracksLive` here is the saved file's answer); the webview's cost of receiving and decoding the answers; Windows; the axes of audio length and take count, which the tick's reads do not depend on beyond the items the saved project holds (the 17 h and 300 chapter books carry 4,400 and 30,000 items). The event's own latency in REAPER is in [the bridge performance note](reaper-bridge-performance.md) (0.05 s after an edit).

## The Booth's idle read: every 15 s against once a minute

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 2. While Record is ready and idle the record control read the DAW's capabilities, the link facts (`Bootstrap`), the project's play state and the chapter's track state (`ReadAloudReaperState`) every 15 s. When the shared track state follows REAPER's revision ([above](#the-track-list-a-5-s-poll-against-reapers-change-event)) another project or a track change arrives as `daw_tracks_changed`, which reads at once, and the timer is a 60 s backstop. A notice or a take keeps its 4 s timer; with no revision the idle timer stays 15 s. Same rig and method (`reads --runs 3`, medians, warm), three reads added to its list (`DawCapabilities`, `DawProjectState`, `ReadAloudReaperState(c-0001)`; `Bootstrap` was there). The rig has no DAW, so the three DAW reads answer that REAPER is not running: this is the host's work for a tick, not the round trip to a live REAPER.

| Book | One tick, warm, ms (`Bootstrap` + capabilities + play state + `ReadAloudReaperState`) | Before, per minute (4 ticks) | After, idle, per minute (1 tick) | Per change |
| --- | --- | --- | --- | --- |
| 3 chapters, 3 tracks | 1.6 (0.5 + 0.1 + 0.0 + 1.0) | 6.4 ms | 1.6 ms | 1.6 ms |
| 3 chapters, 2,003 tracks | 1.9 (0.5 + 0.1 + 0.0 + 1.3) | 7.6 ms | 1.9 ms | 1.9 ms |
| 44 chapters (17 h) | 16.6 (5.7 + 0.1 + 0.0 + 10.8) | 66 ms | 16.6 ms | 16.6 ms |
| 300 chapters | 66.6 (6.4 + 0.1 + 0.0 + 60.1) | 266 ms | 66.6 ms | 66.6 ms |

- Four times fewer ticks when idle at every size: 3 of 4 a minute not done, 200 ms a minute at 300 chapters. A tick's answers are 8.8 KB at every size, so the saving is the host's work and the bridge calls (four a tick), not bytes.
- `ReadAloudReaperState` is the cost that grows (60 ms at 300 chapters, with no DAW: it reads the chapter's link and the manuscript); with a live REAPER it also reads the track state through the bridge, which this rig cannot time.
- A track armed or disarmed in REAPER has no event that is known to carry it (the recorded runs say arming through the bridge leaves REAPER's change counter alone; a narrator's click on the arm button is not recorded: [recording and undo](reaper-recording-undo-2026-10-23.md), [arms and monitors](2026-11-16-booth-arms-and-monitors.md)), so the 60 s timer, focus and a press are how the Booth learns of it while idle; the script's `record_start` refuses a wrong arming whatever the page showed. A take started in the DAW is heard from the transport at once, as before.

## The REAPER start wait: one read a second against the host's event

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 3. After Start REAPER the dialog read `DawCapabilities` every second for up to 10 s until the bridge answered. The host already announces the picture (`daw_capabilities_changed`, from its own tick), so the dialog now listens from before the launcher runs, reads once when the launcher returns (a REAPER already open can answer during the launch, and an unchanged picture is not announced again), then waits for the event, reading once more at the 10 s deadline in case the event was lost. The cost of the read is the `DawCapabilities` row already on the rig ([above](#the-booths-idle-read-every-15-s-against-once-a-minute)): 0.1 ms warm at every book size (3, 44, 300 chapters, 2,003 tracks), 8.8 KB across the four reads of a tick, so the saving is a count, not a size.

| Case | Reads before | Reads after |
| --- | --- | --- |
| REAPER answers within 10 s | up to 10 (one every second until it answers) | 1 (after the launcher), then the event |
| REAPER never answers | 10 | 2 (after the launcher, at the deadline) |

Not measured: the time a live REAPER takes to answer, and a live bridge round trip (the rig has no DAW). The counts are arithmetic from the code, covered by `connection.test.tsx` (`hands each read to the page until it answers` asserts no read between events; `takes the answer of its one read at the end`; `hears the DAW answer while the launcher is still running`; Playwright `reaper-start-wait.spec.ts`).

## The Booth's follow on open: asked every 2 s against once

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 3. A Booth opened with no chapter in the address asks the DAW where the narrator is (`DawPlace`) and opens on that chapter. While the DAW had not answered it asked again every 2 s for 20 s (up to 10 asks); it now asks once and again when the DAW says it is reachable (its capabilities event, which the app's session also sends on a focus or a Check again), for the same 20 s, one ask at a time, and, only while a DAW that says it is reachable still refuses (REAPER loading its project: no event says it is ready), again after 2 s and then 10 s (a third retry is pulled in to just before the 20 s end, so at most 4 asks in all). Same rig and method (`reads --runs 3`, medians): `DawPlace` joins its list.

| Book | `DawPlace`, no DAW, first call \| warm | Answer | Asks while the DAW does not answer: before \| after |
| --- | --- | --- | --- |
| 3 chapters | 0.1 \| 0.0 ms | 147 bytes | 10 \| 1 |
| 44 chapters (17 h) | 0.1 \| 0.0 ms | 147 bytes | 10 \| 1 |
| 300 chapters | 0.1 \| 0.0 ms | 147 bytes | 10 \| 1 |

- With no DAW the host answers at once that it is not running, so the host's cost is the same at every size and too small to show here: the saving is the count of asks (9 fewer in the 20 s a DAW takes to connect), each of which is a request through the bridge to REAPER when one is running. A DAW that connects at second 7 is followed within a tick of its event, where the timer found it up to 2 s later.
- **Not measured:** the round trip to a live REAPER (what an ask costs there), which this rig cannot time.

## The Proof comparison's "may have changed" check: every 30 s against the edit event

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 3. While a comparison's results were shown, `CompareRun` asked the host for REAPER's edit counter (`ProjectStateCheck`) every 30 s and compared it with the count the comparison started from. The host already announces every change of that counter (`daw_project_edited`), so the results now ask once when they open, hear each edit from the event (compared at once with `ProjectStateChangedSince`, a pure comparison that reads nothing), and ask again only every 5 minutes as a backstop for a lost event. Same rig and method (`reads --runs 3`, medians, books of 3, 44 and 300 chapters), one row added (`ProjectStateCheck`). The rig has no DAW, so the row times the host's immediate refusal (no bridge): `0.0` ms warm at every size, a 32-byte answer, 0 files decoded. That is the host's work, not the round trip to a live REAPER, which this rig cannot time.

| Results shown for | Asks of REAPER before | After (once, then a backstop every 5 min) | Edits heard |
| --- | --- | --- | --- |
| 1 minute | 3 | 1 | each, at once, no read |
| 10 minutes | 21 | 3 | each, at once, no read |
| 1 hour | 121 | 13 | each, at once, no read |

- The saving is the count of asks (each a request through the bridge to REAPER while it runs): 9 in 10 fewer over an hour. The label also appears at the edit instead of up to 30 s later.
- **Not measured:** the round trip of a check to a live REAPER, the label's delay after a real edit, and a comparison left open for hours.

## Editing's heartbeat follow of the DAW's play: four reads a second against the transport event

[#3880](https://github.com/countrymanprime/narration-studio/issues/3880), slice 3. When the transport sync is not usable (the `transport_sync` capability is unavailable, for instance an older bridge script) but the heartbeat is, the Editing page lights the word REAPER is playing from a fallback, `useDawPlayPosition`, which read `DawProjectState` four times a second whenever the DAW was reachable and the page visible, played or not. The read answers from the host's heartbeat cache, which the host refreshes about every 1.5 s, so most of those reads returned the value the one before had. The host already pushes the same position: `daw_transport_changed` carries `position` (project seconds, as of the last heartbeat) while the DAW plays and is pushed again each time it moves, and the app's DAW session holds it. The fallback now follows that event and reads `DawProjectState` only every 30 s, as the backstop for an event that was lost. Same rig and method, one existing row (`DawProjectState`): `0.0` ms warm at every size (3, 44, 300 chapters; the rig has no DAW, so it times the host's immediate answer from its cache), so the saving is a count of calls from the page to the host.

| Editing page visible, DAW reachable | Reads a minute before | After |
| --- | --- | --- |
| DAW stopped | 240 | 2 |
| DAW playing | 240 | 2 (the position comes on the event, about every 1.5 s) |

- A hundred and twenty times fewer calls to the host, stopped or playing; the word is lit from the event as the heartbeat moves (every 1.5 s, the same steps the 4 Hz read saw).
- **Not measured:** the delay between a real play and its transport event in a running app, and what the page costs while REAPER plays for hours.

## The Editing waveform: time to the first peaks ([#4042](https://github.com/countrymanprime/narration-studio/issues/4042))

`node scripts/dev/host-read-bench.mjs seed <folder> --chapters 3 --audio 60` gives each chapter its own recording (48 kHz, mono, 24-bit, a sparse silent file, so the disk reads are not measured), and the `WorkspacePeaks(c-0001)` row of `reads` is the host's whole answer for the chapter. `BenchmarkWaveformTimeToFirst` (`internal/measure/benchmark_test.go`) times the same read below the binding, a first read of a recording against a revisit that finds the cache entry (peaks have a 64 MB cap and no maximum age, so time alone never drops them).

| Recording | First read, before | First read, after | Revisit |
| --- | --- | --- | --- |
| 10 min | 0.40 s | 0.20 s | 0.5 ms |
| 30 min | 1.07 s | 0.71 s | 2 ms |
| 60 min | 2.07 s | 1.40 s | 6 ms |

Through the binding on the seeded rig, after: 315 ms (10 min) and 1,466 ms (60 min) on the first call, 4 and 7.5 ms on the next. The seeded rig has one source file a chapter, so the parallel read of a chapter's several files is not on the committed rig. An independent break round timed a chapter of six recordings (240 minutes together) outside it: 2.3 to 2.5 s after, 6.0 to 8.4 s before.

- **Target (first change):** under 1 s for an hour of mono audio on a first read; **not met** by it alone: 1.4 s here; met by the segments change above. An independent re-run on a busier container of the same container size measured 3.75, 2.74 and 3.62 s before and 2.23, 2.57 and 2.45 s after for 60 min (about 25 to 30 % less), so the direction is firm and the absolute figure is not. A stereo hour took 3.8 s before the change.
- **What the change does:** decodes 16 and 24-bit samples in a loop of their own, reads a chapter's separate source files together, and lets a read that outlives the call's 30 s finish in the background and fill the cache, so the item says "still being read" and the next call has it (before, every call timed out the same way and showed nothing).
- **Not measured:** a real recording on a real disk, a stereo or multi-file chapter on the rig, the time from opening a chapter to a drawn waveform in the page, and the owner's own files.

### One recording split into segments ([#4042](https://github.com/countrymanprime/narration-studio/issues/4042), second change)

`measure.PeaksFile` reads a whole file of two minutes or more in segments of whole seconds, one per core up to four, each through its own slice of the file, and joins the peaks (`TestPeaksFileInSegmentsEqualsOneRead` pins that the result equals one read, at 8, 11.025 and 44.1 kHz, mono and stereo). A bucket never spans two seconds, so there is no seam.

| Recording | First read, one read, #4089 (`BenchmarkWaveformTimeToFirst` then) | First read, in segments, #4096 (measured with the runner then in `measure`; idle run) | Through the binding, in segments (one run, not comparable to the column before) |
| --- | --- | --- | --- |
| 10 min | 0.20 s | 0.12 s | 95 ms |
| 30 min | 0.71 s | 0.34 s | not run |
| 60 min | 1.40 s | 0.70 s | 486 ms |

The target (under 1 s for an hour of mono audio, first read) is **met on an idle 4-CPU container with a sparse mono file**: 0.60 to 0.70 s below the binding in an idle run. `internal/measure` holds no goroutine, so its own benchmark runs the segments one after the other (the one-read column); the concurrent runner is the host's (`runDecodes`), and its benchmark is in the host package (#4097): `BenchmarkWaveformSegmentedTimeToFirst` times `PeaksFile` alone (60 minutes: 0.54 to 0.60 s idle), while `BenchmarkWaveformTimeToFirst` times `CachedPeaksFile` with the cache write, one segment after another (1.36 to 1.50 s); the two are not the same work, and the table's figures are the ones #4089 and #4096 measured. Beside other work on the same container the same read took 0.9 to 1.2 s, and with one core it is the one-read time (about 1.1 s for 60 minutes): fewer cores, busy cores, stereo or a slow disk cost more, and the owner's host is not measured. The segments hold the host's shared decode slots (`sharedDecodeSlots`, one per core for the whole process), so they never add decodes beyond the cores. Not measured: stereo or 96 kHz at length on the rig, a real disk, two or more cores busy with other reads (each file may use up to four cores while the host's read slots bound the files).

## Editing's click to the DAW's play call: no wait on the watch lease

[#4043](https://github.com/countrymanprime/narration-studio/issues/4043), refs [#3880](https://github.com/countrymanprime/narration-studio/issues/3880). A click on a word and Play asked the DAW to play only once the page's watch lease had been answered (the lease is the page's first `dawTransportSync('watch')`), and, the first time, once the DAW's capabilities and the word table had been read; until then the press said "Checking whether the DAW can play this" and did nothing. The play now goes to the DAW in the same tick; a table or capabilities not yet read send the app's own audio in the same tick instead, with the reason (that case is shown by the tests, `a word table still being read does not stop the click ...`, not by the table below, which times only the DAW's `play` call).

Method (the existing sync harness, `transportSync.test.tsx`; no second rig): the mock DAW's `watch` answers after a set time, the narrator presses Play at 0 ms and again every 100 ms, and the time of the first `play` call that reaches the DAW is read off the test's fake clock, on `main` and on the change (a throwaway test, not committed; the guard for the new behaviour is `plays at once with the link and the word time held, whatever the watch lease says ...`).

| Watch answered after | First `play` call, before | After |
| --- | --- | --- |
| 0 ms | 100 ms (the first press was told to wait) | 0 ms |
| 150 ms | 200 ms | 0 ms |
| 1 s | 1,000 ms | 0 ms |
| 5 s | 5,000 ms | 0 ms |

- The "before" is the first press after the lease answered; with a lease that never answers there was no play call at all, one "checking" toast per press (read from the old test and code, not timed: there is no row for it).
- The chapter's size does not enter the path: the press resolves the word's project time from the word table the page holds (a map lookup) and the DAW's play call is the only host call. **Not measured at several chapter sizes:** the harness chapter is the three-paragraph fixture; the table the real page holds is the read table's `WorkspaceWordTimes`, not timed here.
- **Not measured:** the time from the DAW receiving `play` to sound (a defer cycle plus the audio device), the lease's real round trip on a live REAPER, and the real host's behaviour when its reads are slow (the owner's hang was not reproduced there).

## Proof's Hear it and Pickups' play original: no wait on the DAW's capabilities

[#4076](https://github.com/countrymanprime/narration-studio/issues/4076), refs [#4043](https://github.com/countrymanprime/narration-studio/issues/4043). Hear it waited for the Inspector's read of the DAW's capabilities (it said "Checking whether the DAW can play this" and played nothing until the read answered), and play original awaited `daw.capabilities()` before its play call, so a slow or hung read held the sound back. Both now ask the DAW in the press's own tick, whatever the read has answered, and the app plays, saying why in a toast, when the DAW refuses (a Retry only when nothing could play). A DAW that has not answered a play in 3 s (`PLAY_DEADLINE_MS`) is passed over.

Method (the same fake-clock harness as above, no second rig; the tests that took these times were throwaway; the committed guards are `HearIt.test.tsx`, `playOriginal.providers.test.tsx` and `playPathsNeverWait.guard.test.ts`): the DAW's capabilities answer after a set time; the narrator presses at 0 ms (Hear it: and again every 100 ms, as the page cannot know when the read lands), and the time of the first `FindingsLoop` / `playRange` call is read off the fake clock. `main`'s code against this change.

| Capabilities answered after | Hear it, first `FindingsLoop` before | After | Play original, first `playRange` before | After |
| --- | --- | --- | --- | --- |
| 0 ms | 0 ms | 0 ms | 0 ms | 0 ms |
| 150 ms | 200 ms | 0 ms | 140 ms | 0 ms |
| 1 s | 1,000 ms | 0 ms | 990 ms | 0 ms |
| 5 s | 5,000 ms | 0 ms | 4,990 ms | 0 ms |

- Play original's clock ticks every 10 ms, so its "before" is the read's time to within 10 ms. A read that never answers held both back for good before.
- **Not measured:** a real REAPER's answer to a play asked before its capabilities were read (the host bounds its own call), the time from the DAW's `play` to sound.

## A take's click to the DAW's preview call: no wait on the capabilities read

[#4053](https://github.com/countrymanprime/narration-studio/issues/4053). Playing a take under a line said "Checking whether the DAW can play this" and played nothing until the DAW's capabilities had been read. The preview now goes to the DAW in the same tick; if the DAW refuses, the app plays the take and says why.

Method (the same fake clock and mock DAW as the section above; the take's own harness, `useDawCapabilities` with `useTakeAudition` as `EditingBody` wires them, not `transportSync.test.tsx`, which drives the script's Play; a throwaway test, not committed; no second rig): the capabilities read answers after a set time, the narrator presses the take's Play at 0 ms and again every 100 ms, and the time of the first `previewTake` call that reaches the mock DAW is read off the fake clock, on `main` at `fbdc9a9` and on the change.

| Capabilities answered after | First `previewTake` call, before | After |
| --- | --- | --- |
| 0 ms | 100 ms (the first press was told to wait) | 0 ms |
| 250 ms | 300 ms | 0 ms |
| 1 s | 1,000 ms | 0 ms |
| never | none (one "checking" toast per press, 16 presses in 1.5 s) | 0 ms |

- The "before" is the first press at or after the answer. With the mock DAW refusing the preview, the app's own audio plays in the same tick as the call, at every row, with one notice and no Retry.
- **Not measured:** the time from the DAW receiving `previewTake` to sound (a defer cycle plus the audio device), a real REAPER's round trip for the capabilities read and for a refusal (the mock refuses in the same tick, so a real refusal puts the app's first sound later by the DAW's reply time), and other chapter or take counts (the fixture is one line with one take).

## The Booth's lane switch: no read of the saved project while REAPER answers ([#4235](https://github.com/countrymanprime/narration-studio/issues/4235))

A lane switch on a 17 hour project with tens of thousands of items was slow. `node scripts/dev/host-read-bench.mjs lane <book>` makes the first chapter of a seeded book a folder of two voices (in a copy), answers REAPER's track list from the file's tracks as `tracks_read` does (GUID, name and folder depth, no item), and times BoothVoiceSet while stopped, then the two reads the page makes after the answer (BoothVoiceGet, ReadAloudReaperState). Books: 44 chapters at 100 takes (4,400 items, 1.2 MB file) and at 800 takes (35,200 items, 9.9 MB), and 3 chapters (300 items). One run each; the warm median is of 9 switches.

**Did a switch go back to reading a whole track or project?** In REAPER, no: `tracks_read` lists no item, `arm_lane` loops no item, and ReadAloudReaperState reads the state without items (`TrackStateNoItems`). In the host, yes, and it always did: each of the three calls read and hashed the whole saved `.rpp` (`selectedProject`, `liveSelectedProjectFrom`) to use only track names and folders. The read count is 1 per call at every commit measured, so no commit since 20 November added a read.

| Commit measured (44 chapters, 35,200 items) | Warm switch, ms | Saved-project reads per call | Allocated, MB |
| --- | --- | --- | --- |
| #3834 (9b81acc89, 20 Nov) | 53 | 1 | 31 |
| before #4217 (080196d25^) | 75 | 1 | 45 |
| main with #4222 | 69 | 1 | 45 |
| this change | 4.6 | 0 | 3.9 |

The 22 ms between #3834 and #4217 is more work on each call (allocations 31 to 45 MB), not more reads; which commit between them added it was not bisected. Neither #4217 nor #4222 changed the host calls of a switch (75 ms before #4217, 69 ms on main). #4185 and #4215 are UI changes and were not measured here. After this change a call reads REAPER's list once and the file not at all while REAPER answers for the selected project.

| Book | Switch, ms before | after | File reads per call before | after |
| --- | --- | --- | --- | --- |
| 3 chapters, 300 items, 0.1 MB | 1.4 | 0.4 | 1 | 0 |
| 44 chapters, 4,400 items, 1.2 MB | 12.3 | 3.9 | 1 | 0 |
| 44 chapters, 35,200 items, 9.9 MB | 69 | 4.6 | 1 | 0 |

A switch makes three such calls, so the host's share of one fell from about 210 ms to 14 ms at 35,200 items. A call after REAPER saves the file parsed it again before (284 ms, 197 MB at 35,200 items, the first row of the run) and no longer does. The guard is `TestTheBoothLaneCallsDoNotReadTheSavedProjectWhileREAPERAnswers` (a call count: no file read, at most one track-list request a call).

Not measured: a real REAPER (the round trip of `tracks_read` and `arm_lane` on a 17 hour project with its own items, the seconds the owner saw), the UI's share (renders after the answer), and a project over 64 MB (the host refuses to read it).

## Not measured

- **Windows: pending.** `.github/workflows/host-read-bench-windows.yml` runs the seed and the read table on a Windows runner once it is on `main`; the counts of the budget test run on Windows in CI. Owner: one launch of the real book with debug logging on gives the same `ui.call.ok` lines as the launch table.
- **A cold start**, with the operating system's file cache empty.
- **The split of a call's wait between the host and the bridge to the page.** The page logs the whole wait; the host's share is the read table's, measured alone and not under the page's concurrent calls.
- **A real recogniser's result size.** The stand-in hears every word, so each result is the size of a clean read; a real run's result on real speech was not compared.
- **300 chapters on the mock**, which sizes a book in hours only. The reader table above is the page's calls on the mock; the saved milliseconds on the real host are taken from the read table, not measured under the page's concurrent calls.
- **A live DAW and audio:** `PickupsCount`, `WorkspacePeaks` on real recordings on a real disk (the sparse-file numbers are above), take evidence and delivery measurements.
- **The four sections above (#3897, #3958, the cache pass, the folder passes):** Linux only, one cloud container, two or three processes each. Audio length per chapter was not varied: the seeded takes hold no audio and none of these changes decodes audio. What the narrator pays after an entry expires was not measured: an editing scan unused for 24 hours is decoded again the next time its item is scanned (the decode costs of `MeasureRange` and the editing scan are in the sections above). The passes were timed alone, not beside a recording check or editing writes. The cache entries are synthetic (equal 8 KB blobs, one age mix for every kind, no real peaks or words); the added stat of a cache hit was not timed. No real narrator's book. Windows: not measured.
- **Run counts** are small (one to five), so differences under 10 % between cells are noise.
- **The Editor, Booth and Production moves (#3658):** real-host timing under the pages' concurrent calls, Windows, 300 chapters on the mock (the mock sizes a book in hours), a cold OS file cache, and the pages' time to usable (the mock's milliseconds are fixtures).

## Schedule, Companion and the pace on the shared list (#4062)

The Schedule, the Companion's "This chapter" and the finished-hour pace no longer read the chapters from `productionOverview`: they take the chapter set, names, kinds, words and recorded seconds from the shared chapter list (the store's `chapters` slot), and the overview's `hoursLogged`, `pfh` and `readiness` stay on the overview, matched by id. The Schedule's first read serves the held list; its minute tick, focus and Retry read it fresh. The measurements port no longer has `chapterLengths`, so the pace is no longer a second overview read on every page that shows it.

Mock host, `scripts/dev/page-bench.mjs`, 1, 5, 17 and 40 h, `--runs 5`, `main` (bf91de08f) against this change, one build after the other. Calls / answer KB, cold then warm:

| Page | 1 h | 5 h | 17 h | 40 h |
| - | - | - | - | - |
| Production cold, main | 50 / 119 | 50 / 157 | 50 / 237 | 50 / 388 |
| Production cold, this change | 46 / 111 | 46 / 136 | 46 / 187 | 46 / 285 |
| Production warm, main | 32 / 61 | 32 / 88 | 32 / 151 | 32 / 268 |
| Production warm, this change | 28 / 52 | 28 / 67 | 28 / 101 | 28 / 164 |
| Schedule cold, main | 26 / 80 | 26 / 94 | 26 / 126 | 26 / 186 |
| Schedule cold, this change | 24 / 75 | 24 / 81 | 24 / 93 | 24 / 118 |
| Schedule warm, main | 12 / 32 | 12 / 40 | 12 / 59 | 12 / 95 |
| Schedule warm, this change | 10 / 27 | 10 / 27 | 10 / 27 | 10 / 27 |
| Booth cold and warm | unchanged: 60 / 142-186 cold, 49 / 105 warm | | | |

Nodes are unchanged on all three pages. Time to usable moved by less than the run-to-run spread (Production cold at 40 h read 639 ms on main and 780 ms here; the other cells differ by under 10 %), so no time gain is claimed: the mock's milliseconds are fixtures. The saved calls are the overview reads the pace and the Schedule made beside the page's own, and the saved KB are their answers, which carried every chapter's title and numbers. This was done for consistency, not for speed.

Not measured: the real host and Windows, 300 chapters on the mock, the Companion (it is not in the page list of the bench), the Schedule's minute tick (it now reads the chapter list, not the overview).

## The overview without chapter fields (#4062 part 2)

`ProductionOverview` now sends each chapter as `id`, `hoursLogged`, `pfh` and `readiness`, and no `nextUp` list: the Production page takes the chapter's name, status and recorded length from the shared chapter list and ranks Next up itself. Measured on this branch's parent (`c41a4414b`) and on the branch, with `node scripts/dev/host-read-bench.mjs reads <folder> --runs 1` over the same seeded 17 h (44 chapters) and 40 h (103 chapters) books, so each answer is the host's own JSON:

| Book | Answer before | Answer after | Chapters |
| --- | --- | --- | --- |
| 17 h | 15,291 bytes | 4,173 bytes | 44 |
| 40 h | 34,177 bytes | 9,249 bytes | 103 |

That is 347 bytes a chapter before and 94 after at 17 h (332 and 90 at 40 h), about 73 % less. The decodes, listings and allocations of the read are the same as before (158 / 71 decodes at 17 h, 335 / 130 at 40 h), because the host still reads the chapter list to compute the figures. The warm medians of one run each (86.0 then 88.3 ms at 17 h, 151.3 then 165.5 ms at 40 h) are inside the run-to-run spread of one process, so no time gain is claimed; the saving is the answer's size and what the page decodes and validates with it.

## The chapter list names its project (#4040)

`ManuscriptChapters` now answers `{"project": ..., "chapters": [...]}` instead of the bare array: `project` is the folder text the service that read the list belongs to, the same text `Bootstrap` sends as `projectFolder`. The envelope adds 26 bytes plus the JSON-escaped folder. Measured on the 17 h book (`node scripts/dev/host-read-bench.mjs seed /tmp/claude-0/bench17 --size 17h`, then `reads --runs 1`) the answer is 64,172 bytes with a 21-character folder, 47 bytes more than the 64,125 the array alone was (64.1 KB, as in the [host reads table](#host-reads)); that is the answer of the branch, and the "before" size is the array it carried, computed by subtracting the envelope (the run on the parent was not repeated). At 40 h the same arithmetic gives about 149.6 KB plus the folder, 149.7 KB: computed, not measured. The host calls, decodes and listings do not change: it is the same read with a longer answer.

## After #4303 stage B: painting a launch from the copy of the tracks

[#4303](https://github.com/countrymanprime/narration-studio/issues/4303), stage B (this branch, measured at head `6967faed3`) against `main` at `b2528c225` (two commits past the branch's merge base `a83f6aae4`: a Python dependency bump and a Playwright spec, neither in the page), where stage A ([#4307](https://github.com/countrymanprime/narration-studio/pull/4307), a slow read shown as refreshing, not an error) is merged. The `TracksStamp` binding is stage B's own. Stage B keeps a copy of the last run's track outline in the browser's storage, paints the pages' tools from it on the next launch, and reads the items only where something plays or stamps them. The same container as [above](#host-reads) (4 vCPU, Linux 6.18, Chromium on the mock; Go 1.27.3 for the host reads). One run of each command below, three runs per cell, medians. **The container was shared while this ran**: other sessions' Node and Go processes held the load average at 4 to 12 on 4 vCPU during the mock runs and the host reads, so absolute times are noisier than in the earlier measurement of this note (at `e5c72dac8`, before the fix rounds this branch has had since) and the host read times are 2 to 4 times as long.

### On the mock

`node scripts/dev/page-bench.mjs --launch --tracks --hours 1,17,40 --latency 0ms,3s,10s,stall-recover --runs 3 --relaunch` on the Production page, once for each build. Each cell is "before → after". `--tracks` gives the mock book what the seeded books above have, a REAPER project of one track a chapter with 100 takes each, every chapter linked (`?mockBookTracks=1`, `bookTracks` in `fixtures/bookSize.ts`); without it the mock's tracks answers are the five-track Alice project at every size. Both builds ran with that same seed, the before build being `main` plus only the seed and the script (the commit `486a01a3d` applied to a detached `main`). The DAW link is the mock's `?mockDawLatency=`: none, every DAW call held 3 s or 10 s, and a stall of 8 s from the start that then recovers. Cold is a browser with empty storage; relaunch is a second launch in the same browser after a visit on a fast link. The visit is what writes the copy: the script waits for a `narration.chapterTracks.copy.` key in the page's storage after it (a build without a copy never has one), and a separate check on the final build confirmed it: after one first visit at 17 h the key `narration.chapterTracks.copy.c:/projects/alice-in-wonderland` held 73 KB within 116 ms of the table appearing, so every "after" relaunch below had a copy to paint from and no visit was run twice. The window of a launch ends when no call is in flight and the page has been still for 200 ms, or at 30 s (every run ended before that, 3 of 3 in every cell). First paint is the first chapter row of the pipeline table; Rec. cells filled is the moment every Rec. figure of the table is a measured length (the credits rows have none); last answer is when the last call of the window was answered.

| Book | DAW link | Launch | Calls | Answers, KB | First paint, ms | Rec. cells filled, ms | Last answer, ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 h | none | cold | 49 → 50 | 189 → 189 | 584 → 445 | 584 → 445 | 629 → 475 |
| 1 h | none | relaunch | 49 → 45 | 189 → 94 | 452 → 427 | 452 → 427 | 481 → 445 |
| 1 h | 3 s | cold | 49 → 50 | 189 → 189 | 454 → 442 | 454 → 442 | 3401 → 3394 |
| 1 h | 3 s | relaunch | 49 → 45 | 189 → 94 | 507 → 441 | 507 → 441 | 3455 → 3243 |
| 1 h | 10 s | cold | 48 → 49 | 189 → 188 | 600 → 491 | 600 → 492 | 7524 → 7448 |
| 1 h | 10 s | relaunch | 48 → 44 | 189 → 94 | 482 → 569 | 482 → 569 | 7424 → 600 |
| 1 h | stall, recover | cold | 47 → 48 | 188 → 188 | 450 → 456 | 450 → 457 | 7390 → 7415 |
| 1 h | stall, recover | relaunch | 47 → 43 | 188 → 93 | 563 → 486 | 564 → 486 | 7499 → 513 |
| 17 h | none | cold | 49 → 50 | 1541 → 1534 | 544 → 762 | 544 → 763 | 589 → 866 |
| 17 h | none | relaunch | 49 → 45 | 1541 → 150 | 667 → 665 | 667 → 666 | 716 → 735 |
| 17 h | 3 s | cold | 49 → 50 | 1541 → 1534 | 520 → 559 | 520 → 560 | 3446 → 3516 |
| 17 h | 3 s | relaunch | 49 → 45 | 1541 → 150 | 520 → 622 | 520 → 622 | 3449 → 3341 |
| 17 h | 10 s | cold | 48 → 49 | 1541 → 1533 | 506 → 679 | 506 → 680 | 7463 → 7586 |
| 17 h | 10 s | relaunch | 48 → 44 | 1541 → 150 | 532 → 655 | 532 → 655 | 7452 → 707 |
| 17 h | stall, recover | cold | 47 → 48 | 1540 → 1533 | 546 → 551 | 546 → 551 | 7479 → 7509 |
| 17 h | stall, recover | relaunch | 47 → 43 | 1540 → 149 | 600 → 631 | 601 → 631 | 7521 → 694 |
| 40 h | none | cold | 49 → 50 | 3487 → 3470 | 663 → 777 | 663 → 778 | 773 → 936 |
| 40 h | none | relaunch | 49 → 45 | 3487 → 230 | 1213 → 696 | 1213 → 697 | 1437 → 754 |
| 40 h | 3 s | cold | 49 → 50 | 3487 → 3470 | 969 → 977 | 969 → 977 | 3923 → 3880 |
| 40 h | 3 s | relaunch | 49 → 45 | 3487 → 230 | 1217 → 889 | 1218 → 889 | 4042 → 3418 |
| 40 h | 10 s | cold | 48 → 48 | 3487 → 3470 | 1101 → 739 | 1102 → 739 | 7905 → 7665 |
| 40 h | 10 s | relaunch | 48 → 44 | 3487 → 229 | 1202 → 621 | 1203 → 622 | 8068 → 714 |
| 40 h | stall, recover | cold | 47 → 47 | 3487 → 3469 | 915 → 643 | 915 → 643 | 7814 → 7568 |
| 40 h | stall, recover | relaunch | 47 → 43 | 3487 → 229 | 776 → 632 | 777 → 633 | 7676 → 717 |

- **A relaunch no longer reads the items at launch.** `TracksLive` (3.1 MB at 40 h) and `ChapterTrackLinks` (119 KB) were in every launch's window before; after, a relaunch makes four calls fewer (45 against 49 on a fast link, 43 to 44 against 47 to 48 on the others) and its answers are 230 KB at 40 h (150 KB at 17 h, 94 KB at 1 h), 93 to 94 % less at 17 and 40 h and 50 % at 1 h. The call list of the 40 h relaunch on a fast link is now `tracksStamp` (one call, 0 KB) and one `voiceTracksGet`, where it was `tracksLive`, `chapterTrackLinks`, two `chapterTrackMapList` and two `voiceTracksGet`.
- **The wait for a slow DAW leaves the relaunch.** At 10 s and on a stall the last answer of a relaunch came at 7.4 to 8.1 s before (the page's own cap on a held read) and after at 0.5 to 0.7 s, at every size. At 3 s it stays 3.2 to 3.4 s: the call still held is `workspaceProjectFx`, which asks the DAW and is not part of stage B.
- **What got worse.** A cold launch (no copy) makes one call more, 50 against 49 (the stamp check runs twice, and a `chapterTrackMapList` call is gone), and its tracks read starts about 55 ms later at 40 h (561 against 505 ms in the median run's call list; 455 against 403 ms at 17 h) because it follows a stamp check, which the mock answers in 4 to 35 ms. The answers are within 17 KB of before. The 300 ms stamp settle (`STAMP_SETTLE_MS`) is the cap on that wait; here it was never reached, because the mock's stamp answers in tens of milliseconds, and it matters only when the stamp itself is held. A cold launch's last answer on a fast link is later at 17 h (589 → 866 ms) and 40 h (773 → 936 ms) and its first paint at 17 h (544 → 762 ms), where the first paint does not wait for the tracks; those cells are also the ones with the spread of three runs on a loaded container (the before column's own 40 h relaunch cells read 1.2 s where its cold ones read 0.7 s), so this table cannot say whether the cold launch is slower by more than the stamp's 50 ms.
- **First paint and Rec. cells did not move with the tracks, by construction.** In the mock (and in the host) a chapter's recorded length comes with the chapter list, so the Rec. cells fill at the same instant as the first row and never waited for the tracks read; the two columns are one number to within a millisecond. Their differences between the builds in either direction (relaunch 40 h on a fast link: 1213 → 696 ms; cold 17 h: 544 → 762 ms; relaunch 1 h at 10 s: 482 → 569 ms) are the spread of three runs on a shared, loaded container, which this note's other sections put at about 10 % or 100 ms in a quiet one; do not read them as stage B's doing. What stage B moves is what waits for the tracks: the engine panel's tools, Link chapters, the Booth's voices, Editing's chapter audio. This table does not time those; `daw-slow-link.spec.ts` asserts them (the engine panel lists the tracks on a relaunch within 2.5 s on a 10 s link).

### On the real host

`TracksStamp` is a row of the host read table already (`perfreads_test.go`); `node scripts/dev/host-read-bench.mjs reads <book> --runs 3 --only TracksLive,TracksStamp,ChapterTrackLinks` prints just these rows (the `--only` option is new). Seeded as above, no DAW (`TracksLive` answers the saved project's tracks), three processes; first call on a host that has read nothing, then the warm median, in ms, over 3 runs. Re-run at head `6967faed3` (the Go side changed since `fbbd731ed`, the head the earlier run had, by a one-line `daw/reachability.go`, four lines of `tracks_cache.go` and tests; the allocation counts below match the earlier run). **The times of this run are 2 to 4 times the earlier ones** (earlier, `TracksLive` 75 to 98 ms first and 30 to 39 ms warm at 40 h) because the container's load average was 5 to 12 on 4 vCPUs from other sessions' processes while it ran; the answers' sizes and allocation counts are identical, so the earlier unloaded times are the better figure for the host's own cost and the ones the two paragraphs after this table use. What this run does show is the stamp against the read, on the same loaded machine.

| Book | `TracksLive` first / warm | `TracksLive` answer | `ChapterTrackLinks` first / warm | `TracksStamp` first / warm | `TracksStamp` answer |
| --- | --- | --- | --- | --- | --- |
| 1 h (3 chapters) | 6.3–10.7 / 3.8–4.5 | 112 KB | 8.0–13.3 / 4.1–4.5 | 0.1–0.2 / 0.1 | 59 bytes |
| 17 h (44 chapters) | 103–117 / 57–62 | 1.65 MB | 111–140 / 59–67 | 0.1–0.3 / 0.1 | 59 bytes |
| 40 h (103 chapters) | 252–321 / 122–140 | 3.85 MB | 233–329 / 142–154 | 0.1–0.2 / 0.1 | 59 bytes |
| 300 chapters | 655–727 / 384–455 | 11.2 MB | 811–937 / 433–541 | 0.1 / 0.1 | 59 bytes |

The stamp is the saved project's file stats, one listing of the project folder and the heartbeat. The `TracksStamp` cells are from the head with `fbbd731ed` merged (the stamp stat-only): 0.1 to 0.3 ms the first call, 0.1 warm (0.0 to 0.1 in the earlier, quieter run), 141 to 150 first-call allocations and 111 to 112 warm, no decode and no record-folder listing (it does list the project folder once, `tracks.Discover`, for the `.rpp` files), at every size (before that commit it decoded one file: 117 allocations, 1 decode, the same times). Its cost does not grow with the book; `TracksLive` does, with the items (4,400 at 17 h, 10,300 at 40 h, 30,000 at 300 chapters).

**Whether the webview's side of `TracksLive` is over 150 ms.** The decode, measured: `JSON.parse` and the page's `parseWireJson` with its schema over the mock's `TracksLive` payload (a throwaway Vitest, V8 in Node on this container, not committed; the mock's takes have shorter names than the seeded books', so scale by 1.2 for the host's sizes):

| Book | Payload | `JSON.parse` | `parseWireJson` (median of 11, first call) |
| --- | --- | --- | --- |
| 17 h | 1.29 MB | 2.4 ms | 5.8 ms (6.8) |
| 40 h | 3.03 MB | 5.5 ms | 12.4 ms (12.0) |
| 300 chapters | 8.87 MB | 17 ms | 30 ms (29) |

So the decode is about 15 ms at 40 h and about 40 ms at 300 chapters, under 150 ms with room. **Not measured: the receive**, the bytes' trip from the Go host through Wails into the webview (WebView2 on Windows), which only the real app on Windows can time; here it is a 3.85 MB string at 40 h and an 11.2 MB one at 300 chapters, and the decode is the smaller part if the transfer costs more than about 100 ms. The Linux real app (below) cannot split it either: its log has the page's whole wait.

**Whether a save-triggered read is over 500 ms.** A save in REAPER changes the saved file, so the host reads the project again as a first call (the content hash changed), and a page that reads the stamp then reads in full. From the table, on the host (Go) side: `TracksLive` alone is 75 to 98 ms at 40 h and 260 to 332 ms at 300 chapters, and with `ChapterTrackLinks` beside it (the page asks both) about 170 to 230 ms and 570 to 740 ms, plus the decode above (15 and 40 ms) if the two run one after the other. So **at 40 h no, at 300 chapters yes by the pair (about 600 to 780 ms), no by `TracksLive` alone (about 300 to 370 ms)**; the real figure on the owner's machine depends on whether the page asks the two together and on the webview's receive. This is the number that decides a stage C.

### The real app (Linux, no DAW)

Measured at `e5c72dac8` and not re-run at `6967faed3` (the real app's launch needs the host binary built and driven under Xvfb; the container's disk was full to its last 65 MB while this note was re-measured, and the load above made a three-run launch median meaningless). `scripts/dev/real-app/page_times.py --launch-only` (the real host under Xvfb and WebKitGTK, `NARRATION_DEBUG=1`; [real-app-driver.md](../operations/real-app-driver.md#timing-the-pages)) on a copy of the seeded book per run, a fresh state folder, the cold launch and then the host started again over the same state for the relaunch, three runs, medians. The two hosts were built from `main` and from this branch. Calls are the answered calls of the launch window the script counts; the "Busy until" column of the script read 0.00 in every run (its process-name match does not find these binaries' names), so it is left out.

| Book | Launch | Calls | First answer, s | Last answer, s | Summed wait, s |
| --- | --- | --- | --- | --- | --- |
| 17 h (44 chapters) | cold | 44 → 45 | 1.25 → 1.29 | 6.63 → 6.46 | 16.2 → 14.8 |
| 17 h (44 chapters) | relaunch | 46 → 45 | 0.83 → 0.88 | 6.30 → 6.90 | 12.9 → 9.8 |
| 40 h (103 chapters) | cold | 46 → 45 | 1.38 → 1.37 | 7.02 → 6.64 | 23.3 → 23.0 |
| 40 h (103 chapters) | relaunch | 46 → 45 | 0.88 → 0.88 | 6.45 → 7.34 | 15.5 → 13.2 |
| 300 chapters | cold | 46 → 45 | 1.33 → 1.21 | 7.44 → 6.43 | 26.0 → 22.9 |
| 300 chapters | relaunch | 46 → 45 | 0.89 → 0.86 | 7.07 → 8.03 | 22.9 → 15.2 |

With no DAW the host answers the saved project at once, so this container shows no wait for stage B to remove: the call count and the first and last answers are inside the spread of the runs (a second on 3 runs), and the summed wait of a relaunch is lower by 2 to 8 s, which is the skipped `TracksLive` and links reads under the other calls' concurrent load, not a measured gain of the page's time. What a slow REAPER does to a launch is in the mock table above, not here.

### What these numbers do not cover

- **The owner's machine, Windows and WebView2**, and so the receive of the answers by the webview and the real cost of their transfer.
- **A real REAPER** (no REAPER here): the live `tracks_read` round trip, and what a real REAPER does to the 3 s, 10 s and stall columns, which are the mock's `SlowLink` model of it.
- **The tools that wait for the tracks** on the mock (engine panel, Link chapters, Booth voices, Editing audio): their time to appear on a relaunch is asserted by `daw-slow-link.spec.ts` and not timed in the table.
- **A cold start with an empty operating-system file cache**, and runs past three: differences under about 10 % are noise.
- **The mock's tracks are linear takes of equal length**; the seeded host books' takes are the same shape, but a real project's items vary in name length, so its payload is larger than the mock's by the factor above.

## Re-run on 2026-12-24 (`77213b0`)

[#4338](https://github.com/countrymanprime/narration-studio/issues/4338), wave 1. The benchmark above, run again on `main` at `77213b0`, with the reads and presses it did not time. A new container of the same shape (4 vCPU Intel Xeon, 15 GiB RAM, Linux 6.18, Ubuntu 24.04, Go 1.27.5, WebKitGTK 2.52 under Xvfb), so a difference under about 10 %, or under a few milliseconds, is noise. Books seeded as [above](#host-reads) by `77213b0`'s own code. Host reads: three processes at every size. Real app: three launches for 1 and 17 hours, two for 40 hours and 300 chapters, one pass over the pages each. An earlier app pass had a second copy of the driver running beside it; it was discarded and every app figure here is from a run on its own.

The ranked list of what to fix next is [at the end](#what-to-fix-next).

### What had drifted

- `page_times.py` could not finish a pass. A "Check recordings in the background?" dialog now opens over a page and hides the navigation; `--answer-dialogs` answers it "Not now" before the next press. That turns background checks and chapter sync off, so every visit after the answer in the app tables below ran with them off, on a copy of each book.
- The read table had no row for `PickupsOpenCount` (the rail's badge, asked on every page change) or `WorkspaceTakes` (Editing, up to 40 calls a visit). Both are rows now.
- Nothing timed Unlink, Link or a voice choice on a slow DAW link ([#3657](https://github.com/countrymanprime/narration-studio/issues/3657), [#3272](https://github.com/countrymanprime/narration-studio/issues/3272), [#3647](https://github.com/countrymanprime/narration-studio/issues/3647)). `host-read-bench.mjs link <book>` now does, with the slow link of [#3752](https://github.com/countrymanprime/narration-studio/issues/3752).

### Host reads, 2026-11-20 → 2026-12-24

Milliseconds, first call \| warm median.

| Binding | 1 h | 17 h | 40 h | 300 chapters | Answer, 17 h / 40 h |
| --- | --- | --- | --- | --- | --- |
| `PickupsList` | 52 \| 18.0 → 11.1 \| 6.3 | 1,124 \| 956 → 112 \| 77 | 2,736 \| 2,410 → 249 \| 174 | 3,852 \| 3,489 → 448 \| 265 | 636.3 KB / 1.49 MB → 636.3 KB / 1.49 MB |
| `ManuscriptChapters` | 34 \| 9.5 → 7.8 \| 4.7 | 712 \| 653 → 85 \| 53 | 1,762 \| 1,514 → 185 \| 120 | 2,378 \| 2,257 → 416 \| 245 | 64.1 KB / 149.6 KB → 64.2 KB / 149.7 KB |
| `ProductionOverview` | 37 \| 9.2 → 8.4 \| 5.3 | 670 \| 652 → 93 \| 62 | 1,631 \| 1,568 → 211 \| 141 | 2,458 \| 2,444 → 469 \| 297 | 15.3 KB / 34.2 KB → 4.2 KB / 9.2 KB |
| `ChapterSyncState` | 28 \| 4.3 → 5.6 \| 3.6 | 349 \| 318 → 67 \| 36 | 872 \| 755 → 150 \| 85 | 1,538 \| 1,188 → 396 \| 221 | 18.3 KB / 42.2 KB → 18.3 KB / 42.2 KB |
| `FindingsList({})` | 4.9 \| 3.6 → 3.4 \| 3.3 | 70 \| 63 → 54 \| 49 | 170 \| 139 → 122 \| 115 | 68 \| 68 → 54 \| 51 | 3.21 MB / 7.51 MB → 3.21 MB / 7.51 MB |
| `FindingsSummary` | 3.0 \| 2.0 → 2.2 \| 1.8 | 41 \| 36 → 30 \| 30 | 77 \| 86 → 68 \| 68 | 42 \| 41 → 35 \| 31 | 1.9 KB / 4.1 KB → 1.9 KB / 4.1 KB |
| `WorkspaceAlignment(c-0001)` | 21 \| 7.7 → 17.0 \| 7.7 | 60 \| 19.0 → 59 \| 25 | 126 \| 39 → 118 \| 52 | 329 \| 87 → 287 \| 118 | 619.4 KB / 619.4 KB → 619.4 KB / 619.4 KB |
| `StageRecommendations` | 3.3 \| 0.7 → 3.4 \| 0.8 | 32 \| 8.6 → 30 \| 10.2 | 113 \| 23 → 68 \| 25 | 203 \| 58 → 162 \| 56 | 6.3 KB / 14.6 KB → 6.3 KB / 14.6 KB |
| `ChapterTrackLinks` | 4.8 \| 0.7 → 2.5 \| 0.7 | 33 \| 9.1 → 31 \| 11.4 | 88 \| 30 → 74 \| 33 | 304 \| 161 → 273 \| 159 | 55.0 KB / 128.2 KB → 53.0 KB / 123.4 KB |
| `TracksLive` | 1.8 \| 0.7 → 2.6 \| 0.6 | 31 \| 10.0 → 24 \| 9.8 | 80 \| 26 → 57 \| 23 | 221 \| 84 → 187 \| 73 | 1.61 MB / 3.76 MB → 1.40 MB / 3.29 MB |
| `VoiceTracksGet` | 0.0 \| 0.0 → 0.0 \| 0.0 | 0.0 \| 0.0 → 0.0 \| 0.0 | 0.0 \| 0.0 → 0.0 \| 0.0 | 0.0 \| 0.0 → 0.0 \| 0.0 | 0.1 KB / 0.1 KB → 0.1 KB / 0.1 KB |
| `GuideEntities` | 0.6 \| 0.6 → 0.5 \| 0.3 | 8.8 \| 7.6 → 6.6 \| 4.9 | 21 \| 19.0 → 19.0 \| 11.5 | 11.0 \| 8.4 → 7.2 \| 5.5 | 295.7 KB / 695.1 KB → 295.7 KB / 695.1 KB |
| `GuideDialogueCues` | 0.7 \| 0.6 → 0.2 \| 0.1 | 7.7 \| 8.0 → 2.8 \| 1.4 | 26 \| 19.0 → 6.1 \| 3.4 | 8.4 \| 8.2 → 3.0 \| 1.5 | 251.6 KB / 589.0 KB → 251.6 KB / 589.0 KB |
| `MarksList` | 1.1 \| 0.6 → 1.2 \| 0.5 | 16.0 \| 12.0 → 17.9 \| 11.9 | 54 \| 44 → 58 \| 43 | 20 \| 13.0 → 18.1 \| 12.5 | 542.7 KB / 1.27 MB → 542.7 KB / 1.27 MB |
| `Bootstrap` | 0.5 \| 0.4 → 0.4 \| 0.4 | 5.3 \| 4.7 → 4.7 \| 4.5 | 14.0 \| 12.0 → 10.8 \| 10.5 | 5.3 \| 5.7 → 5.3 \| 5.2 | 1.2 KB / 1.2 KB → 1.1 KB / 1.1 KB |
| `ManuscriptParagraphs(c-0001)` | 0.5 \| 0.1 → 0.6 \| 0.1 | 6.5 \| 0.1 → 5.4 \| 1.1 | 14.0 \| 0.1 → 12.6 \| 2.4 | 5.5 \| 0.0 → 6.0 \| 1.0 | 27.1 KB / 27.1 KB → 27.1 KB / 27.1 KB |
| `SystemSettingsForScope(project)` | 6.0 \| 4.0 → 5.3 \| 3.7 | 5.6 \| 5.7 → 3.8 \| 3.7 | 4.0 \| 4.1 → 3.9 \| 3.7 | 4.0 \| 4.0 → 3.8 \| 3.7 | 18.7 KB / 18.7 KB → 19.3 KB / 19.3 KB |

- From 17 hours up the four reads every page waits for are 5 to 14 times faster warm: at 17 hours `PickupsList` 956 → 77 ms, `ManuscriptChapters` 653 → 53, `ProductionOverview` 652 → 62, `ChapterSyncState` 318 → 36. A warm chapter-list read decodes 21 files at every size (298 at 17 hours before).
- They still grow with the chapters, and the warm and first calls still differ by less than a factor of two: at 300 chapters a warm read is 221 to 297 ms.
- `WorkspaceAlignment` warm is slower: 19 → 25 ms at 17 hours, 39 → 52 at 40 hours, 87 → 118 at 300 chapters. `ManuscriptParagraphs` warm went from 0.1 ms or less to 1.0 to 2.4 ms. Neither was bisected.
- Held in memory after every read: 1.2 to 1.9 MB (1 h), 9.2 to 11.0 MB (17 h), 20.9 to 24.3 MB (40 h), 38.7 to 49.4 MB (300 chapters).

Rows the 2026-11-20 table did not have, first call \| warm median, ms:

| Binding | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| `PickupsOpenCount` | 8.9 \| 5.9 | 104 \| 76 | 248 \| 176 | 444 \| 274 |
| `WorkspaceTakes(c-0001)` | 12.0 \| 4.3 | 68 \| 35 | 144 \| 77 | 341 \| 174 |
| `WorkspacePeaks(c-0001)` | 11.1 \| 4.1 | 61 \| 28 | 129 \| 62 | 317 \| 160 |
| `ReadAloudReaperState(c-0001)` | 1.8 \| 0.6 | 25 \| 7.9 | 59 \| 18.3 | 152 \| 44 |

`PickupsOpenCount` costs what `PickupsList` does, with the same decodes (153 first and 66 warm at 17 hours): `pickuplist.Service.OpenCount` builds the whole list to count its open lines.

### Lane switch, Unlink and Link over the DAW link

`node scripts/dev/host-read-bench.mjs link <book>` attaches the host to a session folder through its own bridge, with a stand-in that answers `tracks_read`, `arm_lane` and `chapter_track_state` within 5 ms, sends a heartbeat with a tracks revision every second, and drains events on the host's 150 ms tick. Each profile is `NARRATION_DAW_LATENCY`'s grammar: the delay before REAPER can read a command. Five presses, three at 3 and 10 s; chapter one's track is a folder of two voices.

The two calls of a voice choice that reach REAPER (`arm_lane` and `chapter_track_state`), median ms:

| Call, ms (median) | Book | 0 ms | 300 ms | 1 s | 3 s | 10 s |
| --- | --- | --- | --- | --- | --- | --- |
| `BoothVoiceSet` | 1 h | 16.3 | 316 | 1,007 | 3,108 | 10,032 |
| `BoothVoiceSet` | 17 h | 19.1 | 319 | 1,009 | 3,071 | 10,121 |
| `BoothVoiceSet` | 40 h | 24 | 324 | 1,015 | 3,148 | 10,049 |
| `BoothVoiceSet` | 300 chapters | 20 | 320 | 1,011 | 3,060 | 10,108 |
| `ReadAloudReaperState` | 1 h | 16.3 | 316 | 1,021 | 3,002 (gave up) | 3,001 (gave up) |
| `ReadAloudReaperState` | 17 h | 19.0 | 319 | 1,009 | 3,005 (gave up) | 3,004 (gave up) |
| `ReadAloudReaperState` | 40 h | 24 | 323 | 1,015 | 3,009 (gave up) | 3,010 (gave up) |
| `ReadAloudReaperState` | 300 chapters | 20 | 320 | 1,010 | 3,006 (gave up) | 3,005 (gave up) |

The rest sends REAPER nothing while the host holds its track list, and its cost does not move with the link:

| Call, ms (median over the five profiles) | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Unlink: `ChapterTrackUnlink` | 1.1 | 3.2 | 6.1 | 4.3 |
| Unlink: `ChapterTrackMapList` | 0.2 | 1.2 | 2.7 | 1.7 |
| Link: `ChapterTrackSet` | 1.0 | 2.9 | 6.2 | 3.9 |
| Link: `ChapterTrackMapList` | 0.2 | 1.1 | 2.9 | 1.7 |
| Either: `ChapterTrackLinks` (the Production slide-over's detail) | 1.3 | 12.3 | 37 | 170 |
| Choose a voice: `BoothVoiceGet` | 0.6 | 5.0 | 11.9 | 6.1 |

- **Unlink and Link** ([#3272](https://github.com/countrymanprime/narration-studio/issues/3272)): the write is 1 to 6 ms and the whole host share is under 200 ms at every size and link, inside the 1 s budget. The page's own time to draw the change was not measured.
- **Voice choice** ([#3657](https://github.com/countrymanprime/narration-studio/issues/3657)): it costs two link delays, one after the other. `BoothVoiceSet` answers only after REAPER has armed the lane, and the Booth asks `ReadAloudReaperState` only once that answer is in (`useBoothVoices`, `if (choosing) return`). So the arm state settles after about 2 s at a 1 s delay, and at 3 s after about 3 s plus a 3 s give-up. The Booth's chosen voice changes when `BoothVoiceSet` answers; what the page draws while `choosing` was not checked. Once in the four runs at 3 s whose check could see it (the 1 hour book, one press of three) the choice after a given-up state read did not arm at all and answered "REAPER is not answering"; the cause was not traced.
- **The 3 s wait** ([#3647](https://github.com/countrymanprime/narration-studio/issues/3647)): at a 3 s or 10 s delay `ReadAloudReaperState` gives up at 3.0 s and answers "REAPER is not answering", for a stand-in that answers every command it receives.
- Not measured: a real REAPER's own time on each command, a stall profile, a bridge with no tracks revision (the host then asks for the list again after 10 s), and what the page shows while a call is out.

The committed `lane` benchmark (REAPER's list handed over in process, so the host's share only):

| Book | Items | Switch, ms, first \| warm median of 9 | `BoothVoiceGet` after | `ReadAloudReaperState` after |
| --- | --- | --- | --- | --- |
| 1 h | 300 | 0.5 \| 0.3 | 0.3 | 0.2 |
| 17 h | 4,400 | 3.1 \| 3.0 | 3.9 | 2.6 |
| 40 h | 10,300 | 9.1 \| 7.1 | 8.7 | 6.2 |
| 300 chapters | 30,000 | 5.8 \| 4.2 | 4.9 | 4.1 |

### The real app on 2026-12-24

Seconds after the launch command, 2026-11-20 → 2026-12-24.

| Book | First answer | Chapter list first answers | Pickup list first answers | Last answer of the first reads |
| --- | --- | --- | --- | --- |
| 1 h | 1.1 to 1.3 → 1.0 to 1.1 | 1.4 to 1.7 → 1.3 | 1.5 to 2.0 → 1.3 | 6.3 to 6.5 → 6.1 to 6.2 |
| 17 h | 1.0 to 1.1 → 1.0 to 1.1 | 3.4 to 3.7 → 1.6 to 1.8 | 3.9 to 4.3 → 1.9 to 2.1 | 6.3 → 6.2 to 6.5 |
| 40 h | 1.0 to 1.1 → 1.0 | 7.2 to 7.5 → 1.6 to 1.7 | 8.4 to 9.0 → 2.3 to 2.4 | 11.4 to 11.7 → 6.2 to 6.4 |
| 300 chapters | 1.1 → 1.0 | 13.6 to 13.9 → 2.3 | 15.4 to 16.1 → 2.3 to 2.4 | 23.4 to 26.9 → 6.2 to 6.8 |

Seconds from pressing a page's navigation button to its last answer, with the calls in brackets: 2026-11-20 (first, second visit) → 2026-12-24 (first, second visit). The Booth is visited once.

| Page | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Launch, on Production | 6.5 (51) → 6.2 (51) | 6.3 (49) → 6.5 (52) | 11.7 (54) → 6.4 (53) | 26.9 (73) → 6.8 (49) |
| Production | 0.2 (32), 0.3 (32) → 12.3 (25), 12.3 (25) | 5.2 (35), 5.2 (35) → 12.4 (25), 12.3 (25) | n/r, n/r → 12.4 (27), 12.4 (25) | 17.5 (43), 20.6 (48) → 12.4 (25), 12.3 (27) |
| Schedule | 0.2 (10), 0.1 (10) → 3.2 (7), 0.1 (6) | 2.8 (10), 3.3 (10) → 2.7 (7), 0.2 (6) | 7.3 (10), n/r → 3.1 (7), 0.5 (6) | 12.5 (10), 14.1 (12) → 3.6 (7), 0.7 (6) |
| Script | 0.4 (20), 0.3 (15) → 0.4 (20), 0.3 (14) | 2.0 (20), 1.8 (15) → 0.9 (20), 0.6 (14) | 4.9 (20), n/r → 1.5 (20), 1.1 (14) | 8.1 (20), 6.0 (15) → 1.4 (21), 0.7 (14) |
| Story Bible | 0.3 (20), 0.2 (20) → 0.2 (18), 0.2 (18) | 1.8 (20), 1.8 (20) → 0.3 (18), 0.3 (18) | 3.9 (20), n/r → 0.4 (18), 0.4 (18) | 7.0 (20), 7.3 (20) → 0.6 (18), 0.6 (18) |
| Booth | 20.4 (83) → 12.2 (44) | 3.7 (41) → 16.9 (47) | n/r → 32.6 (62) | 27.8 (84) → 16.4 (45) |
| Editing | 5.2 (77), 5.1 (75) → 10.1 (74), 10.1 (72) | 12.7 (121), 12.1 (118) → 11.9 (115), 11.2 (113) | 30.2 (189), n/r → 30.1 (178), 30.1 (174) | 122.0 (406), 115.5 (401) → 120.2 (358), 120.9 (360) |
| Proof | 6.6 (18), 6.9 (18) → 10.6 (13), 10.6 (13) | 10.2 (18), 13.4 (18) → 20.6 (15), 15.4 (14) | 59.0 (36), n/r → 24.8 (14), 27.0 (13) | 26.2 (27), 21.5 (24) → 18.7 (14), 21.0 (14) |
| Pickups | 7.3 (13), 7.2 (13) → 10.3 (10), 10.5 (10) | 21.6 (16), 21.5 (13) → 18.6 (9), 19.7 (10) | 291.3 (13), n/r → 166.9 (11), 134.8 (10) | 27.6 (19), 29.4 (16) → 23.0 (10), 18.2 (9) |
| Master & QC | 0.1 (9), 0.1 (9) → 0.1 (9), 0.1 (9) | 1.8 (9), 2.2 (9) → 0.6 (9), 0.5 (9) | n/r, n/r → 1.1 (9), 1.0 (10) | 7.3 (9), 5.9 (9) → 1.2 (9), 4.6 (10) |
| Delivery | 0.1 (10), 0.1 (10) → 0.1 (10), 0.1 (10) | 1.2 (10), 1.5 (10) → 0.3 (10), 0.3 (10) | n/r, n/r → 0.6 (10), 0.6 (10) | 5.8 (10), 6.8 (10) → 0.8 (10), 0.8 (10) |
| Settings | 0.2 (30), 0.2 (23) → 5.1 (35), 5.1 (35) | 1.7 (23), 1.5 (23) → 5.2 (35), 5.1 (27) | n/r, n/r → 5.3 (39), 5.2 (25) | 5.9 (23), 6.3 (30) → 5.2 (35), 5.2 (33) |

The last answer is now often one the page made on its own, after it was usable: a check that the saved project changed every 5 s (`TracksStamp`, `useTrackFreshness`), the Booth's polls, and delayed reads at about 5 and 10 s. It is not a load time (Production at 1 hour is 0.1 s of its own reads, not 12.3 s). So the table below takes the page's own reads only, as `page_times.py` now prints them ("Page reads end"): the last answer to a call asked within 4.5 s of the press, or within 1.5 s of an earlier such call's answer, with `TracksStamp`, `DawProjectState` and the `Bootstrap` of the Booth's 4 s poll left out. Schedule's first visit (2.7 to 3.6 s) is one `ManuscriptChapters` re-read asked about 3 s after the press; its other reads end within 1 s. These cells apply that function to this run's logs, taking `ui.nav` as the press. Seconds, first visit \| second visit:

| Page | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Production | 0.1 \| 0.1 | 0.5 \| 0.6 | 1.0 \| 0.9 | 1.3 \| 1.3 |
| Schedule | 3.2 \| 0.0 | 2.7 \| 0.2 | 3.1 \| 0.4 | 3.6 \| 0.6 |
| Script | 0.4 \| 0.2 | 0.8 \| 0.5 | 1.4 \| 0.9 | 1.3 \| 0.5 |
| Story Bible | 0.1 \| 0.1 | 0.2 \| 0.2 | 0.3 \| 0.3 | 0.4 \| 0.4 |
| Booth | 0.6 | 2.2 | 3.4 | 1.0 |
| Editing | 1.4 \| 0.8 | 11.9 \| 11.1 | 28.9 \| 28.2 | 119.1 \| 120.9 |
| Proof | 0.5 \| 0.5 | 5.9 \| 5.7 | 14.0 \| 13.5 | 6.3 \| 5.9 |
| Pickups | 0.2 \| 0.2 | 3.5 \| 5.3 | 71.8 \| 49.1 | 4.5 \| 4.6 |
| Master & QC | 0.0 \| 0.0 | 0.3 \| 0.3 | 0.5 \| 0.5 | 0.9 \| 0.9 |
| Delivery | 0.0 \| 0.0 | 0.3 \| 0.2 | 0.5 \| 0.5 | 0.7 \| 0.8 |
| Settings | 0.2 \| 0.2 | 0.3 \| 0.3 | 0.4 \| 0.4 | 0.5 \| 0.6 |

The slowest of those calls on each first visit, as the page waited for it, in seconds:

| Page, first visit | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| Production | `PickupsOpenCount` 0.09 | `PickupsOpenCount` 0.51 | `FindingsList` 1.00 | `PickupsOpenCount` 1.35 |
| Schedule | `ManuscriptChapters` 0.08 | `PickupsOpenCount` 0.36 | `PickupsList` 0.68 | `PickupsOpenCount` 0.83 |
| Script | `CreditsSetupState` 0.29 | `PickupsOpenCount` 0.46 | `PickupsOpenCount` 0.75 | `ManuscriptChapters` 0.60 |
| Story Bible | `GuideTypes` 0.04 | `PickupsOpenCount` 0.15 | `PickupsOpenCount` 0.28 | `PickupsOpenCount` 0.43 |
| Booth | `ChapterTrackMapList` 0.30 | `Bootstrap` 1.01 | `PickupsOpenCount` 1.57 | `PickupsOpenCount` 0.93 |
| Editing | `WorkspacePeaks` 0.46 | `WorkspaceTakes` 1.19 | `WorkspaceTakes` 2.11 | `WorkspaceTakes` 0.95 |
| Proof | `PickupsList` 0.21 | `PickupsList` 2.07 | `PickupsOpenCount` 7.89 | `PickupsOpenCount` 3.66 |
| Pickups | `PickupsOpenCount` 0.21 | `PickupsOpenCount` 3.52 | `PickupsOpenCount` 71.40 | `PickupsOpenCount` 4.49 |
| Master & QC | `DeliveryProfiles` 0.04 | `PickupsOpenCount` 0.29 | `PickupsOpenCount` 0.54 | `PickupsOpenCount` 0.93 |
| Delivery | `PickupsOpenCount` 0.05 | `PickupsOpenCount` 0.27 | `PickupsOpenCount` 0.55 | `PickupsOpenCount` 0.72 |
| Settings | `ChapterSyncState` 0.09 | `WindowZoom` 0.23 | `PickupsOpenCount` 0.40 | `PickupsOpenCount` 0.54 |

- At a launch the chapter list first answers after 1.3 to 2.3 s at every size (13.6 to 13.9 s at 300 chapters before), and the first reads end at about 6 s.
- **Pickups at 40 hours** finishes now (it did not within 15 minutes before): its own reads end after 72 s on the first visit and 49 s on the second, with one `PickupsOpenCount` waiting 71 s for an answer the host gives in 176 ms. A timer's `TracksStamp`, asked at 48 s, then waited 87 s for a 0.1 ms read, so the app went quiet only after 167 s (135 s on the second visit). The findings list the page reads is 7.5 MB at this size (3.3 MB at 300 chapters, where the page's reads end in 5 s). Whether the time goes in drawing the page or in moving answers into the webview was not traced.
- **Editing** reads every chapter's waveform in the background, one at a time (`usePrefetchPeaks`): 106 `WorkspacePeaks` calls at 40 hours and 302 at 300 chapters, 30 s and 120 s of reads after the page opens. `WorkspacePeaks` warm costs 4, 28, 62 and 160 ms from 1 hour to 300 chapters, so the whole read grows about with the square of the chapters. The seeded takes are 2 s files: on a real book the 16 MB budget stops the prefetch at about 22 hours of audio, and each first read also decodes the audio ([the waveform table](#the-editing-waveform-time-to-the-first-peaks-4042)).
- Editing also sends its `WorkspaceTakes` calls together (40 a visit up to 40 hours); at 40 hours each waits about 2 s against 77 ms alone.

### What to fix next

Ranked by the wait a narrator meets, longest first. Background work with no measured wait comes after.

| Rank | What | Measured | First thing to do |
| --- | --- | --- | --- |
| 1 | Pickups and Proof on a book with many findings | 40 h: the page's own reads end after 72 s (Pickups) and 14 s (Proof); calls the host answers in under 0.2 s wait 8 to 71 s | Trace the page on a production build at 40 h; then ask for the findings the page shows, by chapter and count ([#3812](https://github.com/countrymanprime/narration-studio/issues/3812)) |
| 2 | Voice choice on a slow link ([#3657](https://github.com/countrymanprime/narration-studio/issues/3657)) | Two link delays in a row: about 2 s at 1 s, 6 s at 3 s | Draw the choice at once, and have the arm's answer carry the state so the second read is not needed |
| 3 | The 3 s wait on a slow link ([#3647](https://github.com/countrymanprime/narration-studio/issues/3647)) | The state read reports "not answering" at a 3 s delay | Decide how long this read waits. It is in `keepsShortWait` on purpose (a late answer to a poll holds up the next one), so the read after a choice may need to be told apart from the poll |
| 4 | Booth first reads | 2.2 s at 17 h and 3.4 s at 40 h (0.6 and 1.0 s at 1 h and 300 chapters) | Find which of the Booth's calls wait, and on what |
| 5 | `WorkspaceTakes` on Editing | Each waits about 2 s at 40 h, 1 s at 17 h | Ask for a page's takes in one call |
| 6 | `PickupsOpenCount` | 76, 176, 274 ms warm at 17 h, 40 h, 300 chapters, on every page change; the slowest call of most visits | Keep the count, or the built list, until its inputs change |
| 7 | The four shared reads at 300 chapters ([#3814](https://github.com/countrymanprime/narration-studio/issues/3814), [#3863](https://github.com/countrymanprime/narration-studio/issues/3863)) | 221 to 297 ms warm, asked several times at a launch | Share one computed result between them |
| 8 | Editing's waveform prefetch and `WorkspacePeaks` (background) | 120 s of reads after opening at 300 chapters, 30 s at 40 h | Make one chapter's peaks read independent of the book's size; prefetch a few neighbours only |
| 9 | `WorkspaceAlignment` | 52 ms warm at 40 h, 118 at 300 chapters; slower than on 2026-11-20 | Bisect the change |

Not measured in this run: Windows and WebView2, a real REAPER, a real recogniser's results or real audio, a cold operating-system file cache, the mock page bench (`page-bench.mjs`), and the retention passes.

### After: the other chapters' waveforms are read only while the host is idle (#4350)

2026-12-24, same container and seeded books. Every chapter is still read, nearest first, as the owner chose in #3773. A background read now starts only when the page has had no host call out for 100 ms (`whenHostIdle`).

40 chapters of 20-minute recordings (`--chapters 40 --audio 20`), nothing decoded yet: Editing is opened and **Next chapter** pressed five times while the background read runs. Waits of every host call but `WorkspacePeaks`, about 490 a run, one figure for each of two runs:

| Build | Summed wait, s | p90, ms | Peaks reads | Last peaks answer, s |
| - | - | - | - | - |
| Before: every chapter, 150 ms apart | 207, 234 | 935, 1048 | 42 | 26, 31 |
| Only the neighbouring chapters (tried, not kept) | 173, 195 | 709, 807 | 8 | 26, 26 |
| After: every chapter, while idle | 154, 149 | 622, 617 | 42 | 31, 30 |

`page_times.py`, first visit to Editing, before → after:

| | 1 h | 17 h | 40 h | 300 chapters |
| - | - | - | - | - |
| `WorkspacePeaks` calls | 6 → 6 | 47 → 47 | 106 → 106 | 303 → 303 |
| Their summed wait, s | 1.0 → 0.8 | 4.1 → 2.8 | 10.1 → 7.2 | 49.6 → 45.8 |
| Every call's summed wait, s | 12.9 → 15.2 | 35.4 → 31.0 | 63.9 → 60.2 | 55.9 → 52.2 |
| Last answer after the press, s | 10.2 → 10.1 | 11.1 → 15.3 | 25.9 → 35.5 | 95.6 → 122.7 |

So the whole book takes longer to read. In the 40-chapter load above, the narrator's other reads waited no longer. In the `page_times.py` visits, the calls other than peaks (every call less peaks) went from 11.9 to 14.4 s at 1 hour, 31.3 to 28.2 s at 17 hours, 53.8 to 53.0 s at 40 hours and 6.3 to 6.4 s at 300 chapters; these are single visits, so the 1 hour rise was not told apart from noise. On these `--size` books the page refuses most `WorkspacePeaks` answers and reads them again on a later visit ([#4364](https://github.com/countrymanprime/narration-studio/issues/4364)).

With the 20-chapter book read through, a step or a jump to any chapter needs no read, as before.

Limits: a decode already started is not interrupted, so a call made just after one started still shares the processor with it; a call out for more than 20 s no longer holds the background back; only the page's own calls are counted, not work the host does by itself; on a slow DAW link the background read waits longer. The other half of ranking row 8, a peaks read whose cost does not grow with the book, is still open (#3767).

Not measured: Windows, a real REAPER, real speech audio.

## The chapter list without paragraph ids (#3811)

`ManuscriptChapters` no longer carries `paragraphIds`. `ManuscriptParagraphIDs` answers them, and only a page that names a line reads it (Script, the Story Bible, Proof, the recording check, Settings' retail sample, and a Booth link that names a line). The store holds the answer until a job ends or the text changes.

Host reads, the same seeded books before and after, `reads --runs 3` (middle run's warm median, ms; bytes), linux/amd64, 4 CPUs:

| Book | `ManuscriptChapters` bytes, before → after | warm ms, before → after | `ManuscriptParagraphIDs` bytes, warm ms |
| - | - | - | - |
| 1 h (3 chapters) | 4,803 → 1,266 | 3.5 → 3.5 | 3,484, 0.2 |
| 17 h (44) | 64,200 → 12,816 | 48 → 43 | 51,085, 2.3 |
| 40 h (103) | 149,698 → 29,461 | 104 → 99 | 119,584, 5.9 |
| 300 chapters of 6 paragraphs | 140,345 → 84,809 | 256 → 196 | 53,701, 2.7 |

Host calls and answer KB per page on the mock (`page-bench.mjs --hours 17,40 --runs 1`). The mock's synthetic book gave its chapters no paragraph ids before this change, so the "before" build was given them, as the host sent them. Its milliseconds say nothing about the host and are left out.

| Page | Mode | 17 h calls / KB, before → after | 40 h calls / KB, before → after |
| - | - | - | - |
| Production | cold | 50 / 208 → 50 / 164 | 50 / 348 → 50 / 242 |
| Schedule | cold | 26 / 139 → 26 / 94 | 26 / 225 → 26 / 119 |
| Booth | cold | 64 / 206 → 64 / 161 | 64 / 292 → 64 / 186 |
| Editing | cold | 60 / 323 → 60 / 279 | 60 / 409 → 60 / 304 |
| Pickups | cold | 34 / 139 → 34 / 94 | 34 / 225 → 34 / 119 |
| Master & QC | cold | 31 / 152 → 31 / 108 | 31 / 238 → 31 / 133 |
| Delivery | cold | 29 / 148 → 29 / 104 | 29 / 234 → 29 / 128 |
| Settings | cold | 48 / 188 → 48 / 143 | 48 / 305 → 48 / 199 |
| Delivery | warm | 13 / 88 → 13 / 44 | 13 / 158 → 13 / 53 |
| Script | cold | 37 / 237 → 38 / 237 | 37 / 325 → 38 / 325 |
| Story Bible | cold | 36 / 152 → 37 / 152 | 36 / 238 → 37 / 238 |
| Proof | cold | 42 / 188 → 43 / 188 | 42 / 274 → 43 / 274 |
| Story Bible | warm, first visit | 19 / 39 → 20 / 83 | 19 / 39 → 20 / 144 |
| Proof | warm, first visit | 19 / 69 → 20 / 114 | 19 / 69 → 20 / 175 |

Production, Schedule, Booth, Editing, Pickups, Master & QC and Settings warm visits do not change. A page that names lines makes one more call, and its first visit reads the ids the held chapter list used to carry; later visits read neither. Not measured: Windows, WebView2, the owner's machine.

## Production counts notes from the summary (#3812)

The Production pipeline's Proof cell read `FindingsList({})` to count each chapter's notes. `FindingsSummary`'s chapter entries now carry `total` and `cleared`, and Production reads those. Host reads on the same seeded books, `reads --runs 1` (bytes, and warm median ms over 9 calls), linux/amd64, 4 CPUs:

| Book | `FindingsList({})`, no longer read by Production | `FindingsSummary` bytes, before → after | warm ms, before → after |
| - | - | - | - |
| 1 h | 218,473 | 349 → 424 | 0.3 → 0.3 |
| 17 h | 3,208,815 | 1,867 → 2,967 | 4.5 → 4.7 |
| 40 h | 7,513,762 | 4,059 → 6,634 | 10.2 → 10.9 |
| 300 chapters | 3,277,854 | 11,540 → 18,440 | 5.7 → 7.0 |

On the mock (`page-bench.mjs --hours 17,40 --runs 3 --pages Production`), whose book has only a handful of findings, Production's answers go from 164 to 160 KB cold and 91 to 88 KB warm at 17 h (242 to 239 and 145 to 141 at 40 h), with the same calls and no change in time.

Proof still reads the list. Not measured: Windows and WebView2.

## The chapter fingerprint kept between reads ([#4352](https://github.com/countrymanprime/narration-studio/issues/4352))

2026-12-25, `main` at `f02396d` against the change, same seeded books (seeded by the change's code; the seed is the same), one 4 vCPU cloud container, `host-read-bench.mjs reads`, three processes a side and book. A profile of `PickupsOpenCount` on the 40 hour and 300 chapter books showed most of its time in the recording check's chapter fingerprints: every item hashed several times (a quarter of it in `fmt`), its source file `stat`ed once an item, and the garbage that made. The change hashes without `fmt`, asks each source file once a pass, and keeps a chapter's fingerprint under a SHA-256 of exactly the item values and source identities it is made from, so a change to either is another key.

Milliseconds, first call \| warm median of 9, median over the processes:

| Binding | 1 h | 17 h | 40 h | 300 chapters |
| --- | --- | --- | --- | --- |
| `PickupsOpenCount` | 6 \| 2.4 → 5 \| 1.1 | 84 \| 30.9 → 71 \| 17.2 | 198 \| 72.7 → 164 \| 38.9 | 352 \| 155.5 → 258 \| 65.0 |
| `PickupsList` | 10 \| 3.0 → 8 \| 2.0 | 98 \| 37.6 → 90 \| 22.8 | 226 \| 91.3 → 205 \| 54.6 | 385 \| 176.6 → 328 \| 82.2 |
| `ManuscriptChapters` | 6 \| 3.2 → 5 \| 2.1 | 68 \| 40.2 → 56 \| 26.5 | 166 \| 95.2 → 130 \| 61.6 | 352 \| 181.0 → 248 \| 86.1 |
| `ProductionOverview` | 6 \| 3.5 → 6 \| 2.4 | 74 \| 44.9 → 61 \| 30.3 | 175 \| 108.3 → 139 \| 71.6 | 362 \| 199.1 → 274 \| 103.6 |
| `ChapterSyncState` | 5 \| 2.2 → 3 \| 1.3 | 58 \| 31.7 → 46 \| 17.8 | 135 \| 74.6 → 108 \| 40.8 | 361 \| 189.3 → 268 \| 100.1 |

- A warm count is 40 to 60 % cheaper at every size. It still grows with the book: what is left is mostly reading and hashing the saved project, the ledger, the findings and the manuscript, which is how a change to them is seen.
- Held in memory after every read, three runs each, MB: 17 h 16.0–19.5 → 16.3–17.4, 40 h 36.7–36.9 → 36.8–40.9, 300 chapters 47.2–57.9 → 47.4–57.9. These are one saved version of each book. The kept fingerprints are bounded at 65,536 items, and hold none of the parsed project's text.
- Not measured: the real app, Windows, a real REAPER, a book whose chapters have gaps (the seeded checks hear every word), and a book of many separate recordings (every seeded take shares one 2 s file, the best case for asking each source once).

## A host read no longer stops its twins from being shared ([#3715](https://github.com/countrymanprime/narration-studio/issues/3715))

`withCoalescedReads` answers identical reads in flight once, and took every call not on its list for a write that stops later reads joining. Twenty more reads are now on the list. The mock also hands each subscriber the current state inside the `subscribe…` call, which counted as a host event and hid the difference; a handler called before its subscribe call returns no longer counts. The real client delivers events only later.

2027-01-02, one 4 vCPU cloud container, `page-bench.mjs --runs 3`, host calls summed over the eleven pages. "Before" is `main` at `0226ff7` with only the subscribe rule, so that both sides model the real client. The counts are the same at 1, 5, 17 and 40 hours:

| Launch | Calls, before → after | Repeats (same call, same arguments) | Answers |
| - | - | - | - |
| Cold | 481 → 451 | 131 → 101 (104 at 40 h) | 13 to 14 KB less |
| Warm | 243 or 244 → 220 or 221 | 56 or 57 → 33 or 34 | 12 or 13 KB less |

- On `main` as it stands, without the subscribe rule, the mock gives 486 cold and 249 or 250 warm, before and after the twenty reads.
- No change in load time was told apart from noise: four alternated rounds at 5 hours gave medians of 7,713 → 7,747 ms cold and 2,371 → 2,401 ms warm, summed over the pages. The warm Editing cell read slower (about 70 ms) because the benchmark starts watching after the click returns; timed in the page from the click, 20 runs a side, the last change was at 190 → 201 ms and the Booth's at 1,077 → 1,077 ms.
- Still repeated: `dawChoice` (39 across the cold loads), `dawCapabilities`, `recorderState`, and reads asked again after the first answered.
- Not measured: Windows, WebView2, a real REAPER, the owner's book.
