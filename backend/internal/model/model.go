package model

import "time"

type Limits struct {
	MinBalance         int64    `json:"min_balance"`
	PerTxnCap          int64    `json:"per_txn_cap"`
	DailyCap           int64    `json:"daily_cap"`
	MonthlyCap         int64    `json:"monthly_cap"`
	OverdraftThreshold float64  `json:"overdraft_threshold"`
	ApprovalAbove      int64    `json:"approval_above"`
	Allowlist          []string `json:"allowlist"`
	Mandate            *Mandate `json:"mandate,omitempty"`
}

type User struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Balance   int64  `json:"balance"`
	Limits    Limits `json:"limits"`
	Onboarded bool   `json:"onboarded"`
}

type Goal struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	Name        string    `json:"name"`
	Target      int64     `json:"target"`
	Saved       int64     `json:"saved"`
	Priority    int       `json:"priority"`
	Deadline    time.Time `json:"deadline"`
	Destination string    `json:"destination"`
	Lock        string    `json:"lock"`
}

const (
	LockFlexible = "flexible"
	LockDeadline = "until_deadline"
	LockTarget   = "until_target"
)

func ValidLock(l string) bool {
	return l == LockFlexible || l == LockDeadline || l == LockTarget
}

func (g Goal) Unlocked(now time.Time) (bool, string) {
	switch g.Lock {
	case LockDeadline:
		if !now.Before(g.Deadline) {
			return true, "deadline reached, available any time"
		}
		return false, "locked until " + g.Deadline.Format("2 Jan 2006")
	case LockTarget:
		if g.Saved >= g.Target {
			return true, "target reached, available any time"
		}
		return false, "locked until the target is reached"
	default:
		return true, "available any time"
	}
}

const (
	Debit  = "debit"
	Credit = "credit"
)

type Transaction struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	ExternalRef string    `json:"external_ref"`
	Amount      int64     `json:"amount"`
	Direction   string    `json:"direction"`
	Merchant    string    `json:"merchant"`
	Memo        string    `json:"memo"`
	Category    string    `json:"category"`
	Source      string    `json:"source"`
	Time        time.Time `json:"time"`
}

const (
	StatusExecuted        = "executed"
	StatusRejected        = "rejected"
	StatusPendingApproval = "pending_approval"
	StatusDeclined        = "declined"
	StatusSkipped         = "skipped"
	StatusAgentError      = "agent_error"
	StatusFailed          = "failed"
)

type RuleResult struct {
	Rule   string `json:"rule"`
	Passed bool   `json:"passed"`
	Detail string `json:"detail"`
}

type Decision struct {
	Approved bool         `json:"approved"`
	Rule     string       `json:"rule"`
	Reason   string       `json:"reason"`
	Trace    []RuleResult `json:"trace"`
}

type Proposal struct {
	ID            string       `json:"id"`
	UserID        string       `json:"user_id"`
	TxnID         string       `json:"txn_id"`
	GoalID        string       `json:"goal_id"`
	Destination   string       `json:"destination"`
	Amount        int64        `json:"amount"`
	Reason        string       `json:"reason"`
	OverdraftProb float64      `json:"overdraft_prob"`
	Strategy      string       `json:"strategy"`
	Status        string       `json:"status"`
	Rule          string       `json:"rule"`
	PolicyReason  string       `json:"policy_reason"`
	Explanation   string       `json:"explanation"`
	Trace         []RuleResult `json:"trace"`
	CreatedAt     time.Time    `json:"created_at"`
	DecidedAt     *time.Time   `json:"decided_at"`
}

type Transfer struct {
	ID             string    `json:"id"`
	IdempotencyKey string    `json:"idempotency_key"`
	UserID         string    `json:"user_id"`
	GoalID         string    `json:"goal_id"`
	ProposalID     string    `json:"proposal_id"`
	Amount         int64     `json:"amount"`
	Time           time.Time `json:"time"`
	Kind           string    `json:"kind"`
	ProviderRef    string    `json:"provider_ref,omitempty"`
	ProviderStatus string    `json:"provider_status,omitempty"`
}

const (
	TransferSave     = "save"
	TransferWithdraw = "withdraw"
)

type LedgerEntry struct {
	ID         int64     `json:"id"`
	TransferID string    `json:"transfer_id"`
	Account    string    `json:"account"`
	Amount     int64     `json:"amount"`
	Time       time.Time `json:"time"`
}

type AuditEntry struct {
	Seq        int64     `json:"seq"`
	Time       time.Time `json:"time"`
	UserID     string    `json:"user_id"`
	ProposalID string    `json:"proposal_id"`
	Event      string    `json:"event"`
	Verdict    string    `json:"verdict"`
	Rule       string    `json:"rule"`
	Reason     string    `json:"reason"`
	Payload    string    `json:"payload"`
	PrevHash   string    `json:"prev_hash"`
	Hash       string    `json:"hash"`
}

func CheckingAccount(userID string) string { return "user:" + userID + ":checking" }

func GoalAccount(goalID string) string { return "goal:" + goalID }

func SetAside(goals []Goal) int64 {
	var total int64
	for _, g := range goals {
		total += g.Saved
	}
	return total
}

func FreeBalance(balance int64, goals []Goal) int64 {
	return balance - SetAside(goals)
}
