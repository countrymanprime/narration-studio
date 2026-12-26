package daw

import (
	"testing"

	"desktop/internal/bridge"
)

func TestAPreviewFeedTellsWhereThePreviewIsAndDropsWhatItCannotRead(t *testing.T) {
	feed := &PreviewFeed{}
	heard := []Preview{}
	line := func(fields ...string) bridge.Event { return bridge.Event{Tag: fields[0], Fields: fields} }
	good := line("FILE_PREVIEW_HEAD", "", "C:/Book/take.wav", "2.000000", "0.500000", "4.000000", "0")
	feed.Record(good) // nobody is told before a handler is set
	feed.OnPreview(func(p Preview) { heard = append(heard, p) })
	feed.Record(good)
	feed.Record(line("FILE_PREVIEW_HEAD", "", "C:/Book/take.wav", "2.000000", "4.000000", "4.000000", "1"))
	feed.Record(line("FILE_PREVIEW_HEAD", "", "C:/Book/take.wav", "2.000000", "x", "4.000000", "0"))
	feed.Record(line("FILE_PREVIEW_HEAD", "", "C:/Book/take.wav", "2.000000", "NaN", "4.000000", "0"))
	feed.Record(line("FILE_PREVIEW_HEAD", "", "C:/Book/take.wav"))
	want := []Preview{
		{Path: "C:/Book/take.wav", Start: 2, Elapsed: 0.5, Length: 4},
		{Path: "C:/Book/take.wav", Start: 2, Elapsed: 4, Length: 4, Over: true},
	}
	if len(heard) != len(want) || heard[0] != want[0] || heard[1] != want[1] {
		t.Fatalf("heard %+v, want %+v", heard, want)
	}
}
