package agentclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"saveguard/internal/engine"
)

type Client struct {
	BaseURL string
	HTTP    *http.Client
}

func New(base string) *Client {
	return &Client{BaseURL: base, HTTP: &http.Client{Timeout: 15 * time.Second}}
}

func (c *Client) post(ctx context.Context, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return err
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("agent %s returned %d", path, res.StatusCode)
	}
	return json.Unmarshal(raw, out)
}

func (c *Client) Propose(ctx context.Context, req engine.ProposeRequest) (engine.ProposeResponse, error) {
	var out engine.ProposeResponse
	err := c.post(ctx, "/propose", req, &out)
	return out, err
}

func (c *Client) Explain(ctx context.Context, req engine.ExplainRequest) (string, error) {
	var out struct {
		Text string `json:"text"`
	}
	err := c.post(ctx, "/explain", req, &out)
	return out.Text, err
}

type SMSResult struct {
	Amount    int64  `json:"amount"`
	Direction string `json:"direction"`
	Merchant  string `json:"merchant"`
	Ref       string `json:"ref"`
}

func (c *Client) ParseSMS(ctx context.Context, text string) (SMSResult, error) {
	var out SMSResult
	err := c.post(ctx, "/parse_sms", map[string]string{"text": text}, &out)
	return out, err
}

func (c *Client) Healthy(ctx context.Context) bool {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/health", nil)
	if err != nil {
		return false
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode == http.StatusOK
}
