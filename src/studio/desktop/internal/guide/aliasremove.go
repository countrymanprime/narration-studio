package guide

import (
	"errors"
	"fmt"
	"slices"
	"sync"
)

// RemovedAlias is the answer of RemoveAlias: what RestoreAlias takes to put the name back.
type RemovedAlias struct {
	UndoID string `json:"undoId"`
}

// removedAlias is one alias as the file held it, with what its removal changed on the entry. It is kept in memory only, as long as the
// app's journal that undoes it, so nothing the file held is lost on the way to the page and back.
type removedAlias struct {
	project     string
	holders     nameHolders
	entity      string
	index       int
	alias       map[string]any
	flags       []string // every name flagged before the removal, in order
	hasState    bool
	reviewState any
}

// removedAliases is each name RemoveAlias took off, by its undo id. It is the package's, not a Service's: the host builds a new Service
// when the project's DAW changes, and the journal's Undo has to work after that too.
var removedAliases sync.Map

// nameHolders counts who has a name, whatever its case: the entry's other names, its own name, and every other entry. A restore is
// refused when a count has grown since the removal, so a name two places already shared still goes back.
type nameHolders struct {
	aliases, own, others int
	other                string // the own name of the last of the other entries, for the refusal
}

func holdersOf(document map[string]any, id, name string) nameHolders {
	var held nameHolders
	wanted := pythonLower(pythonStrip(name))
	is := func(value any) bool {
		text, _ := value.(string)
		return pythonLower(pythonStrip(text)) == wanted
	}
	for _, raw := range listOf(document["entities"]) {
		entity, _ := raw.(map[string]any)
		matches := 0
		for _, alias := range listOf(entity["aliases"]) {
			if record, _ := alias.(map[string]any); is(record["text"]) {
				matches++
			}
		}
		switch {
		case entity["id"] != id:
			if matches > 0 || is(entity["canonical_name"]) {
				held.others++
				held.other, _ = entity["canonical_name"].(string)
			}
		default:
			held.aliases = matches
			if is(entity["canonical_name"]) {
				held.own = 1
			}
		}
	}
	return held
}

// Each sentence follows the app's “name” was not put back: (or was not removed:). The app lets the step go for the first and for
// errEntryGone and errRemovalGone, by these words (UI: NEVER_PUT_BACK).
var (
	errAliasThere  = errors.New("it is already in the list")
	errAliasOwn    = errors.New("it is this entry's own name now")
	errEntryGone   = errors.New("the entry is no longer in the Story Bible.") //nolint:staticcheck // a sentence the narrator reads
	errRemovalGone = errors.New("that removal is not kept any more")
	errLockedPut   = errors.New("the entry is locked. Unlock it and undo again.") //nolint:staticcheck // a sentence the narrator reads
	errLockedTake  = errors.New("the entry is locked. Unlock it and try again.")  //nolint:staticcheck // a sentence the narrator reads
)

// RemoveAlias takes the name off the entry, marking the entry reviewed as any edit does, and keeps it for RestoreAlias.
func (s *Service) RemoveAlias(id, text string) (RemovedAlias, error) {
	var was removedAlias
	err := s.mutateInHost(func(document map[string]any) (bool, error) {
		_, entity, err := findEntity(document, id)
		if err != nil {
			return false, err
		}
		if truthy(entity["locked"]) {
			return false, errLockedTake
		}
		aliases := listOf(entity["aliases"])
		index := aliasIndexOf(aliases, text)
		if index < 0 {
			return false, errAliasNotFound
		}
		alias, _ := aliases[index].(map[string]any)
		name, _ := alias["text"].(string)
		_, flagged := entityReview(entity)
		state, hasState := entity["review_state"]
		was = removedAlias{project: s.project, entity: id, index: index, alias: alias, flags: flagged, hasState: hasState, reviewState: state}
		settleAliases(entity, slices.Delete(slices.Clone(aliases), index, index+1))
		entity["review_state"] = "reviewed"
		was.holders = holdersOf(document, id, name)
		return true, nil
	})
	if err != nil {
		return RemovedAlias{}, err
	}
	undoID := s.undoID()
	removedAliases.Store(undoID, was)
	return RemovedAlias{UndoID: undoID}, nil
}

// RestoreAlias puts a removed name back where it was, with everything it had, and answers its entry's id. It refuses, changing
// nothing, when the entry is gone or locked, or the name has since become one of its names, its own name or another entry's.
func (s *Service) RestoreAlias(undoID string) (string, error) {
	kept, ok := removedAliases.Load(undoID)
	if !ok || kept.(removedAlias).project != s.project {
		return "", errRemovalGone
	}
	was := kept.(removedAlias)
	name, _ := was.alias["text"].(string)
	err := s.mutateInHost(func(document map[string]any) (bool, error) {
		_, entity, err := findEntity(document, was.entity)
		if err != nil {
			return false, errEntryGone
		}
		if truthy(entity["locked"]) {
			return false, errLockedPut
		}
		aliases := listOf(entity["aliases"])
		switch now := holdersOf(document, was.entity, name); {
		case now.aliases > was.holders.aliases:
			return false, errAliasThere
		case now.own > was.holders.own:
			return false, errAliasOwn
		case now.others > was.holders.others:
			return false, fmt.Errorf("“%s” has that name now.", now.other) //nolint:staticcheck // a sentence the narrator reads
		}
		entry, flagged := entityReview(entity)
		entity["aliases"] = slices.Insert(slices.Clone(aliases), min(was.index, len(aliases)), deepCopy(was.alias))
		entity["occurrence_count"] = occurrenceCount(entity)
		if _, has := entity["review"]; has && slices.Contains(was.flags, name) {
			// The flags go back in the order they were in; one raised since follows them.
			ordered := []string{}
			for _, text := range was.flags {
				if text == name || slices.Contains(flagged, text) {
					ordered = append(ordered, text)
				}
			}
			for _, text := range flagged {
				if !slices.Contains(ordered, text) {
					ordered = append(ordered, text)
				}
			}
			setReview(entity, entry, ordered)
		}
		// The removal marked the entry reviewed; it goes back to what it was unless something else has changed it since.
		switch {
		case entity["review_state"] != "reviewed":
		case was.hasState:
			entity["review_state"] = was.reviewState
		default:
			delete(entity, "review_state")
		}
		return true, nil
	})
	// The Story Bible data was deleted: the entry is as gone as any.
	if errors.Is(err, errNoFile) {
		err = errEntryGone
	}
	if err != nil {
		return "", err
	}
	removedAliases.Delete(undoID)
	return was.entity, nil
}

// aliasIndexOf is the place of the name among the aliases, or -1: the name exactly as written first, so of two that differ only in
// case or padding the pressed one is taken, then whatever its case.
func aliasIndexOf(aliases []any, text string) int {
	if exact := slices.IndexFunc(aliases, func(raw any) bool {
		alias, _ := raw.(map[string]any)
		return alias["text"] == text
	}); exact >= 0 {
		return exact
	}
	wanted := pythonLower(pythonStrip(text))
	return slices.IndexFunc(aliases, func(raw any) bool {
		alias, _ := raw.(map[string]any)
		name, _ := alias["text"].(string)
		return pythonLower(name) == wanted
	})
}
