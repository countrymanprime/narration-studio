package reaper

import (
	"desktop/internal/bridge"
	"desktop/internal/daw"
	"desktop/internal/dawport"
)

// filePreviewer is the file_preview role: bridge's preview_file_range and stop_file_preview (narration_media_file.lua), and the positions the
// preview streams. Actions asks the capability itself before it sends a command.
type filePreviewer struct {
	*bridge.Actions
	feed *daw.PreviewFeed
}

var _ dawport.FilePreviewer = filePreviewer{}

// OnPreview sets the function told each FILE_PREVIEW_HEAD the bridge streams.
func (p filePreviewer) OnPreview(handler func(dawport.PreviewPosition)) { p.feed.OnPreview(handler) }
