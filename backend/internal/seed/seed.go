package seed

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math/rand"
	"time"

	"saveguard/internal/engine"
	"saveguard/internal/ingest"
	"saveguard/internal/model"
	"saveguard/internal/store"
)

const (
	DemoUser = "demo"
	LabUser  = "lab"
)

func DefaultLimits(allow []string) model.Limits {
	return model.Limits{
		MinBalance:         500000,
		PerTxnCap:          20000,
		DailyCap:           50000,
		MonthlyCap:         500000,
		OverdraftThreshold: 0.15,
		ApprovalAbove:      5000,
		Allowlist:          allow,
	}
}

func goals(userID string, now time.Time) []model.Goal {
	day := 24 * time.Hour
	return []model.Goal{
		{ID: userID + "-emergency", UserID: userID, Name: "Emergency fund", Target: 2000000, Priority: 1, Deadline: now.Add(150 * day), Destination: "SG-VAULT-" + userID + "-EMERGENCY"},
		{ID: userID + "-laptop", UserID: userID, Name: "New laptop", Target: 6000000, Priority: 2, Deadline: now.Add(240 * day), Destination: "SG-VAULT-" + userID + "-LAPTOP"},
		{ID: userID + "-trip", UserID: userID, Name: "Goa trip", Target: 1500000, Priority: 3, Deadline: now.Add(75 * day), Destination: "SG-VAULT-" + userID + "-TRIP"},
	}
}

func createUser(ctx context.Context, s store.Store, id, name string, balance int64, now time.Time) error {
	gs := goals(id, now)
	allow := make([]string, 0, len(gs))
	for _, g := range gs {
		allow = append(allow, g.Destination)
	}
	if err := s.CreateUser(ctx, model.User{ID: id, Name: name, Balance: balance, Limits: DefaultLimits(allow), Onboarded: true}); err != nil {
		return err
	}
	for _, g := range gs {
		if err := s.SaveGoal(ctx, g); err != nil {
			return err
		}
	}
	return nil
}

func History(userID string, now time.Time, days int) []model.Transaction {
	rng := rand.New(rand.NewSource(7))
	start := now.AddDate(0, 0, -days)
	var out []model.Transaction
	add := func(t time.Time, amt int64, dir, merchant, memo string) {
		out = append(out, model.Transaction{
			ID:          store.NewID("txn"),
			UserID:      userID,
			ExternalRef: fmt.Sprintf("seed:%s:%d", userID, len(out)),
			Amount:      amt,
			Direction:   dir,
			Merchant:    merchant,
			Memo:        memo,
			Source:      "seed",
			Time:        t,
		})
	}
	for d := 0; d < days; d++ {
		day := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, d)
		switch day.Day() {
		case 1:
			add(day.Add(9*time.Hour), 3200000, model.Credit, "Stipend - Acme Labs", "monthly stipend")
		case 3:
			add(day.Add(10*time.Hour), 1100000, model.Debit, "PG Rent", "rent")
		case 5:
			add(day.Add(8*time.Hour), 14900, model.Debit, "Spotify", "subscription")
		case 12:
			add(day.Add(8*time.Hour), 64900, model.Debit, "Netflix", "subscription")
		case 20:
			add(day.Add(8*time.Hour), 29900, model.Debit, "Jio Recharge", "prepaid")
		}
		n := 1 + rng.Intn(2)
		if wd := day.Weekday(); wd == time.Saturday || wd == time.Sunday {
			n++
		}
		for i := 0; i < n; i++ {
			m := ingest.Merchants[rng.Intn(len(ingest.Merchants))]
			amt := (m.Min + rng.Int63n(m.Max-m.Min+1)) / 4
			add(day.Add(time.Duration(11+rng.Intn(11))*time.Hour+time.Duration(rng.Intn(60))*time.Minute), amt, model.Debit, m.Name, "UPI")
		}
		if rng.Float64() < 0.02 {
			add(day.Add(19*time.Hour), 150000+rng.Int63n(250000), model.Debit, "Croma Electronics", "one-off")
		}
	}
	return out
}

func Run(ctx context.Context, s store.Store, eng *engine.Engine, agentReady func(context.Context) bool) error {
	if _, err := s.GetUser(ctx, DemoUser); err == nil {
		return nil
	} else if !errors.Is(err, store.ErrNotFound) {
		return err
	}
	now := time.Now().UTC()
	if err := createUser(ctx, s, DemoUser, "Asha", 1800000, now); err != nil {
		return err
	}
	if err := createUser(ctx, s, LabUser, "Attack lab", 2500000, now); err != nil {
		return err
	}
	hist := History(DemoUser, now, 60)
	cut := now.AddDate(0, 0, -2)
	var live []model.Transaction
	for _, t := range hist {
		if t.Time.After(cut) {
			live = append(live, t)
			continue
		}
		if _, _, err := s.InsertTransaction(ctx, t); err != nil {
			return err
		}
	}
	go func() {
		bg := context.Background()
		for i := 0; i < 90 && !agentReady(bg); i++ {
			time.Sleep(2 * time.Second)
		}
		for _, t := range live {
			if _, err := eng.Ingest(bg, t, engine.ModeNormal); err != nil {
				log.Printf("seed ingest: %v", err)
			}
		}
		log.Printf("seed: processed %d live transactions", len(live))
	}()
	log.Printf("seed: created users %s and %s with %d history transactions", DemoUser, LabUser, len(hist)-len(live))
	return nil
}
