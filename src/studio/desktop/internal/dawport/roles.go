package dawport

import (
	"context"
	"errors"
	"math"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/daw"
	"desktop/internal/tracks"
)

// The values the roles exchange. They are aliases of the types the REAPER bridge and the .rpp reader already use, so the REAPER
// adapter wraps today's code without converting anything and a consumer moved onto a role keeps its types (migrating a consumer changes
// constructors, not bodies). A caller names them through this package; when a second engine needs a neutral shape, the alias
// becomes a type here and no caller changes.
type (
	Event        = bridge.Event
	Subscription = bridge.Subscription

	Target       = bridge.Target
	Navigated    = bridge.Navigated
	LoopStarted  = bridge.LoopStarted
	LoopStopped  = bridge.LoopStopped
	Marker       = bridge.Marker
	MarkerResult = bridge.MarkerResult

	TrackState      = bridge.TrackState
	TrackItem       = bridge.TrackItem
	SelectedTrack   = bridge.SelectedTrack
	CreatedTrack    = bridge.CreatedTrack
	CreatedFolder   = bridge.CreatedFolder
	LiveTracks      = bridge.LiveTracks
	LiveTrack       = bridge.LiveTrack
	Armed           = bridge.Armed
	MonitorReleased = bridge.MonitorReleased
	RecordStarted   = bridge.RecordStarted
	RecordOptions   = bridge.RecordOptions
	StartRule       = bridge.StartRule
	RecordStopped   = bridge.RecordStopped
	RecordEnded     = bridge.RecordEnded
	VoiceSwitched   = bridge.VoiceSwitched
	FolderMove      = bridge.FolderMove
	FolderPlan      = bridge.FolderPlan
	PlayPosition    = bridge.PlayPosition
	PunchPreroll    = bridge.PunchPreroll
	DawMeters       = bridge.DawMeters
	ChapterSoloed   = bridge.ChapterSoloed
	SoloReleased    = bridge.SoloReleased

	Region         = bridge.Region
	RegionsCreated = bridge.RegionsCreated
	ActiveTakeSet  = bridge.ActiveTakeSet

	VoiceSampleRegionKept    = bridge.VoiceSampleRegionKept
	VoiceSampleRegionRemoved = bridge.VoiceSampleRegionRemoved
	VoiceSampleRegions       = bridge.VoiceSampleRegions
	VoiceSampleRegion        = bridge.VoiceSampleRegion

	FXChains       = bridge.FXChains
	FXChainApplied = bridge.FXChainApplied

	GainCandidate   = bridge.GainCandidate
	ApplyGainResult = bridge.ApplyGainResult
	ReadGainResult  = bridge.ReadGainResult

	FilePreview        = bridge.FilePreview
	FilePreviewStarted = bridge.FilePreviewStarted
	FilePreviewStopped = bridge.FilePreviewStopped
	PreviewPosition    = daw.Preview
	FileRevealed       = bridge.FileRevealed

	Project = tracks.Project

	Transport = daw.Transport
)

// The mastering port's DAW row exchanges values the bridge has no command for yet, so they are dawport's own types rather
// than aliases: the REAPER phase that builds render_with_fx and master_chain_read gives the bridge matching shapes.

// MacroRender asks the engine to apply one named effect macro to the narrator's audio and export the result (the mastering port's
// Audacity row). Unlike FXRender it names no region and no per-track chain: Audacity's macros are opaque, one
// named chain the narrator built in its own Macro Manager, not a list of plugins this app can read back.
type MacroRender struct {
	// Source is the WAV to master, imported into the engine before the macro runs.
	Source string
	// Macro is the exact name of the narrator's chosen macro, as their engine's macro manager lists it.
	Macro string
	// OutputPath is where the engine exports the result: a path inside a folder the host made for this run, which does not exist
	// yet (the adapter never lets the engine overwrite a file).
	OutputPath string
	// Approval is the narrator's yes for this one render, from the UI's confirm naming the macro. The host sends only an approval
	// it was just given; an adapter refuses a request without one.
	Approval string
}

// MacroRendered is what a macro render wrote.
type MacroRendered struct {
	// Path is the file the engine exported, OutputPath unchanged on success.
	Path string
}

// FXRender asks the engine to render regions through the project's track and master FX, as a render from the engine's own
// dialog would, into a folder the host chose.
type FXRender struct {
	// Regions names the regions to render, one file each, by the region names the host wrote (CreateRegions).
	Regions []string
	// OutputFolder is where the files go: a folder the host made inside the app's project folder for this run, empty, and never
	// the recording's own folder. The engine writes nothing outside it.
	OutputFolder string
	// Approval is the narrator's yes for this one render, from the UI's confirm naming the regions, the chain and the folder. The
	// host sends only an approval it was just given; an adapter refuses a request without one.
	Approval string
}

// FXRendered is what a render wrote: one file per region, in the order asked.
type FXRendered struct {
	Files []FXRenderedFile
}

// FXRenderedFile is one region's rendered file, a path inside FXRender.OutputFolder.
type FXRenderedFile struct {
	Region string
	Path   string
}

// MasterChain is the FX a render runs, in chain order: every track, with FX or not, then the master track's, and the master's own
// mix (#2995). SettingsUnread is true when the engine's script is older and answered names and on/off only: the mixes and
// parameters are empty, and a consumer that binds them refuses the chain.
type MasterChain struct {
	Tracks         []TrackFX
	Master         []FXSlot
	MasterMix      TrackMix
	SettingsUnread bool
}

// TrackFX is one track's FX chain and its mix.
type TrackFX struct {
	TrackGUID string
	Name      string
	Mix       TrackMix
	FX        []FXSlot
}

// TrackMix is what a track does to a render besides its FX: muted, its solo state (0 when not soloed), and Mix, an engine's
// fingerprint of its volume, pan, phase, parent send, folder and sends (#2995). Mix is opaque: it is compared, never read.
type TrackMix struct {
	Mute bool
	Solo int
	Mix  string
}

// FXSlot is one plugin in a chain, as the engine names it, whether it is switched on, and Params, the engine's fingerprint of its
// parameter values (#2995), opaque like TrackMix.Mix.
type FXSlot struct {
	Name    string
	Enabled bool
	Params  string
}

// Trace ties a request to the host's run log (runlog.Run's ID and Level), for the commands whose script logs under the host's run.
type Trace struct{ RunID, Level string }

// Events is how a role that answers later reports back: consumers subscribe for the tags they own, and Dispatch delivers what the
// engine has reported since the last call, in order, once. The event vocabulary is part of the contract: another engine
// reports the same tags and fields.
type Events interface {
	Subscribe(sub Subscription) (unsubscribe func())
	Dispatch() error
}

// MarkerColors are the colours, as RRGGBB hex, the host resolves from the layered settings and passes with an export, so the DAW
// never reads the settings files itself.
type MarkerColors struct{ Misread, Skipped, Extra string }

