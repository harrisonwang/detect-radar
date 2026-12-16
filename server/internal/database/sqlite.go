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
	-- 云厂商 IP 范围（留空，爬虫填充）
	CREATE TABLE IF NOT EXISTS cloud_ip_ranges (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		provider VARCHAR(100) NOT NULL,
		cidr VARCHAR(50) NOT NULL,
		ip_start BLOB NOT NULL,
		ip_end BLOB NOT NULL,
		region VARCHAR(100),
		service VARCHAR(100),
		ip_version TINYINT DEFAULT 4,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(provider, cidr)
	);

	CREATE INDEX IF NOT EXISTS idx_cloud_ip_v4 ON cloud_ip_ranges(ip_start, ip_end) WHERE ip_version = 4;
	CREATE INDEX IF NOT EXISTS idx_cloud_ip_v6 ON cloud_ip_ranges(ip_start, ip_end) WHERE ip_version = 6;

	-- 托管商名称（从 hosting_asns.go 迁移）
	CREATE TABLE IF NOT EXISTS hosting_providers (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		asn INTEGER NOT NULL UNIQUE,
		name VARCHAR(255) NOT NULL,
		normalized_name VARCHAR(255) NOT NULL,
		category VARCHAR(50),
		confidence INTEGER DEFAULT 100,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_providers_asn ON hosting_providers(asn);
	CREATE INDEX IF NOT EXISTS idx_providers_name ON hosting_providers(normalized_name);

	-- 品牌关键词
	CREATE TABLE IF NOT EXISTS hosting_keywords (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		keyword VARCHAR(100) NOT NULL UNIQUE,
		provider VARCHAR(100) NOT NULL,
		weight INTEGER DEFAULT 50,
		is_standalone BOOLEAN DEFAULT FALSE,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_keywords ON hosting_keywords(keyword);

	-- 人工核实过确属误收录的 ASN（银行/学校等机构自有网络，不是机房/VPN/托管商）。
	-- HostingProviderRepository 的查询层统一排除，覆盖全部数据来源；
	-- 线上发现新的误判可直接 INSERT 一行修复，不需要重新导入数据或重启服务。
	CREATE TABLE IF NOT EXISTS hosting_provider_exclusions (
		asn INTEGER PRIMARY KEY,
		reason VARCHAR(255) NOT NULL,
		excluded_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS access_asns (
		asn INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		country TEXT NOT NULL DEFAULT '',
		network_kind TEXT NOT NULL DEFAULT 'residential',
		source TEXT NOT NULL
	);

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

	CREATE TABLE IF NOT EXISTS rir_ip_ranges (
		ip_version TINYINT NOT NULL,
		ip_start BLOB NOT NULL,
		ip_end BLOB NOT NULL,
		rir TEXT NOT NULL,
		reg_country TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (ip_version, ip_start, ip_end)
	);

	CREATE INDEX IF NOT EXISTS idx_rir_ip_rir ON rir_ip_ranges(rir);

	CREATE TABLE IF NOT EXISTS rir_asn_ranges (
		asn_start INTEGER NOT NULL,
		asn_end INTEGER NOT NULL,
		rir TEXT NOT NULL,
		asn_country TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (asn_start, asn_end)
	);

	CREATE INDEX IF NOT EXISTS idx_rir_asn_rir ON rir_asn_ranges(rir);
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
		"cloud_ip_ranges", "hosting_providers", "hosting_keywords",
		"hosting_provider_exclusions", "asn_catalog", "network_aliases",
		"public_dns_ips", "geo_names", "rir_ip_ranges", "rir_asn_ranges",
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
