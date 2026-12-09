package ingest

import (
	"strings"
	"testing"
)

func TestParseRupees(t *testing.T) {
	ok := map[string]int64{"147.3": 14730, "1,250.00": 125000, "99": 9900, "0.05": 5}
	for in, want := range ok {
		got, err := ParseRupees(in)
		if err != nil || got != want {
			t.Errorf("ParseRupees(%q) = %d, %v; want %d", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "-5", "1.234", "abc", "1e9", "999999999999"} {
		if _, err := ParseRupees(bad); err == nil {
			t.Errorf("ParseRupees(%q) should fail", bad)
		}
	}
}

func TestParseCSV(t *testing.T) {
	in := "\ufefftime,amount,direction,merchant,memo,ref\n" +
		"2026-12-01T10:00:00Z,147.30,debit,Swiggy,\"lunch, with team\",r1\n" +
		"2026-12-01,32000,credit,Stipend,,r2\n" +
		"bad-time,10,debit,X,,r3\n" +
		"2026-12-02 09:30,abc,debit,Y,,r4\n"
	txns, errs, err := ParseCSV(strings.NewReader(in), "u")
	if err != nil {
		t.Fatal(err)
	}
	if len(txns) != 2 || len(errs) != 2 {
		t.Fatalf("txns=%d errs=%d", len(txns), len(errs))
	}
	if txns[0].Amount != 14730 || txns[0].Memo != "lunch, with team" || txns[1].Direction != "credit" {
		t.Fatalf("parsed %+v", txns)
	}
}

func TestParseCSVNeedsColumns(t *testing.T) {
	if _, _, err := ParseCSV(strings.NewReader("a,b\n1,2\n"), "u"); err == nil {
		t.Fatal("expected missing column error")
	}
}