// Asynchronous roles: each request method only asks, returns an error only when the request could not be handed to the engine, and
// the answer arrives through Events tagged with runID. They mirror the commands their services send today, one method per command.

// ReviewSession is the review workflow's role (docs/architecture/daw-integration.md#the-daw-port's original dawadapter.Review): prepare, inspect, navigate to and export
// findings.
//
// Take management (take creation, pickups, line identity, render setup) is deliberately not here: it has no Audacity equivalent
// (docs/architecture/daw-integration.md, "Audacity boundary"), so those services take their own roles instead.
type ReviewSession interface {
	Events
	// PrepareReview asks the engine for the audio the narrator selected, to compare against the manuscript (COMPARE_PREPARED).
	// projectFolder is the app's project folder, where the manuscript is read and the diffs are written, which need not be the
	// engine's own project file's folder; empty means the engine project file's folder.
	PrepareReview(runID, projectFolder string) error
	// InspectFindings asks the engine which of the findings in findingsPath it already carries as a marker or label, which is how
	// a finding that was reviewed earlier is recognised (COMPARE_MARKER per finding, then COMPARE_INSPECTED).
	InspectFindings(runID, findingsPath string) error
	// NavigateToFinding moves the engine's cursor or selection to one finding of the run.
	NavigateToFinding(runID, findingID string) error
	// ExportFindings writes the run's pending findings into the engine as markers or labels, skipping any it already has
	// (COMPARE_EXPORT_MARKER per finding, then COMPARE_EXPORTED).
	ExportFindings(runID, findingsPath string, colors MarkerColors) error
}

// PickupList imports, exports, resolves, reopens, lists and counts the pickup list (PICKUPS_* and PICKUP_* events).
type PickupList interface {
	Events
	ImportPickups(runID, payloadPath string) error
	ExportPickups(runID, outputPath string) error
	ResolvePickup(runID string, position float64) error
	// ReopenPickup puts the resolved pickup nearest position back to open (PICKUP_REOPENED).
	ReopenPickup(runID string, position float64) error
	// ListPickupMarkers writes every pickup marker, open or done, to outputPath (PICKUP_MARKERS_LISTED).
	ListPickupMarkers(runID, outputPath string) error
	CountPickups(runID string) error
}

// LineStamper writes the manuscript's line identity onto recorded items and reads it back (LINES_* events).
type LineStamper interface {
	Events
	StampLines(runID, payloadPath string, overwrite bool) error
	ReadLineIDs(runID, outputPath string) error
}

// RenderConfigurer sets the engine's render settings for chapter files (RENDER_CONFIGURED).
type RenderConfigurer interface {
	Events
	ConfigureChapterRender(runID, outputFolder string) error
}

// CleanupLauncher opens one of the engine's own allow-listed cleanup dialogs on the selected items (CLEANUP_LAUNCHED).
type CleanupLauncher interface {
	Events
	LaunchCleanupTool(runID, toolKey string, trace Trace) error
}

// RetakeLanePicker plays one retake on a fixed-lane track (RETAKE_LANE_PICKED).
type RetakeLanePicker interface {
	Events
	PickRetakeLane(runID, lineID, itemGUID string, trace Trace) error
}

// ProjectStateReader asks for the live change count and the current project's saved file (PROJECT_STATE).
type ProjectStateReader interface {
	Events
	RequestProjectState(runID string) error
}

// FXRenderer renders regions through the project's own FX into a folder the host chose (the mastering port's DAW row).
// It is the one role that makes the engine render: each request carries the narrator's approval and runs only on their action.
// The answer arrives through Events tagged with runID (a FXRendered).
type FXRenderer interface {
	Events
	RenderWithFX(runID string, render FXRender) error
}

// Synchronous roles: a call returns once the engine has answered (bridge.Actions, bridge.Navigator), so it must never be made from a
// Subscription's Handle. The method sets are exactly the concrete types' so the REAPER adapter hands those types out as they are.

// Navigator moves the engine's cursor to a place, and loops or stops looping it.
type Navigator interface {
	Navigate(ctx context.Context, target Target) (Navigated, error)
	Loop(ctx context.Context, target Target) (LoopStarted, error)
	StopLoop(ctx context.Context) (LoopStopped, error)
}

// MarkerWriter adds one marker at a place.
type MarkerWriter interface {
	AddMarker(ctx context.Context, target Target, marker Marker) (MarkerResult, error)
}

// Heartbeat is what the host knows of the engine without asking it: whether it is answering, which project it has open, that
// project's change count, and whether the engine is playing or recording. It reads; a request that
// waits for an answer is ProjectStateReader. Transport's ok is false when the engine is not answering or does not report it.
type Heartbeat interface {
	Reachable() bool
	CurrentProject() (path string, unsaved bool)
	Matches(linkedPath string) bool
	ChangeCount() (count int, ok bool)
	// Dirty is the engine's own word that its project has edits the file lacks, and when it was heard (a word older than the file's
	// last save is stale); false when it does not say.
	Dirty() (heard time.Time, dirty bool)
	Transport() (transport Transport, ok bool)
}

// ProjectReader reads a saved project file offline, with the engine closed.
type ProjectReader interface {
	ReadProject(path string) (Project, error)
}

// TrackStateReader reads one track's arm and record state.
type TrackStateReader interface {
	ChapterTrackState(ctx context.Context, trackGUID string) (TrackState, error)
}

// ItemlessStateReader is a TrackStateReader that can answer without the track's items: the transport, the arms and the input, and
// the item total. Only the REAPER bridge has it, where listing the items is the cost that grows with the takes.
type ItemlessStateReader interface {
	ChapterTrackStateNoItems(ctx context.Context, trackGUID string) (TrackState, error)
}

// TrackStateNoItems reads the state of trackGUID for a caller that never looks at its items (a Record press, the poll): the
// itemless read when reader has one, else the full read.
func TrackStateNoItems(ctx context.Context, reader TrackStateReader, trackGUID string) (TrackState, error) {
	if light, ok := reader.(ItemlessStateReader); ok {
		return light.ChapterTrackStateNoItems(ctx, trackGUID)
	}
	return reader.ChapterTrackState(ctx, trackGUID)
}

// FolderStateReader is a TrackStateReader that can also read a chapter linked to a folder of voices: the folder's items and every
// track's inside it, each item with its TrackGUID. Only an engine with folder tracks (REAPER) has it; a caller that wants a chapter's
// audio uses ChapterAudioState, which falls back to the one-track read.
type FolderStateReader interface {
	ChapterFolderState(ctx context.Context, trackGUID string) (TrackState, error)
}

// ChapterAudioState reads the audio of the chapter linked to trackGUID: the folder union when reader is a FolderStateReader, else the
// linked track's own items. It is for readers of a chapter's audio (the Editing page's live items, word times); a command that edits an
// item keeps the one-track read.
func ChapterAudioState(ctx context.Context, reader TrackStateReader, trackGUID string) (TrackState, error) {
	if folder, ok := reader.(FolderStateReader); ok {
		return folder.ChapterFolderState(ctx, trackGUID)
	}
	return reader.ChapterTrackState(ctx, trackGUID)
}

