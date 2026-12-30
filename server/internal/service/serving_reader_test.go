package service

import (
	"database/sql"
	"errors"
	"net/netip"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

func buildTestServingDB(t *testing.T, schemaVersion string) string {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test_serving.sqlite")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open test db: %v", err)
	}
	defer db.Close()

	ddl := `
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
	`
	if _, err := db.Exec(ddl); err != nil {
		t.Fatalf("exec ddl: %v", err)
	}

	_, err = db.Exec(`
		INSERT INTO ip_intel_meta (key, value) VALUES
		('schema_version', ?), ('built_at', '1798552598'),
		('l1_range_count', '6'), ('l2_overlay_count', '1'),
		('asn_dict_count', '4'), ('org_dict_count', '1');
		INSERT INTO ip_intel_providers (provider_id, provider_key, display_name) VALUES
		(1, 'cloudflare_warp', 'Cloudflare WARP'),
		(2, 'icloud_private_relay', 'iCloud Private Relay');
		INSERT INTO ip_intel_asns VALUES
		(7018, 'ATT-INTERNET4', 'AT&T Enterprises, LLC', 'att.com', 'US', 'arin', 'isp', 'access', 0, 'att', 2304, 620, 14),
		(197213, '91TELECOM', '91TELECOM LTD', '', 'GB', 'ripencc', 'isp', 'mixed', 1, '', 0, 14, 2),
		(24400, 'CMNET-SH', 'China Mobile', 'chinamobile.com', 'CN', 'apnic', 'isp', 'access', 0, 'china_mobile', 0, 88, 12),
		(13335, 'CLOUDFLARENET', 'Cloudflare, Inc.', 'cloudflare.com', 'US', 'arin', 'hosting', 'content', 0, 'cloudflare', 0, 1200, 900);
		INSERT INTO ip_intel_orgs VALUES (10, 'CloudLease Hosting Ltd', 'cloudlease.uk', 'GB', 'hosting');
	`, schemaVersion)
	if err != nil {
		t.Fatalf("seed meta/dict: %v", err)
	}

	insertRangeFull := func(startStr, endStr string, asn, regID, provID int, rir uint8, regCC string, usage, access, status uint8, traits int, flags, fallback, sideTags, conf uint8) {
		sBlob, ver := addrToBlob(netip.MustParseAddr(startStr))
		eBlob, _ := addrToBlob(netip.MustParseAddr(endStr))
		_, err := db.Exec(`
			INSERT INTO ip_intel_ranges VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, ?, ?, ?, 1)
		`, ver, sBlob, eBlob, asn, regID, provID, rir, regCC, usage, access, status, traits, flags, fallback, sideTags, conf)
		if err != nil {
			t.Fatalf("insert range %s-%s: %v", startStr, endStr, err)
		}
	}
	insertRange := func(startStr, endStr string, asn, regID, provID int, rir uint8, regCC string, usage, access uint8, traits int, flags, sideTags uint8) {
		insertRangeFull(startStr, endStr, asn, regID, provID, rir, regCC, usage, access, servingStatusResolved, traits, flags, 0, sideTags, 95)
	}

	// 1. Exact CIDR /24 residential dual-ISP (same-as-ASN registrant)
	insertRange("107.207.102.0", "107.207.102.255", 7018, 0, 0, servingRIRARIN, "US", servingNetUsageResidential, servingAccessFixed, 0, servingFlagBothRegistryISP, servingSideTagDualISP)
	// 2. Leased hosting /24 with distinct registrant org
	insertRange("82.108.61.0", "82.108.61.255", 197213, 10, 0, servingRIRRIPE, "GB", servingNetUsageHosting, servingAccessUnknown, 0, servingFlagIsLeased|servingFlagIsLeasedRPKI, servingSideTagSingleISP)
	// 3. Cellular range with raw is_leased flag that MUST be suppressed by cellular guard
	insertRange("223.104.210.0", "223.104.213.255", 24400, 0, 0, servingRIRAPNIC, "CN", servingNetUsageCellular, servingAccessMobile, 0, servingFlagIsLeased, 0)
	// 4. Unresolved fallback /24 (NeedsDeepScan = true)
	insertRangeFull("185.50.11.0", "185.50.11.255", 197213, 0, 0, servingRIRRIPE, "GB", servingNetUsageUnknown, servingAccessUnknown, servingStatusFallback, 0, 0, 1, 0, 45)
	// 5. Apple iCloud Private Relay /24
	insertRange("172.224.226.0", "172.224.226.255", 13335, 0, 2, servingRIRARIN, "US", servingNetUsageUnknown, servingAccessUnknown, servingTraitPrivacyRelay, servingFlagIsAnycast, servingSideTagICloudRelay)
	// 6. Cloudflare IPv6 /32 hosting CDN
	insertRange("2400:cb00::", "2400:cb00:ffff:ffff:ffff:ffff:ffff:ffff", 13335, 0, 0, servingRIRARIN, "US", servingNetUsageHosting, servingAccessUnknown, servingTraitCDN, servingFlagIsAnycast, servingSideTagCDN)

	// L2 overlay Tor exit on 82.108.61.80
	ovBlob, ovVer := addrToBlob(netip.MustParseAddr("82.108.61.80"))
	if _, err := db.Exec(`INSERT INTO ip_intel_overlays VALUES (?, ?, ?, ?, '', 'tor', 100, 1798552500)`, ovVer, ovBlob, ovBlob, servingTraitTorExit); err != nil {
		t.Fatalf("insert overlay: %v", err)
	}

	return dbPath
}

