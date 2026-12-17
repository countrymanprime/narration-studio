package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"desktop/internal/brand"
	"desktop/internal/daw"
	"desktop/internal/dawport"
	"desktop/internal/dawport/audacity"
	"desktop/internal/evidence"
	"desktop/internal/project"
	"desktop/internal/settings"
	"desktop/internal/tracks"
	"desktop/internal/voicetracks"
)

// The tracks stamp (#4303): a cheap answer to "is what the page copied from the last launch still what a read would give?", asked before
// the page reads the tracks and the chapter links again. It decodes nothing and asks REAPER nothing: stats, one folder listing and the
// heartbeat's snapshot, so a page may ask it on every focus and timer without cost that grows with the book. It never opens project.json or
// the settings document through their readers, so it cannot quarantine a corrupt one.
//
// Which .rpp a read would choose is decided from project.json (the link) and the settings document (the narrator's pick), and neither is
// decoded here. The stamp instead covers every input of that choice by its file identity, size and modification time (project.json, the
// settings document, the Audacity snapshot, and each .rpp in the project folder), so a change of choice changes the stamp without the
// choice being made. The one thing it cannot see that way is a linked .rpp outside the project folder: its path is only in project.json, so
// the stamp takes it from the selection the last TracksLive or ChapterTrackLinks read made (selectionMemo), valid while project.json and the
// settings document are as they were then. Before any such read, or after project.json changed, that file is not covered and the stamp
// differs from one taken warm, which only costs the page one read.
//
// The stamp can still be wrong in one direction, a file changed without the stamp moving (a change within the filesystem's timestamp
// grain, a copy that keeps size, time and identity). The racy-time rule below narrows it; the rest is covered on the page's side by the
// launch check (the copy is read again once the live list answers) and the 5-minute verify read.

// How REAPER stands to the selected project, as the last heartbeat has it.
const (
	// tracksStampPresent: REAPER is answering, has the selected project open, and sends the track list's revision, so its track list is the live one.
	tracksStampPresent = "present"
	// tracksStampAbsent: REAPER answered or the app has waited long enough to know it does not: not running, or another project open.
	tracksStampAbsent = "absent"
	// tracksStampUnknown: the stamp cannot say yet, so the page reads: no heartbeat has been heard since this project opened and the first may still be on its
	// way, or REAPER answers for a project whose selection no read has made yet, or its heartbeat names no usable revision.
	tracksStampUnknown = "unknown"
)

// tracksStampGrace is how long past heartbeatTimeout a project that has heard nothing still answers "unknown": the script's first beat may
// take a tick, and a page that took "absent" for it would show REAPER's tracks as the saved file's. It is counted from when this project's
// heartbeat tracker was built, so a project switch starts it again.
const tracksStampGrace = 2 * time.Second

// tracksStampRacy is how close to now a stamped file's modification time may be before the stamp stops vouching for it: a second write
// within the filesystem's timestamp grain leaves size and time as they were, so such a stamp is salted to differ on every ask until the
// file is older.
const tracksStampRacy = 2 * time.Second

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
	stamp := tracksStamp{Live: tracksStampAbsent}
	if svc.config.projectFolder == "" {
		return stamp, nil
	}
	selected, haveSelected := svc.tracksCache.recallSelection(selectionKey(svc.config.projectFolder))
	stamp.Saved = h.savedTracksStamp(svc.config.projectFolder, selected)
	stamp.Live, stamp.Revision = h.liveTracksStamp(svc, selected, haveSelected)
	return stamp, nil
}