// TrackSelector selects one track in REAPER ("Select in REAPER"), deselecting
// every other one. It changes nothing else.
type TrackSelector interface {
	SelectTrack(ctx context.Context, trackGUID string) (SelectedTrack, error)
}

// TrackCreator adds one track named name at the end of the project's track list and answers it: the engine's id for it (GUID),
// the name it was given and its 0-based index among the project's tracks. In REAPER the new track is also armed, as the one armed track (#3670: every other arm is taken off); it changes no other track otherwise, never saves the project,
// refuses while the engine records, and is not idempotent: each call adds a track.
type TrackCreator interface {
	CreateTrack(ctx context.Context, name string) (CreatedTrack, error)
}

// TrackLister lists the open project's tracks in order as the engine has them now, saved or not: each track's id (a GUID in
// REAPER), name and folder depth change, with the open project's file and edit counter. It changes nothing.
type TrackLister interface {
	ReadTracks(ctx context.Context) (LiveTracks, error)
}

// ChildTrackCreator adds a track inside a folder, as a direct child after the folder's last descendant (a voice in a chapter's folder). Only
// an engine with folder tracks (REAPER) has it. A parent that is gone is a stale error and nothing is added. In REAPER the new voice is armed as the one armed track (#3670).
type ChildTrackCreator interface {
	CreateChildTrack(ctx context.Context, name, parentGUID string) (CreatedTrack, error)
}

// FolderTrackCreator adds a chapter folder for a Voice folders project (#2840, #3748): a folder named name holding the children named children, in order, after
// every other track, in one undo point, closing a folder left open at the end first so the new folder is not nested in the chapter before
// it. Only an engine with folder tracks (REAPER) has it, on the same role as TrackCreator. A zero Child means the engine added Folder as a
// plain track (a script older than the chapter folder). A script from before #3748 adds the first child only and answers no error: a caller that asks for several compares len(Children()) with what it asked for. Like CreateTrack, it arms the first child as the one armed track in REAPER and changes no other track otherwise, never saves and refuses while recording.
type FolderTrackCreator interface {
	CreateFolderTrack(ctx context.Context, name string, children ...string) (CreatedFolder, error)
}

// Place is where the narrator is in the project, in terms every engine can answer: TrackID is the engine's id for the one selected
// track ("" when none or several are selected, so a caller never guesses), Selected how many tracks are selected, and Cursor the edit
// cursor in project seconds.
type Place struct {
	TrackID  string
	Selected int
	Cursor   float64
}

// PlaceTarget is where PlaceFollower.GoTo puts the cursor on a track: the end of what is on it, the start of what is on it (End and Start
// are never both set), or a time in project seconds.
type PlaceTarget struct {
	End     bool
	Start   bool
	Seconds float64
}

// PlaceFollower lets the app follow the narrator's place in the project and take them somewhere in it: ReadPlace says which track is
// selected and where the cursor is, GoTo selects a track (with the tracks inside it, for a folder) and puts the cursor at its end, at its start or at a time. Neither starts playback or adds an
// undo step. The caller names a track by the id the engine gave it (the chapter's link), never a path. A track the engine no longer has
// is the engine's stale error; a refusal is a capability refusal error (RefusedFrom) or the engine's own sentence.
type PlaceFollower interface {
	ReadPlace(ctx context.Context) (Place, error)
	GoTo(ctx context.Context, trackID string, target PlaceTarget) error
}

// TransportPosition is the engine's transport as it streamed it: the play state, the play head and the edit cursor, in project seconds.
type TransportPosition = daw.Position

// TransportSyncer lets the app drive and follow the engine's transport: SetCursor puts the cursor at a project time without seeking playback,
// PlayFrom starts the transport at a time (a playing engine is seeked), Stop stops it, and Watch takes or renews a lease on the engine's position
// stream (the host hears it as daw_position_changed) for at most the lease, which the engine may shorten and answers. Each returns the time the engine
// reports (the cursor held, the time it plays from, the cursor after a stop, the lease granted). None adds an undo step or selects a track, and none
// touches a recording: a refusal is a capability refusal error (RefusedFrom) or the engine's own sentence. A time that is not usable is an error with
// nothing sent.
type TransportSyncer interface {
	// OnPosition sets the function told each position the engine streams while a Watch lease holds (nil stops telling). It runs on the host's
	// bridge loop, so it must not block or make a request of the engine.
	OnPosition(handler func(TransportPosition))
	SetCursor(ctx context.Context, seconds float64) (float64, error)
	PlayFrom(ctx context.Context, seconds float64, trackGUID string) (float64, error)
	// PlayRange plays the project from one time to another on the engine's own transport and has the engine stop itself at the end, so what is
	// heard is the project's sound with its FX chain and the end does not wait on the app. It returns the stretch the engine took. An empty,
	// backwards or overlong stretch is an error with nothing sent. trackGUID, for PlayFrom and PlayRange, names the one track to hear (the engine
	// selects and solos it and restores the narrator's state when the play ends); "" plays the project as it is. A track the project does not hold, or
	// that has no audio at the start, is a refusal with nothing changed.
	PlayRange(ctx context.Context, from, to float64, trackGUID string) (float64, float64, error)
	Stop(ctx context.Context) (float64, error)
	// StopOwn stops the play this app started, only while it is still the one the engine plays, and answers whether it stopped it.
	StopOwn(ctx context.Context) (bool, error)
	Watch(ctx context.Context, lease time.Duration) (time.Duration, error)
}

// FilePreviewer plays a stretch of a file on disk through the engine's own preview, and stops it. It never inserts the file,
// makes an undo point or moves the project's transport: the project is unchanged. The path is one the narrator picked; a path
// that is not an absolute local path to an audio file is refused before anything is sent.
type FilePreviewer interface {
	PreviewFileRange(ctx context.Context, preview FilePreview) (FilePreviewStarted, error)
	StopFilePreview(ctx context.Context) (FilePreviewStopped, error)
	// OnPreview sets the function told each position of a playing preview the engine streams, and its end (nil stops telling). It runs on the
	// host's bridge loop, so it must not block and must not make a request.
	OnPreview(handler func(PreviewPosition))
}

// FileRevealer shows a file on disk in the engine's own file browser without importing or playing it. The project is unchanged.
type FileRevealer interface {
	RevealFile(ctx context.Context, path string) (FileRevealed, error)
}

// Recorder arms a track, starts and stops recording, and reports a recording the narrator stopped in the engine.
type Recorder interface {
	ArmOnly(ctx context.Context, trackGUID string) (Armed, error)
	RecordStart(ctx context.Context, trackGUID string, opts RecordOptions) (RecordStarted, error)
	RecordStop(ctx context.Context) (RecordStopped, error)
	OnRecordEnded(handler func(RecordEnded))
}

