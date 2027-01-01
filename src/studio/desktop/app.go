package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"desktop/internal/brand"
	"desktop/internal/presstimeline"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"desktop/internal/assetmove"
	"desktop/internal/audacitybridge"
	"desktop/internal/bridge"
	"desktop/internal/character"
	"desktop/internal/cleanuptools"
	"desktop/internal/coverage"
	"desktop/internal/credits"
	"desktop/internal/daw"
	"desktop/internal/dawcatalog"
	"desktop/internal/dawport"
	"desktop/internal/dawport/audacity"
	"desktop/internal/dawport/reaper"
	"desktop/internal/deliveryprofile"
	"desktop/internal/editing"
	"desktop/internal/evidence"
	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/importer"
	"desktop/internal/extractionport"
	"desktop/internal/extractionport/localmodel"
	"desktop/internal/findings"
	"desktop/internal/guide"
	"desktop/internal/hostlog"
	"desktop/internal/layout"
	"desktop/internal/lineidentity"
	"desktop/internal/manuscript"
	"desktop/internal/masteringport"
	"desktop/internal/persist"
	"desktop/internal/pickups"
	"desktop/internal/port"
	"desktop/internal/process"
	"desktop/internal/production"
	"desktop/internal/project"
	"desktop/internal/projectstate"
	"desktop/internal/pronunciationonline"
	"desktop/internal/pronunciationport"
	"desktop/internal/proofing"
	"desktop/internal/recents"
	"desktop/internal/recording"
	"desktop/internal/recordingcoverage"
	"desktop/internal/renderconfig"
	"desktop/internal/retakelanes"
	"desktop/internal/retention"
	"desktop/internal/roomtone"
	"desktop/internal/runlog"
	"desktop/internal/settings"
	"desktop/internal/stages"
	"desktop/internal/teleprompter"
	"desktop/internal/trace"
	"desktop/internal/tracks"
	"desktop/internal/transcript"
	"desktop/internal/tts"
	"desktop/internal/ttsport"
	"desktop/internal/update"
	"desktop/internal/wakelock"
	"desktop/internal/whisper"
	"desktop/internal/wiktextract"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// Keep this in lockstep with src/studio/ui/src/hostApi.ts.  The frontend rejects
// an older host before bootstrapping so a partial update cannot run against a
// binding contract it does not understand.
const hostAPIVersion = 181

