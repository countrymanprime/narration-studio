package manuscript

import (
	"archive/zip"
	"desktop/internal/brand"
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/contractfile"
	"desktop/internal/recordedthrough"
)

// The payloads the manuscript bindings send to the UI, pinned for its contract tests. They come from a real import of
// a small Markdown file through the real service; random ids and timestamps are named or fixed by contractfile.Stabilize.
const contractSource = "# Chapter One<br>Down the Rabbit-Hole\nRoses are *red*,  \nviolets are **blue**.\n\nA second paragraph of the first chapter.\n\n# Chapter Two\nA short line in the second chapter.\n"

func pin(t *testing.T, name string, value any) {
	t.Helper()
	stable, err := contractfile.Stabilize(value)
	if err != nil {
		t.Fatal(err)
	}
	contractfile.Check(t, name, stable)
}

func TestContractImportJobsAndReaderPayloads(t *testing.T) {
	project := t.TempDir()
	source := filepath.Join(project, "book.md")
	if err := os.WriteFile(source, []byte(contractSource), 0o600); err != nil {
		t.Fatal(err)
	}
	service := New(project)
	job := service.Begin(source)
	beginning, err := service.State(job.ID)
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-import-selected", volatileJob(beginning))

	preview, err := service.Preview(job.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-import-preview", volatileJob(preview))

	committed, err := service.Commit(job.ID, false, Choices{})
	if err != nil || committed.Phase != "success" {
		t.Fatalf("commit = %#v, %v", committed, err)
	}
	pin(t, "manuscript-import-success", volatileJob(committed))

	chapters, err := service.Chapters()
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-chapters", chapters)
	first := chapters[0]["id"].(string)
	paragraphs, err := service.Paragraphs(first)
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-paragraphs", paragraphs)
	ids, err := service.ParagraphIDs()
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-paragraph-ids", ids)
	hits, err := service.Search("re")
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-search", hits)

	// The notes and the reader state are read only now (the Booth's notes, the migration into marks, SN-B721): the file is written as
	// the old reader left it, a note with its anchor and a line bookmark the reader state no longer sends.
	paragraphID := paragraphs[0]["id"].(string)
	notesFile := `{"notes":[{"id":"0123456789abcdef0123456789abcdef","chapter":"Chapter One","chapterId":"` + first + `","paragraph":0,"paragraphId":"` + paragraphID +
		`","text":"Check the rhyme","anchorStart":1,"anchorEnd":6,"anchorText":"oses a","createdAt":"2026-09-21T10:00:00Z"}],` +
		`"readerState":{"activeChapter":"` + first + `","activeSourceLine":2,"expandedChapters":["` + first + `"],"bookmarks":[{"id":"fedcba9876543210fedcba9876543210",` +
		`"kind":"line","chapter":"Chapter One","chapterId":"` + first + `","paragraph":0,"paragraphId":"` + paragraphID + `","createdAt":"2026-09-21T10:00:00Z"}]}}`
	if err := os.WriteFile(filepath.Join(project, brand.ProjectFolder, "manuscript-notes.json"), []byte(notesFile), 0o600); err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-notes", service.Notes(first))
	// The old chapter and line bookmarks in the file are ignored (SN-C383): the narrator's bookmarks are a project sidecar now.
	readerState := service.ReaderState()
	if _, ok := readerState["bookmarks"]; ok {
		t.Fatalf("the reader state still carries the old bookmarks: %#v", readerState)
	}
	pin(t, "manuscript-reader-state", readerState)
	status, err := service.SetChapterStatus(first, "recording")
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-chapter-status", status)

	// A chapter the recording coverage measured carries recordedFraction (docs/utilities/recording-coverage.md);
	// the others still carry none.
	service.SetRecordedFractions(func() map[string]float64 { return map[string]float64{first: 0.75} })
	measured, err := service.Chapters()
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-chapters-measured", measured)

	// A chapter with a linked track carries recordedSeconds, one without carries why not; a chapter the provider leaves out carries neither.
	service.SetRecordedFractions(nil)
	service.SetRecordedLengths(func() map[string]RecordedLength {
		return map[string]RecordedLength{first: {Seconds: 2520.5}, text(chapters[1], "id"): {Unavailable: RecordedUnlinked}}
	})
	recorded, err := service.Chapters()
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-chapters-recorded", recorded)

	// The second chapter's track is linked and empty from here on, so the host can be sure nothing is recorded on it.
	service.SetRecordedLengths(func() map[string]RecordedLength {
		return map[string]RecordedLength{first: {Seconds: 2520.5}, text(chapters[1], "id"): {}}
	})
	// A chapter the recording reaches part way carries recordedThrough, given the lengths the same payload carries; one with nothing recorded carries none.
	var given map[string]RecordedLength
	var asked []string
	service.SetRecordedThrough(func(ids []string, lengths map[string]RecordedLength) Recorded {
		given, asked = lengths, ids
		return Recorded{Through: map[string]recordedthrough.Through{first: {ParagraphID: "p-000002", Paragraph: 2, Word: 3, Percent: 62, Source: recordedthrough.SourceBooth, Confident: true}}, Nothing: map[string]bool{ids[1]: true}}
	})
	through, err := service.Chapters()
	if err != nil {
		t.Fatal(err)
	}
	if given[first].Seconds != 2520.5 || len(asked) != 2 || asked[0] != first {
		t.Fatalf("the provider was given %+v, want the payload's lengths", given)
	}
	pin(t, "manuscript-chapters-recorded-through", through)
	unmeasured, err := service.ChaptersUnmeasured()
	if err != nil {
		t.Fatal(err)
	}
	for _, chapter := range unmeasured {
		if _, ok := chapter["recordedThrough"]; ok {
			t.Fatalf("an unmeasured chapter list carries recordedThrough: %+v", chapter)
		}
	}
}

// A job's elapsed time is the only value that varies between runs.
func volatileJob(job ImportJob) ImportJob {
	job.Elapsed = 1.5
	return job
}

func TestContractReaderStateOfAManuscriptNobodyHasReadYet(t *testing.T) {
	project := t.TempDir()
	source := filepath.Join(project, "book.md")
	if err := os.WriteFile(source, []byte(contractSource), 0o600); err != nil {
		t.Fatal(err)
	}
	service := New(project)
	job := service.Begin(source)
	if _, err := service.Preview(job.ID, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Commit(job.ID, false, Choices{}); err != nil {
		t.Fatal(err)
	}
	empty := service.ReaderState()
	if _, ok := empty["bookmarks"]; ok {
		t.Fatalf("an unread reader state carries a bookmarks key: %#v", empty)
	}
	pin(t, "manuscript-reader-state-empty", empty)
	pin(t, "manuscript-notes-empty", service.Notes(""))
}

// A Word file whose heading has a title and a subtitle run together: the importer splits it and says so in the preview's notices.
func TestContractImportPreviewCarriesRepairs(t *testing.T) {
	project := t.TempDir()
	source := filepath.Join(project, "book.docx")
	file, err := os.Create(source)
	if err != nil {
		t.Fatal(err)
	}
	archive := zip.NewWriter(file)
	const ns = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`
	heading := `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>CHAPTER ONE</w:t></w:r><w:r><w:t>Bad Ideas Look Great in Neon</w:t></w:r></w:p>`
	body := `<w:p><w:r><w:t>The first line.</w:t></w:r></w:p>`
	for name, content := range map[string]string{
		"word/styles.xml":   `<w:styles ` + ns + `><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`,
		"word/document.xml": `<w:document ` + ns + `><w:body>` + heading + body + `</w:body></w:document>`,
	} {
		writer, err := archive.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := writer.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	service := New(project)
	job := service.Begin(source)
	preview, err := service.Preview(job.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-import-preview-repaired", volatileJob(preview))
}

// A plain-text heading's second line is a line of text, so its preview says the subtitle returns to the body when the narrator
// turns it off (subtitleOff "body"). The Markdown preview above pins "title".
func TestContractImportPreviewWithAPlainTextSubtitleLine(t *testing.T) {
	project := t.TempDir()
	source := filepath.Join(project, "book.txt")
	if err := os.WriteFile(source, []byte("Chapter One\n“Water finds its level.”\n\nThe rain had not stopped.\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	service := New(project)
	job := service.Begin(source)
	preview, err := service.Preview(job.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	pin(t, "manuscript-import-preview-text-subtitle", volatileJob(preview))
}
