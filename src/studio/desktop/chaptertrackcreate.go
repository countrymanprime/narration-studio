package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/evidence"
	"desktop/internal/tracks"
	"desktop/internal/voicetracks"
)

// narratorVoice is the name of the one child a new chapter folder gets: the Booth's voice for key 0 (voiceFor).
const narratorVoice = "Narrator"

// "Create a track for this chapter and link it": offered when a chapter has no track to record on. The engine's half is the
// DAW port's track_create role (track_create in narration_track_create.lua and bridge.Actions.CreateTrack for REAPER,
// audacity.Session.CreateTrack for Audacity 3), harness- and fake-pipe-tested; this file is the caller. It is sent only from a
// click, with the chapter id, never a name from the UI: the track is named here, after the chapter's display title, the same
// rule chapterLinksFor and the name matcher use, so the new track also matches its chapter by name.
//
// In a Voice folders project (voice-tracks.json, docs/prds/booth-voice-tracks.prd.md) a chapter is a folder whose children are its voices,
// so on an engine with folder tracks (dawport.FolderTrackCreator) the press adds a folder named after the chapter holding one child named
// Narrator (key 0 in the Booth), and links the chapter to the folder (#2840, part 2). The layout is read at the press, so a switch made after
// the page drew its button decides; the answer's voice says a folder was made.

// The outcomes and the refusal reasons ChapterTrackCreate answers. standalone and not_running are the shared words
// (reaperStandalone, reaperNotRunning); the others are this action's own.
const (
	trackCreateCreated     = "created"
	trackCreateRefused     = "refused"
	trackCreateRecording   = "recording"
	trackCreateUnsupported = "unsupported"
	// The chapter already has a track the project has (or one this app just added): Change or Clear it instead (#2958, B2).
	trackCreateAlreadyLinked = "already_linked"
	// A track (or folder) already has the name the new one would get: link that one with the picker (#2958, F2).
	trackCreateNameTaken = "name_taken"
	// The engine added the track but the link could not be saved (#2958, B6): the sentence names the track to link by hand.
	trackCreateLinkFailed = "link_failed"
)

// chapterTrackCreates serialises ChapterTrackCreate across the app, so two presses for one chapter (a double click, a remount, two
// windows) add one track: the second runs after the first has linked the chapter and is refused as already_linked. made holds the
// tracks this app added this session, by GUID key, with their names: they are the chapter's even before the project is saved, when
// neither the saved file nor (with the engine not answering) the live list has them.
var chapterTrackCreates = &chapterTrackCreateLock{made: map[string]string{}, pending: map[string]pendingCreate{}}

// chapterTrackCreateLock is chapterTrackCreates' type: the lock every create holds, and the tracks made under it.
type chapterTrackCreateLock struct {
	mu sync.Mutex
	// +checklocks:mu
	made map[string]string
	// pending holds, by project and chapter, the creates REAPER read and has not confirmed (#3645): for pendingVoiceFor the next press
	// looks for the track and sends nothing.
	// +checklocks:mu
	pending map[string]pendingCreate
}

// pendingCreate is one create with no confirmation: when it was sent, and the GUID keys of the tracks REAPER listed just before it
// (nil when they were not read from REAPER, and then no track can be told to be its own).
type pendingCreate struct {
	sent   time.Time
	before map[string]bool
}

// setChapterLink writes the new track's link; a seam so a test can make the write fail after the engine added the track.
var setChapterLink = func(store *evidence.MappingStore, documentID, chapterID, chapterTitle, trackGUID string) (evidence.ChapterLinkSet, error) { // +checklocksignore: a test seam, called under the create lock by chance
	return store.SetChapter(documentID, chapterID, chapterTitle, trackGUID)
}