// Host is the Wails binding boundary. The frontend invokes only this bound
// object; it never receives a loopback port or an HTTP capability.
type Host struct {
	// windowClose decides what a close of the main window does (windowclose.go); set once in main before the window opens, nil in a test.
	windowClose *closeGate

	// dawStateLogged is the last DAW state written to the run log, so a poll that finds nothing new writes nothing (dawlog.go).
	dawStateLogMu sync.Mutex
	// +checklocks:dawStateLogMu
	dawStateLogged string

	mu sync.RWMutex
	// +checklocks:mu
	ctx context.Context
	// +checklocks:mu
	cancel     context.CancelFunc
	diagnostic string
	version    string
	config     config
	// tracer is the activity trace (trace_host.go); launched is when this Host was built, for the uptime on its last record.
	tracer   *trace.Tracer
	launched time.Time
	// stampNow is the clock the tracks stamp judges a file's age by (nil: time.Now); stampSeq numbers the stamps salted by a racy file (tracks_stamp.go).
	stampNow func() time.Time
	stampSeq atomic.Uint64
	// dawTracedReach and dawTracedKind are the reachability and DAW kind the trace last recorded (1 reachable, 2 not, 0 never
	// looked), so only a flip is written; drainErrClass is the class of the last bridge-reader error it recorded.
	// +checklocks:mu
	dawTracedReach int8
	// +checklocks:mu
	dawTracedKind string
	// +checklocks:mu
	drainErrClass string
	// dawCapabilitiesSnapshot is the last DawCapabilities payload pollDawCapabilities emitted (bindings_daw.go): a marshalled JSON comparison, so daw_capabilities_changed goes out only when the resolver's
	// answer actually changed, never on every transcriptLoop tick.
	// +checklocks:mu
	dawCapabilitiesSnapshot string
	// dawFolder caches what the project folder holds for the project's DAW (projectdaw.go): the tick that polls the capability
	// report asks it every 150 ms, and a folder listing that fresh is not needed.
	dawFolder dawFolderCache
	// dawTransportSnapshot is the last daw_transport_changed payload (bindings_daw_transport.go), compared
	// the same way.
	// +checklocks:mu
	dawTransportSnapshot string
	// dawEditCount is the change count the last daw_project_edited carried (bindings_daw_projectedited.go), and dawEditSeen whether one was sent.
	// +checklocks:mu
	dawEditCount int
	// dawEditProject is the project the DAW had open at that count.
	// +checklocks:mu
	dawEditProject string
	// +checklocks:mu
	dawEditSeen bool
	// dawTracksRevision is the track-list revision the last daw_tracks_changed carried (bindings_daw_trackschanged.go), and dawTracksSeen whether one was sent.
	// +checklocks:mu
	dawTracksRevision string
	// dawTracksEpoch is the heartbeat's epoch when that revision was sent: the same revision after a restart or another project is sent again.
	// +checklocks:mu
	dawTracksEpoch uint64
	// +checklocks:mu
	dawTracksSeen bool
	// dawTracksFrom is the reachability tracker that revision came from: a project switch makes a new one, whose epoch starts again at 0.
	// +checklocks:mu
	dawTracksFrom *daw.Reachability
	// dawUnsavedTracker is the edit-counter baseline DawProjectState's unsavedChanges is read against
	// (bindings_daw_projectstate.go), fed on every transcriptLoop tick.
	// +checklocks:mu
	dawUnsavedTracker dawport.UnsavedTracker
	// readAloudRecordingChapter is the chapter id of a REAPER recording this app started with ReadAloudRecordStart and
	// has not yet stopped (bindings_readaloud_record.go): empty when none, so
	// ServiceShutdown knows whether to stop one before the app quits.
	// +checklocks:mu
	readAloudRecordingChapter string
	// readAloudRecorder is the recorder that started it, for a stop while the DAW is too frozen to be resolved (#4355).
	// +checklocks:mu
	readAloudRecorder dawport.Recorder
	// readAloudStarting counts ReadAloudRecordStart / ReadAloudRecordStartAt calls in flight: from the press until the chapter is held as
	// recording (or the start failed). A voice chosen meanwhile is not armed in the DAW (#3429): the take is arming and starting on the old voice.
	// +checklocks:mu
	readAloudStarting int
	// readAloudStartsOut holds the DAW record starts not yet answered, by readAloudStartSeq, for a shutdown to stop behind (#4355).
	// +checklocks:mu
	readAloudStartSeq uint64
	// +checklocks:mu
	readAloudStartsOut map[uint64]readAloudStartOut

	// boothMonitorOwed is true once the Booth asked the DAW to turn an input monitoring on in this session (DawArmBoothVoice or BoothVoiceSet with the
	// switch on) and no release has been answered since: a DAW that cannot be reached when the Booth is left may still hold it on, which the narrator is told.
	boothMonitorOwed monitorDebt
	// voiceSamplesRevision rises with every change to the voice samples this process makes (bindings_voicesamples.go): the
	// voice_samples_changed event's payload, so a page that missed an event still sees that something changed.
	voiceSamplesRevision atomic.Int64
	manuscript           *manuscript.Service
	sidecars             *process.Supervisor
	settings             *settings.Store
	// resumeFollowCancel stops the resume prompt's REAPER poll (resumefollow.go):
	// nil when none runs.
	// +checklocks:mu
	resumeFollowCancel context.CancelFunc
	// assets is the registry of everything that can be downloaded (assetregistry.go). It is set once, in Startup, and never replaced: a project
	// switch does not touch it, so it is read with registry() and needs no snapshot.
	// +checklocks:mu
	assets *assetRegistry
	// installJobs are the asset downloads, voices and models alike (installjobs.go); h.mu guards the map and each job its own fields.
	installJobs map[string]*installJob
	// removing holds the assets (kind/id) that are being removed, so a download of the same asset cannot start under the removal (h.mu).
	// +checklocks:mu
	removing map[string]bool
	guide    *guide.Service
	// speakerModel is the local model asked about the lines the rules leave unknown (speaker_fallback_settings.go); nil on this
	// build, where none ships. Set before the first configure, never after.
	speakerModel localmodel.Asker
	guideJob     *workJob
	// holds counts the writes and starts in flight that keep the project attached (holdProject).
	holds atomic.Int32
	// extractionJob is the Story Bible's scan for suggestions (extraction_job.go); h.mu guards the pointer, the job its fields.
	extractionJob *extractionScanJob
	// measureJob measures the narrator's picked audio files (measure_job.go); measurePicked is every path the picker
	// chose this session, the only paths MeasureAnalyze accepts. h.mu guards both; neither is per project.
	measureJob *measureJob
	// +checklocks:mu
	measurePicked map[string]bool
	// diagnosticsJob runs the windowed diagnostics over picked files (diagnostics_job.go, the Diagnostics view); it
	// accepts the same picked paths as measureJob. h.mu guards the pointer; it is not per project.
	diagnosticsJob *diagnosticsJob
	// exportJob masters (optionally) and encodes the narrator's picked files (export_job.go);
	// exportPicked is every path its own picker chose this session, mirroring measurePicked's own
	// discipline. packageJob assembles one profile's package from an export's own encoded files
	// (package_job.go, over internal/packager). h.mu guards all three; none is per project.
	// +checklocks:mu
	exportJob *exportJob
	// +checklocks:mu
	exportPicked map[string]bool
	// +checklocks:mu
	packageJob *packageJobState
	// multiPackageJob builds several profiles' packages from one export's own encoded files in one action
	// (multi_package_job.go). h.mu guards the pointer; it is not per project, and
	// it and packageJob never run at the same time (each start site checks the other's running state).
	// +checklocks:mu
	multiPackageJob *multiPackageJobState
	transcript      *transcript.Service
	// coverage is the recording-coverage service (docs/utilities/recording-coverage.md): it reads the saved .rpp and
	// runs the Transcript Compare sidecar's --coverage mode. Swapped on every project switch like transcript; the Coverage* bindings
	// reach it (bindings_coverage.go) and it fills the manuscript chapters' recordedFraction.
	coverage *coverage.Service
	// ledger is the open project's analysis ledger: the one store coverage, editing and the proofing recorders read and
	// write, so a record one of them writes is in the next read of the others and is decoded once (issue 3801). Swapped
	// with coverage on every project switch.
	ledger *evidence.LedgerStore
	// retention keeps the project's derived files bounded in the background (retention_host.go); Closed and replaced on every project switch.
	// +checklocks:mu
	retention *retention.Runner
	// retentionOff keeps the background pass from starting; tests that attach many projects set it, and the retention tests clear it.
	retentionOff bool
	// stages is the chapter stage recommendation service (bindings_stages.go, docs/architecture/stage-recommendations.md):
	// the recording signal over coverage, the decision store and the manuscript's status path. Swapped with coverage on every
	// project switch; it computes on read and stores no recommendation.
	stages *stages.Service
	// production is the project's stage timer and time log (bindings_production.go). Swapped
	// on every project switch; nil with no project folder, so nothing is ever logged outside a project.
	production *production.Service
	// editing is the editing-readiness scan service (bindings_editing.go): played-range empty-space analysis over the
	// chapter's confirmed track, cache-first, with its own ledger records and silence_cleanup findings. Swapped on every
	// project switch like coverage; it starts only on the narrator's own request, never in the background.
	editing *editing.Service
	// character is the region-approval and reference service (bindings_character.go). Swapped with
	// editing on every project switch; it produces no findings and does no acoustic analysis (the acoustic half is
	// benched, owner decision on #509).
	character *character.Service
	// findings is the project's findings store: Transcript Compare's and the
	// Guide's adapters save into it on every completed run, through the same
	// swap-on-project-switch pattern as guide/manuscript/transcript.
	findings *findings.Store
	// reachability tracks the current project's bridge client PROJECT_STATUS heartbeat, behind the
	// DAW port's Heartbeat role (dawport.Heartbeat) rather than the concrete *daw.Reachability, so a
	// caller depends on the role, not the REAPER-only type. Swappable like transcript: configureLocked rebuilds it on
	// every project switch. Never a true nil interface: with no bridge client it is daw.NewReachability(nil), which
	// always reports unreachable.
	reachability dawport.Heartbeat
	// timeline is the record-press timeline (presstimeline_host.go), set once in NewHost; nil (a no-op) in tests that build a Host.
	timeline *presstimeline.Timeline
	// navigation is the Review page's REAPER navigator on the same bridge client (bindings_navigation.go); swappable
	// like transcript. Never nil once configured: with no bridge client it is standalone and refuses every request.
	navigation *findingNavigation
	// boothVoices is the voice the Booth chose for each chapter of the project (bindings_booth_voice.go); swappable like transcript,
	// so a project switch forgets the last project's choices, whose GUIDs name its tracks. Never nil once configured.
	boothVoices *boothVoiceChoices
	// tracksCache is the project's last live track list (tracks_cache.go), swappable like boothVoices so another project's list is never served.
	tracksCache *liveTracksCache
	// dawPortResolver is the DAW port's resolver over p5aAdapter: bindings_navigation.go,
	// readaloudreaper.go, teleprompterinput.go and chapterregions.go ask it for their roles instead of holding
	// *bridge.Client or *bridge.Actions themselves. Swappable like navigation and actions; nil with no bridge client.
	dawPortResolver *dawport.Resolver
	lineIdentity    *lineidentity.Service
	pickups         *pickups.Service
	projectState    *projectstate.Service
	renderConfig    *renderconfig.Service
	cleanupTools    *cleanuptools.Service
	retakeLanes     *retakelanes.Service
	teleprompter    *teleprompter.Service
	// recorder is the built-in recorder, rebuilt with the project like teleprompter.
	recorder *recording.Service
	// bridge is the REAPER session's file-based IPC client (nil when launched
	// without a REAPER session directory); transcript.Service is handed the same
	// client rather than building its own.
	bridge *bridge.Client
	// takeSelector is the DAW port's takes role over the bridge client's adapter: WorkspaceHideTakes
	// (bindings_workspace_hide.go) asks it to hide a passage's other takes. Nil with no bridge client or no such role.
	takeSelector dawport.TakeSelector
	// puncher is the DAW port's punch role over the same adapter as takeSelector: DawRoll (bindings_daw_roll.go)
	// asks it to roll. Nil with no bridge client or no such role.
	puncher dawport.Puncher
	// rangeCutter is the DAW port's cut_range role over the same adapter as takeSelector: DawDeleteRange
	// (bindings_daw_range.go) asks it to cut words and their audio. Nil with no bridge client or no such role.
	rangeCutter dawport.RangeCutter
	// rangeFX is the DAW port's fx_range role over the same adapter as takeSelector: DawApplyFxToRange and
	// DawRemoveFxFromRange (bindings_daw_fx_range.go) ask it to put a chain on words and take it off. Nil with no bridge client
	// or no such role.
	rangeFX dawport.RangeFXApplier
	// takeStacker is the DAW port's stack_takes role over the same adapter as takeSelector: DawStackTakes and
	// DawUnstackTakes (bindings_daw_stack.go) ask it to stack a passage's later reads on its first read and move them back.
	// Nil with no bridge client or no such role.
	takeStacker dawport.TakeStacker
	// filePreviewer and fileRevealer are the DAW port's file_preview and file_reveal roles over the same adapter as takeSelector:
	// MasterPlayQuietest, MasterOpenInDaw, WorkspacePreviewTake and DawStopFilePreview ask them to play a stretch of a file on
	// disk, to show one, and to stop the preview. Nil with no bridge client or no such role.
	filePreviewer dawport.FilePreviewer
	// takePreview is the take preview last asked for, so its streamed positions can name the take (bindings_daw_preview.go).
	takePreview  takePreview
	fileRevealer dawport.FileRevealer
	// rangeGain is the DAW port's range_gain role over the same adapter as takeSelector: DawReduceRangeGain
	// (bindings_daw_reduce_range_gain.go) asks it to lower stretches of a take. Nil with no bridge client or no such role.
	rangeGain dawport.RangeGainReducer
	// clickRepairer is the DAW port's click_repair role over the same adapter as takeSelector: DawRepairClick
	// (bindings_daw_repair_click.go) asks it to smooth clicks in a take. Nil with no bridge client or no such role.
	clickRepairer dawport.ClickRepairer
	// lastActionUndoer is the DAW port's undo_last role over the same adapter as takeSelector: DawLastAction and
	// DawUndoLast (bindings_daw_undo_last.go) ask it to read and undo the app's own last action. Nil with no bridge client or no such
	// role.
	lastActionUndoer dawport.LastActionUndoer
	// takeSources is what the chapter's track held when the DAW take now out, or last ended, began (takesources.go); nil before any.
	// +checklocks:mu
	takeSources *takeSources
	// takeNamed is closed once the files of the take that ended last are read (nameTake); nil before any.
	// +checklocks:mu
	takeNamed chan struct{}
	// takeChecking is set while a check of the remembered takes runs behind a read (checkTakesBehind).
	takeChecking atomic.Bool
	// projectSaver is the DAW port's save_project role over the same adapter as takeSelector: DawSaveProject
	// (bindings_daw_save_project.go) asks it to save the linked project on the narrator's click. Nil with no bridge client or no such
	// role.
	projectSaver dawport.ProjectSaver
	// projectOpener is the DAW port's open_project role: DawOpenProject (bindings_daw_open_project.go) asks it to bring the linked
	// project in front on the narrator's click. Nil with no bridge client or no such role.
	projectOpener dawport.ProjectOpener
	// monitorLeveler is the DAW port's monitor_level role over the same adapter as takeSelector: DawMonitorLevel and
	// DawSetMonitorLevel (bindings_daw_levels.go) ask it to read and set the monitor level. Nil with no bridge client or no such role.
	monitorLeveler dawport.MonitorLeveler
	// prerollReader is the DAW port's punch_preroll role over the same adapter: DawPunchPreroll (bindings_daw_preroll.go)
	// asks it to read the DAW's own pre-roll. Nil with no bridge client or no such role.
	prerollReader dawport.PrerollReader
	// meterReader is the DAW port's daw_meters role over the same adapter: DawMeters (bindings_daw_meters.go) asks it to read the
	// DAW's own meters. Nil with no bridge client or no such role.
	meterReader dawport.MeterReader
	// rangeReplacer is the DAW port's replace_range role over the same adapter: the Replace audio bindings (bindings_replace.go) ask
	// it to bring another narrator's file in, replace words with it and put the narrator's audio back. Nil with no bridge client.
	rangeReplacer dawport.RangeReplacer
	// placeFollower is the DAW port's follow_position role over the same bridge client: DawPlace and DawGoToChapter (bindings_daw_place.go)
	// read and move the narrator's place in the project. Nil (a true nil interface) with no bridge client or no such role.
	placeFollower dawport.PlaceFollower
	// transportSyncer is the DAW port's transport_sync role over the same bridge client: DawTransportSync (bindings_daw_transportsync.go) drives
	// REAPER's cursor and transport through it, and it streams the positions daw_position_changed carries. Nil with no bridge client or no such role.
	transportSyncer dawport.TransportSyncer
	// dawSyncProject is the .rpp the last DawTransportSync call resolved as this book's project, so each streamed position can say whether REAPER
	// has it open without reading the disk 4 times a second.
	dawSyncProject struct {
		mu sync.Mutex
		// +checklocks:mu
		path string
	}
	// backupKeeper is the DAW port's backups role: on an Audacity launch with a project open, the Audacity adapter's,
	// over the project's one scripting pipe client (h.audacity), opened on the first request and closed when the next project
	// replaces it.
	// DawBackupAround and DawRestoreBackup (bindings_daw_backups.go) ask it to clone and restore audio, and the host prunes it
	// when the project opens. Nil otherwise.
	backupKeeper dawport.BackupKeeper
	// audacity is the open project's one Audacity connection (audacityconn.go): nil unless the project records with Audacity.
	audacity *audacityConn
	// actions is the action commands' client on the same bridge (chapter regions, chapterregions.go); swappable like
	// transcript, and it asks the DAW port's resolver on every request.
	actions *bridge.Actions
	recents *recents.Store
	// creditTemplates is the narrator's own credit-template library,
	// user-level like recents, set once in NewHost and never swapped by a project switch.
	creditTemplates *credits.TemplateStore
	// creditsSetupSession is the credits setup prompt's "Not now" for this run of the app (creditsetup.go).
	creditsSetupSession creditsSetupSession
	// deliveryProfiles is the narrator's custom delivery profiles and their Global default: user-level like creditTemplates, set once in NewHost and never swapped by a project switch.
	deliveryProfiles *deliveryprofile.Store
	// deliveryFindingsMu keeps one save of the delivery review findings at a time (delivery_findings.go), so a profile
	// change and a measurement ending together cannot leave the findings of the profile that lost the race.
	deliveryFindingsMu sync.Mutex
	log                *hostlog.Log
	// runLog is the structured, leveled run log: every host job and sidecar launch wraps itself in
	// runLog.Begin/Run.End; set once in NewHost and never swapped.
	runLog *runlog.Logger
	// jobRuns is runLog's other half for most job kinds (runlog_jobs.go): the run each carries from its own start
	// site to publishJobEnded, which ends it. Its zero value is ready to use, like installJobs.
	jobRuns jobRuns
	// pickAudioFiles and measureFile are seams for tests (measure_job.go): nil means the operating system's multiple-file
	// picker and measure.MeasureFile.
	pickAudioFiles func() ([]string, error)
	// pronunciationOnline is the Merriam-Webster lookup (bindings_pronunciationonline.go): user-level like
	// recents, set once in NewHost and never swapped by a project switch, so it is read directly.
	pronunciationOnline *pronunciationonline.Service
	// extractionBible is a seam for tests (bindings_extraction.go): nil means the Story Bible of h.guide.
	extractionBible apply.Bible
	// extractionSources, extractionParagraphs and extractionInstalled are seams for tests (extraction_job.go): nil means
	// the scan's own registry, the open manuscript's paragraphs and the installed assets.
	extractionSources    *port.Registry[extractionport.Source]
	extractionParagraphs func() ([]extraction.Paragraph, error)
	extractionInstalled  func() []string
	// refreshCues is a seam for tests (extraction_cues.go): nil means the open project's guide.Service.RefreshCues.
	refreshCues func(ctx context.Context, chapterIDs ...string) (guide.CueCounts, error)
	// extractionChapters is a seam for tests (bindings_extraction_import.go): nil means the open manuscript's chapters.
	extractionChapters func() ([]importer.Chapter, error)
	// pickRenderFile is a seam for tests (bindings_proofing_render.go): nil means the operating system's single-file
	// picker for a chapter's rendered file.
	pickRenderFile func() (string, error)
	// wiktextractManager is a seam for tests (bindings_wiktextract_commons.go): nil means a
	// manager built fresh over the checkout's or the packaged release's own catalog and the per-user asset cache,
	// the same way as every other asset kind (assetcache.go). This binding is a light, occasional reader of the
	// wiktextract install, not a project service, and is not yet part of the asset registry Settings wires up (#782's
	// own deferred fast-follow), so there is no cached Host field to keep in sync with a repaired or reinstalled
	// asset - set only before Startup, like platform.
	// +checklocks:mu
	wiktextractManager func() (*wiktextract.Manager, error)
	// pickDiagnosticsFolder and diagnosticsNow are seams for tests (diagnostics_export.go): nil means the operating
	// system's folder picker and time.Now.
	pickDiagnosticsFolder func() (string, error)
	diagnosticsNow        func() time.Time
	measureFile           measureFileFunc
	// diagnoseFile is the same seam for the diagnostics job: nil means measure.DiagnoseFile.
	// +checklocks:mu
	diagnoseFile diagnoseFileFunc
	// masteringRows and encodeFile are seams for tests (export_job.go): nil means masteringport.Rows and the real
	// encodeport.Encoders registry. pickPackageFolder is the same seam for package_job.go: nil means the operating
	// system's folder picker.
	masteringRows     *port.Registry[masteringport.Mastering]
	encodeFile        encodeFileFunc
	assemblePackage   assembleFunc
	pickPackageFolder func() (string, error)
	// resolveProfile is the same seam for multi_package_job.go's own profile resolution: nil means
	// h.profileStore().Resolve. It exists so a test can resolve a selection to a synthetic profile - for example one
	// requiring a format no built-in or persistable custom profile can yet, since deliveryprofile's own store
	// validates a custom profile's rules against a known-metric whitelist - without touching internal/deliveryprofile
	// itself.
	resolveProfile func(deliveryprofile.Ref) (deliveryprofile.Profile, bool, error)
	// updates asks GitHub for a newer release and remembers the answer. It is set once in NewHost and never swapped, so it is
	// read directly, like recents.
	updates *update.Checker
	// stager downloads and unpacks an update into the per-user cache; updateJob is the download in progress or the last one (h.mu).
	// +checklocks:mu
	stager    *update.Stager
	updateJob *updateJob
	// platform is a seam for tests: the GOOS the host acts as for the live engines it offers and launches (empty means this
	// process's own, teleprompter.PlatformOrCurrent). Set only when the Host is built, never changed after.
	platform string
	// updateDelay is a seam for tests: how long Startup waits before the automatic update check; zero means startupUpdateDelay.
	// +checklocks:mu
	updateDelay time.Duration
	// updateEvents and openURL are seams for tests: nil means the Wails application (wailsapp.go).
	// +checklocks:mu
	updateEvents func(updateStatus)
	// +checklocks:mu
	openURL func(ctx context.Context, address string)
	// jobEvents is a seam for tests: nil means the Wails runtime (jobs.go). transcriptRuns turns transcript states into job ends.
	// +checklocks:mu
	jobEvents func(jobEnded)
	// chapterSyncEvents is a seam for tests: nil means the Wails runtime (chaptersync.go).
	// +checklocks:mu
	chapterSyncEvents func(chapterSyncState)
	// chapterSyncRuns serialises chapter syncs (chaptersync.go).
	chapterSyncRuns chapterSyncRuns
	// coverageHeard, set by a test, hears every coverage state the host sends the page.
	coverageHeard func(coverage.State)
	// chapterSyncEmits counts the chaptersync:state reads emitCoverage starts, so a test can wait for them to finish with the project folder.
	chapterSyncEmits sync.WaitGroup
	// chapterSyncEmitMu keeps one emitChapterSyncState at a time: each reads the state and sends it, so two started by quick link changes cannot
	// send in the opposite order from their reads and leave the UI on the older state (#3416).
	chapterSyncEmitMu sync.Mutex
	// chapterSyncEmitWaiting is set while one emitChapterSyncState waits for chapterSyncEmitMu: later requests leave the read to it.
	chapterSyncEmitWaiting atomic.Bool
	// background counts the fire-and-forget goroutines the host starts through goBackground (cue refreshes, chapter-sync triggers, the
	// backups prune, the Audacity probe), so a test can wait for them before it removes the project folder they write into. Nothing in
	// the app waits on it: a quit or a user action never blocks on this work.
	background sync.WaitGroup
	// chapterSyncWatch is what the saved-.rpp watcher saw last (chaptersync_watch.go).
	chapterSyncWatch chapterSyncWatcher
	// backgroundChecks is what the background recording check loop remembers (coverage_background.go).
	backgroundChecks backgroundChecks
	// wake holds the operating system's "do not sleep" request while a take records (wakelock_host.go). wakeInhibitor is a seam for
	// tests: nil means the operating system's own request.
	wake          *wakelock.Keeper
	wakeOnce      sync.Once
	wakeMu        sync.Mutex
	wakeInhibitor wakelock.Inhibitor
	// +checklocks:wakeMu
	wakeRefused atomic.Bool
	// powerState is a seam for tests: nil means platformPower, the operating system's own answer.
	powerState func() coverage.Power
	// liveFollowing is a seam for tests: nil means the teleprompter's own answer, whether the Booth's live tracking is running.
	liveFollowing  func() bool
	transcriptRuns transcriptWatch
	// coverageRuns turns recording check states into job ends (bindings_coverage.go).
	coverageRuns coverageWatch
	// coverageLauncher is a seam for tests: nil means the recording check's sidecar starts under h.sidecars.
	coverageLauncher coverage.Launcher
	// rangeRead is a seam for tests: nil means a word range is followed with the live read every edit plans from (Host.rangeItems).
	rangeRead splitLive
	// coverageAligner is a seam for tests beside coverageLauncher: nil means the host's own aligner (recordingcoverage.Run).
	coverageAligner func(recordingcoverage.Request) error
	// installUpdate, quitApp, executable and pendingPath are seams for tests: nil or empty means the real thing.
	installUpdate func(context.Context, update.InstallOptions) error
	quitApp       func()
	executable    func() (string, error)
	openFolder    func(dir string) error
	// modelsMove is the move of the models folder that may be running (assetfolder.go); moveModels and pickModelsFolder are seams for
	// tests: nil means the real mover and the real folder dialog.
	modelsMove       modelsMoveState
	moveModels       func(context.Context, assetmove.Plan, func(assetmove.Progress)) error
	pickModelsFolder func() (string, error)
	pendingPath      string
	// reaperLaunch and reaperLocate are seams for tests (dawlaunch.go): nil means daw.Launch and
	// daw.LocateReaperExecutable, the real detached spawn and the real registry lookup.
	reaperLaunch func(program string, args []string) error
	// reaperRunning says whether REAPER is already running; nil means daw.IsRunning.
	reaperRunning func() bool
	reaperLocate  func() (path, source string, err error)
	// dawAutoEnabled lets the host install its bridge into REAPER, start REAPER on its own (reaperbridge.go), and turn Audacity's
	// scripting on and start Audacity on its own (audacityauto.go); only the app's
	// real start and the tests that give the seams below set it. reaperResourceSeam is REAPER's resource folder and reaperFilesSeam the
	// bridge files to install, for tests; nil means the real ones.
	dawAutoEnabled atomic.Bool
	// solo is what the host knows of the chapter solo it asked the DAW for (bindings_daw_solo.go).
	solo               soloDebt
	reaperResourceSeam func() string
	reaperFilesSeam    fs.FS
	reaperBridgeOnce   sync.Once
	reaperBridge       *reaperBridgeState
	// audacityLocate is DawChoice's seam for daw.LocateAudacityExecutable (bindings_dawchoice.go); nil means the real one.
	audacityLocate func() (path, source string, err error)
	// audacityRunning, audacityLaunch and audacityConfig are the link state's seams (bindings_audacity_link.go, dawlaunch.go): nil
	// means daw.IsRunning, daw.Launch and %APPDATA%\audacity\audacity.cfg.
	audacityRunning func() bool
	audacityLaunch  func(program string, args []string) error
	audacityConfig  func() string
	// audacityPipe makes the Audacity client a project opens; nil means the real scripting pipe. A test gives it a fake pipe.
	audacityPipe func() *audacitybridge.Client
	// dawCatalogDetectors is a seam for tests (dawcatalog.go): nil means dawcatalog.DefaultDetectors(), the real
	// per-entry registry/path lookups. Detection is stateless and not project-scoped, so unlike the swappable
	// services above it needs no lock or snapshot - it is set once (or left nil) and read directly.
	dawCatalogDetectors map[string]dawcatalog.Detector
	confirmUpdate       sync.Once
	// writable* remember whether the install folder can be written to, for a short while (see writable).
	writableMu sync.Mutex
	// +checklocks:writableMu
	writableDir string
	// +checklocks:writableMu
	writableAt time.Time
	// +checklocks:writableMu
	writableOK bool
	// persist reports a file that cannot be read: to the host log and, for the narrator's own data, to the narrator.
	persist *persist.Reporter
	// reads shares one computation between identical read bindings in flight (readflights.go).
	reads readFlights
	// notifySender is a seam for tests: nil means the real Wails notification API. notifyInitOnce guards the lazy
	// start of the notification service SystemNotify makes on the first qualifying send (notifications.go).
	notifySender   notificationSender
	notifyInitOnce sync.Once
}

type workJob struct {
	mu sync.RWMutex
	// id is set when the job is made and never changes, so it is read without mu.
	id string
	// +checklocks:mu
	kind string
	// +checklocks:mu
	phase string
	// +checklocks:mu
	message string
	// +checklocks:mu
	errorText string
	// +checklocks:mu
	percent int
	// +checklocks:mu
	logs []string
	// +checklocks:mu
	started time.Time
	// report writes to the host log; badProgress is set once a malformed progress line was reported, so a stuck line is not repeated.
	report      func(kind, message string)
	badProgress bool
}

type config struct {
	repoRoot      string
	sessionDir    string
	projectFolder string
	projectName   string
	// projectFile is the REAPER-launched rpp's own path (--project-file). It maps
	// back to whichever project's manifest links it (resolveProjectFile),
	// which may not be projectFolder: the launcher only ever sets projectFolder
	// to the rpp's own containing folder, and the two can diverge once
	// the rpp is linked from a project that lives elsewhere.
	projectFile                             string
	daw                                     string
	manuscriptPython                        string
	manuscriptBackend                       string
	comparePython                           string
	compareBackend                          string
	teleprompterPython, teleprompterBackend string
	reaperLauncher                          string
	// reaperStartupHooked is whether REAPER runs the bridge itself when it opens (reaperbridge.go), so a start needs no launcher argument.
	reaperStartupHooked bool
}

