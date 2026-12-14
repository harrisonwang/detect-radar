package telemetry

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

func createV1Database(t *testing.T, dbPath string) {
	t.Helper()
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open v1 db: %v", err)
	}
	defer db.Close()

	v1Schema := `
CREATE TABLE scans (
 instance_id TEXT PRIMARY KEY NOT NULL,
 client_scan_id TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER,
 initial_event_id TEXT NOT NULL UNIQUE,
 initial_score INTEGER,
 initial_risk_level TEXT,
 score INTEGER,
 risk_level TEXT,
 analysis_json TEXT,
 diagnosis_json TEXT,
 intel_json TEXT,
 latest_at INTEGER NOT NULL,
 latest_seq INTEGER NOT NULL DEFAULT 0,
 dns_status TEXT NOT NULL DEFAULT 'not_started',
 dns_status_at INTEGER NOT NULL,
 dns_status_seq INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE scan_events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 event_id TEXT NOT NULL UNIQUE,
 event_key TEXT UNIQUE,
 event_type TEXT NOT NULL CHECK(event_type IN ('scan','dns_leak','dns_update','dns_started','dns_expired','feedback')),
 instance_id TEXT REFERENCES scans(instance_id) ON DELETE SET NULL,
 client_scan_id TEXT NOT NULL,
 association_status TEXT NOT NULL CHECK(association_status IN ('matched','unmatched','ambiguous','expired')),
 occurred_at INTEGER NOT NULL,
 expires_at INTEGER,
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
 schema_version INTEGER NOT NULL,
 build_revision TEXT NOT NULL,
 ingested_at INTEGER NOT NULL
);
INSERT INTO scans(instance_id,client_scan_id,created_at,initial_event_id,initial_score,initial_risk_level,score,risk_level,latest_at,dns_status_at)
VALUES('inst-v1','scan-v1',1700000000000,'evt-v1',85,'low',85,'low',1700000000000,1700000000000);
INSERT INTO scan_events(event_id,event_type,instance_id,client_scan_id,association_status,occurred_at,payload_json,schema_version,build_revision,ingested_at)
VALUES('evt-v1','scan','inst-v1','scan-v1','matched',1700000000000,'{"event":"scan","ts":"2026-08-01T00:00:00Z","scan_id":"scan-v1","score":85,"risk_level":"low"}',1,'v1',1700000000000);
PRAGMA user_version=1;
`
	if _, err = db.Exec(v1Schema); err != nil {
		t.Fatalf("seed v1 schema: %v", err)
	}
}

func TestOpen_MigratesV1ToV2WithoutDataLoss(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "scans.db")
	createV1Database(t, dbPath)

	roV1, err := OpenReadOnly(dbPath)
	if err != nil {
		t.Fatalf("OpenReadOnly on v1 db failed: %v", err)
	}
	var roCount int
	if err = roV1.Walk(context.Background(), func(_ []byte) error {
		roCount++
		return nil
	}); err != nil {
		t.Fatalf("Walk on v1 db failed: %v", err)
	}
	_ = roV1.Close()
	if roCount != 1 {
		t.Fatalf("v1 Walk count = %d, want 1", roCount)
	}

	store, err := Open(Options{
		Path:             dbPath,
		RetentionEnabled: false,
	})
	if err != nil {
		t.Fatalf("Open(v1->v2) failed: %v", err)
	}
	defer store.Close()

	var version int
	if err = store.DB().QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		t.Fatalf("read user_version: %v", err)
	}
	if version != schemaVersion {
		t.Fatalf("migrated user_version = %d, want %d", version, schemaVersion)
	}

	payload := []byte(`{"event":"scan","ts":"` + time.Now().UTC().Format(time.RFC3339Nano) + `","scan_id":"scan-v2","grade":"SS"}`)
	if err = store.Append(context.Background(), Event{InstanceID: "inst-v2", Payload: payload}); err != nil {
		t.Fatalf("Append v2 scan after migration failed: %v", err)
	}

	var totalEvents int
	if err = store.Walk(context.Background(), func(_ []byte) error {
		totalEvents++
		return nil
	}); err != nil {
		t.Fatalf("Walk after migration failed: %v", err)
	}
	if totalEvents != 2 {
		t.Fatalf("post-migration Walk count = %d, want 2", totalEvents)
	}

	var v2Grade string
	if err = store.DB().QueryRow("SELECT grade FROM scans WHERE instance_id='inst-v2'").Scan(&v2Grade); err != nil {
		t.Fatalf("query v2 grade: %v", err)
	}
	if v2Grade != "SS" {
		t.Fatalf("v2 grade = %q, want SS", v2Grade)
	}
}
