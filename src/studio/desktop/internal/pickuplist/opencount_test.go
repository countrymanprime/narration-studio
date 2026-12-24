package pickuplist

import (
	"testing"

	"desktop/internal/coverage"
)

// The open count is the list's own count of pickups that are not done, and reading it writes nothing: a done state that
// waits for the DAW is still waiting afterwards, where reading the list finishes it.
func TestTheOpenCountIsTheListsAndWritesNothingToTheDAW(t *testing.T) {
	f := newFixture(t)
	id := speechID("c-0001", f.speech["c-0001"].Gaps[0].ID)
	mustList(t)(f.service().SetDone(id, true)) // the DAW is absent: done here, waiting for the marker
	f.daw.reachable, f.daw.listed = true, true
	f.daw.markers = []Marker{{At: 131.5, Done: false}, {At: 12, Done: true}}

	count, err := f.service().OpenCount()
	if err != nil {
		t.Fatal(err)
	}
	if len(f.daw.writes) != 0 {
		t.Fatalf("the count wrote to the DAW: %v", f.daw.writes)
	}
	open := 0
	list := mustList(t)(f.service().List())
	for _, pickup := range list.Pickups {
		if !pickup.Done {
			open++
		}
	}
	if count != open || open == 0 || open == len(list.Pickups) {
		t.Fatalf("open count = %d; the list has %d open of %d", count, open, len(list.Pickups))
	}
	if len(f.daw.writes) != 1 {
		t.Fatalf("the list's read should finish the waiting write: %v", f.daw.writes)
	}
	if none, err := (&Service{}).OpenCount(); err != nil || none != 0 {
		t.Fatalf("no project: %d, %v", none, err)
	}
}

// The count is asked on every page change (#4352), so it reads only what counting needs: the chapters' ids in place of their
// lines and lengths, and no place in the DAW project while the DAW lists no marker. It still counts what the list counts.
func TestTheOpenCountAsksForNothingOnlyADrawnListNeeds(t *testing.T) {
	f := newFixture(t)
	listed := mustList(t)(f.service().List())
	config := f.service().config
	lines, places := 0, 0
	chapters, locate := config.Chapters, config.Locate
	config.Chapters = func() ([]Chapter, error) { lines++; return chapters() }
	config.ChapterIDs = func() ([]string, error) { return []string{"c-0001", "c-0002"}, nil }
	config.Locate = func(id string, p coverage.RegionPosition) (float64, bool) { places++; return locate(id, p) }

	open, err := New(config).OpenCount()
	if err != nil {
		t.Fatal(err)
	}
	if open != len(listed.Pickups) || open == 0 {
		t.Fatalf("open count = %d; the list has %d", open, len(listed.Pickups))
	}
	if lines != 0 || places != 0 {
		t.Fatalf("the count read the lines %d times and placed %d pickups", lines, places)
	}

	// With markers listed a pickup's place decides whether it is done, so it is located.
	f.daw.reachable, f.daw.listed = true, true
	f.daw.markers = []Marker{{At: 12, Done: true}}
	withMarkers, err := New(config).OpenCount()
	if err != nil {
		t.Fatal(err)
	}
	if places == 0 || withMarkers != open-1 {
		t.Fatalf("with a done marker listed: %d open (was %d), %d placed", withMarkers, open, places)
	}
}

// A listing that arrives while the count is being built is not half applied: the count is the one before it arrived.
func TestAMarkerListingArrivingMidCountIsNotHalfApplied(t *testing.T) {
	f := newFixture(t)
	before, err := f.service().OpenCount()
	if err != nil {
		t.Fatal(err)
	}
	config := f.service().config
	speech := config.Speech
	config.Speech = func(id string) Speech {
		f.daw.reachable, f.daw.listed = true, true
		f.daw.markers = []Marker{{At: 12, Done: true}, {At: 50, Done: true}}
		return speech(id)
	}
	during, err := New(config).OpenCount()
	if err != nil {
		t.Fatal(err)
	}
	if during != before {
		t.Fatalf("open count = %d while the listing arrived; it was %d before", during, before)
	}
}
