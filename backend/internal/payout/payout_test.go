package payout

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"buckme/internal/audit"
	"buckme/internal/model"
	"buckme/internal/store"
)

// fakeRazorpay dedups payouts by X-Payout-Idempotency, like the real API.
type fakeRazorpay struct {
	mu      sync.Mutex
	byKey   map[string]string
	status  map[string]string
	fail    bool
	bodies  []map[string]any
	created int
}

func (f *fakeRazorpay) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if u, p, ok := r.BasicAuth(); !ok || u != "rzp_test_abc" || p != "secret" {
		w.WriteHeader(401)
		return
	}
	if f.fail {
		w.WriteHeader(500)
		_, _ = w.Write([]byte(`{"error":{"code":"SERVER_ERROR","description":"down"}}`))
		return
	}
	if r.Method == http.MethodGet {
		id := strings.TrimPrefix(r.URL.Path, "/payouts/")
		_ = json.NewEncoder(w).Encode(map[string]string{"id": id, "status": f.status[id]})
		return
	}
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	f.bodies = append(f.bodies, body)
	key := r.Header.Get("X-Payout-Idempotency")
	id, ok := f.byKey[key]
	if !ok {
		f.created++
		id = "pout_fake" + string(rune('A'+f.created))
		f.byKey[key] = id
		f.status[id] = "processing"
	}
	_ = json.NewEncoder(w).Encode(map[string]string{"id": id, "status": f.status[id]})
}

func setup(t *testing.T) (*fakeRazorpay, *Razorpay, *store.Memory, model.Transfer) {
	t.Helper()
	f := &fakeRazorpay{byKey: map[string]string{}, status: map[string]string{}}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	rp, err := NewRazorpay("rzp_test_abc", "secret", "2323230000000000", "fa_save", "fa_withdraw")
	if err != nil {
		t.Fatal(err)
	}
	rp.BaseURL = srv.URL
	ctx := context.Background()
	st := store.NewMemory()
	_ = st.CreateUser(ctx, model.User{ID: "u1", Balance: 100000})
	_ = st.SaveGoal(ctx, model.Goal{ID: "g1", UserID: "u1", Name: "Trip", Target: 50000, Priority: 1})
	tr, _, err := st.ExecuteTransfer(ctx, model.Transfer{ID: "tr_1", IdempotencyKey: "txn:t1", Kind: model.TransferSave, UserID: "u1", GoalID: "g1", ProposalID: "p1", Amount: 1500, Time: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	return f, rp, st, tr
}

func TestSendStoresRefAndAudits(t *testing.T) {
	f, rp, st, tr := setup(t)
	ctx := context.Background()
	got, err := Sync(ctx, st, rp, tr, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if got.ProviderRef == "" || got.ProviderStatus != "processing" {
		t.Fatalf("got %+v", got)
	}
	b := f.bodies[0]
	if b["amount"] != float64(1500) || b["fund_account_id"] != "fa_save" || b["reference_id"] != "tr_1" || b["currency"] != "INR" {
		t.Fatalf("body %v", b)
	}
	stored, _ := st.GetTransfer(ctx, "u1", "tr_1")
	if stored.ProviderRef != got.ProviderRef {
		t.Fatalf("not stored: %+v", stored)
	}
	entries, _ := st.ListAudit(ctx)
	if len(entries) != 1 || entries[0].Event != "payout" || !audit.Verify(entries).OK {
		t.Fatalf("audit %+v", entries)
	}
	// Status refresh picks up a change made in the dashboard.
	f.status[got.ProviderRef] = "processed"
	got, err = Sync(ctx, st, rp, got, time.Now())
	if err != nil || got.ProviderStatus != "processed" {
		t.Fatalf("refresh: %+v %v", got, err)
	}
}

func TestRetrySameIdempotencyKeyPaysOnce(t *testing.T) {
	f, rp, _, tr := setup(t)
	ctx := context.Background()
	ref1, _, err1 := rp.Send(ctx, tr)
	ref2, _, err2 := rp.Send(ctx, tr)
	if err1 != nil || err2 != nil || ref1 != ref2 || f.created != 1 {
		t.Fatalf("refs %s %s created %d errs %v %v", ref1, ref2, f.created, err1, err2)
	}
	other := tr
	other.IdempotencyKey = "txn:t2"
	if ref3, _, _ := rp.Send(ctx, other); ref3 == ref1 {
		t.Fatal("different transfer reused a payout")
	}
}

func TestRefusesNonTestKeys(t *testing.T) {
	for _, k := range []string{"rzp_live_abc", "abc", ""} {
		if _, err := NewRazorpay(k, "s", "a", "f1", "f2"); err == nil {
			t.Fatalf("accepted %q", k)
		}
	}
	t.Setenv("RAZORPAY_KEY_ID", "")
	t.Setenv("RAZORPAY_KEY_SECRET", "")
	if p, err := FromEnv(); p != nil || err != nil {
		t.Fatalf("no keys should mean off, got %v %v", p, err)
	}
	t.Setenv("RAZORPAY_KEY_ID", "rzp_live_abc")
	t.Setenv("RAZORPAY_KEY_SECRET", "s")
	if _, err := FromEnv(); err == nil {
		t.Fatal("live key accepted from env")
	}
}

func TestFailureLeavesLedgerIntact(t *testing.T) {
	f, rp, st, tr := setup(t)
	f.fail = true
	ctx := context.Background()
	got, err := Sync(ctx, st, rp, tr, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if got.ProviderStatus != StatusFailed || got.ProviderRef != "" {
		t.Fatalf("got %+v", got)
	}
	goals, _ := st.ListGoals(ctx, "u1")
	ledger, _ := st.ListLedger(ctx, "u1", 0)
	if goals[0].Saved != 1500 || len(ledger) != 2 {
		t.Fatalf("ledger changed: saved %d entries %d", goals[0].Saved, len(ledger))
	}
	entries, _ := st.ListAudit(ctx)
	if len(entries) != 1 || entries[0].Verdict != "error" || !audit.Verify(entries).OK {
		t.Fatalf("audit %+v", entries)
	}
	// Once Razorpay is back, a retry sends with the same key and records the payout.
	f.fail = false
	got, err = Sync(ctx, st, rp, got, time.Now())
	if err != nil || got.ProviderRef == "" || f.created != 1 {
		t.Fatalf("retry: %+v %v created %d", got, err, f.created)
	}
}
