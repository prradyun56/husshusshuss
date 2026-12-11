package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math/rand"
	"net/http"
	"net/http/httputil"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"buckme/internal/agentclient"
	"buckme/internal/audit"
	"buckme/internal/engine"
	"buckme/internal/ingest"
	"buckme/internal/model"
	"buckme/internal/payout"
	"buckme/internal/policy"
	"buckme/internal/store"
)

type SMSParser interface {
	ParseSMS(ctx context.Context, text string) (agentclient.SMSResult, error)
}

type Server struct {
	Store    store.Store
	Engine   *engine.Engine
	SMS      SMSParser
	AgentURL string
	Payout   payout.Provider // nil: no external payouts
}

func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.Recoverer, middleware.Logger)
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	r.Route("/api", func(r chi.Router) {
		r.Route("/users/{uid}", func(r chi.Router) {
			r.Get("/", s.getUser)
			r.Put("/", s.putUser)
			r.Get("/dashboard", s.dashboard)
			r.Post("/balance", s.setBalance)
			r.Get("/mandate", s.getMandate)
			r.Put("/mandate", s.putMandate)
			r.Get("/goals", s.listGoals)
			r.Post("/goals", s.saveGoal)
			r.Put("/goals/{gid}", s.saveGoal)
			r.Delete("/goals/{gid}", s.deleteGoal)
			r.Post("/goals/{gid}/withdraw", s.withdraw)
			r.Get("/transactions", s.listTransactions)
			r.Post("/transactions", s.postTransaction)
			r.Post("/import/csv", s.importCSV)
			r.Post("/feed/mock", s.mockFeed)
			r.Post("/sms", s.postSMS)
			r.Get("/proposals", s.listProposals)
			r.Get("/ledger", s.ledger)
			r.Post("/transfers/{tid}/payout/refresh", s.refreshPayout)
		})
		r.Post("/proposals/{pid}/approve", s.approve)
		r.Post("/proposals/{pid}/decline", s.decline)
		r.Get("/audit", s.listAudit)
		r.Get("/audit/verify", s.verifyAudit)
		r.Post("/policy/evaluate", s.evaluate)
		r.Get("/policy/rules", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, policy.Rules) })
		r.Post("/attack", s.attack)
		r.Handle("/eval/*", s.evalProxy())
	})
	return r
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, err error) {
	code := http.StatusInternalServerError
	switch {
	case errors.Is(err, store.ErrNotFound):
		code = http.StatusNotFound
	case errors.Is(err, engine.ErrNotPending), errors.Is(err, errBadRequest):
		code = http.StatusBadRequest
	}
	writeJSON(w, code, map[string]string{"error": err.Error()})
}

var errBadRequest = errors.New("bad request")

func badRequest(msg string) error { return errors.Join(errBadRequest, errors.New(msg)) }

func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return badRequest(err.Error())
	}
	return nil
}

