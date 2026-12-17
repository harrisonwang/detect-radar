package service

import (
	"testing"

	"detect-radar/internal/model"
)

func TestComparePlatformRegionEvaluation(t *testing.T) {
	svc := NewCompareService()
	defer svc.Close()

	browserIntel := &model.IPIntel{IP: "154.17.12.34", Country: "US", ASN: "AS906", Org: "DMIT", IsHosting: true}
	sess, err := svc.Create(browserIntel, nil, "zh")
	if err != nil {
		t.Fatalf("create failed: %v", err)
	}

	diag := &TerminalDiagnostics{
		Source: "script",
		OS:     "macos",
		PlatformRegions: []PlatformRegionItem{
			{ID: "cloudflare", Country: "us"},
			{ID: "google", Country: "hk"},
			{ID: "apple", Country: "US"},
			{ID: "netflix", Country: "US"}, // unknown id must be filtered out
		},
	}

	updated, err := svc.RecordTerminalWithDiagnostics(sess.Code, browserIntel, nil, diag, "zh")
	if err != nil {
		t.Fatalf("record terminal failed: %v", err)
	}
	if updated.Diagnostics == nil || len(updated.Diagnostics.PlatformRegions) != 3 {
		t.Fatalf("expected 3 sanitized platform regions, got %+v", updated.Diagnostics)
	}
	got := updated.Diagnostics.PlatformRegions
	if got[0].ID != "google" || got[0].Country != "HK" || got[0].Status != "mismatch" {
		t.Fatalf("expected google HK mismatch, got %+v", got[0])
	}
	if got[1].ID != "apple" || got[1].Country != "US" || got[1].Status != "ok" {
		t.Fatalf("expected apple US ok, got %+v", got[1])
	}
	if got[2].ID != "cloudflare" || got[2].Country != "US" || got[2].Status != "ok" {
		t.Fatalf("expected cloudflare US ok, got %+v", got[2])
	}
}
