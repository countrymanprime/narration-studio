package coverage

import "testing"

// A stored report is handed over for carrying answers only when an earlier version of the check made it.
func TestOutdatedAnswersOnlyAnEarlierVersionsReport(t *testing.T) {
	p, recordID, _, _ := summaryFixture(t)
	service := p.service(&fakeSidecar{})
	if _, ok := service.Outdated(recordID); ok {
		t.Fatal("a current check's report was answered")
	}
	record, ok := service.ledger.Get(recordID)
	if !ok {
		t.Fatal("no record")
	}
	record.ID, record.AnalyzerVersion = "", "1"
	old, err := service.ledger.Write(record)
	if err != nil {
		t.Fatal(err)
	}
	stored, _ := service.results.read(recordID)
	stored.RecordID = old.ID
	if err := service.results.write(stored); err != nil {
		t.Fatal(err)
	}
	if report, ok := service.Outdated(old.ID); !ok || len(report.Paragraphs) != len(stored.Report.Paragraphs) {
		t.Fatalf("Outdated() = %+v, %v", report, ok)
	}
	if _, ok := service.Outdated("no-such-record"); ok {
		t.Fatal("a record that is not there was answered")
	}
}
