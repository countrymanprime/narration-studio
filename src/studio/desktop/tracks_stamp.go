package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"desktop/internal/brand"
	"desktop/internal/daw"
	"desktop/internal/evidence"
	"desktop/internal/voicetracks"
)

// The tracks stamp (#4303): a cheap answer to "is what the page copied from the last launch still what a read would give?", asked before
// the page reads the tracks and the chapter links again. It reads no .rpp and asks REAPER nothing: a few os.Stat calls and the heartbeat's
// getters, so a page may ask it on every focus and timer without cost that grows with the book.

// How REAPER stands to the selected project, as the last heartbeat has it.
const (
	// tracksStampPresent: REAPER is answering and has the selected project open, so its track list is the live one.
	tracksStampPresent = "present"
	// tracksStampAbsent: REAPER answered or the app has waited long enough to know it does not: not running, or another project open.
	tracksStampAbsent = "absent"
	// tracksStampUnknown: no heartbeat has been heard since the app started, and the first one may still be on its way.
	tracksStampUnknown = "unknown"
)

// tracksStampGrace is how long past heartbeatTimeout a host that has heard nothing still answers "unknown": the script's first beat may
// take a tick, and a page that took "absent" for it would show REAPER's tracks as the saved file's.
const tracksStampGrace = 2 * time.Second

// tracksStampNow is the clock the stamp judges the host's age by; a test sets it.
var tracksStampNow = time.Now

// tracksStamp is TracksStamp's payload. Saved is opaque: equal strings mean the files a read of the tracks and the chapter links would
// use are the same ones as when it was last equal; "" with no project. Live says how REAPER stands to the selected project, and
// Revision is the heartbeat's track-list revision when Live is present, else "".
type tracksStamp struct {
	Saved    string `json:"saved"`
	Live     string `json:"live"`
	Revision string `json:"revision"`
}

func (h *Host) tracksStamp() (tracksStamp, error) {
	svc := h.services()
	selected, selectedErr := selectedProjectFile(svc.config.projectFolder, svc.settings)
	stamp := tracksStamp{Live: tracksStampAbsent}
	if svc.config.projectFolder != "" {
		stamp.Saved = savedTracksStamp(svc.config.projectFolder, selected, selectedErr)
	}
	switch {
	case selectedErr == nil && svc.reachability != nil && svc.reachability.Matches(selected):
		stamp.Live = tracksStampPresent
		stamp.Revision, _ = h.heartbeatTracks(svc)
	case svc.reachability != nil && !heardHeartbeat(svc.reachability) && tracksStampNow().Sub(h.launched) < daw.HeartbeatTimeout()+tracksStampGrace:
		stamp.Live = tracksStampUnknown
	}
	return stamp, nil
}

// heardHeartbeat reports whether the tracker has ever heard a heartbeat; a tracker that cannot say counts as having heard one.
func heardHeartbeat(beat any) bool {
	if known, ok := beat.(interface{ LastSeenAge() (time.Duration, bool) }); ok {
		_, heard := known.LastSeenAge()
		return heard
	}
	return true
}

// tracksStampFiles are the files a read of the tracks and the chapter links uses besides the selected project file: the manuscript
// (chapters and ids), its notes (subtitles and kinds), the confirmed links and the voice setup (members, voices).
func tracksStampFiles(folder string) []string {
	return []string{
		filepath.Join(folder, brand.ProjectFolder, "manuscript", "manuscript.json"),
		filepath.Join(folder, brand.ProjectFolder, "manuscript-notes.json"),
		evidence.MappingFile(folder),
		voicetracks.File(folder),
	}
}

// savedTracksStamp hashes the selected project file's path, or why none is selected, with each file's size and modification time to the
// nanosecond. A file that is not there counts as absent, so its arrival changes the stamp.
func savedTracksStamp(folder, selected string, selectedErr error) string {
	sum := sha256.New()
	put := func(parts ...string) {
		for _, part := range parts {
			sum.Write([]byte(strconv.Itoa(len(part)) + ":" + part))
		}
	}
	files := tracksStampFiles(folder)
	if selectedErr != nil {
		put("error", selectedErr.Error())
	} else {
		put("rpp", selected)
		files = append([]string{selected}, files...)
	}
	for _, path := range files {
		info, err := os.Stat(path)
		if err != nil || info.IsDir() {
			put(path, "absent")
			continue
		}
		put(path, fmt.Sprint(info.Size()), strconv.FormatInt(info.ModTime().UnixNano(), 10))
	}
	return hex.EncodeToString(sum.Sum(nil))[:16]
}
