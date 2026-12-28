package editlog

import (
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"desktop/internal/persist"
)

// AcceptedVersion is the newest accepted.json version this package reads or writes. A file is written as version 2 only while
// it keeps a word said and not in the script, so an older app refuses that file instead of keeping it aside.
const AcceptedVersion = 2

// acceptedWhat names the file for the narrator in a persist notice or an error.
const acceptedWhat = "accepted words"

// MaxKeys is the most words one Accept or Unaccept names: more than any chapter's flags.
const MaxKeys = 5000

// Why an accepted word is stale.
const (
	// StaleParagraphMissing means the word's line is no longer in its chapter.
	StaleParagraphMissing = "paragraph_missing"
	// StaleWordMissing means the line is there but has fewer words than the ordinal.
	StaleWordMissing = "word_missing"
	// StaleTextChanged means the word at the ordinal is not the word that was accepted.
	StaleTextChanged = "text_changed"
)

// AcceptedFile is where a project's accepted words are kept.
func AcceptedFile(project string) string {
	return filepath.Join(Dir(project), "accepted.json")
}

// AcceptedWord is one accepted word as stored: a flagged word the narrator said that way on purpose ("It is right", "Keep
// this addition"), so it is no longer flagged. Text is the word as it was when accepted.
type AcceptedWord struct {
	ChapterID   string    `json:"chapterId"`
	ParagraphID string    `json:"paragraphId"`
	Ordinal     int       `json:"ordinal"`
	Text        string    `json:"text"`
	AcceptedAt  time.Time `json:"acceptedAt"`
}

// Accepted is an accepted word as the UI gets it: its key (`paragraphId:ordinal`), where its line is now, and whether it is
// stale. A stale word is not accepted: its flag shows again.
type Accepted struct {
	Key         string    `json:"key"`
	ParagraphID string    `json:"paragraphId"`
	Ordinal     int       `json:"ordinal"`
	Text        string    `json:"text"`
	AcceptedAt  time.Time `json:"acceptedAt"`
	// At is where an added word (key `paragraphId:xN`) was heard, which is what keeps it: the page matches it on this and the
	// text, never on N. Nil for a word of the script.
	At *SaidAt `json:"at,omitempty"`
	// Paragraph is the line's index in the manuscript, or nil when the line is gone.
	Paragraph   *int   `json:"paragraph"`
	Stale       bool   `json:"stale"`
	StaleReason string `json:"staleReason,omitempty"`
}

// AcceptedWords is one chapter's accepted words in reading order.
type AcceptedWords struct {
	ChapterID string     `json:"chapterId"`
	Words     []Accepted `json:"words"`
}

// AcceptedChange is what Accept and Unaccept answer: the chapter's words after the call, and the keys the call changed
// (empty when every key already was, or was not, accepted).
type AcceptedChange struct {
	AcceptedWords
	Changed []string `json:"changed"`
}

// Config is what a Service needs.
type Config struct {
	// Project is the project folder; empty means no project is open, and nothing is saved.
	Project string
	// Manuscript reads the current manuscript; an error reads as an empty one, so every record shows stale.
	Manuscript func() (Book, error)
	// Reporter tells the narrator about a file that cannot be read; nil only logs nothing.
	Reporter *persist.Reporter
}

type acceptedFile struct {
	SchemaVersion int            `json:"schemaVersion"`
	Words         []AcceptedWord `json:"words"`
	Said          []acceptedSaid `json:"said,omitempty"`
}

// acceptedSaid is an added word kept as read, as stored: what was heard and where. Ordinal is the N its key had.
type acceptedSaid struct {
	ChapterID   string `json:"chapterId"`
	ParagraphID string `json:"paragraphId"`
	SaidCut
	AcceptedAt time.Time `json:"acceptedAt"`
}

// Service reads and writes a project's Editing records. It holds no state of its own, so the host builds one per call; the
// read-modify-write of one file is serialised by lockFile.
type Service struct {
	config Config
	now    func() time.Time
}

// New returns the service for config.
func New(config Config) *Service {
	return &Service{config: config, now: time.Now}
}

// List returns a chapter's accepted words in reading order, each checked against the current manuscript.
func (s *Service) List(chapterID string) (AcceptedWords, error) {
	result := AcceptedWords{ChapterID: chapterID, Words: []Accepted{}}
	if s.config.Project == "" {
		return result, nil
	}
	unlock := lockFile(AcceptedFile(s.config.Project))
	defer unlock()
	file, err := s.readAccepted()
	if err != nil {
		return result, err
	}
	result.Words = resolveChapter(file, chapterID, s.manuscript())
	return result, nil
}

