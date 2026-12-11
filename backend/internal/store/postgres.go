package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"buckme/internal/audit"
	"buckme/internal/model"
)

const schema = `
create table if not exists users (
	id text primary key,
	name text not null,
	balance bigint not null,
	limits jsonb not null,
	onboarded boolean not null default false
);
create table if not exists goals (
	id text primary key,
	user_id text not null references users(id),
	name text not null,
	target bigint not null,
	saved bigint not null default 0,
	priority int not null,
	deadline timestamptz not null,
	destination text not null
);
alter table goals add column if not exists lock_rule text not null default 'flexible';
create table if not exists transactions (
	id text primary key,
	user_id text not null references users(id),
	external_ref text not null,
	amount bigint not null,
	direction text not null,
	merchant text not null,
	memo text not null,
	category text not null,
	source text not null,
	ts timestamptz not null,
	unique (user_id, external_ref)
);
create index if not exists transactions_user_ts on transactions (user_id, ts);
create table if not exists proposals (
	id text primary key,
	user_id text not null references users(id),
	txn_id text not null,
	goal_id text not null,
	destination text not null,
	amount bigint not null,
	reason text not null,
	overdraft_prob double precision not null,
	strategy text not null,
	status text not null,
	rule text not null,
	policy_reason text not null,
	explanation text not null,
	trace jsonb not null,
	created_at timestamptz not null,
	decided_at timestamptz
);
create index if not exists proposals_user_created on proposals (user_id, created_at);
create table if not exists transfers (
	id text primary key,
	idempotency_key text not null unique,
	user_id text not null references users(id),
	goal_id text not null,
	proposal_id text not null,
	amount bigint not null check (amount > 0),
	ts timestamptz not null
);
alter table transfers add column if not exists kind text not null default 'save';
alter table transfers add column if not exists provider_ref text;
alter table transfers add column if not exists provider_status text;
create table if not exists ledger_entries (
	id bigserial primary key,
	transfer_id text not null references transfers(id),
	account text not null,
	amount bigint not null,
	ts timestamptz not null
);
create table if not exists audit_log (
	seq bigserial primary key,
	ts timestamptz not null,
	user_id text not null,
	proposal_id text not null,
	event text not null,
	verdict text not null,
	rule text not null,
	reason text not null,
	payload text not null,
	prev_hash text not null,
	hash text not null
);
create or replace function audit_log_append_only() returns trigger language plpgsql as $$
begin
	raise exception 'audit_log is append-only';
end $$;
drop trigger if exists audit_log_no_update on audit_log;
create trigger audit_log_no_update before update or delete or truncate on audit_log
	for each statement execute function audit_log_append_only();
create or replace function ledger_append_only() returns trigger language plpgsql as $$
begin
	raise exception 'ledger is append-only';
end $$;
drop trigger if exists ledger_no_update on ledger_entries;
create trigger ledger_no_update before update or delete or truncate on ledger_entries
	for each statement execute function ledger_append_only();
`

type Postgres struct {
	db *pgxpool.Pool
}

