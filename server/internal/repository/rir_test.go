package repository

import (
	"database/sql"
	"net"
	"net/netip"
	"testing"

	_ "modernc.org/sqlite"
)

func TestRIRRepository(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	_, err = db.Exec(`
		CREATE TABLE rir_ip_ranges (
			ip_version TINYINT NOT NULL,
			ip_start BLOB NOT NULL,
			ip_end BLOB NOT NULL,
			rir TEXT NOT NULL,
			reg_country TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (ip_version, ip_start, ip_end)
		);
		CREATE TABLE rir_asn_ranges (
			asn_start INTEGER NOT NULL,
			asn_end INTEGER NOT NULL,
			rir TEXT NOT NULL,
			asn_country TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (asn_start, asn_end)
		);
	`)
	if err != nil {
		t.Fatalf("create tables: %v", err)
	}

	repo := NewRIRRepository(db)
	if repo.HasData() {
		t.Fatal("expected HasData=false on empty DB")
	}

	v4s := netip.MustParseAddr("198.51.100.0").As4()
	v4e := netip.MustParseAddr("198.51.100.255").As4()
	v6s := netip.MustParseAddr("2001:db8::").As16()
	v6e := netip.MustParseAddr("2001:db8:ffff:ffff:ffff:ffff:ffff:ffff").As16()
	_, err = db.Exec(`INSERT INTO rir_ip_ranges VALUES (4, ?, ?, 'ripencc', 'DE'), (6, ?, ?, 'apnic', 'JP')`, v4s[:], v4e[:], v6s[:], v6e[:])
	if err != nil {
		t.Fatalf("insert ip ranges: %v", err)
	}
	_, err = db.Exec(`INSERT INTO rir_asn_ranges VALUES (2516, 2517, 'apnic', 'JP')`)
	if err != nil {
		t.Fatalf("insert asn ranges: %v", err)
	}

	if !repo.HasData() {
		t.Fatal("expected HasData=true after insert")
	}

	rec4, err := repo.FindIP(net.ParseIP("198.51.100.42"))
	if err != nil || rec4 == nil || rec4.RIR != "ripencc" || rec4.RegCountry != "DE" {
		t.Fatalf("FindIP v4 unexpected: %+v err=%v", rec4, err)
	}

	gap4, err := repo.FindIP(net.ParseIP("198.51.101.1"))
	if err != nil || gap4 != nil {
		t.Fatalf("FindIP gap unexpected: %+v err=%v", gap4, err)
	}

	rec6, err := repo.FindIP(net.ParseIP("2001:db8::1234"))
	if err != nil || rec6 == nil || rec6.RIR != "apnic" || rec6.RegCountry != "JP" {
		t.Fatalf("FindIP v6 unexpected: %+v err=%v", rec6, err)
	}

	asnRec, err := repo.FindASN(2517)
	if err != nil || asnRec == nil || asnRec.RIR != "apnic" || asnRec.ASNCountry != "JP" {
		t.Fatalf("FindASN unexpected: %+v err=%v", asnRec, err)
	}

	asnGap, err := repo.FindASN(2518)
	if err != nil || asnGap != nil {
		t.Fatalf("FindASN gap unexpected: %+v err=%v", asnGap, err)
	}
}