// Accept records words of a chapter as accepted. Every key must name a word of the chapter's current text, and every said
// word a paragraph of the chapter and a place in its audio, or nothing is saved. A key already accepted (with the same text) is not recorded twice; Changed lists only the new ones.
func (s *Service) Accept(chapterID string, keys []string, said ...SaidWord) (AcceptedChange, error) {
	if s.config.Project == "" {
		return AcceptedChange{}, errors.New("save the project first")
	}
	var parsed []wordKey
	var err error
	if len(keys) > 0 || len(said) == 0 {
		if parsed, err = parseKeys(keys); err != nil {
			return AcceptedChange{}, err
		}
	}
	book := s.manuscript()
	if !hasChapter(book, chapterID) {
		return AcceptedChange{}, errors.New("that chapter is not in the manuscript")
	}
	texts := make([]string, len(parsed))
	for index, key := range parsed {
		line, ok := findLine(book, chapterID, key.paragraphID)
		if !ok {
			return AcceptedChange{}, errors.New("that word is not in this chapter")
		}
		words := wordsOf(line.Text)
		if key.ordinal >= len(words) {
			return AcceptedChange{}, errors.New("that word is past the end of its line")
		}
		texts[index] = words[key.ordinal]
	}
	added, err := keptSaid(book, chapterID, said)
	if err != nil {
		return AcceptedChange{}, err
	}
	unlock := lockFile(AcceptedFile(s.config.Project))
	defer unlock()
	file, err := s.readAccepted()
	if err != nil {
		return AcceptedChange{}, err
	}
	changed := []string{}
	now := s.now().UTC()
	for index, key := range parsed {
		at := -1
		for stored := range file.Words {
			if file.Words[stored].ChapterID == chapterID && file.Words[stored].ParagraphID == key.paragraphID && file.Words[stored].Ordinal == key.ordinal {
				at = stored
				break
			}
		}
		if at >= 0 && file.Words[at].Text == texts[index] {
			continue
		}
		word := AcceptedWord{ChapterID: chapterID, ParagraphID: key.paragraphID, Ordinal: key.ordinal, Text: texts[index], AcceptedAt: now}
		// A stale record of the same key gives way to the word that is there now.
		if at >= 0 {
			file.Words[at] = word
		} else {
			file.Words = append(file.Words, word)
		}
		changed = append(changed, key.key)
	}
	for _, word := range added {
		word.AcceptedAt = now
		same := slices.IndexFunc(file.Said, word.sameWord)
		if same >= 0 {
			continue
		}
		// N is only the page's running number, renumbered by every check: a key another kept word holds is not this one's to take, so
		// the new record gets the next free N. Nothing matches on N, and an Undo sends back the key answered in Changed.
		for slices.ContainsFunc(file.Said, func(other acceptedSaid) bool { return other.ChapterID == chapterID && other.key() == word.key() }) {
			word.Ordinal++
		}
		file.Said = append(file.Said, word)
		changed = append(changed, word.key())
	}
	if len(changed) > 0 {
		if err := s.writeAccepted(file); err != nil {
			return AcceptedChange{}, err
		}
	}
	return AcceptedChange{AcceptedWords: AcceptedWords{ChapterID: chapterID, Words: resolveChapter(file, chapterID, book)}, Changed: changed}, nil
}

// Unaccept removes words of a chapter from the accepted list, stale ones included, so their flags show again. A key that is
// not accepted is not an error; Changed lists only the keys removed.
func (s *Service) Unaccept(chapterID string, keys []string) (AcceptedChange, error) {
	if s.config.Project == "" {
		return AcceptedChange{}, errors.New("save the project first")
	}
	remove := make(map[string]bool, len(keys))
	scriptKeys := []string{}
	for _, key := range keys {
		if addedKey(key) {
			remove[key] = true
		} else {
			scriptKeys = append(scriptKeys, key)
		}
	}
	var parsed []wordKey
	if len(scriptKeys) > 0 || len(remove) == 0 {
		var err error
		if parsed, err = parseKeys(scriptKeys); err != nil {
			return AcceptedChange{}, err
		}
	}
	unlock := lockFile(AcceptedFile(s.config.Project))
	defer unlock()
	file, err := s.readAccepted()
	if err != nil {
		return AcceptedChange{}, err
	}
	for _, key := range parsed {
		remove[key.key] = true
	}
	changed := []string{}
	kept := make([]AcceptedWord, 0, len(file.Words))
	for _, word := range file.Words {
		key := keyOf(word.ParagraphID, word.Ordinal)
		if word.ChapterID == chapterID && remove[key] {
			changed = append(changed, key)
			continue
		}
		kept = append(kept, word)
	}
	file.Words = kept
	file.Said = slices.DeleteFunc(file.Said, func(word acceptedSaid) bool {
		if word.ChapterID != chapterID || !remove[word.key()] {
			return false
		}
		changed = append(changed, word.key())
		return true
	})
	if len(changed) > 0 {
		if err := s.writeAccepted(file); err != nil {
			return AcceptedChange{}, err
		}
	}
	return AcceptedChange{AcceptedWords: AcceptedWords{ChapterID: chapterID, Words: resolveChapter(file, chapterID, s.manuscript())}, Changed: changed}, nil
}

