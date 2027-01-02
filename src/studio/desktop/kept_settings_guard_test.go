package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// The pages keep what SettingsForScope answers and drop it only on the calls they know change it (KEPT_WRITERS in
// src/studio/ui/src/api/withCoalescedReads.ts: SystemSaveSettings, CreditsSetupSave and the project changes; #3715). So a write
// of a setting that answer holds, made anywhere else, leaves a page showing the old value. This test reads the host's
// source and fails on such a write.

// schemaWriters are the functions that may write a setting SettingsForScope answers, each with the only functions that
// may call it. Add one only when every path to it is one of the calls above or runs as a project opens.
var schemaWriters = map[string][]string{
	// The SystemSaveSettings binding, and the credits prompt's save (CreditsSetupSave).
	"saveSettings": {"SystemSaveSettings", "saveSetupNarrator"},
	// The narrator name: CreditsSetupSave, and the move of the old credits value as a project opens (#4502).
	"saveProjectNarrator":  {"saveSetupNarrator", "migrateNarratorName"},
	"clearProjectNarrator": {"saveSetupNarrator", "saveProjectNarrator"},
}

func TestOnlyKnownWritersChangeKeptSettings(t *testing.T) {
	fileSet := token.NewFileSet()
	packages := map[string][]*ast.File{}
	if err := filepath.WalkDir(".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		// The store's own package is what Save is, not a caller of it.
		if filepath.ToSlash(filepath.Dir(path)) == "internal/settings" {
			return nil
		}
		file, err := parser.ParseFile(fileSet, path, nil, 0)
		if err == nil {
			packages[filepath.Dir(path)] = append(packages[filepath.Dir(path)], file)
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}

	writes, calls := 0, map[string]int{}
	for _, files := range packages {
		constants := stringConstants(files)
		for _, file := range files {
			for _, declaration := range file.Decls {
				caller := ""
				if function, ok := declaration.(*ast.FuncDecl); ok {
					caller = function.Name.Name
				}
				ast.Inspect(declaration, func(node ast.Node) bool {
					call, ok := node.(*ast.CallExpr)
					if !ok {
						return true
					}
					name := calledName(call)
					if callers, guarded := schemaWriters[name]; guarded {
						calls[name]++
						if !slices.Contains(callers, caller) {
							t.Errorf("%s: %s calls %s, which writes a setting the pages keep; only %v may", fileSet.Position(call.Pos()), caller, name, callers)
						}
					}
					// A settings write is the one Save that takes three arguments: the tool, the scope and the changes.
					if name != "Save" || len(call.Args) != 3 {
						return true
					}
					writes++
					if _, allowed := schemaWriters[caller]; allowed {
						return true
					}
					tool, known := stringValue(call.Args[0], constants)
					if !known {
						t.Errorf("%s: the tool of this settings write is not a string constant, so it cannot be checked", fileSet.Position(call.Pos()))
					} else if _, kept := fieldSchemas[tool]; kept {
						t.Errorf("%s: %s writes %q settings, which the pages keep; save them through saveSettings", fileSet.Position(call.Pos()), caller, tool)
					}
					return true
				})
			}
		}
	}
	// The walk found what it is there to check.
	if writes < 5 {
		t.Errorf("found %d settings writes, fewer than the host makes", writes)
	}
	for name := range schemaWriters {
		if calls[name] == 0 {
			t.Errorf("%s is listed as a settings writer and nothing calls it", name)
		}
	}
}

func calledName(call *ast.CallExpr) string {
	switch function := call.Fun.(type) {
	case *ast.Ident:
		return function.Name
	case *ast.SelectorExpr:
		return function.Sel.Name
	}
	return ""
}

// stringConstants is each string constant the files declare with a literal value.
func stringConstants(files []*ast.File) map[string]string {
	constants := map[string]string{}
	for _, file := range files {
		ast.Inspect(file, func(node ast.Node) bool {
			declaration, ok := node.(*ast.GenDecl)
			if !ok || declaration.Tok != token.CONST {
				return true
			}
			for _, spec := range declaration.Specs {
				value := spec.(*ast.ValueSpec)
				for i, name := range value.Names {
					if i < len(value.Values) {
						if text, ok := stringValue(value.Values[i], nil); ok {
							constants[name.Name] = text
						}
					}
				}
			}
			return true
		})
	}
	return constants
}

func stringValue(expression ast.Expr, constants map[string]string) (string, bool) {
	switch value := expression.(type) {
	case *ast.BasicLit:
		text, err := strconv.Unquote(value.Value)
		return text, value.Kind == token.STRING && err == nil
	case *ast.Ident:
		text, ok := constants[value.Name]
		return text, ok
	}
	return "", false
}
