package voicesample

import (
	"context"
	"crypto/sha256"
	"desktop/internal/persist"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"sort"

	"desktop/internal/editlog"
)

// view is one stored sample as the page gets it, its provenance checked against book and its clip against the file on disk.
func (s *Service) view(stored Stored, book Book) Sample {
	source := SourceView{ChapterID: stored.Source.ChapterID, Text: stored.Source.Text, StartKey: stored.Source.StartKey, EndKey: stored.Source.EndKey, State: SourceChapterMissing}
	for _, chapter := range book.Chapters {
		if chapter.ID != stored.Source.ChapterID {
			continue
		}
		source.ChapterTitle = chapter.Title
		source.State = SourceTextChanged
		if text, err := editlog.SpanText(book.editlog(), chapter.ID, stored.Source.StartKey, stored.Source.EndKey); err == nil && text == stored.Source.Text {
			source.State = SourceOK
		}
		break
	}
	sample := Sample{
		ID: stored.ID, CharacterID: stored.CharacterID, Label: stored.Label, Note: stored.Note, Primary: stored.Primary, CreatedAt: stored.CreatedAt,
		DurationMs: stored.Clip.DurationMs, Bytes: stored.Clip.Bytes, ClipState: s.clipSize(stored), Source: source,
	}
	if keptInDaw(stored) && stored.DawRegion != nil {
		daw, _, _, _ := s.dawRegion(stored)
		sample.Storage, sample.Daw = stored.Storage, &daw
		if stored.Storage == StorageDAW {
			sample.ClipState = ClipMissing
			if playable(daw.State) {
				sample.ClipState = ClipOK
			}
		}
	}
	return sample
}

// clipSize is the clip's state from a look at the file the id names: there, and of the saved size. The hash is checked by Clip.
func (s *Service) clipSize(stored Stored) ClipState {
	path, ok := ClipPath(s.config.Project, stored.ID)
	if !ok {
		return ClipMissing
	}
	info, err := os.Stat(path)
	switch {
	case err != nil || !info.Mode().IsRegular():
		return ClipMissing
	case info.Size() != stored.Clip.Bytes:
		return ClipSizeChanged
	}
	return ClipOK
}

// listOf is the answer for file's samples: sorted by character, then primary first, then newest (of two made at the same moment,
// the later in the file first).
func (s *Service) listOf(file storeFile) List {
	book := s.manuscript()
	order := make([]int, len(file.Samples))
	for index := range order {
		order[index] = index
	}
	sort.SliceStable(order, func(i, j int) bool {
		a, b := file.Samples[order[i]], file.Samples[order[j]]
		switch {
		case a.CharacterID != b.CharacterID:
			return a.CharacterID < b.CharacterID
		case a.Primary != b.Primary:
			return a.Primary
		case !a.CreatedAt.Equal(b.CreatedAt):
			return a.CreatedAt.After(b.CreatedAt)
		}
		return order[i] > order[j]
	})
	list := List{Samples: make([]Sample, 0, len(order)), Limits: Limits()}
	for _, index := range order {
		list.Samples = append(list.Samples, s.view(file.Samples[index], book))
	}
	list.Totals = Totals{Count: len(file.Samples), Bytes: totalBytes(file.Samples)}
	return list
}

// List returns every sample with its provenance and clip state, and what they add up to. It creates nothing.
func (s *Service) List() (List, error) {
	if s.config.Project == "" {
		return List{Samples: []Sample{}, Limits: Limits()}, nil
	}
	file, err := s.readStore()
	if err != nil {
		return List{}, err
	}
	return s.listOf(file), nil
}