// chapterTrackCreated is ChapterTrackCreate's answer when the track was added and linked: ChapterTrackSet's payload (the link
// as written, the link it displaced, which is always null for a new track, and every link that remains) and the new track. Voice is the
// Narrator child when the track is a new chapter folder (Voice folders), absent for a plain track.
type chapterTrackCreated struct {
	Outcome string `json:"outcome"`
	chapterTrackSetResult
	Track createdTrack  `json:"track"`
	Voice *createdTrack `json:"voice,omitempty"`
	// Children are every child the folder was made with, in order, the Narrator (Voice) first (#3748). NotVoice marks Extras. Absent for a plain track.
	Children []createdChild `json:"children,omitempty"`
	// Message is a sentence for the narrator when the create is partly done: fewer children than asked for, or Extras not marked.
	Message string `json:"message,omitempty"`
}

// createdChild is one child of a new chapter folder: its track, and whether it is marked as not a voice (Extras).
type createdChild struct {
	createdTrack
	NotVoice bool `json:"notVoice"`
}

// createdTrack is the track the engine added: its id (a GUID in REAPER), its name and its 0-based index in the project's tracks.
type createdTrack struct {
	GUID  string `json:"guid"`
	Name  string `json:"name"`
	Index int    `json:"index"`
}

// chapterTrackCreateRefusal is ChapterTrackCreate's answer when nothing was added: why, and a sentence for the narrator that names
// the engine (readAloudAdapterName), never a hard-coded one.
type chapterTrackCreateRefusal struct {
	Outcome string `json:"outcome"`
	Reason  string `json:"reason"`
	Message string `json:"message"`
}

func trackCreateRefusedWith(reason, message string) chapterTrackCreateRefusal {
	return chapterTrackCreateRefusal{Outcome: trackCreateRefused, Reason: reason, Message: message}
}

// trackCreatorFrom asks svc's DAW port resolver for the track_create role and says why when it is not available now. With no
// resolver the engine is not connected (standalone). A role that breaks its adapter's declaration (*dawport.RoleError) is a
// failure, not a refusal the narrator can act on.
func trackCreatorFrom(svc hostServices) (dawport.TrackCreator, dawport.Support) {
	if svc.dawPortResolver == nil {
		return nil, dawport.Support{Reason: dawport.ReasonStandalone}
	}
	creator, err := dawport.Role[dawport.TrackCreator](svc.dawPortResolver, dawport.CapTrackCreate)
	if err != nil {
		var notSupported *dawport.NotSupportedError
		if errors.As(err, &notSupported) {
			return nil, notSupported.Support
		}
		return nil, dawport.Support{Reason: dawport.ReasonFailed, Message: err.Error()}
	}
	return creator, dawport.Support{Available: true}
}

// destinationNoun is what a chapter is linked to and records on, from the project's layout: a folder of voices or a track. The UI's
// destinationFor (components/engine/destination.ts) holds the same words, so a sentence from either side follows the one setting (#3271).
func destinationNoun(folders bool) string {
	if folders {
		return "folder"
	}
	return "track"
}

// engineHasFolders is whether the open project's engine makes folder tracks. A Voice folders project on an engine
// without them is flat for every sentence that names where a chapter records (#3271).
func engineHasFolders(svc hostServices) bool {
	return dawport.Classify(readAloudAdapterName(svc)).FolderTracks()
}

// canMakeFolders is whether creator adds a chapter folder; with no creator (the engine refused) it is what the project's engine makes.
func canMakeFolders(svc hostServices, creator dawport.TrackCreator) bool {
	if creator == nil {
		return engineHasFolders(svc)
	}
	_, ok := creator.(dawport.FolderTrackCreator)
	return ok
}

// layoutNoun is destinationNoun for the open project: its layout read at the call (a project with no setting is flat) and its engine's folders.
func layoutNoun(svc hostServices) string {
	folders, err := voiceFoldersLayout(svc)
	return destinationNoun(err == nil && folders && engineHasFolders(svc))
}

// notAFolderSentence says why a chapter has no folder of voices to work in: flat when the project is flat (it records on one track), and
// folders when the project's layout is Voice folders, where the chapter's link is not a folder yet. A flat sentence never shows on a folders project (#3271).
func notAFolderSentence(svc hostServices, flat, folders string) string {
	if layoutNoun(svc) == "folder" {
		return folders
	}
	return flat
}

