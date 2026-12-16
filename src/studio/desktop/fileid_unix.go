//go:build !windows

package main

import (
	"fmt"
	"os"
	"syscall"
)

// fileIdentity names the file itself, not its path: its device and inode, so a file replaced by another with the same size and
// modification time (a copy that keeps times, a restore) still changes the tracks stamp. "" where the platform gives none.
func fileIdentity(_ string, info os.FileInfo) string {
	if stat, ok := info.Sys().(*syscall.Stat_t); ok {
		return fmt.Sprintf("%d:%d", uint64(stat.Dev), uint64(stat.Ino)) //nolint:unconvert // the field widths differ by platform
	}
	return ""
}