// Update changes a sample's label, note and character. Moving it to a character who has no samples makes it that character's
// primary; moving a primary away promotes the newest sample the old character keeps. A move into a character who has twenty is
// refused.
func (s *Service) Update(id string, change Change) (Sample, error) {
	label, note, err := cleanText(change.Label, change.Note)
	if err != nil {
		return Sample{}, err
	}
	character, err := cleanCharacter(change.CharacterID)
	if err != nil {
		return Sample{}, err
	}
	if s.config.Project == "" {
		return Sample{}, errors.New("save the project first")
	}
	unlock := lockFile(storePath(s.config.Project))
	defer unlock()
	file, err := s.readStore()
	if err != nil {
		return Sample{}, err
	}
	index := indexOf(file.Samples, id)
	if index < 0 {
		return Sample{}, refuse(ReasonNotFound)
	}
	before := file.Samples[index]
	updated := before
	updated.Label, updated.Note = label, note
	if character != before.CharacterID {
		if countFor(file.Samples, character) >= MaxPerCharacter {
			return Sample{}, refuse(ReasonCharacterLimit)
		}
		updated.CharacterID = character
		updated.Merge = nil // moved by hand: an undo of the merge no longer owns it
		updated.Primary = countFor(file.Samples, character) == 0
	}
	if updated != before {
		file.Samples[index] = updated
		if before.Primary && updated.CharacterID != before.CharacterID {
			promoteNewest(file.Samples, before.CharacterID)
		}
		if err := s.writeStore(file); err != nil {
			return Sample{}, err
		}
	}
	return s.view(file.Samples[index], s.manuscript()), nil
}

// SetPrimary makes a sample its character's primary and every other sample of that character not. A sample that already is the
// only primary changes nothing and writes nothing.
func (s *Service) SetPrimary(id string) (List, error) {
	if s.config.Project == "" {
		return List{}, errors.New("save the project first")
	}
	unlock := lockFile(storePath(s.config.Project))
	defer unlock()
	file, err := s.readStore()
	if err != nil {
		return List{}, err
	}
	index := indexOf(file.Samples, id)
	if index < 0 {
		return List{}, ErrNotFound
	}
	changed := false
	for position := range file.Samples {
		if file.Samples[position].CharacterID != file.Samples[index].CharacterID {
			continue
		}
		if want := position == index; file.Samples[position].Primary != want {
			file.Samples[position].Primary = want
			changed = true
		}
	}
	if changed {
		if err := s.writeStore(file); err != nil {
			return List{}, err
		}
	}
	return s.listOf(file), nil
}

// Remove deletes a sample and its clip. A sample that is not there is not an error: Removed is then 0. Deleting a primary promotes
// the newest sample the character keeps.
//
// A sample kept in the DAW takes its region with it, once the store no longer holds the row and the store's lock is let go. A DAW that
// will not delete it (recording, a refusal, no answer, none connected) never fails the removal: the region stays, and the narrator is
// told so in a plain sentence.
func (s *Service) Remove(id string) (Removed, error) {
	removed, region, err := s.removeRow(id)
	if err != nil || removed.Removed == 0 {
		return removed, err
	}
	if why := s.dropRegion(context.Background(), region); why != "" {
		s.tellRegionsStay(1, why, false)
	}
	return removed, nil
}

// removeRow takes the sample's row and clip out under the store's lock and answers the region it was kept as, for Remove to delete.
func (s *Service) removeRow(id string) (Removed, *StoredRegion, error) {
	if s.config.Project == "" || !idPattern.MatchString(id) {
		return Removed{}, nil, nil
	}
	unlock := lockFile(storePath(s.config.Project))
	defer unlock()
	file, err := s.readStore()
	if err != nil {
		return Removed{}, nil, err
	}
	index := indexOf(file.Samples, id)
	if index < 0 {
		return Removed{}, nil, nil
	}
	gone := file.Samples[index]
	file.Samples = append(file.Samples[:index:index], file.Samples[index+1:]...)
	if gone.Primary {
		promoteNewest(file.Samples, gone.CharacterID)
	}
	if err := s.writeStore(file); err != nil {
		return Removed{}, nil, err
	}
	// The row is gone, so the sample is gone; a clip that will not delete is only a file nothing lists.
	if path, ok := ClipPath(s.config.Project, id); ok {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			s.config.Reporter.Warn("voice_sample_clip_left", fmt.Sprintf("clip %s.wav could not be deleted: %v", id, err))
		}
	}
	// A sample kept only in the DAW had no file, so its row's clip bytes are a size, not bytes the project held.
	freed := gone.Clip.Bytes
	if gone.Storage == StorageDAW {
		freed = 0
	}
	return Removed{Removed: 1, Bytes: freed}, gone.DawRegion, nil
}

