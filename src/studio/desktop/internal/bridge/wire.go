package bridge

import (
	"fmt"
	"strconv"
)

// The events the Lua bridge appends to events.log, as a table. Lua is imported into REAPER by the narrator, so it can
// be older or newer than the host: a line that is too short, or whose numbers are not numbers, must not become a zero-filled
// row. Each event is checked against this table before any consumer sees it, and an event that fails is reported
// (see Client.Dispatch) and never delivered as data.
//
// The table lists the fields after the tag, in order. Required fields must be present and, for numbers, non-empty and numeric.
// Optional fields (the tail of a marker, which an older script does not send) may be absent or empty, and are checked only when they
// hold something. A tag that is not in the table is a newer script's event and passes through (additive changes need no bump).
// src/studio/integrations/reaper/tests pins what Lua emits and wire_test.go pins what this table accepts, from the same lines.
type fieldKind int

const (
	textField fieldKind = iota
	intField
	numberField
)

type fieldSpec struct {
	name string
	kind fieldKind
}

type eventSpec struct {
	required []fieldSpec
	optional []fieldSpec
}

func text(name string) fieldSpec   { return fieldSpec{name, textField} }
func count(name string) fieldSpec  { return fieldSpec{name, intField} }
func number(name string) fieldSpec { return fieldSpec{name, numberField} }