// goBackground runs work in its own goroutine and counts it in h.background (waitForBackground). It changes nothing about the work.
func (h *Host) goBackground(work func()) {
	h.background.Add(1)
	go func() {
		defer h.background.Done()
		work()
	}()
}

// waitForBackground returns once every goBackground goroutine started so far has finished. Tests call it before the project folder goes;
// the app never does.
// waitForBackground also closes the retention runner for good, so a test that calls it and then expects a pass will not get one.
func (h *Host) waitForBackground() {
	h.background.Wait()
	h.closeRetention()
}

func NewHost() *Host {
	workingDirectory, _ := os.Getwd()
	repoRoot := layout.FindRoot(workingDirectory)
	logger := hostlog.New(hostlog.DefaultPath(), 0)
	runLog := runlog.New(runlog.DefaultPath(), 0)
	tracer := trace.New(trace.Options{Path: filepath.Join(filepath.Dir(runLog.Path()), "trace.jsonl")})
	// The services are built and given their reporter before the Host exists, so nothing reads a swappable field off a Host here
	// (hostguard_test.go); the reporter reaches the narrator through the host once it does.
	var host *Host
	reporter := &persist.Reporter{Log: func(kind, message string) { _ = logger.Report(kind, message) }, Notify: func(text string) { host.noticeNarrator(text) }}
	store, notes, recent := settings.New(repoRoot, ""), manuscript.New(""), recents.New(recentProjectsPath())
	templates := credits.NewTemplateStore(creditTemplatesPath())
	store.SetPersist(reporter)
	notes.SetPersist(reporter)
	recent.SetPersist(reporter)
	templates.SetPersist(reporter)
	profiles := deliveryprofile.NewStore(deliveryProfilesPath())
	profiles.SetPersist(reporter)
	notes.SetOnJobEnd(func(job manuscript.ImportJob) { host.importJobEnded(job) })
	host = &Host{diagnostic: fmt.Sprintf("go-%d", time.Now().UnixNano()), version: version, config: config{repoRoot: repoRoot}, manuscript: notes, sidecars: process.NewSupervisor(), settings: store, installJobs: map[string]*installJob{}, recents: recent, creditTemplates: templates, deliveryProfiles: profiles, pronunciationOnline: newPronunciationOnline(), log: logger, runLog: runLog, tracer: tracer, launched: time.Now(), persist: reporter, updates: update.NewChecker(version, updateCachePath(), reporter), stager: newUpdateStager(), pendingPath: updatePendingPath()}
	// NARRATION_DEBUG=1 already forced the level in runlog.New; a saved General.debug_logging=true from a previous
	// run turns it on too, so the narrator's last choice survives a restart (SetDebug is a no-op once the
	// environment has forced it).
	if value, _ := store.Effective("General", "debug_logging", "false"); value == "true" {
		runLog.SetDebug(true)
	}
	host.sidecars.SetFallbackRun(runLog.App)
	host.sidecars.SetTracer(tracer)
	host.timeline = newPressTimeline(host)
	return host
}

// noticeNarrator tells the narrator something the app did on their behalf, such as keeping a file it could not read (the
// system:notice event). It is best effort before the window exists, and it never holds h.mu across the emit.
func (h *Host) noticeNarrator(text string) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("system:notice", noticePayload(text))
	}
}

// noticePayload is the system:notice event: the text to show the narrator.
func noticePayload(text string) map[string]any { return map[string]any{"text": text} }

// recentProjectsPath resolves the per-user recent-projects file. Recent
// projects are not project-scoped, so this is constructed exactly once in
// NewHost and never rebuilt by configureLocked. Mirrors the %APPDATA%-with-
// %USERPROFILE%-fallback chain in src/studio/desktop/internal/settings/store.go's
// globalPath(), duplicated inline rather than shared since it is only a few
// lines.
func recentProjectsPath() string {
	if value := os.Getenv("APPDATA"); value != "" {
		return filepath.Join(value, brand.DataFolder, "recent-projects.json")
	}
	if value := os.Getenv("USERPROFILE"); value != "" {
		return filepath.Join(value, "AppData", "Roaming", brand.DataFolder, "recent-projects.json")
	}
	return filepath.Join("AppData", "Roaming", brand.DataFolder, "recent-projects.json")
}

// creditTemplatesPath resolves the per-user credit-templates file, alongside
// recent-projects.json. Like recentProjectsPath, this mirrors settings.Store's own %APPDATA%-
// with-%USERPROFILE%-fallback chain rather than sharing it, since it is only
// a few lines and user-level storage is not project-scoped.
func creditTemplatesPath() string {
	if value := os.Getenv("APPDATA"); value != "" {
		return filepath.Join(value, brand.DataFolder, "credit-templates.json")
	}
	if value := os.Getenv("USERPROFILE"); value != "" {
		return filepath.Join(value, "AppData", "Roaming", brand.DataFolder, "credit-templates.json")
	}
	return filepath.Join("AppData", "Roaming", brand.DataFolder, "credit-templates.json")
}

// ServiceStartup is Wails v3's start hook for the Host service (main.go): it runs once, before the window loads the UI, with a
// context Wails cancels when the application quits. It never fails: a project that cannot be attached is reported to the window.
func (h *Host) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	h.mu.Lock()
	h.ctx, h.cancel = context.WithCancel(ctx)
	next := h.resolveProjectFileLocked(parseConfig(h.config.repoRoot))
	// Captured before configureLocked so the reason text can tell an unsaved rpp from an unlinked one (unresolvedLaunchReason).
	unresolvedReason, unresolvedReaperLaunch := unresolvedLaunchReason(next)
	h.configureLocked(next)
	h.assets = h.buildAssetRegistry()
	runtimeContext, delay := h.ctx, h.updateDelay
	h.mu.Unlock()
	if unresolvedReaperLaunch {
		emitEvent("system:attached", map[string]any{"attached": false, "reason": unresolvedReason})
	}
	if delay == 0 {
		delay = startupUpdateDelay
	}
	go h.transcriptLoop(runtimeContext)
	go h.chapterSyncWatchLoop(runtimeContext)
	go h.backgroundCheckLoop(runtimeContext)
	go h.punchAnchorLoop(runtimeContext)
	masteringport.UseSession(h.masteringSession)
	h.dawAutoEnabled.Store(true)
	go h.autoConnectLoop(runtimeContext)
	go h.startupUpdateCheck(runtimeContext, delay)
	go h.cleanStaleDownloads()
	h.goBackground(h.warmProject) // the read caches, while the window loads (warm.go)
	return nil
}

// cleanStaleDownloads removes the leftovers of a download or repair that was interrupted long ago. It never runs while a download of this
// session could be using them: it only touches folders older than a week (or an hour for the aside copy of a repair).
func (h *Host) cleanStaleDownloads() {
	base, err := assetBaseFor(h.settingsStore())
	if err != nil {
		return
	}
	for _, removed := range cleanAssetCaches(base) {
		_ = h.log.Report("asset_cache_cleaned", removed)
	}
	for _, removed := range assetmove.SweepStale(base) {
		_ = h.log.Report("asset_cache_cleaned", filepath.Join(base, removed))
	}
}