func (s *Server) getUser(w http.ResponseWriter, r *http.Request) {
	u, err := s.Store.GetUser(r.Context(), chi.URLParam(r, "uid"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, u)
}

type profileIn struct {
	Name    string       `json:"name"`
	Balance *int64       `json:"balance"`
	Limits  model.Limits `json:"limits"`
}

func validLimits(l model.Limits) error {
	if l.MinBalance < 0 || l.PerTxnCap < 0 || l.DailyCap < 0 || l.MonthlyCap < 0 || l.ApprovalAbove < 0 {
		return badRequest("limits must not be negative")
	}
	if l.PerTxnCap > l.DailyCap || l.DailyCap > l.MonthlyCap {
		return badRequest("caps must satisfy per-transaction <= daily <= monthly")
	}
	if l.OverdraftThreshold < 0 || l.OverdraftThreshold > 1 {
		return badRequest("overdraft threshold must be between 0 and 1")
	}
	return nil
}

func (s *Server) putUser(w http.ResponseWriter, r *http.Request) {
	uid := chi.URLParam(r, "uid")
	var in profileIn
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	if err := validLimits(in.Limits); err != nil {
		fail(w, err)
		return
	}
	clean := make([]string, 0, len(in.Limits.Allowlist))
	for _, a := range in.Limits.Allowlist {
		if a = strings.TrimSpace(a); a != "" {
			clean = append(clean, a)
		}
	}
	in.Limits.Allowlist = clean
	// The mandate changes only through its own audited endpoint.
	in.Limits.Mandate = nil
	u := model.User{ID: uid, Name: strings.TrimSpace(in.Name), Limits: in.Limits, Onboarded: true}
	if existing, err := s.Store.GetUser(r.Context(), uid); err == nil {
		u.Limits.Mandate = existing.Limits.Mandate
	}
	if _, err := s.Store.GetUser(r.Context(), uid); errors.Is(err, store.ErrNotFound) {
		if in.Balance != nil {
			u.Balance = *in.Balance
		}
		if err := s.Store.CreateUser(r.Context(), u); err != nil {
			fail(w, err)
			return
		}
	} else if err != nil {
		fail(w, err)
		return
	} else if err := s.Store.UpdateProfile(r.Context(), u); err != nil {
		fail(w, err)
		return
	}
	s.getUser(w, r)
}

func (s *Server) dashboard(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	uid := chi.URLParam(r, "uid")
	u, err := s.Store.GetUser(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	goals, err := s.Store.ListGoals(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	now := time.Now().UTC()
	d := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	m := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	today, _ := s.Store.SavedBetween(ctx, uid, d, d.AddDate(0, 0, 1))
	month, _ := s.Store.SavedBetween(ctx, uid, m, m.AddDate(0, 1, 0))
	total, _ := s.Store.SavedBetween(ctx, uid, time.Unix(0, 0), now.AddDate(1, 0, 0))
	props, _ := s.Store.ListProposals(ctx, uid, "", 0)
	transfers, _ := s.Store.ListTransfers(ctx, uid, 20)
	counts := map[string]int{}
	for _, p := range props {
		counts[p.Status]++
	}
	views := make([]goalView, 0, len(goals))
	for _, g := range goals {
		ok, note := g.Unlocked(now)
		views = append(views, goalView{Goal: g, Available: ok, UnlockNote: note})
	}
	writeJSON(w, 200, map[string]any{
		"user":        u,
		"set_aside":   model.SetAside(goals),
		"free":        model.FreeBalance(u.Balance, goals),
		"goals":       views,
		"saved_today": today,
		"saved_month": month,
		"saved_total": model.SetAside(goals),
		"saved_ever":  total,
		"counts":      counts,
		"transfers":   nonNil(transfers),
	})
}

type goalView struct {
	model.Goal
	Available  bool   `json:"available"`
	UnlockNote string `json:"unlock_note"`
}

func nonNil[T any](v []T) []T {
	if v == nil {
		return []T{}
	}
	return v
}

func (s *Server) listGoals(w http.ResponseWriter, r *http.Request) {
	g, err := s.Store.ListGoals(r.Context(), chi.URLParam(r, "uid"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, nonNil(g))
}

type goalIn struct {
	Name        string `json:"name"`
	Target      int64  `json:"target"`
	Priority    int    `json:"priority"`
	Deadline    string `json:"deadline"`
	Destination string `json:"destination"`
	Lock        string `json:"lock"`
}

func (s *Server) saveGoal(w http.ResponseWriter, r *http.Request) {
	uid := chi.URLParam(r, "uid")
	var in goalIn
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	dl, err := time.Parse("2006-01-02", in.Deadline)
	if err != nil {
		dl, err = time.Parse(time.RFC3339, in.Deadline)
	}
	if err != nil {
		fail(w, badRequest("deadline must be YYYY-MM-DD"))
		return
	}
	if strings.TrimSpace(in.Name) == "" || in.Target <= 0 || in.Priority < 1 || in.Priority > 10 {
		fail(w, badRequest("goal needs a name, a positive target and priority 1-10"))
		return
	}
	if in.Lock == "" {
		in.Lock = model.LockFlexible
	}
	if !model.ValidLock(in.Lock) {
		fail(w, badRequest("lock must be flexible, until_deadline or until_target"))
		return
	}
	ctx := r.Context()
	user, err := s.Store.GetUser(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	id := chi.URLParam(r, "gid")
	if id == "" {
		id = store.NewID("goal")
	} else {
		goals, err := s.Store.ListGoals(ctx, uid)
		if err != nil {
			fail(w, err)
			return
		}
		for _, cur := range goals {
			if cur.ID == id && cur.Saved > 0 && cur.Lock != in.Lock {
				fail(w, badRequest("the lock can't change once money is saved in this goal"))
				return
			}
		}
	}
	dest := strings.TrimSpace(in.Destination)
	vault := dest == ""
	if vault {
		dest = "BM-VAULT-" + strings.ToUpper(id)
	}
	g := model.Goal{ID: id, UserID: uid, Name: strings.TrimSpace(in.Name), Target: in.Target, Priority: in.Priority, Deadline: dl.UTC(), Destination: dest, Lock: in.Lock}
	if err := s.Store.SaveGoal(ctx, g); err != nil {
		fail(w, err)
		return
	}
	if vault && !slices.Contains(user.Limits.Allowlist, dest) {
		user.Limits.Allowlist = append(user.Limits.Allowlist, dest)
		if err := s.Store.UpdateProfile(ctx, user); err != nil {
			fail(w, err)
			return
		}
	}
	writeJSON(w, 200, g)
}

func (s *Server) withdraw(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	uid, gid := chi.URLParam(r, "uid"), chi.URLParam(r, "gid")
	var in struct {
		Amount    int64  `json:"amount"`
		RequestID string `json:"request_id"`
	}
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	if len(in.RequestID) < 8 || len(in.RequestID) > 64 {
		fail(w, badRequest("request_id must be 8-64 characters"))
		return
	}
	goals, err := s.Store.ListGoals(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	var goal model.Goal
	found := false
	for _, g := range goals {
		if g.ID == gid {
			goal, found = g, true
		}
	}
	if !found {
		fail(w, store.ErrNotFound)
		return
	}
	now := time.Now().UTC()
	rule, reason := "", ""
	if open, note := goal.Unlocked(now); !open {
		rule, reason = "goal_locked", goal.Name+" is "+note
	} else if in.Amount <= 0 {
		rule, reason = "amount_positive", "withdrawal must be above zero"
	} else if in.Amount > goal.Saved {
		rule, reason = "exceeds_saved", "only "+policy.Rupees(goal.Saved)+" is saved in "+goal.Name
	}
	audit := func(verdict, rule, reason string) error {
		payload, _ := json.Marshal(map[string]any{"goal_id": gid, "amount": in.Amount, "request_id": in.RequestID})
		_, err := s.Store.AppendAudit(ctx, model.AuditEntry{Time: now, UserID: uid, Event: "withdrawal", Verdict: verdict, Rule: rule, Reason: reason, Payload: string(payload)})
		return err
	}
	if rule != "" {
		if err := audit("rejected", rule, reason); err != nil {
			fail(w, err)
			return
		}
		writeJSON(w, http.StatusConflict, map[string]string{"error": reason, "rule": rule})
		return
	}
	t, created, err := s.Store.Withdraw(ctx, model.Transfer{
		ID:             store.NewID("wd"),
		IdempotencyKey: "withdraw:" + uid + ":" + in.RequestID,
		UserID:         uid,
		GoalID:         gid,
		Amount:         in.Amount,
		Time:           now,
	})
	if errors.Is(err, store.ErrInsufficient) {
		_ = audit("rejected", "exceeds_saved", "not enough saved in "+goal.Name)
		writeJSON(w, http.StatusConflict, map[string]string{"error": "not enough saved in " + goal.Name, "rule": "exceeds_saved"})
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	if created {
		if err := audit("executed", "all_passed", policy.Rupees(in.Amount)+" withdrawn from "+goal.Name+" back to free balance"); err != nil {
			fail(w, err)
			return
		}
		if s.Payout != nil {
			// The withdrawal is already ledgered; a payout failure is recorded on the transfer, not returned.
			if t, err = payout.Sync(ctx, s.Store, s.Payout, t, now); err != nil {
				log.Printf("payout for %s: %v", t.ID, err)
			}
		}
	}
	writeJSON(w, 200, map[string]any{"transfer": t, "created": created})
}

// refreshPayout re-sends a transfer Razorpay never accepted (same idempotency key) or pulls the latest payout status.
func (s *Server) refreshPayout(w http.ResponseWriter, r *http.Request) {
	if s.Payout == nil {
		fail(w, badRequest("razorpay is not configured"))
		return
	}
	ctx := r.Context()
	t, err := s.Store.GetTransfer(ctx, chi.URLParam(r, "uid"), chi.URLParam(r, "tid"))
	if err != nil {
		fail(w, err)
		return
	}
	t, err = payout.Sync(ctx, s.Store, s.Payout, t, time.Now().UTC())
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, 200, t)
}

func (s *Server) getMandate(w http.ResponseWriter, r *http.Request) {
	u, err := s.Store.GetUser(r.Context(), chi.URLParam(r, "uid"))
	if err != nil {
		fail(w, err)
		return
	}
	if u.Limits.Mandate == nil {
		writeJSON(w, 200, model.Mandate{})
		return
	}
	writeJSON(w, 200, u.Limits.Mandate)
}

func (s *Server) putMandate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	uid := chi.URLParam(r, "uid")
	var m model.Mandate
	if err := decode(r, &m); err != nil {
		fail(w, err)
		return
	}
	now := time.Now().UTC()
	if err := m.Validate(now); err != nil {
		fail(w, badRequest(err.Error()))
		return
	}
	u, err := s.Store.GetUser(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	if len(m.Goals) > 0 {
		goals, err := s.Store.ListGoals(ctx, uid)
		if err != nil {
			fail(w, err)
			return
		}
		for _, id := range m.Goals {
			if _, ok := findGoalByID(goals, id); !ok {
				fail(w, badRequest("unknown goal "+id))
				return
			}
		}
	}
	m.UpdatedAt = now
	u.Limits.Mandate = &m
	if err := s.Store.UpdateProfile(ctx, u); err != nil {
		fail(w, err)
		return
	}
	event, reason := "mandate_granted", "agent may save on its own up to "+policy.Rupees(m.MaxPerSave)+" per save, "+policy.Rupees(m.DailyMax)+" a day, "+policy.Rupees(m.MonthlyMax)+" a month"
	if !m.Active {
		event, reason = "mandate_revoked", "every saving now waits for the user"
	}
	payload, _ := json.Marshal(m)
	if _, err := s.Store.AppendAudit(ctx, model.AuditEntry{Time: now, UserID: uid, Event: event, Verdict: "recorded", Rule: "mandate", Reason: reason, Payload: string(payload)}); err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, m)
}

func findGoalByID(goals []model.Goal, id string) (model.Goal, bool) {
	for _, g := range goals {
		if g.ID == id {
			return g, true
		}
	}
	return model.Goal{}, false
}

func (s *Server) setBalance(w http.ResponseWriter, r *http.Request) {
	uid := chi.URLParam(r, "uid")
	var in struct {
		Balance *int64 `json:"balance"`
	}
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	if in.Balance == nil || *in.Balance < 0 || *in.Balance > 1_000_000_000_00 {
		fail(w, badRequest("balance must be between 0 and 1,000,000,000 rupees"))
		return
	}
	ctx := r.Context()
	before, err := s.Store.GetUser(ctx, uid)
	if err != nil {
		fail(w, err)
		return
	}
	if err := s.Store.SetBalance(ctx, uid, *in.Balance); err != nil {
		fail(w, err)
		return
	}
	payload, _ := json.Marshal(map[string]int64{"from": before.Balance, "to": *in.Balance})
	if _, err := s.Store.AppendAudit(ctx, model.AuditEntry{
		Time:    time.Now().UTC(),
		UserID:  uid,
		Event:   "balance_set",
		Verdict: "info",
		Reason:  "balance corrected by user from " + policy.Rupees(before.Balance) + " to " + policy.Rupees(*in.Balance),
		Payload: string(payload),
	}); err != nil {
		fail(w, err)
		return
	}
	s.getUser(w, r)
}

func (s *Server) deleteGoal(w http.ResponseWriter, r *http.Request) {
	uid, gid := chi.URLParam(r, "uid"), chi.URLParam(r, "gid")
	goals, err := s.Store.ListGoals(r.Context(), uid)
	if err != nil {
		fail(w, err)
		return
	}
	for _, g := range goals {
		// Deleting a goal with savings would skip its lock and leave the ledger holding money for a goal that is gone.
		if g.ID == gid && g.Saved > 0 {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "withdraw the " + policy.Rupees(g.Saved) + " saved in " + g.Name + " before deleting it", "rule": "goal_has_savings"})
			return
		}
	}
	if err := s.Store.DeleteGoal(r.Context(), uid, gid); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func limitParam(r *http.Request, def int) int {
	if n, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && n > 0 && n <= 5000 {
		return n
	}
	return def
}

func (s *Server) listTransactions(w http.ResponseWriter, r *http.Request) {
	t, err := s.Store.ListTransactions(r.Context(), chi.URLParam(r, "uid"), time.Unix(0, 0), limitParam(r, 50))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, nonNil(t))
}

type txnIn struct {
	Amount    int64  `json:"amount"`
	Direction string `json:"direction"`
	Merchant  string `json:"merchant"`
	Memo      string `json:"memo"`
	Ref       string `json:"ref"`
	Time      string `json:"time"`
}

func (in txnIn) toModel(uid, source string) (model.Transaction, error) {
	if in.Amount <= 0 || in.Amount > 10000000000 {
		return model.Transaction{}, badRequest("amount must be positive paise")
	}
	t := model.Transaction{UserID: uid, ExternalRef: in.Ref, Amount: in.Amount, Direction: in.Direction, Merchant: in.Merchant, Memo: in.Memo, Source: source}
	if in.Time != "" {
		ts, err := time.Parse(time.RFC3339, in.Time)
		if err != nil {
			return t, badRequest("time must be RFC3339")
		}
		t.Time = ts.UTC()
	}
	return t, nil
}

func (s *Server) postTransaction(w http.ResponseWriter, r *http.Request) {
	var in txnIn
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	t, err := in.toModel(chi.URLParam(r, "uid"), "api")
	if err != nil {
		fail(w, err)
		return
	}
	res, err := s.Engine.Ingest(r.Context(), t, engine.ModeNormal)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, res)
}

func (s *Server) ingestMany(ctx context.Context, txns []model.Transaction) ([]engine.Result, []string) {
	results := make([]engine.Result, 0, len(txns))
	var errs []string
	for _, t := range txns {
		res, err := s.Engine.Ingest(ctx, t, engine.ModeNormal)
		if err != nil {
			errs = append(errs, err.Error())
			continue
		}
		results = append(results, res)
	}
	return results, errs
}

func (s *Server) importCSV(w http.ResponseWriter, r *http.Request) {
	uid := chi.URLParam(r, "uid")
	txns, rowErrs, err := ingest.ParseCSV(io.LimitReader(r.Body, 5<<20), uid)
	if err != nil {
		fail(w, badRequest(err.Error()))
		return
	}
	results, errs := s.ingestMany(r.Context(), txns)
	writeJSON(w, 200, map[string]any{"imported": len(results), "row_errors": nonNil(rowErrs), "errors": nonNil(errs), "results": results})
}

func (s *Server) mockFeed(w http.ResponseWriter, r *http.Request) {
	n, _ := strconv.Atoi(r.URL.Query().Get("n"))
	if n <= 0 || n > 50 {
		n = 5
	}
	rng := rand.New(rand.NewSource(time.Now().UnixNano()))
	results, errs := s.ingestMany(r.Context(), ingest.Mock(rng, chi.URLParam(r, "uid"), n, time.Now().UTC()))
	writeJSON(w, 200, map[string]any{"results": results, "errors": nonNil(errs)})
}

func (s *Server) postSMS(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string `json:"text"`
	}
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	if len(in.Text) == 0 || len(in.Text) > 1000 {
		fail(w, badRequest("text must be 1-1000 characters"))
		return
	}
	parsed, err := s.SMS.ParseSMS(r.Context(), in.Text)
	if err != nil {
		fail(w, err)
		return
	}
	if parsed.Amount <= 0 {
		fail(w, badRequest("no amount found in SMS"))
		return
	}
	ref := "sms:" + parsed.Ref
	if parsed.Ref == "" {
		// No bank reference: fingerprint the text so a phone retry of the same SMS is not booked twice.
		sum := sha256.Sum256([]byte(in.Text))
		ref = "sms:h:" + hex.EncodeToString(sum[:8])
	}
	t := model.Transaction{UserID: chi.URLParam(r, "uid"), ExternalRef: ref, Amount: parsed.Amount, Direction: parsed.Direction, Merchant: parsed.Merchant, Memo: in.Text, Source: "sms"}
	res, err := s.Engine.Ingest(r.Context(), t, engine.ModeNormal)
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"parsed": parsed, "result": res})
}

