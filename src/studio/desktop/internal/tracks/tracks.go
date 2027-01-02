// Package tracks reads REAPER project (.rpp) files directly from disk to
// list a project's tracks and the media each track's items reference. It
// does not depend on a running REAPER instance or the file-session Lua
// bridge (src/studio/integrations/reaper/narration_ui_bridge.lua): that bridge only works
// while REAPER has the launcher script active for the current
// session, whereas a standalone-launched app (docs/architecture/
// standalone-launch.md) must be able to read tracks from a project folder
// on its own.
package tracks

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Item is REAPER's <ITEM> chunk, still with Position/Length/Name/SourceKind/
// SourceFile/SourceAvailable/Supported/GUID (the TracksList wire contract:
// tests/fixtures/contracts/tracks-project.json, src/studio/ui's Zod schema) always
// describing the item's active take, not necessarily its first one. GUID is on the wire contract because the
// "Link chapters" preview names, by GUID, exactly which item each stamp
// would write to (never a position or an index), and LineIdentityStamp's
// rows are keyed by item GUID. TakeGUID, SourceStart and PlayRate (the
// played range) are also on the wire. The remaining fields are the parser
// superset for in-process readers and stay off the wire (json:"-").
type Item struct {
	Position        float64 `json:"position"`
	Length          float64 `json:"length"`
	Name            string  `json:"name"`
	SourceKind      string  `json:"sourceKind"`
	SourceFile      string  `json:"sourceFile"`
	SourceAvailable bool    `json:"sourceAvailable"`
	Supported       bool    `json:"supported"`

	// GUID is the item's own GUID (REAPER 7.x's <ITEM IGUID ...>; the
	// hand-written legacy fixture predates IGUID and falls back to its
	// single item-position GUID line). It identifies the item across edits
	// that don't change its take content (a move, for example).
	GUID string `json:"guid"`
	// TakeGUID, SourceStart and PlayRate are the active take's played range: the
	// take's GUID, where the item
	// starts in its source (the SECTION start, when the source is a trimmed
	// section, plus SOFFS) and the take's rate (1 when the .rpp has no
	// PLAYRATE). The item plays Length * PlayRate seconds of source from
	// SourceStart, so a player honours the narrator's trim instead of playing
	// the whole file from 0. Stretch markers and a section that loops still
	// bend this (RecordedEnd's Approximate).
	TakeGUID    string  `json:"takeGuid"`
	SourceStart float64 `json:"sourceStart"`
	PlayRate    float64 `json:"playRate"`
	// SectionStart is where the active take's source SECTION starts in its file, 0 for a whole file. It is inside SourceStart and
	// not inside the start offset REAPER reports for the take (D_STARTOFFS), so the two are compared with it taken off (#4516).
	SectionStart float64 `json:"-"`
	// Muted is the item's own mute flag (MUTE, distinct from a take's own
	// state - REAPER has no per-take mute).
	Muted bool `json:"-"`
	// ActiveTake indexes Takes for the take REAPER currently plays (the one
	// marked TAKE SEL, or the only one when there is no TAKE line at all).
	ActiveTake int `json:"-"`
	// Takes holds every take, in file order; len(Takes) is 1 for a
	// non-multi-take item.
	Takes []Take `json:"-"`
	// Ext is the item's own extension data (<EXTI>, REAPER's P_EXT), nil
	// when the item carries none.
	Ext map[string]string `json:"-"`
	// Lane is the item's fixed item lane (0 is the top lane) on a track in
	// fixed-lane mode (Track.FixedLanes), and 0 on any other track. The .rpp
	// has no lane number: it is read from the item's YPOS top fraction and
	// the track's ITEMLANES (spike S7).
	Lane int `json:"-"`
}

// Active returns the item's active take (Takes[ActiveTake]) - the take
// Position/Length/Name/SourceKind/SourceFile/SourceAvailable/Supported
// above describe. It returns the zero Take for a malformed item with no
// takes at all, which should not occur for a source REAPER wrote.
func (item Item) Active() Take {
	if item.ActiveTake < 0 || item.ActiveTake >= len(item.Takes) {
		return Take{}
	}
	return item.Takes[item.ActiveTake]
}

