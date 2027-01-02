package transcript

// The project's own word equivalences, TranscriptCompare/equivalences.csv (#2808): listed, added to, removed from and put
// back. The file may be edited by hand, so a change touches only its own group's lines: comments, the other lines, their
// order and their line breaks stay.

import (
	"bytes"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"desktop/internal/compare"
	"desktop/internal/persist"
)

const equivalencesHeader = "# Transcript Compare - custom word equivalences\n# One comma-separated group per line.\n"

// EquivalencePair is one group of the file: the script's word (the group's first) and what is also accepted for it.
type EquivalencePair struct {
	Written string   `json:"written"`
	Heard   []string `json:"heard"`
}

// EquivalenceAdded answers an add: Added is false when the two already compare as one word, and then there is nothing to
// take back. Change is what UndoEquivalence takes.
type EquivalenceAdded struct {
	Added   bool   `json:"added"`
	Written string `json:"written"`
	Heard   string `json:"heard"`
	Change  string `json:"change"`
}

// EquivalenceRemoved answers a removal: Removed is false when the file no longer held the group.
type EquivalenceRemoved struct {
	Removed bool   `json:"removed"`
	Change  string `json:"change"`
}

type equivalenceLine struct {
	at   int
	text string
}

// equivalenceChange is what takes one change back: the file before and after it, and the lines it added or removed, for
// when the file has changed again since.
type equivalenceChange struct {
	path           string
	existed        bool
	before, after  []byte
	added, removed []equivalenceLine
}

// splitLines cuts raw after each line break the parser knows (\r\n, \n or a lone \r), keeping the break on its line.
func splitLines(raw []byte) []string {
	var lines []string
	start := 0
	for i := 0; i < len(raw); i++ {
		if raw[i] == '\n' || (raw[i] == '\r' && (i+1 == len(raw) || raw[i+1] != '\n')) {
			lines = append(lines, string(raw[start:i+1]))
			start = i + 1
		}
	}
	if start < len(raw) {
		lines = append(lines, string(raw[start:]))
	}
	return lines
}

// sameGroup reports whether two groups hold the same words in the same order, in any case.
func sameGroup(a, b []string) bool {
	return slices.EqualFunc(a, b, func(x, y string) bool { return compare.PyLower(x) == compare.PyLower(y) })
}

// readEquivalences is the project's file; existed is false when there is none yet. The caller holds s.equivalences.
func (s *Service) readEquivalences() (path string, raw []byte, existed bool, err error) {
	if s.config.Project == "" {
		return "", nil, false, errNoProject
	}
	path = filepath.Join(s.config.Project, "TranscriptCompare", "equivalences.csv")
	raw, err = os.ReadFile(path)
	if os.IsNotExist(err) {
		return path, nil, false, nil
	}
	return path, raw, err == nil, err
}

// Equivalences lists the file's groups in the order of the script's word; a group written twice is listed once.
func (s *Service) Equivalences() ([]EquivalencePair, error) {
	s.equivalences.Lock()
	defer s.equivalences.Unlock()
	_, raw, _, err := s.readEquivalences()
	if err != nil {
		return nil, err
	}
	pairs := []EquivalencePair{}
	var seen [][]string
	for _, line := range splitLines(raw) {
		words := compare.EquivalenceWords(line)
		if len(words) < 2 || slices.ContainsFunc(seen, func(other []string) bool { return sameGroup(words, other) }) {
			continue
		}
		seen = append(seen, words)
		pairs = append(pairs, EquivalencePair{Written: words[0], Heard: words[1:]})
	}
	slices.SortStableFunc(pairs, func(a, b EquivalencePair) int {
		return strings.Compare(compare.PyLower(a.Written), compare.PyLower(b.Written))
	})
	return pairs, nil
}

// remember keeps change for UndoEquivalence and answers its id. The caller holds s.equivalences.
//
// +checklocks:s.equivalences
func (s *Service) remember(change equivalenceChange) string {
	if s.changes == nil {
		s.changes = map[string]equivalenceChange{}
	}
	s.lastChange++
	id := strconv.Itoa(s.lastChange)
	s.changes[id] = change
	return id
}

// comparesAsSame reports whether a comparison with tokens takes heard, said where the script has written, as no difference.
func comparesAsSame(tokens compare.Tokenizer, written, heard string) bool {
	var words []compare.Word
	for _, word := range compare.PySplit(heard) {
		words = append(words, compare.Word{Text: word})
	}
	aligned := tokens.Align(tokens.BuildChapterUnits("", []string{written}), words)
	return len(aligned.DocTokens) > 0 && !slices.ContainsFunc(aligned.Opcodes, func(op compare.Opcode) bool { return op.Tag != "equal" })
}

