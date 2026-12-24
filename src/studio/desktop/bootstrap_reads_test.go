package main

import (
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/brand"
	"desktop/internal/manuscript"
)

// Every settings save answers with Bootstrap, so an unchanged manuscript is parsed once; a file of a schema version the held book
// refuses still reads as an imported manuscript, never as a folder to import into (issue 3807).
func TestBootstrapParsesAnUnchangedManuscriptOnce(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, brand.ProjectFolder, "manuscript", "manuscript.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(body string) {
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(`{"schemaVersion":1,"documentId":"doc-1","chapters":[{"id":"c1","wordCount":3}],"paragraphs":[]}`)
	service := manuscript.New(dir)
	before := manuscript.Parses()
	for range 3 {
		if data := bootstrapManuscript(service, dir); data["documentId"] != "doc-1" {
			t.Fatalf("data = %v", data)
		}
	}
	if got := manuscript.Parses() - before; got != 1 {
		t.Fatalf("three reads parsed the manuscript %d times, want 1", got)
	}
	write(`{"schemaVersion":99,"documentId":"doc-2"}`)
	if data := bootstrapManuscript(service, dir); data["documentId"] != "doc-2" {
		t.Fatalf("a newer manuscript read as %v", data)
	}
}
