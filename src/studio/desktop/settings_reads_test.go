package main

import (
	"testing"

	"desktop/internal/persist"
)

// Three files can answer: the defaults, this computer's and the project's. The Settings page asks for every key of every tool: the answer takes one read of each settings file, and a second answer over
// unchanged files decodes nothing (issue 3813).
func TestTheSettingsAnswerDecodesEachFileOnce(t *testing.T) {
	host := perfHost(t, t.TempDir())
	host.waitForBackground()
	value := "false"
	for _, scope := range []string{"global", "project"} {
		if _, err := host.SystemSaveSettings("General", scope, map[string]*string{"notifications": &value}); err != nil {
			t.Fatal(err)
		}
	}
	host.waitForBackground()
	for call, most := range []int64{3, 0} {
		before, _ := persist.Work()
		if _, err := host.SystemSettingsForScope("project"); err != nil {
			t.Fatal(err)
		}
		if after, _ := persist.Work(); after-before > most {
			t.Fatalf("call %d decoded %d files, want at most %d", call+1, after-before, most)
		}
	}
}