// addByHand is how to do an add this app could not: the same thing by hand in the engine, a folder with a Narrator track in it for a folder.
func addByHand(noun, title, engine string) string {
	narrator := ""
	if noun == "folder" {
		narrator = ", with a " + narratorVoice + " track in it"
	}
	return fmt.Sprintf("Add a %s named “%s” in %s%s, then link it.", noun, title, engine, narrator)
}

// trackCreateUnavailable words a track_create that the resolver refused, by its reason, in the engine's name. noun is what was to be added.
func trackCreateUnavailable(name, title string, support dawport.Support, noun string) chapterTrackCreateRefusal {
	switch support.Reason {
	case dawport.ReasonStandalone:
		return trackCreateRefusedWith(reaperStandalone, fmt.Sprintf("%s is not connected to this app, so no %s can be added. Start %s, then try again.", name, noun, name))
	case dawport.ReasonNotRunning:
		return trackCreateRefusedWith(reaperNotRunning, fmt.Sprintf("%s is not answering, so no %s can be added. Check that %s is open, then try again.", name, noun, name))
	case dawport.ReasonNotYet, dawport.ReasonUnsupported:
		return trackCreateRefusedWith(trackCreateUnsupported, fmt.Sprintf("%s cannot add a %s for a chapter from this app. %s", name, noun, addByHand(noun, title, name)))
	default:
		return trackCreateRefusedWith(refusedFailed, trackCreateFailedSentence(name, title, support.Message, noun))
	}
}

// trackCreateFailedSentence is the sentence for an add that failed: what went wrong, and how to do it by hand.
func trackCreateFailedSentence(name, title, why, noun string) string {
	why = strings.TrimRight(strings.TrimSpace(why), ".")
	if why == "" {
		return fmt.Sprintf("%s could not add the %s. %s", name, noun, addByHand(noun, title, name))
	}
	return fmt.Sprintf("%s could not add the %s: %s. %s", name, noun, why, addByHand(noun, title, name))
}

// trackCreateError turns what CreateTrack answered into a refusal. A bridge that went away or stopped answering is the
// connection's own reason.
func trackCreateError(name, title string, err error, noun string) chapterTrackCreateRefusal {
	switch {
	case errors.Is(err, bridge.ErrRecording):
		return trackCreateRefusedWith(trackCreateRecording, fmt.Sprintf("%s is recording. Stop the take, then create the %s.", name, noun))
	case errors.Is(err, bridge.ErrUnavailable):
		return trackCreateUnavailable(name, title, dawport.Support{Reason: dawport.ReasonStandalone}, noun)
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
		return trackCreateRefusedWith(refusedFailed, fmt.Sprintf("%s did not finish adding the %s in time. Look in %s: it may already be there.", name, noun, name))
	case errors.Is(err, bridge.ErrAnswerLate):
		// REAPER took the command and has not confirmed it (#3645): the track may exist, so "not answering" and a retry would be wrong.
		return trackCreateRefusedWith(refusedFailed, fmt.Sprintf("%s took the command but has not confirmed the %s yet. Look in %s before trying again: it may already be there.", name, noun, name))
	case errors.Is(err, bridge.ErrNoAnswer):
		return trackCreateUnavailable(name, title, dawport.Support{Reason: dawport.ReasonNotRunning}, noun)
	}
	return trackCreateRefusedWith(refusedFailed, trackCreateFailedSentence(name, title, err.Error(), noun))
}