// configureLocked rebuilds project-scoped services from launcher arguments.
// Its caller holds h.mu and has already established that no active work can
// be displaced. Release resources are materialized only when the launcher did
// not explicitly name development sidecars.
func (h *Host) configureLocked(next config) {
	next.repoRoot = layout.FindRoot(next.repoRoot)
	if h.config.projectFolder != next.projectFolder {
		sharedPeaksFlights.leave(h.config.projectFolder) // no read writes back into the folder switched away from
	}
	h.config = next
	h.logConfigure()
	h.settings = settings.New(h.config.repoRoot, h.config.projectFolder)
	h.settings.SetPersist(h.persist)
	h.resolveDeveloperSidecars()
	packagedRoot := ""
	if h.config.manuscriptPython == "" || h.config.comparePython == "" || h.config.teleprompterPython == "" {
		packagedRoot = h.packagedResources()
	}
	if h.config.manuscriptPython == "" {
		h.config.manuscriptPython = sidecarPath(packagedRoot, "manuscript-guide")
	}
	if h.config.comparePython == "" {
		h.config.comparePython = sidecarPath(packagedRoot, "transcript-compare")
	}
	if h.config.teleprompterPython == "" {
		h.config.teleprompterPython = sidecarPath(packagedRoot, "manuscript-teleprompter")
	}
	if packagedRoot != "" {
		cache, _ := os.UserCacheDir()
		h.config.reaperLauncher = filepath.Join(stableLauncherDir(cache), brand.ReaperLauncher)
	} else {
		h.config.reaperLauncher = layout.Path(h.config.repoRoot, layout.LauncherFile)
		// A checkout's launcher would otherwise run whatever build sits in build/bin; point it at the program that is running.
		_ = writeCheckoutLauncherPointer(h.config.reaperLauncher, executablePath())
	}
	h.manuscript = manuscript.New(h.config.projectFolder)
	h.manuscript.SetPersist(h.persist)
	// The service is rebuilt per project, so its import-end callback must be too: without it an attached project's
	// imports never report job:ended and never reach chapter sync (chaptersync.go).
	h.manuscript.SetOnJobEnd(h.importJobEnded)
	h.findings = findings.NewStore(h.config.projectFolder)
	h.findings.SetPersist(h.persist)
	h.settings.SetProject(h.config.projectFolder)
	h.guide = guide.New(h.config.projectFolder, h.config.manuscriptPython, h.config.manuscriptBackend, h.settings, h.sidecars)
	h.guide.SetPersist(h.persist)
	h.guide.SetFindings(h.findings)
	// Asked when a lookup starts, not now: h.mu is held here, and an install made after the project opens counts.
	h.guide.SetWiktextractIndex(h.wiktextractIndexPath)
	// Asked at each run, so the narrator's setting as it stands then decides whether a model is asked at all.
	h.guide.SetSpeakerFallbackProvider(speakerFallbackProvider(h.settings, h.speakerModel))
	// A narrator name an older version kept with the credits moves to the Narrator name setting (narrator_migrate.go).
	migrateNarratorNameOnOpen(h.config.projectFolder, h.settings, h.persist, h.log)
	// An older project's Script page words move to their Story Bible names before anything reads either file (scriptwords_migrate.go).
	migrateScriptWordsOnOpen(h.config.projectFolder, h.manuscript, h.guide, h.persist, h.log)
	// The session directory is REAPER's file bridge (the launcher script makes it). An Audacity launch never opens it,
	// even when one is passed, so nothing on that launch writes REAPER bridge commands.
	// The project's DAW (projectdaw.go): the launch's --daw, else the project's own choice or what its folder holds.
	projectKind := h.projectDaw(hostServices{config: h.config, settings: h.settings}).kind
	var client *bridge.Client
	var bridgeErr error
	attempted := h.config.sessionDir != "" && projectKind != dawport.KindAudacity
	if attempted {
		client, bridgeErr = bridge.New(h.config.sessionDir)
		if client != nil {
			client.SetLog(func(kind, message string) {
				_ = h.log.Report(kind, message)
				h.traceBridgeLog(kind)
			})
			client.SlowFromEnv(os.Getenv(bridge.SlowLinkEnv), update.IsDevelopment(h.version))
		}
	}
	h.tracer.SetProjectRoot(h.config.projectFolder)
	h.traceDawBridge(projectKind, h.config.sessionDir, attempted, client != nil, bridgeErr)
	// Reachability subscribes to the same client transcript.New below also subscribes: both are independent
	// consumers of bridge.Client's fan-out (events.go), so neither steals the other's events.
	h.reachability = daw.NewReachability(client)
	h.boothVoices = newBoothVoiceChoices()
	h.tracksCache = newLiveTracksCache()
	if h.bridge != nil {
		// A replaced client's held commands (a slowed development run) must not land among the new client's.
		h.bridge.DropHeld()
	}
	h.bridge = client
	// The project's Audacity connection (audacityconn.go) is made before the services that take its roles; a project that records with
	// anything else has none. The previous project's is closed, which drops its pipe.
	if h.audacity != nil {
		h.audacity.close()
	}
	h.backupKeeper, h.audacity = nil, nil
	if h.config.projectFolder != "" && projectKind.HasScriptingPipe() {
		h.audacity = h.openAudacityConn(h.config.projectFolder, h.settings)
		h.backupKeeper = h.audacity.backups
	}
	// The review workflow's session follows the project's DAW: REAPER's bridge (or none), or for an Audacity project the Audacity
	// adapter's review role, which exports the selected audio track and answers in the same events (internal/dawport/audacity/review.go).
	// The comparison's results and progress files go under the project for Audacity, which has no REAPER session folder.
	review := reaper.ReviewFor(client)
	sessionDir := h.config.sessionDir
	if h.audacity != nil {
		review = h.gatedAudacityReview(h.audacity)
		sessionDir = audacity.SessionFolder(h.config.projectFolder)
		_ = os.MkdirAll(sessionDir, 0o755)
	}
	h.transcript = transcript.NewWithReview(transcript.Config{Project: h.config.projectFolder, SessionDir: sessionDir, Python: h.config.comparePython, Backend: h.config.compareBackend}, review, h.settings, h.sidecars, h.emitTranscript)
	h.transcript.SetPersist(h.persist)
	h.transcript.SetFindings(h.findings, transcriptManuscript(h.manuscript))
	projectFolder, settingsStore, coverageReporter := h.config.projectFolder, h.settings, h.persist
	h.ledger = evidence.NewLedgerStore(h.config.projectFolder)
	h.ledger.Reporter = h.persist
	h.coverage = coverage.New(coverage.Config{
		Project: h.config.projectFolder, Python: h.config.comparePython, Backend: h.config.compareBackend, Ledger: h.ledger,
		ProjectFile: func() (string, error) { return selectedProjectFile(projectFolder, settingsStore) },
		TakeRunning: h.takeRuns,
		ChapterAudio: func(project tracks.Project) tracks.Project {
			return chapterAudio(coverageReporter, projectFolder, project)
		},
		LoadManuscript: h.manuscript.Load,
		// A credits row's check measures the same first-of-kind template
		// render the Home row and the teleprompter show (h.creditsScript), never manuscript
		// paragraphs.
		LoadCredits: func(kind string) (string, string, error) {
			script, err := h.creditsScriptOf(projectFolder, settingsStore, kind)
			if err != nil {
				return "", "", err
			}
			return script.Title, script.Text, nil
		},
		Reporter: h.persist,
		// Reads the saved .rpp through the DAW port's offline role instead of tracks.Parse directly.
		ProjectReader: projectFileReader{},
		Align:         h.coverageAligner,
		Machine:       coverageMachine,
	}, h.coverageLauncherLocked(), h.emitCoverage)
	// A chapter's recordedFraction is the measured share of its words from a current, complete check, and absent otherwise;
	// reading it never starts a check.
	h.manuscript.SetRecordedFractions(coverageRecordedFractions(h.coverage, settingsStore))
	// A chapter's recordedSeconds is its one confirmed track's recorded length in the saved .rpp, and a reason otherwise;
	// never an estimate.
	h.manuscript.SetRecordedLengths(recordedLengths(projectFolder, settingsStore, h.manuscript, h.persist))
	// The opening and closing credits are chapters of the list too, opening first and closing last (internal/manuscript/credits.go).
	h.manuscript.SetCredits(func() []manuscript.CreditsChapter { return h.creditsChaptersOf(projectFolder, settingsStore) })
	h.manuscript.SetCreditsStatusWriter(func(kind, status string) error { _, err := h.setCreditsStatus(kind, status); return err })
	// A chapter's recordedThrough is how far it is recorded, from its current Proof result, the Booth's takes and that length.
	h.manuscript.SetRecordedThrough(recordedThroughs(projectFolder, h.coverage, settingsStore, h.manuscript))
	h.editing = editing.New(editing.Config{
		Findings:    h.findings,
		Project:     h.config.projectFolder,
		ProjectFile: func() (string, error) { return selectedProjectFile(projectFolder, settingsStore) },
		Policy:      func() editing.Policy { return editingPolicy(settingsStore) },
		Reporter:    h.persist,
		Ledger:      h.ledger,
		// Reads the saved .rpp through the DAW port's offline role instead of tracks.Parse directly.
		ProjectReader: projectFileReader{},
		// The render association the proofing stage already owns, reused as-is,
		// plus this package's own per-chapter source choice.
		Renders: proofing.NewRenderStore(h.config.projectFolder),
		Choices: editing.NewChoiceStore(h.config.projectFolder),
	}, nil)
	h.character = character.New(character.Config{
		Reporter:    h.persist,
		Project:     h.config.projectFolder,
		ProjectFile: func() (string, error) { return selectedProjectFile(projectFolder, settingsStore) },
		// Reads the saved .rpp through the DAW port's offline role instead of tracks.Parse directly.
		ProjectReader: projectFileReader{},
	})
	// Every finished comparison is recorded for the proofing pickups signal.
	h.transcript.SetRunRecorder(comparisonRecorder(h.config.projectFolder, h.ledger, h.manuscript, settingsStore, h.persist))
	h.startRetentionLocked(h.coverage, h.ledger)
	// The proofing delivery checks judge the chapter's render against the project's delivery profile as it is when the
	// stages are evaluated (h.proofingProfile reads it then, never under this lock).
	h.stages = stagesService(h.config.projectFolder, h.manuscript, h.coverage, h.editing, settingsStore, h.coverageUnavailable(h.config.comparePython, settingsStore), h.persist,
		proofingProvider(h.findings, proofingSources{project: h.config.projectFolder, profile: h.proofingProfile, lengthTolerance: renderLengthTolerance(settingsStore)}))
	h.production = nil
	if h.config.projectFolder != "" {
		h.production = production.New(production.Config{Project: h.config.projectFolder, Reporter: h.persist, Recorded: productionRecorded(h.manuscript)})
	}
	// The action commands (internal/bridge/actions.go) are one more consumer of the same client. Whether each may be sent
	// is the DAW port resolver's answer, asked before anything is written: what REAPER declares, with no setting in the
	// way. This resolver is over REAPER's declaration alone; the one below, over p5aAdapter, serves the
	// consumers that take their roles from the adapter.
	dawResolver := dawport.NewResolver(dawport.ResolverConfig{Adapter: reaper.Declaration()})
	h.actions = bridge.NewActions(client, reaper.Gate(dawResolver.Allowed))
	h.actions.SetObserver(h.recordBridgeTiming)
	// The retake-lane, project-state and take-creation roles below come from a live REAPER adapter over the same
	// client, gated by the same resolver.Allowed as h.actions: a nil client (no session) or a
	// capability the adapter does not declare leaves the role nil, which each service already treats as "no bridge".
	// This adapter is its own, over the same client, rather than one shared with p5aAdapter below (bindings_daw.go's
	// dawResolverFor makes the same tradeoff for DawCapabilities).
	var retakePicker dawport.RetakeLanePicker
	var projectStateReader dawport.ProjectStateReader
	var restAdapter dawport.Adapter
	if dawAdapter, err := reaper.New(client, dawResolver.Allowed); err == nil {
		restAdapter = dawAdapter
		retakePicker, _ = dawAdapter.Role(dawport.CapRetakeLanes).(dawport.RetakeLanePicker)
		projectStateReader, _ = dawAdapter.Role(dawport.CapProjectState).(dawport.ProjectStateReader)
		h.takeSelector, _ = dawAdapter.Role(dawport.CapTakes).(dawport.TakeSelector)
		h.puncher, _ = dawAdapter.Role(dawport.CapPunch).(dawport.Puncher)
		h.rangeCutter, _ = dawAdapter.Role(dawport.CapCutRange).(dawport.RangeCutter)
		h.rangeFX, _ = dawAdapter.Role(dawport.CapFXRange).(dawport.RangeFXApplier)
		h.takeStacker, _ = dawAdapter.Role(dawport.CapStackTakes).(dawport.TakeStacker)
		h.filePreviewer, _ = dawAdapter.Role(dawport.CapFilePreview).(dawport.FilePreviewer)
		if h.filePreviewer != nil {
			h.filePreviewer.OnPreview(h.emitDawPreview)
		}
		h.fileRevealer, _ = dawAdapter.Role(dawport.CapFileReveal).(dawport.FileRevealer)
		h.rangeGain, _ = dawAdapter.Role(dawport.CapRangeGain).(dawport.RangeGainReducer)
		h.clickRepairer, _ = dawAdapter.Role(dawport.CapClickRepair).(dawport.ClickRepairer)
		h.lastActionUndoer, _ = dawAdapter.Role(dawport.CapUndoLast).(dawport.LastActionUndoer)
		h.projectSaver, _ = dawAdapter.Role(dawport.CapSaveProject).(dawport.ProjectSaver)
		h.projectOpener, _ = dawAdapter.Role(dawport.CapOpenProject).(dawport.ProjectOpener)
		h.monitorLeveler, _ = dawAdapter.Role(dawport.CapMonitorLevel).(dawport.MonitorLeveler)
		h.prerollReader, _ = dawAdapter.Role(dawport.CapPunchPreroll).(dawport.PrerollReader)
		h.meterReader, _ = dawAdapter.Role(dawport.CapDawMeters).(dawport.MeterReader)
		h.rangeReplacer, _ = dawAdapter.Role(dawport.CapReplaceRange).(dawport.RangeReplacer)
		h.placeFollower, _ = dawAdapter.Role(dawport.CapFollowPosition).(dawport.PlaceFollower)
		h.transportSyncer, _ = dawAdapter.Role(dawport.CapTransportSync).(dawport.TransportSyncer)
		if h.transportSyncer != nil {
			h.transportSyncer.OnPosition(h.emitDawPosition)
		}
	} else {
		h.takeSelector, h.puncher, h.rangeCutter, h.rangeFX, h.takeStacker = nil, nil, nil, nil, nil
		h.filePreviewer, h.fileRevealer, h.rangeGain, h.clickRepairer, h.lastActionUndoer = nil, nil, nil, nil, nil
		h.projectOpener = nil
		h.projectSaver = nil
		h.monitorLeveler, h.placeFollower, h.transportSyncer, h.prerollReader, h.meterReader, h.rangeReplacer = nil, nil, nil, nil, nil, nil
		// An Audacity project's place and track-selection roles are the Audacity adapter's, over the project's one pipe client.
		if h.audacity != nil {
			h.placeFollower, _ = h.audacity.adapter.Role(dawport.CapFollowPosition).(dawport.PlaceFollower)
		}
	}
	// Only an Audacity project has a backups role: REAPER and the built-in recorder declare backups not yet
	// available or unsupported, and the table lives in the project folder. The connection was made above.
	if h.audacity != nil {
		// The prune runs after the lock is released, over a snapshot taken here: services() cannot be called under h.mu.
		snapshot := hostServices{config: h.config, settings: h.settings, bridge: h.bridge, reachability: h.reachability, backupKeeper: h.backupKeeper, audacity: h.audacity}
		h.goBackground(func() { h.pruneBackupsOnOpen(snapshot, h.backupKeeper) })
	}
	// The Review page's Go to, Loop and Stop (bindings_navigation.go), the read-aloud and
	// teleprompter track-state reads and the chapter-regions create step (readaloudreaper.go, teleprompterinput.go,
	// chapterregions.go) now take their roles from h.dawPortResolver instead of holding the bridge navigator or h.actions
	// directly. p5aAdapter wraps the same navigator and h.actions this project already
	// built, rather than a second dawport/reaper.Adapter over the client: two *bridge.Actions on one client would race
	// each other's run IDs (bridge/actions.go). A standalone or Audacity launch (client nil, exactly when the bridge
	// client above was never built) has no adapter, which the resolver reports as every capability unsupported.
	var dawPortAdapter dawport.Adapter
	if client != nil {
		dawPortAdapter = p5aAdapter{navigator: bridge.NewNavigator(client), actions: h.actions, puncher: h.puncher, rest: restAdapter}
	}
	// reach is this project's reachability tracker, captured here rather than read as h.reachability from inside the
	// closure below: the closure outlives configureLocked's lock and a later project switch reassigns h.reachability,
	// so reading the field itself from the closure would race that reassignment.
	reach := h.reachability
	runtime := func() dawport.Runtime { return dawport.Runtime{Bridge: client != nil, Reachable: reach.Reachable()} }
	// An Audacity project's consumers take the Audacity adapter's own roles over its one pipe client, and its runtime is that pipe's.
	if conn := h.audacity; conn != nil {
		dawPortAdapter, runtime = conn.adapter, conn.runtime
	}
	h.dawPortResolver = dawport.NewResolver(dawport.ResolverConfig{Adapter: dawPortAdapter, Runtime: runtime})
	h.navigation = newFindingNavigation(h.dawPortResolver, client == nil && h.audacity == nil, h.audacity != nil)
	// The pickup, line-identity, render-config and cleanup-tool services take the DAW port's roles instead of the
	// raw bridge client: each depends on dawport.PickupList, LineStamper,
	// RenderConfigurer or CleanupLauncher, never a concrete adapter, so a second engine can serve them unchanged.
	// reaper.New wraps the same client the actions gate above already shares (dawport.Adapter.Role never opens a
	// new one), so this adds no new consumer of the session's bridge; a nil client (a standalone or Audacity
	// launch) leaves every role nil, which each service already treats as "the REAPER bridge is unavailable".
	// Level matching takes its GainAdjuster role the same way, so internal/cleanuptools can call it once a
	// narrator-facing trigger exists.
	var pickupsRole dawport.PickupList
	var lineStamperRole dawport.LineStamper
	var renderConfigurerRole dawport.RenderConfigurer
	var cleanupLauncherRole dawport.CleanupLauncher
	var gainAdjusterRole dawport.GainAdjuster
	if reaperAdapter, err := reaper.New(client, nil); err == nil {
		pickupsRole, _ = reaperAdapter.Role(dawport.CapPickups).(dawport.PickupList)
		lineStamperRole, _ = reaperAdapter.Role(dawport.CapLineIdentity).(dawport.LineStamper)
		renderConfigurerRole, _ = reaperAdapter.Role(dawport.CapRenderConfig).(dawport.RenderConfigurer)
		cleanupLauncherRole, _ = reaperAdapter.Role(dawport.CapCleanupTools).(dawport.CleanupLauncher)
		gainAdjusterRole, _ = reaperAdapter.Role(dawport.CapItemGain).(dawport.GainAdjuster)
	}
	// The line-identity service is the second consumer of the same bridge client (bridge.Client fans events
	// out by tag and run), so pollTranscript's Drain call already pumps its events too. The UI
	// triggers it, so it emits h.emitLineIdentity the way
	// h.transcript emits h.emitTranscript.
	h.lineIdentity = lineidentity.New(lineidentity.Config{Project: h.config.projectFolder, SessionDir: h.config.sessionDir}, lineStamperRole, h.manuscript, h.emitLineIdentity)
	// The pickup-list service is the bridge's third real
	// consumer: pollTranscript's Drain call already pumps its events too, the same way it does for line
	// identity above.
	pickupsDir, pickupsDAW := h.config.sessionDir, ""
	if h.audacity != nil {
		// An Audacity project's pickups are labels, kept through the Audacity adapter's role; the files they trade go under the project.
		pickupsRole, pickupsDir, pickupsDAW = h.gatedAudacityPickups(h.audacity), audacity.SessionFolder(h.config.projectFolder), projectKind.String()
	}
	h.pickups = pickups.New(pickups.Config{SessionDir: pickupsDir, DAW: pickupsDAW}, pickupsRole, h.emitPickups)
	// The render-config service is the bridge's fourth real
	// consumer: pollTranscript's Drain call already pumps its events too, the same way it does for line identity
	// and pickups above.
	h.renderConfig = renderconfig.New(renderconfig.Config{SessionDir: h.config.sessionDir}, renderConfigurerRole, h.emitRenderConfig)
	// The cleanup-launcher service is one more consumer of
	// the same bridge client: pollTranscript's Drain call pumps its events too. It only ever sends an allow-listed
	// tool key, and the dialog it opens in REAPER is the narrator's to drive.
	h.cleanupTools = cleanuptools.New(cleanuptools.Config{SessionDir: h.config.sessionDir}, cleanupLauncherRole, gainAdjusterRole, h.emitCleanupTools)
	// The retake-lane service is one more consumer of the
	// same bridge client, over its retake_lanes role. It only ever asks REAPER to make one listed
	// retake's lane the only one playing.
	h.retakeLanes = retakelanes.New(retakelanes.Config{SessionDir: h.config.sessionDir}, retakePicker, nil)
	// The project-state service (the change-driven re-compare indicator) is the bridge's fifth real
	// consumer, over its project_state role: pollTranscript's Drain call already pumps its events
	// too, the same way it does above. It is a Could-tier, on-demand check (Check/ProjectStateCheck), not a poll of
	// its own.
	h.projectState = projectstate.New(projectstate.Config{SessionDir: h.config.sessionDir}, projectStateReader, h.emitProjectState)
	teleprompterDir := h.config.sessionDir
	if teleprompterDir == "" {
		teleprompterDir = filepath.Join(os.TempDir(), brand.DataFolder)
	}
	// NARRATION_TELEPROMPTER_EVAL=1 is the teleprompter evaluation aid:
	// a developer/evaluation-only opt-in, same pattern as NARRATION_DEBUG (runlog), never a Settings toggle.
	h.teleprompter = teleprompter.New(teleprompter.Config{Project: h.config.projectFolder, SessionDir: teleprompterDir, Python: h.config.teleprompterPython, Backend: h.config.teleprompterBackend, Platform: h.platform, EvalTiming: os.Getenv("NARRATION_TELEPROMPTER_EVAL") == "1", EvalExtraArgs: evalExtraArgs}, h.sidecars, h.emitTeleprompterEvent, h.emitTeleprompterState)
	h.teleprompter.SetLog(func(kind, message string) { _ = h.log.Report(kind, message) })
	h.teleprompter.SetStepHook(h.timeline.Mark)
	// Every capture of a microphone measures its room tone, kept per microphone for the Booth to show (#2251 item 10).
	h.teleprompter.SetRoomTone(roomtone.NewMeter(roomtone.Open(roomTonePath(), h.persist)))
	h.teleprompter.SetTrace(func(event string, attrs ...any) {
		h.runLog.App().Event(slog.LevelInfo, event, "what the microphone delivered", attrs...)
	})
	// The built-in recorder runs the same sidecar with --record over the capture
	// port's wasapi row. An attach waits while a take records (idleLocked), so the old one can only be metering: it is stopped.
	if h.recorder != nil {
		h.recorder.StopMeter()
	}
	h.recorder = h.newRecorderLocked(teleprompterDir)
}

// packagedResources materializes the embedded release resources under the per-user cache so Python/ONNX dynamic libraries can use
// ordinary filesystem paths. Developer launches pass explicit paths and never use this route. It answers the folder, or "" when they
// could not be unpacked.
func (h *Host) packagedResources() string {
	cache, err := os.UserCacheDir()
	if err != nil {
		return ""
	}
	root, err := packagedResourcesIn(resources, cache, executablePath(), func(kind, message string) { _ = h.log.Report(kind, message) })
	if err != nil {
		return ""
	}
	return root
}

// packagedResourcesIn is what a launch does with the embedded resources: name their folder by the remembered key of this executable
// (memoizedResourceKey) and unpack them when that folder is not complete.
func packagedResourcesIn(source fs.FS, userCache, executable string, report func(kind, message string)) (string, error) {
	key, err := memoizedResourceKey(source, userCache, executable, report)
	if err != nil {
		return "", err
	}
	return materializeResourcesAs(key, source, userCache, executable)
}

// materializeResources unpacks the resources embedded in source into <userCache>/<data>/runtime/<key> and returns that folder.
// The folder is content-addressed and is only written when it is missing or incomplete, so it is safe to call at every start. The
// packaged smoke test (smoke.go) calls it with the embedded resources of the real executable.
func materializeResources(source fs.FS, userCache, executable string) (string, error) {
	key, err := resourceKeyFor(source)
	if err != nil {
		return "", err
	}
	return materializeResourcesAs(key, source, userCache, executable)
}

// materializeResourcesAs is materializeResources for a caller that already has source's content key (memoizedResourceKey).
func materializeResourcesAs(key string, source fs.FS, userCache, executable string) (string, error) {
	target := filepath.Join(userCache, brand.DataFolder, "runtime", key)
	if _, err := os.Stat(filepath.Join(target, ".complete")); err == nil {
		// The payload may be unchanged while the app executable moves (for
		// example after a user relocates a portable install). Refresh this
		// tiny launcher pointer on every startup.
		_ = writeReaperLauncherPath(target, executable)
		_ = syncStableLauncher(source, stableLauncherDir(userCache), executable)
		return target, nil
	}
	staging := target + ".staging"
	if err := os.RemoveAll(staging); err != nil {
		return "", err
	}
	if err := fs.WalkDir(source, resourcesRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relative, err := filepath.Rel(resourcesRoot, path)
		if err != nil || relative == "." {
			return nil
		}
		destination := filepath.Join(staging, relative)
		if entry.IsDir() {
			return os.MkdirAll(destination, 0o755)
		}
		bytes, err := fs.ReadFile(source, path)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
			return err
		}
		// 0o700: the extracted sidecar executables need their owner execute bit outside Windows.
		return os.WriteFile(destination, bytes, 0o700) //nolint:gosec // G306: executable resources
	}); err != nil {
		_ = os.RemoveAll(staging)
		return "", err
	}
	if err := os.WriteFile(filepath.Join(staging, ".complete"), []byte(key+"\n"), 0o600); err != nil {
		_ = os.RemoveAll(staging)
		return "", err
	}
	if err := os.RemoveAll(target); err != nil {
		_ = os.RemoveAll(staging)
		return "", err
	}
	if err := persist.Rename(staging, target); err != nil {
		return "", err
	}
	// The REAPER scripts are materialized beside the immutable sidecars and in the stable launcher folder, each with the app's
	// path the launcher reads. The copy REAPER runs is the one reaperbridge.go installs into REAPER's own Scripts folder.
	_ = writeReaperLauncherPath(target, executable)
	_ = syncStableLauncher(source, stableLauncherDir(userCache), executable)
	return target, nil
}

