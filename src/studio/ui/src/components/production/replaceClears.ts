// What replacing a manuscript and Clear project data delete, said the same wherever it is announced (#4929, #4934; the designer's words).
// The lists are the host's `derivedPaths` and `clearOnlyGroups` (internal/manuscript/service.go): their tests fail when a path is added that
// nobody has set against these words.
const MADE_FROM_IT =
  'the Story Bible and its voice references, notes, bookmarks, marks, script prep, the pickup list, statuses, editing records, recording checks, Proof findings, comparison results, vocabulary hints, words treated as the same, which rendered file each chapter uses, and the links to chapter tracks';

export const REPLACE_CLEARS = `clears everything made from it: ${MADE_FROM_IT}. The audio in REAPER, your rendered files, your voice samples and your dictionary are not changed. This cannot be undone.`;

// Clear also removes the manuscript, the narrator's voice samples and dictionary, and the project's link to its REAPER file.
export const CLEAR_DATA_SAYS = `This deletes the manuscript, your voice samples and your dictionary, and clears everything made from the manuscript: ${MADE_FROM_IT}. The link to the REAPER project file is removed too; it comes back by itself if the project folder holds just one. The audio in REAPER and your rendered files are not changed. Other settings stay. This cannot be undone.`;