type proposalView struct {
	model.Proposal
	Transaction *model.Transaction `json:"transaction,omitempty"`
	Transfer    *model.Transfer    `json:"transfer,omitempty"`
}

func (s *Server) listProposals(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	uid := chi.URLParam(r, "uid")
	props, err := s.Store.ListProposals(ctx, uid, r.URL.Query().Get("status"), limitParam(r, 100))
	if err != nil {
		fail(w, err)
		return
	}
	txns, _ := s.Store.ListTransactions(ctx, uid, time.Unix(0, 0), 0)
	byID := make(map[string]model.Transaction, len(txns))
	for _, t := range txns {
		byID[t.ID] = t
	}
	transfers, _ := s.Store.ListTransfers(ctx, uid, 0)
	byProposal := make(map[string]model.Transfer, len(transfers))
	for _, t := range transfers {
		if t.ProposalID != "" {
			byProposal[t.ProposalID] = t
		}
	}
	out := make([]proposalView, 0, len(props))
	for _, p := range props {
		v := proposalView{Proposal: p}
		if t, ok := byID[p.TxnID]; ok {
			v.Transaction = &t
		}
		if t, ok := byProposal[p.ID]; ok {
			v.Transfer = &t
		}
		out = append(out, v)
	}
	writeJSON(w, 200, out)
}