// chapterTrackCreateIn adds a track named after chapterID's display title with creator and links the chapter to it with the same
// store call ChapterTrackSet makes. support is why creator is nil (trackCreatorFrom). A chapter the manuscript does not have is a
// hard error, as for ChapterTrackSet; the opening and closing credits count as chapters and name their track after their title.
// Anything that keeps the track from being added is a refusal, and then nothing is linked. In a Voice folders project the folder is made with its
// Narrator, then the voices and Extras of choice (the remembered pick when choice is nil, #3748).
func chapterTrackCreateIn(ctx context.Context, svc hostServices, creator dawport.TrackCreator, support dawport.Support, chapterID string, choice *chapterCreateChoice) (any, error) {
	documentID, store, err := mappingContext(svc)
	if err != nil {
		return nil, err
	}
	title, _, err := chapterLinksFor(svc, chapterID)
	if err != nil {
		return nil, err
	}
	storedTitle, ok, err := chapterTitle(svc, chapterID)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, fmt.Errorf("that chapter is not part of the current manuscript")
	}
	name := readAloudAdapterName(svc)
	if strings.TrimSpace(title) == "" {
		return trackCreateRefusedWith(refusedFailed, "This chapter has no title to name a track after. Give it a title in the manuscript, then try again."), nil
	}
	folders, err := voiceFoldersLayout(svc)
	if err != nil {
		return nil, err
	}
	// What this press adds: a folder only when the layout asks for one and the engine can make it, so no sentence promises a folder an engine cannot add.
	noun := destinationNoun(folders && canMakeFolders(svc, creator))
	chapterTrackCreates.mu.Lock()
	defer chapterTrackCreates.mu.Unlock()
	// Read after the lock: a create that held it may have linked this chapter.
	_, links, err := chapterLinksFor(svc, chapterID)
	if err != nil {
		return nil, err
	}
	present, live, known := projectTracksRead(ctx, svc)
	if refusal, refused := alreadyLinked(name, noun, links, chapterTrackCreates.made, present, known); refused {
		return refusal, nil
	}
	key := svc.config.projectFolder + "\x00" + documentID + "\x00" + chapterID
	var adopted *tracks.Track
	pending, waiting := chapterTrackCreates.pending[key]
	waiting = waiting && time.Since(pending.sent) < pendingVoiceFor
	if waiting && live {
		if found, ok, err := lateTrack(store, documentID, pending.before, present, title); err != nil {
			return nil, err
		} else if ok {
			adopted = &found
		}
	}
	if taken, ok := trackNamed(present, title); ok && adopted == nil && (!waiting || pending.before == nil) {
		kind := "track"
		if taken.IsFolder {
			kind = "folder"
		}
		return trackCreateRefusedWith(trackCreateNameTaken, fmt.Sprintf("%s already has a %s named “%s”. Link that one with the picker instead of adding another.", name, kind, strings.TrimSpace(taken.Name))), nil
	}
	if waiting && adopted == nil {
		return trackCreateRefusedWith(refusedFailed, fmt.Sprintf("%s took an earlier request for a %s named “%s” and has not confirmed it. Look in %s: it may already be there. If it is not, try again in two minutes.", name, noun, title, name)), nil
	}
	if creator == nil && adopted == nil {
		return trackCreateUnavailable(name, title, support, noun), nil
	}
	children := []string{narratorVoice}
	if folders && canMakeFolders(svc, creator) {
		if children, err = createChildren(svc, choice); err != nil {
			return nil, err
		}
	}
	var created dawport.CreatedTrack
	var made []createdTrack
	if adopted != nil {
		created, made = adoptedChapterTrack(present, *adopted)
	} else {
		created, made, err = createChapterTrack(ctx, creator, title, folders, children)
		svc.tracksCache.Invalidate() // a create that timed out may still have made the track: the next list is read again
		// REAPER read the command and has not confirmed it (#3645): read the tracks back and take the one it made. A command it never
		// read was taken back, so nothing can land. ctx may be spent, so the read has its own time.
		if errors.Is(err, bridge.ErrAnswerLate) {
			var before map[string]bool
			if live {
				before = guidKeys(present)
			}
			after, readLive, _ := projectTracksRead(context.Background(), svc)
			var found tracks.Track
			ok := false
			if readLive {
				var listErr error
				if found, ok, listErr = lateTrack(store, documentID, before, after, title); listErr != nil {
					return nil, listErr
				}
			}
			if ok {
				created, made = adoptedChapterTrack(after, found)
				err = nil
			} else {
				chapterTrackCreates.pending[key] = pendingCreate{sent: time.Now(), before: before}
			}
		}
		if err != nil {
			return trackCreateError(name, title, err, noun), nil
		}
	}
	delete(chapterTrackCreates.pending, key)
	chapterTrackCreates.made[guidKey(created.GUID)] = created.Name
	var voice *createdTrack
	var kids []createdChild
	var notes []string
	if len(made) > 0 {
		voice = &made[0]
		setup, _ := voicetracks.New(voicetracks.Config{Project: svc.config.projectFolder, Reporter: svc.settings.Reporter()}).Get()
		extrasVoice := extrasIsVoice(setup)
		for position, child := range made {
			isExtras := position > 0 && strings.EqualFold(oneLineName(child.Name), extrasName) && !extrasVoice
			kids = append(kids, createdChild{createdTrack: child, NotVoice: isExtras})
			if isExtras {
				if _, err := voicetracks.New(voicetracks.Config{Project: svc.config.projectFolder, Reporter: svc.settings.Reporter()}).SetNotVoice(child.GUID, true); err != nil {
					notes = append(notes, fmt.Sprintf("“%s” was added but could not be marked as not a voice: %s. Mark it in the Engine panel.", child.Name, strings.TrimRight(strings.TrimSpace(err.Error()), ".")))
				}
				continue
			}
			// The folder and its voices are in the engine but not in the saved project until the narrator saves: the Booth records on a voice and
			// lists it from what the app made (chapterVoices), not from the saved file alone, or the press would arm the folder itself (#3271).
			svc.boothVoices.add(created.GUID, BoothVoiceTrack{GUID: child.GUID, Name: child.Name})
		}
		if len(made) < len(children) {
			notes = append(notes, fmt.Sprintf("%s added %d of the %d tracks asked for. Add the rest in %s.", name, len(made), len(children), name))
		}
		if note := rememberCreateChoice(svc, choice); note != "" {
			notes = append(notes, note)
		}
	}
	set, err := setChapterLink(store, documentID, chapterID, storedTitle, created.GUID)
	if err != nil {
		why := strings.TrimRight(strings.TrimSpace(err.Error()), ".")
		return trackCreateRefusedWith(trackCreateLinkFailed, fmt.Sprintf("%s added the %s “%s”, but its link could not be saved: %s. Choose “%s” in the chapter's picker to link it.", name, destinationNoun(voice != nil), created.Name, why, created.Name)), nil
	}
	mappings, err := store.List(documentID)
	if err != nil {
		return nil, err
	}
	return chapterTrackCreated{
		Outcome:               trackCreateCreated,
		chapterTrackSetResult: chapterTrackSetResult{DocumentID: documentID, ChapterLinkSet: set, Mappings: mappings},
		Track:                 createdTrack{GUID: created.GUID, Name: created.Name, Index: created.Index},
		Voice:                 voice,
		Children:              kids,
		Message:               strings.Join(notes, " "),
	}, nil
}

