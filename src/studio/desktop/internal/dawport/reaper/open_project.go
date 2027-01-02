package reaper

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
)

// projectOpener is the open_project role over bridge's open_project (narration_open_project.lua).
type projectOpener struct {
	actions *bridge.Actions
	allowed func(dawport.Capability) error
}

var _ dawport.ProjectOpener = projectOpener{}

const messageOpenOutdated = "The app's script in REAPER is older than this app and cannot open a project, so nothing was opened. Import the script again from this app's REAPER folder."

// OpenProject has REAPER bring projectFile in front. A refusal (the capability's own sentence, a recording or playback in progress, a
// file REAPER could not open) is Refused with nothing switched. Changed is false: no project is changed and there is no undo point.
func (o projectOpener) OpenProject(ctx context.Context, projectFile string) (dawport.Result, error) {
	if o.allowed != nil {
		if refused, ok := dawport.RefusedFrom(o.allowed(dawport.CapOpenProject)); ok {
			return refused, nil
		}
	}
	where, err := o.actions.OpenProject(ctx, projectFile)
	var refusal *bridge.RefusalError
	switch {
	case errors.Is(err, bridge.ErrScriptOutdated):
		return dawport.Refused(messageOpenOutdated), nil
	case errors.As(err, &refusal):
		return dawport.Refused(refusal.Sentence), nil
	case err != nil:
		return dawport.Result{}, err
	}
	name := filepath.Base(projectFile)
	if where == bridge.ProjectAlreadyInFront {
		return dawport.OK(fmt.Sprintf("%s is already open in REAPER.", name), false), nil
	}
	return dawport.OK(fmt.Sprintf("Opened %s in REAPER.", name), false), nil
}
