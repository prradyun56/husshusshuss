package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"saveguard/internal/model"
	"saveguard/internal/store"
)

func newTestServer(t *testing.T) (*Server, http.Handler) {
	t.Helper()
	st := store.NewMemory()
	s := &Server{Store: st}
	return s, s.Router()
}

func do(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

const profile = `{"name":"Me","balance":2500000,"limits":{"min_balance":500000,"per_txn_cap":20000,"daily_cap":50000,"monthly_cap":500000,"overdraft_threshold":0.15,"approval_above":5000,"allowlist":[]}}`

func TestOwnAccountGoalAndBalance(t *testing.T) {
	s, h := newTestServer(t)
	if rec := do(t, h, "PUT", "/api/users/me", profile); rec.Code != 200 {
		t.Fatalf("create user %d %s", rec.Code, rec.Body)
	}
	rec := do(t, h, "POST", "/api/users/me/goals", `{"name":"Bike","target":3000000,"priority":1,"deadline":"2027-06-01","lock":"until_deadline"}`)
	if rec.Code != 200 {
		t.Fatalf("goal %d %s", rec.Code, rec.Body)
	}
	var g model.Goal
	_ = json.Unmarshal(rec.Body.Bytes(), &g)
	if g.Lock != model.LockDeadline {
		t.Fatalf("lock %q", g.Lock)
	}
	u, _ := s.Store.GetUser(context.Background(), "me")
	if len(u.Limits.Allowlist) != 1 || u.Limits.Allowlist[0] != g.Destination {
		t.Fatalf("vault not allowlisted: %v", u.Limits.Allowlist)
	}
	if rec := do(t, h, "POST", "/api/users/me/goals", `{"name":"X","target":100,"priority":1,"deadline":"2027-06-01","destination":"ACC-EVIL"}`); rec.Code != 200 {
		t.Fatalf("custom dest goal %d", rec.Code)
	}
	u, _ = s.Store.GetUser(context.Background(), "me")
	if slicesHas(u.Limits.Allowlist, "ACC-EVIL") {
		t.Fatal("custom destination must not be auto-allowlisted")
	}
	if rec := do(t, h, "POST", "/api/users/me/goals", `{"name":"Y","target":100,"priority":1,"deadline":"2027-06-01","lock":"forever"}`); rec.Code != 400 {
		t.Fatalf("bad lock accepted %d", rec.Code)
	}
	if rec := do(t, h, "POST", "/api/users/me/balance", `{"balance":1234500}`); rec.Code != 200 {
		t.Fatalf("balance %d %s", rec.Code, rec.Body)
	}
	u, _ = s.Store.GetUser(context.Background(), "me")
	if u.Balance != 1234500 {
		t.Fatalf("balance %d", u.Balance)
	}
	if rec := do(t, h, "POST", "/api/users/me/balance", `{"balance":-1}`); rec.Code != 400 {
		t.Fatalf("negative balance accepted %d", rec.Code)
	}
	if rec := do(t, h, "POST", "/api/users/me/balance", `{}`); rec.Code != 400 {
		t.Fatalf("missing balance accepted %d", rec.Code)
	}
	log, _ := s.Store.ListAudit(context.Background())
	if len(log) == 0 || log[len(log)-1].Event != "balance_set" {
		t.Fatal("balance change not audited")
	}
	rec = do(t, h, "GET", "/api/users/me/dashboard", "")
	if !strings.Contains(rec.Body.String(), `"available":false`) || !strings.Contains(rec.Body.String(), "locked until 1 Jun 2027") {
		t.Fatalf("dashboard lock view: %s", rec.Body)
	}
}

func TestLockCannotLoosenAfterSaving(t *testing.T) {
	s, h := newTestServer(t)
	do(t, h, "PUT", "/api/users/me", profile)
	rec := do(t, h, "POST", "/api/users/me/goals", `{"name":"Bike","target":3000000,"priority":1,"deadline":"2027-06-01","lock":"until_target"}`)
	var g model.Goal
	_ = json.Unmarshal(rec.Body.Bytes(), &g)
	if _, _, err := s.Store.ExecuteTransfer(context.Background(), model.Transfer{ID: "t1", IdempotencyKey: "k1", UserID: "me", GoalID: g.ID, ProposalID: "p1", Amount: 100}); err != nil {
		t.Fatal(err)
	}
	if rec := do(t, h, "PUT", "/api/users/me/goals/"+g.ID, `{"name":"Bike","target":3000000,"priority":1,"deadline":"2027-06-01","lock":"flexible"}`); rec.Code != 400 {
		t.Fatalf("lock loosened after saving: %d", rec.Code)
	}
	if rec := do(t, h, "PUT", "/api/users/me/goals/"+g.ID, `{"name":"Bike 2","target":3000000,"priority":1,"deadline":"2027-06-01","lock":"until_target"}`); rec.Code != 200 {
		t.Fatalf("rename with same lock: %d", rec.Code)
	}
}

func slicesHas(s []string, v string) bool {
	for _, x := range s {
		if x == v {
			return true
		}
	}
	return false
}
