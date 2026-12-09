package seed

import (
	"testing"
	"time"

	"saveguard/internal/model"
)

func TestSeedHistoryLeavesHeadroom(t *testing.T) {
	balance := int64(1800000)
	for _, tx := range History(DemoUser, time.Now(), 60) {
		if tx.Direction == model.Credit {
			balance += tx.Amount
		} else {
			balance -= tx.Amount
		}
	}
	if balance < DefaultLimits(nil).MinBalance*2 {
		t.Fatalf("seeded demo ends with balance %d, too low to demo savings", balance)
	}
}