var eventSpecs = map[string]eventSpec{
	"COMPARE_PREPARED": {required: []fieldSpec{text("run"), text("manifest"), text("manuscript"), text("track"), text("diff"), count("items")}, optional: []fieldSpec{count("changeCount")}},
	"COMPARE_MARKER": {
		required: []fieldSpec{text("run"), text("id"), text("kind"), text("name"), text("docText"), text("audioText"), number("projectTime"), count("itemIndex")},
		optional: []fieldSpec{text("chapter"), count("paragraph"), text("scriptContext"), text("audioContext"), text("markerState"), text("existingMarkerName"), number("srcpos"),
			// Appended after the others (fields are never reordered): the identity a finding is navigated by.
			text("itemGuid"), text("takeGuid"), text("trackGuid")},
	},
	"COMPARE_INSPECTED":     {required: []fieldSpec{text("run"), text("summary"), count("total"), count("alreadyMarked")}},
	"COMPARE_EXPORT_MARKER": {required: []fieldSpec{text("run"), text("row"), text("state")}, optional: []fieldSpec{text("existingName")}},
	"COMPARE_EXPORTED":      {required: []fieldSpec{text("run"), count("added"), count("skipped")}},
	// ERROR|<message> is the shape before the run id was added; it stays readable and consumers ignore it.
	"ERROR":          {required: []fieldSpec{text("run")}, optional: []fieldSpec{text("message")}},
	"LINES_STAMPED":  {required: []fieldSpec{text("run"), count("applied"), count("unchanged"), count("missing"), count("conflicts")}},
	"LINES_READ":     {required: []fieldSpec{text("run"), text("path"), count("count")}},
	"LINES_STALE":    {required: []fieldSpec{text("run"), text("guid")}},
	"LINES_CONFLICT": {required: []fieldSpec{text("run"), text("guid")}},
	// updated, ambiguous and failed were appended by create_regions (narration_regions.lua), which replaced
	// create_chapter_regions: optional, so the older three-count answer still reads.
	"PLAY_POSITION": {required: []fieldSpec{text("run"), count("state"), number("heard"), number("processed"), number("cursor")}},
	"PUNCHED":       {required: []fieldSpec{text("run"), number("cursor")}},
	// roll (narration_roll.lua): the track REAPER records on again, the time it records from, and the undo points
	// the command added (0; the points for the recorded media are REAPER's).
	"ROLLED": {required: []fieldSpec{text("run"), text("track"), number("at"), count("undoPoints")}},
	// delete_range (narration_range.lua): the left piece (empty when the cut began at the item's start), the
	// piece moved to the Cuts track, and the undo points the command added (1). A pad or room tone (SN-E97) leaves the answer
	// as it is: the room-tone pieces are not named.
	"RANGE_CUT": {required: []fieldSpec{text("run"), text("left"), text("cut"), count("undoPoints")}},
	// replace_range and restore_replacement (narration_replace.lua, docs/reference/daw/capabilities.md#replace_range): the new item
	// playing their stretch, the narrator's piece moved to the Cuts track, the left piece (empty when the words began at the item's
	// start), the seconds the later audio moved, and the undo points the command added (1); for a put-back, the narrator's piece back on
	// its track, the seconds the later audio moved and the undo points (1).
	"RANGE_REPLACED":       {required: []fieldSpec{text("run"), text("item"), text("cut"), text("left"), number("shift"), count("undoPoints")}},
	"REPLACEMENT_RESTORED": {required: []fieldSpec{text("run"), text("item"), number("shift"), count("undoPoints")}},
	// use_retake and restore_retake (narration_replace.lua): the first item now in the old read's place, the old read's piece on
	// the Cuts track, the seconds the audio between the two reads moved and the undo points (1); for a put-back, the old read back
	// in its place, the shift, the undo points (1) and the project second the new read starts at now.
	"RETAKE_USED":     {required: []fieldSpec{text("run"), text("item"), text("cut"), number("shift"), count("undoPoints")}},
	"RETAKE_RESTORED": {required: []fieldSpec{text("run"), text("item"), number("shift"), count("undoPoints"), number("at")}},
	// import_audio_track (narration_replace.lua): the new muted track holding the other narrator's file, its one item, the file's
	// length in seconds and the undo points (1).
	"AUDIO_TRACK_ADDED": {required: []fieldSpec{text("run"), text("track"), text("item"), number("length"), count("undoPoints")}},
	// apply_fx_range and remove_fx_range (narration_range.lua, docs/reference/daw/capabilities.md): the piece the chain went on and its take,
	// or the item the piece is part of after the join; the chain; and the undo points the command added (1, or 0 for a
	// removal that found nothing to take off).
	"RANGE_FX_APPLIED": {required: []fieldSpec{text("run"), text("item"), text("take"), text("chain"), count("undoPoints")}},
	"RANGE_FX_REMOVED": {required: []fieldSpec{text("run"), text("item"), text("chain"), count("undoPoints")}},
	// stack_takes and unstack_takes (narration_takes.lua, docs/reference/daw/capabilities.md): the groups and takes moved, the seconds the audio
	// after them moved (negative for a stack), and the undo points the command added (1).
	"TAKES_STACKED":   {required: []fieldSpec{text("run"), count("groups"), count("takes"), number("shift"), count("undoPoints")}},
	"TAKES_UNSTACKED": {required: []fieldSpec{text("run"), count("groups"), count("takes"), number("shift"), count("undoPoints")}},
	"REGIONS_CREATED": {required: []fieldSpec{text("run"), count("created"), count("existing"), count("invalid")}, optional: []fieldSpec{count("updated"), count("ambiguous"), count("failed")}},
	// keep_voice_sample, delete_voice_sample_region and read_voice_samples (narration_voice_sample_region.lua): the region's number and
	// what was done (created, existing, moved or unchanged), what a delete did (deleted, or unchanged when the number was gone), a
	// number that is not a voice sample region in the open project, and the regions read back (name last) with the count and
	// REAPER's change count.
	"VOICE_SAMPLE_KEPT":     {required: []fieldSpec{text("run"), count("number"), text("outcome")}},
	"VOICE_SAMPLE_STALE":    {required: []fieldSpec{text("run"), count("number")}},
	"VOICE_SAMPLE_REMOVED":  {required: []fieldSpec{text("run"), count("number"), text("outcome")}},
	"VOICE_SAMPLE_REGION":   {required: []fieldSpec{text("run"), count("number"), number("start"), number("end"), text("name")}},
	"VOICE_SAMPLES_READ":    {required: []fieldSpec{text("run"), count("count"), count("changeCount")}},
	"PICKUPS_IMPORTED":      {required: []fieldSpec{text("run"), count("added"), count("existing"), count("invalid")}},
	"PICKUPS_EXPORTED":      {required: []fieldSpec{text("run"), text("path"), count("count")}},
	"PICKUPS_COUNTED":       {required: []fieldSpec{text("run"), count("remaining"), count("total")}},
	"PICKUP_RESOLVED":       {required: []fieldSpec{text("run"), number("position"), text("tag"), text("note")}},
	"PICKUP_REOPENED":       {required: []fieldSpec{text("run"), number("position"), text("tag"), text("note")}},
	"PICKUP_MARKERS_LISTED": {required: []fieldSpec{text("run"), text("path"), count("open"), count("done")}},
	// Configure-only render setup. targets is RENDER_TARGETS, semicolon-joined, empty when count is 0 (no chapter
	// regions yet).
	"RENDER_CONFIGURED": {required: []fieldSpec{text("run"), text("folder"), count("count"), text("targets")}},
	// The live "project changed since this check" indicator. changeCount is GetProjectStateChangeCount(0);
	// projectPath is empty when the project has never been saved.
	"PROJECT_STATE": {required: []fieldSpec{text("run"), count("changeCount"), text("projectPath")}},
	// PROJECT_STATUS is the reachability heartbeat src/studio/desktop/internal/daw/locate.go recommends: narration_ui_bridge.lua's tick loop
	// appends it periodically with an empty run (Fields[1] == ""), so events.go's existing fan-out (a run-less event
	// reaches every subscriber, Subscription.wants) delivers it as a broadcast with no dedicated route needed. rpp is
	// EnumProjects(-1, '')'s second return value verbatim (the empty string for an unsaved project, never omitted -
	// docs/reference/daw/reaper.md confirmed REAPER never returns nil there), and unsaved is "1"
	// exactly when rpp is empty. changeCount (GetProjectStateChangeCount(0)) was appended later: optional, so an older
	// script's three-field heartbeat still passes, and empty on a REAPER without the call. playState (GetPlayState's
	// bit field: 1 playing, 2 paused, 4 recording) and playPosition (GetPlayPosition, seconds) were appended later
	// optional for the same reason; the script also sends a heartbeat at once when playState changes. timing is 1 while the
	// bridge timing diagnostic is switched on in REAPER (the host then writes its record-press timeline, internal/presstimeline),
	// and empty or absent otherwise. tracksRevision is the script's one value for the track list (#3859), any text here, but the host sends it on to the page
	// (daw_tracks_changed, TracksLive) only as 16 lower-case hex digits (wireRevision) and compares it with the one TRACKS_READ carried;
	// a script from before it sends none. dirty is IsProjectDirty(0), 1 while REAPER has edits the project file lacks; empty or absent otherwise.
	"PROJECT_STATUS": {required: []fieldSpec{text("run"), text("rpp"), count("unsaved")}, optional: []fieldSpec{count("changeCount"), count("playState"), number("playPosition"), count("timing"), text("tracksRevision"), count("dirty")}},
	// src/studio/integrations/reaper/narration_cleanup.lua: a cleanup launcher opened its dialog. tool is the allow-listed key the host sent; action is the
	// action-list name REAPER matched (so the narrator sees what opened).
	"CLEANUP_LAUNCHED": {required: []fieldSpec{text("run"), text("tool"), text("action")}},
	// src/studio/integrations/reaper/narration_level_normalize.lua: set_item_gain (narration_level_normalize.lua). GAIN_STALE is one per item that no longer resolves (reason "item", or
	// "take" for a take turned all the way down); GAIN_ITEM is one per item
	// actually changed, its D_VOL before and after (linear, REAPER's own unit); GAIN_APPLIED is the call's one
	// summary event.
	"GAIN_STALE":   {required: []fieldSpec{text("run"), text("findingId"), text("guid"), text("reason")}},
	"GAIN_ITEM":    {required: []fieldSpec{text("run"), text("guid"), number("before"), number("after")}},
	"GAIN_APPLIED": {required: []fieldSpec{text("run"), count("applied")}},
	// read_item_gain: ITEM_GAIN is one per item found, its D_VOL and the size of its take's, both linear; a gone one is a GAIN_STALE; ITEM_GAIN_READ
	// is the call's one summary event.
	"ITEM_GAIN":      {required: []fieldSpec{text("run"), text("guid"), number("itemVolume"), number("takeVolume")}},
	"ITEM_GAIN_READ": {required: []fieldSpec{text("run"), count("read")}},
	// docs/utilities/tracks.md: the narrator's retake plays alone. lineId and
	// itemGuid name the retake (a line id alone names several items on a lane track); lane is the 0-based lane REAPER
	// read from the item when the pick ran.
	"RETAKE_LANE_PICKED": {required: []fieldSpec{text("run"), text("lineId"), text("itemGuid"), count("lane")}},
	// Going to and looping a finding (narration_navigation.lua, bridge.Navigator). Times are
	// project seconds; restored/kept count the time selection, loop points and repeat; looping and playing are 0 or 1;
	// reason is item, take or range.
	"NAVIGATED":     {required: []fieldSpec{text("run"), text("itemGuid"), number("projectTime")}},
	"LOOP_STARTED":  {required: []fieldSpec{text("run"), text("itemGuid"), number("start"), number("end")}},
	"LOOP_STOPPED":  {required: []fieldSpec{text("run"), count("restored"), count("kept")}},
	"PONG":          {required: []fieldSpec{text("run"), text("version"), count("looping"), count("playing")}},
	"FINDING_STALE": {required: []fieldSpec{text("run"), text("guid"), text("reason")}},
	// The approved marker, "added" or "existing" (the take already had one; nothing changed).
	"FINDING_MARKER": {required: []fieldSpec{text("run"), text("state"), text("takeGuid"), number("sourceTime"), text("name")}},
	// chapter_track_state (narration_track_state.lua): the transport and one track, read-only. guid is empty when no track was named; playState is GetPlayState's bit field;
	// times are seconds; recInput is the track's I_RECINPUT (empty with no track); inputDevice and outputDevice are empty when
	// REAPER has no device open; recInputName is REAPER's name for the input channel(s), empty when it cannot say; armedGuids is every armed track, separated by spaces and cut at 32, empty with none (appended for the Booth following a lane armed in REAPER, #3429). One TRACK_ITEM per item on the track follows (none with the 'none' option), then TRACK_STATE_END (listed, and the track's total).
	"TRACK_STATE": {required: []fieldSpec{text("run"), text("guid"), count("playState"), number("editCursor"), number("playPosition"), text("rpp"), count("unsaved"),
		count("changeCount"), count("thisArmed"), count("armedCount")}, optional: []fieldSpec{count("recInput"), text("inputDevice"), text("outputDevice"), text("recInputName"), text("armedGuids"), text("notKeptGuids")}},
	// TRACK_ITEM's muted (B_MUTE, 1 or 0) is appended for the resume locate; an older script leaves it off. trackGuid, the track the item is
	// on, follows it only in the 'children' read of a folder (ChapterFolderState).
	"TRACK_ITEM": {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), number("position"), number("length"), number("sourceOffset"), number("playrate"), text("sourceFile")},
		optional: []fieldSpec{count("muted"), text("trackGuid")}},
	"TRACK_STATE_END": {required: []fieldSpec{text("run"), count("listed"), count("total")}},
	"TRACK_STALE":     {required: []fieldSpec{text("run"), text("guid")}},
	// select_track (narration_track_select.lua): "Select in REAPER" deselected every other track and selected guid. It
	// opens no undo block.
	"TRACK_SELECTED": {required: []fieldSpec{text("run"), text("guid")}},
	// track_create (narration_track_create.lua): the track added at the end of the track list, its 0-based index and the name it
	// was given, in one undo point. A chapter folder (#2840) appends its first child: optional, so a plain track's answer, and an older
	// script's, still reads. The children after the first (#3748) are TRACK_CHILD lines before it.
	"TRACK_CREATED": {required: []fieldSpec{text("run"), text("guid"), count("index"), text("name")}, optional: []fieldSpec{text("childGuid"), count("childIndex"), text("childName")}},
	// track_create with several children (#3748): each child after the first, in the order asked for, before TRACK_CREATED.
	"TRACK_CHILD": {required: []fieldSpec{text("run"), text("guid"), count("index"), text("name")}},
	// chapter_folders (narration_track_create.lua, #2838): each track whose folder a move of nested chapters out of another chapter's
	// folder changes (the folders' GUIDs and names, '' for the top level), then the closing line with how many chapters move;
	// FOLDERS_STALE when the moves are not the ones confirmed, so nothing was written.
	"FOLDER_MOVE":      {required: []fieldSpec{text("run"), text("guid"), text("name"), text("fromGuid"), text("fromName"), text("toGuid"), text("toName")}},
	"FOLDERS_PLANNED":  {required: []fieldSpec{text("run"), count("chapters")}},
	"FOLDERS_REPAIRED": {required: []fieldSpec{text("run"), count("chapters")}},
	"FOLDERS_STALE":    {required: []fieldSpec{text("run")}},
	// tracks_read (narration_tracks_read.lua): the open project's track list as REAPER has it now, saved or not, read-only. rpp is empty
	// for a project never saved; one TRACKS_ROW per track (folderDelta is I_FOLDERDEPTH), then TRACKS_READ_END (listed, and the total).
	"TRACKS_READ":     {required: []fieldSpec{text("run"), text("rpp"), count("unsaved"), count("changeCount")}, optional: []fieldSpec{text("tracksRevision")}},
	"TRACKS_ROW":      {required: []fieldSpec{text("run"), count("index"), text("guid"), text("name"), count("folderDelta")}},
	"TRACKS_READ_END": {required: []fieldSpec{text("run"), count("listed"), count("total")}},
	// arm_only, arm_lane, record_start, record_stop (narration_transport.lua). changed is 0 or 1; position is the edit cursor
	// where recording began; restored/kept count the track arms put back and kept. RECORD_ENDED carries the run of the
	// record_start whose recording the narrator stopped in REAPER. undoPoints, the points REAPER's undo history gained during
	// the recording (undo_last's record_take), was appended to both stop answers later: optional, so an older script's still reads.
	"ARMED":           {required: []fieldSpec{text("run"), text("guid"), count("disarmed"), count("changed")}, optional: []fieldSpec{count("monitored")}},
	"RECORD_STARTED":  {required: []fieldSpec{text("run"), text("guid"), number("position")}},
	"RECORD_STOPPED":  {required: []fieldSpec{text("run"), count("restored"), count("kept")}, optional: []fieldSpec{count("undoPoints")}},
	"RECORD_ENDED":    {required: []fieldSpec{text("run"), count("restored"), count("kept")}, optional: []fieldSpec{count("undoPoints")}},
	"RECORD_NOT_OURS": {required: []fieldSpec{text("run")}},
	// arm_lane with monitor adds monitored (0 or 1: this call turned the lane's input monitoring on). monitor_restore (narration_monitor.lua):
	// how many lanes' monitoring it put back and kept; waiting is 1 when REAPER was recording, so the rest is put back after the stop.
	"MONITOR_RESTORED": {required: []fieldSpec{text("run"), count("restored"), count("kept")}, optional: []fieldSpec{count("waiting")}},
	// solo_chapter and solo_restore (narration_solo_chapter.lua, #3428): the chapter's folder track soloed in place (changed 0 when the narrator had it
	// soloed already) and how many chapters were put back and kept; waiting is 1 when REAPER was recording or playing an isolated track, so the rest
	// is done on REAPER's first tick after. A track that is gone answers TRACK_STALE.
	"CHAPTER_SOLOED": {required: []fieldSpec{text("run"), text("guid"), count("changed"), count("waiting")}},
	"SOLO_RESTORED":  {required: []fieldSpec{text("run"), count("restored"), count("kept"), count("waiting")}},
	// switch_voice (narration_transport.lua, docs/research/2026-10-30-booth-sub-track-recording.md section 6b): the voice track
	// REAPER records on now and the play position of the switch.
	"VOICE_SWITCHED": {required: []fieldSpec{text("run"), text("guid"), number("at")}},
	// set_active_take, list_fx_chains, apply_fx_chain (narration_workspace.lua). changed is 0 or 1; reason
	// is item, take or range; a chain's name is its path relative to FXChains with forward slashes; added is the
	// number of FX a chain added.
	"ACTIVE_TAKE_SET":  {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("changed")}},
	"ITEM_STALE":       {required: []fieldSpec{text("run"), text("guid"), text("reason")}},
	"FX_CHAIN":         {required: []fieldSpec{text("run"), text("name")}},
	"FX_CHAINS_LISTED": {required: []fieldSpec{text("run"), count("count"), count("truncated")}},
	// docs/architecture/reaper-bridge.md#the-workspaces-take-and-fx-actions-narration_workspacelua (the owner's 2026-09-25 decision): a chain goes on a track or the master track (track is its GUID or
	// "master").
	"FX_CHAIN_APPLIED": {required: []fieldSpec{text("run"), text("name"), text("track"), count("added")}},
	// narration_takes.lua: hide_takes answers the number of takes it hid, and whether it added an undo point.
	"TAKES_HIDDEN": {required: []fieldSpec{text("run"), text("itemGuid"), count("count"), count("changed")}},
	// master_chain_read and render_with_fx (narration_master_render.lua): the mastering port's DAW row.
	// MASTER_CHAIN_FX is one per FX slot, every track's in track order and then the master's (track "master"); enabled
	// is 0 or 1; MASTER_CHAIN_READ closes the list (truncated 1 when the bridge's cap cut it). FX_RENDER_FILE is one per
	// region rendered, in the order asked, its path inside the run folder; FX_RENDERED closes the render with the folder
	// and count.
	// #2995 appended params to MASTER_CHAIN_FX, added MASTER_CHAIN_TRACK (one per track and the master, before its FX: mute 0
	// or 1, solo as I_SOLO, mix a fingerprint) and appended tracks to MASTER_CHAIN_READ; they are optional so an older script's
	// lines still read: ReadMasterChain marks such a chain SettingsUnread, and the mastering row refuses it (truncated 2 is the
	// settings budget running out).
	"MASTER_CHAIN_FX":    {required: []fieldSpec{text("run"), text("track"), text("trackName"), text("name"), count("enabled")}, optional: []fieldSpec{text("params")}},
	"MASTER_CHAIN_TRACK": {required: []fieldSpec{text("run"), text("track"), text("trackName"), count("mute"), count("solo"), text("mix")}},
	"MASTER_CHAIN_READ":  {required: []fieldSpec{text("run"), count("count"), count("truncated")}, optional: []fieldSpec{count("tracks")}},
	"FX_RENDER_FILE":     {required: []fieldSpec{text("run"), text("region"), text("path")}},
	"FX_RENDERED":        {required: []fieldSpec{text("run"), text("folder"), count("count")}},
	// split_take (narration_takes.lua): the item and take it cut, the new take that plays the second read, the cut's time in
	// the project and the undo points it added.
	"TAKE_SPLIT": {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), text("newTakeGuid"), number("at"), count("undoPoints")}},
	// preview_file_range, stop_file_preview, reveal_file (narration_media_file.lua): a file on disk played or shown, the project
	// unchanged. start and length are the stretch playing, length shortened to the end of the file; stopped is 1 when a
	// preview this app started was playing.
	"FILE_PREVIEW_STARTED": {required: []fieldSpec{text("run"), text("path"), number("start"), number("length")}},
	"FILE_PREVIEW_STOPPED": {required: []fieldSpec{text("run"), count("stopped")}},
	// The preview's own stream (narration_media_file.lua): a broadcast with an empty run, sent as the preview moves (at most five times a second) and
	// once with over 1 when it ends by itself or reaches the end of its stretch.
	"FILE_PREVIEW_HEAD": {required: []fieldSpec{text("run"), text("path"), number("start"), number("elapsed"), number("length"), count("over")}},
	"FILE_REVEALED":     {required: []fieldSpec{text("run"), text("path")}},
	// reduce_range_gain (narration_range.lua): the item and take whose stretches were lowered, how many stretches (those whose
	// ramps met counted as one), the dB they were lowered by and the undo points it added.
	"RANGE_GAIN_REDUCED": {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("stretches"), number("reduceDb"), count("undoPoints")}},
	// repair_click (narration_range.lua): the item and take whose clicks were repaired, how many clicks (those whose ramps met
	// counted as one) and the undo points it added.
	"CLICKS_REPAIRED": {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("clicks"), count("undoPoints")}},
	// fx_range_params, fx_range_set_param and fx_range_bypass (narration_range.lua, SN-E104): the chain apply_fx_range put on a
	// piece. RANGE_FX_PARAM is one per setting, fx its FX's place in the chain and param the setting's place in that FX, step 0
	// for a continuous setting; RANGE_FX_PARAMS closes the list with the piece, its take, the chain, the settings listed,
	// truncated 1 when it stopped at 512, and bypassed 1 when every FX of the chain is. RANGE_FX_PARAM_SET carries the value
	// REAPER holds afterwards; both edits add 1 undo point, or 0 when nothing needed changing.
	"RANGE_FX_PARAM": {required: []fieldSpec{text("run"), count("fx"), text("fxName"), count("param"), text("name"), number("value"), number("min"),
		number("max"), number("step"), text("formatted")}},
	"RANGE_FX_PARAMS":    {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), text("chain"), count("count"), count("truncated"), count("bypassed")}},
	"RANGE_FX_PARAM_SET": {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("fx"), count("param"), number("value"), text("formatted"), count("undoPoints")}},
	"RANGE_FX_BYPASSED":  {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), text("chain"), count("bypassed"), count("undoPoints")}},
	// fx_range_compare and stop_fx_compare (narration_range.lua, SN-E113): the piece the Compare plays, its take, the chain, the
	// piece's project seconds and bypassed 1 when the chain was bypassed before; stopped 1 when a Compare was running.
	"RANGE_FX_COMPARE":         {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), text("chain"), number("start"), number("end"), count("bypassed")}},
	"RANGE_FX_COMPARE_STOPPED": {required: []fieldSpec{text("run"), count("stopped")}},
	// choose_range_fx and range_fx_chosen (narration_range.lua, #2251): the piece split off for the range, its take and the undo
	// points; one RANGE_FX_CHOSEN_FX per plug-in the narrator chose in REAPER's dialog (its place, its name, enabled 1 or 0),
	// then the piece, its take, the count, chainOpen 1 while the take's chain window is open, and truncated 1 past 64.
	"RANGE_FX_CHOOSING":  {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("undoPoints")}},
	"RANGE_FX_CHOSEN_FX": {required: []fieldSpec{text("run"), count("index"), text("name"), count("enabled")}},
	"RANGE_FX_CHOSEN":    {required: []fieldSpec{text("run"), text("itemGuid"), text("takeGuid"), count("count"), count("chainOpen"), count("truncated")}},
	// last_action and undo_last (narration_undo.lua): the kind asked about and whether REAPER's next undo point is its ("this" or
	// "other"); the kind, the steps asked for and the points undone. Neither carries a label read from the project.
	"LAST_ACTION": {required: []fieldSpec{text("run"), text("kind"), text("answer")}},
	"UNDONE_LAST": {required: []fieldSpec{text("run"), text("kind"), count("steps"), count("undone")}},
	// save_project (narration_save_project.lua): the tracks and media items of the project REAPER just saved to its own file.
	"SAVED": {required: []fieldSpec{text("run"), count("tracks"), count("items")}},
	// open_project (narration_open_project.lua): where the linked project was found: front, tab or new.
	"OPENED": {required: []fieldSpec{text("run"), text("where")}},
	// monitor_level (narration_levels.lua): the monitor level now held, a whole number from 0 to 100, read back after a set.
	"MONITOR_LEVEL": {required: []fieldSpec{text("run"), count("level")}},
	// punch_preroll (narration_preroll.lua): REAPER's pre-roll on record (0 or 1), its length in measures and one measure in seconds.
	"PUNCH_PREROLL": {required: []fieldSpec{text("run"), count("onRecord"), number("measures"), number("measureSeconds")}},
	// daw_meters (narration_meters.lua): the master's level in dBFS, then the first armed track's level and name, both empty when no
	// track is armed.
	"METERS": {required: []fieldSpec{text("run"), number("output")}, optional: []fieldSpec{number("input"), text("inputTrack")}},
	// set_cursor, play_from, stop_play and watch_transport (narration_transport.lua, the Editing page's transport sync): the edit cursor now held,
	// the time the transport plays from, the edit cursor after a stop, and the lease granted in whole seconds. TRANSPORT is the stream a lease
	// buys: a broadcast with an empty run, like PROJECT_STATUS, sent when the play state changes or the cursor moves and about four times a second
	// while REAPER plays: playState is GetPlayState's bit field and the times are project seconds.
	// play_range (narration_transport.lua): the stretch REAPER now plays and will stop itself at the end of, in project seconds.
	"RANGE_PLAYING":      {required: []fieldSpec{text("run"), number("start"), number("end")}},
	"CURSOR_SET":         {required: []fieldSpec{text("run"), number("cursor")}},
	"TRANSPORT_PLAYING":  {required: []fieldSpec{text("run"), number("position")}},
	"TRANSPORT_STOPPED":  {required: []fieldSpec{text("run"), number("cursor")}},
	"TRANSPORT_WATCHING": {required: []fieldSpec{text("run"), count("lease")}},
	"TRANSPORT":          {required: []fieldSpec{text("run"), count("playState"), number("playPosition"), number("editCursor")}},
	// read_place and go_to (narration_track_select.lua): PLACE is the one selected track (guid empty when none or several), how many are
	// selected and the edit cursor in seconds; PLACE_SET is the track now selected and the cursor now held, in seconds. Neither opens an undo block.
	"PLACE":     {required: []fieldSpec{text("run"), text("guid"), count("selected"), number("cursor")}},
	"PLACE_SET": {required: []fieldSpec{text("run"), text("guid"), number("cursor")}},
}

