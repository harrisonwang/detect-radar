package handler

import (
	"bytes"
	"context"
	"detect-radar/internal/journal"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"detect-radar/internal/config"
	"detect-radar/internal/repository"
	"detect-radar/internal/scan"
	"detect-radar/internal/telemetry"
	"github.com/gofiber/fiber/v2"
)

func TestFeedbackReplyEmailAndOptionalSubmission(t *testing.T) {
	for _, tc := range []struct {
		name, reply, note string
		status            int
	}{
		{"anonymous", "", "", 204},
		{"with_reply", " visitor+tag@example.com ", "反馈", 204},
		{"unicode_limit", "visitor@example.com", strings.Repeat("🌏", 500), 204},
		{"bad_email", "not-an-email", "", 400},
		{"header_injection", "a@example.com\r\nBcc: victim@example.com", "", 400},
		{"display_name", "Someone <a@example.com>", "", 400},
		{"multiple", "a@example.com,b@example.com", "", 400},
		{"too_long_note", "", strings.Repeat("字", 501), 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			outbox, err := repository.NewMailOutbox(store.DB())
			if err != nil {
				t.Fatal(err)
			}
			mailer := journal.NewMailer(outbox, config.MailConfig{From: "noreply@detectradar.com", To: "feedback@detectradar.com"})
			h := NewScanHandler(&scan.ScanService{}, journal.NewJournal(store, mailer))
			app := fiber.New()
			app.Post("/scans/:id/feedback", h.SubmitFeedback)
			body, _ := json.Marshal(map[string]string{"category": "other", "note": tc.note, "reply_email": tc.reply})
			req := httptest.NewRequest("POST", "/scans/scan-test/feedback", bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			resp, err := app.Test(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			if resp.StatusCode != tc.status {
				t.Fatalf("status=%d want=%d", resp.StatusCode, tc.status)
			}
			job, err := outbox.Next(context.Background(), time.Now().Add(time.Second))
			if err != nil {
				t.Fatal(err)
			}
			if tc.status == 400 {
				if job != nil {
					t.Fatal("invalid input queued email")
				}
				return
			}
			if job == nil {
				t.Fatal("successful feedback did not queue notification")
			}
			var saved map[string]any
			if err = store.Walk(context.Background(), func(raw []byte) error { return json.Unmarshal(raw, &saved) }); err != nil {
				t.Fatal(err)
			}
			if saved["scan_id"] != "scan-test" || saved["category"] != "other" {
				t.Fatalf("wrong feedback: %v", saved)
			}
			if tc.reply != "" && saved["reply_email"] != strings.TrimSpace(tc.reply) {
				t.Fatalf("reply email not saved: %v", saved["reply_email"])
			}
			if job.Message.ReplyTo != strings.TrimSpace(tc.reply) {
				t.Fatal("reply address was not queued")
			}
			if tc.reply == "" {
				if _, ok := saved["reply_email"]; ok {
					t.Fatal("anonymous feedback stored email field")
				}
			}
		})
	}
}