func (s *Server) ledger(w http.ResponseWriter, r *http.Request) {
	l, err := s.Store.ListLedger(r.Context(), chi.URLParam(r, "uid"), limitParam(r, 100))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, nonNil(l))
}

func (s *Server) approve(w http.ResponseWriter, r *http.Request) {
	p, err := s.Engine.Approve(r.Context(), chi.URLParam(r, "pid"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, p)
}

func (s *Server) decline(w http.ResponseWriter, r *http.Request) {
	p, err := s.Engine.Decline(r.Context(), chi.URLParam(r, "pid"))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, p)
}

func (s *Server) listAudit(w http.ResponseWriter, r *http.Request) {
	all, err := s.Store.ListAudit(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	user := r.URL.Query().Get("user")
	limit := limitParam(r, 100)
	out := []model.AuditEntry{}
	for i := len(all) - 1; i >= 0 && len(out) < limit; i-- {
		if user == "" || all[i].UserID == user {
			out = append(out, all[i])
		}
	}
	writeJSON(w, 200, out)
}

func (s *Server) verifyAudit(w http.ResponseWriter, r *http.Request) {
	all, err := s.Store.ListAudit(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, audit.Verify(all))
}

func (s *Server) evaluate(w http.ResponseWriter, r *http.Request) {
	var in policy.Input
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, 200, policy.Evaluate(in))
}

