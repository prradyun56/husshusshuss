package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"time"

	"saveguard/internal/agentclient"
	"saveguard/internal/api"
	"saveguard/internal/engine"
	"saveguard/internal/seed"
	"saveguard/internal/store"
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
	eng := engine.New(st, agent)
	if env("SEED", "true") == "true" {
		if err := seed.Run(ctx, st, eng, agent.Healthy); err != nil {
			log.Fatal(err)
		}
	}
	srv := &api.Server{Store: st, Engine: eng, SMS: agent, AgentURL: agentURL}
	addr := env("ADDR", ":8080")
	log.Printf("listening on %s, agent at %s", addr, agentURL)
	hs := &http.Server{Addr: addr, Handler: srv.Router(), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(hs.ListenAndServe())
}
