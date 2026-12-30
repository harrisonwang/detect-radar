package handler

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"testing"

	"github.com/gofiber/fiber/v2"
	_ "modernc.org/sqlite"

	"detect-radar/internal/ipintel"
)

func TestLookupIP_Handler(t *testing.T) {
	hUnavail := NewIPIntelHandler(nil)
	app := fiber.New()
	app.Get("/api/v1/ip/lookup", hUnavail.LookupIP)

	resp, err := app.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=1.1.1.1", nil))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != fiber.StatusServiceUnavailable {
		t.Fatalf("unconfigured status = %d, want 503", resp.StatusCode)
	}
	resp.Body.Close()

	dbPath := filepath.Join(t.TempDir(), "serving_handler.sqlite")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`
		CREATE TABLE ip_intel_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
		CREATE TABLE ip_intel_providers (provider_id INTEGER PRIMARY KEY, provider_key TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL DEFAULT '');
		CREATE TABLE ip_intel_asns (
			asn INTEGER PRIMARY KEY, as_name TEXT NOT NULL DEFAULT '', org_name TEXT NOT NULL DEFAULT '',
			domain TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', rir TEXT NOT NULL DEFAULT '',
			asn_type TEXT NOT NULL DEFAULT 'unknown', asn_role TEXT NOT NULL DEFAULT 'unknown',
			is_mixed_asn TINYINT NOT NULL DEFAULT 0, canonical_brand TEXT NOT NULL DEFAULT '',
			bgp_customer_cnt INTEGER NOT NULL DEFAULT 0, bgp_v4_prefix_cnt INTEGER NOT NULL DEFAULT 0, bgp_v6_prefix_cnt INTEGER NOT NULL DEFAULT 0
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_orgs (
			org_id INTEGER PRIMARY KEY, org_name TEXT NOT NULL, domain TEXT NOT NULL DEFAULT '',
			country TEXT NOT NULL DEFAULT '', org_type TEXT NOT NULL DEFAULT ''
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_ranges (
			ip_version TINYINT NOT NULL, ip_start BLOB NOT NULL, ip_end BLOB NOT NULL,
			asn INTEGER NOT NULL DEFAULT 0, registrant_id INTEGER NOT NULL DEFAULT 0, provider_id INTEGER NOT NULL DEFAULT 0,
			rir_id TINYINT NOT NULL DEFAULT 0, reg_country TEXT NOT NULL DEFAULT '',
			network_usage TINYINT NOT NULL DEFAULT 0, access_type TINYINT NOT NULL DEFAULT 0, status_code TINYINT NOT NULL DEFAULT 0,
			trait_mask INTEGER NOT NULL DEFAULT 0, flags_mask TINYINT NOT NULL DEFAULT 0, verdict_scope TINYINT NOT NULL DEFAULT 0,
			fallback_reason TINYINT NOT NULL DEFAULT 0, side_tag_mask TINYINT NOT NULL DEFAULT 0,
			confidence TINYINT NOT NULL DEFAULT 0, source_mask INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (ip_version, ip_start)
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_overlays (
			ip_version TINYINT NOT NULL, ip_start BLOB NOT NULL, ip_end BLOB NOT NULL,
			trait_bit INTEGER NOT NULL, provider_key TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
			confidence TINYINT NOT NULL DEFAULT 100, last_seen INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (ip_version, ip_start, trait_bit, source)
		) WITHOUT ROWID;
		INSERT INTO ip_intel_meta VALUES ('schema_version', '5'), ('built_at', '1798552598'), ('l1_range_count', '1'), ('l2_overlay_count', '0'), ('asn_dict_count', '1'), ('org_dict_count', '0');
		INSERT INTO ip_intel_asns VALUES (24940, 'HETZNER-AS', 'Hetzner Online GmbH', 'hetzner.com', 'DE', 'ripencc', 'hosting', 'hosting', 0, 'hetzner', 0, 186, 94);
	`)
	if err != nil {
		t.Fatal(err)
	}
	s4 := netip.MustParseAddr("138.201.0.0").As4()
	e4 := netip.MustParseAddr("138.201.255.255").As4()
	if _, err := db.Exec(`INSERT INTO ip_intel_ranges VALUES (4, ?, ?, 24940, 0, 0, 2, 'DE', 5, 0, 1, 0, 0, 3, 0, 0, 95, 1)`, s4[:], e4[:]); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	reader, err := ipintel.OpenServingReader(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()

	lookupSvc := ipintel.NewIPLookupService(reader, nil, nil)
	h := NewIPIntelHandler(nil)
	h.SetLookupService(lookupSvc)

	app2 := fiber.New()
	app2.Get("/api/v1/ip/lookup", h.LookupIP)

	respPriv, err := app2.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=10.0.0.1", nil))
	if err != nil {
		t.Fatal(err)
	}
	if respPriv.StatusCode != fiber.StatusBadRequest {
		t.Fatalf("private IP status = %d, want 400", respPriv.StatusCode)
	}
	respPriv.Body.Close()

	respOK, err := app2.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=138.201.81.199", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer respOK.Body.Close()
	if respOK.StatusCode != fiber.StatusOK {
		t.Fatalf("public IP status = %d, want 200", respOK.StatusCode)
	}
	var body map[string]any
	if err := json.NewDecoder(respOK.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body["usage_type"] != "hosting" || body["cidr"] != "138.201.0.0/16" {
		t.Fatalf("unexpected lookup body: %+v", body)
	}
}
