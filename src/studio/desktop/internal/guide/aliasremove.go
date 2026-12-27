package guide

import (
	"errors"
	"slices"
)

// RemovedAlias is the answer of RemoveAlias: what RestoreAlias takes to put the name back.
type RemovedAlias struct {
	UndoID string `json:"undoId"`
}

// removedAlias is one alias as the file held it, with what its removal changed on the entry. It is kept in memory only, as long as the
// app's journal that undoes it, so nothing the file held is lost on the way to the page and back.
type removedAlias struct {
	entity      string
	index       int
	alias       map[string]any
	flagged     bool
	reviewState any
}

var errAliasThere = errors.New("it is already in the list")

// RemoveAlias takes the name off the entry, marking the entry reviewed as any edit does, and keeps it for RestoreAlias.
func (s *Service) RemoveAlias(id, text string) (RemovedAlias, error) {
	var was removedAlias
	err := s.mutateInHost(func(document map[string]any) (bool, error) {
		_, entity, err := findEntity(document, id)
		if err != nil {
			return false, err
		}
		if truthy(entity["locked"]) {
			return false, errEntityLocked
		}
		aliases := listOf(entity["aliases"])
		index := aliasIndexOf(aliases, text)
		if index < 0 {
			return false, errAliasNotFound
		}
		alias, _ := aliases[index].(map[string]any)
		name, _ := alias["text"].(string)
		_, flagged := entityReview(entity)
		was = removedAlias{entity: id, index: index, alias: alias, flagged: slices.Contains(flagged, name), reviewState: entity["review_state"]}
		settleAliases(entity, slices.Delete(slices.Clone(aliases), index, index+1))
		entity["review_state"] = "reviewed"
		return true, nil
	})
	if err != nil {
		return RemovedAlias{}, err
	}
	undoID := s.undoID()
	s.removedAliases.Store(undoID, was)
	return RemovedAlias{UndoID: undoID}, nil
}

// RestoreAlias puts a removed name back where it was, with everything it had, and answers its entry's id. It refuses, changing nothing,
// when the entry is locked or has the name again.
func (s *Service) RestoreAlias(undoID string) (string, error) {
	kept, ok := s.removedAliases.Load(undoID)
	if !ok {
		return "", errors.New("that removal is not kept any more")
	}
	was := kept.(removedAlias)
	name, _ := was.alias["text"].(string)
	err := s.mutateInHost(func(document map[string]any) (bool, error) {
		_, entity, err := findEntity(document, was.entity)
		if err != nil {
			return false, err
		}
		if truthy(entity["locked"]) {
			return false, errEntityLocked
		}
		aliases := listOf(entity["aliases"])
		if aliasIndexOf(aliases, name) >= 0 {
			return false, errAliasThere
		}
		entry, flagged := entityReview(entity)
		entity["aliases"] = slices.Insert(slices.Clone(aliases), min(was.index, len(aliases)), deepCopy(was.alias))
		entity["occurrence_count"] = occurrenceCount(entity)
		if _, has := entity["review"]; has && was.flagged {
			setReview(entity, entry, append(flagged, name))
		}
		// The removal marked the entry reviewed; it goes back to what it was unless something else has changed it since.
		if entity["review_state"] == "reviewed" && was.reviewState != nil {
			entity["review_state"] = was.reviewState
		}
		return true, nil
	})
	if err != nil {
		return "", err
	}
	s.removedAliases.Delete(undoID)
	return was.entity, nil
}

// aliasIndexOf is the place of the name among the aliases, whatever its case, or -1.
func aliasIndexOf(aliases []any, text string) int {
	wanted := pythonLower(pythonStrip(text))
	return slices.IndexFunc(aliases, func(raw any) bool {
		alias, _ := raw.(map[string]any)
		name, _ := alias["text"].(string)
		return pythonLower(name) == wanted
	})
}
