// Package bridge implements the versioned, file-based IPC contract with the
// REAPER Lua launcher. Its percent encoding deliberately matches Python's
// urllib.parse.quote(value, safe="") byte-for-byte.
package bridge

import (
	"desktop/internal/persist"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const ProtocolVersion = 1

func EncodeFields(fields []string) string {
	encoded := make([]string, len(fields))
	for index, field := range fields {
		encoded[index] = PercentEncode(field)
	}
	return strings.Join(encoded, "|")
}

func DecodeFields(line string) ([]string, error) {
	parts := strings.Split(strings.TrimRight(line, "\r\n"), "|")
	decoded := make([]string, len(parts))
	for index, part := range parts {
		value, err := percentDecode(part)
		if err != nil {
			return nil, err
		}
		decoded[index] = value
	}
	return decoded, nil
}

func PercentEncode(value string) string {
	const hex = "0123456789ABCDEF"
	var builder strings.Builder
	for _, byteValue := range []byte(value) {
		if byteValue >= 'a' && byteValue <= 'z' || byteValue >= 'A' && byteValue <= 'Z' || byteValue >= '0' && byteValue <= '9' || byteValue == '-' || byteValue == '.' || byteValue == '_' || byteValue == '~' {
			builder.WriteByte(byteValue)
			continue
		}
		builder.WriteByte('%')
		builder.WriteByte(hex[byteValue>>4])
		builder.WriteByte(hex[byteValue&0x0f])
	}
	return builder.String()
}

// Client is the host's end of one REAPER session directory: it sends commands and, through Subscribe and
// Dispatch, fans events out to the consumers that asked for them.
type Client struct {
	mu         sync.Mutex // guards counter (the command file names)
	sessionDir string
	// +checklocks:mu
	counter uint64
	// +checklocks:mu
	slow   slowState
	events events
	poll   fastPoll
	// remove deletes a command file; os.Remove, except in a test that needs a removal that fails.
	remove func(string) error
}

// restrictFolder is restrictToCurrentUser; a variable only so a test can make the call fail.
var restrictFolder = restrictToCurrentUser

func New(sessionDir string) (*Client, error) {
	if err := os.MkdirAll(filepath.Join(sessionDir, "commands"), 0o700); err != nil {
		return nil, fmt.Errorf("could not create bridge command directory: %w", err)
	}
	// 0o600 on the files means nothing on Windows, so the folder itself is locked to the current user (issue #240).
	if err := restrictFolder(sessionDir); err != nil {
		return nil, fmt.Errorf("could not secure the bridge folder: %w", err)
	}
	return &Client{sessionDir: sessionDir, counter: nextCommandNumber(filepath.Join(sessionDir, "commands"))}, nil
}

// nextCommandNumber is the number after the highest command file still in the folder, 0 when it holds none. A command an earlier client
// of this session left for REAPER to read (the record_stop behind an unconfirmed start, #4355) is then neither overwritten nor run after
// a newer one: REAPER reads the files in name order.
func nextCommandNumber(commands string) uint64 {
	entries, err := os.ReadDir(commands)
	if err != nil {
		return 0
	}
	var next uint64
	for _, entry := range entries {
		number, found := strings.CutSuffix(entry.Name(), ".cmd")
		if !found {
			continue
		}
		if value, err := strconv.ParseUint(number, 10, 64); err == nil && value >= next {
			next = value + 1
		}
	}
	return next
}

func (c *Client) Send(action string, fields []string) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	target := filepath.Join(c.sessionDir, "commands", fmt.Sprintf("%08d.cmd", c.counter))
	c.counter++
	values := append([]string{fmt.Sprint(ProtocolVersion), action}, fields...)
	temporary := target + ".tmp"
	if err := os.WriteFile(temporary, []byte(EncodeFields(values)+"\n"), 0o600); err != nil {
		return "", fmt.Errorf("could not write bridge command: %w", err)
	}
	release, drop := c.plan(action, c.counter, time.Now())
	if drop {
		// A dropped command (SlowLink.Drop) is sent as far as the host can tell and never reaches the DAW.
		_ = os.Remove(temporary)
		return target, nil
	}
	if !c.slow.closed && (len(c.slow.held) > 0 || time.Until(release) > 0) {
		if err := c.hold(temporary, target, release); err != nil {
			return "", fmt.Errorf("could not hold bridge command: %w", err)
		}
		return target, nil
	}
	if err := persist.Rename(temporary, target); err != nil {
		return "", fmt.Errorf("could not activate bridge command: %w", err)
	}
	return target, nil
}

// Retract takes back a command the host gave up on, by removing its command file. REAPER's bridge runs every file in the commands
// folder at its next tick and deletes each one it reads, so a REAPER that was busy, behind a dialog or slow would otherwise run, late,
// the cut, the recording or the gain change the host has already reported as not done. It answers whether the file was still there,
// which is to say REAPER had not taken the command; one REAPER already read cannot be taken back, and Retract says so by answering false.
func (c *Client) Retract(target string) bool {
	return c.retract(target) == retractRemoved
}

// retractResult is what taking a command file back found.
type retractResult int

const (
	// retractRemoved: the file was there and the host removed it, so REAPER had not read it (when it did not delete it yet).
	retractRemoved retractResult = iota
	// retractGone: the file was already gone: REAPER read and deleted it, or something else did.
	retractGone
	// retractFailed: the file could not be removed and may still be there (a read-only folder, a sharing violation); REAPER can still run it.
	retractFailed
)

func (c *Client) retract(target string) retractResult {
	remove := c.remove
	if remove == nil {
		remove = os.Remove
	}
	err := remove(target)
	switch {
	case err == nil:
		return retractRemoved
	case os.IsNotExist(err):
		return retractGone
	default:
		return retractFailed
	}
}

func percentDecode(value string) (string, error) {
	bytes := make([]byte, 0, len(value))
	for index := 0; index < len(value); index++ {
		if value[index] != '%' {
			bytes = append(bytes, value[index])
			continue
		}
		if index+2 >= len(value) {
			return "", fmt.Errorf("invalid percent escape")
		}
		hi, okHi := hexValue(value[index+1])
		lo, okLo := hexValue(value[index+2])
		if !okHi || !okLo {
			return "", fmt.Errorf("invalid percent escape")
		}
		bytes = append(bytes, hi<<4|lo)
		index += 2
	}
	return string(bytes), nil
}
func hexValue(value byte) (byte, bool) {
	if value >= '0' && value <= '9' {
		return value - '0', true
	}
	if value >= 'a' && value <= 'f' {
		return value - 'a' + 10, true
	}
	if value >= 'A' && value <= 'F' {
		return value - 'A' + 10, true
	}
	return 0, false
}
