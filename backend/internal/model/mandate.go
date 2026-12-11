package model

import (
	"fmt"
	"slices"
	"time"
)

// Mandate is a standing permission the user gives the agent to save on its own.
// Anything outside it still waits for the user's tap, and the policy engine's
// guardrails apply either way: a mandate can only narrow what runs unattended.
type Mandate struct {
	Active     bool       `json:"active"`
	MaxPerSave int64      `json:"max_per_save"`
	DailyMax   int64      `json:"daily_max"`
	MonthlyMax int64      `json:"monthly_max"`
	MinFree    int64      `json:"min_free"`
	Goals      []string   `json:"goals"`
	ExpiresAt  *time.Time `json:"expires_at,omitempty"`
	UpdatedAt  time.Time  `json:"updated_at"`
}

func rs(p int64) string { return fmt.Sprintf("Rs %d.%02d", p/100, p%100) }

// Validate checks a mandate the user is about to grant.
func (m Mandate) Validate(now time.Time) error {
	if !m.Active {
		return nil
	}
	if m.MaxPerSave <= 0 || m.DailyMax <= 0 || m.MonthlyMax <= 0 {
		return fmt.Errorf("per-save, daily and monthly limits must be above zero")
	}
	if m.MaxPerSave > m.DailyMax || m.DailyMax > m.MonthlyMax {
		return fmt.Errorf("limits must satisfy per save <= daily <= monthly")
	}
	if m.MinFree < 0 {
		return fmt.Errorf("minimum free balance must not be negative")
	}
	if m.ExpiresAt != nil && !m.ExpiresAt.After(now) {
		return fmt.Errorf("expiry must be in the future")
	}
	return nil
}

// Covers reports whether the agent may execute this saving without asking.
// free is the free-to-spend balance before the saving.
func (m *Mandate) Covers(amount int64, goalID string, free, savedToday, savedMonth int64, now time.Time) (bool, string) {
	switch {
	case m == nil || !m.Active:
		return false, "no active mandate"
	case m.ExpiresAt != nil && !now.Before(*m.ExpiresAt):
		return false, "your mandate has expired"
	case len(m.Goals) > 0 && !slices.Contains(m.Goals, goalID):
		return false, "this goal is not in your mandate"
	case amount > m.MaxPerSave:
		return false, "above your mandate's " + rs(m.MaxPerSave) + " per save"
	case savedToday+amount > m.DailyMax:
		return false, "would pass your mandate's " + rs(m.DailyMax) + " daily limit"
	case savedMonth+amount > m.MonthlyMax:
		return false, "would pass your mandate's " + rs(m.MonthlyMax) + " monthly limit"
	case free-amount < m.MinFree:
		return false, "would leave less than " + rs(m.MinFree) + " free to spend"
	}
	return true, "within your mandate"
}
