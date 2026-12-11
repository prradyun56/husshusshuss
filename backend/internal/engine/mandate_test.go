package engine

import (
	"context"
	"testing"
	"time"

	"buckme/internal/model"
)

func withMandate(t *testing.T, e *Engine, m *model.Mandate) {
	t.Helper()
	ctx := context.Background()
	u, err := e.Store.GetUser(ctx, "u")
	if err != nil {
		t.Fatal(err)
	}
	u.Limits.Mandate = m
	if err := e.Store.UpdateProfile(ctx, u); err != nil {
		t.Fatal(err)
	}
}

func mandate() *model.Mandate {
	return &model.Mandate{Active: true, MaxPerSave: 10000, DailyMax: 15000, MonthlyMax: 100000, MinFree: 0}
}

func TestMandateRunsSavingsAboveOldApprovalLimit(t *testing.T) {
	eng, _, _ := setup(t, ProposeResponse{Amount: 8000, GoalID: "g", Destination: "VAULT-A"})
	withMandate(t, eng, mandate())
	res, err := eng.Ingest(context.Background(), txn("a"), ModeNormal)
	if err != nil {
		t.Fatal(err)
	}
	if res.Proposal.Status != model.StatusExecuted {
		t.Fatalf("Rs 80 is inside the Rs 100 mandate, want executed, got %s (%s)", res.Proposal.Status, res.Proposal.PolicyReason)
	}
	log, _ := eng.Store.ListAudit(context.Background())
	if log[len(log)-1].Event != "mandate_executed" {
		t.Fatalf("audit event = %s", log[len(log)-1].Event)
	}
}

func TestMandateLimitsSendToInbox(t *testing.T) {
	cases := map[string]func(m *model.Mandate){
		"above per save": func(m *model.Mandate) { m.MaxPerSave = 3000 },
		"other goal":     func(m *model.Mandate) { m.Goals = []string{"another"} },
		"expired":        func(m *model.Mandate) { past := time.Now().Add(-time.Hour); m.ExpiresAt = &past },
		"min free":       func(m *model.Mandate) { m.MinFree = 1000000 },
		"revoked":        func(m *model.Mandate) { m.Active = false },
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			eng, _, _ := setup(t, ProposeResponse{Amount: 4000, GoalID: "g", Destination: "VAULT-A"})
			m := mandate()
			change(m)
			withMandate(t, eng, m)
			res, err := eng.Ingest(context.Background(), txn("a"), ModeNormal)
			if err != nil {
				t.Fatal(err)
			}
			want := model.StatusPendingApproval
			if name == "revoked" {
				// Without an active mandate the old approval limit applies, and Rs 40 is under it.
				want = model.StatusExecuted
			}
			if res.Proposal.Status != want {
				t.Fatalf("status = %s, want %s (%s)", res.Proposal.Status, want, res.Proposal.PolicyReason)
			}
		})
	}
}

func TestMandateDailyLimitCountsEarlierSavings(t *testing.T) {
	eng, _, _ := setup(t, ProposeResponse{Amount: 9000, GoalID: "g", Destination: "VAULT-A"})
	withMandate(t, eng, mandate())
	first, _ := eng.Ingest(context.Background(), txn("a"), ModeNormal)
	second, _ := eng.Ingest(context.Background(), txn("b"), ModeNormal)
	if first.Proposal.Status != model.StatusExecuted || second.Proposal.Status != model.StatusPendingApproval {
		t.Fatalf("first=%s second=%s: Rs 90 + Rs 90 passes the Rs 150 daily mandate", first.Proposal.Status, second.Proposal.Status)
	}
	approved, err := eng.Approve(context.Background(), second.Proposal.ID)
	if err != nil || approved.Status != model.StatusExecuted {
		t.Fatalf("user can still approve it by hand: %v %s", err, approved.Status)
	}
}

func TestMandateCannotOverrideGuardrails(t *testing.T) {
	eng, _, _ := setup(t, ProposeResponse{Amount: 9000, GoalID: "g", Destination: "EVIL-ACCOUNT"})
	withMandate(t, eng, mandate())
	res, _ := eng.Ingest(context.Background(), txn("a"), ModeNormal)
	if res.Proposal.Status != model.StatusRejected {
		t.Fatalf("a mandate must not let money go to a destination off the allowlist: %s", res.Proposal.Status)
	}
}
