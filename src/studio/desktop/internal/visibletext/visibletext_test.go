package visibletext

import "testing"

func TestReadableNeedsSomethingThatDraws(t *testing.T) {
	for _, blank := range []string{"", "  ", "\u200b", "\u2060", "\u3164", "\u202e", "\u2800", "\ufe0f", "\u0301", "\ue000"} {
		if Readable(blank) {
			t.Errorf("%q draws nothing", blank)
		}
	}
	for _, name := range []string{"a", "7", "?", "\u200bPlace", "\u05d0", "\U0001f600"} {
		if !Readable(name) {
			t.Errorf("%q draws something", name)
		}
	}
}
