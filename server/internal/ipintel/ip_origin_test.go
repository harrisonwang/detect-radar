package ipintel

import (
	"testing"

	"detect-radar/internal/model"
)

func TestNormalizeOriginCountry(t *testing.T) {
	cases := []struct {
		code, region, city string
		want               string
	}{
		{"JP", "Tokyo", "Tokyo", "JP"},
		{"uk", "", "", "GB"},
		{"FX", "", "", "FR"},
		{"CN", "香港特别行政区", "香港", "HK"},
		{"CN", "台湾省", "台北", "TW"},
		{"CN", "澳门", "", "MO"},
		{"CN", "广东省", "深圳", "CN"},
		{"VG", "", "", "VG"},
		{"KY", "", "", "KY"},
		{"EU", "", "", ""},
		{"ZZ", "", "", ""},
		{"AP", "", "", ""},
		{"LOCAL", "", "", ""},
		{"", "", "", ""},
	}
	for _, tc := range cases {
		if got := NormalizeOriginCountry(tc.code, tc.region, tc.city); got != tc.want {
			t.Errorf("NormalizeOriginCountry(%q, %q, %q) = %q, want %q", tc.code, tc.region, tc.city, got, tc.want)
		}
	}
}

func TestOriginCountriesEquivalent(t *testing.T) {
	if !originCountriesEquivalent("US", "PR") || !originCountriesEquivalent("GB", "GG") || !originCountriesEquivalent("FR", "GP") || !originCountriesEquivalent("FI", "AX") || !originCountriesEquivalent("DK", "FO") {
		t.Fatal("domestic administrative territories should match sovereign parent")
	}
	if originCountriesEquivalent("CN", "HK") || originCountriesEquivalent("CN", "TW") || originCountriesEquivalent("CN", "MO") {
		t.Fatal("HK/TW/MO must never merge with CN")
	}
	if originCountriesEquivalent("GB", "VG") || originCountriesEquivalent("GB", "KY") || originCountriesEquivalent("NL", "CW") {
		t.Fatal("offshore registration jurisdictions must stay separate")
	}
}

func TestResolveServingIPOrigin(t *testing.T) {
	// 1. Anycast CDN / WARP
	got := resolveServingIPOrigin(&ServingRecord{
		IP: "104.16.1.1", RIR: "arin", RegistryCountry: "US", IsAnycast: true,
		ASN: &model.ServingASN{Number: 13335, Country: "US"},
	}, &model.IPIntel{Country: "JP"})
	if got == nil || got.Status != model.IPOriginAnycast {
		t.Fatalf("expected anycast for Cloudflare, got %+v", got)
	}

	// 2. Native IP with overseas ASN (IP reg JP == Geo JP, ASN reg FR) -> stays native
	got = resolveServingIPOrigin(&ServingRecord{
		IP: "203.0.113.10", RIR: "apnic", RegistryCountry: "JP",
		ASN: &model.ServingASN{Number: 16276, Country: "FR"},
	}, &model.IPIntel{Country: "JP"})
	if got == nil || got.Status != model.IPOriginNative || got.ASNCountry != "FR" {
		t.Fatalf("expected native with ASNCountry=FR, got %+v", got)
	}

	// 3. Cross-RIR broadcast (DE registered, used in JP)
	got = resolveServingIPOrigin(&ServingRecord{
		IP: "198.51.100.5", RIR: "ripencc", RegistryCountry: "DE",
		ASN: &model.ServingASN{Number: 60614, Country: "GB"},
	}, &model.IPIntel{Country: "JP"})
	if got == nil || got.Status != model.IPOriginBroadcast || !got.CrossRIR || got.RegistryCountry != "DE" || got.GeoCountry != "JP" {
		t.Fatalf("expected cross-RIR broadcast DE->JP, got %+v", got)
	}

	// 4. Hyperscaler cloud cross-region (AWS US -> JP)
	got = resolveServingIPOrigin(&ServingRecord{
		IP: "52.192.1.1", RIR: "arin", RegistryCountry: "US", ProviderKey: "aws",
		ASN: &model.ServingASN{Number: 16509, Country: "US"},
	}, &model.IPIntel{Country: "JP"})
	if got == nil || got.Status != model.IPOriginCloudRegion || !got.CrossRIR {
		t.Fatalf("expected cloud_region US->JP, got %+v", got)
	}

	// 5. Active RPKI cross-org leased hosting -> leased
	got = resolveServingIPOrigin(&ServingRecord{
		IP: "82.108.61.80", RIR: "ripencc", RegistryCountry: "GB", IsLeased: true, IsLeasedRPKI: true,
		ASN: &model.ServingASN{Number: 197213, Country: "GB"},
	}, &model.IPIntel{Country: "GB"})
	if got == nil || got.Status != model.IPOriginLeased {
		t.Fatalf("expected leased for active RPKI hosting block, got %+v", got)
	}

	// 6. Invalid RIR placeholder EU -> unknown
	got = resolveServingIPOrigin(&ServingRecord{
		IP: "185.10.1.1", RIR: "ripencc", RegistryCountry: "EU",
	}, &model.IPIntel{Country: "NL"})
	if got == nil || got.Status != model.IPOriginUnknown || got.RegistryCountry != "" {
		t.Fatalf("expected unknown for EU placeholder, got %+v", got)
	}
}
