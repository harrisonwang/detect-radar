package database

import (
	"path/filepath"
	"strings"
	"testing"
)

func TestNewSQLiteDB_AppliesWALAndBusyTimeoutPragmas(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "hosting.db")
	sqliteDB, err := NewSQLiteDB(SQLiteConfig{Path: dbPath})
	if err != nil {
		t.Fatalf("NewSQLiteDB: %v", err)
	}
	defer sqliteDB.Close()

	var journalMode string
	if err := sqliteDB.DB().QueryRow("PRAGMA journal_mode").Scan(&journalMode); err != nil {
		t.Fatalf("PRAGMA journal_mode: %v", err)
	}
	if strings.ToLower(journalMode) != "wal" {
		t.Fatalf("journal_mode = %q, want wal", journalMode)
	}

	var busyTimeout int
	if err := sqliteDB.DB().QueryRow("PRAGMA busy_timeout").Scan(&busyTimeout); err != nil {
		t.Fatalf("PRAGMA busy_timeout: %v", err)
	}
	if busyTimeout < 5000 {
		t.Fatalf("busy_timeout = %d, want >= 5000", busyTimeout)
	}
}