type wordKey struct {
	key         string
	paragraphID string
	ordinal     int
}

func keyOf(paragraphID string, ordinal int) string {
	return paragraphID + ":" + strconv.Itoa(ordinal)
}

// parseKeys reads `paragraphId:ordinal` keys: an ordinal in plain decimal, no sign and no leading zero, so one word has one
// key. A key named twice is read once.
func parseKeys(keys []string) ([]wordKey, error) {
	if len(keys) == 0 {
		return nil, errors.New("choose a word first")
	}
	if len(keys) > MaxKeys {
		return nil, fmt.Errorf("at most %d words can be changed at once", MaxKeys)
	}
	seen := make(map[string]bool, len(keys))
	parsed := make([]wordKey, 0, len(keys))
	for _, key := range keys {
		cut := strings.LastIndexByte(key, ':')
		if cut <= 0 {
			return nil, errors.New("that is not a word of the script")
		}
		digits := key[cut+1:]
		ordinal, err := strconv.Atoi(digits)
		if err != nil || ordinal < 0 || digits != strconv.Itoa(ordinal) {
			return nil, errors.New("that is not a word of the script")
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		parsed = append(parsed, wordKey{key: key, paragraphID: key[:cut], ordinal: ordinal})
	}
	return parsed, nil
}

// manuscript reads the current manuscript; one that cannot be read is an empty one.
func (s *Service) manuscript() Book {
	if s.config.Manuscript == nil {
		return Book{}
	}
	book, err := s.config.Manuscript()
	if err != nil {
		return Book{}
	}
	return book
}

func hasChapter(book Book, chapterID string) bool {
	for _, id := range book.Chapters {
		if id == chapterID {
			return true
		}
	}
	return false
}

func findLine(book Book, chapterID, paragraphID string) (Line, bool) {
	for _, line := range book.Lines {
		if line.ID == paragraphID && line.ChapterID == chapterID {
			return line, true
		}
	}
	return Line{}, false
}

// resolve checks one stored word against the current manuscript. A word is accepted only while the same text is at the same
// ordinal of the same line; anything else is stale and is never moved to a neighbour.
func resolve(word AcceptedWord, book Book) Accepted {
	result := Accepted{Key: keyOf(word.ParagraphID, word.Ordinal), ParagraphID: word.ParagraphID, Ordinal: word.Ordinal, Text: word.Text, AcceptedAt: word.AcceptedAt}
	line, ok := findLine(book, word.ChapterID, word.ParagraphID)
	if !ok {
		result.Stale, result.StaleReason = true, StaleParagraphMissing
		return result
	}
	index := line.Index
	result.Paragraph = &index
	words := wordsOf(line.Text)
	switch {
	case word.Ordinal >= len(words):
		result.Stale, result.StaleReason = true, StaleWordMissing
	case words[word.Ordinal] != word.Text:
		result.Stale, result.StaleReason = true, StaleTextChanged
	}
	return result
}

// addedKey reports whether key names a word said and not in the script (`paragraphId:xN`).
func addedKey(key string) bool {
	_, digits, ok := strings.Cut(key, ":x")
	ordinal, err := strconv.Atoi(digits)
	return ok && err == nil && ordinal >= 0 && digits == strconv.Itoa(ordinal)
}

func (w acceptedSaid) key() string { return w.ParagraphID + ":x" + strconv.Itoa(w.Ordinal) }

// sameWord reports whether other is this word at this place, whatever N the page gives it now.
func (w acceptedSaid) sameWord(other acceptedSaid) bool {
	return other.ChapterID == w.ChapterID && other.ParagraphID == w.ParagraphID && other.Text == w.Text && other.ItemGUID == w.ItemGUID && math.Abs(other.Start-w.Start) < 0.05
}

// keptSaid checks the added words an accept names: each in a paragraph of the chapter, with what was heard and where.
func keptSaid(book Book, chapterID string, said []SaidWord) ([]acceptedSaid, error) {
	if len(said) > MaxKeys {
		return nil, fmt.Errorf("at most %d words can be changed at once", MaxKeys)
	}
	kept := make([]acceptedSaid, 0, len(said))
	for _, word := range said {
		paragraphID, _, _ := strings.Cut(word.Key, ":")
		_, found := findLine(book, chapterID, paragraphID)
		if !addedKey(word.Key) || !found || strings.TrimSpace(word.Text) == "" || utf8.RuneCountInString(word.Text) > MaxCutText || word.At.ItemGUID == "" {
			return nil, errors.New("the added words were not kept: where they are in the recording is not known")
		}
		ordinal, _ := strconv.Atoi(word.Key[strings.LastIndexByte(word.Key, 'x')+1:])
		kept = append(kept, acceptedSaid{ChapterID: chapterID, ParagraphID: paragraphID, SaidCut: SaidCut{Ordinal: ordinal, Text: word.Text, SaidAt: word.At}})
	}
	return kept, nil
}

// writeAccepted writes accepted.json at the version its words need; the caller holds the file's lock.
func (s *Service) writeAccepted(file acceptedFile) error {
	file.SchemaVersion = 1
	if len(file.Said) > 0 {
		file.SchemaVersion = AcceptedVersion
	}
	return writeVersioned(s.config.Reporter, AcceptedFile(s.config.Project), acceptedWhat, file)
}

// resolveChapter resolves a chapter's stored words and puts them in reading order: by line, then ordinal; a word whose line
// is gone goes last.
func resolveChapter(stored acceptedFile, chapterID string, book Book) []Accepted {
	result := []Accepted{}
	for _, word := range stored.Words {
		if word.ChapterID == chapterID {
			result = append(result, resolve(word, book))
		}
	}
	for _, word := range stored.Said {
		if word.ChapterID != chapterID {
			continue
		}
		at := word.SaidAt
		entry := Accepted{Key: word.key(), ParagraphID: word.ParagraphID, Ordinal: word.Ordinal, Text: word.Text, At: &at, AcceptedAt: word.AcceptedAt}
		if line, ok := findLine(book, chapterID, word.ParagraphID); ok {
			index := line.Index
			entry.Paragraph = &index
		} else {
			entry.Stale, entry.StaleReason = true, StaleParagraphMissing
		}
		result = append(result, entry)
	}
	at := func(word Accepted) int {
		if word.Paragraph != nil {
			return *word.Paragraph
		}
		return math.MaxInt
	}
	sort.SliceStable(result, func(i, j int) bool {
		a, b := result[i], result[j]
		if at(a) != at(b) {
			return at(a) < at(b)
		}
		if a.ParagraphID != b.ParagraphID {
			return a.ParagraphID < b.ParagraphID
		}
		return a.Ordinal < b.Ordinal
	})
	return result
}

// validAccepted reports whether a stored word keeps the rules Accept enforces; a file with one that does not is corrupt.
func validAccepted(file acceptedFile) error {
	seen := make(map[string]bool, len(file.Words))
	for _, word := range file.Words {
		if word.ChapterID == "" || word.ParagraphID == "" || strings.ContainsRune(word.ParagraphID, ':') || word.Ordinal < 0 || word.Text == "" {
			return errors.New("an accepted word breaks the file's rules")
		}
		key := word.ChapterID + "\x00" + keyOf(word.ParagraphID, word.Ordinal)
		if seen[key] {
			return errors.New("an accepted word is in the file twice")
		}
		seen[key] = true
	}
	for _, word := range file.Said {
		if word.ChapterID == "" || word.ParagraphID == "" || strings.ContainsRune(word.ParagraphID, ':') || word.Ordinal < 0 || word.Text == "" || word.ItemGUID == "" {
			return errors.New("an accepted word breaks the file's rules")
		}
	}
	return nil
}

// readAccepted reads accepted.json; the caller holds the file's lock.
func (s *Service) readAccepted() (acceptedFile, error) {
	file := acceptedFile{SchemaVersion: 1, Words: []AcceptedWord{}}
	var decoded acceptedFile
	found, err := readVersioned(s.config.Reporter, AcceptedFile(s.config.Project), acceptedWhat, AcceptedVersion, &decoded, validAccepted)
	if err != nil {
		return acceptedFile{}, err
	}
	if found && decoded.Words != nil {
		file.Words = decoded.Words
	}
	file.Said = decoded.Said
	return file, nil
}
