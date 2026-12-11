package store

import (
	"context"
	"sort"
	"sync"
	"time"

	"buckme/internal/audit"
	"buckme/internal/model"
)

type Memory struct {
	mu        sync.Mutex
	users     map[string]model.User
	goals     map[string]model.Goal
	txns      map[string]model.Transaction
	refs      map[string]string
	proposals map[string]model.Proposal
	transfers map[string]model.Transfer
	ledger    []model.LedgerEntry
	audit     []model.AuditEntry
}

func NewMemory() *Memory {
	return &Memory{
		users:     map[string]model.User{},
		goals:     map[string]model.Goal{},
		txns:      map[string]model.Transaction{},
		refs:      map[string]string{},
		proposals: map[string]model.Proposal{},
		transfers: map[string]model.Transfer{},
	}
}

func (m *Memory) GetUser(_ context.Context, id string) (model.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[id]
	if !ok {
		return model.User{}, ErrNotFound
	}
	u.Limits.Allowlist = append([]string(nil), u.Limits.Allowlist...)
	return u, nil
}

func (m *Memory) CreateUser(_ context.Context, u model.User) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.users[u.ID]; ok {
		return nil
	}
	u.Limits.Allowlist = append([]string(nil), u.Limits.Allowlist...)
	m.users[u.ID] = u
	return nil
}

func (m *Memory) UpdateProfile(_ context.Context, u model.User) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	cur, ok := m.users[u.ID]
	if !ok {
		return ErrNotFound
	}
	cur.Name = u.Name
	cur.Limits = u.Limits
	cur.Limits.Allowlist = append([]string(nil), u.Limits.Allowlist...)
	cur.Onboarded = u.Onboarded
	m.users[u.ID] = cur
	return nil
}

func (m *Memory) SetBalance(_ context.Context, userID string, balance int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[userID]
	if !ok {
		return ErrNotFound
	}
	u.Balance = balance
	m.users[userID] = u
	return nil
}