// stableLauncherDir is the one folder REAPER's launcher runs from, whatever version is installed: the content-addressed runtime
// folder changes with every update, and a launcher path that moves meant re-adding the REAPER action after each one.
func stableLauncherDir(userCache string) string {
	return filepath.Join(userCache, brand.DataFolder, "reaper")
}

// syncStableLauncher updates the embedded REAPER scripts in place under dir and points the launcher at executable. A file is
// rewritten only when its content differs, through a temporary file, so REAPER never reads a half-written script.
func syncStableLauncher(source fs.FS, dir, executable string) error {
	root := resourcesRoot + "/reaper"
	err := fs.WalkDir(source, root, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relative, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		destination := filepath.Join(dir, relative)
		if entry.IsDir() {
			return os.MkdirAll(destination, 0o755)
		}
		bytes, err := fs.ReadFile(source, path)
		if err != nil {
			return err
		}
		return writeIfChanged(destination, bytes)
	})
	if err != nil {
		return err
	}
	if executable == "" {
		return nil
	}
	return writeIfChanged(filepath.Join(dir, brand.Executable+"-app-path.txt"), []byte(executable+"\n"))
}

func writeIfChanged(target string, content []byte) error {
	if existing, err := os.ReadFile(target); err == nil && bytes.Equal(existing, content) {
		return nil
	}
	temporary := target + ".tmp"
	if err := os.WriteFile(temporary, content, 0o600); err != nil {
		return err
	}
	return persist.Rename(temporary, target)
}

func executablePath() string {
	executable, err := os.Executable()
	if err != nil {
		return ""
	}
	return executable
}

// writeCheckoutLauncherPointer writes the running program's path beside a checkout's launcher script, the file the launcher reads
// first (the launcher script), so the REAPER action starts this program, which the single-instance check then forwards to.
func writeCheckoutLauncherPointer(launcher, executable string) error {
	if launcher == "" || executable == "" {
		return nil
	}
	target := filepath.Join(filepath.Dir(launcher), brand.Executable+"-app-path.txt")
	temporary := target + ".tmp"
	if err := os.WriteFile(temporary, []byte(executable+"\n"), 0o600); err != nil {
		return err
	}
	return persist.Rename(temporary, target)
}

func writeReaperLauncherPath(root, executable string) error {
	if executable == "" {
		return nil
	}
	directory := filepath.Join(root, "reaper")
	if err := os.MkdirAll(directory, 0o755); err != nil {
		return err
	}
	target := filepath.Join(directory, brand.Executable+"-app-path.txt")
	temporary := target + ".tmp"
	if err := os.WriteFile(temporary, []byte(executable+"\n"), 0o600); err != nil {
		return err
	}
	return persist.Rename(temporary, target)
}

// resourceKeyFor changes whenever any embedded release resource changes. Keeping
// the cache content-addressed means an installed app update never starts an
// obsolete Python sidecar or REAPER action from a previous build.
func resourceKeyFor(source fs.FS) (string, error) {
	hash := sha256.New()
	err := fs.WalkDir(source, resourcesRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		bytes, err := fs.ReadFile(source, path)
		if err != nil {
			return err
		}
		_, _ = hash.Write([]byte(path))
		_, _ = hash.Write([]byte{0})
		_, _ = hash.Write(bytes)
		return nil
	})
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("v1-%x", hash.Sum(nil)[:12]), nil
}

func sidecarPath(root, name string) string {
	if root == "" {
		return ""
	}
	executable := name
	if os.PathSeparator == '\\' {
		executable += ".exe"
	}
	candidate := filepath.Join(root, "runtime", name, executable)
	if _, err := os.Stat(candidate); err != nil {
		return ""
	}
	return candidate
}

// coverageLauncherLocked starts a recording check's sidecar under the host's supervisor unless a test set a launcher.
func (h *Host) coverageLauncherLocked() coverage.Launcher {
	if h.coverageLauncher != nil {
		return h.coverageLauncher
	}
	return coverage.SupervisorLauncher(h.sidecars)
}

func (h *Host) emitTranscript(state map[string]any) {
	// A run that just ended is reported once, as a job end, before the state event that carries its results (jobs.go).
	if event, ended := h.transcriptRuns.observe(h.runLog, state); ended {
		h.publishJobEnded(event)
	}
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("transcript:state", state)
	}
}

// emitTeleprompterEvent relays one sidecar event (script, partial, word,
// position, segment_end) to the frontend exactly as the sidecar printed it.
func (h *Host) emitTeleprompterEvent(event json.RawMessage) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("teleprompter:event", event)
	}
}

func (h *Host) emitTeleprompterState(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("teleprompter:state", state)
	}
}

// emitLineIdentity relays a lineidentity.Service snapshot to the frontend (the "Link chapters" flow and
// its stale/conflict/drift states), the same simple relay emitTeleprompterState uses: line identity is a narrator-
// triggered stamp or read, not a long background job, so it needs no job:ended tracking of its own.
func (h *Host) emitLineIdentity(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("lineidentity:state", state)
	}
}

// emitPickups relays a pickups.Service snapshot to the frontend (the pickup list view): a narrator-
// triggered import, export, jump, resolve or count, the same simple relay emitLineIdentity uses.
func (h *Host) emitPickups(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("pickups:state", state)
	}
}

// emitRenderConfig relays a renderconfig.Service snapshot to the frontend (the "Prepare chapter render"
// action), the same simple relay emitPickups uses.
func (h *Host) emitRenderConfig(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("renderconfig:state", state)
	}
}

// emitCleanupTools relays a cleanuptools.Service snapshot to the frontend (the cleanup launchers), the same
// simple relay emitRenderConfig uses.
func (h *Host) emitCleanupTools(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("cleanuptools:state", state)
	}
}

// emitProjectState relays a projectstate.Service snapshot to the frontend (the live "project changed
// since this check" hint), the same simple relay emitRenderConfig uses. The UI's subscribeProjectState reads it and
// compares the count with the comparison's baseline (TranscriptState.projectChangeCount).
func (h *Host) emitProjectState(state map[string]any) {
	h.mu.RLock()
	ctx := h.ctx
	h.mu.RUnlock()
	if ctx != nil {
		emitEvent("projectstate:state", state)
	}
}

func (h *Host) transcriptLoop(ctx context.Context) {
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			h.pollTranscript()
		}
	}
}

// pollTranscript is one tick of transcriptLoop: drain and poll the current
// project's transcript service, if it has one, and check whether the DAW
// capabilities payload or the transport changed (bindings_daw.go's pollDawCapabilities,
// bindings_daw_transport.go's pollDawTransport), and feed the unsaved-edits baseline
// (bindings_daw_projectstate.go's observeDawProjectState): this is the tick that notices a
// heartbeat's reachability or transport change, or a project switch,
// since neither has a callback of its own to emit from directly.
func (h *Host) pollTranscript() {
	if service := h.services().transcript; service != nil {
		h.traceDrain(service.Drain())
		service.Poll()
	}
	h.pollDawCapabilities()
	h.pollDawTransport()
	h.observeDawProjectState()
	h.pollDawProjectEdited()
	h.pollDawTracksChanged()
	h.pollAudacityLink()
}

// ServiceShutdown is Wails v3's stop hook for the Host service: the window is closing or the app was asked to quit.
func (h *Host) ServiceShutdown() error {
	defer h.stopTrace()
	// Stop a live session first, without holding h.mu: the service reports its
	// phase changes through emitTeleprompterState, which takes h.mu.RLock.
	if live := h.services().teleprompter; live != nil {
		stopContext, cancelStop := context.WithTimeout(context.Background(), 12*time.Second)
		_ = live.Close(stopContext)
		cancelStop()
	}
	// A built-in recorder take is finished (its partial file linked to its take name) before the sidecars are closed.
	if recorder := h.services().recorder; recorder != nil {
		stopContext, cancelStop := context.WithTimeout(context.Background(), 12*time.Second)
		_ = recorder.Close(stopContext)
		cancelStop()
	}
	// A REAPER recording this app started is stopped before the app quits (threat-model row 5k): otherwise REAPER
	// keeps recording with nothing left open to stop it.
	h.stopReadAloudRecordingOnShutdown()
	// The input monitoring the Booth turned on is put back, so a closed app leaves the narrator's DAW as it found it (#3428).
	h.releaseBoothMonitorOnShutdown()
	// The chapter soloed in the DAW for the Booth is put back (bindings_daw_solo.go); a DAW that cannot be reached has the ledger.
	h.restoreSoloOnShutdown()
	// A retention pass is stopped and joined before the app exits (retention_host.go).
	h.closeRetention()
	// The take is over, so the computer may sleep again: the request is given back before the loops stop.
	h.stopKeepingAwake()
	// A recording check in progress is asked to stop through its .cancel file; closing the supervisor below kills it if it does not,
	// and the words files it finished are already on disk.
	if check := h.services().coverage; check != nil {
		check.Cancel()
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.cancel != nil {
		h.cancel()
	}
	if h.sidecars != nil {
		_ = h.sidecars.Close()
	}
	return nil
}

// attachBusyReason is what the UI is told when an attach is refused because
// in-flight work would be displaced.
const attachBusyReason = "The app is busy, so the current project was left unchanged."

// canAttach reports, under a read lock, whether a project switch would be
// accepted right now. It is only a pre-check: attachProjectLocked asks again
// under the write lock.
func (h *Host) canAttach() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.canAttachLocked()
}

// attachProjectLocked applies next onto the running host, subject to the same
// in-flight-work guard shared by the REAPER second-instance attach path and
// the picker-driven UI bindings. The caller holds h.mu and builds next itself
// (e.g. from a fresh argv parse, or from h.config with only folder/name/daw
// overridden) so each caller controls exactly which fields carry over.
func (h *Host) attachProjectLocked(next config) (bool, string) {
	if next.projectFolder == "" {
		return false, "No project folder was provided."
	}
	if !h.canAttachLocked() {
		return false, attachBusyReason
	}
	h.configureLocked(next)
	return true, ""
}

func (h *Host) onSecondInstance(instance application.SecondInstanceData) {
	h.mu.Lock()
	ctx := h.ctx
	attached, reason := false, ""
	if hasArgument(instance.Args, "--project-folder") {
		next := h.resolveProjectFileLocked(parseConfigArgs(h.config.repoRoot, instance.Args))
		if next.projectFolder == "" {
			reason = startupProjectFileReason(next.projectFile)
		} else {
			attached, reason = h.attachProjectLocked(next)
		}
	}
	h.mu.Unlock()
	h.runLog.App().Event(slog.LevelInfo, "app.second_instance", "a second launch handed this app its arguments",
		"attached", attached, "reason", reason, "project_given", hasArgument(instance.Args, "--project-folder"), "bridge_given", hasArgument(instance.Args, "--session-dir"))
	if ctx != nil {
		bringWindowForward()
		if attached {
			h.goBackground(func() { h.chapterSyncTrigger(syncTriggerAttach) }) // chapter sync's attach path (chaptersync.go)
			h.goBackground(h.warmProject)                                      // the new project's read caches (warm.go)
			emitEvent("system:attached", map[string]any{"attached": true})
		} else if reason != "" {
			emitEvent("system:attached", map[string]any{"attached": false, "reason": reason})
		}
	}
}

func parseConfig(defaultRoot string) config {
	return parseConfigArgs(defaultRoot, os.Args[1:])
}

func parseConfigArgs(defaultRoot string, arguments []string) config {
	result := config{repoRoot: defaultRoot}
	values := map[string]*string{
		"--repo-root": &result.repoRoot, "--session-dir": &result.sessionDir, "--project-folder": &result.projectFolder,
		"--project-name": &result.projectName, "--project-file": &result.projectFile, "--daw": &result.daw, "--manuscript-python": &result.manuscriptPython,
		"--manuscript-backend": &result.manuscriptBackend, "--compare-python": &result.comparePython, "--compare-backend": &result.compareBackend,
		"--teleprompter-python": &result.teleprompterPython, "--teleprompter-backend": &result.teleprompterBackend,
	}
	for index := 0; index+1 < len(arguments); index++ {
		if target, ok := values[arguments[index]]; ok {
			*target = arguments[index+1]
			index++
		}
	}
	if absolute, err := filepath.Abs(result.repoRoot); err == nil {
		result.repoRoot = absolute
	}
	return result
}

func hasArgument(arguments []string, wanted string) bool {
	for _, argument := range arguments {
		if argument == wanted {
			return true
		}
	}
	return false
}

// resolveProjectFile maps next.projectFile (the REAPER-launched rpp's own
// path) back to whichever project's manifest links it, scanning projectsDir
// with project.FindByDawFile ("match by linked file"). A match always wins
// over next.projectFolder/projectName, because those are only ever the rpp's
// own containing folder as the launcher sees it (Lua has no notion of the
// link): once a project has claimed this rpp, later launches must keep
// attaching that project even if the rpp now lives outside its folder.
//
// With no match - an rpp nothing has linked yet, or projectFile empty (an
// unsaved REAPER project) - next is returned unchanged, so the caller's
// existing behaviour keeps working: an existing REAPER session with no link
// still attaches the rpp's own folder, and an unsaved project (empty
// projectFolder too) still falls through to the picker.
//
// known are project folders to look in besides projectsDir (the open project and the recent ones): a project created outside
// projectsDir is only ever found through them.
func resolveProjectFile(reporter *persist.Reporter, projectsDir string, next config, known ...string) config {
	if next.projectFile == "" {
		return next
	}
	folder, name, ok := project.FindByDawFileAmong(reporter, projectsDir, next.projectFile, known)
	if !ok {
		return next
	}
	next.projectFolder = folder
	next.projectName = name
	return next
}

// resolveProjectFileLocked resolves the real projects directory and applies
// resolveProjectFile. A failure to resolve the projects directory (an
// unresolvable home folder) is non-fatal here too, matching every other use
// of project.ResolveDir: the projects directory is then not scanned, and the open and recent
// projects still are. With no match, next is returned unchanged and the caller's existing
// fallback takes over.
func (h *Host) resolveProjectFileLocked(next config) config {
	projectsDir, err := project.ResolveDir("")
	if err != nil {
		projectsDir = ""
	}
	known := []string{h.config.projectFolder}
	if h.recents != nil {
		if entries, listErr := h.recents.List(); listErr == nil {
			for _, entry := range entries {
				known = append(known, entry.Path)
			}
		}
	}
	return resolveProjectFile(h.persist, projectsDir, next, known...)
}

// unresolvedLaunchReason reports what to tell the narrator when a REAPER launch (--daw REAPER, set unconditionally by
// the launcher script) still has no project folder after matching, so they land on the picker with nothing chosen for
// them: an unsaved rpp (next.projectFile empty) or a saved one no project has linked yet. Any other launch without a
// folder, an Audacity one included, lands on the picker silently: both reasons are about a REAPER project it does not have.
func unresolvedLaunchReason(next config) (string, bool) {
	if next.projectFolder != "" || !dawport.IsREAPERLaunch(next.daw) {
		return "", false
	}
	return startupProjectFileReason(next.projectFile), true
}

// startupProjectFileReason is the narrator-facing explanation emitted when a
// REAPER launch could not be resolved to any project: an unsaved REAPER
// project has no file to match at all, and a saved one may simply not be
// linked to a project yet. Either way the picker (already
// shown whenever projectFolder is empty) is where the narrator resolves it.
func startupProjectFileReason(projectFile string) string {
	if projectFile == "" {
		return "This REAPER project has not been saved yet, so it has no file to link. Save it in REAPER, or choose or create a project."
	}
	return "This REAPER project isn't linked to a project yet. Choose or create one to link it."
}

// canAttachLocked implements the REAPER single-instance rule: attach a new
// saved project only when that cannot discard an import draft, sidecar run,
// Story Bible build, or voice download in the visible window.
func (h *Host) canAttachLocked() bool {
	return h.idleLocked() && (h.updateJob == nil || !h.updateJob.installing())
}