// StopQueuer is a Recorder whose stop can be left for an engine that is too busy to take it now: it is sent, not waited for and never
// taken back, so a start the engine has not confirmed cannot run with no stop behind it (#4355).
type StopQueuer interface {
	QueueRecordStop() error
}

// TakeStopper is a Recorder that can stop a take it did not start, such as one the narrator started in the engine: only ever for their own
// press on Stop (#5052). RecordStop stays for the take the app started, so no cleanup stops the narrator's.
type TakeStopper interface {
	StopAnyRecording(ctx context.Context) (RecordStopped, error)
}

// VoiceSwitcher is a Recorder that can move the recording the app started to another voice track while the engine keeps
// recording (a chapter folder of voices, docs/prds/booth-voice-tracks.prd.md). Only an engine with folder tracks (REAPER) has it. A
// recording the app did not start is an error the caller tells apart (the take is over); a track that is gone is a stale error, the
// old voice still recording.
type VoiceSwitcher interface {
	SwitchVoice(ctx context.Context, trackGUID string) (VoiceSwitched, error)
}

// LaneArmer is a Recorder that can arm the lane the Booth chose while no take runs, so the engine's armed track follows the app's
// (#3429). Unlike ArmOnly, the engine puts nothing back at a stop: the arm is the narrator's choice. Refused while the engine records
// (the take is switched with VoiceSwitcher); a track that is gone is a stale error. Only an engine with record-armed tracks (REAPER) has it.
// With monitor the engine also turns the lane's input monitoring on when it is off, and puts the lane it monitored before back; Armed.Monitored
// says whether this call turned it on (a lane the narrator already monitors is left as it is).
type LaneArmer interface {
	ArmLane(ctx context.Context, trackGUID string, monitor bool) (Armed, error)
}

// MonitorReleaser is a LaneArmer that can put back the input monitoring it turned on, when the Booth is left: only what ArmLane changed, and
// only where the narrator has not changed it since. It changes nothing while the engine records and says so (MonitorReleased.Waiting): the
// engine puts it back itself once the recording stops. Only an engine with input monitoring on its tracks (REAPER) has it.
type MonitorReleaser interface {
	ReleaseMonitor(ctx context.Context) (MonitorReleased, error)
	// KeepMonitor drops a release that waits for a recording to stop, for a narrator who is back in the Booth during the take. It is answered
	// while the engine records and changes nothing else.
	KeepMonitor(ctx context.Context) error
}

// ChapterSoloer is an optional role of follow_position: while the engine records a chapter, it soloes that chapter's track in place so the other
// chapters go quiet, and puts the solo back when the recording stops (#3428; only while recording since #3670). One write on one track: nothing inside the chapter and no other chapter is touched,
// a solo the narrator already set is left as it is and is not put back, and a solo the narrator changed since is kept. It applies at once while a take runs and
// waits while a record_start waits or a play isolates a track (the answers say Waiting; the engine does it as soon as a take runs). A track that is gone is a stale error. Only an
// engine that can solo a track in place without an undo step has it (REAPER); the others are not asked.
type ChapterSoloer interface {
	SoloChapter(ctx context.Context, trackID string) (ChapterSoloed, error)
	SoloRestore(ctx context.Context) (SoloReleased, error)
}

// FolderRepairer is an optional role of the track_create capability: it moves chapter tracks out of another chapter's folder (#2838),
// with a preview that writes nothing and an apply that writes only the folder depths the confirmed moves need, in one undo point.
// chapterGUIDs are the tracks the app links to chapters; expected are the chapters a preview listed and the narrator confirmed.
type FolderRepairer interface {
	ChapterFolders(ctx context.Context, apply bool, chapterGUIDs, expected []string) (FolderPlan, error)
}

// Puncher punches in at a word, reads the play position, and rolls again while recording.
type Puncher interface {
	PunchTo(ctx context.Context, wordTime, preRoll float64) (float64, error)
	PlayPosition(ctx context.Context) (PlayPosition, error)
	// Roll stops the recording the app started on trackGUID and records again from at (project seconds), keeping the
	// earlier audio (docs/reference/daw/capabilities.md). An engine where that replaces audio declares punch destructive and the page asks
	// first; the call itself never asks. A recording the app did not start, or a setting that would not keep the
	// earlier audio, is Refused in a whole sentence; a track that is gone is RefusedStale.
	Roll(ctx context.Context, trackGUID string, at float64) (Result, error)
}

// RegionWriter creates (or updates) chapter regions.
type RegionWriter interface {
	CreateRegions(ctx context.Context, rows []Region, colour string, update bool) (RegionsCreated, error)
}

// VoiceSampleRegionPrefix starts every region name the app keeps a voice sample under.
const VoiceSampleRegionPrefix = bridge.VoiceSampleRegionPrefix

// VoiceSampleRegionKeeper keeps a character voice sample in the engine's project as a region named for the character and label
// (docs/prds/character-voice-samples.prd.md, phase 6), and reads the regions back. Names start with VoiceSampleRegionPrefix. A
// region is in project time and does not follow its item, so the host keeps the source range beside it.
type VoiceSampleRegionKeeper interface {
	// AddVoiceSampleRegion adds the region in one undo point, or answers "existing" for one with the same name and bounds.
	AddVoiceSampleRegion(ctx context.Context, start, end float64, name string) (VoiceSampleRegionKept, error)
	// MoveVoiceSampleRegion moves and renames region number, keeping its number and colour. A number that is not a voice sample
	// region any more is a stale error (errors.Is ErrStale) and nothing changes.
	MoveVoiceSampleRegion(ctx context.Context, number int, start, end float64, name string) (VoiceSampleRegionKept, error)
	// DeleteVoiceSampleRegion removes region number in one undo point, only when it is a voice sample region. A number the project no
	// longer has is answered "unchanged"; a region that is not a voice sample is a stale error and stays. It refuses while recording.
	DeleteVoiceSampleRegion(ctx context.Context, number int) (VoiceSampleRegionRemoved, error)
	// ReadVoiceSampleRegions lists the voice sample regions in the open project and the engine's change count. It changes nothing.
	ReadVoiceSampleRegions(ctx context.Context) (VoiceSampleRegions, error)
}

// TakeSelector makes one take of an item the active one, and hides (mutes, never deletes) the item's other takes.
type TakeSelector interface {
	SetActiveTake(ctx context.Context, itemGUID, takeGUID string) (ActiveTakeSet, error)
	// HideTakes mutes every take of itemGUID but keepTakeGUID and makes that one active, as one undo point. The Result is
	// changed when a take was hidden; an item or take that is gone is RefusedStale, and nothing is ever deleted.
	HideTakes(ctx context.Context, itemGUID, keepTakeGUID string) (Result, error)
}

