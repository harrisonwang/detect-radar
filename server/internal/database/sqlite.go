package database

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

type SQLiteDB struct {
	db *sql.DB
}

type SQLiteConfig struct {
	Path string
}

func NewSQLiteDB(cfg SQLiteConfig) (*SQLiteDB, error) {
	dir := filepath.Dir(cfg.Path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create database directory: %w", err)
	}

	db, err := sql.Open("sqlite", cfg.Path+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, fmt.Errorf("failed to open database: %w", err)
	}

	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	if err := db.Ping(); err != nil {
		return nil, fmt.Errorf("failed to ping database: %w", err)
	}

	sqlite := &SQLiteDB{
		db: db,
	}

	if err := sqlite.initTables(); err != nil {
		return nil, fmt.Errorf("failed to initialize tables: %w", err)
	}

	return sqlite, nil
}

func (s *SQLiteDB) initTables() error {
	schema := `
	CREATE TABLE IF NOT EXISTS asn_catalog (
		asn INTEGER PRIMARY KEY,
		role TEXT NOT NULL DEFAULT '',
		network_kind TEXT NOT NULL DEFAULT '',
		country TEXT NOT NULL DEFAULT '',
		name_en TEXT NOT NULL DEFAULT '',
		name_zh TEXT NOT NULL DEFAULT '',
		carrier_group TEXT NOT NULL DEFAULT '',
		source TEXT NOT NULL DEFAULT 'seed',
		override_role TEXT NOT NULL DEFAULT '',
		override_name_en TEXT NOT NULL DEFAULT '',
		override_name_zh TEXT NOT NULL DEFAULT '',
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE INDEX IF NOT EXISTS idx_asn_catalog_role ON asn_catalog(role);

	CREATE TABLE IF NOT EXISTS network_aliases (
		alias_key TEXT PRIMARY KEY,
		match_mode TEXT NOT NULL DEFAULT 'exact',
		priority INTEGER NOT NULL DEFAULT 100,
		asn INTEGER NOT NULL DEFAULT 0,
		role TEXT NOT NULL DEFAULT '',
		canonical_key TEXT NOT NULL DEFAULT '',
		name_en TEXT NOT NULL DEFAULT '',
		name_zh TEXT NOT NULL DEFAULT '',
		source TEXT NOT NULL DEFAULT 'seed',
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE INDEX IF NOT EXISTS idx_network_aliases_mode ON network_aliases(match_mode, priority);

	CREATE TABLE IF NOT EXISTS public_dns_ips (
		ip TEXT PRIMARY KEY,
		canonical_key TEXT NOT NULL,
		name_en TEXT NOT NULL,
		name_zh TEXT NOT NULL,
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS geo_names (
		kind TEXT NOT NULL,
		key TEXT NOT NULL,
		name_en TEXT NOT NULL,
		name_zh TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (kind, key)
	);

	CREATE TABLE IF NOT EXISTS sync_meta (
		source TEXT PRIMARY KEY,
		cursor TEXT NOT NULL DEFAULT '',
		row_count INTEGER NOT NULL DEFAULT 0,
		last_synced_at INTEGER NOT NULL DEFAULT 0
	);
	`

	_, err := s.db.Exec(schema)
	return err
}

func (s *SQLiteDB) DB() *sql.DB {
	return s.db
}

func (s *SQLiteDB) Close() error {
	return s.db.Close()
}

func (s *SQLiteDB) Stats() (map[string]int64, error) {
	stats := make(map[string]int64)

	tables := []string{
		"asn_catalog", "network_aliases", "public_dns_ips", "geo_names",
	}
	for _, table := range tables {
		var count int64
		err := s.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count)
		if err != nil {
			return nil, err
		}
		stats[table] = count
	}

	return stats, nil
}
