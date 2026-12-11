package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"buckme/internal/agentclient"
	"buckme/internal/engine"
	"buckme/internal/model"
	"buckme/internal/store"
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

func TestWithdrawRespectsLocks(t *testing.T) {
	s, h := newTestServer(t)
	ctx := context.Background()
	do(t, h, "PUT", "/api/users/me", profile)
	mk := func(body string) model.Goal {
		rec := do(t, h, "POST", "/api/users/me/goals", body)
		var g model.Goal
		_ = json.Unmarshal(rec.Body.Bytes(), &g)
		return g
	}
	flex := mk(`{"name":"Flex","target":100000,"priority":1,"deadline":"2027-06-01","lock":"flexible"}`)
	locked := mk(`{"name":"PS5","target":100000,"priority":1,"deadline":"2099-06-01","lock":"until_deadline"}`)
	for i, g := range []model.Goal{flex, locked} {
		if _, _, err := s.Store.ExecuteTransfer(ctx, model.Transfer{ID: "s" + g.ID, IdempotencyKey: "k" + g.ID, UserID: "me", GoalID: g.ID, Amount: 5000 + int64(i), Time: time.Now(), Kind: model.TransferSave}); err != nil {
			t.Fatal(err)
		}
	}
	if rec := do(t, h, "POST", "/api/users/me/goals/"+locked.ID+"/withdraw", `{"amount":1000,"request_id":"req-locked-1"}`); rec.Code != 409 || !strings.Contains(rec.Body.String(), "goal_locked") {
		t.Fatalf("locked goal withdraw: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, h, "POST", "/api/users/me/goals/"+flex.ID+"/withdraw", `{"amount":9999,"request_id":"req-too-much"}`); rec.Code != 409 {
		t.Fatalf("over-withdraw: %d", rec.Code)
	}
	if rec := do(t, h, "POST", "/api/users/me/goals/"+flex.ID+"/withdraw", `{"amount":2000,"request_id":"short"}`); rec.Code != 400 {
		t.Fatalf("missing request id: %d", rec.Code)
	}
	for i := 0; i < 2; i++ {
		if rec := do(t, h, "POST", "/api/users/me/goals/"+flex.ID+"/withdraw", `{"amount":2000,"request_id":"req-flex-1"}`); rec.Code != 200 {
			t.Fatalf("flex withdraw %d: %d %s", i, rec.Code, rec.Body)
		}
	}
	goals, _ := s.Store.ListGoals(ctx, "me")
	for _, g := range goals {
		if g.ID == flex.ID && g.Saved != 3000 {
			t.Fatalf("double tap withdrew twice: saved %d", g.Saved)
		}
		if g.ID == locked.ID && g.Saved != 5001 {
			t.Fatalf("locked goal changed: %d", g.Saved)
		}
	}
	saved, _ := s.Store.SavedBetween(ctx, "me", time.Unix(0, 0), time.Now().Add(time.Hour))
	if saved != 10001 {
		t.Fatalf("withdrawals must not count toward saving caps: %d", saved)
	}
	log, _ := s.Store.ListAudit(ctx)
	var rejected, executed int
	for _, e := range log {
		if e.Event == "withdrawal" && e.Verdict == "rejected" {
			rejected++
		}
		if e.Event == "withdrawal" && e.Verdict == "executed" {
			executed++
		}
	}
	if rejected != 2 || executed != 1 {
		t.Fatalf("audit rejected=%d executed=%d", rejected, executed)
	}
}

func TestGoalWithSavingsCannotBeDeleted(t *testing.T) {
	s, h := newTestServer(t)
	ctx := context.Background()
	do(t, h, "PUT", "/api/users/me", profile)
	rec := do(t, h, "POST", "/api/users/me/goals", `{"name":"PS5","target":100000,"priority":1,"deadline":"2099-06-01","lock":"until_deadline"}`)
	var g model.Goal
	_ = json.Unmarshal(rec.Body.Bytes(), &g)
	if _, _, err := s.Store.ExecuteTransfer(ctx, model.Transfer{ID: "s1", IdempotencyKey: "k1", UserID: "me", GoalID: g.ID, Amount: 5000, Time: time.Now(), Kind: model.TransferSave}); err != nil {
		t.Fatal(err)
	}
	if rec := do(t, h, "DELETE", "/api/users/me/goals/"+g.ID, ""); rec.Code != 409 {
		t.Fatalf("deleted a goal holding savings: %d", rec.Code)
	}
	empty := do(t, h, "POST", "/api/users/me/goals", `{"name":"Empty","target":100,"priority":1,"deadline":"2099-06-01"}`)
	_ = json.Unmarshal(empty.Body.Bytes(), &g)
	if rec := do(t, h, "DELETE", "/api/users/me/goals/"+g.ID, ""); rec.Code != 204 {
		t.Fatalf("empty goal delete: %d", rec.Code)
	}
}

type stubSMS struct{}

func (stubSMS) ParseSMS(context.Context, string) (agentclient.SMSResult, error) {
	return agentclient.SMSResult{Amount: 25000, Direction: model.Debit, Merchant: "ATM"}, nil
}

type downAgent struct{}

func (downAgent) Propose(context.Context, engine.ProposeRequest) (engine.ProposeResponse, error) {
	return engine.ProposeResponse{}, errors.New("down")
}

func (downAgent) Explain(context.Context, engine.ExplainRequest) (string, error) {
	return "", errors.New("down")
}

func TestSMSWithoutRefIsBookedOnce(t *testing.T) {
	st := store.NewMemory()
	h := (&Server{Store: st, Engine: engine.New(st, downAgent{}), SMS: stubSMS{}}).Router()
	do(t, h, "PUT", "/api/users/me", profile)
	for i := 0; i < 2; i++ { // the phone retries after a timeout
		if rec := do(t, h, "POST", "/api/users/me/sms", `{"text":"Rs 250 withdrawn at ATM"}`); rec.Code != 200 {
			t.Fatalf("sms %d: %d %s", i, rec.Code, rec.Body)
		}
	}
	do(t, h, "POST", "/api/users/me/sms", `{"text":"Rs 250 withdrawn at ATM on 10 Dec"}`)
	u, _ := st.GetUser(context.Background(), "me")
	if u.Balance != 2500000-2*25000 {
		t.Fatalf("balance %d: retry double-booked or distinct SMS dropped", u.Balance)
	}
}

func TestMandateEndpointValidatesAuditsAndSurvivesProfileEdits(t *testing.T) {
	s, h := newTestServer(t)
	do(t, h, "PUT", "/api/users/me", profile)
	if rec := do(t, h, "PUT", "/api/users/me/mandate", `{"active":true,"max_per_save":5000,"daily_max":1000,"monthly_max":9000,"min_free":0,"goals":[]}`); rec.Code != 400 {
		t.Fatalf("per save above daily must be refused: %d", rec.Code)
	}
	if rec := do(t, h, "PUT", "/api/users/me/mandate", `{"active":true,"max_per_save":5000,"daily_max":10000,"monthly_max":90000,"min_free":0,"goals":["nope"]}`); rec.Code != 400 {
		t.Fatalf("unknown goal must be refused: %d", rec.Code)
	}
	if rec := do(t, h, "PUT", "/api/users/me/mandate", `{"active":true,"max_per_save":5000,"daily_max":10000,"monthly_max":90000,"min_free":20000,"goals":[]}`); rec.Code != 200 {
		t.Fatalf("grant: %d %s", rec.Code, rec.Body)
	}
	do(t, h, "PUT", "/api/users/me", profile)
	u, _ := s.Store.GetUser(context.Background(), "me")
	if u.Limits.Mandate == nil || !u.Limits.Mandate.Active || u.Limits.Mandate.MaxPerSave != 5000 {
		t.Fatalf("editing the profile must not change the mandate: %+v", u.Limits.Mandate)
	}
	do(t, h, "PUT", "/api/users/me/mandate", `{"active":false,"max_per_save":0,"daily_max":0,"monthly_max":0,"min_free":0,"goals":[]}`)
	log, _ := s.Store.ListAudit(context.Background())
	got := []string{}
	for _, e := range log {
		if strings.HasPrefix(e.Event, "mandate_") {
			got = append(got, e.Event)
		}
	}
	if strings.Join(got, ",") != "mandate_granted,mandate_revoked" {
		t.Fatalf("audit = %v", got)
	}
}
