package main

// sectionStarts is tracks.Project.SectionStarts for the open project; nil, as with no project to read, is 0 for every take.
type sectionStarts func(takeGUID, sourceFile string) float64

func (s sectionStarts) of(takeGUID, sourceFile string) float64 {
	if s == nil {
		return 0
	}
	return s(takeGUID, sourceFile)
}

// sectionStartsOf reads the linked REAPER project for its takes' sections, when a caller first asks: the live read a caller
// makes before it refuses an unlinked chapter itself.
func sectionStartsOf(svc hostServices) sectionStarts {
	var read sectionStarts
	return func(takeGUID, sourceFile string) float64 {
		if read == nil {
			read = sectionStarts(func(string, string) float64 { return 0 })
			if project, state, _ := readLinksProject(svc); state == linksProjectReady {
				read = project.SectionStarts()
			}
		}
		return read(takeGUID, sourceFile)
	}
}
