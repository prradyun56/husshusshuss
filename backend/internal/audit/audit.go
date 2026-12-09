package audit

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"strings"
	"time"

	"saveguard/internal/model"
)

var Genesis = strings.Repeat("0", 64)

func Normalize(t time.Time) time.Time {
	return t.UTC().Truncate(time.Microsecond)
}

func Hash(e model.AuditEntry) string {
	h := sha256.New()
	fields := []string{
		e.PrevHash,
		Normalize(e.Time).Format(time.RFC3339Nano),
		e.UserID,
		e.ProposalID,
		e.Event,
		e.Verdict,
		e.Rule,
		e.Reason,
		e.Payload,
	}
	var n [8]byte
	for _, f := range fields {
		binary.BigEndian.PutUint64(n[:], uint64(len(f)))
		h.Write(n[:])
		h.Write([]byte(f))
	}
	return hex.EncodeToString(h.Sum(nil))
}

func Seal(e model.AuditEntry, prev string) model.AuditEntry {
	e.Time = Normalize(e.Time)
	e.PrevHash = prev
	e.Hash = Hash(e)
	return e
}

type Report struct {
	OK      bool  `json:"ok"`
	Entries int   `json:"entries"`
	BadSeq  int64 `json:"bad_seq,omitempty"`
}

func Verify(entries []model.AuditEntry) Report {
	prev := Genesis
	for _, e := range entries {
		if e.PrevHash != prev || Hash(e) != e.Hash {
			return Report{OK: false, Entries: len(entries), BadSeq: e.Seq}
		}
		prev = e.Hash
	}
	return Report{OK: true, Entries: len(entries)}
}