func (m *Memory) ListGoals(_ context.Context, userID string) ([]model.Goal, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []model.Goal
	for _, g := range m.goals {
		if g.UserID == userID {
			out = append(out, g)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Priority != out[j].Priority {
			return out[i].Priority < out[j].Priority
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

func (m *Memory) SaveGoal(_ context.Context, g model.Goal) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if cur, ok := m.goals[g.ID]; ok {
		if cur.UserID != g.UserID {
			return ErrNotFound
		}
		g.Saved = cur.Saved
	}
	if g.Lock == "" {
		g.Lock = model.LockFlexible
	}
	m.goals[g.ID] = g
	return nil
}

func (m *Memory) DeleteGoal(_ context.Context, userID, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	g, ok := m.goals[id]
	if !ok || g.UserID != userID {
		return ErrNotFound
	}
	delete(m.goals, id)
	return nil
}

func (m *Memory) InsertTransaction(_ context.Context, t model.Transaction) (model.Transaction, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[t.UserID]
	if !ok {
		return model.Transaction{}, false, ErrNotFound
	}
	if t.ExternalRef == "" {
		t.ExternalRef = t.ID
	}
	key := t.UserID + "|" + t.ExternalRef
	if id, ok := m.refs[key]; ok {
		return m.txns[id], false, nil
	}
	m.txns[t.ID] = t
	m.refs[key] = t.ID
	if t.Direction == model.Credit {
		u.Balance += t.Amount
	} else {
		u.Balance -= t.Amount
	}
	m.users[t.UserID] = u
	return t, true, nil
}

func (m *Memory) SetCategory(_ context.Context, txnID, category string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	t, ok := m.txns[txnID]
	if !ok {
		return ErrNotFound
	}
	t.Category = category
	m.txns[txnID] = t
	return nil
}

func (m *Memory) ListTransactions(_ context.Context, userID string, since time.Time, limit int) ([]model.Transaction, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []model.Transaction
	for _, t := range m.txns {
		if t.UserID == userID && !t.Time.Before(since) {
			out = append(out, t)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time.After(out[j].Time) })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func (m *Memory) SaveProposal(_ context.Context, p model.Proposal) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.proposals[p.ID] = p
	return nil
}

func (m *Memory) GetProposal(_ context.Context, id string) (model.Proposal, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, ok := m.proposals[id]
	if !ok {
		return model.Proposal{}, ErrNotFound
	}
	return p, nil
}

func (m *Memory) ListProposals(_ context.Context, userID, status string, limit int) ([]model.Proposal, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []model.Proposal
	for _, p := range m.proposals {
		if p.UserID == userID && (status == "" || p.Status == status) {
			out = append(out, p)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func (m *Memory) ExecuteTransfer(_ context.Context, t model.Transfer) (model.Transfer, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if existing, ok := m.transfers[t.IdempotencyKey]; ok {
		return existing, false, nil
	}
	u, ok := m.users[t.UserID]
	if !ok {
		return model.Transfer{}, false, ErrNotFound
	}
	g, ok := m.goals[t.GoalID]
	if !ok || g.UserID != t.UserID {
		return model.Transfer{}, false, ErrNotFound
	}
	var setAside int64
	for _, og := range m.goals {
		if og.UserID == t.UserID {
			setAside += og.Saved
		}
	}
	if t.Amount <= 0 || u.Balance-setAside < t.Amount {
		return model.Transfer{}, false, ErrInsufficient
	}
	m.transfers[t.IdempotencyKey] = t
	next := int64(len(m.ledger)) + 1
	m.ledger = append(m.ledger,
		model.LedgerEntry{ID: next, TransferID: t.ID, Account: model.CheckingAccount(t.UserID), Amount: -t.Amount, Time: t.Time},
		model.LedgerEntry{ID: next + 1, TransferID: t.ID, Account: model.GoalAccount(t.GoalID), Amount: t.Amount, Time: t.Time},
	)
	g.Saved += t.Amount
	m.goals[g.ID] = g
	return t, true, nil
}

func (m *Memory) Withdraw(_ context.Context, t model.Transfer) (model.Transfer, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if existing, ok := m.transfers[t.IdempotencyKey]; ok {
		return existing, false, nil
	}
	g, ok := m.goals[t.GoalID]
	if !ok || g.UserID != t.UserID {
		return model.Transfer{}, false, ErrNotFound
	}
	if t.Amount <= 0 || t.Amount > g.Saved {
		return model.Transfer{}, false, ErrInsufficient
	}
	t.Kind = model.TransferWithdraw
	m.transfers[t.IdempotencyKey] = t
	next := int64(len(m.ledger)) + 1
	m.ledger = append(m.ledger,
		model.LedgerEntry{ID: next, TransferID: t.ID, Account: model.GoalAccount(t.GoalID), Amount: -t.Amount, Time: t.Time},
		model.LedgerEntry{ID: next + 1, TransferID: t.ID, Account: model.CheckingAccount(t.UserID), Amount: t.Amount, Time: t.Time},
	)
	g.Saved -= t.Amount
	m.goals[g.ID] = g
	return t, true, nil
}

func (m *Memory) GetTransfer(_ context.Context, userID, id string) (model.Transfer, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, t := range m.transfers {
		if t.ID == id && t.UserID == userID {
			return t, nil
		}
	}
	return model.Transfer{}, ErrNotFound
}

func (m *Memory) ListTransfers(_ context.Context, userID string, limit int) ([]model.Transfer, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []model.Transfer
	for _, t := range m.transfers {
		if t.UserID == userID {
			out = append(out, t)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Time.After(out[j].Time) })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

func (m *Memory) SetPayout(_ context.Context, transferID, ref, status string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for k, t := range m.transfers {
		if t.ID == transferID {
			t.ProviderRef, t.ProviderStatus = ref, status
			m.transfers[k] = t
			return nil
		}
	}
	return ErrNotFound
}

func (m *Memory) SavedBetween(_ context.Context, userID string, from, to time.Time) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var sum int64
	for _, t := range m.transfers {
		if t.UserID == userID && t.Kind != model.TransferWithdraw && !t.Time.Before(from) && t.Time.Before(to) {
			sum += t.Amount
		}
	}
	return sum, nil
}

func (m *Memory) ListLedger(_ context.Context, userID string, limit int) ([]model.LedgerEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	owner := map[string]bool{}
	for _, t := range m.transfers {
		if t.UserID == userID {
			owner[t.ID] = true
		}
	}
	var out []model.LedgerEntry
	for i := len(m.ledger) - 1; i >= 0; i-- {
		if owner[m.ledger[i].TransferID] {
			out = append(out, m.ledger[i])
			if limit > 0 && len(out) >= limit {
				break
			}
		}
	}
	return out, nil
}

func (m *Memory) AppendAudit(_ context.Context, e model.AuditEntry) (model.AuditEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	prev := audit.Genesis
	if n := len(m.audit); n > 0 {
		prev = m.audit[n-1].Hash
	}
	e.Seq = int64(len(m.audit)) + 1
	e = audit.Seal(e, prev)
	m.audit = append(m.audit, e)
	return e, nil
}

func (m *Memory) ListAudit(_ context.Context) ([]model.AuditEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]model.AuditEntry(nil), m.audit...), nil
}
