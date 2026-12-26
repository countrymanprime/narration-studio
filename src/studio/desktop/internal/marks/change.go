package marks

import "errors"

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
