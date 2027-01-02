package masteringport

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/visibletext"
)

// The refusals of a master whose approval does not bind the chain it would run (threat model row 5o, #2932's review).
var (
	// ErrNoChainDigest: the approval does not say which chain the narrator was shown, so it binds nothing; refused, never assumed.
	ErrNoChainDigest = errors.New("this approval does not say which FX chain you were shown: approve the render again")
	// ErrChainChanged: the chain the render would run is not the one the narrator approved.
	ErrChainChanged = errors.New("the FX chain in your DAW changed after you approved it: approve the render again")
	// ErrChainNoAnswer: REAPER did not answer the chain read a render makes first, within renderChainWait or the bridge's own wait.
	ErrChainNoAnswer = errors.New("REAPER didn't answer when the app read the FX chain again before rendering this file")
)

// chainNoAnswer is ErrChainNoAnswer over the read's own deadline or the bridge's ErrNoAnswer, so errors.Is finds either.
type chainNoAnswer struct{ cause error }

func (e chainNoAnswer) Error() string        { return ErrChainNoAnswer.Error() }
func (e chainNoAnswer) Is(target error) bool { return target == ErrChainNoAnswer }
func (e chainNoAnswer) Unwrap() error        { return e.cause }

// maxChainName is the longest track or plug-in name kept, in runes, as bridge.DeviceName bounds REAPER's device names.
const maxChainName = 120

// hangulFiller are the Hangul fillers. Unicode calls them default-ignorable, but real fonts draw them as a blank: "E"+U+3164+"Q"
// shows as "E Q" in REAPER, so inside a name it is kept and does not digest like "EQ" (round 6 Go review).
var hangulFiller = map[rune]bool{0x115F: true, 0x1160: true, 0x3164: true, 0xFFA0: true}

// chainName is a track or plug-in name from the narrator's project made safe to show, as bridge.DeviceName makes REAPER's device
// names: a control character (a newline, a tab) becomes a space and spaces collapse, a format character (a bidirectional override,
// a zero-width space or joiner, a byte-order mark) is dropped, so a name can neither reverse what it says nor look like another,
// and the length is bounded with an ellipsis (qa on #2932, B2). The digest is taken over the cleaned names.
//
// Default-ignorable characters (visibletext.Ignorable) are dropped anywhere, except the Hangul fillers (hangulFiller), so two names of the same
// characters digest alike (round 5, B1): most draw nothing, and a variation selector only picks another glyph for the same
// character ("❤︎" and "❤️" are one name). The name is then NFC, so a precomposed and a decomposed accent are one name too (round 6,
// qa B3); it runs after the drop, since a dropped grapheme joiner would otherwise have blocked the composition. Blank-looking
// symbols (the Hangul fillers among them), which draw a gap inside a name, private-use characters and spaces are trimmed at
// either end (visibletext.EdgeBlank), so a name cannot differ from another only by them (round 3, M3; round 4, N7), also where the cut lands
// before its "…" (round 4, N6). A name with nothing readable is "" before any cut, so a long blank name is not saved by the cut's
// "…" (round 3). Callers name "" ("Track", "(unnamed)"). Letters that look alike from different scripts (Latin A, Greek Alpha)
// stay different names: no cleaning can tell them apart from what the narrator meant.
func chainName(raw string) string {
	clean := strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		switch {
		// A default-ignorable character goes from inside a name too (round 5, B1); a Hangul filler draws a blank there and stays.
		case unicode.Is(unicode.Cf, r) || (visibletext.Ignorable(r) && !hangulFiller[r]):
			return -1
		case unicode.IsControl(r) || r == utf8.RuneError:
			return ' '
		}
		return r
	}, raw)), " ")
	clean = strings.TrimFunc(norm.NFC.String(clean), visibletext.EdgeBlank)
	if !visibletext.Readable(clean) {
		return ""
	}
	if runes := []rune(clean); len(runes) > maxChainName {
		return strings.TrimRightFunc(string(runes[:maxChainName-1]), visibletext.EdgeBlank) + "…"
	}
	return clean
}

