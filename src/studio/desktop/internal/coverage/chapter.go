// Package coverage is the recording-coverage analysis Go service
// (docs/utilities/recording-coverage.md). For one
// manuscript chapter and its narrator-confirmed track, it builds the list of
// played items from the saved REAPER project only (never live REAPER state),
// seeds each item's words from the analysis evidence cache, runs the Transcript
// Compare sidecar's --coverage mode with real progress and cancel,
// stores the words the run produced back into the cache, and writes one
// analysis ledger record per run. The sidecar reports counts; this
// package reads them back and applies the narrator's thresholds on read.
//
// It never changes the project, the manuscript or a chapter status: it reads
// the saved .rpp, the manuscript and the audio, and writes only under the
// project's <app>/analysis folder.
//
// Comments here name decisions by their labels (D1, Q3, MC1 and so on); the table is
// in docs/utilities/recording-coverage.md under Decisions.
package coverage

import (
	"crypto/sha256"
	"desktop/internal/chaptername"
	"desktop/internal/creditsid"
	"encoding/hex"
	"fmt"
)

// ChapterBasis is the manuscript side of a coverage result: which document and
// chapter it measured, and a hash of the text it measured against. Chapter ids
// are positional and reset on re-import (manuscript.resetDerived), and a text
// edit keeps the id, so a result is current only while both the document id and
// the hash still match.
type ChapterBasis struct {
	DocumentID string
	ChapterID  string
	Title      string
	// Heading is the chapter's name as the app shows it, title and subtitle (`chaptername.HeadingName`); empty for the credits.
	Heading string
	Hash    string
}

// chapterBasis reads chapterID out of a loaded canonical manuscript (the map
// manuscript.Service.Load returns). A chapter that is missing, has no
// paragraphs or is not narration (Front Matter and reference sections are
// not targets) is an UnknownError.
func chapterBasis(data map[string]any, chapterID string) (ChapterBasis, error) {
	return indexManuscript(data).basis(chapterID)
}

// manuscriptIndex is a loaded manuscript with its chapters and their paragraphs found by chapter id, from one sweep. A read
// of every chapter takes one, where chapterBasis per chapter swept the whole book's paragraphs for each (issue 3801).
type manuscriptIndex struct {
	documentID string
	chapters   map[string]map[string]any
	paragraphs map[string][]map[string]any
}

func indexManuscript(data map[string]any) manuscriptIndex {
	index := manuscriptIndex{chapters: map[string]map[string]any{}, paragraphs: map[string][]map[string]any{}}
	index.documentID, _ = data["documentId"].(string)
	chapters, _ := data["chapters"].([]any)
	for _, raw := range chapters {
		chapter, _ := raw.(map[string]any)
		id, _ := chapter["id"].(string)
		if _, seen := index.chapters[id]; !seen && id != "" { // the first chapter with an id answers for it
			index.chapters[id] = chapter
		}
	}
	paragraphs, _ := data["paragraphs"].([]any)
	for _, raw := range paragraphs {
		paragraph, _ := raw.(map[string]any)
		owner, _ := paragraph["chapterId"].(string)
		index.paragraphs[owner] = append(index.paragraphs[owner], paragraph)
	}
	return index
}

func (index manuscriptIndex) basis(chapterID string) (ChapterBasis, error) {
	if index.documentID == "" {
		return ChapterBasis{}, unknown(ReasonNoManuscript, "import a manuscript before checking a recording")
	}
	chapter, ok := index.chapters[chapterID]
	if !ok {
		return ChapterBasis{}, unknown(ReasonChapterNotFound, fmt.Sprintf("chapter %s is not in the manuscript", chapterID))
	}
	if kind, _ := chapter["contentKind"].(string); kind != "" && kind != "narration" {
		return ChapterBasis{}, unknown(ReasonNotNarration, fmt.Sprintf("chapter %s is not a narration chapter", chapterID))
	}
	title, _ := chapter["title"].(string)
	subtitle, _ := chapter["subtitle"].(string)

	hash := sha256.New()
	write := func(part string) { _, _ = fmt.Fprintf(hash, "%d:%s", len(part), part) }
	write(chapterID)
	write(title)
	write(subtitle)
	paragraphs := index.paragraphs[chapterID]
	for _, paragraph := range paragraphs {
		id, _ := paragraph["id"].(string)
		text, _ := paragraph["text"].(string)
		write(id)
		write(text)
	}
	if len(paragraphs) == 0 {
		return ChapterBasis{}, unknown(ReasonChapterNotFound, fmt.Sprintf("chapter %s has no paragraphs", chapterID))
	}
	return ChapterBasis{DocumentID: index.documentID, ChapterID: chapterID, Title: title, Heading: chaptername.HeadingName(title, optionalText(chapter["subtitle"])), Hash: hex.EncodeToString(hash.Sum(nil))}, nil
}

// optionalText is a manuscript field that may be missing: nil then, so a title's own line break still gives the subtitle.
func optionalText(value any) *string {
	if text, ok := value.(string); ok {
		return &text
	}
	return nil
}

func findChapter(data map[string]any, chapterID string) (map[string]any, bool) {
	chapters, _ := data["chapters"].([]any)
	for _, raw := range chapters {
		chapter, _ := raw.(map[string]any)
		if id, _ := chapter["id"].(string); id == chapterID && chapterID != "" {
			return chapter, true
		}
	}
	return nil, false
}

// creditsBasis is a credits row's basis, the rendered text rather than manuscript paragraphs: title and text
// are the same first-of-kind template render the Home row and the teleprompter show, so a
// template edit that changes either changes the hash and makes a stored result stale, exactly as an edited
// manuscript paragraph does for chapterBasis. documentID is the current manuscript's own documentId, not a fixed
// "credits" placeholder: a credits row's confirmed track link lives in the same chapter-track-map.json as every
// manuscript chapter's (evidence.MappingStore keeps one active document's links at a time), told apart by
// ChapterID alone.
func creditsBasis(documentID, kind, title, text string) ChapterBasis {
	hash := sha256.New()
	write := func(part string) { _, _ = fmt.Fprintf(hash, "%d:%s", len(part), part) }
	write(kind)
	write(title)
	write(text)
	return ChapterBasis{DocumentID: documentID, ChapterID: creditsid.ID(kind), Title: title, Hash: hex.EncodeToString(hash.Sum(nil))}
}
