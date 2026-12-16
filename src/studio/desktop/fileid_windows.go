//go:build windows

package main

import (
	"fmt"
	"os"
	"syscall"
)

// fileIdentity names the file itself, not its path: its volume serial number and file index, so a file replaced by another with the
// same size and modification time still changes the tracks stamp. "" when the file cannot be opened for its information.
func fileIdentity(path string, _ os.FileInfo) string {
	name, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return ""
	}
	// Zero access and every share mode: nothing is read or locked, and a file REAPER has open can still be asked.
	handle, err := syscall.CreateFile(name, 0, syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE|syscall.FILE_SHARE_DELETE, nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		return ""
	}
	defer func() { _ = syscall.CloseHandle(handle) }()
	var data syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(handle, &data); err != nil {
		return ""
	}
	return fmt.Sprintf("%d:%d:%d", data.VolumeSerialNumber, data.FileIndexHigh, data.FileIndexLow)
}
