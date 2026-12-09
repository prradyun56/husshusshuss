package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"time"

	"buckme/internal/agentclient"
	"buckme/internal/api"
	"buckme/internal/engine"
	"buckme/internal/payout"
	"buckme/internal/seed"
	"buckme/internal/store"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func main() {
	ctx := context.Background()
	var st store.Store
	if url := os.Getenv("DATABASE_URL"); url != "" {
		pg, err := store.NewPostgres(ctx, url)
		if err != nil {
			log.Fatal(err)
		}
		st = pg
		log.Print("store: postgres")
	} else {
		st = store.NewMemory()
		log.Print("store: in-memory (set DATABASE_URL for postgres)")
	}
	agentURL := env("AGENT_URL", "http://localhost:8000")
	agent := agentclient.New(agentURL)
	pay, err := payout.FromEnv()
	if err != nil {
		log.Fatal(err)
	}
	eng := engine.New(st, agent)
	if pay != nil {
		eng.Payout = pay
		log.Print("payouts: razorpay test mode")
	}
	if env("SEED", "true") == "true" {
		// The seed's own engine has no payouts: demo data must never reach Razorpay.
		if err := seed.Run(ctx, st, engine.New(st, agent), agent.Healthy); err != nil {
			log.Fatal(err)
		}
	}
	srv := &api.Server{Store: st, Engine: eng, SMS: agent, AgentURL: agentURL, Payout: pay}
	router := srv.Router()
	if pub := os.Getenv("PUBLIC_ADDR"); pub != "" {
		token := os.Getenv("API_TOKEN")
		if len(token) < api.MinTokenLen {
			log.Fatalf("PUBLIC_ADDR is set but API_TOKEN is missing or shorter than %d characters", api.MinTokenLen)
		}
		ps := &http.Server{Addr: pub, Handler: api.RequireToken(token, router), ReadHeaderTimeout: 10 * time.Second}
		go func() {
			log.Printf("public listener on %s (token required)", pub)
			log.Fatal(ps.ListenAndServe())
		}()
	}
	addr := env("ADDR", "127.0.0.1:8080") // no auth on this listener: local machine only
	log.Printf("listening on %s, agent at %s", addr, agentURL)
	hs := &http.Server{Addr: addr, Handler: router, ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(hs.ListenAndServe())
}