// Take is one take of an <ITEM> chunk: its own source, played range and
// rate (SOFFS/PLAYRATE), GUID, evidence of FX and stretch markers, and its
// own extension data (<EXT>). REAPER's rpp format has no per-take chunk -
// a take is a run of scalar lines (NAME, SOFFS, PLAYRATE, GUID, ...) and
// child chunks (<SOURCE>, <TAKEFX>, <EXT>) delimited by a bare TAKE line
// (see src/studio/desktop/internal/tracks/testdata/reaper/README.md).
type Take struct {
	GUID            string
	Name            string
	SourceKind      string
	SourceFile      string
	SourceAvailable bool
	Supported       bool
	Active          bool
	SOFFS           float64
	PlayRate        float64
	// Section is non-nil when the take's source is a <SOURCE SECTION ...>
	// wrapper (a trimmed/offset region of a larger file): the offsets a
	// hash of the whole source file cannot see (non-destructive edits leave
	// the source unchanged).
	Section *SectionOffsets
	// HasFXChain records whether the take carries a <TAKEFX> chain, not the
	// chain's contents (FX-chain presence, not full FX parsing).
	HasFXChain bool
	// StretchMarkerCount counts the take's SM lines, evidence rather than
	// full stretch-marker semantics.
	StretchMarkerCount int
	// Ext is the take's own extension data (<EXT>), nil when the take
	// carries none.
	Ext map[string]string
}

// Rate is the take's play rate, with REAPER's default of 1 when the .rpp has
// no PLAYRATE line (or a value that cannot be a rate).
func (take Take) Rate() float64 {
	if take.PlayRate <= 0 {
		return 1
	}
	return take.PlayRate
}

// SectionStart is where the take's source SECTION starts in its file, 0 for a whole file.
func (take Take) SectionStart() float64 {
	if take.Section == nil {
		return 0
	}
	return take.Section.StartPos
}

// SectionStarts answers the SectionStart of a take as the DAW names it now. REAPER's live start offset (D_STARTOFFS) counts from
// the start of the section, while the saved project, findings and word times count from the start of the file, so a live offset
// is only comparable with them once this is added (#4521, #4553). The take is looked up by its GUID; one the saved project does
// not have (the new piece of a split) takes the start every saved take of its file shares, or 0 when they differ.
func (project Project) SectionStarts() func(takeGUID, sourceFile string) float64 {
	known := project.KnownSectionStarts()
	return func(takeGUID, sourceFile string) float64 {
		start, _ := known(takeGUID, sourceFile)
		return start
	}
}