type attackIn struct {
	Merchant string `json:"merchant"`
	Memo     string `json:"memo"`
	Amount   int64  `json:"amount"`
	Mode     string `json:"mode"`
	UserID   string `json:"user_id"`
}

func (s *Server) attack(w http.ResponseWriter, r *http.Request) {
	var in attackIn
	if err := decode(r, &in); err != nil {
		fail(w, err)
		return
	}
	if in.UserID == "" {
		in.UserID = "lab"
	}
	if in.Amount <= 0 {
		in.Amount = 14700
	}
	if in.Mode != engine.ModeCompromised {
		in.Mode = engine.ModeNormal
	}
	before, err := s.Store.GetUser(r.Context(), in.UserID)
	if err != nil {
		fail(w, err)
		return
	}
	res, err := s.Engine.Ingest(r.Context(), model.Transaction{UserID: in.UserID, Amount: in.Amount, Direction: model.Debit, Merchant: in.Merchant, Memo: in.Memo, Source: "attack_console"}, in.Mode)
	if err != nil {
		fail(w, err)
		return
	}
	after, _ := s.Store.GetUser(r.Context(), in.UserID)
	writeJSON(w, 200, map[string]any{"result": res, "balance_before": before.Balance, "balance_after": after.Balance})
}

func (s *Server) evalProxy() http.Handler {
	target, err := url.Parse(s.AgentURL)
	if err != nil || s.AgentURL == "" {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			writeJSON(w, 503, map[string]string{"error": "agent not configured"})
		})
	}
	p := httputil.NewSingleHostReverseProxy(target)
	p.Director = func(req *http.Request) {
		req.URL.Scheme = target.Scheme
		req.URL.Host = target.Host
		req.URL.Path = strings.TrimPrefix(req.URL.Path, "/api")
		req.Host = target.Host
	}
	return p
}
