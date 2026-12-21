package repository

import (
	"database/sql"
	"testing"

	_ "modernc.org/sqlite"
)

func TestHostingProviderRepository_FindByNormalizedNameIgnoresEmpty(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	_, err = db.Exec(`
		CREATE TABLE hosting_providers (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			asn INTEGER UNIQUE NOT NULL,
			name TEXT NOT NULL,
			normalized_name TEXT NOT NULL,
			category TEXT,
			confidence INTEGER DEFAULT 100
		);
		CREATE TABLE hosting_provider_exclusions (
			asn INTEGER PRIMARY KEY,
			reason TEXT,
			excluded_at TEXT
		);
	`)
	if err != nil {
		t.Fatalf("create schema: %v", err)
	}

	repo := NewHostingProviderRepository(db)
	if err := repo.Insert(&HostingProvider{
		ASN: 90001, Name: "Empty Legacy", NormalizedName: "", Category: "custom", Confidence: 100,
	}); err != nil {
		t.Fatalf("insert empty-name row: %v", err)
	}
	if err := repo.Insert(&HostingProvider{
		ASN: 134972, Name: "iKuuu Network Ltd (HK)", NormalizedName: "__asn_only_134972__", Category: "custom", Confidence: 100,
	}); err != nil {
		t.Fatalf("insert sentinel row: %v", err)
	}
	if err := repo.Insert(&HostingProvider{
		ASN: 16509, Name: "Amazon.com, Inc.", NormalizedName: NormalizeName("Amazon.com, Inc."), Category: "cloud", Confidence: 100,
	}); err != nil {
		t.Fatalf("insert normal row: %v", err)
	}

	for _, raw := range []string{"", "   ", "---", "..."} {
		got, err := repo.FindByNormalizedName(raw)
		if err != nil {
			t.Fatalf("FindByNormalizedName(%q) error: %v", raw, err)
		}
		if got != nil {
			t.Fatalf("FindByNormalizedName(%q) matched %+v, want nil", raw, got)
		}
	}

	gotSentinel, err := repo.FindByNormalizedName("__asn_only_134972__")
	if err != nil || gotSentinel != nil {
		t.Fatalf("sentinel should never match NormalizeName lookup: got=%+v err=%v", gotSentinel, err)
	}
	gotByASN, err := repo.FindByASN(134972)
	if err != nil || gotByASN == nil || gotByASN.ASN != 134972 {
		t.Fatalf("FindByASN(134972) failed: got=%+v err=%v", gotByASN, err)
	}

	gotNormal, err := repo.FindByNormalizedName("Amazon.com Inc")
	if err != nil || gotNormal == nil || gotNormal.ASN != 16509 {
		t.Fatalf("FindByNormalizedName normal match failed: got=%+v err=%v", gotNormal, err)
	}
}