// idleLocked reports whether nothing is running that a restart or a project switch would displace: an import draft, a Story Bible
// build, a download, a comparison, a measurement, a diagnostics check, a teleprompter session or a REAPER take this app started. The caller holds h.mu.
func (h *Host) idleLocked() bool {
	return h.idleLockedFor(false)
}

// idleLockedFor is idleLocked, leaving out the Booth's live tracking when background is true: a background recording check
// may run between takes while the teleprompter follows a reading, below normal priority and on its share of the processors
// (coverage.BackgroundCPUs). REAPER recording still holds it off (coverage.NextBackground). The caller holds h.mu.
func (h *Host) idleLockedFor(background bool) bool {
	if !background && h.holds.Load() > 0 { // a write or a start with no job of its own (holdProject)
		return false
	}
	if h.manuscript != nil && !h.manuscript.CanSwitchProject() {
		return false
	}
	if h.guideJob != nil {
		h.guideJob.mu.RLock()
		running := h.guideJob.phase == "running"
		h.guideJob.mu.RUnlock()
		if running {
			return false
		}
	}
	if h.extractionJob != nil && h.extractionJob.running() {
		return false
	}
	if h.measureJob != nil && h.measureJob.running() {
		return false
	}
	if h.diagnosticsJob != nil && h.diagnosticsJob.running() {
		return false
	}
	for _, job := range h.installJobs {
		if job.running() {
			return false
		}
	}
	if h.transcript != nil {
		phase, _ := h.transcript.Snapshot()["phase"].(string)
		switch phase {
		case "preparing", "running", "inspecting", "need_chapter":
			return false
		}
	}
	if h.coverage != nil && h.coverage.Busy() {
		return false
	}
	if !background && h.teleprompter != nil && h.teleprompter.Busy() {
		return false
	}
	if h.recorder != nil && h.recorder.Busy() {
		return false
	}
	if h.isReadAloudRecordingLocked() {
		return false
	}
	return true
}

// isReadAloudRecordingLocked reports whether a REAPER take this app started is still recording. A switch or an update swap would
// drop the only handle that can stop it (docs/architecture/reaper-bridge.md#recording-in-reaper-narration_transportlua); a take REAPER records on its own is not counted, the app cannot stop
// it. The caller holds h.mu.
// +checklocksignore: idleLocked and its callers hold h.mu but carry no annotation for checklocks to follow.
func (h *Host) isReadAloudRecordingLocked() bool {
	return h.readAloudRecordingChapter != ""
}

// idle is idleLocked under a read lock. The update install asks it again just before the swap; the update job itself is not work
// it would displace.
func (h *Host) idle() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.idleLocked()
}

func (h *Host) resolveDeveloperSidecars() {
	python := filepath.Join(h.config.repoRoot, ".venv", "Scripts", "python.exe")
	if os.PathSeparator != '\\' {
		python = filepath.Join(h.config.repoRoot, ".venv", "bin", "python")
	}
	if _, err := os.Stat(python); err != nil {
		return
	}
	if h.config.manuscriptPython == "" {
		h.config.manuscriptPython = python
	}
	if h.config.manuscriptBackend == "" {
		h.config.manuscriptBackend = layout.Path(h.config.repoRoot, layout.ManuscriptGuideBackend)
	}
	if h.config.comparePython == "" {
		h.config.comparePython = python
	}
	if h.config.compareBackend == "" {
		h.config.compareBackend = layout.Path(h.config.repoRoot, layout.TranscriptCompareBackend)
	}
	if h.config.teleprompterPython == "" {
		h.config.teleprompterPython = python
	}
	if h.config.teleprompterBackend == "" {
		h.config.teleprompterBackend = layout.Path(h.config.repoRoot, layout.TeleprompterBackend)
	}
}

func (h *Host) Ready() map[string]any {
	return map[string]any{"apiVersion": hostAPIVersion, "diagnosticId": h.diagnostic}
}

// bootstrapManuscript is the project's decoded manuscript.json, nil for none or one that does not decode. It is read through the
// manuscript service's held book (every settings save answers with Bootstrap), which refuses a schema version it does not know: such
// a file is still an imported manuscript, never a folder to import into, so it is decoded here. The caller only reads the map.
func bootstrapManuscript(service *manuscript.Service, folder string) map[string]any {
	if service != nil {
		if book, err := service.Book(); err == nil {
			return book.Data()
		}
	}
	var data map[string]any
	raw, err := os.ReadFile(filepath.Join(folder, brand.ProjectFolder, "manuscript", "manuscript.json"))
	if err != nil || json.Unmarshal(raw, &data) != nil {
		return nil
	}
	return data
}

func (h *Host) Bootstrap() map[string]any {
	// The Booth's press asks for this just before its start tone (useRecordControl.toggle), so "bootstrapped" is when the tone starts.
	h.timeline.Note("bootstrap_call")
	defer h.timeline.Note("bootstrapped")
	// The first Bootstrap means the window loaded and the UI accepted this host: an update that was just installed has worked.
	h.confirmUpdate.Do(h.confirmInstalledUpdate)
	svc := h.services()
	config := svc.config
	var imported any
	if config.projectFolder != "" {
		if data := bootstrapManuscript(svc.manuscript, config.projectFolder); data != nil {
			importer, _ := data["importer"].(map[string]any)
			source, _ := data["source"].(map[string]any)
			words, chapters := narratableManuscriptStats(data)
			imported = map[string]any{"id": data["documentId"], "format": importer["format"], "sourceName": source["fileName"], "importedAt": data["importedAt"], "narratableWordCount": words, "narratableChapterCount": chapters}
		}
	}
	// A manuscript file sitting in the project folder is offered, never
	// imported on its own.
	var manuscriptCandidate any
	if imported == nil {
		if path := manuscript.DetectSource(config.projectFolder); path != "" {
			manuscriptCandidate = map[string]any{"path": path, "name": filepath.Base(path)}
		}
	}
	transcriptState := emptyTranscript()
	if svc.transcript != nil {
		transcriptState = svc.transcript.Snapshot()
	}
	dawFileLinked, dawReachable, dawProjectMatches := dawLinkFacts(h.persist, config.projectFolder, config.daw, svc.reachability)
	// An Audacity project has no .rpp and no REAPER heartbeat: its facts are the Audacity link's (bindings_audacity_link.go).
	if linked, reachable, matches, ok := h.audacityLinkFacts(svc); ok {
		dawFileLinked, dawReachable, dawProjectMatches = linked, reachable, matches
	}
	h.traceDawLink(config.projectFolder, concreteReachability(svc.reachability), dawFileLinked, dawReachable, dawProjectMatches)
	answer := map[string]any{
		"apiVersion": hostAPIVersion, "diagnosticId": h.diagnostic, "version": h.version,
		"projectFolder": config.projectFolder, "projectName": config.projectName, "daw": config.daw,
		// dawFileLinked/dawReachable/dawProjectMatches are three separate facts,
		// modeled apart from `daw` (see dawfacts.go).
		"dawFileLinked": dawFileLinked, "dawReachable": dawReachable, "dawProjectMatches": dawProjectMatches,
		"manuscript": imported, "manuscriptCandidate": manuscriptCandidate,
		"runtime": map[string]any{
			"ManuscriptGuide":   map[string]string{"python_exe": config.manuscriptPython, "backend": config.manuscriptBackend},
			"TranscriptCompare": map[string]string{"python_exe": config.comparePython, "compare_script": config.compareBackend},
			"Reaper":            map[string]string{"launcherPath": config.reaperLauncher},
		},
		"transcript": transcriptState,
	}
	// The chapter of the DAW take this app started and has not stopped, so a page that was reloaded knows the take is its own (#4769).
	h.mu.RLock()
	defer h.mu.RUnlock()
	if h.readAloudRecordingChapter != "" {
		answer["takeChapterId"] = h.readAloudRecordingChapter
	}
	return answer
}

func narratableManuscriptStats(data map[string]any) (int, int) {
	chapters, _ := data["chapters"].([]any)
	words, count := 0, 0
	for _, raw := range chapters {
		chapter, ok := raw.(map[string]any)
		if !ok || chapter["contentKind"] == "opening" || chapter["contentKind"] == "reference" {
			continue
		}
		count++
		switch value := chapter["wordCount"].(type) {
		case float64:
			words += int(value)
		case int:
			words += value
		}
	}
	return words, count
}

func emptyTranscript() map[string]any {
	return map[string]any{"phase": "idle", "percent": 0, "message": "", "logs": []string{}, "chapters": []string{}, "rows": []any{}, "diff": "", "summary": "", "elapsed": 0, "markerExport": map[string]any{"phase": "idle", "message": "", "added": 0, "skipped": 0}}
}

func previewVoice(voice tts.Voice) map[string]any {
	return map[string]any{"id": voice.ID, "provider": voice.Provider, "displayName": voice.DisplayName, "locale": voice.Locale, "version": voice.Version, "publisher": voice.Publisher, "license": voice.License, "licenseUrl": voice.LicenseURL, "modelCardUrl": voice.ModelCardURL, "provenanceUrl": voice.ProvenanceURL, "attribution": voice.Attribution}
}

func voiceDownloadSize(voice tts.Voice) int64 {
	var total int64
	for _, file := range voice.Files {
		total += file.Size
	}
	return total
}

func previewModel(model whisper.Model) map[string]any {
	return map[string]any{"id": model.ID, "provider": model.Provider, "displayName": model.DisplayName, "version": model.Version, "publisher": model.Publisher, "license": model.License, "licenseUrl": model.LicenseURL, "modelCardUrl": model.ModelCardURL, "provenanceUrl": model.ProvenanceURL, "attribution": model.Attribution}
}

func modelDownloadSize(model whisper.Model) int64 {
	var total int64
	for _, file := range model.Files {
		total += file.Size
	}
	return total
}

// resolveWhisperModelID mirrors the "model" option fallback already used to
// build the compare.py --model argument in transcript.Service, so the
// first-use gate checks the exact model that would otherwise be requested.
func resolveWhisperModelID(store *settings.Store, options map[string]string) string {
	if value := options["model"]; value != "" {
		return value
	}
	value, _ := store.Effective("TranscriptCompare", "model_size", "small")
	return value
}

// resolveTeleprompterModelID picks the model for live transcription, for either engine (both catalogs have tiny and
// small). It defaults to tiny, not the offline Transcript Compare default: live transcription must keep up with speech
// (Whisper tiny decodes at about 0.03x real time on CPU, larger models are unmeasured).
func resolveTeleprompterModelID(options map[string]string) string {
	if value := strings.TrimSpace(options["model"]); value != "" {
		return value
	}
	return teleprompter.DefaultModel
}

// resolveTeleprompterEngine picks the live engine the same way: the request's, else Whisper, the default until the
// engine evaluation records another. The UI sends
// the Teleprompter.engine setting it read, so the host never guesses the narrator's choice.
func resolveTeleprompterEngine(options map[string]string) string {
	if value := strings.TrimSpace(options["engine"]); value != "" {
		return value
	}
	return teleprompter.EngineWhisper
}

type fieldSchema struct {
	key, label, kind string
	choices          []string
}

