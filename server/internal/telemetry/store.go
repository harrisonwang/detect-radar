package telemetry

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

const schemaVersion = 2

const (
	DefaultScanRetention     = 90 * 24 * time.Hour
	DefaultFeedbackRetention = 90 * 24 * time.Hour
)

type Options struct {
	Path              string
	RetentionEnabled  bool
	ScanRetention     time.Duration
	FeedbackRetention time.Duration
}

type Event struct {
	InstanceID string
	Key        string
	Payload    json.RawMessage
}

type Store struct {
	db       *sql.DB
	options  Options
	readOnly bool
	build    string
}

const schema = `
CREATE TABLE IF NOT EXISTS scans (
 instance_id TEXT PRIMARY KEY NOT NULL,
 client_scan_id TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER,
 initial_event_id TEXT NOT NULL UNIQUE,
 initial_grade TEXT,
 grade TEXT,
 analysis_json TEXT,
 diagnosis_json TEXT,
 intel_json TEXT,
 latest_at INTEGER NOT NULL,
 latest_seq INTEGER NOT NULL DEFAULT 0,
 dns_status TEXT NOT NULL DEFAULT 'not_started',
 dns_status_at INTEGER NOT NULL,
 dns_status_seq INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_scans_client_id ON scans(client_scan_id);
CREATE INDEX IF NOT EXISTS idx_scans_expiry ON scans(expires_at);
CREATE TABLE IF NOT EXISTS scan_events (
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
CREATE INDEX IF NOT EXISTS idx_scan_events_instance ON scan_events(instance_id,seq);
CREATE INDEX IF NOT EXISTS idx_scan_events_kind_time ON scan_events(event_type,occurred_at);
CREATE INDEX IF NOT EXISTS idx_scan_events_expiry ON scan_events(expires_at);
CREATE VIEW IF NOT EXISTS feedback AS
 SELECT *,json_extract(payload_json,'$.category') AS category,
 json_extract(payload_json,'$.note') AS note,
 json_extract(payload_json,'$.context') AS context
 FROM scan_events
 WHERE event_type='feedback' AND
 (expires_at IS NULL OR expires_at>CAST(strftime('%s','now') AS INTEGER)*1000);
`

func Open(options Options) (*Store, error) {
	if options.Path == "" {
		return nil, errors.New("扫描存储：数据库路径不能为空")
	}
	if options.ScanRetention < 0 || options.FeedbackRetention < 0 {
		return nil, errors.New("扫描存储：保留时长不能为负数")
	}
	if options.ScanRetention == 0 {
		options.ScanRetention = DefaultScanRetention
	}
	if options.FeedbackRetention == 0 {
		options.FeedbackRetention = DefaultFeedbackRetention
	}
	if err := os.MkdirAll(filepath.Dir(options.Path), 0o750); err != nil {
		return nil, fmt.Errorf("扫描存储：创建目录失败：%w", err)
	}
	s, err := open(options, false)
	if err != nil {
		return nil, err
	}
	if err = s.initialize(context.Background()); err != nil {
		_ = s.Close()
		return nil, err
	}
	if options.RetentionEnabled {
		if err = s.backfillExpiry(context.Background()); err != nil {
			_ = s.Close()
			return nil, err
		}
	}
	return s, nil
}

func OpenReadOnly(path string) (*Store, error) {
	if path == "" {
		return nil, errors.New("扫描存储：数据库路径不能为空")
	}
	s, err := open(Options{Path: path}, true)
	if err != nil {
		return nil, err
	}
	var version int
	if err = s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil || (version != 1 && version != schemaVersion) {
		_ = s.Close()
		if err != nil {
			return nil, fmt.Errorf("扫描存储：读取表结构版本失败：%w", err)
		}
		return nil, fmt.Errorf("扫描存储：不支持的表结构版本 %d", version)
	}
	return s, nil
}

func open(options Options, readOnly bool) (*Store, error) {
	abs, err := filepath.Abs(options.Path)
	if err != nil {
		return nil, err
	}
	u := url.URL{Scheme: "file", Path: abs}
	q := u.Query()
	if readOnly {
		q.Set("mode", "ro")
		q.Add("_pragma", "query_only(1)")
	} else {
		q.Set("mode", "rwc")
		q.Add("_pragma", "journal_mode(WAL)")
		q.Add("_pragma", "synchronous(FULL)")
	}
	q.Add("_pragma", "busy_timeout(5000)")
	q.Add("_pragma", "foreign_keys(1)")
	u.RawQuery = q.Encode()
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, fmt.Errorf("扫描存储：打开数据库失败：%w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	s := &Store{db: db, options: options, readOnly: readOnly, build: buildRevision()}
	if err = db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("扫描存储：连接数据库失败：%w", err)
	}
	if !readOnly {
		var mode string
		var syncMode, foreignKeys, timeout int
		checks := []struct {
			query  string
			target any
		}{
			{"PRAGMA journal_mode", &mode}, {"PRAGMA synchronous", &syncMode},
			{"PRAGMA foreign_keys", &foreignKeys}, {"PRAGMA busy_timeout", &timeout},
		}
		for _, check := range checks {
			if err = db.QueryRow(check.query).Scan(check.target); err != nil {
				_ = db.Close()
				return nil, fmt.Errorf("扫描存储：校验数据库配置失败：%w", err)
			}
		}
		if strings.ToLower(mode) != "wal" || syncMode != 2 || foreignKeys != 1 || timeout != 5000 {
			_ = db.Close()
			return nil, fmt.Errorf("扫描存储：必要配置未生效（日志模式=%s，同步级别=%d，外键约束=%d，繁忙等待毫秒数=%d）", mode, syncMode, foreignKeys, timeout)
		}
	}
	return s, nil
}

