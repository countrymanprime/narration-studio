package persist

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

// PreviousSuffix names the copy of a narrator's file as it was before the last save, kept beside it (`<name>.previous`).
const PreviousSuffix = ".previous"

// KeepPrevious copies the file at path to path+PreviousSuffix; a writer of NarratorData calls it just before it replaces the file.
// It copies and never moves, so a crash at any point leaves path whole. A current file that is not valid JSON is not copied, so
// damage never replaces a good copy. With no current file the copy is removed: the file was cleared, and what it held must not come
// back. A copy that fails is logged (a nil Reporter has no log) and the save goes on.
func (r *Reporter) KeepPrevious(path string) {
	unlock := lockPath(path)
	defer unlock()
	current, err := ReadFile(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		if err = os.Remove(path + PreviousSuffix); errors.Is(err, fs.ErrNotExist) {
			return
		}
	case err == nil:
		if !json.Valid(current) {
			return
		}
		err = WriteFile(path+PreviousSuffix, current, 0o600)
	}
	if err != nil {
		r.log("persisted_previous", fmt.Sprintf("the previous copy of %s could not be kept: %v", filepath.Base(path), err))
	}
}

// fallBack puts the previous copy of a narrator's file in place of a current one that did not decode (damaged), keeping the damaged
// bytes beside it first; false means there is no copy to use. path is never missing on the way, so a crash leaves either the damaged
// file, which the next read handles the same way, or the copy. A save that lands while this runs is read and kept, not replaced. A current file of a newer schema than the copy is never replaced by it.
func (r *Reporter) fallBack(path, what string, damaged []byte, decode func([]byte) error) (Outcome, bool) {
	previous, err := ReadFile(path + PreviousSuffix)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		// There is a copy and it cannot be read just now: touch neither file.
		r.log("persisted_corrupt", fmt.Sprintf("%s file %s is damaged and its previous copy could not be read: %v", what, filepath.Base(path), err))
		r.notify(fmt.Sprintf("Your %s file could not be read, and neither could its previous copy, so both were left where they are. Close whatever has them open, then reopen the project.", what))
		return Unreadable, true
	}
	if err != nil || versionOf(damaged) > versionOf(previous) || decode(previous) != nil {
		return 0, false
	}
	kept := r.keptName(path)
	err = WriteFile(kept, damaged, 0o600)
	if err == nil {
		// A writer does not take the path's lock (WriteFile, the sidecar), so look again just before replacing.
		current, readErr := ReadFile(path)
		if readErr == nil && !bytes.Equal(current, damaged) {
			if decode(current) == nil {
				// A copy of nothing keeps nothing; one with bytes stays, and the log says where.
				if len(damaged) == 0 {
					_ = os.Remove(kept)
				} else {
					r.log("persisted_corrupt", fmt.Sprintf("%s file %s was rewritten while it was being restored; what it held before is in %s", what, filepath.Base(path), filepath.Base(kept)))
				}
				return Loaded, true
			}
			return Unreadable, true
		}
		if err = readErr; err == nil {
			err = WriteFile(path, previous, 0o600)
		}
		if err != nil {
			_ = os.Remove(kept) // the damaged file is still at path; a copy per read would pile up
		}
	}
	if err != nil {
		r.log("persisted_corrupt", fmt.Sprintf("%s file %s is damaged and its previous copy could not be put in place: %v", what, filepath.Base(path), err))
		r.notify(fmt.Sprintf("Your %s file could not be read, and the previous copy could not be put in its place, so it was left where it is. Free some disk space or close whatever has it open, then reopen the project.", what))
		return Unreadable, true
	}
	r.log("persisted_corrupt", fmt.Sprintf("%s file %s is not readable; keeping it as %s and using the previous copy", what, filepath.Base(path), filepath.Base(kept)))
	r.notify(fmt.Sprintf("Your %s file could not be read, so the previous copy was used instead. Your last changes may be missing. The damaged file was kept as %s next to the original.", what, filepath.Base(kept)))
	return Loaded, true
}

// versionOf is the schema version a file states, under any of the names the app's files use; 0 for none or for bytes that are not JSON.
func versionOf(raw []byte) float64 {
	var document map[string]any
	_ = json.Unmarshal(raw, &document)
	for _, key := range []string{"schemaVersion", "schema_version", "version"} {
		if version, ok := document[key].(float64); ok {
			return version
		}
	}
	return 0
}

// DropPrevious removes the copy of the file at path, for an action whose purpose is to remove what the file held.
func DropPrevious(path string) error {
	if err := os.Remove(path + PreviousSuffix); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}
