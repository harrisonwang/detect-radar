package service

import (
	"testing"

	"detect-radar/internal/model"
)

func TestPopulateExitTraits_PriorityAndExclusivity(t *testing.T) {
	t.Run("icloud_relay_wins_over_warp_and_cdn", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:            "172.224.226.10",
			ASN:           "AS13335",
			IsRelay:       true,
			RelayProvider: "icloud_private_relay",
			IsWARP:        true,
			IsCDN:         true,
			ASNType:       "isp",
			CompanyType:   "isp",
		}
		PopulateExitTraits(intel)
		if !intel.IsICloudPrivateRelay() || intel.IsWARP || intel.IsCDN || intel.ISPClass != "" {
			t.Fatalf("expected iCloud Relay exclusive, got %+v", intel)
		}
	})

	t.Run("warp_wins_over_cdn", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:        "104.28.212.18",
			ASN:       "AS13335",
			IsWARP:    true,
			IsCDN:     true,
			IsHosting: true,
		}
		PopulateExitTraits(intel)
		if !intel.IsWARP || intel.IsCDN || intel.ISPClass != "" || intel.EffectiveIPType() != "datacenter" {
			t.Fatalf("expected WARP on datacenter without CDN/ISPClass, got %+v", intel)
		}
	})

	t.Run("cdn_inferred_from_known_cdn_asn_when_hosting", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:        "104.16.1.1",
			ASN:       "AS13335",
			IsHosting: true,
		}
		PopulateExitTraits(intel)
		if !intel.IsCDN || intel.IsWARP || intel.ISPClass != "" {
			t.Fatalf("expected CDN for Cloudflare hosting edge, got %+v", intel)
		}
	})

	t.Run("deterministic_dual_isp", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:          "73.1.2.3",
			ASN:         "AS7922",
			UsageType:   model.UsageTypeISP,
			ASNType:     "isp",
			CompanyType: "isp",
		}
		PopulateExitTraits(intel)
		if intel.ISPClass != ISPClassDual {
			t.Fatalf("expected dual_isp, got %q", intel.ISPClass)
		}
	})

	t.Run("hosting_blocks_dual_isp", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:          "198.51.100.10",
			IsHosting:   true,
			UsageType:   model.UsageTypeHosting,
			ASNType:     "isp",
			CompanyType: "isp",
		}
		PopulateExitTraits(intel)
		if intel.ISPClass != "" {
			t.Fatalf("expected empty ISPClass when hosting=true, got %q", intel.ISPClass)
		}
	})

	t.Run("deterministic_single_isp", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:          "198.51.100.20",
			IsHosting:   true,
			UsageType:   model.UsageTypeHosting,
			ASNType:     "hosting",
			CompanyType: "isp",
		}
		PopulateExitTraits(intel)
		if intel.ISPClass != ISPClassSingle {
			t.Fatalf("expected single_isp, got %q", intel.ISPClass)
		}
	})

	t.Run("uncertain_missing_side_stays_empty", func(t *testing.T) {
		intel := &model.IPIntel{
			IP:        "198.51.100.30",
			UsageType: model.UsageTypeISP,
			ASNType:   "isp",
		}
		PopulateExitTraits(intel)
		if intel.ISPClass != "" {
			t.Fatalf("expected empty ISPClass without company_type, got %q", intel.ISPClass)
		}
	})

	t.Run("custom_evaluator_hook_seam", func(t *testing.T) {
		t.Cleanup(func() { SetISPClassEvaluator(nil) })
		SetISPClassEvaluator(func(intel *model.IPIntel) string {
			if intel.ASN == "AS7922" {
				return ISPClassDual
			}
			return ""
		})
		intel := &model.IPIntel{
			IP:        "73.1.2.3",
			ASN:       "AS7922",
			UsageType: model.UsageTypeISP,
		}
		PopulateExitTraits(intel)
		if intel.ISPClass != ISPClassDual {
			t.Fatalf("expected custom evaluator to return dual_isp, got %q", intel.ISPClass)
		}
	})
}
