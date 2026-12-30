package ipintel

import (
	"context"
	"detect-radar/internal/reputation"
	"encoding/json"
	"strings"
	"testing"

	"detect-radar/internal/model"
)

func TestIPLookupService_Schema5AndNoMoatLeak(t *testing.T) {
	dbPath := buildTestServingDB(t, "5")
	reader, err := OpenServingReader(dbPath)
	if err != nil {
		t.Fatalf("OpenServingReader: %v", err)
	}
	defer reader.Close()

	svc := NewIPLookupService(reader, nil, nil)
	svc.lookupAddr = func(_ context.Context, ip string) ([]string, error) {
		if ip == "107.207.102.217" {
			return []string{"107-207-102-217.lightspeed.sntcca.sbcglobal.net."}, nil
		}
		return nil, nil
	}

	// 1. Residential dual-ISP
	res, err := svc.Lookup(context.Background(), "107.207.102.217", "zh-CN", false)
	if err != nil {
		t.Fatalf("Lookup residential: %v", err)
	}
	if res.UsageType != "residential" || res.AccessType != "fixed" {
		t.Fatalf("expected residential/fixed, got %s/%s", res.UsageType, res.AccessType)
	}
	if res.RDNS != "107-207-102-217.lightspeed.sntcca.sbcglobal.net" {
		t.Fatalf("unexpected rdns: %q", res.RDNS)
	}
	if res.CIDR != "107.207.102.0/24" || res.ASN == nil || res.ASN.Number != 7018 {
		t.Fatalf("unexpected cidr/asn: %+v", res)
	}

	// 2. Leased hosting MUST emit canonical "hosting" (never "datacenter") & origin "leased"
	leased, err := svc.Lookup(context.Background(), "82.108.61.80", "zh-CN", false)
	if err != nil {
		t.Fatalf("Lookup leased: %v", err)
	}
	if leased.UsageType != "hosting" {
		t.Fatalf("expected canonical usage_type=hosting, got %q", leased.UsageType)
	}
	if leased.IPOrigin == nil || leased.IPOrigin.Status != "leased" {
		t.Fatalf("expected origin=leased, got %+v", leased.IPOrigin)
	}
	if leased.Privacy.IsTorExit == nil || !*leased.Privacy.IsTorExit {
		t.Fatalf("expected L2 Tor exit preserved")
	}

	// 3. Cellular MUST NOT emit origin=leased
	mob, err := svc.Lookup(context.Background(), "223.104.212.45", "zh-CN", false)
	if err != nil {
		t.Fatalf("Lookup mobile: %v", err)
	}
	if mob.UsageType != "cellular" || (mob.IPOrigin != nil && mob.IPOrigin.Status == "leased") {
		t.Fatalf("cellular must not be marked leased, got usage=%s origin=%+v", mob.UsageType, mob.IPOrigin)
	}

	// 4. Verify zero internal moat fields leak into serialized JSON
	raw, err := json.Marshal(leased)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	body := string(raw)
	for _, forbidden := range []string{"source_mask", "confidence", "fallback_reason", "evidence_sources", "verdict_scope", "datacenter"} {
		if strings.Contains(body, forbidden) {
			t.Fatalf("public lookup JSON must not contain %q: %s", forbidden, body)
		}
	}
}

func TestNormalizeDNSBLHits(t *testing.T) {
	got := reputation.NormalizeDNSBLHits([]string{
		"b.barracudacentral.org",
		"zen.spamhaus.org",
		"bl.spamcop.net",
		"dnsbl.dronebl.org",
		"Barracuda",
		" ",
	})
	want := []string{"Barracuda", "Spamhaus", "SpamCop", "DroneBL"}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("index %d: got %q, want %q", i, got[i], want[i])
		}
	}
}

func TestResolveServingIPOrigin_CloudHistoricalCAIDANotLeased(t *testing.T) {
	// DigitalOcean cross-region range with historical CAIDA flag only (no active RPKI lease)
	rec := &ServingRecord{
		IP:              "188.166.224.10",
		UsageType:       "hosting",
		RIR:             "ripencc",
		RegistryCountry: "US",
		IsLeased:        true,
		IsLeasedCAIDA:   true,
		IsLeasedRPKI:    false,
		ASN:             &model.ServingASN{Number: 14061, Country: "US"},
	}
	geo := &model.IPIntel{Country: "SG"}
	origin := resolveServingIPOrigin(rec, geo)
	if origin == nil || origin.Status != model.IPOriginCloudRegion || !origin.CrossRIR {
		t.Fatalf("expected cloud_region + cross_rir for historical CAIDA cloud block, got %+v", origin)
	}

	// Non-cloud ASN with active RPKI lease MUST remain leased
	leasedRec := &ServingRecord{
		IP:              "82.108.61.80",
		UsageType:       "hosting",
		RIR:             "ripencc",
		RegistryCountry: "GB",
		IsLeased:        true,
		IsLeasedRPKI:    true,
		ASN:             &model.ServingASN{Number: 197213, Country: "GB"},
	}
	originLeased := resolveServingIPOrigin(leasedRec, &model.IPIntel{Country: "GB"})
	if originLeased == nil || originLeased.Status != model.IPOriginLeased {
		t.Fatalf("expected leased for active RPKI cross-org hosting block, got %+v", originLeased)
	}
}
