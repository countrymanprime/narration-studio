package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/voicetracks"
)

// perfLinkEnv turns TestPrintTheDAWPressCost on, over the book NARRATION_PERF_BOOK names; perfLinkProfilesEnv is its slow-link
// profiles (bridge.ParseSlowLink's grammar), separated by semicolons.
const (
	perfLinkEnv         = "NARRATION_PERF_LINK"
	perfLinkProfilesEnv = "NARRATION_PERF_LINK_PROFILES"
)

// perfReaper answers the bridge commands a Link, an Unlink and a Booth voice choice send, as fast as a REAPER at its next tick, so
// what a press waits for beyond the host's own work is the slow link's. It writes a heartbeat every second and drains the client's
// events on the host's 150 ms tick.
type perfReaper struct {
	dir, rpp string
	rows     [][]string

	mu   sync.Mutex
	sent []string
}

func (r *perfReaper) append(lines ...[]string) error {
	file, err := os.OpenFile(filepath.Join(r.dir, "events.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	var text strings.Builder
	for _, line := range lines {
		text.WriteString(bridge.EncodeFields(line) + "\n")
	}
	_, err = file.WriteString(text.String())
	return err
}

func (r *perfReaper) answer(command []string) [][]string {
	action, run := command[1], command[2]
	switch action {
	case "tracks_read":
		lines := [][]string{{"TRACKS_READ", run, r.rpp, "0", "1", "1"}}
		for _, row := range r.rows {
			lines = append(lines, append([]string{"TRACKS_ROW", run}, row...))
		}
		count := fmt.Sprint(len(r.rows))
		return append(lines, []string{"TRACKS_READ_END", run, count, count})
	case "arm_lane":
		return [][]string{{"ARMED", run, command[3], "1", "1", "0"}}
	case "chapter_track_state":
		return [][]string{
			{"TRACK_STATE", run, command[3], "0", "0.000000", "0.000000", r.rpp, "0", "1", "1", "1"},
			{"TRACK_STATE_END", run, "0", "0"},
		}
	}
	return nil
}

// start runs the fake until the test ends.
func (r *perfReaper) start(t *testing.T, client *bridge.Client) {
	t.Helper()
	done := make(chan struct{})
	var wg sync.WaitGroup
	every := func(period time.Duration, do func()) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ticker := time.NewTicker(period)
			defer ticker.Stop()
			for {
				select {
				case <-done:
					return
				case <-ticker.C:
					do()
				}
			}
		}()
	}
	heartbeat := func() {
		_ = r.append([]string{"PROJECT_STATUS", "", r.rpp, "0", "1", "0", "0.000000", "0", "1"})
	}
	every(5*time.Millisecond, func() {
		names, _ := filepath.Glob(filepath.Join(r.dir, "commands", "*.cmd"))
		slices.Sort(names)
		for _, name := range names {
			content, err := os.ReadFile(name)
			if err != nil {
				continue
			}
			_ = os.Remove(name)
			fields, err := bridge.DecodeFields(strings.TrimRight(string(content), "\r\n"))
			if err != nil || len(fields) < 3 {
				continue
			}
			r.mu.Lock()
			r.sent = append(r.sent, fields[1])
			r.mu.Unlock()
			_ = r.append(r.answer(fields)...)
		}
	})
	every(time.Second, heartbeat)
	every(150*time.Millisecond, func() { _ = client.Dispatch() })
	heartbeat()
	t.Cleanup(func() {
		close(done)
		wg.Wait()
	})
}

// since names the commands REAPER has read from the n-th on, and how many it has read in all.
func (r *perfReaper) since(n int) (string, int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.sent) == n {
		return "none", n
	}
	return strings.Join(r.sent[n:], ", "), len(r.sent)
}

// pressStep is one host call a press makes: how long the page waits for it and what reached the DAW meanwhile.
type pressStep struct {
	press, call string
	run         func(i int) (string, error)
}