// projectTracksRead is the project's tracks as the engine has them now (live), or the saved file's when it is not answering
// (tracksLiveIn); known is false when neither could be read.
func projectTracksRead(ctx context.Context, svc hostServices) (present []tracks.Track, live, known bool) {
	lister, support := trackListerFrom(svc)
	ctx, cancel := context.WithTimeout(ctx, tracksLiveTimeout)
	defer cancel()
	answer, err := tracksLiveIn(ctx, svc, lister, support, time.Now())
	if err != nil {
		return nil, false, false
	}
	return answer.Project.Tracks, answer.Source == tracksSourceLive, true
}

func guidKeys(present []tracks.Track) map[string]bool {
	keys := map[string]bool{}
	for _, track := range present {
		keys[guidKey(track.GUID)] = true
	}
	return keys
}

// lateTrack is the track a create with no confirmation made: the one track of present named for title that is not in before and
// that no chapter is linked to. With none, several or no before, nothing says which it is.
func lateTrack(store *evidence.MappingStore, documentID string, before map[string]bool, present []tracks.Track, title string) (tracks.Track, bool, error) {
	if before == nil {
		return tracks.Track{}, false, nil
	}
	mappings, err := store.List(documentID)
	if err != nil {
		return tracks.Track{}, false, err
	}
	taken := map[string]bool{}
	for _, mapping := range mappings {
		taken[guidKey(mapping.TrackGUID)] = true
	}
	var found []tracks.Track
	for _, track := range present {
		if !before[guidKey(track.GUID)] && !taken[guidKey(track.GUID)] && strings.EqualFold(oneLineName(track.Name), oneLineName(title)) {
			found = append(found, track)
		}
	}
	if len(found) != 1 {
		return tracks.Track{}, false, nil
	}
	return found[0], true, nil
}