// RemoveAll deletes every sample and every clip in the clips folder, a clip no row names included. The regions of samples kept in the
// DAW are deleted too (Remove says how a DAW that will not is told).
func (s *Service) RemoveAll() (Removed, error) {
	removed, regions, err := s.removeAllRows()
	if err != nil || removed.Removed == 0 {
		return removed, err
	}
	// A DAW that says no (recording, not connected, no answer) is not asked again for each of the others: thirty samples and a silent
	// DAW would otherwise hold the binding for thirty timeouts. The rest stay with the same reason, and the narrator is told once.
	ctx := context.Background()
	stay, why := 0, ""
	for position, region := range regions {
		if reason := s.dropRegion(ctx, region); reason != "" {
			stay, why = len(regions)-position, reason
			break
		}
	}
	s.tellRegionsStay(stay, why, false)
	return removed, nil
}

// removeAllRows empties the store and the clips folder under the store's lock and answers the regions the samples were kept as.
func (s *Service) removeAllRows() (Removed, []*StoredRegion, error) {
	if s.config.Project == "" {
		return Removed{}, nil, nil
	}
	unlock := lockFile(storePath(s.config.Project))
	defer unlock()
	file, err := s.readStore()
	if err != nil {
		return Removed{}, nil, err
	}
	removed := Removed{Removed: len(file.Samples), Bytes: totalBytes(file.Samples)}
	var regions []*StoredRegion
	for _, sample := range file.Samples {
		if sample.DawRegion != nil {
			regions = append(regions, sample.DawRegion)
		}
	}
	_, statErr := os.Stat(storePath(s.config.Project))
	if removed.Removed > 0 || statErr == nil {
		if err := s.writeStore(storeFile{SchemaVersion: Version, Samples: []Stored{}}); err != nil {
			return Removed{}, nil, err
		}
		if err := persist.DropPrevious(storePath(s.config.Project)); err != nil {
			return Removed{}, nil, err
		}
	}
	if err := os.RemoveAll(clipsDir(s.config.Project)); err != nil {
		s.config.Reporter.Warn("voice_sample_clip_left", fmt.Sprintf("the clips folder could not be deleted: %v", err))
	}
	return removed, regions, nil
}

// Clip locates a sample's audio for playback: the file the id names, only when it is the file that was saved (its size and its
// SHA-256 match the row). Any other state answers no path, so a changed or swapped file is never served. An id that is not stored is
// ErrNotFound.
func (s *Service) Clip(id string) (ClipFile, error) {
	if s.config.Project == "" || !idPattern.MatchString(id) {
		return ClipFile{}, ErrNotFound
	}
	file, err := s.readStore()
	if err != nil {
		return ClipFile{}, err
	}
	index := indexOf(file.Samples, id)
	if index < 0 {
		return ClipFile{}, ErrNotFound
	}
	stored := file.Samples[index]
	if stored.Storage == StorageDAW {
		data, err := s.dawAudio(stored)
		if errors.Is(err, errNoDawAudio) {
			return ClipFile{State: ClipMissing}, nil
		}
		if err != nil {
			return ClipFile{}, err
		}
		return ClipFile{Data: data, Bytes: int64(len(data)), State: ClipOK}, nil
	}
	path, _ := ClipPath(s.config.Project, id)
	if state := s.clipSize(stored); state != ClipOK {
		return ClipFile{State: state}, nil
	}
	handle, err := os.Open(path)
	if err != nil {
		return ClipFile{State: ClipMissing}, nil
	}
	defer func() { _ = handle.Close() }()
	hash := sha256.New()
	if _, err := io.Copy(hash, handle); err != nil {
		return ClipFile{}, fmt.Errorf("could not read the voice sample's audio: %w", err)
	}
	if hex.EncodeToString(hash.Sum(nil)) != stored.Clip.SHA256 {
		return ClipFile{State: ClipHashChanged}, nil
	}
	return ClipFile{Path: path, Bytes: stored.Clip.Bytes, State: ClipOK}, nil
}
