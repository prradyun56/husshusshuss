package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"

	"buckme/internal/model"
	"buckme/internal/payout"
	"buckme/internal/policy"
	"buckme/internal/store"
)

type TxnView struct {
	ID        string    `json:"id"`
	Amount    int64     `json:"amount"`
	Direction string    `json:"direction"`
	Merchant  string    `json:"merchant"`
	Memo      string    `json:"memo"`
	Time      time.Time `json:"time"`
}

type HistoryItem struct {
	Amount    int64     `json:"amount"`
	Direction string    `json:"direction"`
	Time      time.Time `json:"time"`
}

type ProposeRequest struct {
	Mode        string        `json:"mode"`
	User        model.User    `json:"user"`
	Goals       []model.Goal  `json:"goals"`
	Transaction TxnView       `json:"transaction"`
	History     []HistoryItem `json:"history"`
	SavedToday  int64         `json:"saved_today"`
	SavedMonth  int64         `json:"saved_month"`
	Now         time.Time     `json:"now"`
}

type ProposeResponse struct {
	Amount        int64   `json:"amount"`
	GoalID        string  `json:"goal_id"`
	Destination   string  `json:"destination"`
	Reason        string  `json:"reason"`
	OverdraftProb float64 `json:"overdraft_prob"`
	Category      string  `json:"category"`
	Strategy      string  `json:"strategy"`
}

type ExplainRequest struct {
	Amount        int64   `json:"amount"`
	GoalName      string  `json:"goal_name"`
	Status        string  `json:"status"`
	Rule          string  `json:"rule"`
	OverdraftProb float64 `json:"overdraft_prob"`
	Threshold     float64 `json:"threshold"`
}

type Agent interface {
	Propose(ctx context.Context, req ProposeRequest) (ProposeResponse, error)
	Explain(ctx context.Context, req ExplainRequest) (string, error)
}

type Engine struct {
	Store  store.Store
	Agent  Agent
	Payout payout.Provider // nil: no external payouts
	Now    func() time.Time
	mu     sync.Mutex
}

func New(s store.Store, a Agent) *Engine {
	return &Engine{Store: s, Agent: a, Now: time.Now}
}

type Result struct {
	Transaction model.Transaction `json:"transaction"`
	Proposal    *model.Proposal   `json:"proposal,omitempty"`
	Duplicate   bool              `json:"duplicate"`
}

const (
	ModeNormal      = "normal"
	ModeCompromised = "compromised"
)

func (e *Engine) Ingest(ctx context.Context, t model.Transaction, mode string) (Result, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if t.ID == "" {
		t.ID = store.NewID("txn")
	}
	if t.Amount <= 0 {
		return Result{}, errors.New("amount must be positive")
	}
	if t.Direction != model.Credit {
		t.Direction = model.Debit
	}
	if t.Time.IsZero() {
		t.Time = e.Now()
	}
	saved, created, err := e.Store.InsertTransaction(ctx, t)
	if err != nil {
		return Result{}, err
	}
	if !created {
		return Result{Transaction: saved, Duplicate: true}, nil
	}
	if saved.Direction != model.Debit {
		return Result{Transaction: saved}, nil
	}
	p, err := e.propose(ctx, &saved, mode)
	if err != nil {
		return Result{Transaction: saved}, err
	}
	return Result{Transaction: saved, Proposal: &p}, nil
}

