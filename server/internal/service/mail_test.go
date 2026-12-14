package service

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"detect-radar/internal/config"
	"detect-radar/internal/mail"
	"detect-radar/internal/model"
	"detect-radar/internal/repository"
	"detect-radar/internal/telemetry"
)

func newTestMailer(t *testing.T, path string) (*telemetry.Store, *Mailer) {
	t.Helper()
	store, err := telemetry.Open(telemetry.Options{Path: path})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	outbox, err := repository.NewMailOutbox(store.DB())
	if err != nil {
		t.Fatal(err)
	}
	return store, NewMailer(outbox, config.MailConfig{From: "noreply@detectradar.com", To: "feedback@detectradar.com"})
}

func enqueueFeedbackMail(t *testing.T, store *telemetry.Store, m *Mailer) {
	t.Helper()
	if err := NewJournal(store, m).FeedbackEvent("scan-mail", FeedbackFalsePositive, "正常宽带", "visitor@example.com", nil); err != nil {
		t.Fatal(err)
	}
}

func TestMailRetrySurvivesRestartAndSuccessRemovesTask(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "scans.db")
	store, m := newTestMailer(t, path)
	enqueueFeedbackMail(t, store, m)
	m.send = func(context.Context, mail.Message) (bool, error) { return true, errors.New("temporary failure") }
	if worked, err := m.processNext(ctx); err != nil || !worked {
		t.Fatalf("worked=%v err=%v", worked, err)
	}
	if job, err := m.outbox.Next(ctx, time.Now()); err != nil || job != nil {
		t.Fatalf("retry was not delayed: %v %v", job, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, m = newTestMailer(t, path)
	job, err := m.outbox.Next(ctx, time.Now().Add(time.Hour))
	if err != nil || job == nil || job.Attempts != 1 {
		t.Fatalf("lost pending task across restart: %v %v", job, err)
	}
	if _, err = store.DB().Exec(`UPDATE mail_outbox SET next_attempt_at=? WHERE event_id=?`, time.Now().Add(-time.Second).UnixMilli(), job.EventID); err != nil {
		t.Fatal(err)
	}
	want := job.Message
	m.send = func(_ context.Context, message mail.Message) (bool, error) {
		if message != want {
			t.Errorf("message changed across restart: %+v", message)
		}
		return false, nil
	}
	if worked, err := m.processNext(ctx); err != nil || !worked {
		t.Fatalf("worked=%v err=%v", worked, err)
	}
	if job, err = m.outbox.Next(ctx, time.Now().Add(24*time.Hour)); err != nil || job != nil {
		t.Fatalf("successful task is still queued: %v %v", job, err)
	}
}

func TestMailRetryLimitAndCancellation(t *testing.T) {
	for _, scenario := range []string{"retry_limit", "permanent_failure", "shutdown"} {
		t.Run(scenario, func(t *testing.T) {
			store, m := newTestMailer(t, filepath.Join(t.TempDir(), "scans.db"))
			enqueueFeedbackMail(t, store, m)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			calls := 0
			m.send = func(context.Context, mail.Message) (bool, error) {
				calls++
				if scenario == "shutdown" {
					cancel()
				}
				return scenario != "permanent_failure", errors.New("send failure")
			}
			wantCalls := 1
			if scenario == "retry_limit" {
				wantCalls = 8
			}
			for i := 0; i < wantCalls; i++ {
				if i > 0 {
					if _, err := store.DB().Exec(`UPDATE mail_outbox SET next_attempt_at=? WHERE next_attempt_at IS NOT NULL`, time.Now().Add(-time.Second).UnixMilli()); err != nil {
						t.Fatal(err)
					}
				}
				worked, err := m.processNext(ctx)
				if scenario == "shutdown" {
					if !worked || !errors.Is(err, context.Canceled) {
						t.Fatalf("shutdown: worked=%v err=%v", worked, err)
					}
				} else if !worked || err != nil {
					t.Fatalf("attempt %d: worked=%v err=%v", i+1, worked, err)
				}
			}
			if calls != wantCalls {
				t.Fatalf("send calls=%d, want %d", calls, wantCalls)
			}
			job, err := m.outbox.Next(context.Background(), time.Now().Add(24*time.Hour))
			if err != nil || (job != nil) != (scenario == "shutdown") {
				t.Fatalf("job=%v err=%v", job, err)
			}
			var attempts int
			if err := store.DB().QueryRow(`SELECT attempts FROM mail_outbox`).Scan(&attempts); err != nil {
				t.Fatal(err)
			}
			if scenario == "shutdown" {
				wantCalls = 0
			}
			if attempts != wantCalls {
				t.Fatalf("persisted attempts=%d, want %d", attempts, wantCalls)
			}
		})
	}
}

func TestFeedbackMailRollbackAndDisabled(t *testing.T) {
	store, m := newTestMailer(t, filepath.Join(t.TempDir(), "scans.db"))
	if _, err := store.DB().Exec(`CREATE TRIGGER reject_mail BEFORE INSERT ON mail_outbox BEGIN SELECT RAISE(ABORT, 'test queue failure'); END;`); err != nil {
		t.Fatal(err)
	}
	err := NewJournal(store, m).FeedbackEvent("scan-mail", FeedbackOther, "描述", "", nil)
	if !errors.Is(err, ErrStorageUnavailable) {
		t.Fatalf("enqueue failure should fail the submission: %v", err)
	}
	var count int
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM scan_events`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("feedback not rolled back: count=%d err=%v", count, err)
	}
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM mail_outbox`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("queue not rolled back: count=%d err=%v", count, err)
	}
	// 同一故障下，关闭邮件仍可保存反馈。
	if err = NewJournal(store, nil).FeedbackEvent("scan-mail", FeedbackOther, "描述", "", nil); err != nil {
		t.Fatal(err)
	}
	if err = store.DB().QueryRow(`SELECT COUNT(*) FROM scan_events`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("disabled mail should preserve feedback: count=%d err=%v", count, err)
	}
	if job, err := m.outbox.Next(context.Background(), time.Now()); err != nil || job != nil {
		t.Fatalf("disabled mail queued a task: %v %v", job, err)
	}
}

