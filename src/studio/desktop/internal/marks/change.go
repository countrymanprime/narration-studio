package marks

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// Change gives a mark another type or other opening text, in place: it keeps its id, its replies with their times, and the
// time it was made. A type that asks needs its question and leaves a resolved question resolved; one that does not ask has
// no status. It is its own inverse.
func (s *Service) Change(id, typeKey, text string) (Resolved, error) {
	if s.config.Project == "" {
		return Resolved{}, errors.New("save the project first")
	}
	text, err := cleanText(text)
	if err != nil {
		return Resolved{}, err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	file, _, err := s.read()
	if err != nil {
		return Resolved{}, err
	}
	markType, ok := findType(file.Types, typeKey)
	if !ok {
		return Resolved{}, errKindGone
	}
	for index := range file.Marks {
		mark := &file.Marks[index]
		if mark.ID != id {
			continue
		}
		if markType.Asks && text == "" {
			return Resolved{}, errors.New("write the question first")
		}
		mark.Type, mark.Text = typeKey, text
		switch {
		case !markType.Asks:
			mark.Status = ""
		case mark.Status == "":
			mark.Status = StatusOpen
		}
		if err := s.write(file); err != nil {
			return Resolved{}, err
		}
		return resolve(*mark, s.manuscript()), nil
	}
	return Resolved{}, errMarkGone
}

// Restore puts a deleted mark back as it was: its id, its replies with their times, its status and the time it was made.
// It is refused when the mark is there already, its kind is gone, or it breaks the file's rules.
func (s *Service) Restore(mark Mark) (Resolved, error) {
	if s.config.Project == "" {
		return Resolved{}, errors.New("save the project first")
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	file, _, err := s.read()
	if err != nil {
		return Resolved{}, err
	}
	markType, ok := findType(file.Types, mark.Type)
	if !ok {
		return Resolved{}, errKindGone
	}
	// A kind that has begun to ask since the delete opens the mark, as saving the kinds does for the marks it finds.
	if markType.Asks && mark.Status == "" {
		mark.Status = StatusOpen
	}
	for _, other := range file.Marks {
		if other.ID == mark.ID {
			return Resolved{}, errors.New("that mark is already there")
		}
	}
	if mark.Thread == nil {
		mark.Thread = []Message{}
	}
	file.Marks = append(file.Marks, mark)
	if !validFile(file) {
		return Resolved{}, errors.New("that mark cannot be put back")
	}
	if err := s.write(file); err != nil {
		return Resolved{}, err
	}
	return resolve(mark, s.manuscript()), nil
}

// RestoreType puts a removed mark type back at index in the narrator's list, with the marks that were removed with it, ids,
// replies, times and status included: the inverse of a SaveTypes that removed it (#4531). removed is each mark as the narrator
// saw it then. It is all or nothing: refused, with nothing written, when the type or one of the marks is there again, its name
// has been taken, or the text under a mark that fitted has changed since.
func (s *Service) RestoreType(markType MarkType, index int, removed []Resolved) (Marks, error) {
	none := Marks{Types: []MarkType{}, Marks: []Resolved{}}
	if s.config.Project == "" {
		return none, errors.New("save the project first")
	}
	if err := checkType(markType); err != nil {
		return none, err
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	file, _, err := s.read()
	if err != nil {
		return none, err
	}
	for _, other := range file.Types {
		if other.Key == markType.Key {
			return none, errors.New("that kind of mark is already there")
		}
		if strings.EqualFold(other.Name, markType.Name) {
			return none, fmt.Errorf("another kind of mark is now called %s, so this one was not put back", other.Name)
		}
	}
	if len(file.Types) >= MaxTypes {
		return none, fmt.Errorf("a project can keep at most %d kinds of mark", MaxTypes)
	}
	if len(file.Marks)+len(removed) > MaxMarks {
		return none, fmt.Errorf("a project can keep at most %d marks", MaxMarks)
	}
	there := make(map[string]bool, len(file.Marks))
	for _, mark := range file.Marks {
		there[mark.ID] = true
	}
	book := s.manuscript()
	for _, was := range removed {
		mark := was.Mark
		if mark.Type != markType.Key {
			return none, errors.New("that mark is of another kind")
		}
		if there[mark.ID] {
			return none, errors.New("one of those marks is already there, so nothing was put back")
		}
		there[mark.ID] = true
		if !was.Stale && resolve(mark, book).Stale {
			return none, errors.New("the text has changed since, so nothing was put back")
		}
		if markType.Asks && mark.Status == "" {
			mark.Status = StatusOpen
		}
		if mark.Thread == nil {
			mark.Thread = []Message{}
		}
		file.Marks = append(file.Marks, mark)
	}
	at := min(max(index, 0), len(file.Types))
	file.Types = slices.Insert(slices.Clone(file.Types), at, markType)
	if !validFile(file) {
		return none, errors.New("those marks cannot be put back")
	}
	if err := s.write(file); err != nil {
		return none, err
	}
	return answer(file, book), nil
}
