package model

import (
	"testing"
	"time"
)

func TestGoalUnlocked(t *testing.T) {
	now := time.Date(2026, 12, 9, 0, 0, 0, 0, time.UTC)
	future := now.AddDate(0, 3, 0)
	past := now.AddDate(0, -1, 0)
	cases := []struct {
		name string
		g    Goal
		want bool
	}{
		{"flexible", Goal{Lock: LockFlexible, Deadline: future}, true},
		{"empty means flexible", Goal{Deadline: future}, true},
		{"deadline in future", Goal{Lock: LockDeadline, Deadline: future}, false},
		{"deadline passed", Goal{Lock: LockDeadline, Deadline: past}, true},
		{"deadline exactly now", Goal{Lock: LockDeadline, Deadline: now}, true},
		{"target not reached", Goal{Lock: LockTarget, Target: 1000, Saved: 999}, false},
		{"target reached", Goal{Lock: LockTarget, Target: 1000, Saved: 1000}, true},
	}
	for _, c := range cases {
		if got, note := c.g.Unlocked(now); got != c.want || note == "" {
			t.Errorf("%s: got %v %q", c.name, got, note)
		}
	}
	if ValidLock("never") || !ValidLock(LockTarget) {
		t.Fatal("ValidLock")
	}
}
