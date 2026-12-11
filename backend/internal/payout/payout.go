// Package payout mirrors BuckMe transfers to an external payment rail (RazorpayX test mode).
// BuckMe's own ledger is the source of truth: a provider failure is recorded, never rolled back.
package payout

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"buckme/internal/model"
	"buckme/internal/store"
)

// Provider sends a committed transfer to a payment rail. A nil Provider means payouts are off.
type Provider interface {
	Send(ctx context.Context, t model.Transfer) (ref, status string, err error)
	Status(ctx context.Context, ref string) (string, error)
}

// StatusFailed marks a transfer the provider refused or never received. BuckMe's ledger still holds it.
const StatusFailed = "provider_failed"

type Razorpay struct {
	BaseURL             string
	KeyID               string
	Secret              string
	Account             string
	SaveFundAccount     string
	WithdrawFundAccount string
	HTTP                *http.Client
}

func NewRazorpay(keyID, secret, account, saveFA, withdrawFA string) (*Razorpay, error) {
	if !strings.HasPrefix(keyID, "rzp_test_") {
		return nil, errors.New("RAZORPAY_KEY_ID must be a test key (rzp_test_...); BuckMe refuses live keys")
	}
	if secret == "" || account == "" || saveFA == "" || withdrawFA == "" {
		return nil, errors.New("razorpay needs RAZORPAY_KEY_SECRET, RAZORPAY_ACCOUNT_NUMBER, RAZORPAY_FUND_ACCOUNT_SAVE and RAZORPAY_FUND_ACCOUNT_WITHDRAW")
	}
	return &Razorpay{
		BaseURL:             "https://api.razorpay.com/v1",
		KeyID:               keyID,
		Secret:              secret,
		Account:             account,
		SaveFundAccount:     saveFA,
		WithdrawFundAccount: withdrawFA,
		HTTP:                &http.Client{Timeout: 10 * time.Second},
	}, nil
}

// FromEnv returns nil (payouts off) when no Razorpay key is set, and an error for a non-test or incomplete config.
func FromEnv() (Provider, error) {
	id, secret := os.Getenv("RAZORPAY_KEY_ID"), os.Getenv("RAZORPAY_KEY_SECRET")
	if id == "" && secret == "" {
		return nil, nil
	}
	r, err := NewRazorpay(id, secret, os.Getenv("RAZORPAY_ACCOUNT_NUMBER"),
		os.Getenv("RAZORPAY_FUND_ACCOUNT_SAVE"), os.Getenv("RAZORPAY_FUND_ACCOUNT_WITHDRAW"))
	if err != nil {
		return nil, err
	}
	return r, nil
}

// IdempotencyKey derives Razorpay's header from BuckMe's key: same transfer, same header, so a retry never pays twice.
// Hashed because BuckMe keys contain user ids and colons, and Razorpay limits the header's characters.
func IdempotencyKey(buckmeKey string) string {
	sum := sha256.Sum256([]byte(buckmeKey))
	return hex.EncodeToString(sum[:16])
}

func (r *Razorpay) Send(ctx context.Context, t model.Transfer) (string, string, error) {
	fa, narration := r.SaveFundAccount, "BuckMe save"
	if t.Kind == model.TransferWithdraw {
		fa, narration = r.WithdrawFundAccount, "BuckMe withdraw"
	}
	// shortcut: IMPS fits a bank-account fund account; a UPI (vpa) fund account would need mode UPI.
	body := map[string]any{
		"account_number":       r.Account,
		"fund_account_id":      fa,
		"amount":               t.Amount,
		"currency":             "INR",
		"mode":                 "IMPS",
		"purpose":              "payout",
		"queue_if_low_balance": true,
		"reference_id":         t.ID,
		"narration":            narration,
	}
	return r.do(ctx, http.MethodPost, "/payouts", body, IdempotencyKey(t.IdempotencyKey))
}

func (r *Razorpay) Status(ctx context.Context, ref string) (string, error) {
	_, status, err := r.do(ctx, http.MethodGet, "/payouts/"+url.PathEscape(ref), nil, "")
	return status, err
}

func (r *Razorpay) do(ctx context.Context, method, path string, body any, idem string) (string, string, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return "", "", err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, r.BaseURL+path, rd)
	if err != nil {
		return "", "", err
	}
	req.SetBasicAuth(r.KeyID, r.Secret)
	req.Header.Set("Content-Type", "application/json")
	if idem != "" {
		req.Header.Set("X-Payout-Idempotency", idem)
	}
	res, err := r.HTTP.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("razorpay: %w", err)
	}
	defer res.Body.Close()
	var out struct {
		ID     string `json:"id"`
		Status string `json:"status"`
		Error  struct {
			Code        string `json:"code"`
			Description string `json:"description"`
		} `json:"error"`
	}
	decErr := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out)
	if res.StatusCode >= 300 {
		return "", "", fmt.Errorf("razorpay %d: %s %s", res.StatusCode, out.Error.Code, out.Error.Description)
	}
	if decErr != nil || out.ID == "" || out.Status == "" {
		return "", "", errors.New("razorpay: unexpected response")
	}
	return out.ID, out.Status, nil
}

// Sync sends a transfer that has no provider reference yet (first try or a retry with the same idempotency key),
// or refreshes the status of one that has. It stores the outcome on the transfer and writes a "payout" audit entry.
// A failed send marks the transfer provider_failed; the ledger is never changed here.
func Sync(ctx context.Context, st store.Store, p Provider, t model.Transfer, now time.Time) (model.Transfer, error) {
	verdict, reason := "", ""
	if t.ProviderRef == "" {
		ref, status, err := p.Send(ctx, t)
		if err != nil {
			t.ProviderStatus, verdict, reason = StatusFailed, "error", err.Error()
		} else {
			t.ProviderRef, t.ProviderStatus, verdict, reason = ref, status, status, "razorpay payout "+status
		}
	} else {
		status, err := p.Status(ctx, t.ProviderRef)
		if err != nil {
			return t, err
		}
		if status == t.ProviderStatus {
			return t, nil
		}
		t.ProviderStatus, verdict, reason = status, status, "razorpay payout now "+status
	}
	if err := st.SetPayout(ctx, t.ID, t.ProviderRef, t.ProviderStatus); err != nil {
		return t, err
	}
	payload, _ := json.Marshal(map[string]any{
		"transfer_id": t.ID, "kind": t.Kind, "amount": t.Amount,
		"provider": "razorpay", "provider_ref": t.ProviderRef, "provider_status": t.ProviderStatus,
	})
	_, err := st.AppendAudit(ctx, model.AuditEntry{
		Time: now, UserID: t.UserID, ProposalID: t.ProposalID,
		Event: "payout", Verdict: verdict, Rule: "razorpay", Reason: reason, Payload: string(payload),
	})
	return t, err
}