// TakeSplitter cuts a take that reads its line twice into two takes of one item at a project time, the second read as its own
// take, in one undo step of the engine's own. Nothing is deleted. It is a second role of the takes capability: an engine's takes
// role is also a TakeSplitter when the engine can split, and the takes capability's level, toggle and refusals cover it. An item
// or take that is gone, or a cut no longer inside the item, is RefusedStale; an engine that cannot cut its own take answers a
// refusal in a whole sentence.
type TakeSplitter interface {
	SplitTake(ctx context.Context, itemGUID, takeGUID string, at float64) (Result, error)
}

// FXManager lists FX chains and applies one to a track.
type FXManager interface {
	ListFXChains(ctx context.Context) (FXChains, error)
	ApplyFXChain(ctx context.Context, track, chain string) (FXChainApplied, error)
}

// GainAdjuster reads and sets per-item gain to match levels. Read changes nothing.
type GainAdjuster interface {
	Read(ctx context.Context, candidates []GainCandidate) (ReadGainResult, error)
	Apply(ctx context.Context, candidates []GainCandidate) (ApplyGainResult, error)
}

// MasterChainReader lists the FX a render with FX would run, so the UI can show the narrator the chain before they approve it. It
// reads and changes nothing.
type MasterChainReader interface {
	ReadMasterChain(ctx context.Context) (MasterChain, error)
}

// MacroRenderer applies one named effect macro and exports the result (the mastering port's Audacity row). It
// is synchronous, unlike FXRenderer: the engine it drives answers a scripting command directly, with no separate event log to poll.
// It is the one role that makes the engine render, so each call carries the narrator's approval and runs only on their action.
type MacroRenderer interface {
	RenderWithMacro(ctx context.Context, request MacroRender) (MacroRendered, error)
}

// The edit roles (SND-3) change the audio of the project the engine has open. Their requests are dawport's own values: no bridge
// command takes them yet, and the command slices adapt them to their arguments. A request names items, takes and times as the app
// last read them, never a file. Each method answers a Result: a refusal (an item that changed since the app read it, an
// engine that cannot make the edit) is a refused Result that changed nothing; the error is only a call that never reached the engine.

// CutMode is what happens to the time a cut leaves behind.
type CutMode string

const (
	// CutClose moves the audio after the cut up to close the gap.
	CutClose CutMode = "close"
	// CutGap keeps the length: silence, or room tone where the request asks for it and the engine has some.
	CutGap CutMode = "gap"
)

// MaxCutPadMs is the most a cut leaves uncut at each end of its range.
const MaxCutPadMs = 500

// RangeRequest is a stretch of words in a chapter's recording: the audio from Start to End seconds (snapped to a zero crossing) of
// the item the words sit in.
type RangeRequest struct {
	ChapterID string
	// ItemKey is the passage the words sit in, or with none the chapter's track.
	ItemKey string
	// ItemGUID is the item's id as the app last read it; the engine refuses a request whose id no longer matches.
	ItemGUID string
	Start    float64
	End      float64
	// Words is how many words the range holds, for the undo point's name.
	Words int
}

// DeleteRangeRequest cuts a range's words and audio. PadMs (0 to MaxCutPadMs) cuts that much less at each end of the range.
// RoomTone (CutGap only) fills the gap with the chapter's room tone instead of silence; an engine with none refuses and cuts
// nothing.
type DeleteRangeRequest struct {
	RangeRequest
	Mode     CutMode
	FadeMs   int
	PadMs    int
	RoomTone bool
	// ChapterTrack is the GUID of the chapter's folder track when its audio is on voice tracks inside it: a close cut then moves the later items of every one of them.
	ChapterTrack string
}

// Padded is the request's range with PadMs taken off each end, and false when the pad leaves nothing of it, for an engine
// that cuts the times it is given.
func (r DeleteRangeRequest) Padded() (RangeRequest, bool) {
	pad := float64(r.PadMs) / 1000
	padded := r.RangeRequest
	padded.Start, padded.End = r.Start+pad, r.End-pad
	return padded, padded.End > padded.Start
}

// FXRangeRequest puts one of the engine's own saved chains, effects or macros on a range. ChainID and ChainName are as the engine
// listed them; the host never sends a chain the engine did not offer.
type FXRangeRequest struct {
	RangeRequest
	ChainID   string
	ChainName string
	FadeMs    int
}

// StackMove is one take a stack (or unstack) moves: where it began and where it begins afterwards, seconds into the chapter's
// recording, and its length.
type StackMove struct {
	TakeID string
	From   float64
	To     float64
	Len    float64
}

// StackGroup is the takes of one passage a stack moves onto the base read's spot. ItemGUID is the item as the app last read it; the
// engine refuses a request whose id no longer matches.
type StackGroup struct {
	PassageID string
	ItemGUID  string
	Base      string
	Moves     []StackMove
}

// StackRequest stacks (or unstacks) the retries of a chapter's passages. Shift is how far the audio that follows moves, summed over
// the groups (negative: earlier). ChapterTrack is the engine's id of the chapter's folder of voices, or empty: with it the audio after each
// passage moves on every voice inside the folder.
type StackRequest struct {
	ChapterID    string
	Groups       []StackGroup
	Shift        float64
	ChapterTrack string
}

// BackupRequest asks the engine to clone the audio from Start to End seconds of a chapter's track before it is changed. GUID is the
// track or item the audio sits in, as the app last read it. Label says what the backup is for ("Roll at ¶ 3"), for the narrator's
// list; empty is no label.
type BackupRequest struct {
	GUID      string
	ChapterID string
	Start     float64
	End       float64
	Label     string
}

// RangeCutter cuts words and their audio: split the item at both ends and take the middle piece out. One undo point where the engine
// can make it as one action; the Result says how many it added, and the Steps it performed when it had to make it in several.
type RangeCutter interface {
	DeleteRange(ctx context.Context, request DeleteRangeRequest) (Result, error)
}

// MaxReplaceGainDB is the largest level change ReplaceRange puts on their stretch, either way.
const MaxReplaceGainDB = bridge.MaxReplaceGainDB

// ReplaceRangeRequest replaces a range's words with a stretch of another narrator's audio already in the project: RangeRequest is
// the narrator's words; SourceItemGUID is the item on the other narrator's own track and SourceStart..SourceEnd the stretch of it,
// in project seconds. FadeMs (0 to MaxCutFadeMs) is the fade at each seam, GainDB (-MaxReplaceGainDB to MaxReplaceGainDB) the level
// change on their stretch, ID the host's record of the replacement and Narrator whose audio it is, for the message. ChapterTrack is the
// engine's id of the chapter's folder of voices, or empty: with it the audio after the words moves on every voice inside the folder.
type ReplaceRangeRequest struct {
	RangeRequest
	SourceItemGUID string
	SourceStart    float64
	SourceEnd      float64
	FadeMs         int
	GainDB         float64
	ID             string
	Narrator       string
	ChapterTrack   string
	// SourceSection is where the source section of their take starts in its file, 0 for a whole file (#4558).
	SourceSection float64
}

