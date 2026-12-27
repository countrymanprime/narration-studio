package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// The host's side of the guard in ui/src/whisperWords.guard.test.ts (#4923): no sentence the narrator reads says "Whisper".
func TestNoSentenceTheNarratorReadsSaysWhisper(t *testing.T) {
	// Developers' tools, and the Live engine's name: one of two things to choose between.
	allowed := map[string]bool{"smoke.go": true, "cmd/seed-assets/main.go": true, "internal/asrport/asrport.go": true}
	word := regexp.MustCompile(`\bWhisper\b`)
	err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") || allowed[filepath.ToSlash(path)] {
			return err
		}
		set := token.NewFileSet()
		file, err := parser.ParseFile(set, path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(node ast.Node) bool {
			if literal, ok := node.(*ast.BasicLit); ok && literal.Kind == token.STRING {
				if text, err := strconv.Unquote(literal.Value); err == nil && word.MatchString(text) {
					t.Errorf("%s: %s: say the transcription model, or the live model", set.Position(literal.Pos()), literal.Value)
				}
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}
