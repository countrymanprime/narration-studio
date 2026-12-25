package main

import (
	"slices"

	"desktop/internal/coverage"
	"desktop/internal/credits"
	"desktop/internal/manuscript"
	"desktop/internal/passagemap"
	"desktop/internal/recordedthrough"
	"desktop/internal/settings"
	"desktop/internal/teleprompter"
)

// recordedThroughs is the manuscript service's recorded-through provider: for every chapter, how far it is recorded
// (recordedthrough.Resolve) from its current Proof result, the stretches the Booth followed during takes (its reading
// file) and the recorded length the same payload carries. It only reads; a chapter nothing says is recorded is left out.
// It also names the chapters the host is sure have nothing recorded, so a page can tell that from "cannot say" (#3858).
// The same pass over the Proof results gives the recorded fractions, returned with it so the chapter list reads them once.
// text, when not nil, is the manuscript service whose loaded manuscript is read, so the file is not decoded again here.
func recordedThroughs(folder string, service *coverage.Service, store *settings.Store, text *manuscript.Service) manuscript.RecordedThroughs {
	return func(chapters []string, lengths map[string]manuscript.RecordedLength) manuscript.Recorded {
		if folder == "" {
			return manuscript.Recorded{}
		}
		var fractions map[string]float64
		var proof map[string][]coverage.ParagraphLine
		if service != nil && store != nil {
			fractions, proof = service.Current(coverageSettings(store).Alignment)
		}
		if text != nil {
			if data, err := text.Load(); err == nil {
				result := recordedThroughsIn(teleprompter.BookOf(folder, data), chapters, proof, lengths)
				keepTaken(folder, result)
				result.Fractions = fractions
				return result
			}
		}
		result := recordedThroughsFor(folder, chapters, proof, lengths)
		result.Fractions = fractions
		return result
	}
}

// recordedThroughsFor is the provider's rule over already-read results.
func recordedThroughsFor(folder string, chapters []string, proof map[string][]coverage.ParagraphLine, lengths map[string]manuscript.RecordedLength) manuscript.Recorded {
	book, ok := teleprompter.LoadBook(folder)
	if !ok {
		return manuscript.Recorded{Through: map[string]recordedthrough.Through{}}
	}
	result := recordedThroughsIn(book, chapters, proof, lengths)
	keepTaken(folder, result)
	return result
}

// keepTaken takes a chapter a take was marked in out of the "nothing recorded" ones: the Booth marks every take it keeps,
// also one whose listening it could not follow. A passage map that cannot be read leaves no chapter named.
func keepTaken(folder string, result manuscript.Recorded) {
	if len(result.Nothing) == 0 {
		return
	}
	taken, err := passagemap.New(passagemap.Config{Project: folder}).TakenChapters()
	if err != nil {
		clear(result.Nothing)
		return
	}
	for id := range taken {
		delete(result.Nothing, id)
	}
}

// recordedThroughsIn is recordedThroughsFor over a manuscript already read.
func recordedThroughsIn(book teleprompter.Book, chapters []string, proof map[string][]coverage.ParagraphLine, lengths map[string]manuscript.RecordedLength) manuscript.Recorded {
	result := manuscript.Recorded{Through: map[string]recordedthrough.Through{}, Nothing: map[string]bool{}}
	for _, id := range chapters {
		script, ok := book.Script(id)
		if !ok {
			continue
		}
		in := recordedthrough.Inputs{Script: scriptOf(script), WordsPerHour: credits.WordsPerFinishedHour}
		for _, line := range proof[id] {
			in.Proof = append(in.Proof, recordedthrough.Coverage{ID: line.ID, Tokens: line.Tokens, Present: line.Present})
		}
		if reading, err := book.Reading(id); err == nil && reading != nil && reading.Tokens == len(script.Tokens) {
			in.Booth = reading.Followed()
		}
		if length, known := lengths[id]; known && length.Unavailable == "" {
			seconds := length.Seconds
			in.RecordedSeconds = &seconds
		}
		if place := recordedthrough.Resolve(in); place != nil {
			result.Through[id] = *place
		} else if in.RecordedSeconds != nil && *in.RecordedSeconds <= 0 && !lengths[id].HasItems && !book.Followed(id) && !proofHeard(proof[id]) {
			// The saved track holds no item, and no take or check ever heard the chapter. A take followed while the DAW's project was
			// not saved leaves the track reading empty, so that alone is not "nothing".
			result.Nothing[id] = true
		}
	}
	return result
}

// proofHeard says whether the chapter's current check found any of its words in the audio.
func proofHeard(lines []coverage.ParagraphLine) bool {
	return slices.ContainsFunc(lines, func(line coverage.ParagraphLine) bool { return line.Present > 0 })
}

// scriptOf is a teleprompter script as the resolver counts it.
func scriptOf(script teleprompter.ChapterScript) recordedthrough.Script {
	out := recordedthrough.Script{Tokens: len(script.Tokens)}
	for i, id := range script.ParagraphIDs {
		if i+1 >= len(script.Breaks) {
			break
		}
		end := len(script.Tokens)
		if i+2 < len(script.Breaks) {
			end = script.Breaks[i+2]
		}
		start := script.Breaks[i+1]
		out.Paragraphs = append(out.Paragraphs, recordedthrough.Paragraph{ID: id, Start: start, Count: end - start})
	}
	return out
}