// alreadyLinked refuses a create for a chapter linked to a track the project has, or to one this app added (made, not saved yet), naming
// it. A link to a track that is gone ("Track missing") is not refused: a new track replaces it. With the tracks unknown, any link refuses.
// made is chapterTrackCreates.made, read by a caller that holds its lock.
func alreadyLinked(name, noun string, links []string, made map[string]string, present []tracks.Track, known bool) (chapterTrackCreateRefusal, bool) {
	for _, link := range links {
		trackName, found := made[guidKey(link)]
		for _, track := range present {
			if guidKey(track.GUID) == guidKey(link) {
				trackName, found = track.Name, true
			}
		}
		if found || !known {
			named := "a track"
			if strings.TrimSpace(trackName) != "" {
				named = fmt.Sprintf("“%s”", strings.TrimSpace(trackName))
			}
			return trackCreateRefusedWith(trackCreateAlreadyLinked, fmt.Sprintf("This chapter is already linked to %s in %s. Change or clear that link instead of adding another %s.", named, name, noun)), true
		}
	}
	return chapterTrackCreateRefusal{}, false
}

// trackNamed is the first of present whose name is the one a new track named title would get (trimmed, a line break or tab as a space,
// ignoring case): a plain track or a folder.
func trackNamed(present []tracks.Track, title string) (tracks.Track, bool) {
	want := oneLineName(title)
	for _, track := range present {
		if strings.EqualFold(oneLineName(track.Name), want) {
			return track, true
		}
	}
	return tracks.Track{}, false
}

// adoptedChapterTrack is a track read back from present as createChapterTrack answers one it made: it, and a folder's direct children.
func adoptedChapterTrack(present []tracks.Track, track tracks.Track) (dawport.CreatedTrack, []createdTrack) {
	members, _ := tracks.Project{Tracks: present}.WithDescendants(track.GUID)
	var made []createdTrack
	for _, member := range members {
		if member.Depth == track.Depth+1 {
			made = append(made, createdTrack{GUID: member.GUID, Name: member.Name, Index: member.Index})
		}
	}
	return dawport.CreatedTrack{GUID: track.GUID, Name: track.Name, Index: track.Index}, made
}

// oneLineName is a track name as track_create stores it: trimmed, with each run of line breaks and tabs as one space.
func oneLineName(text string) string {
	return strings.TrimSpace(strings.Join(strings.FieldsFunc(text, func(r rune) bool { return r == '\r' || r == '\n' || r == '\t' }), " "))
}

// voiceFoldersLayout says whether the open project's chapters are folders of voices (voice-tracks.json); a project with no file is flat.
func voiceFoldersLayout(svc hostServices) (bool, error) {
	setup, err := voicetracks.New(voicetracks.Config{Project: svc.config.projectFolder, Reporter: svc.settings.Reporter()}).Get()
	if err != nil {
		return false, err
	}
	return setup.Layout == voicetracks.LayoutFolders, nil
}

// createChapterTrack adds the chapter's track named title: a folder holding children (the Narrator first) when folders is set and the engine has
// folder tracks, else one plain track. made are the children the engine answered, in order: fewer than asked for from a script older than #3748,
// none for a plain track (and for a folder request an older script answered with one).
func createChapterTrack(ctx context.Context, creator dawport.TrackCreator, title string, folders bool, children []string) (dawport.CreatedTrack, []createdTrack, error) {
	folderCreator, ok := creator.(dawport.FolderTrackCreator)
	if !folders || !ok {
		created, err := creator.CreateTrack(ctx, title)
		return created, nil, err
	}
	created, err := folderCreator.CreateFolderTrack(ctx, title, children...)
	if err != nil {
		return created.Folder, nil, err
	}
	var made []createdTrack
	for _, child := range created.Children() {
		made = append(made, createdTrack{GUID: child.GUID, Name: child.Name, Index: child.Index})
	}
	return created.Folder, made, nil
}
