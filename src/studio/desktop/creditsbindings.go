package main

import (
	"desktop/internal/creditsid"
	"fmt"
	"strings"
	"time"

	"desktop/internal/credits"
	"desktop/internal/project"
	"desktop/internal/settings"
	"desktop/internal/teleprompter"
)

// Credits bindings: the
// user-level template library (h.creditTemplates, set once in NewHost, never
// swapped by a project switch, like h.recents), the current project's own
// token values (project.Manifest.Credits, read/written the same way
// dawlink.go reads/writes DawProjectFile), the global narrator default
// (General.narrator_name), suggestions from the imported manuscript, and one
// shared preview render so every surface renders the same way (credits.Render).

// CreditsTemplates lists the narrator's credit template library, seeding the
// shipped defaults on first use.
func (h *Host) CreditsTemplates() (string, error) {
	return encodeBinding(h.creditTemplates.List())
}

// CreditsSaveTemplate creates a template (id empty) or updates one in place
// (id set). kind is "opening", "closing" or "chapter_announcement".
func (h *Host) CreditsSaveTemplate(id, kind, name, body string) (string, error) {
	if kind != "opening" && kind != "closing" && kind != "chapter_announcement" {
		return "", fmt.Errorf("unsupported credit template kind %q", kind)
	}
	return encodeBinding(h.creditTemplates.Save(credits.Template{ID: id, Kind: kind, Name: name, Body: body}))
}

// CreditsDuplicateTemplate copies an existing template (including a shipped
// default) as a new, editable entry.
func (h *Host) CreditsDuplicateTemplate(id string) (string, error) {
	return encodeBinding(h.creditTemplates.Duplicate(id))
}

// CreditsDeleteTemplate removes a template from the library. The narrator
// owns this library, so a shipped default may be deleted like any other.
func (h *Host) CreditsDeleteTemplate(id string) (string, error) {
	return encodeBinding(nil, h.creditTemplates.Delete(id))
}

// CreditsProjectValues returns the current project's own credit token
// values and suggestions seeded from the
// imported manuscript's front matter and file metadata for any
// field the project has not set yet. It never writes anything: suggestions
// are for the narrator to accept or ignore. detected carries the same
// candidates with their source and confidence (additive; suggestions alone
// stays wire-compatible with what this always returned).
func (h *Host) CreditsProjectValues() (string, error) {
	svc := h.services()
	projectFolder := svc.config.projectFolder
	if projectFolder == "" {
		return "", fmt.Errorf("open a project before editing its credits values")
	}
	manifest, ok, err := project.Load(h.persist, projectFolder)
	if err != nil {
		return "", fmt.Errorf("could not read the project manifest: %w", err)
	}
	var values credits.Values
	if ok && manifest != nil && manifest.Credits != nil {
		values = *manifest.Credits
	}
	return encodeBinding(map[string]any{
		"values":      values,
		"suggestions": credits.SuggestFromManuscript(projectFolder),
		"detected":    credits.Detect(projectFolder),
	}, nil)
}

// CreditsSaveProjectValues saves this project's own credit token values onto
// the project manifest. The narrator name is not one of them: it is the Narrator name setting, and a value still waiting to be
// moved there (narrator_migrate.go) is kept as it is, by this and by Clear credits.
func (h *Host) CreditsSaveProjectValues(title, subtitle, author, series, bookNumber, copyrightText, year, copyrightHolder, publisher string) (string, error) {
	svc := h.services()
	projectFolder := svc.config.projectFolder
	if projectFolder == "" {
		return "", fmt.Errorf("open a project before saving its credits values")
	}
	manifest, ok, err := project.Load(h.persist, projectFolder)
	if err != nil {
		return "", fmt.Errorf("could not read the project manifest: %w", err)
	}
	if !ok || manifest == nil {
		manifest = project.New(svc.config.projectName, time.Now())
	}
	unmoved := ""
	if manifest.Credits != nil {
		unmoved = manifest.Credits.Narrator
	}
	manifest.Credits = &credits.Values{
		Title: title, Subtitle: subtitle, Author: author, Series: series, BookNumber: bookNumber,
		Copyright: copyrightText, Year: year, CopyrightHolder: copyrightHolder, Publisher: publisher, Narrator: unmoved,
	}
	if err := manifest.Save(projectFolder); err != nil {
		return "", fmt.Errorf("could not save the project's credits values: %w", err)
	}
	return encodeBinding(manifest.Credits, nil)
}

