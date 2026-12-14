package repository_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"

	"detect-radar/internal/mail"
	"detect-radar/internal/repository"
	"detect-radar/internal/telemetry"
)

var outboxMessage = mail.Message{
	From: "noreply@detectradar.com", To: "feedback@detectradar.com",
	Subject: "检测反馈", Text: "正常宽带", ReplyTo: "visitor@example.com",
}

func openOutbox(t *testing.T, options telemetry.Options) (*telemetry.Store, *repository.MailOutbox) {
	t.Helper()
	store, err := telemetry.Open(options)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	outbox, err := repository.NewMailOutbox(store.DB())
	if err != nil {
		t.Fatal(err)
	}
	return store, outbox
}

func enqueueMail(t *testing.T, store *telemetry.Store, outbox *repository.MailOutbox, at time.Time, commit bool) string {
	t.Helper()
	ctx := context.Background()
	tx, err := store.DB().BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	raw, err := json.Marshal(map[string]string{
		"event": "feedback", "ts": at.UTC().Format(time.RFC3339Nano), "scan_id": "scan-outbox", "category": "other",
	})
	if err != nil {
		t.Fatal(err)
	}
	id, err := store.AppendTx(ctx, tx, telemetry.Event{Payload: raw})
	if err != nil {
		t.Fatal(err)
	}
	if err = outbox.Enqueue(ctx, tx, id, outboxMessage); err != nil {
		t.Fatal(err)
	}
	if commit {
		if err = tx.Commit(); err != nil {
			t.Fatal(err)
		}
	}
	return id
}

func TestMailOutboxTransactionAndMessage(t *testing.T) {
	ctx := context.Background()
	store, outbox := openOutbox(t, telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	enqueueMail(t, store, outbox, time.Now(), false)
	var events, jobs int
	if err := store.DB().QueryRow(`SELECT COUNT(*) FROM scan_events`).Scan(&events); err != nil {
		t.Fatal(err)
	}
	if err := store.DB().QueryRow(`SELECT COUNT(*) FROM mail_outbox`).Scan(&jobs); err != nil {
		t.Fatal(err)
	}
	if events != 0 || jobs != 0 {
		t.Fatalf("rollback left events=%d jobs=%d", events, jobs)
	}
	id := enqueueMail(t, store, outbox, time.Now(), true)
	job, err := outbox.Next(ctx, time.Now())
	if err != nil || job == nil {
		t.Fatalf("missing committed task: %v %v", job, err)
	}
	if job.EventID != id || job.Attempts != 0 || job.Message != outboxMessage {
		t.Fatalf("wrong task: %+v", job)
	}
	if err = outbox.Finish(ctx, id, time.Time{}, ""); err != nil {
		t.Fatal(err)
	}
	if job, err = outbox.Next(ctx, time.Now()); err != nil || job != nil {
		t.Fatalf("successful task still queued: %v %v", job, err)
	}
}

func TestMailOutboxRetrySurvivesRestart(t *testing.T) {
	ctx := context.Background()
	options := telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")}
	store, outbox := openOutbox(t, options)
	id := enqueueMail(t, store, outbox, time.Now(), true)
	retryAt := time.Now().Add(time.Minute)
	if err := outbox.Finish(ctx, id, retryAt, "temporary failure"); err != nil {
		t.Fatal(err)
	}
	if job, err := outbox.Next(ctx, time.Now()); err != nil || job != nil {
		t.Fatalf("retry was not delayed: %v %v", job, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, outbox = openOutbox(t, options)
	job, err := outbox.Next(ctx, retryAt)
	if err != nil || job == nil || job.Attempts != 1 || job.Message != outboxMessage {
		t.Fatalf("task lost across restart: %+v %v", job, err)
	}
	if err = outbox.Finish(ctx, id, time.Time{}, "permanent failure"); err != nil {
		t.Fatal(err)
	}
	if job, err = outbox.Next(ctx, retryAt.Add(time.Hour)); err != nil || job != nil {
		t.Fatalf("permanent failure was retried: %v %v", job, err)
	}
	var attempts int
	var lastError string
	if err = store.DB().QueryRow(`SELECT attempts,last_error FROM mail_outbox WHERE event_id=?`, id).Scan(&attempts, &lastError); err != nil {
		t.Fatal(err)
	}
	if attempts != 2 || lastError != "permanent failure" {
		t.Fatalf("failure details missing: %d %q", attempts, lastError)
	}
}

func TestMailOutboxExpiryAndCascade(t *testing.T) {
	ctx := context.Background()
	store, outbox := openOutbox(t, telemetry.Options{
		Path: filepath.Join(t.TempDir(), "scans.db"), RetentionEnabled: true, FeedbackRetention: time.Hour,
	})
	enqueueMail(t, store, outbox, time.Now().Add(-2*time.Hour), true)
	if job, err := outbox.Next(ctx, time.Now()); err != nil || job != nil {
		t.Fatalf("expired task should not send: %v %v", job, err)
	}
	if n, err := store.Prune(ctx, time.Now()); err != nil || n != 1 {
		t.Fatalf("prune: count=%d err=%v", n, err)
	}
	var count int
	if err := store.DB().QueryRow(`SELECT COUNT(*) FROM mail_outbox`).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("expired task left a copy of the message: count=%d", count)
	}
}
