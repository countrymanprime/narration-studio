package guide

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"desktop/internal/extraction/apply"
)

// ExtractionBible lets the extraction apply step write the Story Bible through the commands the Service already has, so the lock rule
// and the sidecar's own checks hold for every write. It writes no file itself.
func (s *Service) ExtractionBible() apply.Bible { return &extractionBible{s: s} }

// extractionBible is one user of the apply step. What Prepare asked and read is shared by the writes that follow, until the
// next Prepare.
type extractionBible struct {
	s *Service
	// said is the pronunciations Prepare asked for, by the name as it was asked.
	said map[string]map[string]any
	// search is the manuscript's, read at most once between two Prepares.
	search occurrenceSearch
}

// lookupBatch is how many names one pronunciation process is asked for: enough that few processes start, few enough that the
// command line stays far under Windows' 32767 characters and the progress moves.
const lookupBatch = 50

// Prepare asks for the pronunciation of all the new names in as few sidecar processes as lookupBatch allows, instead of one for
// each entry (#3660).
func (b *extractionBible) Prepare(ctx context.Context, names []string, progress func(done, total int)) error {
	b.said, b.search = map[string]map[string]any{}, nil
	var words []string
	for _, name := range names {
		words = append(words, aliasNames(name)...)
	}
	done := 0
	for chunk := range slices.Chunk(words, lookupBatch) {
		if progress != nil {
			progress(done, len(words))
		}
		values, err := b.s.pronunciationsContext(ctx, chunk)
		if err != nil {
			return err
		}
		for i, word := range chunk {
			b.said[word] = values[i]
		}
		done += len(chunk)
	}
	return ctx.Err()
}

func (b *extractionBible) lookups() lookups {
	return lookups{
		pronounce: func(words []string) ([]map[string]any, error) {
			var missing []string
			for _, word := range words {
				if b.said[word] == nil {
					missing = append(missing, word)
				}
			}
			found, err := b.s.pronunciations(missing)
			if err != nil {
				return nil, err
			}
			values := make([]map[string]any, len(words))
			for i, word := range words {
				if said := b.said[word]; said != nil {
					values[i], _ = deepCopy(said).(map[string]any)
				} else {
					values[i], found = found[0], found[1:]
				}
			}
			return values, nil
		},
		search: func() (occurrenceSearch, error) {
			if b.search == nil {
				search, err := b.s.openSearch()
				if err != nil {
					return nil, err
				}
				b.search = search
			}
			return b.search, nil
		},
	}
}

func text(m map[string]any, key string) string {
	v, _ := m[key].(string)
	return v
}

// Entries reads the Story Bible in the shape the apply step uses.
func (b *extractionBible) Entries() ([]apply.Entry, error) {
	entities, err := b.s.Entities()
	if err != nil {
		return nil, err
	}
	out := make([]apply.Entry, 0, len(entities))
	for _, m := range entities {
		whole, err := json.Marshal(m)
		if err != nil {
			return nil, err
		}
		e := apply.Entry{ID: text(m, "id"), Name: text(m, "canonical_name"), Category: text(m, "category"), Rest: fmt.Sprintf("%x", sha256.Sum256(whole))}
		e.Locked, _ = m["locked"].(bool)
		if d, ok := m["description"].(map[string]any); ok {
			e.Description = text(d, "text")
		}
		aliases, _ := m["aliases"].([]any)
		for _, raw := range aliases {
			if a, ok := raw.(map[string]any); ok {
				e.Aliases = append(e.Aliases, text(a, "text"))
			}
		}
		if review, ok := m["review"].(map[string]any); ok {
			e.FlaggedEntry, _ = review["entry"].(bool)
			flagged, _ := review["aliases"].([]any)
			for _, raw := range flagged {
				if a, ok := raw.(string); ok {
					e.FlaggedAliases = append(e.FlaggedAliases, a)
				}
			}
		}
		properties, _ := m["properties"].([]any)
		for _, raw := range properties {
			if p, ok := raw.(map[string]any); ok {
				e.Properties = append(e.Properties, apply.Property{Key: text(p, "key"), Value: text(p, "value")})
			}
		}
		relations, _ := m["relationships"].([]any)
		for _, raw := range relations {
			if r, ok := raw.(map[string]any); ok {
				e.Relations = append(e.Relations, apply.Relation{To: text(r, "id"), Label: text(r, "label")})
			}
		}
		out = append(out, e)
	}
	return out, nil
}