// liveTracksStamp is how REAPER stands to selected, from one snapshot of the heartbeat, decided as liveProject decides it: the same file by
// sameProjectFile (path ignoring case, or the same file on disk), and a saved project only.
func (h *Host) liveTracksStamp(svc hostServices, selected string, haveSelected bool) (live, revision string) {
	if svc.reachability == nil {
		return tracksStampAbsent, ""
	}
	snapshot, ok := svc.reachability.(interface{ Standing() daw.Standing })
	if !ok {
		return tracksStampUnknown, ""
	}
	standing := snapshot.Standing()
	if !standing.Reachable {
		if !standing.Heard && standing.Age < daw.HeartbeatTimeout()+tracksStampGrace {
			return tracksStampUnknown, ""
		}
		return tracksStampAbsent, ""
	}
	resolver, _ := h.dawResolverFor(svc)
	if !resolver.Support(dawport.CapHeartbeat).Available {
		return tracksStampUnknown, ""
	}
	if !haveSelected {
		return tracksStampUnknown, ""
	}
	if standing.Unsaved || !sameProjectFile(standing.RPP, selected) {
		return tracksStampAbsent, ""
	}
	if wire := wireRevision(standing.Revision); wire != "" {
		return tracksStampPresent, wire
	}
	return tracksStampUnknown, ""
}

// tracksStampFiles are the files a read of the tracks and the chapter links uses besides the .rpp it selects: the manifest (the link to
// the .rpp), the settings document (the narrator's pick of one), the Audacity snapshot (a project that records with Audacity), the
// manuscript (chapters and ids), its notes (subtitles and kinds), the confirmed links and the voice setup (members, voices).
func tracksStampFiles(folder string) []string {
	return []string{
		project.Path(folder),
		settings.ProjectFile(folder),
		audacity.SnapshotPath(folder),
		filepath.Join(folder, brand.ProjectFolder, "manuscript", "manuscript.json"),
		filepath.Join(folder, brand.ProjectFolder, "manuscript-notes.json"),
		evidence.MappingFile(folder),
		voicetracks.File(folder),
	}
}

// selectionKey is the state of the two files that decide which .rpp is selected (project.json and the settings document), so a remembered
// selection is used only while they are as they were when it was made.
func selectionKey(folder string) string {
	a, _ := statFile(project.Path(folder))
	b, _ := statFile(settings.ProjectFile(folder))
	return a + "|" + b
}

// rememberSelection records the .rpp a read of the tracks or the links chose (svc's selection memo), for the stamp to cover when it is
// outside the project folder.
func rememberSelection(svc hostServices, selected string) {
	svc.tracksCache.rememberSelection(selected, selectionKey(svc.config.projectFolder))
}

// statFile is path's identity, size and modification time as one string, and its modification time. A file that is not there is "absent",
// a directory where a file belongs "notfile", any other failure "error": the class, never the OS's words, so the same state hashes the same
// on every platform and in every language.
func statFile(path string) (string, time.Time) {
	info, err := os.Stat(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return "absent", time.Time{}
	case err != nil:
		return "error", time.Time{}
	case info.IsDir():
		return "notfile", time.Time{}
	}
	return fileIdentity(path, info) + "/" + strconv.FormatInt(info.Size(), 10) + "/" + strconv.FormatInt(info.ModTime().UnixNano(), 10), info.ModTime()
}

// savedTracksStamp hashes, for each file a read depends on (tracksStampFiles, every .rpp in the project folder, and the remembered
// selection when it is elsewhere), its path and statFile. A file that is not there counts as absent, so its arrival changes the stamp. When
// a file was modified within tracksStampRacy of now, the stamp also takes a number that is new on every ask.
func (h *Host) savedTracksStamp(folder, remembered string) string {
	sum := sha256.New()
	put := func(parts ...string) {
		for _, part := range parts {
			sum.Write([]byte(strconv.Itoa(len(part)) + ":" + part))
		}
	}
	files := tracksStampFiles(folder)
	candidates, err := tracks.Discover(folder)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		put("folder", "absent")
	case err != nil:
		put("folder", "error")
	}
	files = append(files, candidates...)
	if remembered != "" && remembered != audacity.SnapshotPath(folder) && !contains(candidates, remembered) {
		files = append(files, remembered)
	}
	now := time.Now
	if h.stampNow != nil {
		now = h.stampNow
	}
	moment, racy := now(), false
	for _, path := range files {
		state, modified := statFile(path)
		put(path, state)
		if !modified.IsZero() && moment.Sub(modified) < tracksStampRacy {
			racy = true
		}
	}
	if racy {
		put("racy", strconv.FormatUint(h.stampSeq.Add(1), 10))
	}
	return hex.EncodeToString(sum.Sum(nil))[:16]
}
