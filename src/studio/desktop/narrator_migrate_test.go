package main

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/brand"
	"desktop/internal/credits"
	"desktop/internal/project"
	"desktop/internal/settings"
)

func narratorHost(t *testing.T, legacy, everywhere, own string) *Host {
	t.Helper()
	host := hostWithCredits(t)
	for scope, name := range map[string]string{"global": everywhere, "project": own} {
		if name != "" {
			if err := host.saveSettings("General", scope, map[string]*string{"narrator_name": &name}); err != nil {
				t.Fatal(err)
			}
		}
	}
	manifest := project.New("Alice", time.Now())
	manifest.Credits = &credits.Values{Title: "Alice", Narrator: legacy}
	if err := manifest.Save(host.config.projectFolder); err != nil {
		t.Fatal(err)
	}
	return host
}

// shownNarrator is the name the credits render, then the project's own setting and the all-projects one.
func shownNarrator(host *Host) [3]string {
	return [3]string{
		host.creditTokens()["Narrator"],
		host.settings.Project("General")["narrator_name"],
		host.settings.Global("General")["narrator_name"],
	}
}

func legacyNarrator(t *testing.T, host *Host) string {
	t.Helper()
	manifest, _, err := project.Load(nil, host.config.projectFolder)
	if err != nil {
		t.Fatal(err)
	}
	return manifest.Credits.Narrator
}

func TestMigratingTheNarratorNameKeepsWhatTheCreditsShow(t *testing.T) {
	for name, c := range map[string]struct {
		legacy, everywhere, own string
		want                    [3]string
	}{
		"its own name":                           {"Ada", "Ben", "", [3]string{"Ada", "Ada", "Ben"}},
		"no all-projects name":                   {"Ada", "", "", [3]string{"Ada", "Ada", ""}},
		"the all-projects name":                  {"Ben", "Ben", "", [3]string{"Ben", "", "Ben"}},
		"the all-projects name over an override": {"Ben", "Ben", "Cy", [3]string{"Ben", "", "Ben"}},
		"over an override it was hiding":         {"Ada", "Ben", "Cy", [3]string{"Ada", "Ada", "Ben"}},
		"spaces only":                            {"  ", "Ben", "", [3]string{"Ben", "", "Ben"}},
		"nothing to move":                        {"", "Ben", "Cy", [3]string{"Cy", "Cy", "Ben"}},
	} {
		t.Run(name, func(t *testing.T) {
			host := narratorHost(t, c.legacy, c.everywhere, c.own)
			for run := 1; run <= 2; run++ {
				moved, err := migrateNarratorName(host.config.projectFolder, host.settings, host.persist)
				if err != nil || moved != (run == 1 && c.legacy != "") {
					t.Fatalf("run %d: moved %v, %v", run, moved, err)
				}
				if got := shownNarrator(host); got != c.want {
					t.Fatalf("run %d: shown, own, everywhere = %q, want %q", run, got, c.want)
				}
			}
			if legacy := legacyNarrator(t, host); legacy != "" {
				t.Fatalf("the old value %q was not cleared", legacy)
			}
		})
	}
}

func TestAnOldNarratorNameThatCannotBeWrittenIsKeptAndTriedAgain(t *testing.T) {
	host := narratorHost(t, "Ada", "Ben", "")
	// A folder where the project's settings file belongs: the write fails.
	blocked := filepath.Join(host.config.projectFolder, brand.ProjectFolder, "settings.json")
	if err := os.MkdirAll(blocked, 0o750); err != nil {
		t.Fatal(err)
	}
	if _, err := migrateNarratorName(host.config.projectFolder, host.settings, host.persist); err == nil {
		t.Fatal("the failed write was not reported")
	}
	if legacy, shown := legacyNarrator(t, host), host.creditTokens()["Narrator"]; legacy != "Ada" || shown != "Ada" {
		t.Fatalf("old value %q, shown %q; want Ada kept and shown", legacy, shown)
	}
	if err := os.Remove(blocked); err != nil {
		t.Fatal(err)
	}
	if _, err := migrateNarratorName(host.config.projectFolder, host.settings, host.persist); err != nil {
		t.Fatal(err)
	}
	if got := shownNarrator(host); got != [3]string{"Ada", "Ada", "Ben"} || legacyNarrator(t, host) != "" {
		t.Fatalf("after the retry = %q", got)
	}
}

