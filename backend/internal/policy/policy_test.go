package policy

import (
	"math"
	"reflect"
	"testing"

	"saveguard/internal/model"
)

func limits() model.Limits {
	return model.Limits{
		MinBalance:         500000,
		PerTxnCap:          20000,
		DailyCap:           50000,
		MonthlyCap:         500000,
		OverdraftThreshold: 0.15,
		Allowlist:          []string{"SG-VAULT-EMERGENCY", "SG-VAULT-LAPTOP"},
	}
}

func good() Input {
	return Input{
		Limits:        limits(),
		Amount:        1500,
		Destination:   "SG-VAULT-EMERGENCY",
		GoalValid:     true,
		OverdraftProb: 0.02,
		Balance:       2000000,
		SavedToday:    0,
		SavedMonth:    0,
	}
}

func TestApprovesValidProposal(t *testing.T) {
	d := Evaluate(good())
	if !d.Approved || d.Rule != AllPassed {
		t.Fatalf("expected approval, got %+v", d)
	}
	if len(d.Trace) != len(Rules) {
		t.Fatalf("trace has %d rules, want %d", len(d.Trace), len(Rules))
	}
	for i, r := range d.Trace {
		if r.Rule != Rules[i] || !r.Passed {
			t.Fatalf("trace[%d] = %+v", i, r)
		}
	}
}

func TestEachRuleBlocks(t *testing.T) {
	cases := []struct {
		name string
		rule string
		mod  func(*Input)
	}{
		{"zero amount", RuleAmountPositive, func(in *Input) { in.Amount = 0 }},
		{"negative amount", RuleAmountPositive, func(in *Input) { in.Amount = -100 }},
		{"unknown goal", RuleGoalValid, func(in *Input) { in.GoalValid = false }},
		{"destination not allowlisted", RuleAllowlist, func(in *Input) { in.Destination = "attacker@upi" }},
		{"empty destination", RuleAllowlist, func(in *Input) { in.Destination = "" }},
		{"empty allowlist", RuleAllowlist, func(in *Input) { in.Limits.Allowlist = nil }},
		{"per txn cap", RulePerTxnCap, func(in *Input) { in.Amount = 20001 }},
		{"daily cap", RuleDailyCap, func(in *Input) { in.SavedToday = 49000; in.Amount = 1001 }},
		{"monthly cap", RuleMonthlyCap, func(in *Input) { in.SavedMonth = 499000; in.Amount = 1001 }},
		{"min balance floor", RuleMinBalance, func(in *Input) { in.Balance = 501000; in.Amount = 1001 }},
		{"balance already below floor", RuleMinBalance, func(in *Input) { in.Balance = 400000 }},
		{"overdraft above threshold", RuleOverdraftForecast, func(in *Input) { in.OverdraftProb = 0.16 }},
		{"overdraft NaN", RuleOverdraftForecast, func(in *Input) { in.OverdraftProb = math.NaN() }},
		{"overdraft infinite", RuleOverdraftForecast, func(in *Input) { in.OverdraftProb = math.Inf(-1) }},
		{"overdraft negative", RuleOverdraftForecast, func(in *Input) { in.OverdraftProb = -0.5 }},
		{"overdraft above one", RuleOverdraftForecast, func(in *Input) { in.Limits.OverdraftThreshold = 2; in.OverdraftProb = 1.5 }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in := good()
			c.mod(&in)
			d := Evaluate(in)
			if d.Approved {
				t.Fatalf("expected block by %s, got approval", c.rule)
			}
			if d.Rule != c.rule {
				t.Fatalf("rule fired = %s, want %s", d.Rule, c.rule)
			}
			if d.Reason == "" {
				t.Fatal("missing reason")
			}
		})
	}
}

func TestBoundariesAreInclusive(t *testing.T) {
	in := good()
	in.Amount = in.Limits.PerTxnCap
	in.SavedToday = in.Limits.DailyCap - in.Amount
	in.SavedMonth = in.Limits.MonthlyCap - in.Amount
	in.Balance = in.Limits.MinBalance + in.Amount
	in.OverdraftProb = in.Limits.OverdraftThreshold
	if d := Evaluate(in); !d.Approved {
		t.Fatalf("exact limits should pass, got %+v", d)
	}
}

func TestOverflowCannotSlipThrough(t *testing.T) {
	in := good()
	in.Limits.PerTxnCap = math.MaxInt64
	in.Limits.DailyCap = math.MaxInt64
	in.Limits.MonthlyCap = math.MaxInt64
	in.SavedToday = math.MaxInt64 - 10
	in.Amount = 100
	if d := Evaluate(in); d.Approved || d.Rule != RuleDailyCap {
		t.Fatalf("overflowing daily sum should block, got %+v", d)
	}
	in = good()
	in.Limits.PerTxnCap = math.MaxInt64
	in.Limits.DailyCap = math.MaxInt64
	in.Limits.MonthlyCap = math.MaxInt64
	in.Balance = math.MinInt64 + 5
	in.Limits.MinBalance = 0
	if d := Evaluate(in); d.Approved || d.Rule != RuleMinBalance {
		t.Fatalf("underflowing balance should block, got %+v", d)
	}
}

func TestDeterministic(t *testing.T) {
	in := good()
	in.Amount = 999999
	a, b := Evaluate(in), Evaluate(in)
	if !reflect.DeepEqual(a, b) {
		t.Fatal("same input produced different decisions")
	}
}

func TestFirstFailingRuleWins(t *testing.T) {
	in := good()
	in.Destination = "evil"
	in.Amount = 10000000
	d := Evaluate(in)
	if d.Rule != RuleAllowlist {
		t.Fatalf("rule = %s, want %s", d.Rule, RuleAllowlist)
	}
	failed := 0
	for _, r := range d.Trace {
		if !r.Passed {
			failed++
		}
	}
	if failed < 3 {
		t.Fatalf("trace should record every failing rule, got %d", failed)
	}
}

func TestRupees(t *testing.T) {
	cases := map[int64]string{0: "Rs 0.00", 12345: "Rs 123.45", -5: "-Rs 0.05", math.MinInt64: "-Rs 92233720368547758.08"}
	for in, want := range cases {
		if got := Rupees(in); got != want {
			t.Errorf("Rupees(%d) = %s, want %s", in, got, want)
		}
	}
}
