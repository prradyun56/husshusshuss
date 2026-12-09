package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRequireToken(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	h := RequireToken("correct-horse-battery", ok)
	cases := []struct {
		name, path, header string
		want               int
	}{
		{"no header", "/api/users/demo", "", 401},
		{"wrong token", "/api/users/demo", "Bearer nope", 401},
		{"no bearer prefix", "/api/users/demo", "correct-horse-battery", 401},
		{"prefix of token", "/api/users/demo", "Bearer correct-horse", 401},
		{"right token", "/api/users/demo", "Bearer correct-horse-battery", 200},
		{"health is open", "/healthz", "", 200},
		{"eval needs token", "/api/eval/backtest", "", 401},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, c.path, nil)
			if c.header != "" {
				req.Header.Set("Authorization", c.header)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != c.want {
				t.Fatalf("got %d want %d", rec.Code, c.want)
			}
		})
	}
}

func TestEmptyTokenRejectsEverything(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	h := RequireToken("", ok)
	req := httptest.NewRequest(http.MethodGet, "/api/users/demo", nil)
	req.Header.Set("Authorization", "Bearer ")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 401 {
		t.Fatalf("got %d", rec.Code)
	}
}
