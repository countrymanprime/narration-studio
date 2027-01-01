package dawport

import (
	"reflect"

	"desktop/internal/port"
)

// Capability is one thing an engine can do for the host, named as it appears on the wire and in the settings key
// DAW.capability.<name>. Each has exactly one role interface (Spec.Role).
type Capability string

const (
	CapReview       Capability = "review"
	CapNavigate     Capability = "navigate"
	CapMarkers      Capability = "markers"
	CapPickups      Capability = "pickups"
	CapLineIdentity Capability = "line_identity"
	CapRenderConfig Capability = "render_config"
	CapCleanupTools Capability = "cleanup_tools"
	CapRetakeLanes  Capability = "retake_lanes"
	CapProjectState Capability = "project_state"
	CapHeartbeat    Capability = "heartbeat"
	CapProjectRead  Capability = "project_read"
	CapTrackState   Capability = "track_state"
	CapTrackSelect  Capability = "track_select"
	// CapTrackCreate adds one named track at the end of the project's track list, so a chapter with no track can be linked to a new one.
	CapTrackCreate Capability = "track_create"
	// CapTracksRead lists the open project's tracks as the engine has them now, saved or not, so a track the narrator adds in the
	// engine shows in the app before the project is saved (#2840).
	CapTracksRead Capability = "tracks_read"
	// CapFollowPosition reads the track and cursor the narrator is on and moves them: the Booth opens where the narrator is, and takes them to
	// the chapter and word it was opened at.
	CapFollowPosition Capability = "follow_position"
	// CapTransportSync lets the Editing page and the engine's transport follow each other: the page puts the engine's cursor on a clicked word, plays
	// and stops the engine from there, and follows the engine's play position and cursor (docs/design/editing-daw-transport-sync.md).
	CapTransportSync Capability = "transport_sync"
	CapRecord        Capability = "record"
	CapPunch         Capability = "punch"
	CapRegions       Capability = "regions"
	// CapVoiceSampleRegion keeps a character voice sample in the project as a region named for the character and label, and reads it
	// back (docs/prds/character-voice-samples.prd.md, phase 6). An engine that cannot label a range is not offered the setting.
	CapVoiceSampleRegion Capability = "voice_sample_region"
	CapTakes             Capability = "takes"
	CapFXChains          Capability = "fx_chains"
	CapItemGain          Capability = "item_gain"
	// CapRenderWithFX is the mastering port's DAW row, declared but not yet built. It is the one
	// capability that makes the engine render, so each use needs the narrator's approval in the UI (threat model row 5o).
	CapRenderWithFX    Capability = "render_with_fx"
	CapMasterChainRead Capability = "master_chain_read"
	// CapMacroRender is the mastering port's Audacity row: applies the
	// narrator's chosen effect macro, then exports. Like render_with_fx it makes the engine act on the narrator's audio, so each
	// use needs their approval (threat model row 14f).
	CapMacroRender Capability = "macro_render"
	// The edit rows (SND-3): cutting words with their audio, an effect on words, stacking retries as takes, and cloning the audio
	// around an edit so it can be put back. Each engine declares them NotYetAvailable until its command lands.
	CapCutRange   Capability = "cut_range"
	CapFXRange    Capability = "fx_range"
	CapStackTakes Capability = "stack_takes"
	CapBackups    Capability = "backups"
	// CapFilePreview plays a stretch of a file on disk and CapFileReveal shows one (SN-B98), both leaving the project unchanged:
	// Master & QC acts on rendered files that are not project items, which navigate cannot reach.
	CapFilePreview Capability = "file_preview"
	CapFileReveal  Capability = "file_reveal"
	// CapRangeGain lowers stretches of a take by some dB (SN-E100): the one DAW change behind Clean up's Breaths, Plosives and
	// Noise.
	CapRangeGain Capability = "range_gain"
	// CapClickRepair smooths short clicks in a take (SN-E101): the one DAW change behind Clean up's Clicks.
	CapClickRepair Capability = "click_repair"
	// CapUndoLast reads whether the engine's next undo point is one an app action of a given kind made, and undoes such points
	// from the top of the engine's own history (#1711): the app's Undo of a cut.
	CapUndoLast Capability = "undo_last"
	// CapSaveProject has the engine write the open project to its own file, when the narrator asks the app to: Editing reads the
	// saved file, so a take recorded since the last save is not there until the engine saves (#3262).
	CapSaveProject Capability = "save_project"
	// CapOpenProject has the engine bring the project this app is linked to in front, when the narrator asks the app to, so another
	// project in front does not send them to the engine (#5053).
	CapOpenProject Capability = "open_project"
	// CapReplaceRange replaces words with a stretch of another narrator's audio that is in the project, and puts the narrator's audio
	// back (#2251, docs/research/replace-audio.md).
	CapReplaceRange Capability = "replace_range"
	// CapMonitorLevel reads and sets the level the narrator hears the project at, a 0 to 100 whole number the engine maps to its own
	// monitoring output. It is not the level of the delivered audio.
	CapMonitorLevel Capability = "monitor_level"
	// CapInputLevel would set the level an audio interface records at. No engine can: it is declared so every engine says so in its
	// own sentence, and the narrator is sent to the interface's control panel.
	CapInputLevel Capability = "input_level"
	// CapPunchPreroll reads the engine's own pre-roll before a punched take: its length and whether the engine plays it before it records,
	// so the Booth shows the pre-roll it punches with (#2251 item 11).
	CapPunchPreroll Capability = "punch_preroll"
	// CapDawMeters reads the engine's own meters: the level it plays out at and, while a track is armed, the level that track hears,
	// so the Booth's Levels menu shows the engine's input and output (#2251 item 11).
	CapDawMeters Capability = "daw_meters"
)

