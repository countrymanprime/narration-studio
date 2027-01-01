package bridge

import (
	"context"
	"fmt"
)

// Where OpenProject found the project it brought in front.
const (
	ProjectAlreadyInFront = "front"
	ProjectInATab         = "tab"
	ProjectOpenedInNewTab = "new"
)

// OpenProject has REAPER bring projectFile, the project the app is linked to, in front (narration_open_project.lua): the tab that
// holds it, or a new tab. No open project is saved, closed or replaced. REAPER refuses while it records or plays, when the file is not
// there and when it cannot open it; each is a *RefusalError in the script's words.
func (a *Actions) OpenProject(ctx context.Context, projectFile string) (string, error) {
	if projectFile == "" {
		return "", fmt.Errorf("open_project needs the project file the app is linked to")
	}
	events, err := a.request(ctx, "open_project", []string{"OPENED"}, projectFile)
	if err != nil {
		return "", err
	}
	return events[len(events)-1].Fields[2], nil
}