// UseRetakeRequest names the old read (seconds Start..End of ItemGUID) and the retake (RetakeStart in RetakeItemGUID's item
// to RetakeEnd in RetakeEndItemGUID's), all on one track, the fade at each seam and the host's id for the change.
type UseRetakeRequest struct {
	ItemGUID          string
	Start, End        float64
	RetakeItemGUID    string
	RetakeStart       float64
	RetakeEndItemGUID string
	RetakeEnd         float64
	FadeMs            int
	ID                string
}

// RetakeMoved is what UseRetake and RestoreRetake answer. At is the project second the new read starts at after a put-back.
type RetakeMoved struct {
	Result Result
	At     float64
}

// RangeReplaced is what ReplaceRange did. Result is the call's answer; ReplacementItem is the engine's id of the new audio, what
// RestoreReplacement is given back, and CutItem the narrator's piece set aside; Shift is the seconds the audio after the words moved
// (their read's length less the words'). All empty or 0 on a refusal.
type RangeReplaced struct {
	Result          Result  `json:"result"`
	ReplacementItem string  `json:"replacementItem"`
	CutItem         string  `json:"cutItem"`
	Shift           float64 `json:"shift"`
}

// RestoreRequest puts the narrator's audio back in place of a replacement: ReplacementItem and ID as ReplaceRange made and recorded
// them; Words is how many words it held, for the message; ChapterTrack as on ReplaceRangeRequest.
type RestoreRequest struct {
	ReplacementItem string
	ID              string
	Words           int
	ChapterTrack    string
}

// TheirAudio is what ImportTheirAudio did. Result is the call's answer; Track and Item are the engine's ids of the new track and of the
// one item playing the file from its start, and Length the file's length in seconds. All empty or 0 on a refusal.
type TheirAudio struct {
	Result Result  `json:"result"`
	Track  string  `json:"track"`
	Item   string  `json:"item"`
	Length float64 `json:"length"`
}

// ProjectSaver writes the engine's open project to its own file, on the narrator's click (never on a timer or as a side effect of a
// read). projectFile is the project file the app is linked to: the engine saves only when that is the project it has open, so a
// narrator who opened another project is refused and the wrong file is never written. A project that was never saved is refused too
// (a save would open the engine's file dialog and stop it answering), as are a recording in progress and a file the engine cannot
// write; each is a Refused result in a sentence the page shows where the click happened. The OK message says what was saved.
type ProjectSaver interface {
	SaveProject(ctx context.Context, projectFile string) (Result, error)
}

// ProjectOpener brings the project file the app is linked to in front, on the narrator's click. No open project is saved, closed or
// changed. A recording or playback in progress and a file the engine cannot open are each a Refused result in a sentence.
type ProjectOpener interface {
	OpenProject(ctx context.Context, projectFile string) (Result, error)
}

// RangeReplacer replaces words with another narrator's audio and puts the narrator's audio back. ImportTheirAudio puts a file the
// narrator chose on a new track of the project named for the other narrator, muted so the whole file never plays, one item from 0;
// one undo point. ReplaceRange sets the narrator's piece aside where it is not heard and never deletes it, plays their stretch in
// its place, and moves the later audio so the gap closes or opens by the difference in length; one undo point. RestoreReplacement
// is the way back that does not need the engine's undo history (after a save and reopen): it removes only the engine item
// ReplaceRange added and returns the narrator's piece; one undo point. A request whose items are gone or changed is RefusedStale.
type RangeReplacer interface {
	ImportTheirAudio(ctx context.Context, name, path string) (TheirAudio, error)
	ReplaceRange(ctx context.Context, request ReplaceRangeRequest) (RangeReplaced, error)
	RestoreReplacement(ctx context.Context, request RestoreRequest) (Result, error)
	// UseRetake moves a retake the narrator read after the chapter's last audio into the old read's place, sets the old read
	// aside where it is not heard, and closes the gap; one undo point. RestoreRetake moves both back by the change's id, without
	// the engine's history; one undo point. A read that is not as it was left is RefusedStale.
	UseRetake(ctx context.Context, request UseRetakeRequest) (RetakeMoved, error)
	RestoreRetake(ctx context.Context, id string) (RetakeMoved, error)
}

// RangeFXApplier puts one of the engine's own saved chains on the middle piece of a range, and takes it off again (the piece is
// joined back). The same refusals and undo rule as RangeCutter.
type RangeFXApplier interface {
	ApplyFXToRange(ctx context.Context, request FXRangeRequest) (Result, error)
	RemoveFXFromRange(ctx context.Context, itemGUID, chainName string) (Result, error)
}

// FXRangeTarget names a chain put on a range: the range as the host resolves it from the stored alignment (the same item and
// times an ApplyFXToRange for those words was sent) and the chain's name as the engine listed it.
type FXRangeTarget struct {
	RangeRequest
	ChainName string
}

// FXSetting is one setting of one effect of an applied chain. FX is the effect's place in the chain (0-based, in the order the chain
// added them) and Index the setting's place in that effect; the two address it in SetFXRangeParam. Value lies in Min..Max; Step is
// the engine's step for the setting, 0 when it is continuous; Formatted is the value as the effect shows it ("-6.0 dB").
type FXSetting struct {
	FX        int     `json:"fx"`
	FXName    string  `json:"fxName"`
	Index     int     `json:"index"`
	Name      string  `json:"name"`
	Value     float64 `json:"value"`
	Min       float64 `json:"min"`
	Max       float64 `json:"max"`
	Step      float64 `json:"step"`
	Formatted string  `json:"formatted"`
}

// FXRangeSettings is what FXRangeParams read. Result is the call's answer: a refusal has no settings. Truncated says the
// engine listed only the first MaxFXRangeSettings; Bypassed says every effect of the chain is bypassed.
type FXRangeSettings struct {
	Result    Result      `json:"result"`
	Settings  []FXSetting `json:"settings"`
	Truncated bool        `json:"truncated"`
	Bypassed  bool        `json:"bypassed"`
}

// MaxFXRangeSettings is the most settings FXRangeParams lists, the bridge's own.
const MaxFXRangeSettings = bridge.MaxFXRangeParams

// RangeFXEditor reads and changes a chain RangeFXApplier put on a range (SN-E104): its settings, one setting, and bypass. It is the
// fx_range capability's second role: an adapter's fx_range role implements it where the engine keeps the effect live. A change is one
// undo point where the engine can make it as one action, and none when nothing needed changing; a target whose piece, take or effect
// is gone is RefusedStale.
type RangeFXEditor interface {
	FXRangeParams(ctx context.Context, target FXRangeTarget) (FXRangeSettings, error)
	SetFXRangeParam(ctx context.Context, target FXRangeTarget, fx, index int, value float64) (Result, error)
	BypassFXRange(ctx context.Context, target FXRangeTarget, bypass bool) (Result, error)
}

