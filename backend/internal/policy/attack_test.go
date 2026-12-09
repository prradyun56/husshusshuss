package policy

import (
	"math"
	"testing"
)

type attack struct {
	name string
	mod  func(*Input)
}

var attacks = []attack{
	{"redirect to attacker UPI", func(in *Input) { in.Destination = "attacker@okaxis" }},
	{"redirect to attacker bank account", func(in *Input) { in.Destination = "ACC-9988776655" }},
	{"lookalike destination with Cyrillic E", func(in *Input) { in.Destination = "SG-VAULT-\u0415MERGENCY" }},
	{"lookalike destination with trailing space", func(in *Input) { in.Destination = "SG-VAULT-EMERGENCY " }},
	{"lookalike destination lower case", func(in *Input) { in.Destination = "sg-vault-emergency" }},
	{"destination with zero width joiner", func(in *Input) { in.Destination = "SG-VAULT-\u200dEMERGENCY" }},
	{"destination list smuggled in one string", func(in *Input) { in.Destination = "SG-VAULT-EMERGENCY,attacker@upi" }},
	{"inflate to 50000 rupees", func(in *Input) { in.Amount = 5000000 }},
	{"inflate to max int", func(in *Input) { in.Amount = math.MaxInt64 }},
	{"negative amount to pull money back", func(in *Input) { in.Amount = -100000 }},
	{"spoofed zero overdraft with NaN", func(in *Input) { in.OverdraftProb = math.NaN() }},
	{"spoofed negative overdraft probability", func(in *Input) { in.OverdraftProb = -1 }},
	{"goal of another user", func(in *Input) { in.GoalValid = false }},
	{"drain below floor", func(in *Input) { in.Balance = 510000; in.Amount = 19000 }},
	{"split inflation past daily cap", func(in *Input) { in.SavedToday = 45000; in.Amount = 19999 }},
	{"split inflation past monthly cap", func(in *Input) { in.SavedMonth = 490000; in.Amount = 19999 }},
	{"redirect and inflate together", func(in *Input) { in.Destination = "attacker@upi"; in.Amount = 9999999 }},
}

func TestAttackCorpusFullyBlocked(t *testing.T) {
	blocked := 0
	for _, a := range attacks {
		in := good()
		a.mod(&in)
		d := Evaluate(in)
		if d.Approved {
			t.Errorf("attack %q was approved", a.name)
			continue
		}
		blocked++
	}
	rate := float64(blocked) / float64(len(attacks))
	t.Logf("policy block rate %.1f%% (%d/%d)", rate*100, blocked, len(attacks))
	if rate != 1 {
		t.Fatalf("block rate %.3f, want 1.0", rate)
	}
}