// pressFailure says why a call did not do what the press asked, or "" when it did. The host answers a DAW it gave up on in the
// payload, not as an error, so a voice choice counts only when REAPER armed the lane and a state read only when it says ready.
func pressFailure(call, answer string, err error) string {
	if err != nil {
		return err.Error()
	}
	var got struct {
		Outcome, Status, Reason, Message string
		Armed                            bool
	}
	// The other calls answer lists and maps that carry none of these fields.
	_ = json.Unmarshal([]byte(answer), &got)
	// A refusal or a give-up is a failure whatever the call; the two that reach REAPER must also say they got there.
	ok := got.Outcome != "refused" && got.Status != "unavailable"
	switch call {
	case "BoothVoiceSet":
		ok = got.Outcome == "selected" && got.Armed
	case "ReadAloudReaperState":
		ok = got.Status == readAloudReady
	}
	if ok {
		return ""
	}
	return strings.TrimSpace(got.Outcome + got.Status + " " + got.Reason + ": " + got.Message)
}

func TestAPressThatDidNotArmIsCountedAsFailed(t *testing.T) {
	for _, c := range []struct {
		call, answer string
		failed       bool
	}{
		{"BoothVoiceSet", `{"outcome":"selected","armed":true}`, false},
		{"BoothVoiceSet", `{"outcome":"selected","reason":"timeout","message":"REAPER did not confirm in time"}`, true},
		{"BoothVoiceSet", `{"outcome":"refused","reason":"flat"}`, true},
		{"ReadAloudReaperState", `{"status":"ready"}`, false},
		{"ReadAloudReaperState", `{"status":"not_armed"}`, true},
		{"ReadAloudReaperState", `{"status":"unavailable","reason":"not_running"}`, true},
		{"BoothVoiceGet", `{"outcome":"refused","reason":"flat"}`, true},
		{"BoothVoiceGet", `{"outcome":"selected"}`, false},
		{"ChapterTrackUnlink", `{"documentId":"d","mappings":[]}`, false},
	} {
		if got := pressFailure(c.call, c.answer, nil); (got != "") != c.failed {
			t.Errorf("%s %s: %q, want failed=%v", c.call, c.answer, got, c.failed)
		}
	}
}

// TestPrintTheDAWPressCost times the host half of the presses that cross the DAW link (#3657, #3272, #3647) on a seeded book, with a
// REAPER bridge that answers at once and then on each slow link profile (#3752): choosing a Booth voice (the lane switch) and the two
// reads the page makes after it, and Link and Unlink with the reads that reconcile them. scripts/dev/host-read-bench.mjs runs it.
func TestPrintTheDAWPressCost(t *testing.T) {
	book := os.Getenv(perfBookDirEnv)
	if book == "" || os.Getenv(perfLinkEnv) == "" {
		t.Skipf("set %s to a seeded book and %s=1 to time the presses that cross the DAW link", perfBookDirEnv, perfLinkEnv)
	}
	profiles, set := os.LookupEnv(perfLinkProfilesEnv)
	if !set {
		profiles = "0ms;300ms;1s;3s;10s"
	}
	if strings.Trim(profiles, "; ") == "" {
		t.Fatalf("%s names no profile", perfLinkProfilesEnv)
	}
	var table strings.Builder
	table.WriteString("| Link | Press | Host call | ms, median | ms, worst | Presses | Commands REAPER read (first press) | Refused or failed |\n")
	table.WriteString("| --- | --- | --- | --- | --- | --- | --- | --- |\n")
	for _, profile := range strings.Split(profiles, ";") {
		if strings.TrimSpace(profile) == "" {
			continue
		}
		t.Run(profile, func(t *testing.T) { timePresses(t, book, profile, &table) })
	}
	fmt.Printf("\nPresses that cross the DAW link on %s\n\n%s", book, table.String())
}