func TestSavingAndClearingTheCreditsLeaveTheNarratorName(t *testing.T) {
	host := narratorHost(t, "Ada", "Ben", "Cy")
	for _, title := range []string{"Alice", ""} {
		if _, err := host.CreditsSaveProjectValues(title, "", "", "", "", "", "", "", ""); err != nil {
			t.Fatal(err)
		}
	}
	// The old value still waiting to be moved, the override and the all-projects name are all as they were.
	if got := shownNarrator(host); got != [3]string{"Ada", "Cy", "Ben"} || legacyNarrator(t, host) != "Ada" {
		t.Fatalf("after Clear = %q", got)
	}
}

func TestTheSetupSaveWritesTheNarratorNameSetting(t *testing.T) {
	for name, c := range map[string]struct {
		everywhere, own string
		useForAll       bool
		want            [3]string
	}{
		"ticked":                              {"", "", true, [3]string{"Ada", "", "Ada"}},
		"ticked over this project's own name": {"Ben", "Cy", true, [3]string{"Ada", "", "Ada"}},
		"unticked":                            {"", "", false, [3]string{"Ada", "Ada", ""}},
		"unticked with the all-projects name": {"Ada", "", false, [3]string{"Ada", "", "Ada"}},
		"unticked with the all-projects name over an own one": {"Ada", "Cy", false, [3]string{"Ada", "", "Ada"}},
	} {
		t.Run(name, func(t *testing.T) {
			host := narratorHost(t, "", c.everywhere, c.own)
			if _, err := host.CreditsSetupSave(map[string]string{"narrator": " Ada "}, c.useForAll); err != nil {
				t.Fatal(err)
			}
			if got := shownNarrator(host); got != c.want || legacyNarrator(t, host) != "" {
				t.Fatalf("shown, own, everywhere = %q, want %q", got, c.want)
			}
		})
	}
}

func TestASetupSaveThatCannotWriteTheNarratorNameSaysWhichWasNotSaved(t *testing.T) {
	host := narratorHost(t, "", "", "")
	if err := os.MkdirAll(filepath.Join(host.config.projectFolder, brand.ProjectFolder, "settings.json"), 0o750); err != nil {
		t.Fatal(err)
	}
	_, err := host.CreditsSetupSave(map[string]string{"author": "Lewis Carroll", "narrator": "Ada"}, false)
	if err == nil || !strings.HasPrefix(err.Error(), "the narrator name was not saved: ") {
		t.Fatalf("err = %v", err)
	}
}

// A project switch during a setup save must not move the narrator name into the other book.
func TestTheSettingsSnapshotWritesToTheProjectItWasTakenIn(t *testing.T) {
	host := narratorHost(t, "", "", "")
	store := host.settings.Snapshot()
	other := t.TempDir()
	host.settings.SetProject(other)
	if err := saveProjectNarrator(store, "Ada"); err != nil {
		t.Fatal(err)
	}
	if got := host.settings.Project("General")["narrator_name"]; got != "" {
		t.Fatalf("the other project got %q", got)
	}
	host.settings.SetProject(host.config.projectFolder)
	if got := host.settings.Project("General")["narrator_name"]; got != "Ada" {
		t.Fatalf("its own project has %q", got)
	}
}

// The setup save writes through a snapshot: it and an ordinary save change the same file, so neither may lose the other's value.
func TestASaveThroughASnapshotAndOneThroughTheStoreBothSurvive(t *testing.T) {
	host := narratorHost(t, "", "", "")
	for i := range 200 {
		value := strconv.Itoa(i)
		var wait sync.WaitGroup
		for store, key := range map[*settings.Store]string{host.settings.Snapshot(): "narrator_name", host.settings: "credits_room_tone_seconds"} {
			wait.Go(func() {
				if err := store.Save("General", "project", map[string]*string{key: &value}); err != nil {
					t.Error(err)
				}
			})
		}
		wait.Wait()
		got := host.settings.Project("General")
		if got["narrator_name"] != value || got["credits_room_tone_seconds"] != value {
			t.Fatalf("round %d lost a value: %v", i, got)
		}
	}
}

// An old value that could not be cleared must not win over, or later replace, the name the narrator sets in the row.
func TestSettingTheNameInTheRowDropsTheOldValue(t *testing.T) {
	host := narratorHost(t, "Ada", "Ben", "")
	name := "Bob"
	if err := host.saveSettings("General", "project", map[string]*string{"narrator_name": &name}); err != nil {
		t.Fatal(err)
	}
	if got := shownNarrator(host); got != [3]string{"Bob", "Bob", "Ben"} || legacyNarrator(t, host) != "" {
		t.Fatalf("after the row's save = %q", got)
	}
}