var fieldSchemas = map[string][]fieldSchema{
	// narrator_name is the global default for the [Narrator] credits token (a flat text setting); a project may
	// override it here (narrator_migrate.go moves the older per-credits value into this setting). credits_room_tone_seconds is the room tone
	// the estimate adds to each opening and closing credits file: the narrator's own figure,
	// defaulting to 0, since published room-tone guidance disagrees.
	// debug_logging turns on the run log's debug-level decision records: global only (saveSettings refuses it at project scope), a machine switch like NARRATION_DEBUG=1, not a
	// per-project preference.
	"General":    {{"log_verbosity", "Log verbosity", "choice", []string{"quiet", "normal", "verbose"}}, {"notifications", "Notify me when a long task finishes while I'm away", "bool", nil}, {"close_import_when_done", "Close the manuscript import when it finishes", "bool", nil}, {"narrator_name", "Narrator name (default for credits)", "text", nil}, {"credits_room_tone_seconds", "Room tone per credits file (seconds)", "number", nil}, {"debug_logging", "Debug logging (writes decision records to the run log)", "bool", nil}, {"activity_trace", "Activity trace (writes how the app behaved, never your content, to logs/trace.jsonl)", "bool", nil}},
	"Manuscript": {{"color_note", "Note color", "color", nil}},
	// default_pronunciation_source is which pronunciation source a new
	// name's pronunciation prefers, both at build time and when the narrator adds an alias: "" (Automatic) keeps the
	// existing CMU-then-Wiktionary-then-eSpeak fallback unchanged, and a source is still tried through the rest of the
	// chain if the preferred one has nothing for the name (manuscript_guide.py's pronunciation()). It never affects the
	// entity/alias Generate-Replace control's own explicit choice (GuideDetail.tsx).
	"ManuscriptGuide": {
		{"spacy_model", "spaCy model", "choice", []string{"en_core_web_sm", "en_core_web_lg"}},
		{"build_after_import", "Build the Story Bible after import", "bool", nil},
		// analysis_prompt is the "ask about better analysis" preference: ask offers the optional analysis tools, basic is "Don't ask
		// again". Global only (saveSettings refuses it at project scope): a narrator preference, not a per-project one.
		{"analysis_prompt", "Offer better analysis tools", "choice", []string{"ask", "basic"}},
		{"default_pronunciation_source", "Default pronunciation source", "choice", append([]string{""}, pronunciationport.FallbackOrder("")...)},
		// The local model that suggests a speaker for the lines the rules leave unknown (#3743): off unless the narrator turns it on,
		// which model, and how many lines one run may put to it (speaker_fallback_settings.go).
		{"speaker_fallback", "Ask a local model about unknown speakers", "bool", nil},
		{"speaker_fallback_model", "Local model for unknown speakers", "choice", []string{"qwen3-4b"}},
		{"speaker_fallback_max_quotes", "Lines the local model may take per run", "number", nil},
	},
	// definition_source is where the Script page's Words tab reads a word's definition: web (the dictionary site, nothing inline), local
	// (the offline dictionary asset) or api (the online pronunciation service). Settings' Definitions panel and the Words tab's source menu
	// both save it; a stored value outside the three reads as web (settings.closedChoices).
	"Script": {{"definition_source", "Show definitions from", "choice", settings.DefinitionSources()}},
	// seen is the first-use tips the narrator has dismissed, as the tips' ids separated by spaces (src/studio/ui/src/tips/): a tip is shown once per
	// narrator, so it is global only (saveSettings refuses it at project scope). Deleting the value shows every tip again.
	"Tips": {{"seen", "Tips already shown", "text", nil}},
	// storage is where a voice sample is kept (internal/voicesample): project copies its clip into the project folder, daw keeps only a
	// region in the DAW's project, both does both (docs/prds/character-voice-samples.prd.md, phase 6). A sample the DAW cannot honour
	// is refused when it is marked (ReasonDawUnavailable); the Settings row offers only what the DAW's voice_sample_region capability allows.
	"VoiceSamples": {
		{"storage", "Where voice samples are kept", "choice", []string{"project", "daw", "both"}},
		// output_device is the name of the output a voice sample plays on, per project (docs/prds/character-voice-samples.prd.md, phase 7): the
		// webview's own audio output, chosen in Settings and applied by the page, so the host only keeps the name. Empty is the system default. The
		// name is free text: only the audio system can say whether an output exists, and a missing one plays on the default with a sentence.
		{"output_device", "Where voice samples play", "text", nil},
	},
	"Piper":             {{"tts_provider", "TTS provider", "choice", []string{ttsport.Piper}}, {"tts_voice_id", "Preview voice", "choice", []string{"en_US-ljspeech-high"}}},
	"Updates":           {{"check_on_startup", "Check for updates on startup", "bool", nil}, {"channel", "Update channel", "choice", []string{"candidates", "stable"}}},
	"TranscriptCompare": {{"model_size", "Transcription model", "choice", []string{"tiny", "small", "medium", "large-v3-turbo", "large-v3"}}, {"chunk_seconds", "Default chunk length", "choice", []string{"30", "60", "300", "600"}}, {"color_misread", "Misread marker color", "color", nil}, {"color_skipped", "Skipped marker color", "color", nil}, {"color_extra", "Extra marker color", "color", nil}},
	// Global scope only: the device, engine and model are machine facts (hardware and CPU wired to this computer),
	// not a per-project preference. The chosen capture device is validated only as free text - the sidecar's own open
	// call is what proves a device name is real; the "text" kind already accepts any string, including empty (unset).
	// The engine choices here are only a placeholder: settingsSchemas fills in the engines this platform can launch
	// (teleprompter.Engines: Whisper everywhere, Moonshine on Windows only). The model choice is tiny and small
	// for either engine, since both catalogs have them and larger models are unmeasured for live use.
	"Teleprompter": {
		{"input_device", "Microphone", "text", nil},
		// input_source says whose microphone the Booth listens to while a DAW records: "daw" (and unset) is the DAW's own input
		// when the host can match it (TeleprompterReaperInput), "chosen" is input_device even then. Only the narrator's
		// "Choose a different one" saves "chosen", so an input_device saved before this row existed never outranks the DAW.
		{"input_source", "Microphone source", "choice", []string{"daw", "chosen"}},
		{"engine", "Live engine", "choice", []string{teleprompter.EngineWhisper}},
		{"model", "Model", "choice", []string{"tiny", "small"}},
		// punch_preroll_seconds is the pre-roll the Booth's Levels menu saves (usePunchPreroll.ts) for an engine with no
		// pre-roll of its own. No host code reads it: the anchor-based punch that did was removed (#2754).
		{"punch_preroll_seconds", "Punch pre-roll (seconds)", "number", nil},
	},
	// DAW.reaper_path is a global override for daw.Resolve (empty means auto-detect, src/studio/desktop/internal/daw).
	// DAW.auto_start_launcher: the app may pass the launcher script as REAPER's trailing script argument when
	// it starts REAPER, so the bridge is live without the narrator running the action by hand - but only when this is on, and
	// it defaults off.
	// No field here turns a DAW capability on or off: what the linked DAW declares and whether it answers decide it
	// (dawport's resolver). The old DAW.experimental_reaper_actions and DAW.capability.<name> rows are gone, and a
	// settings file that still holds them is never read for them (owner directive 2026-10-26, #2251).
	// fx_favourites is the narrator's favourite REAPER effects: names WorkspaceListFXChains or a future FX plug-in listing already lists, kept as one "tags" field
	// rather than two, since a chain and a plug-in are just two shapes of name (a chain always ends ".RfxChain",
	// so the two are never confused). It
	// works at either scope through the same global/project layering as every other setting; there is no separate
	// project-only or global-only rule for it (unlike Teleprompter, Keymap or Updates above).
	"DAW": {
		{"reaper_path", "REAPER executable (override)", "text", nil},
		{"auto_start_launcher", "Start the launcher script automatically", "bool", nil},
		{"fx_favourites", "Favourite effects (FX chains and plug-ins)", "tags", nil},
		// The Audacity backups' window and retention, with the research mock's labels and ranges (BackupsTab.tsx).
		{"backups.window_seconds", "Audio kept either side of a punch or an edit (s)", "number", nil},
		{"backups.retention_days", "Keep backups for (days)", "number", nil},
	},
	// RecordingCoverage is the recording check's four settings (docs/utilities/recording-coverage.md Q3),
	// read by coverage.ResolveSettings. The two thresholds judge a stored result on read; the two alignment settings are
	// in a result's parameter hash, so changing one makes older results stale. Their defaults are Proposed and
	// uncalibrated until measured on a real corpus. background_checks lets the host re-check a changed chapter on its own while REAPER
	// is idle, not recording and the computer is on mains power.
	// cascade_enabled, cascade_first_pass_model and cascade_recheck_model are the model cascade's own three settings,
	// read by coverage.ResolveSettings into Settings.Cascade.
	// The cascade defaults off; while it is off, CoverageStart keeps reading TranscriptCompare.model_size exactly as
	// it did before the cascade existed. The two model choices are independent of TranscriptCompare's own model_size, from
	// the same approved Whisper catalog.
	"RecordingCoverage": {
		{"min_paragraph_present", "Share of each paragraph that must be read", "number", nil},
		{"max_missing_run", "Longest run of missing words allowed", "number", nil},
		{"max_misread_run", "Longest misread still counted as read", "number", nil},
		{"min_anchor_run", "Shortest match that counts as read", "number", nil},
		{"background_checks", "Check changed chapters in the background", "bool", nil},
		{"cascade_enabled", "Look again with a larger model (a fast first model, then a larger one)", "bool", nil},
		{"cascade_first_pass_model", "First model", "choice", []string{"tiny", "small", "medium", "large-v3-turbo", "large-v3"}},
		{"cascade_recheck_model", "Larger model", "choice", []string{"tiny", "small", "medium", "large-v3-turbo", "large-v3"}},
		// Also re-check passages whose words Whisper scored under this; 0 re-checks only what is missing.
		{"cascade_unsure_below", "Also look again at words less certain than (0 = off)", "number", nil},
		// With a score line set, the larger model re-checks each item's doubtful passages while the first pass is still on the next
		// items, in one process. Off runs the first pass over every item before the larger model starts.
		{"cascade_pipeline", "Run the larger model alongside the first model", "bool", nil},
		// How a long item is cut up and how many Whisper processes work on the pieces. They change how fast
		// the same words are made, not which ones count, so changing one never makes a result stale.
		{"parallel_workers", "Transcriptions at once (0 = Automatic: from the processors, the free memory and the model)", "number", nil},
		{"chunk_seconds", "Piece length in seconds (0 = each item whole)", "choice", []string{"0", "60", "120", "300", "600", "900"}},
		{"chunk_overlap_seconds", "Overlap between pieces", "number", nil},
		// Chapters a Check recordings run checks at once; they share the processors.
		{"parallel_chapters", "Chapters checked at once", "number", nil},
		// The background check's own settings (coverage_background.go): the first-time notice's answer, its model pair and
		// its processors. Its pair is separate from the cascade above, so a heavy choice for the narrator's own check never
		// runs unannounced in the background.
		{"background_checks_confirmed", "The narrator answered the background checks notice", "bool", nil},
		{"background_first_pass_model", "Model for background checks", "choice", []string{"tiny", "small", "medium", "large-v3-turbo", "large-v3"}},
		{"background_recheck_model", "Double-check model for background checks", "choice", []string{"none", "tiny", "small", "medium", "large-v3-turbo", "large-v3"}},
		{"background_processors", "Processors for background checks (0 = half this computer's)", "number", nil},
	},
	// StageRecommendations (see docs/architecture/stage-recommendations.md) chooses which signals must be
	// met for a stage suggestion: one choice field per signal id a provider declares (src/studio/desktop/bindings_stages.go's
	// requiredStageSignals reads it), "required" or "ignored", plus the optional master switch. One key per
	// signal a provider declares: the recording signal (coverage.RecordingSignalID), then the editing and proofing
	// signals below; a new analyzer's signal adds its own key here.
	"StageRecommendations": {
		{"suggestions_enabled", "Suggest stage advances", "bool", nil},
		{coverage.RecordingSignalID, "Text present in order (recording)", "choice", []string{"required", "ignored"}},
		// The editing signal's three ids: clicks and breaths can never actually be met yet (the corpus validation that
		// would gate them has not run), so they are offered here like any other declared signal, but choosing
		// "required" for either one, while its detector stays unvalidated, means the stage can never be recommended -
		// the honest cost of the default, not a bug.
		{editing.EmptySpaceSignalID, "No empty space left to trim", "choice", []string{"required", "ignored"}},
		{editing.ClickSignalID, "No clicks left (not yet validated)", "choice", []string{"required", "ignored"}},
		{editing.BreathSignalID, "No loud breaths left (not yet validated)", "choice", []string{"required", "ignored"}},
		// The proofing pickup roll-up: open Transcript Compare discrepancies, take review
		// pickups and repeated reads and read-aloud flags for the chapter, with a current comparison to vouch for it.
		{proofing.PickupsSignalID, "No pickups left to clear up (proofing)", "choice", []string{"required", "ignored"}},
		// The proofing delivery checks, one per metric proofing.DeliveryChecks lists, plus the render length
		// check. Choosing "required" here is necessary but not enough: a metric check is required only while the project's
		// delivery profile has a required rule for it turned on, and the length check only while a tolerance is set
		// (bindings_stages.go filterRequired), so a narrator with no limit on a metric is never blocked by it.
		{"proofing.delivery.integrated_lufs", "Rendered file: integrated loudness (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.rms_dbfs", "Rendered file: RMS (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.sample_peak_dbfs", "Rendered file: sample peak (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.true_peak_dbtp", "Rendered file: true peak (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.noise_floor_dbfs", "Rendered file: noise floor (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.sample_rate", "Rendered file: sample rate (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.duration_seconds", "Rendered file: file length (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.head_room_tone_seconds", "Rendered file: room tone, head (proofing)", "choice", []string{"required", "ignored"}},
		{"proofing.delivery.tail_room_tone_seconds", "Rendered file: room tone, tail (proofing)", "choice", []string{"required", "ignored"}},
		{proofing.RenderLengthSignalID, "Rendered file: length matches the chapter (proofing)", "choice", []string{"required", "ignored"}},
	},
	// Proofing is the proofing signals' own setting: how far, in seconds, a chapter's rendered file may differ in length from its items' span before the render length check is not
	// met. Unset by default and then the check is not required: no default is proposed until render-versus-project
	// lengths are measured on real renders (tails, padding).
	"Proofing": {
		{"render_length_tolerance_seconds", "Render length tolerance", "number", nil},
	},
	// Editing is the editing-readiness analysis's own policy: the empty-space signal's maximum gap and optional
	// head/tail limits. Every one of the three is unset by default (numberSpecs below has no
	// builtinDefaults/config-defaults.json entry to match): the check stays unknown until the narrator sets a value,
	// since no number in the repo has a cited source and a guessed default risks a false "done" in one direction or an
	// unreachable "done" in the other.
	// A number field left unset reads back as "" (Store.Effective's own fallback, never "0"), which editing.PolicyFromSettings
	// treats as "not checked" for that part, not as zero seconds.
	// fx_cap_pct is the Effects tab's coverage cap: the share of a chapter, a whole percent from 1 to 100, effects may cover before
	// the tab warns. It defaults to 10, and a stored value outside the range reads as the layer below (settings.wholeNumbers).
	// replace_target_lufs is the integrated loudness Replace audio sets another narrator's stretch to (#2251): a whole number from -40
	// to -10, -20 by default.
	"Editing": {
		{"max_gap_seconds", "Maximum gap before it's flagged (empty space)", "number", nil},
		{"head_max_seconds", "Maximum leading silence (head)", "number", nil},
		{"tail_max_seconds", "Maximum trailing silence (tail)", "number", nil},
		{"fx_cap_pct", "Most of a chapter effects may cover (%)", "number", nil},
		{"replace_target_lufs", "Loudness another narrator's audio is set to (LUFS)", "number", nil},
	},
	// Booth.words_per_page is where the Booth draws a page break: at the end of the paragraph that brings a page to this many words, counted
	// from a chapter's first word (pageBreakLayout.ts). A whole number from
	// 50 to 1000, 250 (a manuscript page) by default; a stored value outside the range reads as the layer below (settings.wholeNumbers).
	// Booth.follow_chapter_in_daw: going to a chapter in the Booth, Editing or (scoped to one chapter) Pickups selects that chapter's track and the tracks inside it in the DAW and
	// puts the DAW's cursor there (DawGoToChapter); the Booth also arms its voice on entering a chapter and turns its input monitoring on when off (DawArmBoothVoice, and BoothVoiceSet for a voice choice, which arms with the switch off too), put back on leaving whatever the switch says (DawReleaseBoothMonitor); off leaves the DAW where the narrator put it and arms nothing on entry. On by default (#3427, #3428).
	"Booth": {{"words_per_page", "Words per page", "number", nil}, {"follow_chapter_in_daw", "DAW follows your chapter", "bool", nil}},
	// Preview is the preview suggestion's settings (docs/architecture/preview-suggestion.md): the narrator's target length, tolerance,
	// preset and optional ending exclusion, read by previewSettings (bindings_preview.go) on every PreviewCandidates
	// call. Defaults (5:00, 10%, "sample", ending exclusion off) mirror preview.DefaultSettings.
	"Preview": {
		{"target_seconds", "Target length (seconds)", "number", nil},
		{"tolerance_fraction", "Tolerance (fraction of target)", "number", nil},
		{"preset", "Preset", "choice", []string{"sample", "spot_check"}},
		{"exclude_ending_fraction", "Exclude the ending (fraction of chapters)", "number", nil},
	},
	// Keymap.overrides: one row of kind "text", global scope, holding a versioned JSON document
	// `{"version":1,"bindings":{"<command id>":["<gesture>", ...]}}` of the narrator's changes from the input
	// registry's default keymap. It is a generic field like any other, but it is one JSON document, so it stays off the
	// generic Settings fields form: KeyboardPanel reads and writes it. saveSettings caps its size and keeps it
	// global-only.
	"Keymap": {{"overrides", "Keyboard shortcut overrides", "text", nil}},
	// Cleanup is the silence cleanup analyzer's own thresholds: measure.CleanupOptions field for field, read by cleanupSettings
	// (cleanup_settings.go) and passed to measure.DiagnosticInput.Cleanup when a diagnostics check runs. Every key has
	// a config/defaults.json entry mirroring measure.DefaultCleanupOptions, so an untouched store already answers the
	// same values the analyzer would use on its own; a saved preset is this set of values at a layer, like every
	// other settings section.
	"Cleanup": {
		{"pad_seconds", "Hold kept at each side of a cut silence", "number", nil},
		{"min_breath_seconds", "Shortest run read as a breath", "number", nil},
		{"max_breath_seconds", "Longest run read as a breath", "number", nil},
		{"breath_below_speech_db", "How far below speech level a breath sits", "number", nil},
		{"click_above_silence_db", "How far above the silence around it a click stands", "number", nil},
	},
}

// keymapOverridesMaxBytes bounds Keymap.overrides: a
// generous cap for a document holding one short gesture list per command, well short of anything that would
// slow down loading or saving settings.
const keymapOverridesMaxBytes = 64 * 1024

// settingsSchemas is the settings the app offers with each choice that comes from an approved catalog filled in from it: the spaCy model
// choice is the catalog's models, whether or not they are installed, so a narrator can select a model before downloading it; the live
// engine choice is the engines this platform can launch; the TTS provider choice is the TTS port's voice engines; the Preview voice choice
// is the approved voice catalog's voices, installed or not.
func (h *Host) settingsSchemas() map[string][]fieldSchema {
	schemas := make(map[string][]fieldSchema, len(fieldSchemas))
	for tool, fields := range fieldSchemas {
		schemas[tool] = fields
	}
	if models := h.registry().spacy; models != nil {
		// Replace only the spacy_model choices with the catalog's models; the other ManuscriptGuide fields stay.
		schemas["ManuscriptGuide"] = withChoices(schemas["ManuscriptGuide"], "spacy_model", models.IDs())
	}
	schemas["Teleprompter"] = withChoices(schemas["Teleprompter"], "engine", teleprompter.Engines(teleprompter.PlatformOrCurrent(h.platform)))
	// The TTS provider choices are the voice engines the TTS port declares for this platform (docs/architecture/provider-ports.md); the Piper row in
	// fieldSchemas is only a placeholder.
	schemas["Piper"] = withChoices(schemas["Piper"], "tts_provider", ttsport.Names(teleprompter.PlatformOrCurrent(h.platform)))
	if voices := h.registry().tts; voices != nil {
		// The Preview voice choices are the approved voice catalog's voices, installed or not; the one voice in fieldSchemas is the
		// placeholder for a launch with no catalog.
		ids := []string{}
		for _, voice := range voices.Voices() {
			ids = append(ids, voice.ID)
		}
		schemas["Piper"] = withChoices(schemas["Piper"], "tts_voice_id", ids)
	}
	return schemas
}

// withChoices is fields with the choices of the one field named key replaced, the others untouched.
func withChoices(fields []fieldSchema, key string, choices []string) []fieldSchema {
	updated := make([]fieldSchema, len(fields))
	for i, field := range fields {
		if field.key == key {
			field.choices = choices
		}
		updated[i] = field
	}
	return updated
}

