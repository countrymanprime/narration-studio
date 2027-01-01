package main

// sectionStarts is tracks.Project.SectionStarts for the open project; nil, as with no project to read, is 0 for every take.
type sectionStarts func(takeGUID, sourceFile string) float64

func (s sectionStarts) of(takeGUID, sourceFile string) float64 {
	if s == nil {
		return 0
	}
	return s(takeGUID, sourceFile)
}

// knownSections is tracks.Project.KnownSectionStarts for the open project; nil, as in a test with no sections, is a known 0.
type knownSections func(takeGUID, sourceFile string) (float64, bool)

// knownSectionsOf reads the linked REAPER project when first asked, as sectionStartsOf does; a project that cannot be read
// knows no take's section.
func knownSectionsOf(svc hostServices) knownSections {
	var read knownSections
	return func(takeGUID, sourceFile string) (float64, bool) {
		if read == nil {
			read = func(string, string) (float64, bool) { return 0, false }
			if project, state, _ := readLinksProject(svc); state == linksProjectReady {
				read = project.KnownSectionStarts()
			}
		}
		return read(takeGUID, sourceFile)
	}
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