// Needs is what a capability needs from the running engine before it can be used.
type Needs int

const (
	// NeedsRunning: a bridge whose engine is answering (almost everything).
	NeedsRunning Needs = iota
	// NeedsBridge: a bridge, answering or not. Only the heartbeat, which is what says whether the engine is answering.
	NeedsBridge
	// NeedsNothing: works offline, with the engine closed or absent (reading a saved project file).
	NeedsNothing
)

// Spec is the static description of a capability: its narrator label, what it needs at runtime, the role interface an adapter
// returns for it, and the capabilities it needs on every engine. An engine that needs more for a capability says so as a Requirer.
type Spec struct {
	Capability Capability
	Label      string
	Needs      Needs
	Role       reflect.Type
	// Requires is the capabilities this one cannot be used without, on every engine. No row has one today: Audacity's need of
	// backups is its own declaration, since REAPER and the built-in recorder keep takes themselves.
	Requires []Capability
}

// specs is the catalog, in the order the UI lists capabilities. Adding a capability is a row here, a role interface in roles.go and
// a conformance case; it is a normal change under docs/architecture/daw-integration.md#the-daw-port.
var specs = []Spec{
	{CapReview, "Compare the recording with the manuscript", NeedsRunning, reflect.TypeFor[ReviewSession](), nil},
	{CapNavigate, "Go to and loop findings", NeedsRunning, reflect.TypeFor[Navigator](), nil},
	{CapMarkers, "Add markers", NeedsRunning, reflect.TypeFor[MarkerWriter](), nil},
	{CapPickups, "Pickup list", NeedsRunning, reflect.TypeFor[PickupList](), nil},
	{CapLineIdentity, "Line identity", NeedsRunning, reflect.TypeFor[LineStamper](), nil},
	{CapRenderConfig, "Chapter render setup", NeedsRunning, reflect.TypeFor[RenderConfigurer](), nil},
	{CapCleanupTools, "Cleanup tools", NeedsRunning, reflect.TypeFor[CleanupLauncher](), nil},
	{CapRetakeLanes, "Retake lanes", NeedsRunning, reflect.TypeFor[RetakeLanePicker](), nil},
	{CapProjectState, "Project change check", NeedsRunning, reflect.TypeFor[ProjectStateReader](), nil},
	{CapHeartbeat, "Connection status", NeedsBridge, reflect.TypeFor[Heartbeat](), nil},
	{CapProjectRead, "Read the saved project", NeedsNothing, reflect.TypeFor[ProjectReader](), nil},
	{CapTrackState, "Read track arm state", NeedsRunning, reflect.TypeFor[TrackStateReader](), nil},
	{CapTrackSelect, "Select a track in the recording tool", NeedsRunning, reflect.TypeFor[TrackSelector](), nil},
	{CapTrackCreate, "Add a track for a chapter", NeedsRunning, reflect.TypeFor[TrackCreator](), nil},
	{CapTracksRead, "Read the open project's tracks", NeedsRunning, reflect.TypeFor[TrackLister](), nil},
	{CapFollowPosition, "Follow the narrator's place in the project", NeedsRunning, reflect.TypeFor[PlaceFollower](), nil},
	{CapTransportSync, "Play and follow the project's transport", NeedsRunning, reflect.TypeFor[TransportSyncer](), nil},
	{CapRecord, "Record", NeedsRunning, reflect.TypeFor[Recorder](), nil},
	{CapPunch, "Punch and roll", NeedsRunning, reflect.TypeFor[Puncher](), nil},
	{CapRegions, "Chapter regions", NeedsRunning, reflect.TypeFor[RegionWriter](), nil},
	{CapVoiceSampleRegion, "Keep a voice sample as a region", NeedsRunning, reflect.TypeFor[VoiceSampleRegionKeeper](), nil},
	{CapTakes, "Choose the active take", NeedsRunning, reflect.TypeFor[TakeSelector](), nil},
	{CapFXChains, "FX chains", NeedsRunning, reflect.TypeFor[FXManager](), nil},
	{CapItemGain, "Level matching", NeedsRunning, reflect.TypeFor[GainAdjuster](), nil},
	{CapRenderWithFX, "Mastering with the project's FX", NeedsRunning, reflect.TypeFor[FXRenderer](), nil},
	{CapMasterChainRead, "Master and track FX listing", NeedsRunning, reflect.TypeFor[MasterChainReader](), nil},
	{CapMacroRender, "Mastering with an effect macro", NeedsRunning, reflect.TypeFor[MacroRenderer](), nil},
	{CapCutRange, "Cut words and audio", NeedsRunning, reflect.TypeFor[RangeCutter](), nil},
	{CapFXRange, "Add an effect to words", NeedsRunning, reflect.TypeFor[RangeFXApplier](), nil},
	{CapStackTakes, "Stack takes", NeedsRunning, reflect.TypeFor[TakeStacker](), nil},
	{CapBackups, "Audio backups", NeedsRunning, reflect.TypeFor[BackupKeeper](), nil},
	{CapFilePreview, "Play part of a file", NeedsRunning, reflect.TypeFor[FilePreviewer](), nil},
	{CapFileReveal, "Show a file in the audio engine", NeedsRunning, reflect.TypeFor[FileRevealer](), nil},
	{CapRangeGain, "Lower stretches of a take", NeedsRunning, reflect.TypeFor[RangeGainReducer](), nil},
	{CapClickRepair, "Repair clicks in a take", NeedsRunning, reflect.TypeFor[ClickRepairer](), nil},
	{CapUndoLast, "Undo the app's last action", NeedsRunning, reflect.TypeFor[LastActionUndoer](), nil},
	{CapSaveProject, "Save the project", NeedsRunning, reflect.TypeFor[ProjectSaver](), nil},
	{CapOpenProject, "Open the linked project", NeedsRunning, reflect.TypeFor[ProjectOpener](), nil},
	{CapMonitorLevel, "Set the monitor level", NeedsRunning, reflect.TypeFor[MonitorLeveler](), nil},
	{CapInputLevel, "Set the input level", NeedsRunning, reflect.TypeFor[InputLeveler](), nil},
	{CapPunchPreroll, "Punch pre-roll", NeedsRunning, reflect.TypeFor[PrerollReader](), nil},
	{CapDawMeters, "Show the input and output levels", NeedsRunning, reflect.TypeFor[MeterReader](), nil},
	{CapReplaceRange, "Replace words with another narrator's audio", NeedsRunning, reflect.TypeFor[RangeReplacer](), nil},
}