// listedChain is the DAW port's chain as a row lists it: each track with FX in order, then the master, the names cleaned and an
// unnamed track called "Track".
func listedChain(chain dawport.MasterChain) ([]ChainTrack, error) {
	out := make([]ChainTrack, 0, len(chain.Tracks)+1)
	for _, track := range chain.Tracks {
		fx, err := chainFX(track.FX)
		if err != nil {
			return nil, err
		}
		if !fingerprintPattern.MatchString(track.Mix.Mix) {
			return nil, bridge.ErrChainFingerprint
		}
		out = append(out, ChainTrack{Name: trackName(track.Name), Mute: track.Mix.Mute, Solo: track.Mix.Solo, Mix: track.Mix.Mix, FX: fx})
	}
	// The master is always listed: its own mix and mute shape the render even when it has no plug-ins (#2995).
	master := chain.MasterMix
	fx, err := chainFX(chain.Master)
	if err != nil {
		return nil, err
	}
	if !fingerprintPattern.MatchString(master.Mix) {
		return nil, bridge.ErrChainFingerprint
	}
	return append(out, ChainTrack{Name: "Master", Master: true, Mute: master.Mute, Solo: master.Solo, Mix: master.Mix, FX: fx}), nil
}

// fingerprintPattern is a DAW's mix or parameter fingerprint as the digest binds it: a count and two hashes, in digits, so no
// engine's answer can put a tab or a newline into the digest's lines. One that is malformed or missing (a chain whose settings
// were read always has them) is refused, never stripped (#3017 review, G2).
var fingerprintPattern = regexp.MustCompile(`^[0-9]+:[0-9]+:[0-9]+$`)

// trackName is a track's name as the narrator's report and the approval both say it: an unnamed track is "Track".
func trackName(name string) string {
	if clean := chainName(name); clean != "" {
		return clean
	}
	return "Track"
}

// unnamedFX is a plug-in whose name has nothing readable left, so its row is never a blank (qa on #2932, B3).
const unnamedFX = "(unnamed)"

func chainFX(slots []dawport.FXSlot) ([]ChainFX, error) {
	out := make([]ChainFX, 0, len(slots))
	for _, slot := range slots {
		name := chainName(slot.Name)
		if name == "" {
			name = unnamedFX
		}
		if !fingerprintPattern.MatchString(slot.Params) {
			return nil, bridge.ErrChainFingerprint
		}
		out = append(out, ChainFX{Name: name, Enabled: slot.Enabled, Params: slot.Params})
	}
	return out, nil
}

// ChainDigest is the canonical hash of a listed chain, "sha256:" and 64 hex digits: one line per track ("track", its master flag,
// its name, muted, its solo state, its mix fingerprint) followed by one per plug-in ("fx", on or off, its name, its parameter
// fingerprint), tab-separated and newline-ended, in chain order (#2995 added the mute, solo, mix and parameters). Names are cleaned
// first (chainName) and listedChain refuses a fingerprint that is not digits and colons (fingerprintPattern), so neither a tab nor a
// newline can appear inside one. ExportPlan answers it beside the chain, the
// approval sends it back, and each render refuses a chain whose digest differs. The UI's mock computes the same lines
// (src/studio/ui/src/api/masteringMock.ts), pinned by the export plan golden.
func ChainDigest(chain []ChainTrack) string {
	var lines strings.Builder
	flag := func(on bool) string {
		if on {
			return "1"
		}
		return "0"
	}
	for _, track := range chain {
		lines.WriteString("track\t" + flag(track.Master) + "\t" + track.Name + "\t" + flag(track.Mute) + "\t" + strconv.Itoa(track.Solo) + "\t" +
			track.Mix + "\n")
		for _, fx := range track.FX {
			lines.WriteString("fx\t" + flag(fx.Enabled) + "\t" + fx.Name + "\t" + fx.Params + "\n")
		}
	}
	sum := sha256.Sum256([]byte(lines.String()))
	return "sha256:" + hex.EncodeToString(sum[:])
}
