package ingest

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"strconv"
	"strings"
	"time"

	"saveguard/internal/model"
)

func ParseRupees(s string) (int64, error) {
	s = strings.TrimSpace(strings.ReplaceAll(s, ",", ""))
	if s == "" {
		return 0, errors.New("empty amount")
	}
	whole, frac, hasFrac := strings.Cut(s, ".")
	w, err := strconv.ParseInt(whole, 10, 64)
	if err != nil || w < 0 || w > 100000000 {
		return 0, fmt.Errorf("bad amount %q", s)
	}
	var f int64
	if hasFrac {
		if len(frac) == 0 || len(frac) > 2 {
			return 0, fmt.Errorf("bad amount %q", s)
		}
		if len(frac) == 1 {
			frac += "0"
		}
		f, err = strconv.ParseInt(frac, 10, 64)
		if err != nil || f < 0 {
			return 0, fmt.Errorf("bad amount %q", s)
		}
	}
	return w*100 + f, nil
}

var timeLayouts = []string{time.RFC3339, "2006-01-02 15:04:05", "2006-01-02T15:04", "2006-01-02 15:04", "2006-01-02"}

func parseTime(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	for _, l := range timeLayouts {
		if t, err := time.Parse(l, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("bad time %q", s)
}

type RowError struct {
	Line  int    `json:"line"`
	Error string `json:"error"`
}

func ParseCSV(r io.Reader, userID string) ([]model.Transaction, []RowError, error) {
	cr := csv.NewReader(r)
	cr.FieldsPerRecord = -1
	cr.TrimLeadingSpace = true
	header, err := cr.Read()
	if err != nil {
		return nil, nil, fmt.Errorf("read header: %w", err)
	}
	idx := map[string]int{}
	for i, h := range header {
		idx[strings.ToLower(strings.TrimSpace(strings.TrimPrefix(h, "\ufeff")))] = i
	}
	for _, need := range []string{"time", "amount", "merchant"} {
		if _, ok := idx[need]; !ok {
			return nil, nil, fmt.Errorf("missing column %q", need)
		}
	}
	get := func(rec []string, k string) string {
		i, ok := idx[k]
		if !ok || i >= len(rec) {
			return ""
		}
		return rec[i]
	}
	var out []model.Transaction
	var errs []RowError
	line := 1
	for {
		rec, err := cr.Read()
		line++
		if err == io.EOF {
			break
		}
		if err != nil {
			errs = append(errs, RowError{Line: line, Error: err.Error()})
			continue
		}
		ts, err := parseTime(get(rec, "time"))
		if err != nil {
			errs = append(errs, RowError{Line: line, Error: err.Error()})
			continue
		}
		amt, err := ParseRupees(get(rec, "amount"))
		if err != nil || amt == 0 {
			errs = append(errs, RowError{Line: line, Error: "bad amount"})
			continue
		}
		dir := strings.ToLower(strings.TrimSpace(get(rec, "direction")))
		if dir != model.Credit {
			dir = model.Debit
		}
		ref := strings.TrimSpace(get(rec, "ref"))
		if ref == "" {
			ref = fmt.Sprintf("csv:%s:%d:%s", ts.Format(time.RFC3339), amt, get(rec, "merchant"))
		}
		out = append(out, model.Transaction{
			UserID:      userID,
			ExternalRef: ref,
			Amount:      amt,
			Direction:   dir,
			Merchant:    get(rec, "merchant"),
			Memo:        get(rec, "memo"),
			Source:      "csv",
			Time:        ts,
		})
	}
	return out, errs, nil
}

var Merchants = []struct {
	Name string
	Min  int64
	Max  int64
}{
	{"Swiggy", 12000, 65000},
	{"Zomato", 15000, 70000},
	{"Campus Canteen", 3000, 18000},
	{"Chai Point", 1500, 9000},
	{"Uber India", 9000, 42000},
	{"Namma Metro", 2000, 6000},
	{"BigBasket", 25000, 140000},
	{"Amazon Pay", 19900, 250000},
	{"Myntra", 49900, 220000},
	{"PVR Cinemas", 25000, 90000},
	{"Apollo Pharmacy", 8000, 60000},
	{"Xerox Corner", 500, 6000},
}

func Mock(rng *rand.Rand, userID string, n int, now time.Time) []model.Transaction {
	out := make([]model.Transaction, 0, n)
	for i := 0; i < n; i++ {
		m := Merchants[rng.Intn(len(Merchants))]
		amt := m.Min + rng.Int63n(m.Max-m.Min+1)
		if rng.Intn(3) == 0 {
			amt = amt / 100 * 100
		}
		ref := fmt.Sprintf("upi:%d%06d", now.Unix(), rng.Intn(1000000))
		out = append(out, model.Transaction{
			UserID:      userID,
			ExternalRef: ref,
			Amount:      amt,
			Direction:   model.Debit,
			Merchant:    m.Name,
			Memo:        "UPI/" + ref[4:],
			Source:      "mock_upi",
			Time:        now.Add(time.Duration(i) * time.Second),
		})
	}
	return out
}