// AddEquivalencePair appends doc and audio as one group to TranscriptCompare/equivalences.csv. A pair a group of the file already
// holds (either order, any case, as compare.LoadEquivalenceGroups reads it) is not written again, so a second press is harmless.
func (s *Service) AddEquivalencePair(doc, audio string) (EquivalenceAdded, error) {
	none := EquivalenceAdded{Written: doc, Heard: audio}
	// A comma would start another word of the group and # a comment, so either would write a group the narrator did not mean.
	if strings.ContainsAny(doc+audio, ",#") {
		return none, sentence("%s = %s cannot be written to the equivalences file: a word there cannot hold a comma or #.", doc, audio)
	}
	if !oneWord(doc) || !oneOrTwoWords(audio) {
		return none, sentence("Type one word for Script, and one or two words for Heard as.")
	}
	// The same word in another case is already one word to the comparison, so a group of the two would change nothing.
	if compare.PyLower(doc) == compare.PyLower(audio) {
		return none, sentence("%s and %s differ only in case, which later checks already ignore.", doc, audio)
	}
	s.equivalences.Lock()
	defer s.equivalences.Unlock()
	path, raw, existed, err := s.readEquivalences()
	if err != nil {
		return none, err
	}
	if comparesAsSame(compare.NewTokenizer(compare.LoadEquivalenceGroups(string(raw))), doc, audio) {
		return none, nil
	}
	after := slices.Clone(raw)
	if !existed {
		after = []byte(equivalencesHeader)
	}
	// A file saved without a final line break (Notepad, many editors) would have the pair glued onto its last line, or swallowed by a
	// comment there (qa B1 on #2807), so the pair then starts a line of its own.
	if len(after) > 0 && after[len(after)-1] != '\n' && after[len(after)-1] != '\r' {
		after = append(after, '\n')
	}
	added := equivalenceLine{at: len(splitLines(after)), text: doc + ", " + audio + "\n"}
	after = append(after, added.text...)
	// A group the comparison cannot use is never written: it would be announced as working while checks still flag the words.
	with := compare.NewTokenizer(compare.LoadEquivalenceGroups(string(after)))
	if len(with.Tokenize(doc)) == 0 {
		return none, sentence("Checks cannot compare %s, so a pair for it would do nothing.", doc)
	}
	if !comparesAsSame(with, doc, audio) {
		return none, sentence("Checks would still flag %s heard as %s, so nothing was added. Add only the part that was heard wrong, as one word.", doc, audio)
	}
	if err = os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return none, err
	}
	if err = persist.WriteFile(path, after, 0o600); err != nil {
		return none, err
	}
	none.Added = true
	none.Change = s.remember(equivalenceChange{path: path, existed: existed, before: raw, after: after, added: []equivalenceLine{added}})
	return none, nil
}

// AddEquivalenceWords is AddEquivalencePair for words the narrator typed: the spaces around and between them are theirs to get wrong.
func (s *Service) AddEquivalenceWords(written, heard string) (EquivalenceAdded, error) {
	return s.AddEquivalencePair(strings.TrimSpace(written), strings.Join(strings.Fields(heard), " "))
}

// RemoveEquivalence takes the group of written and heard out of the file, every line that holds it. A group the file no
// longer holds (it was edited by hand meanwhile) is not an error.
func (s *Service) RemoveEquivalence(written string, heard []string) (EquivalenceRemoved, error) {
	wanted := append([]string{written}, heard...)
	s.equivalences.Lock()
	defer s.equivalences.Unlock()
	path, raw, existed, err := s.readEquivalences()
	if err != nil {
		return EquivalenceRemoved{}, err
	}
	var kept []string
	var removed []equivalenceLine
	for at, line := range splitLines(raw) {
		if sameGroup(compare.EquivalenceWords(line), wanted) {
			removed = append(removed, equivalenceLine{at: at, text: line})
		} else {
			kept = append(kept, line)
		}
	}
	if len(removed) == 0 {
		return EquivalenceRemoved{}, nil
	}
	after := []byte(strings.Join(kept, ""))
	if err = persist.WriteFile(path, after, 0o600); err != nil {
		return EquivalenceRemoved{}, err
	}
	change := s.remember(equivalenceChange{path: path, existed: existed, before: raw, after: after, removed: removed})
	return EquivalenceRemoved{Removed: true, Change: change}, nil
}

// UndoEquivalence takes back one add or removal. While the file is as that change left it, it goes back byte for byte; once
// it has changed again, only the change's own lines are taken out or put back where they were.
func (s *Service) UndoEquivalence(id string) error {
	s.equivalences.Lock()
	defer s.equivalences.Unlock()
	change, ok := s.changes[id]
	if !ok {
		return sentence("That change to the words treated as the same can no longer be undone.")
	}
	raw, err := os.ReadFile(change.path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	switch {
	case bytes.Equal(raw, change.after) && !change.existed:
		err = os.Remove(change.path)
	case bytes.Equal(raw, change.after):
		err = persist.WriteFile(change.path, change.before, 0o600)
	default:
		err = persist.WriteFile(change.path, []byte(strings.Join(redo(splitLines(raw), change), "")), 0o600)
	}
	if err != nil {
		return err
	}
	delete(s.changes, id)
	return nil
}

// redo applies the opposite of change to lines that have changed since it: its added line goes, and its removed lines come
// back at their old places unless the group is there again.
func redo(lines []string, change equivalenceChange) []string {
	trim := func(line string) string { return strings.TrimRight(line, "\r\n") }
	for _, added := range change.added {
		for at := len(lines) - 1; at >= 0; at-- {
			if trim(lines[at]) == trim(added.text) {
				lines = slices.Delete(lines, at, at+1)
				break
			}
		}
	}
	there := slices.Clone(lines)
	for _, removed := range change.removed {
		words := compare.EquivalenceWords(removed.text)
		if slices.ContainsFunc(there, func(line string) bool { return sameGroup(compare.EquivalenceWords(line), words) }) {
			continue
		}
		at := min(removed.at, len(lines))
		// Neither the line before nor the one put back may run into the next.
		if at > 0 && trim(lines[at-1]) == lines[at-1] {
			lines[at-1] += "\n"
		}
		text := removed.text
		if at < len(lines) && trim(text) == text {
			text += "\n"
		}
		lines = slices.Insert(lines, at, text)
	}
	return lines
}
