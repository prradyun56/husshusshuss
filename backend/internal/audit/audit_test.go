package audit

import (
	"testing"
	"time"

	"saveguard/internal/model"
)

func chain(n int) []model.AuditEntry {
	var out []model.AuditEntry
	prev := Genesis
	for i := 0; i < n; i++ {
		e := Seal(model.AuditEntry{Seq: int64(i + 1), Time: time.Now(), UserID: "u", Event: "proposal_rejected", Rule: "per_txn_cap"}, prev)
		out = append(out, e)
		prev = e.Hash
	}
	return out
}

func TestVerifyIntactChain(t *testing.T) {
	if r := Verify(chain(5)); !r.OK || r.Entries != 5 {
		t.Fatalf("intact chain failed: %+v", r)
	}
}

func TestVerifyDetectsEdit(t *testing.T) {
	c := chain(5)
	c[2].Rule = "all_passed"
	if r := Verify(c); r.OK || r.BadSeq != 3 {
		t.Fatalf("edit not detected: %+v", r)
	}
}

func TestVerifyDetectsDeletion(t *testing.T) {
	c := chain(5)
	c = append(c[:1], c[2:]...)
	if r := Verify(c); r.OK {
		t.Fatal("deletion not detected")
	}
}

func TestFieldBoundariesMatter(t *testing.T) {
	a := Seal(model.AuditEntry{Time: time.Unix(0, 0), Event: "ab", Verdict: "c"}, Genesis)
	b := Seal(model.AuditEntry{Time: time.Unix(0, 0), Event: "a", Verdict: "bc"}, Genesis)
	if a.Hash == b.Hash {
		t.Fatal("hash ignores field boundaries")
	}
}