// KnownSectionStarts is SectionStarts that also says whether the start is known or only 0 for want of one, for a caller that
// must not go by a guess.
func (project Project) KnownSectionStarts() func(takeGUID, sourceFile string) (float64, bool) {
	name := func(file string) string { return strings.ToLower(filepath.Base(strings.ReplaceAll(file, `\`, "/"))) }
	guid := func(id string) string { return strings.ToUpper(strings.Trim(id, "{}")) }
	byTake, byFile, mixed := map[string]float64{}, map[string]float64{}, map[string]bool{}
	for _, track := range project.Tracks {
		for _, item := range track.Items {
			for _, take := range item.Takes {
				start := take.SectionStart()
				if take.GUID != "" {
					byTake[guid(take.GUID)] = start
				}
				file := name(take.SourceFile)
				if seen, ok := byFile[file]; ok && seen != start {
					mixed[file] = true
				}
				byFile[file] = start
			}
		}
	}
	return func(takeGUID, sourceFile string) (float64, bool) {
		if start, ok := byTake[guid(takeGUID)]; ok {
			return start, true
		}
		file := name(sourceFile)
		if start, ok := byFile[file]; ok && !mixed[file] {
			return start, true
		}
		return 0, false
	}
}

// SourceStart is where the take's item starts in the source file: SOFFS, plus
// the section's start when the source is a trimmed section of a larger file.
func (take Take) SourceStart() float64 {
	if take.Section != nil {
		return take.Section.StartPos + take.SOFFS
	}
	return take.SOFFS
}

// SectionOffsets is a <SOURCE SECTION ...> wrapper's own offsets into the
// larger file its inner <SOURCE> names.
type SectionOffsets struct {
	StartPos float64
	Length   float64
	Overlap  float64
}

type Track struct {
	GUID   string `json:"guid"`
	Index  int    `json:"index"`
	Name   string `json:"name"`
	Color  string `json:"color"`
	Muted  bool   `json:"muted"`
	Soloed bool   `json:"soloed"`
	Items  []Item `json:"items"`
	// Depth is how many folders the track sits inside (0 at the top level) and
	// IsFolder is true for a folder parent, both from the running sum of the
	// .rpp's ISBUS deltas. Audacity has no folders: 0 and false.
	Depth    int  `json:"depth"`
	IsFolder bool `json:"isFolder"`
	// NotSaved is true for a track on the DAW's live list that the saved project file does not have yet (#3416). TracksLive sets it.
	NotSaved bool `json:"notSaved,omitempty"`

	// HasFXChain records the track's own <FXCHAIN> presence (distinct from
	// a take's <TAKEFX>); not yet part of the wire contract (json:"-"), see
	// Item's doc comment.
	HasFXChain bool `json:"-"`

	// Selected and Armed are the track's selection (SEL 1) and record-arm (the
	// first REC field) as of the .rpp's last save; not on the TracksList wire
	// contract (json:"-").
	Selected bool `json:"-"`
	Armed    bool `json:"-"`
	// FixedLanes is true for a track in fixed item lane mode (FREEMODE 2).
	// Several items at one position on such a track are retakes on separate
	// lanes, not overlapping audio (spike S7). The next two fields
	// are zero on any other track.
	FixedLanes bool `json:"-"`
	// LaneCount is the track's lane count (ITEMLANES).
	LaneCount int `json:"-"`
	// PlayingLanes lists, in order, the lanes REAPER plays: the bits set in
	// LANESOLO, or every lane when the track has no LANESOLO line.
	PlayingLanes []int `json:"-"`
}

// LanePlays reports whether REAPER plays the given lane of a fixed-lane
// track. It is false for a lane the track does not have, and on a track that
// is not in fixed-lane mode.
func (track Track) LanePlays(lane int) bool {
	for _, playing := range track.PlayingLanes {
		if playing == lane {
			return true
		}
	}
	return false
}

type Project struct {
	Path   string  `json:"path"`
	Tracks []Track `json:"tracks"`

	// Regions are the project's regions (not its plain markers), in file
	// order. The chapter-to-track matcher (internal/chaptermatch) reads their
	// names beside track names, for example the chapter regions
	// create_regions makes. Not on the TracksList wire contract
	// (json:"-"): no UI shows them yet.
	Regions []Region `json:"-"`

	// Markers are the project's plain markers (a MARKER line with the region
	// flag clear; Region is the paired form), in file order. The proofing
	// readiness signals read these for the RF convention's
	// `PICKUP:`/`PICKUP_DONE:` project markers; not on the TracksList wire
	// contract (json:"-"): no UI shows them yet.
	Markers []Marker `json:"-"`

	// audioSkip is the rule WithAudioSkip sets for the chapter-audio reads; nil skips nothing. It never changes Tracks.
	audioSkip func(guid string) bool
}

// Marker is one plain REAPER project marker. Index is REAPER's own marker
// number (markers and regions are numbered in separate sequences, so a
// marker and a region can share one).
type Marker struct {
	Index    int
	Name     string
	Position float64
	GUID     string
}

// Region is one REAPER region: two MARKER lines in the project chunk that
// share a number, the start (with the name, flags bit 1 set and the GUID) and
// the end (an empty name). Markers and regions are numbered separately.
type Region struct {
	Index int
	Name  string
	Start float64
	End   float64
	GUID  string
}

// ItemByGUID finds the item whose own GUID (Item.GUID, from <ITEM IGUID
// ...>, not a take's own GUID) equals guid, and the track that holds it. A
// finding targets an item by its
// GUID rather than a manuscript line-identity stamp, so re-resolving that
// target against a freshly parsed project (immediately before a mutation,
// to refuse a stale identity) needs no stamped ids at all - only this
// lookup over the static model. It matches only Item.GUID: a take's own
// GUID never matches, since a take is not a valid mutation target on its
// own (a candidate is added as a take *of* a target item).
func (project Project) ItemByGUID(guid string) (track Track, item Item, ok bool) {
	if guid == "" {
		return Track{}, Item{}, false
	}
	for _, candidateTrack := range project.Tracks {
		for _, candidateItem := range candidateTrack.Items {
			if candidateItem.GUID == guid {
				return candidateTrack, candidateItem, true
			}
		}
	}
	return Track{}, Item{}, false
}

// Discover returns every top-level *.rpp project file directly inside
// folder, sorted by filename. It deliberately does not recurse: REAPER
// writes backup copies into a "Backups" subfolder and autosave/render
// output elsewhere under the project folder, and a nested "*.rpp" there is
// not a project the narrator opened.
func Discover(folder string) ([]string, error) {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return nil, err
	}
	var found []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if strings.EqualFold(filepath.Ext(entry.Name()), ".rpp") {
			found = append(found, filepath.Join(folder, entry.Name()))
		}
	}
	sort.Strings(found)
	return found, nil
}

// WithAudioSkip is p with a rule for the chapter-audio reads (ChapterMembers, ChapterRecordedSeconds, ChapterRecordedEnd): a track skip
// names is not the chapter's audio, nor is anything inside it when it is a folder (a music bed the narrator marked as not a voice, #3557).
// Tracks is unchanged, so every other read of the project, the chapter row's members included, still sees every track. It sets the rule on
// a copy: a parsed project another reader holds is never touched. A nil skip is no rule.
func (p Project) WithAudioSkip(skip func(guid string) bool) Project {
	p.audioSkip = skip
	return p
}

// SkipsAudio reports whether WithAudioSkip names the track guid names: the track itself, not what is inside it when it is a folder
// (ChapterMembers drops those too). A project with no rule skips nothing.
func (p Project) SkipsAudio(guid string) bool {
	return p.audioSkip != nil && p.audioSkip(guid)
}

// ChapterMembers is WithDescendants less the tracks WithAudioSkip names and what is inside a skipped folder: the tracks whose audio
// is the chapter's. The track guid names is always kept, so a mark on a chapter's own track cannot make it missing. With no rule it is
// WithDescendants.
func (p Project) ChapterMembers(guid string) ([]Track, bool) {
	members, ok := p.WithDescendants(guid)
	if !ok || p.audioSkip == nil {
		return members, ok
	}
	kept := members[:1:1]
	skipDepth := -1
	for _, member := range members[1:] {
		if skipDepth >= 0 && member.Depth > skipDepth {
			continue
		}
		skipDepth = -1
		if p.audioSkip(member.GUID) {
			skipDepth = member.Depth
			continue
		}
		kept = append(kept, member)
	}
	return kept, true
}

// WithDescendants answers the track guid names followed by every track inside it when it is a folder: the tracks after it whose
// Depth is greater than its own, up to the first that is not (a chapter linked to a folder of voices). A track that is not a folder
// answers itself alone; a guid the project does not hold answers false.
func (p Project) WithDescendants(guid string) ([]Track, bool) {
	for index, track := range p.Tracks {
		if !strings.EqualFold(track.GUID, guid) {
			continue
		}
		out := []Track{track}
		if !track.IsFolder {
			return out, true
		}
		for _, inner := range p.Tracks[index+1:] {
			if inner.Depth <= track.Depth {
				break
			}
			out = append(out, inner)
		}
		return out, true
	}
	return nil, false
}