func NewPostgres(ctx context.Context, url string) (*Postgres, error) {
	var pool *pgxpool.Pool
	var err error
	for i := 0; i < 30; i++ {
		pool, err = pgxpool.New(ctx, url)
		if err == nil {
			if err = pool.Ping(ctx); err == nil {
				break
			}
			pool.Close()
		}
		time.Sleep(time.Second)
	}
	if err != nil {
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	if _, err := pool.Exec(ctx, schema); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return &Postgres{db: pool}, nil
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func (p *Postgres) GetUser(ctx context.Context, id string) (model.User, error) {
	var u model.User
	var raw []byte
	err := p.db.QueryRow(ctx, `select id, name, balance, limits, onboarded from users where id = $1`, id).
		Scan(&u.ID, &u.Name, &u.Balance, &raw, &u.Onboarded)
	if err != nil {
		return u, notFound(err)
	}
	return u, json.Unmarshal(raw, &u.Limits)
}

func (p *Postgres) CreateUser(ctx context.Context, u model.User) error {
	raw, err := json.Marshal(u.Limits)
	if err != nil {
		return err
	}
	_, err = p.db.Exec(ctx, `insert into users (id, name, balance, limits, onboarded) values ($1, $2, $3, $4, $5)
		on conflict (id) do nothing`, u.ID, u.Name, u.Balance, raw, u.Onboarded)
	return err
}

func (p *Postgres) UpdateProfile(ctx context.Context, u model.User) error {
	raw, err := json.Marshal(u.Limits)
	if err != nil {
		return err
	}
	tag, err := p.db.Exec(ctx, `update users set name = $2, limits = $3, onboarded = $4 where id = $1`, u.ID, u.Name, raw, u.Onboarded)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func lockOrDefault(l string) string {
	if l == "" {
		return model.LockFlexible
	}
	return l
}

func (p *Postgres) SetBalance(ctx context.Context, userID string, balance int64) error {
	tag, err := p.db.Exec(ctx, `update users set balance = $2 where id = $1`, userID, balance)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (p *Postgres) ListGoals(ctx context.Context, userID string) ([]model.Goal, error) {
	rows, err := p.db.Query(ctx, `select id, user_id, name, target, saved, priority, deadline, destination, lock_rule
		from goals where user_id = $1 order by priority, id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Goal
	for rows.Next() {
		var g model.Goal
		if err := rows.Scan(&g.ID, &g.UserID, &g.Name, &g.Target, &g.Saved, &g.Priority, &g.Deadline, &g.Destination, &g.Lock); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

func (p *Postgres) SaveGoal(ctx context.Context, g model.Goal) error {
	tag, err := p.db.Exec(ctx, `insert into goals (id, user_id, name, target, saved, priority, deadline, destination, lock_rule)
		values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		on conflict (id) do update set name = excluded.name, target = excluded.target, priority = excluded.priority,
			deadline = excluded.deadline, destination = excluded.destination, lock_rule = excluded.lock_rule
		where goals.user_id = excluded.user_id`,
		g.ID, g.UserID, g.Name, g.Target, g.Saved, g.Priority, g.Deadline, g.Destination, lockOrDefault(g.Lock))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (p *Postgres) DeleteGoal(ctx context.Context, userID, id string) error {
	tag, err := p.db.Exec(ctx, `delete from goals where id = $1 and user_id = $2`, id, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

const txnCols = `id, user_id, external_ref, amount, direction, merchant, memo, category, source, ts`

func scanTxn(row pgx.Row) (model.Transaction, error) {
	var t model.Transaction
	err := row.Scan(&t.ID, &t.UserID, &t.ExternalRef, &t.Amount, &t.Direction, &t.Merchant, &t.Memo, &t.Category, &t.Source, &t.Time)
	return t, err
}

func (p *Postgres) InsertTransaction(ctx context.Context, t model.Transaction) (model.Transaction, bool, error) {
	if t.ExternalRef == "" {
		t.ExternalRef = t.ID
	}
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return t, false, err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `insert into transactions (`+txnCols+`) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		on conflict (user_id, external_ref) do nothing`,
		t.ID, t.UserID, t.ExternalRef, t.Amount, t.Direction, t.Merchant, t.Memo, t.Category, t.Source, t.Time)
	if err != nil {
		return t, false, notFound(err)
	}
	if tag.RowsAffected() == 0 {
		existing, err := scanTxn(tx.QueryRow(ctx, `select `+txnCols+` from transactions where user_id = $1 and external_ref = $2`, t.UserID, t.ExternalRef))
		return existing, false, err
	}
	delta := -t.Amount
	if t.Direction == model.Credit {
		delta = t.Amount
	}
	if _, err := tx.Exec(ctx, `update users set balance = balance + $2 where id = $1`, t.UserID, delta); err != nil {
		return t, false, err
	}
	return t, true, tx.Commit(ctx)
}

func (p *Postgres) SetCategory(ctx context.Context, txnID, category string) error {
	_, err := p.db.Exec(ctx, `update transactions set category = $2 where id = $1`, txnID, category)
	return err
}

func (p *Postgres) ListTransactions(ctx context.Context, userID string, since time.Time, limit int) ([]model.Transaction, error) {
	if limit <= 0 {
		limit = 100000
	}
	rows, err := p.db.Query(ctx, `select `+txnCols+` from transactions where user_id = $1 and ts >= $2 order by ts desc limit $3`, userID, since, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Transaction
	for rows.Next() {
		t, err := scanTxn(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

const propCols = `id, user_id, txn_id, goal_id, destination, amount, reason, overdraft_prob, strategy, status, rule, policy_reason, explanation, trace, created_at, decided_at`

func scanProposal(row pgx.Row) (model.Proposal, error) {
	var pr model.Proposal
	var raw []byte
	err := row.Scan(&pr.ID, &pr.UserID, &pr.TxnID, &pr.GoalID, &pr.Destination, &pr.Amount, &pr.Reason, &pr.OverdraftProb,
		&pr.Strategy, &pr.Status, &pr.Rule, &pr.PolicyReason, &pr.Explanation, &raw, &pr.CreatedAt, &pr.DecidedAt)
	if err != nil {
		return pr, notFound(err)
	}
	return pr, json.Unmarshal(raw, &pr.Trace)
}

func (p *Postgres) SaveProposal(ctx context.Context, pr model.Proposal) error {
	trace := pr.Trace
	if trace == nil {
		trace = []model.RuleResult{}
	}
	raw, err := json.Marshal(trace)
	if err != nil {
		return err
	}
	_, err = p.db.Exec(ctx, `insert into proposals (`+propCols+`) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
		on conflict (id) do update set status = excluded.status, rule = excluded.rule, policy_reason = excluded.policy_reason,
			explanation = excluded.explanation, trace = excluded.trace, decided_at = excluded.decided_at`,
		pr.ID, pr.UserID, pr.TxnID, pr.GoalID, pr.Destination, pr.Amount, pr.Reason, pr.OverdraftProb, pr.Strategy,
		pr.Status, pr.Rule, pr.PolicyReason, pr.Explanation, raw, pr.CreatedAt, pr.DecidedAt)
	return err
}

func (p *Postgres) GetProposal(ctx context.Context, id string) (model.Proposal, error) {
	return scanProposal(p.db.QueryRow(ctx, `select `+propCols+` from proposals where id = $1`, id))
}

func (p *Postgres) ListProposals(ctx context.Context, userID, status string, limit int) ([]model.Proposal, error) {
	if limit <= 0 {
		limit = 100000
	}
	rows, err := p.db.Query(ctx, `select `+propCols+` from proposals where user_id = $1 and ($2 = '' or status = $2)
		order by created_at desc limit $3`, userID, status, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Proposal
	for rows.Next() {
		pr, err := scanProposal(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, pr)
	}
	return out, rows.Err()
}

func (p *Postgres) ExecuteTransfer(ctx context.Context, t model.Transfer) (model.Transfer, bool, error) {
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return t, false, err
	}
	defer tx.Rollback(ctx)
	var balance int64
	if err := tx.QueryRow(ctx, `select balance from users where id = $1 for update`, t.UserID).Scan(&balance); err != nil {
		return t, false, notFound(err)
	}
	var existing model.Transfer
	err = tx.QueryRow(ctx, `select id, idempotency_key, user_id, goal_id, proposal_id, amount, ts from transfers where idempotency_key = $1`, t.IdempotencyKey).
		Scan(&existing.ID, &existing.IdempotencyKey, &existing.UserID, &existing.GoalID, &existing.ProposalID, &existing.Amount, &existing.Time)
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return t, false, err
	}
	var setAside int64
	if err := tx.QueryRow(ctx, `select coalesce(sum(saved), 0) from goals where user_id = $1`, t.UserID).Scan(&setAside); err != nil {
		return t, false, err
	}
	if t.Amount <= 0 || balance-setAside < t.Amount {
		return t, false, ErrInsufficient
	}
	tag, err := tx.Exec(ctx, `update goals set saved = saved + $3 where id = $1 and user_id = $2`, t.GoalID, t.UserID, t.Amount)
	if err != nil {
		return t, false, err
	}
	if tag.RowsAffected() == 0 {
		return t, false, ErrNotFound
	}
	if _, err := tx.Exec(ctx, `insert into transfers (id, idempotency_key, user_id, goal_id, proposal_id, amount, ts) values ($1, $2, $3, $4, $5, $6, $7)`,
		t.ID, t.IdempotencyKey, t.UserID, t.GoalID, t.ProposalID, t.Amount, t.Time); err != nil {
		return t, false, err
	}
	if _, err := tx.Exec(ctx, `insert into ledger_entries (transfer_id, account, amount, ts) values ($1, $2, $3, $5), ($1, $4, $6, $5)`,
		t.ID, model.CheckingAccount(t.UserID), -t.Amount, model.GoalAccount(t.GoalID), t.Time, t.Amount); err != nil {
		return t, false, err
	}
	return t, true, tx.Commit(ctx)
}

func (p *Postgres) Withdraw(ctx context.Context, t model.Transfer) (model.Transfer, bool, error) {
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return t, false, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `select id from users where id = $1 for update`, t.UserID); err != nil {
		return t, false, err
	}
	var existing model.Transfer
	err = tx.QueryRow(ctx, `select id, idempotency_key, user_id, goal_id, proposal_id, amount, ts, kind from transfers where idempotency_key = $1`, t.IdempotencyKey).
		Scan(&existing.ID, &existing.IdempotencyKey, &existing.UserID, &existing.GoalID, &existing.ProposalID, &existing.Amount, &existing.Time, &existing.Kind)
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return t, false, err
	}
	var saved int64
	if err := tx.QueryRow(ctx, `select saved from goals where id = $1 and user_id = $2 for update`, t.GoalID, t.UserID).Scan(&saved); err != nil {
		return t, false, notFound(err)
	}
	if t.Amount <= 0 || t.Amount > saved {
		return t, false, ErrInsufficient
	}
	t.Kind = model.TransferWithdraw
	if _, err := tx.Exec(ctx, `update goals set saved = saved - $3 where id = $1 and user_id = $2`, t.GoalID, t.UserID, t.Amount); err != nil {
		return t, false, err
	}
	if _, err := tx.Exec(ctx, `insert into transfers (id, idempotency_key, user_id, goal_id, proposal_id, amount, ts, kind) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
		t.ID, t.IdempotencyKey, t.UserID, t.GoalID, t.ProposalID, t.Amount, t.Time, t.Kind); err != nil {
		return t, false, err
	}
	if _, err := tx.Exec(ctx, `insert into ledger_entries (transfer_id, account, amount, ts) values ($1, $2, $3, $5), ($1, $4, $6, $5)`,
		t.ID, model.GoalAccount(t.GoalID), -t.Amount, model.CheckingAccount(t.UserID), t.Time, t.Amount); err != nil {
		return t, false, err
	}
	return t, true, tx.Commit(ctx)
}

const transferCols = `id, idempotency_key, user_id, goal_id, proposal_id, amount, ts, kind, coalesce(provider_ref, ''), coalesce(provider_status, '')`

func scanTransfer(row pgx.Row) (model.Transfer, error) {
	var t model.Transfer
	err := row.Scan(&t.ID, &t.IdempotencyKey, &t.UserID, &t.GoalID, &t.ProposalID, &t.Amount, &t.Time, &t.Kind, &t.ProviderRef, &t.ProviderStatus)
	return t, notFound(err)
}

func (p *Postgres) GetTransfer(ctx context.Context, userID, id string) (model.Transfer, error) {
	return scanTransfer(p.db.QueryRow(ctx, `select `+transferCols+` from transfers where id = $1 and user_id = $2`, id, userID))
}

func (p *Postgres) ListTransfers(ctx context.Context, userID string, limit int) ([]model.Transfer, error) {
	if limit <= 0 {
		limit = 100000
	}
	rows, err := p.db.Query(ctx, `select `+transferCols+` from transfers where user_id = $1 order by ts desc limit $2`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.Transfer
	for rows.Next() {
		t, err := scanTransfer(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (p *Postgres) SetPayout(ctx context.Context, transferID, ref, status string) error {
	tag, err := p.db.Exec(ctx, `update transfers set provider_ref = nullif($2, ''), provider_status = $3 where id = $1`, transferID, ref, status)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (p *Postgres) SavedBetween(ctx context.Context, userID string, from, to time.Time) (int64, error) {
	var sum int64
	err := p.db.QueryRow(ctx, `select coalesce(sum(amount), 0) from transfers where user_id = $1 and kind = 'save' and ts >= $2 and ts < $3`, userID, from, to).Scan(&sum)
	return sum, err
}

func (p *Postgres) ListLedger(ctx context.Context, userID string, limit int) ([]model.LedgerEntry, error) {
	if limit <= 0 {
		limit = 100000
	}
	rows, err := p.db.Query(ctx, `select l.id, l.transfer_id, l.account, l.amount, l.ts from ledger_entries l
		join transfers t on t.id = l.transfer_id where t.user_id = $1 order by l.id desc limit $2`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.LedgerEntry
	for rows.Next() {
		var e model.LedgerEntry
		if err := rows.Scan(&e.ID, &e.TransferID, &e.Account, &e.Amount, &e.Time); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (p *Postgres) AppendAudit(ctx context.Context, e model.AuditEntry) (model.AuditEntry, error) {
	tx, err := p.db.Begin(ctx)
	if err != nil {
		return e, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `lock table audit_log in share row exclusive mode`); err != nil {
		return e, err
	}
	prev := audit.Genesis
	err = tx.QueryRow(ctx, `select hash from audit_log order by seq desc limit 1`).Scan(&prev)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return e, err
	}
	e = audit.Seal(e, prev)
	if err := tx.QueryRow(ctx, `insert into audit_log (ts, user_id, proposal_id, event, verdict, rule, reason, payload, prev_hash, hash)
		values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning seq`,
		e.Time, e.UserID, e.ProposalID, e.Event, e.Verdict, e.Rule, e.Reason, e.Payload, e.PrevHash, e.Hash).Scan(&e.Seq); err != nil {
		return e, err
	}
	return e, tx.Commit(ctx)
}

func (p *Postgres) ListAudit(ctx context.Context) ([]model.AuditEntry, error) {
	rows, err := p.db.Query(ctx, `select seq, ts, user_id, proposal_id, event, verdict, rule, reason, payload, prev_hash, hash from audit_log order by seq`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []model.AuditEntry
	for rows.Next() {
		var e model.AuditEntry
		if err := rows.Scan(&e.Seq, &e.Time, &e.UserID, &e.ProposalID, &e.Event, &e.Verdict, &e.Rule, &e.Reason, &e.Payload, &e.PrevHash, &e.Hash); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