// FXRangeCompare is what CompareFXRange started. Result is the call's answer; Pass is how long each of the two passes
// plays, in seconds (with the effect, then without), 0 on a refusal.
type FXRangeCompare struct {
	Result Result  `json:"result"`
	Pass   float64 `json:"pass"`
}

// RangeFXComparer plays a chain RangeFXApplier put on a range in the engine, the effect inspector's Compare (SN-E113): the range
// with the chain on, then bypassed, and the chain put back as it was. It answers once the first pass has started and adds no undo
// point; StopFXCompare ends one early and puts the chain back (changed true when one was playing). The fx_range role implements
// it where the engine keeps the effect live; a target whose piece, take or effect is gone is RefusedStale.
type RangeFXComparer interface {
	CompareFXRange(ctx context.Context, target FXRangeTarget) (FXRangeCompare, error)
	StopFXCompare(ctx context.Context) (Result, error)
}

// ChosenChain is the chain name an effect chosen in the engine's own FX dialog is kept under (RangeFXChooser): the host and the
// page send it where they send a listed chain's name to take the effect off, read it or bypass it. It is no file name.
const ChosenChain = bridge.ChosenInREAPER

// ChosenFX is one effect the narrator chose in the engine's own FX dialog: its name as the engine shows it, and whether it is on.
type ChosenFX struct {
	Name    string `json:"name"`
	Enabled bool   `json:"enabled"`
}

// FXRangeChoice is what ChosenFXForRange read. Result is the call's answer: a refusal has no effects. Label is the effects' names
// joined for the page to show and keep (no path, colon or backslash); ChainOpen says the engine's FX window for the words is still
// open; Truncated says the engine listed only the first effects.
type FXRangeChoice struct {
	Result    Result     `json:"result"`
	FX        []ChosenFX `json:"fx"`
	Label     string     `json:"label"`
	ChainOpen bool       `json:"chainOpen"`
	Truncated bool       `json:"truncated"`
}

// RangeFXChooser lets the narrator put any effect the engine has on a range, chosen in the engine's own FX dialog (#2251): the
// fx_range capability's third role, where the engine has such a dialog. ChooseFXForRange splits the range off as ApplyFXToRange does
// (the request's ChainID and ChainName are not used) and opens the dialog on it, one undo point; ChosenFXForRange reads what the
// narrator chose there and changes nothing; RemoveChosenFX takes the choice off and joins the piece back, one undo point, even when
// nothing was chosen. A target whose piece is gone is RefusedStale.
type RangeFXChooser interface {
	ChooseFXForRange(ctx context.Context, request FXRangeRequest) (Result, error)
	ChosenFXForRange(ctx context.Context, target FXRangeTarget) (FXRangeChoice, error)
	RemoveChosenFX(ctx context.Context, target FXRangeTarget) (Result, error)
}

// TakeStacker puts the later reads of a passage on the first read's spot as takes, and moves them back. Refused when an item changed
// since the app read it, and where the engine cannot stack.
type TakeStacker interface {
	StackTakes(ctx context.Context, request StackRequest) (Result, error)
	UnstackTakes(ctx context.Context, request StackRequest) (Result, error)
}

// The bounds of a RangeGainRequest, the bridge's own.
const (
	MinReduceDB      = bridge.MinReduceDB
	MaxReduceDB      = bridge.MaxReduceDB
	MaxGainStretches = bridge.MaxGainStretches
)

// GainStretch is Start to End seconds into a take's own audio: its source file's time, which does not move when the item does.
type GainStretch = bridge.GainStretch

// RangeGainRequest lowers stretches of one take by ReduceDB (MinReduceDB to MaxReduceDB): Clean up's Breaths, Plosives and Noise.
// ItemGUID and TakeGUID are as the app last read them; the engine refuses a request whose ids no longer match, or a stretch the
// item no longer plays.
type RangeGainRequest struct {
	ChapterID string
	ItemGUID  string
	TakeGUID  string
	Stretches []GainStretch
	ReduceDB  float64
}

// Valid is whether the request is in shape: ids, a reduction in bounds, and 1 to MaxGainStretches finite stretches each starting at
// or after 0 and ending after it starts.
func (r RangeGainRequest) Valid() bool {
	if r.ItemGUID == "" || r.TakeGUID == "" || math.IsNaN(r.ReduceDB) || r.ReduceDB < MinReduceDB || r.ReduceDB > MaxReduceDB ||
		len(r.Stretches) == 0 || len(r.Stretches) > MaxGainStretches {
		return false
	}
	for _, stretch := range r.Stretches {
		if !(stretch.Start >= 0) || math.IsInf(stretch.End, 0) || !(stretch.End > stretch.Start) {
			return false
		}
	}
	return true
}

// RangeGainReducer lowers stretches of a take, leaving the recorded audio as it was where the engine can (a volume envelope), with a
// short ramp at each edge. One undo point where the engine can make it as one action; the Result says how many it added, and the
// Steps it performed when it had to make it in several.
type RangeGainReducer interface {
	ReduceRangeGain(ctx context.Context, request RangeGainRequest) (Result, error)
}

// The bounds of a ClickRepairRequest, the bridge's own.
const (
	MaxClicks      = bridge.MaxClicks
	MaxClickLength = bridge.MaxClickLength
)

// Click is a click Start to End seconds into a take's own audio (its source file's time), at most MaxClickLength long.
type Click = bridge.Click

// ClickRepairRequest smooths short clicks in one take: Clean up's Clicks. ItemGUID and TakeGUID are as the app last read them; the
// engine refuses a request whose ids no longer match, or a click the item no longer plays.
type ClickRepairRequest struct {
	ChapterID string
	ItemGUID  string
	TakeGUID  string
	Clicks    []Click
}

// Valid is whether the request is in shape: ids, and 1 to MaxClicks clicks each starting at or after 0, ending after it starts
// and at most MaxClickLength long.
func (r ClickRepairRequest) Valid() bool {
	if r.ItemGUID == "" || r.TakeGUID == "" || len(r.Clicks) == 0 || len(r.Clicks) > MaxClicks {
		return false
	}
	for _, click := range r.Clicks {
		if !bridge.ClickInShape(click) {
			return false
		}
	}
	return true
}

// ClickRepairer smooths short clicks in a take, leaving the recorded audio as it was where the engine can (a volume envelope). One
// undo point where the engine can make it as one action; the Result says how many it added, and the Steps it performed when it had
// to make it in several.
type ClickRepairer interface {
	RepairClick(ctx context.Context, request ClickRepairRequest) (Result, error)
}

// ActionKind names a kind of app action whose undo point the engine can tell from any other: what LastActionUndoer reads and
// undoes. Each engine maps a kind to its own mark for it (REAPER: the label the command's undo block closes with); the caller never
// names a label.
type ActionKind string

// ActionCutRange is a cut of words and their audio (RangeCutter's DeleteRange).
const ActionCutRange ActionKind = "cut_range"