func TestServingReader_SchemaGuard(t *testing.T) {
	badPath := buildTestServingDB(t, "4")
	if _, err := OpenServingReader(badPath); !errors.Is(err, ErrServingSchemaMismatch) {
		t.Fatalf("expected ErrServingSchemaMismatch for schema 4, got %v", err)
	}
}

func TestServingReader_LookupAndGuards(t *testing.T) {
	dbPath := buildTestServingDB(t, "5")
	r, err := OpenServingReader(dbPath)
	if err != nil {
		t.Fatalf("OpenServingReader: %v", err)
	}
	defer r.Close()

	if r.Meta().SchemaVersion != 5 || r.Meta().SHA256 == "" {
		t.Fatalf("unexpected meta: %+v", r.Meta())
	}

	// 1. Native residential dual-ISP
	res, err := r.Lookup("107.207.102.217")
	if err != nil {
		t.Fatalf("lookup residential: %v", err)
	}
	if !res.Routed || res.UsageType != "residential" || res.AccessType != "fixed" || res.CIDR != "107.207.102.0/24" {
		t.Fatalf("unexpected residential record: %+v", res)
	}
	if res.Registrant == nil || !res.Registrant.SameAsASN || res.Registrant.Name != "AT&T Enterprises, LLC" {
		t.Fatalf("expected same-as-ASN registrant, got %+v", res.Registrant)
	}
	if res.ASN == nil || res.ASN.V4PrefixCount != 620 || res.ASN.V6PrefixCount != 14 {
		t.Fatalf("unexpected ASN metadata: %+v", res.ASN)
	}

	// 2. Leased hosting + L2 Tor overlay
	leased, err := r.Lookup("82.108.61.80")
	if err != nil {
		t.Fatalf("lookup leased: %v", err)
	}
	if leased.UsageType != "hosting" || !leased.IsLeased || leased.CIDR != "82.108.61.0/24" {
		t.Fatalf("expected hosting+leased /24, got %+v", leased)
	}
	if leased.Registrant == nil || leased.Registrant.SameAsASN || leased.Registrant.Name != "CloudLease Hosting Ltd" {
		t.Fatalf("expected distinct registrant, got %+v", leased.Registrant)
	}
	if leased.Privacy.IsTorExit == nil || !*leased.Privacy.IsTorExit {
		t.Fatalf("expected L2 Tor overlay merged, got %+v", leased.Privacy)
	}

	// 3. Cellular leased-flag suppression guard + coalesced range display
	mob, err := r.Lookup("223.104.212.45")
	if err != nil {
		t.Fatalf("lookup mobile: %v", err)
	}
	if mob.UsageType != "cellular" || mob.AccessType != "mobile" || mob.IsLeased {
		t.Fatalf("cellular must suppress is_leased flag, got %+v", mob)
	}
	if mob.CIDR != "223.104.210.0 - 223.104.213.255" {
		t.Fatalf("expected exact range for coalesced multi-CIDR, got %q", mob.CIDR)
	}

	// 4. Non-public / private rejection
	if _, err := r.Lookup("192.168.1.1"); !errors.Is(err, ErrServingNonPublicIP) {
		t.Fatalf("expected ErrServingNonPublicIP for private IP, got %v", err)
	}
	if _, err := r.Lookup("100.64.0.1"); !errors.Is(err, ErrServingNonPublicIP) {
		t.Fatalf("expected ErrServingNonPublicIP for CGNAT IP, got %v", err)
	}
}
