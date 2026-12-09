package store

import (
	"context"
	"testing"
	"time"

	"buckme/internal/audit"
	"buckme/internal/model"
)

func setup(t *testing.T) (*Memory, context.Context) {
	ctx := context.Background()
	m := NewMemory()
	if err := m.CreateUser(ctx, model.User{ID: "u", Balance: 10000}); err != nil {
		t.Fatal(err)
	}
	if err := m.SaveGoal(ctx, model.Goal{ID: "g", UserID: "u", Name: "x", Target: 100000, Priority: 1}); err != nil {
		t.Fatal(err)
	}
	return m, ctx
}

func TestTransferIsIdempotentAndBalanced(t *testing.T) {
	m, ctx := setup(t)
	tr := model.Transfer{ID: "t1", IdempotencyKey: "txn:a", UserID: "u", GoalID: "g", Amount: 700, Time: time.Now()}
	if _, created, err := m.ExecuteTransfer(ctx, tr); err != nil || !created {
		t.Fatalf("first transfer: created=%v err=%v", created, err)
	}
	tr.ID = "t2"
	if got, created, err := m.ExecuteTransfer(ctx, tr); err != nil || created || got.ID != "t1" {
		t.Fatalf("replay should return original: %+v created=%v err=%v", got, created, err)
	}
	u, _ := m.GetUser(ctx, "u")
	if u.Balance != 10000 {
		t.Fatalf("bank balance = %d, want 10000 (savings are set aside, not removed)", u.Balance)
	}
	goals, _ := m.ListGoals(ctx, "u")
	if model.FreeBalance(u.Balance, goals) != 9300 {
		t.Fatalf("free balance = %d, want 9300", model.FreeBalance(u.Balance, goals))
	}
	tr2 := model.Transfer{ID: "t3", IdempotencyKey: "txn:b", UserID: "u", GoalID: "g", Amount: 9301, Time: time.Now()}
	if _, _, err := m.ExecuteTransfer(ctx, tr2); err != ErrInsufficient {
		t.Fatalf("setting aside more than the free balance must fail, got %v", err)
	}
	entries, _ := m.ListLedger(ctx, "u", 0)
	if len(entries) != 2 {
		t.Fatalf("ledger entries = %d, want 2", len(entries))
	}
	var sum int64
	for _, e := range entries {
		sum += e.Amount
	}
	if sum != 0 {
		t.Fatalf("double entry does not balance: %d", sum)
	}
}

func TestTransferRejectsOverdraw(t *testing.T) {
	m, ctx := setup(t)
	_, _, err := m.ExecuteTransfer(ctx, model.Transfer{ID: "t", IdempotencyKey: "k", UserID: "u", GoalID: "g", Amount: 10001, Time: time.Now()})
	if err != ErrInsufficient {
		t.Fatalf("err = %v, want ErrInsufficient", err)
	}
}

func TestTransferRejectsForeignGoal(t *testing.T) {
	m, ctx := setup(t)
	_ = m.CreateUser(ctx, model.User{ID: "other", Balance: 10000})
	_ = m.SaveGoal(ctx, model.Goal{ID: "og", UserID: "other", Name: "y", Target: 1, Priority: 1})
	_, _, err := m.ExecuteTransfer(ctx, model.Transfer{ID: "t", IdempotencyKey: "k", UserID: "u", GoalID: "og", Amount: 1, Time: time.Now()})
	if err != ErrNotFound {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
}

func TestDuplicateTransactionIgnored(t *testing.T) {
	m, ctx := setup(t)
	tx := model.Transaction{ID: "a", UserID: "u", ExternalRef: "ref1", Amount: 500, Direction: model.Debit, Time: time.Now()}
	if _, created, _ := m.InsertTransaction(ctx, tx); !created {
		t.Fatal("first insert should create")
	}
	tx.ID = "b"
	if got, created, _ := m.InsertTransaction(ctx, tx); created || got.ID != "a" {
		t.Fatal("duplicate external ref should be ignored")
	}
	u, _ := m.GetUser(ctx, "u")
	if u.Balance != 9500 {
		t.Fatalf("balance = %d, want 9500", u.Balance)
	}
}

func TestAuditChainVerifies(t *testing.T) {
	m, ctx := setup(t)
	for i := 0; i < 4; i++ {
		if _, err := m.AppendAudit(ctx, model.AuditEntry{Time: time.Now(), UserID: "u", Event: "e"}); err != nil {
			t.Fatal(err)
		}
	}
	all, _ := m.ListAudit(ctx)
	if r := audit.Verify(all); !r.OK || r.Entries != 4 {
		t.Fatalf("verify = %+v", r)
	}
}