// Capabilities returns every capability's spec, in catalog order. The slice is the caller's own.
func Capabilities() []Spec {
	return append([]Spec(nil), specs...)
}

// SpecOf returns c's spec, or false for a name this build does not know.
func SpecOf(c Capability) (Spec, bool) {
	for _, s := range specs {
		if s.Capability == c {
			return s, true
		}
	}
	return Spec{}, false
}

// Mode is how a change that needs several edits is made. See port.Mode for each value.
type Mode = port.Mode

// The modes an adapter may declare, aliased from port.
const (
	ModeNative = port.ModeNative
	ModeApp    = port.ModeApp
	ModeSteps  = port.ModeSteps
)

// Depth is what an adapter declares about how a capability acts, beyond its Level: whether using it destroys audio that
// cannot be brought back, and how a multi-edit change is made. Like Declares it is static. The resolver copies it into every
// Support for the capability, available or not.
type Depth struct {
	Destructive bool
	Mode        Mode
}

// Describer is an adapter that declares a Depth for some capabilities. An adapter that is not one, and a capability it
// answers with the zero Depth for, declare neither field.
type Describer interface {
	Depth(c Capability) Depth
}

// Requirer is an adapter some of whose capabilities need another capability of its own to be usable, such as Audacity's takes,
// which exist only while its backups are on. Like Declares it is static. The resolver adds the answer to the catalogue's
// Spec.Requires and checks each required capability as it checks the capability itself:
//   - a capability the adapter declares Destructive (Describer) is usable without its requirement and stays destructive; with the
//     requirement available it is not destructive (a roll that the backups make safe);
//   - any other capability is refused while a requirement is, with the requirement's reason, so the narrator is told what to change.
type Requirer interface {
	Requires(c Capability) []Capability
}
