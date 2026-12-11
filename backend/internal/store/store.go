package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"

	"buckme/internal/model"
)

var (
	ErrNotFound     = errors.New("not found")
	ErrInsufficient = errors.New("insufficient balance")
)

type Store interface {
	GetUser(ctx context.Context, id string) (model.User, error)
	CreateUser(ctx context.Context, u model.User) error
	UpdateProfile(ctx context.Context, u model.User) error
	SetBalance(ctx context.Context, userID string, balance int64) error
	ListGoals(ctx context.Context, userID string) ([]model.Goal, error)
	SaveGoal(ctx context.Context, g model.Goal) error
	DeleteGoal(ctx context.Context, userID, id string) error
	InsertTransaction(ctx context.Context, t model.Transaction) (model.Transaction, bool, error)
	SetCategory(ctx context.Context, txnID, category string) error
	ListTransactions(ctx context.Context, userID string, since time.Time, limit int) ([]model.Transaction, error)
	SaveProposal(ctx context.Context, p model.Proposal) error
	GetProposal(ctx context.Context, id string) (model.Proposal, error)
	ListProposals(ctx context.Context, userID, status string, limit int) ([]model.Proposal, error)
	ExecuteTransfer(ctx context.Context, t model.Transfer) (model.Transfer, bool, error)
	Withdraw(ctx context.Context, t model.Transfer) (model.Transfer, bool, error)
	GetTransfer(ctx context.Context, userID, id string) (model.Transfer, error)
	ListTransfers(ctx context.Context, userID string, limit int) ([]model.Transfer, error)
	SetPayout(ctx context.Context, transferID, ref, status string) error
	SavedBetween(ctx context.Context, userID string, from, to time.Time) (int64, error)
	ListLedger(ctx context.Context, userID string, limit int) ([]model.LedgerEntry, error)
	AppendAudit(ctx context.Context, e model.AuditEntry) (model.AuditEntry, error)
	ListAudit(ctx context.Context) ([]model.AuditEntry, error)
}

func NewID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + "_" + hex.EncodeToString(b[:])
}
