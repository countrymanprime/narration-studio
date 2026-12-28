package marks

import (
	"testing"
)

func TestChangeKeepsIDRepliesAndTimes(t *testing.T) {
	project, book := t.TempDir(), alice()
	service := newService(t, project, &book)
	mark := mustAdd(t, service, "c1", "p1", 0, 5, "stress", "")
	replied, err := service.Reply(mark.ID, "you", "a reply")
	if err != nil {
		t.Fatal(err)
	}
	asked, err := service.Change(mark.ID, "ask", "Is this right?")
	if err != nil {
		t.Fatal(err)
	}
	if asked.ID != mark.ID || asked.Status != StatusOpen || asked.Thread[0].At != replied.Thread[0].At || !asked.CreatedAt.Equal(mark.CreatedAt) {
		t.Fatalf("Change to a query: %+v", asked)
	}
	back, err := service.Change(mark.ID, "stress", "")
	if err != nil || back.Status != "" || back.Thread[0].At != replied.Thread[0].At {
		t.Fatalf("Change back: %+v, %v", back, err)
	}
	if _, err := service.Change(mark.ID, "ask", ""); err == nil {
		t.Fatal("a query needs its question")
	}
	if _, err := service.Change(mark.ID, "nope", ""); err != errKindGone {
		t.Fatalf("a kind that is not there: %v", err)
	}
	if _, err := service.Change("nope", "stress", ""); err != errMarkGone {
		t.Fatalf("a mark that is not there: %v", err)
	}
}

func TestRestoreOpensAMarkWhoseKindNowAsks(t *testing.T) {
	project, book := t.TempDir(), alice()
	service := newService(t, project, &book)
	mark := mustAdd(t, service, "c1", "p1", 0, 5, "stress", "")
	if _, err := service.Remove(mark.ID); err != nil {
		t.Fatal(err)
	}
	types := DefaultTypes()
	types[0].Asks = true
	if _, err := service.SaveTypes(types, false); err != nil {
		t.Fatal(err)
	}
	if back, err := service.Restore(mark.Mark); err != nil || back.Status != StatusOpen {
		t.Fatalf("Restore: %+v, %v", back, err)
	}
}

func TestRestorePutsTheMarkBackAsItWas(t *testing.T) {
	project, book := t.TempDir(), alice()
	service := newService(t, project, &book)
	mark := mustAdd(t, service, "c1", "p1", 0, 5, "stress", "n")
	replied, err := service.Reply(mark.ID, "you", "a reply")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.Remove(mark.ID); err != nil {
		t.Fatal(err)
	}
	back, err := service.Restore(replied.Mark)
	if err != nil || back.ID != mark.ID || back.Thread[0].At != replied.Thread[0].At || !back.CreatedAt.Equal(mark.CreatedAt) {
		t.Fatalf("Restore: %+v, %v", back, err)
	}
	if _, err := service.Restore(replied.Mark); err == nil {
		t.Fatal("a mark that is there is not put back twice")
	}
	broken := replied.Mark
	broken.ID, broken.End = "other", -1
	if _, err := service.Restore(broken); err == nil {
		t.Fatal("a mark that breaks the rules is refused")
	}
	gone := replied.Mark
	gone.ID, gone.Type = "another", "nope"
	if _, err := service.Restore(gone); err != errKindGone {
		t.Fatalf("a kind that is not there: %v", err)
	}
}