// CheckEvent validates one decoded event line (the tag first) against the table. The error names the tag, the position and name of
// the field, and how many fields there were: never a value, because a field can hold the narrator's words.
func CheckEvent(fields []string) error {
	if len(fields) == 0 || fields[0] == "" {
		return fmt.Errorf("an event line has no tag")
	}
	spec, known := eventSpecs[fields[0]]
	if !known {
		return nil
	}
	if len(fields)-1 < len(spec.required) {
		return fmt.Errorf("%s has %d fields, and this app needs at least %d", fields[0], len(fields), len(spec.required)+1)
	}
	all := append(append([]fieldSpec(nil), spec.required...), spec.optional...)
	for position := 1; position < len(fields) && position <= len(all); position++ {
		field, value := all[position-1], fields[position]
		required := position <= len(spec.required)
		if field.kind == textField || (value == "" && !required) {
			continue
		}
		if err := checkNumber(field.kind, value); err != nil {
			return fmt.Errorf("%s field %d (%s) is not %s", fields[0], position, field.name, kindName(field.kind))
		}
	}
	return nil
}

func checkNumber(kind fieldKind, value string) error {
	if kind == intField {
		_, err := strconv.Atoi(value)
		return err
	}
	_, err := strconv.ParseFloat(value, 64)
	return err
}

func kindName(kind fieldKind) string {
	if kind == intField {
		return "a whole number"
	}
	return "a number"
}

// FieldNames lists the names of the fields after the tag of a known event, for diagnostics; nil for a tag not in the table.
func FieldNames(tag string) []string {
	spec, known := eventSpecs[tag]
	if !known {
		return nil
	}
	names := make([]string, 0, len(spec.required)+len(spec.optional))
	for _, field := range append(append([]fieldSpec(nil), spec.required...), spec.optional...) {
		names = append(names, field.name)
	}
	return names
}
