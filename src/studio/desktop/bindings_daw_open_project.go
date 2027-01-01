package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/persist"
	"desktop/internal/project"
)

const (
	openProjectNoLinkSentence    = "This project is not linked to a REAPER project file, so there is nothing to open."
	openProjectMissingSentence   = "%s is not where it was: %s."
	openProjectNoAnswerSentence  = "%s did not answer, so nothing was opened."
	openProjectLateSentence      = "%s has not said the project is open yet. Answer anything it is asking there."
	openProjectNotDoneSentence   = "%s could not open the project: %s."
	openProjectNoAdapterSentence = "%s is not connected to this app, so nothing was opened."
)

// DawOpenProject has the DAW bring the project this app is linked to in front, on the narrator's click (#5053): with another project in
// front the narrator need not go to the DAW. It saves, closes and changes no project. It answers a DawResult: a link whose file is gone
// is refused with code file_missing and where it was, no answer with code no_answer (unconfirmed when the DAW took the command and may still do it), and everything else in the DAW's own sentence. The
// host sends the file it is linked to, never one the page names, and nothing else in the host calls it.
func (h *Host) DawOpenProject() (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), writeCommandTimeout)
	defer cancel()
	run := h.runLog.Begin("open_project")
	path, missing := linkedProjectPlace(h.persist, svc.config.projectFolder)
	result, err := dawOpenProjectIn(ctx, readAloudAdapterName(svc), resolver.Support(dawport.CapOpenProject), svc.projectOpener, path, missing)
	endStackRun(run, result, err)
	return encodeBinding(result, err)
}

// linkedProjectPlace is the linked project file, or with its file gone where it was (missing). Both are "" with no link.
func linkedProjectPlace(reporter *persist.Reporter, folder string) (path, missing string) {
	if path = linkedProjectFile(reporter, folder); path != "" {
		return path, ""
	}
	manifest, ok, err := project.Load(reporter, folder)
	if err != nil || !ok || manifest == nil || manifest.DawProjectFile == nil {
		return "", ""
	}
	link := manifest.DawProjectFile
	if link.Absolute != "" {
		return "", link.Absolute
	}
	if link.Relative != "" {
		return "", filepath.Join(folder, link.Relative)
	}
	return "", ""
}

// dawOpenProjectIn is DawOpenProject with the launch's open_project support, the engine's role (nil with no live adapter) and the
// linked project (path, or missing when its file is gone) given. name is the engine's name for the sentences.
func dawOpenProjectIn(ctx context.Context, name string, support dawport.Support, opener dawport.ProjectOpener, path, missing string) (dawport.Result, error) {
	if !support.Available {
		return dawport.Refused(support.Message), nil
	}
	if missing != "" {
		result := dawport.Refused(fmt.Sprintf(openProjectMissingSentence, filepath.Base(missing), filepath.Dir(missing)))
		result.Code = dawport.CodeFileMissing
		return result, nil
	}
	if path == "" {
		return dawport.Refused(openProjectNoLinkSentence), nil
	}
	if opener == nil {
		return dawport.Refused(fmt.Sprintf(openProjectNoAdapterSentence, name)), nil
	}
	result, err := opener.OpenProject(ctx, path)
	if err != nil {
		return openProjectRefusal(name, err), nil
	}
	return result, nil
}

// coded is a refusal the page has its own next step for.
func coded(r dawport.Result, code string) dawport.Result {
	r.Code = code
	return r
}

// openProjectRefusal words an error the role returned rather than answered.
func openProjectRefusal(name string, err error) dawport.Result {
	if refused, ok := dawport.RefusedFrom(err); ok {
		return refused
	}
	switch {
	case errors.Is(err, bridge.ErrAnswerLate), errors.Is(err, context.DeadlineExceeded):
		// The DAW took the command and may still open the project: the next read settles it, not a second command.
		return coded(dawport.Refused(fmt.Sprintf(openProjectLateSentence, name)), dawport.CodeUnconfirmed)
	case errors.Is(err, bridge.ErrNoAnswer):
		return coded(dawport.Refused(fmt.Sprintf(openProjectNoAnswerSentence, name)), dawport.CodeNoAnswer)
	case errors.Is(err, bridge.ErrUnavailable):
		return dawport.Refused(fmt.Sprintf(openProjectNoAdapterSentence, name))
	}
	return dawport.Refused(fmt.Sprintf(openProjectNotDoneSentence, name, err.Error()))
}
