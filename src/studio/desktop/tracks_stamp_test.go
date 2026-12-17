package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"desktop/internal/brand"
	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/daw"
	"desktop/internal/dawport"
	"desktop/internal/persist"
	"desktop/internal/project"
	"desktop/internal/settings"
	"desktop/internal/voicetracks"
)

func stampOf(t *testing.T, host *Host) tracksStamp {
	t.Helper()
	raw, err := host.TracksStamp()
	if err != nil {
		t.Fatal(err)
	}
	var stamp tracksStamp
	if err := json.Unmarshal([]byte(raw), &stamp); err != nil {
		t.Fatal(err)
	}
	return stamp
}

func TestTracksStampChangesWithEachFileAReadUses(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	folder := host.config.projectFolder
	files := append([]string{filepath.Join(folder, "Alice.rpp")}, tracksStampFiles(folder)...)
	for _, path := range files {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(path); err != nil {
			if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	// Far from now, so the racy-time rule never applies to these files whatever the date the test runs on.
	base := time.Date(2020, 1, 2, 3, 4, 5, 0, time.UTC)
	for _, path := range files {
		if err := os.Chtimes(path, base, base); err != nil {
			t.Fatal(err)
		}
	}
	host.stampNow = func() time.Time { return time.Now().Add(time.Hour) }
	before := stampOf(t, host).Saved
	if len(before) != 16 || before != stampOf(t, host).Saved {
		t.Fatalf("saved = %q, want 16 hex digits and the same on a second ask", before)
	}
	for _, path := range files {
		original, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		// Same bytes, a new modification time.
		if err := os.Chtimes(path, base.Add(time.Second), base.Add(time.Second)); err != nil {
			t.Fatal(err)
		}
		if got := stampOf(t, host).Saved; got == before {
			t.Errorf("%s: a new mtime with the same bytes left the stamp as it was", filepath.Base(path))
		}
		_ = os.Chtimes(path, base, base)
		// New size at the same mtime.
		if err := os.WriteFile(path, append(original, ' '), 0o600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(path, base, base)
		if got := stampOf(t, host).Saved; got == before {
			t.Errorf("%s: a new size left the stamp as it was", filepath.Base(path))
		}
		if err := os.WriteFile(path, original, 0o600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(path, base, base)
		if got := stampOf(t, host).Saved; got != before {
			t.Errorf("%s: put back, the stamp is %q, want %q", filepath.Base(path), got, before)
		}
		// A file that is gone, then back.
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
		if got := stampOf(t, host).Saved; got == before {
			t.Errorf("%s: removed, the stamp did not change", filepath.Base(path))
		}
		if err := os.WriteFile(path, original, 0o600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(path, base, base)
		// A file made again is another file where the system numbers files (Windows gives it a new file index; Linux often reuses the inode), so the stamp's own premise
		// holds only for a file rewritten in place: the next file is compared with the stamp as it stands now, which is what the loop above asserts per file.
		before = stampOf(t, host).Saved
	}
}

func TestTracksStampSavedIsEmptyWithNoProjectAndNamesWhyThereIsNoFile(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	folder := host.config.projectFolder
	withFile := stampOf(t, host).Saved
	if err := os.Remove(filepath.Join(folder, "Alice.rpp")); err != nil {
		t.Fatal(err)
	}
	none := stampOf(t, host).Saved
	if none == "" || none == withFile {
		t.Fatalf("no .rpp: saved = %q, want a token other than %q", none, withFile)
	}
	empty := &Host{}
	if got := stampOf(t, empty); got.Saved != "" || got.Live != tracksStampAbsent || got.Revision != "" {
		t.Fatalf("no project: %+v", got)
	}
}

// reaperHost is host with a REAPER bridge, so the heartbeat's capability is available and its revision is read.
func reaperHost(t *testing.T, host *Host) *Host {
	t.Helper()
	client, err := bridge.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	host.config.daw, host.bridge = "REAPER", client
	return host
}

// warmed makes the host's selection known to the stamp, as a read of the tracks does.
func warmed(t *testing.T, host *Host) string {
	t.Helper()
	if host.tracksCache == nil {
		host.tracksCache = newLiveTracksCache()
	}
	selected, err := selectedProjectFile(host.config.projectFolder, host.settings)
	if err != nil {
		t.Fatal(err)
	}
	rememberSelection(host.services(), selected)
	return selected
}

func TestTracksStampLiveTakesAllThreeValues(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	rpp := warmed(t, host)
	now := time.Date(2026, 5, 6, 7, 8, 9, 0, time.UTC)
	clock := now
	reach := daw.NewReachabilityWithClock(nil, func() time.Time { return clock })
	host.reachability = reach

	// No heartbeat yet and the project is young: unknown.
	if got := stampOf(t, host); got.Live != tracksStampUnknown || got.Revision != "" {
		t.Fatalf("young project, no heartbeat: %+v, want unknown", got)
	}
	// No heartbeat and the project older than the timeout and the grace: absent.
	clock = now.Add(daw.HeartbeatTimeout() + tracksStampGrace + time.Second)
	if got := stampOf(t, host); got.Live != tracksStampAbsent {
		t.Fatalf("old project, no heartbeat: %+v, want absent", got)
	}
	// A heartbeat for the selected project: present, with its revision.
	beat := tracksBeat("00c3a1f29b7d4e58")
	beat.Fields[2] = rpp
	reach.Record(beat)
	if got := stampOf(t, host); got.Live != tracksStampPresent || got.Revision != "00c3a1f29b7d4e58" {
		t.Fatalf("matching heartbeat: %+v, want present", got)
	}
	// Another project open: absent, and a heard heartbeat never reads as unknown.
	other := tracksBeat("00c3a1f29b7d4e58")
	other.Fields[2] = filepath.Join(t.TempDir(), "Other.rpp")
	reach.Record(other)
	if got := stampOf(t, host); got.Live != tracksStampAbsent || got.Revision != "" {
		t.Fatalf("other project: %+v, want absent with no revision", got)
	}
	// An unsaved project is not the saved one, as liveProject has it.
	unsaved := tracksBeat("00c3a1f29b7d4e58")
	unsaved.Fields[2], unsaved.Fields[3] = rpp, "1"
	reach.Record(unsaved)
	if got := stampOf(t, host); got.Live != tracksStampAbsent {
		t.Fatalf("unsaved project: %+v, want absent", got)
	}
}

func TestTracksStampNeverSaysPresentWithoutARevisionOrBeforeTheSelectionIsKnown(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	reach := daw.NewReachability(nil)
	host.reachability = reach
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	beat := tracksBeat("")
	beat.Fields[2] = rpp
	reach.Record(beat)
	// The heartbeat matches but no read has chosen a file yet: the stamp cannot say.
	if got := stampOf(t, host); got.Live != tracksStampUnknown || got.Revision != "" {
		t.Fatalf("selection not known: %+v, want unknown", got)
	}
	warmed(t, host)
	// An older script sends no revision: a page cannot rely on the event, so it is not present.
	if got := stampOf(t, host); got.Live != tracksStampUnknown || got.Revision != "" {
		t.Fatalf("no revision: %+v, want unknown with none", got)
	}
	// A revision the page's schema refuses is no revision.
	odd := tracksBeat("NOT-HEX")
	odd.Fields[2] = rpp
	reach.Record(odd)
	if got := stampOf(t, host); got.Live != tracksStampUnknown || got.Revision != "" {
		t.Fatalf("odd revision: %+v, want unknown with none", got)
	}
	// A DAW whose adapter has no heartbeat is never present.
	host.config.daw = "Audacity"
	good := tracksBeat("00c3a1f29b7d4e58")
	good.Fields[2] = rpp
	reach.Record(good)
	if got := stampOf(t, host); got.Live == tracksStampPresent || got.Revision != "" {
		t.Fatalf("no heartbeat capability: %+v, want not present", got)
	}
}

func TestTracksStampLiveAgreesWithTracksLiveOnASymlinkedSpelling(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	rpp := warmed(t, host)
	link := filepath.Join(t.TempDir(), "Spelling.rpp")
	if err := os.Symlink(rpp, link); err != nil {
		t.Skipf("no symlinks here: %v", err)
	}
	reach := daw.NewReachability(nil)
	host.reachability = reach
	beat := tracksBeat("00c3a1f29b7d4e58")
	beat.Fields[2] = link
	reach.Record(beat)
	if !sameProjectFile(link, rpp) {
		t.Fatal("precondition: sameProjectFile must call the two spellings one file")
	}
	if got := stampOf(t, host); got.Live != tracksStampPresent || got.Revision != "00c3a1f29b7d4e58" {
		t.Fatalf("symlinked spelling: %+v, want present as liveProject has it", got)
	}
}

func TestTracksStampGraceStartsAgainWithANewProject(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	warmed(t, host)
	now := time.Date(2026, 5, 6, 7, 8, 9, 0, time.UTC)
	clock := now
	reach := func() *daw.Reachability { return daw.NewReachabilityWithClock(nil, func() time.Time { return clock }) }
	host.reachability = reach()
	clock = now.Add(time.Hour)
	if got := stampOf(t, host).Live; got != tracksStampAbsent {
		t.Fatalf("an hour with no heartbeat: %q, want absent", got)
	}
	// A project switch builds a new tracker (configureLocked): its first heartbeat may be on its way, however old the app is.
	host.reachability = reach()
	if got := stampOf(t, host).Live; got != tracksStampUnknown {
		t.Fatalf("just after a project switch: %q, want unknown", got)
	}
	clock = clock.Add(daw.HeartbeatTimeout() + tracksStampGrace + time.Second)
	if got := stampOf(t, host).Live; got != tracksStampAbsent {
		t.Fatalf("after the grace: %q, want absent", got)
	}
}

func TestTracksStampDecodesNothing(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	folder := host.config.projectFolder
	manifest := project.Path(folder)
	if err := os.MkdirAll(filepath.Dir(manifest), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte(`{"name":"Alice"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	decodedBefore, listedBefore := persist.Work()
	for range 5 {
		stampOf(t, host)
	}
	decodedAfter, listedAfter := persist.Work()
	if decodedAfter != decodedBefore || listedAfter != listedBefore {
		t.Fatalf("five stamps decoded %d files and listed %d folders, want none", decodedAfter-decodedBefore, listedAfter-listedBefore)
	}
}

func TestTracksStampLeavesACorruptManifestAlone(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	folder := host.config.projectFolder
	manifest := project.Path(folder)
	if err := os.MkdirAll(filepath.Dir(manifest), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		stampOf(t, host)
	}
	if data, err := os.ReadFile(manifest); err != nil || string(data) != "{" {
		t.Fatalf("project.json = %q, %v, want it left as it was", data, err)
	}
	left, _ := filepath.Glob(filepath.Join(filepath.Dir(manifest), "*.corrupt-*"))
	more, _ := filepath.Glob(filepath.Join(folder, "*.corrupt-*"))
	if len(left)+len(more) != 0 {
		t.Fatalf("a stamp quarantined a file: %v %v", left, more)
	}
}

func TestTracksStampDoesNotVouchForAFileChangedJustNow(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	mtime := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	_ = filepath.WalkDir(host.config.projectFolder, func(path string, entry os.DirEntry, err error) error {
		if err == nil && entry.Type().IsRegular() {
			_ = os.Chtimes(path, mtime.Add(-time.Hour), mtime.Add(-time.Hour))
		}
		return nil
	})
	if err := os.Chtimes(rpp, mtime, mtime); err != nil {
		t.Fatal(err)
	}
	now := mtime.Add(time.Second)
	host.stampNow = func() time.Time { return now }
	first, second := stampOf(t, host).Saved, stampOf(t, host).Saved
	if first == second {
		t.Fatalf("a file written a second ago: the stamp %q is equal across asks, want it salted", first)
	}
	now = mtime.Add(tracksStampRacy + time.Second)
	first, second = stampOf(t, host).Saved, stampOf(t, host).Saved
	if first != second {
		t.Fatalf("a file written %v ago: %q then %q, want equal", tracksStampRacy+time.Second, first, second)
	}
}

func TestTracksStampSeesAFileReplacedByAnotherOfTheSameSizeAndTime(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	mtime := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	if err := os.Chtimes(rpp, mtime, mtime); err != nil {
		t.Fatal(err)
	}
	// The clock is an hour past every file's time, so the racy-time salt (which would make every ask differ) is out of it and the file's identity is what is tested.
	host.stampNow = func() time.Time { return time.Now().Add(time.Hour) }
	before := stampOf(t, host).Saved
	if again := stampOf(t, host).Saved; again != before {
		t.Fatalf("two asks with nothing changed: %q then %q, want equal (the salt must not be what tells files apart)", before, again)
	}
	data, err := os.ReadFile(rpp)
	if err != nil {
		t.Fatal(err)
	}
	// Same bytes, same size, same time, a different file: a restore that keeps times.
	replacement := rpp + ".new"
	if err := os.WriteFile(replacement, data, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(replacement, mtime, mtime); err != nil {
		t.Fatal(err)
	}
	// Keep the old file open so its identity cannot be handed to the new one.
	old, err := os.Open(rpp)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = old.Close() }()
	if err := os.Rename(replacement, rpp); err != nil {
		t.Skipf("cannot replace an open file here: %v", err)
	}
	if fileIdentity(rpp, mustStat(t, rpp)) == "" {
		t.Skip("this platform gives no file identity")
	}
	if after := stampOf(t, host).Saved; after == before {
		t.Fatal("the stamp did not change for a replaced file with the same size and time")
	}
}

// seedTracksStampInputs gives the host's project every file a read of the tracks or the links can depend on, through the services that own them.
func seedTracksStampInputs(t *testing.T, host *Host, ids []string) {
	t.Helper()
	folder := host.config.projectFolder
	rpp := filepath.Join(folder, "Alice.rpp")
	manifest := &project.Manifest{Marker: project.Marker, Name: "Alice", CreatedAt: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC), DawProjectFile: &project.DawLink{Absolute: rpp, Relative: "Alice.rpp"}}
	if err := manifest.Save(folder); err != nil {
		t.Fatal(err)
	}
	value := rpp
	if err := host.settings.Save("Tracks", "project", map[string]*string{"selectedRpp": &value}); err != nil {
		t.Fatal(err)
	}
	documentID, store, err := mappingContext(host.services())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Confirm(documentID, "{11111111-1111-4111-8111-111111111111}", ids[0], "Chapter I"); err != nil {
		t.Fatal(err)
	}
	if _, err := voicetracks.New(voicetracks.Config{Project: folder}).SetLayout(voicetracks.LayoutFolders); err != nil {
		t.Fatal(err)
	}
	if _, err := host.manuscript.SetChapterStatus(ids[0], "recording"); err != nil {
		t.Fatal(err)
	}
}

func mustStat(t *testing.T, path string) os.FileInfo {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info
}

func TestTracksStampHashesTheClassOfAStatErrorNotItsWords(t *testing.T) {
	dir := t.TempDir()
	if got, _ := statFile(filepath.Join(dir, "missing")); got != "absent" {
		t.Fatalf("missing = %q, want absent", got)
	}
	if got, _ := statFile(dir); got != "notfile" {
		t.Fatalf("a folder = %q, want notfile", got)
	}
}

// Every file a read of the tracks or the chapter links depends on must move the stamp: each file under the project's data folder is
// replaced by an unreadable one in turn, and when that changes what the reads answer, the stamp must have changed too.
func TestTracksStampCoversEveryFileTheReadsDependOn(t *testing.T) {
	host, ids := newTestHostForChapterMatch(t)
	root := host.config.projectFolder
	seedTracksStampInputs(t, host, ids)
	var relative []string
	_ = filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err == nil && entry.Type().IsRegular() && filepath.Ext(path) != ".wav" {
			rel, _ := filepath.Rel(root, path)
			relative = append(relative, rel)
		}
		return nil
	})
	for _, want := range tracksStampFiles(root) {
		if want == "" {
			continue
		}
		if rel, _ := filepath.Rel(root, want); !slices.Contains(relative, rel) && !strings.Contains(want, "snapshot") {
			t.Fatalf("the fixture has no %s to try (files: %v)", rel, relative)
		}
	}
	if len(relative) < 3 {
		t.Fatalf("the fixture has only %v", relative)
	}
	answers := func(host *Host) string {
		svc := host.services()
		live, liveErr := tracksLiveIn(context.Background(), svc, nil, dawport.Support{Reason: dawport.ReasonStandalone}, time.Time{})
		links, linksErr := chapterTrackLinksIn(svc)
		out, _ := json.Marshal([]any{live, fmt.Sprint(liveErr), links, fmt.Sprint(linksErr)})
		return string(out)
	}
	for _, rel := range relative {
		fresh, freshIDs := newTestHostForChapterMatch(t)
		seedTracksStampInputs(t, fresh, freshIDs)
		fresh.stampNow = func() time.Time { return time.Now().Add(time.Hour) } // the seeded files are not "just written" to this stamp
		path := filepath.Join(fresh.config.projectFolder, rel)
		before, stampBefore := answers(fresh), stampOf(t, fresh).Saved
		past := time.Now().Add(-time.Hour)
		if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(path, past, past)
		if after := answers(fresh); after != before && stampOf(t, fresh).Saved == stampBefore {
			t.Errorf("%s changes what the reads answer, and the stamp does not move: add it to tracksStampFiles", rel)
		}
	}
}

func TestContractTracksStamp(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	warmed(t, host)
	reach := daw.NewReachability(nil)
	beat := tracksBeat("00c3a1f29b7d4e58")
	beat.Fields[2] = rpp
	reach.Record(beat)
	host.reachability = reach
	raw, err := host.TracksStamp()
	if err != nil {
		t.Fatal(err)
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		t.Fatal(err)
	}
	// The token depends on the temp folder and times; the golden pins its shape (16 hex digits), the other two fields exactly.
	saved, _ := payload["saved"].(string)
	if len(saved) != 16 {
		t.Fatalf("saved = %q, want 16 hex digits", saved)
	}
	if payload["revision"] != "00c3a1f29b7d4e58" || payload["live"] != "present" {
		t.Fatalf("payload = %v, want present with the heartbeat's revision", payload)
	}
	payload["saved"] = "0123456789abcdef"
	contractfile.Check(t, "tracks-stamp", payload)
}

// The files a read uses are named here by hand, not taken from tracksStampFiles, so dropping one from that list fails this test.
func TestTracksStampMovesWithEachNamedInput(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	folder := host.config.projectFolder
	base := time.Date(2020, 1, 2, 3, 4, 5, 0, time.UTC)
	host.stampNow = func() time.Time { return time.Now().Add(time.Hour) }
	data := filepath.Join(folder, brand.ProjectFolder)
	for _, rel := range []string{
		filepath.Join(brand.ProjectFolder, "project.json"),
		filepath.Join(brand.ProjectFolder, "manuscript", "manuscript.json"),
		filepath.Join(brand.ProjectFolder, "manuscript-notes.json"),
	} {
		path := filepath.Join(folder, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(path); err != nil {
			if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		_ = os.Chtimes(path, base, base)
		before := stampOf(t, host).Saved
		if err := os.WriteFile(path, []byte(`{"changed":true}`), 0o600); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(path, base, base)
		if after := stampOf(t, host).Saved; after == before {
			t.Errorf("%s changed and the stamp did not move (inputs under %s)", rel, data)
		}
	}
}

// A linked .rpp outside the project folder is in no listing: the stamp takes it from the selection the last read made.
func TestTracksStampCoversALinkedProjectOutsideTheFolder(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	if host.tracksCache == nil {
		host.tracksCache = newLiveTracksCache()
	}
	base := time.Date(2020, 1, 2, 3, 4, 5, 0, time.UTC)
	host.stampNow = func() time.Time { return time.Now().Add(time.Hour) }
	outside := filepath.Join(t.TempDir(), "Elsewhere.rpp")
	if err := os.WriteFile(outside, []byte("<REAPER_PROJECT"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(outside, base, base)
	rememberSelection(host.services(), outside)
	before := stampOf(t, host).Saved
	if err := os.WriteFile(outside, []byte("<REAPER_PROJECT 0.1"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(outside, base, base)
	if after := stampOf(t, host).Saved; after == before {
		t.Fatal("the linked .rpp outside the project folder changed and the stamp did not move")
	}
}

// What a read chose is trusted only while the two files that decide the choice are as they were: either one changing ends it.
func TestTracksStampSelectionKeyFollowsTheManifestAndTheSettingsDocument(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	folder := host.config.projectFolder
	for name, path := range map[string]string{"project.json": project.Path(folder), "the settings document": settings.ProjectFile(folder)} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
		before := selectionKey(folder)
		if err := os.WriteFile(path, []byte(`{"a":1}`), 0o600); err != nil {
			t.Fatal(err)
		}
		if after := selectionKey(folder); after == before {
			t.Errorf("%s changed and the selection key did not", name)
		}
	}
	cache := newLiveTracksCache()
	cache.rememberSelection("X.rpp", selectionKey(folder))
	if err := os.WriteFile(settings.ProjectFile(folder), []byte(`{"a":2,"b":3}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, ok := cache.recallSelection(selectionKey(folder)); ok {
		t.Fatal("a selection made before the settings document changed is still recalled")
	}
}