// Cues reads the dialogue cues. A cue's quote_start and quote_end are compared with a suggestion's evidence as they are.
func (b *extractionBible) Cues() ([]apply.Cue, error) {
	cues, err := b.s.DialogueCues()
	if err != nil {
		return nil, err
	}
	out := make([]apply.Cue, 0, len(cues))
	for _, c := range cues {
		cue := apply.Cue{ID: c.ID, ParagraphID: c.ParagraphID, Start: c.QuoteStart, End: c.QuoteEnd, Corrected: c.Corrected, Source: c.SpeakerSource, Reason: string(c.Evidence.Reason)}
		if c.SpeakerEntityID != nil && *c.SpeakerEntityID != "unknown" {
			cue.SpeakerID = *c.SpeakerEntityID
		}
		out = append(out, cue)
	}
	return out, nil
}

func (b *extractionBible) Create(name, category string, aliases []string, description string) (string, error) {
	return b.s.createInHost(name, category, aliases, description, nil, b.lookups())
}

// SameName reports whether a new entry named c would be refused for an entry holding a (claimID).
func (b *extractionBible) SameName(a, c string) bool { return nameKey(a) == nameKey(c) }

func (b *extractionBible) SetDescription(id, value string) error {
	return b.s.Edit(id, "description", value)
}

func (b *extractionBible) SetAliases(id string, aliases []string) error {
	for _, a := range aliases {
		if strings.Contains(a, ";") {
			return fmt.Errorf("a name cannot contain a semicolon: %q", a)
		}
	}
	return b.s.editInHost(id, map[string]string{"aliases": strings.Join(aliases, ";")}, b.lookups())
}

func (b *extractionBible) SetProperties(id string, properties []apply.Property) error {
	list := make([]Property, 0, len(properties))
	for _, p := range properties {
		list = append(list, Property{Key: p.Key, Value: p.Value})
	}
	encoded, err := json.Marshal(list)
	if err != nil {
		return err
	}
	return b.s.Edit(id, "properties", string(encoded))
}

func (b *extractionBible) Relate(id, other, label string) error { return b.s.Relate(id, other, label) }
func (b *extractionBible) Unrelate(id, other, label string) error {
	return b.s.Unrelate(id, other, label)
}
func (b *extractionBible) Delete(id string) error { return b.s.Delete(id) }

func (b *extractionBible) CorrectCue(cueID, speakerID string) error {
	return b.s.CorrectCue(cueID, speakerID)
}

func (b *extractionBible) RestoreCue(cue apply.Cue) error {
	state := CueState{SpeakerSource: cue.Source, Corrected: cue.Corrected, Reason: cue.Reason}
	if cue.SpeakerID != "" {
		state.SpeakerEntityID = &cue.SpeakerID
	}
	if state.SpeakerSource == "" {
		state.SpeakerSource = "unknown"
	}
	return b.s.RestoreCue(cue.ID, state)
}

// entry finds one entry and the position of a name in it (nil for the entry itself).
func (b *extractionBible) entry(id, alias string) (apply.Entry, *int, error) {
	entries, err := b.Entries()
	if err != nil {
		return apply.Entry{}, nil, err
	}
	for _, e := range entries {
		if e.ID != id {
			continue
		}
		if alias == "" {
			return e, nil, nil
		}
		i := slices.Index(e.Aliases, alias)
		if i < 0 {
			return e, nil, fmt.Errorf("the entry has no name %q", alias)
		}
		return e, &i, nil
	}
	return apply.Entry{}, nil, fmt.Errorf("there is no entry %q", id)
}

func (b *extractionBible) Flag(id, alias string) error {
	if alias == "" {
		return b.s.FlagReview(id, nil) // it finds the entry itself: no second read of the whole Story Bible for a new entry
	}
	_, index, err := b.entry(id, alias)
	if err != nil {
		return err
	}
	return b.s.FlagReview(id, index)
}

// Unflag clears one flag. Clearing the entry's own flag keeps the flags of its names: mark-reviewed with no name clears them all, so they
// are put back.
func (b *extractionBible) Unflag(id, alias string) error {
	e, index, err := b.entry(id, alias)
	if err != nil {
		return err
	}
	if alias != "" {
		return b.s.MarkReviewed(id, index)
	}
	if err := b.s.MarkReviewed(id, nil); err != nil {
		return err
	}
	for _, flagged := range e.FlaggedAliases {
		if err := b.Flag(id, flagged); err != nil {
			return err
		}
	}
	return nil
}