func (h *Host) settingsForScope(scope string) (map[string]any, error) {
	if scope != "global" && scope != "project" {
		return nil, fmt.Errorf("unsupported settings scope")
	}
	// One read of each settings file for the whole answer, not one for each of its keys.
	store := h.services().settings.Snapshot()
	result := map[string]any{}
	for tool, schemas := range h.settingsSchemas() {
		values := []map[string]any{}
		scoped := store.Global(tool)
		if scope == "project" {
			scoped = store.Project(tool)
		}
		for _, schema := range schemas {
			effective, source := store.Effective(tool, schema.key, "")
			// A setting that is this computer's only is shown as the host reads it: a project file's value for it counts for nothing.
			if tool == "ManuscriptGuide" && strings.HasPrefix(schema.key, "speaker_fallback") {
				effective, source = store.EffectiveGlobal(tool, schema.key, "")
			}
			current, set := scoped[schema.key]
			field := map[string]any{"key": schema.key, "label": schema.label, "kind": schema.kind, "choices": schema.choices, "value": current, "isSet": set, "effectiveValue": effective, "effectiveSource": source}
			if spec, ok := numberSpecs[tool][schema.key]; ok {
				field["number"] = spec.wire()
			}
			values = append(values, field)
		}
		result[tool] = values
	}
	return result, nil
}
func (h *Host) saveSettings(tool, scope string, values map[string]*string) error {
	if tool == assetsSettingsTool {
		return fmt.Errorf("the models folder is changed only by Change location in Models & downloads, which moves the files with it")
	}
	schemas, ok := h.settingsSchemas()[tool]
	if !ok {
		return fmt.Errorf("unsupported settings tool")
	}
	if tool == "Updates" && scope != "global" {
		return fmt.Errorf("update settings are global: a project does not choose how the app updates")
	}
	if tool == "Teleprompter" && scope != "global" {
		return fmt.Errorf("teleprompter settings are global: the microphone is wired to this computer, not this project")
	}
	if tool == "Tips" && scope != "global" {
		return fmt.Errorf("tips are global: a tip shown once is shown once for the narrator, not once per project")
	}
	if tool == "Keymap" && scope != "global" {
		return fmt.Errorf("keymap overrides are global: a narrator's pedal belongs to the booth, not the project")
	}
	if tool == "General" && scope != "global" {
		if _, ok := values["debug_logging"]; ok {
			return fmt.Errorf("debug logging is global: it is a switch for this machine, not this project")
		}
		if _, ok := values["activity_trace"]; ok {
			return fmt.Errorf("the activity trace is global: it is a switch for this machine, not this project")
		}
	}
	if tool == "ManuscriptGuide" && scope != "global" {
		if _, ok := values["analysis_prompt"]; ok {
			return fmt.Errorf("the analysis prompt preference is global: it is the narrator's choice, not this project's")
		}
		for _, key := range []string{"speaker_fallback", "speaker_fallback_model", "speaker_fallback_max_quotes"} {
			if _, ok := values[key]; ok {
				return fmt.Errorf("the local model for unknown speakers is global: it is installed on this computer, not in this project")
			}
		}
	}
	valid := map[string]fieldSchema{}
	for _, schema := range schemas {
		valid[schema.key] = schema
	}
	for key, value := range values {
		schema, ok := valid[key]
		if !ok {
			return fmt.Errorf("unsupported setting %s", key)
		}
		if value == nil {
			continue
		}
		if err := validateSettingValue(tool, schema, *value); err != nil {
			return err
		}
	}
	retentionBefore := backupRetention(h.services().settings)
	if err := h.services().settings.Save(tool, scope, values); err != nil {
		return err
	}
	if _, ok := values["narrator_name"]; ok && tool == "General" && scope == "project" {
		h.dropOldNarratorName()
	}
	if _, ok := values[backupRetentionKey]; ok && tool == "DAW" {
		h.pruneBackupsOnRetentionChange(h.services(), retentionBefore)
	}
	if tool == "General" {
		if value, ok := values["debug_logging"]; ok && value != nil {
			h.runLog.SetDebug(*value == "true")
		}
		if value, ok := values["activity_trace"]; ok && value != nil {
			h.setActivityTrace(*value == "true")
		}
	}
	if tool == "DAW" {
		// A DAW setting (the REAPER path, the launcher) can change what the DAW reports, so it goes out on the wire now,
		// rather than waiting for transcriptLoop's next tick.
		h.pollDawCapabilities()
	}
	return nil
}

// validateSettingValue checks one value against its field's kind. Every value is a string in the settings files, so a
// bool is stored as "true" or "false" and a number as its decimal text; clearing a number is a nil value, not "". An
// unknown kind, or a number field with no range, fails closed: it would otherwise be written as it came.
func validateSettingValue(tool string, schema fieldSchema, value string) error {
	switch schema.kind {
	case "number":
		spec, ok := numberSpecs[tool][schema.key]
		if !ok {
			return fmt.Errorf("setting %s has no declared range", schema.key)
		}
		return validateNumberSetting(schema.key, spec, value)
	case "text":
		if tool == "Keymap" && schema.key == "overrides" && len(value) > keymapOverridesMaxBytes {
			return fmt.Errorf("setting %s must be %d bytes or smaller", schema.key, keymapOverridesMaxBytes)
		}
		return nil
	case "tags":
		return validateTagsSetting(schema.key, value)
	case "color":
		if len(value) != 6 || !isHex(value) {
			return fmt.Errorf("setting %s must be a six-digit color", schema.key)
		}
	case "choice":
		if !contains(schema.choices, value) {
			return fmt.Errorf("unsupported value for %s", schema.key)
		}
	case "bool":
		if value != "true" && value != "false" {
			return fmt.Errorf("setting %s must be true or false", schema.key)
		}
	default:
		return fmt.Errorf("unsupported setting kind %q for %s", schema.kind, schema.key)
	}
	return nil
}

// tagsFieldMaxBytes bounds a "tags" field's whole stored value: a generous cap for a narrator's whole favourites
// list, well short of anything that would slow down loading or saving settings (keymapOverridesMaxBytes is the
// same idea for Keymap.overrides). maxTagTermLength mirrors TagInput's own MAX_TERM_LENGTH
// (src/studio/ui/src/components/primitives/TagInput.tsx): a term this long already reads as a mistake, not a name.
const (
	tagsFieldMaxBytes = 4096
	maxTagTermLength  = 64
)

// validateTagsSetting checks a "tags" field's stored value: terms joined by commas (TagInput.tsx never lets a term
// hold one, so a comma is always a separator here), each non-empty and within the UI's own term length.
func validateTagsSetting(key, value string) error {
	if len(value) > tagsFieldMaxBytes {
		return fmt.Errorf("setting %s must be %d bytes or smaller", key, tagsFieldMaxBytes)
	}
	if value == "" {
		return nil
	}
	for _, term := range strings.Split(value, ",") {
		if strings.TrimSpace(term) == "" {
			return fmt.Errorf("setting %s holds an empty term", key)
		}
		if len(term) > maxTagTermLength {
			return fmt.Errorf("setting %s holds a term longer than %d characters", key, maxTagTermLength)
		}
	}
	return nil
}
func (h *Host) startTtsInstall(voiceID string) (map[string]any, error) {
	registry := h.registry()
	if registry.tts == nil {
		return nil, registry.catalogUnavailable("TTS")
	}
	if _, ok := registry.tts.Voice(voiceID); !ok {
		return nil, fmt.Errorf("the selected voice is not in the approved catalog")
	}
	snapshot, err := h.startAssetInstall(installKindTts, voiceID)
	if err != nil {
		return nil, err
	}
	return legacyInstall(snapshot), nil
}
func (h *Host) ttsInstallState(id string) (map[string]any, error) {
	job, err := h.installJobByID(id, "TTS")
	if err != nil {
		return nil, err
	}
	return legacyInstall(snapshotInstall(job)), nil
}
func (h *Host) cancelTtsInstall(id string) (map[string]any, error) {
	job, err := h.installJobByID(id, "TTS")
	if err != nil {
		return nil, err
	}
	job.cancel()
	return legacyInstall(snapshotInstall(job)), nil
}
func (h *Host) startWhisperInstall(modelID string) (map[string]any, error) {
	registry := h.registry()
	if registry.whisper == nil {
		return nil, registry.catalogUnavailable("transcription model")
	}
	if _, ok := registry.whisper.Model(modelID); !ok {
		return nil, fmt.Errorf("the selected transcription model is not in the approved catalog")
	}
	snapshot, err := h.startAssetInstall(installKindWhisper, modelID)
	if err != nil {
		return nil, err
	}
	return legacyInstall(snapshot), nil
}
func (h *Host) whisperInstallState(id string) (map[string]any, error) {
	job, err := h.installJobByID(id, "transcription model")
	if err != nil {
		return nil, err
	}
	return legacyInstall(snapshotInstall(job)), nil
}
func (h *Host) cancelWhisperInstall(id string) (map[string]any, error) {
	job, err := h.installJobByID(id, "transcription model")
	if err != nil {
		return nil, err
	}
	job.cancel()
	return legacyInstall(snapshotInstall(job)), nil
}

// startGuideBuild starts the Story Bible build with the language model the narrator selected. The model is an asset: when it is not
// installed nothing starts and the answer is asset_required (the first-use gate), so the narrator chooses to download it, to build with
// the rules-only extraction this once, or to cancel. rulesOnly is that second choice.
func (h *Host) startGuideBuild(rulesOnly bool) (map[string]any, error) {
	defer h.holdProject()()
	svc := h.services()
	if svc.guide == nil {
		return nil, fmt.Errorf("the Story Bible is unavailable")
	}
	model, gate, err := h.spacyForBuild(svc.settings, rulesOnly)
	if err != nil || gate != nil {
		return gate, err
	}
	return h.runGuideJob(svc, model, rulesOnly, false)
}

// buildGuideAfterImport is Build the Story Bible after import (ManuscriptGuide.build_after_import, on unless the narrator turns it off),
// run when an import succeeds: the unattended build (guide.Service.BuildUnattended) of a Story Bible with no entries, which files a name
// under a kind only on the evidence of the confidence rule and ends with a sentence saying what it made, what waits under Needs review
// and what it left out. A Story Bible with entries, or a file it cannot read, is left as it is, and the job's end says so; the file is
// never read through Entities here, which would move a damaged file aside. Nobody is there to answer the language model's first-use
// gate, so without an installed model it builds from the rules alone and says so. It reports whether it started a job; a build
// refreshes the dialogue cues itself.
func (h *Host) buildGuideAfterImport() bool {
	svc := h.services()
	if svc.guide == nil || svc.settings == nil {
		return false
	}
	if on, _ := svc.settings.Effective("ManuscriptGuide", "build_after_import", "true"); on != "true" {
		return false
	}
	model, gate, err := h.spacyForBuild(svc.settings, false)
	rulesOnly := err != nil || gate != nil
	if rulesOnly {
		model = guide.RulesOnly
	}
	if _, err := h.runGuideJob(svc, model, rulesOnly, true); err != nil {
		_ = h.log.Report("story_bible_after_import", "The Story Bible was not built after the import: "+err.Error())
		return false
	}
	return true
}

// runGuideJob runs a Story Bible build as the story_bible job, the narrator's (Build) or, with afterImport, the unattended one.
func (h *Host) runGuideJob(svc hostServices, model string, rulesOnly, afterImport bool) (map[string]any, error) {
	h.mu.Lock()
	if h.guideJob != nil {
		h.guideJob.mu.RLock()
		running := h.guideJob.phase == "running"
		h.guideJob.mu.RUnlock()
		if running {
			h.mu.Unlock()
			return nil, fmt.Errorf("a Story Bible rebuild is already running")
		}
	}
	job := &workJob{id: fmt.Sprintf("guide-%d", time.Now().UnixNano()), kind: "story_bible", phase: "running", message: "Story Bible rebuild started.", percent: 1, started: time.Now(), report: func(kind, message string) { _ = h.log.Report(kind, message) }}
	h.jobRuns.begin(h.runLog, job.id, jobKindStoryBible, "rules_only", rulesOnly, "after_import", afterImport)
	h.guideJob = job
	h.mu.Unlock()
	// The build runs on the snapshot's Story Bible and session directory, which
	// belong to one project; the goroutine never re-reads h.guide.
	// A project not linked to a DAW session yet (an import usually comes first) has no session folder: the two files then go to the temporary
	// folder, never the app's working directory, and are removed once the job has read them.
	dir, temporary := svc.config.sessionDir, svc.config.sessionDir == ""
	if temporary {
		dir = os.TempDir()
	}
	progress := filepath.Join(dir, "guide_progress_"+job.id+".txt")
	log := filepath.Join(dir, "guide_log_"+job.id+".txt")
	// The snapshot is taken before the job starts, so a fast build cannot report a finished job as the one it started (#3076).
	started := snapshotWork(job)
	go func() {
		if temporary {
			defer func() { _ = os.Remove(progress); _ = os.Remove(log) }()
		}
		// The sidecar writes a stage|pct|message progress file and an
		// append-only log while it works; tail both so the dialog shows real
		// activity instead of sitting at 1% until the build finishes.
		var logAt int64
		stop, stopped := make(chan struct{}), make(chan struct{})
		go func() {
			defer close(stopped)
			ticker := time.NewTicker(250 * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-stop:
					return
				case <-ticker.C:
					pollWorkJob(job, progress, log, &logAt)
				}
			}
		}()
		var err error
		var built string
		if afterImport {
			var report guide.UnattendedReport
			report, err = svc.guide.BuildUnattended(progress, log, model)
			built = report.Sentence()
			switch {
			case errors.Is(err, guide.ErrBibleNotEmpty):
				err, built = nil, "The Story Bible already has entries, so the import left it as it was. Scan the manuscript on the Story Bible page to add what is new."
			case errors.Is(err, guide.ErrBibleUnreadable):
				built = "The Story Bible file could not be read, so the import left it as it was and built nothing. Open the Story Bible page to see what happened to it."
			}
		} else {
			_, err = svc.guide.Build(progress, log, model)
		}
		close(stop)
		<-stopped
		pollWorkJob(job, progress, log, &logAt)
		job.mu.Lock()
		if err != nil {
			job.phase = "error"
			job.errorText = err.Error()
			job.message = err.Error()
			if afterImport && errors.Is(err, guide.ErrBibleUnreadable) {
				job.message = built // what the narrator does about it, not only what went wrong
			}
		} else {
			job.phase = "success"
			job.percent = 100
			job.message = "Story Bible rebuild complete."
			switch {
			case afterImport:
				job.message = built
			case rulesOnly:
				job.message = "Story Bible rebuild complete with the rules-only extraction, which is lower quality than a language model."
			}
		}
		event, ok := endedJob(job.id, jobKindStoryBible, job.phase, job.message, job.started)
		job.mu.Unlock()
		if ok {
			h.publishJobEnded(event)
		}
	}()
	return map[string]any{"status": "started", "job": started}, nil
}

// pollWorkJob folds the sidecar's latest progress line and any new log lines
// into job. Progress never moves backwards, and *logAt remembers how much of
// the log has already been read.
func pollWorkJob(job *workJob, progressPath, logPath string, logAt *int64) {
	var percent int
	var message string
	if raw, err := os.ReadFile(progressPath); err == nil {
		lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
		if _, parsed, text, parseErr := process.ParseProgress(lines[len(lines)-1]); parseErr != nil {
			// A bad line keeps the last good progress; it is reported once per job, not on every poll.
			if job.report != nil && !job.badProgress {
				job.badProgress = true
				job.report("progress_line_ignored", fmt.Sprintf("Story Bible progress line ignored: %v", parseErr))
			}
		} else {
			percent, message = int(parsed), text
		}
	}
	var fresh []string
	if raw, err := os.ReadFile(logPath); err == nil && *logAt < int64(len(raw)) {
		for _, line := range strings.Split(string(raw[*logAt:]), "\n") {
			if line = strings.TrimRight(line, "\r"); line != "" {
				fresh = append(fresh, line)
			}
		}
		*logAt = int64(len(raw))
	}
	job.mu.Lock()
	defer job.mu.Unlock()
	if percent > job.percent && percent < 100 {
		job.percent = percent
	}
	if message != "" {
		job.message = message
	}
	job.logs = append(job.logs, fresh...)
}
func snapshotWork(job *workJob) map[string]any {
	job.mu.RLock()
	defer job.mu.RUnlock()
	return map[string]any{"id": job.id, "kind": job.kind, "phase": job.phase, "message": job.message, "percent": job.percent, "logs": job.logs, "elapsed": time.Since(job.started).Seconds(), "error": job.errorText}
}
func contains(values []string, wanted string) bool {
	for _, value := range values {
		if value == wanted {
			return true
		}
	}
	return false
}
func isHex(value string) bool {
	for _, rune := range value {
		if (rune < '0' || rune > '9') && (rune < 'a' || rune > 'f') && (rune < 'A' || rune > 'F') {
			return false
		}
	}
	return true
}

// evalExtraArgs reads the evaluation aid's extra sidecar flags from teleprompter-extra-args.txt in the temp folder's <data> folder (whitespace
// separated) each time a session starts, so a developer can change them between runs. A missing or unreadable file is no flags.
func evalExtraArgs() []string {
	text, err := os.ReadFile(filepath.Join(os.TempDir(), brand.DataFolder, "teleprompter-extra-args.txt"))
	if err != nil {
		return nil
	}
	return strings.Fields(string(text))
}

// evalArgsForLog is the extra sidecar flags in force for the next session, for the run log, only while the evaluation aid is on.
func evalArgsForLog() string {
	if os.Getenv("NARRATION_TELEPROMPTER_EVAL") != "1" {
		return ""
	}
	return strings.Join(evalExtraArgs(), " ")
}
