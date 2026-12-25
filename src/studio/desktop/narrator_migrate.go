package main

import (
	"fmt"
	"strings"

	"desktop/internal/hostlog"
	"desktop/internal/persist"
	"desktop/internal/project"
	"desktop/internal/settings"
)

// The narrator name used to have two stores: the Narrator name setting (General.narrator_name, all projects plus one project's
// override) and the project's own credits value (project.Manifest.Credits.Narrator), which won. There is one now, the setting
// (#4502). When a project opens, migrateNarratorName moves the credits value into it, so the credits keep the name they showed: a
// name equal to the all-projects one leaves the project with no override, another becomes the override. The old value is cleared
// only after the setting is written, so a run cut short, or a write refused, leaves it in use and tries again on the next open.
// The host log never gets a name.

// migrateNarratorName reports whether there was anything to move.
func migrateNarratorName(folder string, store *settings.Store, reporter *persist.Reporter) (bool, error) {
	manifest, ok, err := project.Load(reporter, folder)
	if err != nil || !ok || manifest == nil || manifest.Credits == nil || manifest.Credits.Narrator == "" {
		return false, err
	}
	name := strings.TrimSpace(manifest.Credits.Narrator)
	if name != "" {
		if err := saveProjectNarrator(store, name); err != nil {
			return true, err
		}
	}
	manifest.Credits.Narrator = ""
	return true, manifest.Save(folder)
}

// dropOldNarratorName clears a credits narrator value still waiting to be moved, once the narrator has set this project's name
// themselves: it would otherwise go on winning, and replace their choice at the next open.
func (h *Host) dropOldNarratorName() {
	folder := h.services().config.projectFolder
	manifest, ok, err := project.Load(h.persist, folder)
	if err != nil || !ok || manifest == nil || manifest.Credits == nil || manifest.Credits.Narrator == "" {
		return
	}
	manifest.Credits.Narrator = ""
	if err := manifest.Save(folder); err != nil {
		_ = h.log.Report("narrator_name_migration_failed", fmt.Sprintf("the credits' old narrator name could not be cleared: %v", err))
	}
}

// saveProjectNarrator makes name the one this project's credits use: no override when it is already the all-projects name, so the
// project keeps following that one, else this project's own.
func saveProjectNarrator(store *settings.Store, name string) error {
	if everywhere, _ := store.EffectiveGlobal("General", "narrator_name", ""); name == everywhere {
		return clearProjectNarrator(store)
	}
	return store.Save("General", "project", map[string]*string{"narrator_name": &name})
}

// clearProjectNarrator drops this project's own narrator name, if it has one.
func clearProjectNarrator(store *settings.Store) error {
	if _, own := store.Project("General")["narrator_name"]; !own {
		return nil
	}
	return store.Save("General", "project", map[string]*string{"narrator_name": nil})
}

// migrateNarratorNameOnOpen runs migrateNarratorName for the project configureLocked has just set the settings store to.
func migrateNarratorNameOnOpen(folder string, store *settings.Store, reporter *persist.Reporter, log *hostlog.Log) {
	if folder == "" || store == nil {
		return
	}
	switch moved, err := migrateNarratorName(folder, store, reporter); {
	case err != nil:
		_ = log.Report("narrator_name_migration_failed", fmt.Sprintf("the credits' narrator name was not moved to the Narrator name setting and is kept for the next open: %v", err))
	case moved:
		_ = log.Report("narrator_name_migrated", "the credits' narrator name was moved to the Narrator name setting")
	}
}