// CreditsChanged is whether the credits differ from what ships: the template library has a shipped template edited or deleted, or
// one added (credits.TemplateStore.Changed), or the open project has credits values of its own (credits.Values.IsSet). With no
// project open only the library counts. Settings > Changed reads it; it answers a JSON boolean and writes nothing. Reading the project's
// manifest (project.Load) can trigger persist's quarantine of a corrupt file, and with it the narrator's notice, as any read of it does.
func (h *Host) CreditsChanged() (string, error) {
	changed, err := h.creditTemplates.Changed()
	if err != nil {
		return "", err
	}
	if !changed {
		if folder := h.services().config.projectFolder; folder != "" {
			manifest, ok, err := project.Load(h.persist, folder)
			if err != nil {
				return "", fmt.Errorf("could not read the project manifest: %w", err)
			}
			changed = ok && manifest != nil && manifest.Credits != nil && manifest.Credits.IsSet()
		}
	}
	return encodeBinding(changed, nil)
}

// CreditsPreview renders text (a template body, or an unsaved draft the
// narrator is still editing) with this project's own credit values, falling
// back to the global narrator default for [Narrator], exactly as the
// estimate and the teleprompter render it (one renderer, credits.Render).
func (h *Host) CreditsPreview(body string) (string, error) {
	return encodeBinding(credits.Render(body, h.creditTokens()), nil)
}

// creditTokens is the token map every credits render uses: this project's own values, the global narrator default filling
// [Narrator] when the project has none. A project with no manifest (or none open) renders with no project values.
func (h *Host) creditTokens() map[string]string {
	svc := h.services()
	return h.creditTokensOf(svc.config.projectFolder, svc.settings)
}

// creditTokensOf is creditTokens for the project folder and settings store it is given, so a caller that captured them reads
// one project throughout. It calls nothing that takes a services() snapshot.
func (h *Host) creditTokensOf(projectFolder string, store *settings.Store) map[string]string {
	var values credits.Values
	if projectFolder != "" {
		if manifest, ok, err := project.Load(h.persist, projectFolder); err == nil && ok && manifest != nil && manifest.Credits != nil {
			values = *manifest.Credits
		}
	}
	narratorGlobal := ""
	if store != nil {
		narratorGlobal, _ = store.Effective("General", "narrator_name", "")
	}
	return values.Resolve(narratorGlobal)
}

// creditsScript is the opening or closing credits as the teleprompter reads them: the first template of
// that kind in the library (the same one the estimate times and the Manuscript entry shows), rendered with
// credits.Render exactly as CreditsPreview renders it. An unresolved token stays visible in the text rather than failing:
// the UI warns about it and Start stays allowed (owner decision 2026-09-23).
func (h *Host) creditsScript(kind string) (teleprompter.Script, error) {
	svc := h.services()
	return h.creditsScriptOf(svc.config.projectFolder, svc.settings, kind)
}

// creditsScriptOf is creditsScript for the project folder and settings store it is given: the coverage service's credits loader captures
// them when the project is set up, so a credits check still running after a switch is judged against its own project's rendered credits.
// It calls nothing that takes a services() snapshot.
func (h *Host) creditsScriptOf(projectFolder string, store *settings.Store, kind string) (teleprompter.Script, error) {
	title := creditsid.Title(kind)
	if title == "" {
		return teleprompter.Script{}, fmt.Errorf("the teleprompter reads opening or closing credits, not %q", kind)
	}
	templates, err := h.creditTemplates.List()
	if err != nil {
		return teleprompter.Script{}, fmt.Errorf("could not read the credits templates: %w", err)
	}
	for _, template := range templates {
		if template.Kind == kind {
			rendered := credits.Render(template.Body, h.creditTokensOf(projectFolder, store))
			return teleprompter.Script{ID: creditsid.ID(kind), Title: title, Text: rendered.Text}, nil
		}
	}
	return teleprompter.Script{}, fmt.Errorf("there is no %s template: add one in Settings > Credits", strings.ToLower(title))
}
