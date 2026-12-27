// What replacing a manuscript does, said the same wherever it is announced (#4929; the designer's sentence). The list is the host's
// `derivedPaths` (internal/manuscript/service.go): its test fails when a path is added that nobody has set against these words.
export const REPLACE_CLEARS =
  'clears everything made from it: the Story Bible and its voice references, notes, bookmarks, marks, script prep, the pickup list, statuses, editing records, recording checks, Proof findings, comparison results, vocabulary hints, words treated as the same, which rendered file each chapter uses, and the links to chapter tracks. The audio in REAPER and your rendered files are not changed. This cannot be undone.';

// Clear project data deletes more than a replace: the manuscript itself and two things of the narrator's own (#4934; the host's
// `clearOnlyPaths`, under the same test).
export const CLEAR_DATA_SAYS = `This deletes the manuscript, your voice samples and your dictionary, and ${REPLACE_CLEARS.replace('This cannot be undone.', 'Settings stay. This cannot be undone.')}`;