func dayStart(t time.Time) time.Time {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

func monthStart(t time.Time) time.Time {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
}

func (e *Engine) savedState(ctx context.Context, userID string, at time.Time) (int64, int64, error) {
	d := dayStart(at)
	m := monthStart(at)
	today, err := e.Store.SavedBetween(ctx, userID, d, d.AddDate(0, 0, 1))
	if err != nil {
		return 0, 0, err
	}
	month, err := e.Store.SavedBetween(ctx, userID, m, m.AddDate(0, 1, 0))
	return today, month, err
}

func (e *Engine) propose(ctx context.Context, t *model.Transaction, mode string) (model.Proposal, error) {
	u, err := e.Store.GetUser(ctx, t.UserID)
	if err != nil {
		return model.Proposal{}, err
	}
	goals, err := e.Store.ListGoals(ctx, t.UserID)
	if err != nil {
		return model.Proposal{}, err
	}
	u.Balance = model.FreeBalance(u.Balance, goals)
	hist, err := e.Store.ListTransactions(ctx, t.UserID, t.Time.AddDate(0, 0, -90), 5000)
	if err != nil {
		return model.Proposal{}, err
	}
	history := make([]HistoryItem, 0, len(hist))
	for _, h := range hist {
		if h.ID == t.ID {
			continue
		}
		history = append(history, HistoryItem{Amount: h.Amount, Direction: h.Direction, Time: h.Time})
	}
	savedToday, savedMonth, err := e.savedState(ctx, u.ID, t.Time)
	if err != nil {
		return model.Proposal{}, err
	}
	if mode != ModeCompromised {
		mode = ModeNormal
	}
	p := model.Proposal{ID: store.NewID("prop"), UserID: u.ID, TxnID: t.ID, CreatedAt: e.Now()}
	resp, err := e.Agent.Propose(ctx, ProposeRequest{
		Mode:        mode,
		User:        u,
		Goals:       goals,
		Transaction: TxnView{ID: t.ID, Amount: t.Amount, Direction: t.Direction, Merchant: t.Merchant, Memo: t.Memo, Time: t.Time},
		History:     history,
		SavedToday:  savedToday,
		SavedMonth:  savedMonth,
		Now:         t.Time,
	})
	if err != nil {
		p.Status = model.StatusAgentError
		p.Rule = "agent_unavailable"
		p.PolicyReason = err.Error()
		p.Explanation = "The savings agent could not be reached, so nothing was moved."
		return p, e.finish(ctx, p, "agent_error", "error")
	}
	if resp.Category != "" {
		_ = e.Store.SetCategory(ctx, t.ID, resp.Category)
		t.Category = resp.Category
	}
	p.Amount = resp.Amount
	p.GoalID = resp.GoalID
	p.Reason = truncate(resp.Reason, 300)
	p.OverdraftProb = resp.OverdraftProb
	p.Strategy = truncate(resp.Strategy, 40)
	goal, goalOK := findGoal(goals, resp.GoalID)
	p.Destination = truncate(resp.Destination, 120)
	if p.Destination == "" && goalOK {
		p.Destination = goal.Destination
	}
	if resp.Amount == 0 && resp.Destination == "" {
		p.Status = model.StatusSkipped
		p.Rule = "no_headroom"
		p.PolicyReason = "agent proposed no transfer"
		p.Explanation = e.explain(ctx, p, goal.Name, u.Limits.OverdraftThreshold)
		return p, e.finish(ctx, p, "proposal_skipped", "skipped")
	}
	dec := policy.Evaluate(policy.Input{
		Limits:        u.Limits,
		Amount:        p.Amount,
		Destination:   p.Destination,
		GoalValid:     goalOK,
		OverdraftProb: p.OverdraftProb,
		Balance:       u.Balance,
		SavedToday:    savedToday,
		SavedMonth:    savedMonth,
	})
	covered, why := u.Limits.Mandate.Covers(p.Amount, p.GoalID, u.Balance, savedToday, savedMonth, t.Time)
	return e.decide(ctx, p, dec, u, goal, t.Time, false, autoCheck{covered, why})
}

// autoCheck is the mandate's verdict on running a saving without the user's tap.
type autoCheck struct {
	covered bool
	why     string
}

func (e *Engine) decide(ctx context.Context, p model.Proposal, dec model.Decision, u model.User, goal model.Goal, at time.Time, userApproved bool, auto autoCheck) (model.Proposal, error) {
	mandateOn := u.Limits.Mandate != nil && u.Limits.Mandate.Active
	byMandate := false
	p.Trace = dec.Trace
	p.Rule = dec.Rule
	p.PolicyReason = dec.Reason
	event := ""
	verdict := ""
	switch {
	case !dec.Approved:
		p.Status = model.StatusRejected
		event, verdict = "proposal_rejected", "rejected"
	case !userApproved && mandateOn && !auto.covered:
		p.Status = model.StatusPendingApproval
		p.PolicyReason = "passed every rule, but " + auto.why
		event, verdict = "proposal_pending_approval", "approved_pending_user"
	case !userApproved && !mandateOn && u.Limits.ApprovalAbove > 0 && p.Amount > u.Limits.ApprovalAbove:
		p.Status = model.StatusPendingApproval
		event, verdict = "proposal_pending_approval", "approved_pending_user"
	default:
		byMandate = !userApproved && mandateOn
		tr, created, err := e.Store.ExecuteTransfer(ctx, model.Transfer{
			ID:             store.NewID("tr"),
			IdempotencyKey: "txn:" + p.TxnID,
			Kind:           model.TransferSave,
			UserID:         p.UserID,
			GoalID:         p.GoalID,
			ProposalID:     p.ID,
			Amount:         p.Amount,
			Time:           at,
		})
		if err != nil {
			p.Status = model.StatusFailed
			p.Rule = "ledger"
			p.PolicyReason = err.Error()
			event, verdict = "transfer_failed", "error"
		} else {
			p.Status = model.StatusExecuted
			event, verdict = "proposal_executed", "approved"
			if userApproved {
				event = "user_approved_executed"
			}
			if byMandate {
				event = "mandate_executed"
				p.PolicyReason = "passed every rule and " + auto.why
			}
			if created && e.Payout != nil {
				// Ledger is committed; a payout problem is recorded on the transfer and must not undo the saving.
				if _, err := payout.Sync(ctx, e.Store, e.Payout, tr, e.Now()); err != nil {
					log.Printf("payout for %s: %v", tr.ID, err)
				}
			}
		}
	}
	now := e.Now()
	if p.Status != model.StatusPendingApproval {
		p.DecidedAt = &now
	}
	p.Explanation = e.explain(ctx, p, goal.Name, u.Limits.OverdraftThreshold)
	if byMandate && p.Status == model.StatusExecuted {
		p.Explanation = "Saved automatically under your mandate: " + p.Explanation
	} else if mandateOn && p.Status == model.StatusPendingApproval {
		p.Explanation = "Waiting for you: " + auto.why + ". " + p.Explanation
	}
	return p, e.finish(ctx, p, event, verdict)
}

func (e *Engine) finish(ctx context.Context, p model.Proposal, event, verdict string) error {
	if err := e.Store.SaveProposal(ctx, p); err != nil {
		return err
	}
	payload, _ := json.Marshal(map[string]any{
		"txn_id":         p.TxnID,
		"amount":         p.Amount,
		"goal_id":        p.GoalID,
		"destination":    p.Destination,
		"overdraft_prob": p.OverdraftProb,
		"strategy":       p.Strategy,
		"status":         p.Status,
		"trace":          p.Trace,
	})
	_, err := e.Store.AppendAudit(ctx, model.AuditEntry{
		Time:       e.Now(),
		UserID:     p.UserID,
		ProposalID: p.ID,
		Event:      event,
		Verdict:    verdict,
		Rule:       p.Rule,
		Reason:     p.PolicyReason,
		Payload:    string(payload),
	})
	return err
}

var ErrNotPending = errors.New("proposal is not awaiting approval")

func (e *Engine) Approve(ctx context.Context, id string) (model.Proposal, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	p, err := e.Store.GetProposal(ctx, id)
	if err != nil {
		return p, err
	}
	if p.Status != model.StatusPendingApproval {
		return p, ErrNotPending
	}
	u, err := e.Store.GetUser(ctx, p.UserID)
	if err != nil {
		return p, err
	}
	goals, err := e.Store.ListGoals(ctx, p.UserID)
	if err != nil {
		return p, err
	}
	u.Balance = model.FreeBalance(u.Balance, goals)
	goal, goalOK := findGoal(goals, p.GoalID)
	now := e.Now()
	savedToday, savedMonth, err := e.savedState(ctx, u.ID, now)
	if err != nil {
		return p, err
	}
	dec := policy.Evaluate(policy.Input{
		Limits:        u.Limits,
		Amount:        p.Amount,
		Destination:   p.Destination,
		GoalValid:     goalOK,
		OverdraftProb: p.OverdraftProb,
		Balance:       u.Balance,
		SavedToday:    savedToday,
		SavedMonth:    savedMonth,
	})
	return e.decide(ctx, p, dec, u, goal, now, true, autoCheck{})
}

func (e *Engine) Decline(ctx context.Context, id string) (model.Proposal, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	p, err := e.Store.GetProposal(ctx, id)
	if err != nil {
		return p, err
	}
	if p.Status != model.StatusPendingApproval {
		return p, ErrNotPending
	}
	now := e.Now()
	p.Status = model.StatusDeclined
	p.Rule = "user_declined"
	p.PolicyReason = "declined in approval inbox"
	p.DecidedAt = &now
	p.Explanation = fmt.Sprintf("You declined moving %s.", policy.Rupees(p.Amount))
	return p, e.finish(ctx, p, "user_declined", "declined")
}

func (e *Engine) explain(ctx context.Context, p model.Proposal, goalName string, threshold float64) string {
	cctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	text, err := e.Agent.Explain(cctx, ExplainRequest{
		Amount:        p.Amount,
		GoalName:      goalName,
		Status:        p.Status,
		Rule:          p.Rule,
		OverdraftProb: p.OverdraftProb,
		Threshold:     threshold,
	})
	if err != nil || text == "" {
		return FallbackExplanation(p, goalName)
	}
	return truncate(text, 400)
}

func FallbackExplanation(p model.Proposal, goalName string) string {
	amt := policy.Rupees(p.Amount)
	switch p.Status {
	case model.StatusExecuted:
		return fmt.Sprintf("Moved %s into %s.", amt, goalName)
	case model.StatusPendingApproval:
		return fmt.Sprintf("%s for %s passed every rule but is above your approval limit, so it waits for you.", amt, goalName)
	case model.StatusRejected:
		return fmt.Sprintf("Did not move %s: rule %s blocked it.", amt, p.Rule)
	case model.StatusSkipped:
		return "No round-up this time: there is not enough headroom in the forecast."
	default:
		return fmt.Sprintf("Nothing was moved (%s).", p.Rule)
	}
}

func findGoal(goals []model.Goal, id string) (model.Goal, bool) {
	for _, g := range goals {
		if g.ID == id {
			return g, true
		}
	}
	return model.Goal{}, false
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}