func (s *Store) initialize(ctx context.Context) error {
	var version int
	if err := s.db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return fmt.Errorf("扫描存储：读取表结构版本失败：%w", err)
	}
	if version < 0 || version > schemaVersion {
		return fmt.Errorf("扫描存储：不支持的表结构版本 %d", version)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if version == 1 {
		if err = migrateV1ToV2(ctx, tx); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, schema); err != nil {
		return fmt.Errorf("扫描存储：初始化表结构失败：%w", err)
	}
	if _, err = tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version=%d", schemaVersion)); err != nil {
		return err
	}
	return tx.Commit()
}

func migrateV1ToV2(ctx context.Context, tx *sql.Tx) error {
	cols := map[string]bool{}
	rows, err := tx.QueryContext(ctx, "PRAGMA table_info(scans)")
	if err != nil {
		return fmt.Errorf("扫描存储：读取旧表结构失败：%w", err)
	}
	for rows.Next() {
		var cid int
		var name, typ string
		var notNull int
		var dflt sql.NullString
		var pk int
		if err = rows.Scan(&cid, &name, &typ, &notNull, &dflt, &pk); err != nil {
			_ = rows.Close()
			return fmt.Errorf("扫描存储：扫描旧表字段失败：%w", err)
		}
		cols[name] = true
	}
	if err = rows.Err(); err != nil {
		_ = rows.Close()
		return fmt.Errorf("扫描存储：读取旧表字段失败：%w", err)
	}
	_ = rows.Close()
	if len(cols) == 0 {
		return nil
	}
	for _, col := range []string{"initial_grade", "grade"} {
		if cols[col] {
			continue
		}
		if _, err = tx.ExecContext(ctx, "ALTER TABLE scans ADD COLUMN "+col+" TEXT"); err != nil {
			return fmt.Errorf("扫描存储：迁移字段 %s 失败：%w", col, err)
		}
	}
	return nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) DB() *sql.DB { return s.db }

func (s *Store) Append(ctx context.Context, event Event) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = s.AppendTx(ctx, tx, event); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) AppendTx(ctx context.Context, tx *sql.Tx, event Event) (string, error) {
	if s.readOnly {
		return "", errors.New("扫描存储：数据库为只读模式")
	}
	p, err := parse(event.Payload)
	if err != nil {
		return "", err
	}
	if p.Event == "scan" && event.InstanceID == "" {
		return "", errors.New("扫描存储：扫描实例 ID 不能为空")
	}
	if event.Key != "" {
		var existingID string
		err = tx.QueryRowContext(ctx, "SELECT event_id FROM scan_events WHERE event_key=?", event.Key).Scan(&existingID)
		if err == nil {
			return existingID, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
	}
	eventID := uuid.NewString()
	var instance any
	var expires any
	association := "unmatched"
	if p.Event == "scan" {
		instance = event.InstanceID
		association = "matched"
		if s.options.RetentionEnabled {
			expires = p.at + s.options.ScanRetention.Milliseconds()
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO scans(instance_id,client_scan_id,created_at,expires_at,initial_event_id,initial_grade,grade,analysis_json,diagnosis_json,intel_json,latest_at,dns_status_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, event.InstanceID, p.ScanID, p.at, expires, eventID, nullString(p.Grade), nullString(p.Grade), jsonValue(p.Analysis), jsonValue(p.Diagnosis), jsonValue(p.Intel), p.at, p.at)
		if err != nil {
			return "", fmt.Errorf("扫描存储：写入扫描记录失败：%w", err)
		}
	} else {
		if p.BindingStatus == "ambiguous" {
			association = "ambiguous"
		}
		if event.InstanceID != "" {
			var parentExpiry sql.NullInt64
			var parentClient string
			err = tx.QueryRowContext(ctx, "SELECT expires_at,client_scan_id FROM scans WHERE instance_id=?", event.InstanceID).Scan(&parentExpiry, &parentClient)
			if err == nil {
				if parentClient != p.ScanID {
					return "", errors.New("扫描存储：扫描实例与客户端扫描 ID 不匹配")
				}
				instance = event.InstanceID
				association = "matched"
				if parentExpiry.Valid {
					expires = parentExpiry.Int64
				}
			} else if !errors.Is(err, sql.ErrNoRows) {
				return "", err
			}
		}
		if p.Event == "feedback" {
			expires = nil
			if s.options.RetentionEnabled {
				expires = p.at + s.options.FeedbackRetention.Milliseconds()
			}
		} else if instance == nil && s.options.RetentionEnabled {
			expires = p.at + s.options.ScanRetention.Milliseconds()
		}
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO scan_events(event_id,event_key,event_type,instance_id,client_scan_id,association_status,occurred_at,expires_at,payload_json,schema_version,build_revision,ingested_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, eventID, nullString(event.Key), p.Event, instance, p.ScanID, association, p.at, expires, string(event.Payload), schemaVersion, s.build, time.Now().UnixMilli())
	if err != nil {
		return "", fmt.Errorf("扫描存储：写入事件失败：%w", err)
	}
	seq, err := result.LastInsertId()
	if err != nil {
		return "", err
	}
	if instance != nil {
		if err = updateProjection(ctx, tx, event.InstanceID, p, seq); err != nil {
			return "", fmt.Errorf("扫描存储：更新扫描汇总失败：%w", err)
		}
	}
	return eventID, nil
}

type payload struct {
	Event         string          `json:"event"`
	TS            string          `json:"ts"`
	ScanID        string          `json:"scan_id"`
	Grade         string          `json:"grade"`
	Analysis      json.RawMessage `json:"analysis"`
	Diagnosis     json.RawMessage `json:"diagnosis"`
	Intel         json.RawMessage `json:"intel"`
	BindingStatus string          `json:"binding_status"`
	at            int64
}
