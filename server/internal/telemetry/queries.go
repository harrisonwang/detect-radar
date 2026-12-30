package telemetry

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"runtime/debug"
	"time"
)

func parse(raw []byte) (payload, error) {
	var p payload
	if err := json.Unmarshal(raw, &p); err != nil {
		return p, fmt.Errorf("扫描存储：事件 JSON 无效：%w", err)
	}
	switch p.Event {
	case "scan", "dns_leak", "dns_update", "dns_started", "dns_expired", "feedback":
	default:
		return p, fmt.Errorf("扫描存储：未知事件类型 %q", p.Event)
	}
	t, err := time.Parse(time.RFC3339Nano, p.TS)
	if err != nil {
		return p, fmt.Errorf("扫描存储：事件时间戳无效：%w", err)
	}
	p.at = t.UnixMilli()
	return p, nil
}

func updateProjection(ctx context.Context, tx *sql.Tx, instanceID string, p payload, seq int64) error {
	if p.Event == "scan" {
		_, err := tx.ExecContext(ctx, "UPDATE scans SET latest_seq=?,dns_status_seq=? WHERE instance_id=?", seq, seq, instanceID)
		return err
	}
	if (p.Event == "dns_leak" || p.Event == "dns_update") && p.Grade != "" {
		if _, err := tx.ExecContext(ctx, `UPDATE scans SET grade=COALESCE(?,grade),analysis_json=COALESCE(?,analysis_json),diagnosis_json=COALESCE(?,diagnosis_json),latest_at=?,latest_seq=? WHERE instance_id=? AND (latest_at<? OR (latest_at=? AND latest_seq<?))`, nullString(p.Grade), jsonValue(p.Analysis), jsonValue(p.Diagnosis), p.at, seq, instanceID, p.at, p.at, seq); err != nil {
			return err
		}
	}
	status := ""
	switch p.Event {
	case "dns_started":
		status = "pending"
	case "dns_leak":
		status = "observed"
	case "dns_expired":
		status = "expired"
	}
	if status != "" {
		_, err := tx.ExecContext(ctx, `UPDATE scans SET dns_status=?,dns_status_at=?,dns_status_seq=? WHERE instance_id=? AND (dns_status_at<? OR (dns_status_at=? AND dns_status_seq<?)) AND (?<>'expired' OR dns_status='pending') AND (?<>'pending' OR dns_status<>'observed')`, status, p.at, seq, instanceID, p.at, p.at, seq, status, status)
		return err
	}
	return nil
}

func (s *Store) ResolveInstance(ctx context.Context, clientID string) (string, string, error) {
	if clientID == "" {
		return "", "unmatched", nil
	}
	rows, err := s.db.QueryContext(ctx, "SELECT instance_id FROM scans WHERE client_scan_id=? LIMIT 2", clientID)
	if err != nil {
		return "", "", err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return "", "", err
		}
		ids = append(ids, id)
	}
	if err = rows.Err(); err != nil {
		return "", "", err
	}
	switch len(ids) {
	case 0:
		return "", "unmatched", nil
	case 1:
		return ids[0], "matched", nil
	default:
		return "", "ambiguous", nil
	}
}

func (s *Store) Walk(ctx context.Context, visit func([]byte) error) error {
	rows, err := s.db.QueryContext(ctx, "SELECT payload_json FROM scan_events ORDER BY seq")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			return err
		}
		if err = visit(raw); err != nil {
			return err
		}
	}
	return rows.Err()
}

func (s *Store) backfillExpiry(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE scans SET expires_at=created_at+? WHERE expires_at IS NULL", s.options.ScanRetention.Milliseconds()); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE scan_events SET expires_at=CASE WHEN event_type='feedback' THEN occurred_at+? ELSE COALESCE((SELECT expires_at FROM scans WHERE scans.instance_id=scan_events.instance_id),occurred_at+?) END WHERE expires_at IS NULL`, s.options.FeedbackRetention.Milliseconds(), s.options.ScanRetention.Milliseconds()); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) Prune(ctx context.Context, now time.Time) (int64, error) {
	if s.readOnly {
		return 0, errors.New("扫描存储：数据库为只读模式")
	}
	if !s.options.RetentionEnabled {
		return 0, nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, `DELETE FROM scan_events WHERE seq IN (SELECT seq FROM scan_events WHERE expires_at IS NOT NULL AND expires_at<=? ORDER BY expires_at,seq LIMIT 1000)`, now.UnixMilli())
	if err != nil {
		return 0, err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE scan_events SET association_status='expired' WHERE event_type='feedback' AND instance_id IN (SELECT instance_id FROM scans WHERE expires_at<=? AND NOT EXISTS(SELECT 1 FROM scan_events e WHERE e.instance_id=scans.instance_id AND e.event_type<>'feedback'))`, now.UnixMilli()); err != nil {
		return 0, err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM scans WHERE expires_at IS NOT NULL AND expires_at<=? AND NOT EXISTS(SELECT 1 FROM scan_events e WHERE e.instance_id=scans.instance_id AND e.event_type<>'feedback')`, now.UnixMilli()); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return n, nil
}

func nullString(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func jsonValue(value json.RawMessage) any {
	if len(value) == 0 || string(value) == "null" {
		return nil
	}
	return string(value)
}

func buildRevision() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, setting := range info.Settings {
			if setting.Key == "vcs.revision" {
				return setting.Value
			}
		}
		if info.Main.Version != "" {
			return info.Main.Version
		}
	}
	return "unknown"
}
