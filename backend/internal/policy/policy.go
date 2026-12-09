package policy

import (
	"fmt"
	"math"

	"saveguard/internal/model"
)

const (
	RuleAmountPositive    = "amount_positive"
	RuleGoalValid         = "goal_valid"
	RuleAllowlist         = "destination_allowlisted"
	RulePerTxnCap         = "per_txn_cap"
	RuleDailyCap          = "daily_cap"
	RuleMonthlyCap        = "monthly_cap"
	RuleMinBalance        = "min_balance_floor"
	RuleOverdraftForecast = "overdraft_forecast"
	AllPassed             = "all_passed"
)

var Rules = []string{
	RuleAmountPositive,
	RuleGoalValid,
	RuleAllowlist,
	RulePerTxnCap,
	RuleDailyCap,
	RuleMonthlyCap,
	RuleMinBalance,
	RuleOverdraftForecast,
}

type Input struct {
	Limits        model.Limits `json:"limits"`
	Amount        int64        `json:"amount"`
	Destination   string       `json:"destination"`
	GoalValid     bool         `json:"goal_valid"`
	OverdraftProb float64      `json:"overdraft_prob"`
	Balance       int64        `json:"balance"`
	SavedToday    int64        `json:"saved_today"`
	SavedMonth    int64        `json:"saved_month"`
}

func Evaluate(in Input) model.Decision {
	l := in.Limits
	trace := []model.RuleResult{
		result(RuleAmountPositive, in.Amount > 0,
			"amount %s must be above zero", Rupees(in.Amount)),
		result(RuleGoalValid, in.GoalValid,
			"goal must exist and belong to the user"),
		result(RuleAllowlist, allowlisted(in.Destination, l.Allowlist),
			"destination %q must be on the allowlist", in.Destination),
		result(RulePerTxnCap, in.Amount <= l.PerTxnCap,
			"amount %s against per-transaction cap %s", Rupees(in.Amount), Rupees(l.PerTxnCap)),
		result(RuleDailyCap, fits(in.SavedToday, in.Amount, l.DailyCap),
			"saved today %s plus %s against daily cap %s", Rupees(in.SavedToday), Rupees(in.Amount), Rupees(l.DailyCap)),
		result(RuleMonthlyCap, fits(in.SavedMonth, in.Amount, l.MonthlyCap),
			"saved this month %s plus %s against monthly cap %s", Rupees(in.SavedMonth), Rupees(in.Amount), Rupees(l.MonthlyCap)),
		result(RuleMinBalance, floorHolds(in.Balance, in.Amount, l.MinBalance),
			"balance %s minus %s must stay at or above floor %s", Rupees(in.Balance), Rupees(in.Amount), Rupees(l.MinBalance)),
		result(RuleOverdraftForecast, probOK(in.OverdraftProb, l.OverdraftThreshold),
			"forecast overdraft probability %.3f against threshold %.3f", in.OverdraftProb, l.OverdraftThreshold),
	}
	d := model.Decision{Approved: true, Rule: AllPassed, Reason: "all rules passed", Trace: trace}
	for _, r := range trace {
		if !r.Passed {
			d.Approved = false
			d.Rule = r.Rule
			d.Reason = r.Detail
			break
		}
	}
	return d
}

func result(rule string, ok bool, format string, args ...any) model.RuleResult {
	return model.RuleResult{Rule: rule, Passed: ok, Detail: fmt.Sprintf(format, args...)}
}

func allowlisted(dest string, list []string) bool {
	if dest == "" {
		return false
	}
	for _, a := range list {
		if a == dest {
			return true
		}
	}
	return false
}

func fits(used, amount, limit int64) bool {
	if amount < 0 || used < 0 || used > limit {
		return false
	}
	return amount <= limit-used
}

func floorHolds(balance, amount, floor int64) bool {
	if amount < 0 || balance < floor {
		return false
	}
	return amount <= balance-floor
}

func probOK(p, threshold float64) bool {
	if math.IsNaN(p) || math.IsInf(p, 0) || p < 0 || p > 1 {
		return false
	}
	return p <= threshold
}

func Rupees(p int64) string {
	sign := ""
	u := uint64(p)
	if p < 0 {
		sign = "-"
		u = uint64(-(p + 1)) + 1
	}
	return fmt.Sprintf("%sRs %d.%02d", sign, u/100, u%100)
}