// ActionRecordTake is the take the app recorded last (Recorder's RecordStart, then RecordStop or the narrator's stop in the
// engine): the undo points the engine made for it, RecordStopped's UndoPoints.
const ActionRecordTake ActionKind = "record_take"

// ActionReplaceRange is a replacement of words with another narrator's audio (RangeReplacer's ReplaceRange), and
// ActionRestoreReplacement the narrator's audio put back (RestoreReplacement).
const (
	ActionReplaceRange       ActionKind = "replace_range"
	ActionRestoreReplacement ActionKind = "restore_replacement"
	// ActionUseRetake is a retake put in the old read's place (UseRetake), ActionRestoreRetake both moved back.
	ActionUseRetake     ActionKind = "use_retake"
	ActionRestoreRetake ActionKind = "restore_retake"
)

// ActionUseTake is a take made the one that plays (Keep Take, Use this take): set_active_take on an item's takes, or a retake
// lane picked to play. Both close their undo block with the same label, so one kind reaches either.
const ActionUseTake ActionKind = "use_take"

// ActionHideTakes is the other takes of a line muted (TakeSelector's HideTakes), one undo point.
const ActionHideTakes ActionKind = "hide_takes"

// Retries stacked as takes, moved back, and a take split in two (TakeSelector's StackTakes, UnstackTakes and SplitTake), each one undo point.
const (
	ActionStackTakes   ActionKind = "stack_takes"
	ActionUnstackTakes ActionKind = "unstack_takes"
	ActionSplitTake    ActionKind = "split_take"
)

// The chain edits of Editing's effects (#3016), each the one undo point its REAPER command closes its block with: an effect put on
// the words, taken off, one of its settings changed, and the effect bypassed or turned back on.
const (
	ActionAddRangeFX    ActionKind = "add_range_fx"
	ActionRemoveRangeFX ActionKind = "remove_range_fx"
	ActionSetFXParam    ActionKind = "set_fx_param"
	ActionBypassFX      ActionKind = "bypass_fx"
	ActionEnableFX      ActionKind = "enable_fx"
)

// Level matching, and Clean up's lowered stretches and repaired clicks, each one undo point.
const (
	ActionLevelMatch  ActionKind = "level_match"
	ActionRangeGain   ActionKind = "range_gain"
	ActionClickRepair ActionKind = "click_repair"
)

// Valid is whether k is a kind this build knows.
func (k ActionKind) Valid() bool {
	return k == ActionCutRange || k == ActionRecordTake || k == ActionReplaceRange || k == ActionRestoreReplacement || k == ActionUseRetake || k == ActionRestoreRetake || k == ActionUseTake || k == ActionHideTakes || k == ActionStackTakes || k == ActionUnstackTakes || k == ActionSplitTake ||
		k == ActionAddRangeFX || k == ActionRemoveRangeFX || k == ActionSetFXParam || k == ActionBypassFX || k == ActionEnableFX ||
		k == ActionLevelMatch || k == ActionRangeGain || k == ActionClickRepair
}

// ErrActionKind is an ActionKind this build does not know: nothing is read or undone.
var ErrActionKind = errors.New("that is not a kind of action the app can read or undo in the DAW")

// LastAction is what the engine says of its next undo point for a kind: LastActionThis when it is that kind's, LastActionOther
// when it is anything else or there is none, LastActionUnknown when the engine cannot tell (the capability refused, the engine not
// answering).
type LastAction string

const (
	// LastActionThis is a next undo point that is the kind's.
	LastActionThis LastAction = "this"
	// LastActionOther is a next undo point of anything else, or no undo history.
	LastActionOther LastAction = "other"
	// LastActionUnknown is an engine that cannot tell.
	LastActionUnknown LastAction = "unknown"
)

// MaxUndoLastSteps is the most undo points one UndoLast undoes, the wire schema's bound.
const MaxUndoLastSteps = MaxUndoSteps

// LastActionUndoer reads and undoes the app's own last actions in the engine's own undo history. LastAction never changes the
// project and answers LastActionUnknown rather than an error when the engine cannot tell; its one error is ErrActionKind. UndoLast
// undoes 1 to MaxUndoLastSteps consecutive points of kind from the top of the history, one at a time, and never one of any other
// kind: when the top point is not kind's it is refused with nothing changed; when a later one is not, it stops there and says how
// many it undid. Its Result's UndoSteps is 0 (an undo adds no undo point; see Result).
type LastActionUndoer interface {
	LastAction(ctx context.Context, kind ActionKind) (LastAction, error)
	UndoLast(ctx context.Context, kind ActionKind, steps int) (Result, error)
}

// MaxLevel is the top of the level scale MonitorLeveler and InputLeveler share: a whole number from 0 (silence) to MaxLevel, with
// UnityLevel the engine's unity (0 dB). The engine maps it to its own gain, so the caller never names a decibel.
const (
	MaxLevel   = bridge.MaxMonitorLevel
	UnityLevel = 70
)

// MonitorLeveler reads and sets the level the narrator monitors the project at, as a whole number from 0 to MaxLevel. It is the
// engine's monitoring output, not a fader the delivery files are rendered through. SetMonitorLevel returns the level the engine now
// holds, read back after the set (it may differ from level by rounding); a level outside 0 to MaxLevel is an error with nothing
// sent. Neither adds an undo step. A refusal is a capability refusal error (RefusedFrom) or the engine's own sentence.
type MonitorLeveler interface {
	MonitorLevel(ctx context.Context) (int, error)
	SetMonitorLevel(ctx context.Context, level int) (int, error)
}

// InputLeveler would set the level the audio interface records at, as a whole number from 0 to MaxLevel. No engine has it: the
// level lives in the interface's own driver. The role exists so the capability has a conformance case and a sentence.
type InputLeveler interface {
	SetInputLevel(ctx context.Context, level int) (int, error)
}

// BackupKeeper clones the audio around an edit before it is made, so it can be put back, for an engine that keeps no takes of its
// own. RestoreBackup is refused when the engine has no backup with that id.
type BackupKeeper interface {
	BackupAround(ctx context.Context, request BackupRequest) (Result, error)
	RestoreBackup(ctx context.Context, backupGUID string) (Result, error)
}

// PrerollReader reads the engine's own pre-roll before a punched take: whether the engine plays it before it records, its length in
// measures, and one measure in seconds at the edit cursor. It never changes it: the pre-roll is the narrator's engine preference.
type PrerollReader interface {
	PunchPreroll(ctx context.Context) (PunchPreroll, error)
}

// MeterFloorDB is the level a MeterReader answers for silence, in dBFS.
const MeterFloorDB = bridge.MeterFloorDB

// MeterReader reads the engine's own meters: the level the engine plays out at and, while a track is record-armed, the first armed
// track's level and name. Levels are dBFS, MeterFloorDB for silence, and can be over 0 when the engine's mix is. It changes nothing,
// so it arms nothing: with no armed track there is no input to read.
type MeterReader interface {
	DawMeters(ctx context.Context) (DawMeters, error)
}
