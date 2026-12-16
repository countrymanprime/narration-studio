package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/daw"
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
	base := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	for _, path := range files {
		if err := os.Chtimes(path, base, base); err != nil {
			t.Fatal(err)
		}
	}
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

func TestTracksStampLiveTakesAllThreeValues(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	now := time.Date(2026, 5, 6, 7, 8, 9, 0, time.UTC)
	clock := now
	reach := daw.NewReachabilityWithClock(nil, func() time.Time { return clock })
	host.reachability = reach
	host.launched = now
	tracksStampNow = func() time.Time { return clock }
	t.Cleanup(func() { tracksStampNow = time.Now })

	// No heartbeat yet and the host is young: unknown.
	if got := stampOf(t, host); got.Live != tracksStampUnknown || got.Revision != "" {
		t.Fatalf("young host, no heartbeat: %+v, want unknown", got)
	}
	// No heartbeat and the host older than the timeout and the grace: absent.
	clock = now.Add(daw.HeartbeatTimeout() + tracksStampGrace + time.Second)
	if got := stampOf(t, host); got.Live != tracksStampAbsent {
		t.Fatalf("old host, no heartbeat: %+v, want absent", got)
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
	host.launched = clock
	if got := stampOf(t, host); got.Live != tracksStampAbsent || got.Revision != "" {
		t.Fatalf("other project: %+v, want absent with no revision", got)
	}
}

func TestContractTracksStamp(t *testing.T) {
	host, _ := newTestHostForChapterMatch(t)
	reaperHost(t, host)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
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