func TestFeedbackMailContent(t *testing.T) {
	for _, reply := range []string{"", "visitor@example.com"} {
		t.Run(reply, func(t *testing.T) {
			store, m := newTestMailer(t, filepath.Join(t.TempDir(), "scans.db"))
			j := NewJournal(store, m)
			resp := &model.ScanResponse{ScanID: "scan-content"}
			resp.Analysis.Privacy.WebRTC.LeakedIPs = []string{"203.0.113.9"}
			resp.Analysis.Fingerprint.WebGL.MismatchReason = "private-fingerprint"
			if err := j.ScanEvent("instance-content", resp, "test"); err != nil {
				t.Fatal(err)
			}
			if err := j.FeedbackEvent(resp.ScanID, FeedbackFalsePositive, "正常宽带", reply, resp); err != nil {
				t.Fatal(err)
			}
			var raw string
			if err := store.DB().QueryRow(`SELECT payload_json FROM scan_events WHERE event_type='feedback'`).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(raw, "203.0.113.9") || !strings.Contains(raw, "private-fingerprint") {
				t.Fatal("fixture did not persist raw detection context")
			}
			m.send = func(_ context.Context, message mail.Message) (bool, error) {
				if message.From != m.from || message.To != m.to || message.ReplyTo != reply {
					t.Errorf("wrong addressing: %+v", message)
				}
				if !strings.Contains(message.Subject, resp.ScanID) || !strings.Contains(message.Text, "正常宽带") {
					t.Error("missing feedback details")
				}
				encoded, err := json.Marshal(message)
				if err != nil {
					t.Fatal(err)
				}
				if strings.Contains(string(encoded), "203.0.113.9") || strings.Contains(string(encoded), "private-fingerprint") {
					t.Error("raw detection context leaked into email")
				}
				return false, nil
			}
			if worked, err := m.processNext(context.Background()); err != nil || !worked {
				t.Fatalf("worked=%v err=%v", worked, err)
			}
		})
	}
}