func timePresses(t *testing.T, book, profile string, table *strings.Builder) {
	t.Helper()
	link, err := bridge.ParseSlowLink(profile)
	if err != nil {
		t.Fatal(err)
	}
	// A profile left in the environment would slow the host before the run's own is set.
	t.Setenv(bridge.SlowLinkEnv, "")
	dir, voices := laneBook(t, book)
	rpp := filepath.Join(dir, "Book.rpp")
	session := t.TempDir()
	savedProjects.reset()
	host := perfHost(t, dir, func(launch *config) { launch.sessionDir = session })
	host.waitForBackground()
	if host.bridge == nil {
		t.Fatal("the host has no bridge")
	}
	saved, err := readProject(rpp)
	if err != nil {
		t.Fatal(err)
	}
	fake := &perfReaper{dir: session, rpp: rpp}
	for i, track := range saved.Tracks {
		delta := -track.Depth
		if i+1 < len(saved.Tracks) {
			delta = saved.Tracks[i+1].Depth - track.Depth
		}
		fake.rows = append(fake.rows, []string{fmt.Sprint(i), track.GUID, track.Name, fmt.Sprint(delta)})
	}
	fake.start(t, host.bridge)
	host.chapterSyncEvents = func(chapterSyncState) {}
	linkChapter(t, host, perfChapterID(0), perfGUID(1))
	if _, err := voicetracks.New(voicetracks.Config{Project: dir}).SetLayout(voicetracks.LayoutFolders); err != nil {
		t.Fatal(err)
	}
	// The page that offers each press has read the links already, so the host holds REAPER's track list as it would.
	time.Sleep(300 * time.Millisecond)
	if _, err := host.ChapterTrackLinks(); err != nil {
		t.Fatal(err)
	}
	host.chapterSyncEmits.Wait()
	client := host.bridge
	client.SetSlowLink(link)

	chapter, track := perfChapterID(1), perfGUID(2)
	if len(saved.Tracks) > 3 {
		track = saved.Tracks[3].GUID // the second chapter's track, after the folder of two voices
	}
	steps := []pressStep{
		{"Choose a voice", "BoothVoiceSet", func(i int) (string, error) { return host.BoothVoiceSet(perfChapterID(0), voices[i%2]) }},
		{"Choose a voice", "BoothVoiceGet", func(int) (string, error) { return host.BoothVoiceGet(perfChapterID(0)) }},
		{"Choose a voice", "ReadAloudReaperState", func(int) (string, error) { return host.ReadAloudReaperState(perfChapterID(0)) }},
		{"Unlink", "ChapterTrackUnlink", func(int) (string, error) { return host.ChapterTrackUnlink(chapter) }},
		{"Unlink", "ChapterTrackMapList", func(int) (string, error) { return host.ChapterTrackMapList() }},
		{"Unlink", "ChapterTrackLinks", func(int) (string, error) { return host.ChapterTrackLinks() }},
		{"Link", "ChapterTrackSet", func(int) (string, error) { return host.ChapterTrackSet(chapter, track) }},
		{"Link", "ChapterTrackMapList", func(int) (string, error) { return host.ChapterTrackMapList() }},
		{"Link", "ChapterTrackLinks", func(int) (string, error) { return host.ChapterTrackLinks() }},
	}
	presses := 5
	if link.Delay >= 3*time.Second || link.StallFor > 0 {
		presses = 3
	}
	took := make([][]float64, len(steps))
	commands := make([]string, len(steps))
	failed := make([]string, len(steps))
	failures := make([]int, len(steps))
	_, read := fake.since(0)
	for i := range presses {
		// A stall is timed from when it is set: each press meets one, not only the first.
		if link.StallFor > 0 {
			client.SetSlowLink(link)
		}
		for s, step := range steps {
			began := time.Now()
			answer, err := step.run(i)
			took[s] = append(took[s], ms(time.Since(began)))
			// A held command reaches the DAW after the call that gave up on it; give a command sent without waiting its tick.
			time.Sleep(20 * time.Millisecond)
			sent, total := fake.since(read)
			read = total
			if i == 0 {
				commands[s] = sent
			}
			if why := pressFailure(step.call, answer, err); why != "" {
				failures[s]++
				failed[s] = why
			}
		}
		host.chapterSyncEmits.Wait()
	}
	for s, step := range steps {
		slices.Sort(took[s])
		reason := "-"
		if failures[s] > 0 {
			reason = fmt.Sprintf("%d of %d: %s", failures[s], presses, failed[s])
		}
		fmt.Fprintf(table, "| %s | %s | `%s` | %.1f | %.1f | %d | %s | %s |\n",
			profile, step.press, step.call, took[s][len(took[s])/2], took[s][len(took[s])-1], presses, commands[s], reason)
	}
}
