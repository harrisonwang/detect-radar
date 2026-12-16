package service

import (
	"net"
	"testing"

	"detect-radar/internal/model"
	"detect-radar/internal/repository"
)

type stubRIRRepo struct {
	hasData bool
	ips     map[string]*repository.RIRIPRecord
	asns    map[uint64]*repository.RIRASNRecord
}

func (s *stubRIRRepo) HasData() bool { return s.hasData }
func (s *stubRIRRepo) FindIP(ip net.IP) (*repository.RIRIPRecord, error) {
	return s.ips[ip.String()], nil
}
func (s *stubRIRRepo) FindASN(asn uint64) (*repository.RIRASNRecord, error) {
	return s.asns[asn], nil
}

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

func TestResolveIPOrigin(t *testing.T) {
	repo := &stubRIRRepo{
		hasData: true,
		ips: map[string]*repository.RIRIPRecord{
			"104.16.1.1":   {RIR: "arin", RegCountry: "US"},
			"203.0.113.10": {RIR: "apnic", RegCountry: "JP"},
			"198.51.100.5": {RIR: "ripencc", RegCountry: "DE"},
			"52.192.1.1":   {RIR: "arin", RegCountry: "US"},
			"47.74.1.1":    {RIR: "apnic", RegCountry: "SG"},
			"185.10.1.1":   {RIR: "ripencc", RegCountry: "EU"},
		},
		asns: map[uint64]*repository.RIRASNRecord{
			2516:  {RIR: "apnic", ASNCountry: "JP"},
			16276: {RIR: "ripencc", ASNCountry: "FR"},
			60614: {RIR: "ripencc", ASNCountry: "GB"},
			16509: {RIR: "arin", ASNCountry: "US"},
			45102: {RIR: "apnic", ASNCountry: "SG"},
		},
	}

	// 1. Anycast CDN (Cloudflare)
	got := ResolveIPOrigin(repo, "104.16.1.1", &model.IPIntel{
		IP: "104.16.1.1", Country: "JP", ASN: "AS13335",
	}, ipOriginMeta{cloudProvider: "cloudflare"})
	if got == nil || got.Status != model.IPOriginAnycast {
		t.Fatalf("expected anycast for Cloudflare, got %+v", got)
	}

	// 2. Native IP with overseas ASN (IP reg JP == Geo JP, ASN reg FR) -> stays native!
	got = ResolveIPOrigin(repo, "203.0.113.10", &model.IPIntel{
		IP: "203.0.113.10", Country: "JP", ASN: "AS16276",
	}, ipOriginMeta{localGeoCountry: "JP", remoteGeoCountry: "JP"})
	if got == nil || got.Status != model.IPOriginNative || got.ASNCountry != "FR" {
		t.Fatalf("expected native with ASNCountry=FR, got %+v", got)
	}

	// 3. Cross-RIR broadcast ISP (DE registered, used in JP)
	got = ResolveIPOrigin(repo, "198.51.100.5", &model.IPIntel{
		IP: "198.51.100.5", Country: "JP", ASN: "AS60614",
	}, ipOriginMeta{localGeoCountry: "JP", remoteGeoCountry: "JP"})
	if got == nil || got.Status != model.IPOriginBroadcast || !got.CrossRIR || got.RegistryCountry != "DE" || got.GeoCountry != "JP" {
		t.Fatalf("expected cross-RIR broadcast DE->JP, got %+v", got)
	}

	// 4. Hyperscaler cloud cross-region (AWS US -> JP)
	got = ResolveIPOrigin(repo, "52.192.1.1", &model.IPIntel{
		IP: "52.192.1.1", Country: "JP", ASN: "AS16509",
	}, ipOriginMeta{cloudProvider: "aws"})
	if got == nil || got.Status != model.IPOriginCloudRegion || !got.CrossRIR {
		t.Fatalf("expected cloud_region US->JP, got %+v", got)
	}

	// 5. ip2region-cn overseas mislocation guard (SG Alibaba IP mislabeled CN without remote CN)
	got = ResolveIPOrigin(repo, "47.74.1.1", &model.IPIntel{
		IP: "47.74.1.1", Country: "CN", ASN: "AS45102",
	}, ipOriginMeta{cnGeoApplied: true, localGeoCountry: "SG"})
	if got == nil || got.Status != model.IPOriginUnknown {
		t.Fatalf("expected unknown for ip2region-cn overseas CN override, got %+v", got)
	}

	// 6. Local vs Remote GeoIP conflict -> unknown
	got = ResolveIPOrigin(repo, "198.51.100.5", &model.IPIntel{
		IP: "198.51.100.5", Country: "JP", ASN: "AS60614",
	}, ipOriginMeta{localGeoCountry: "DE", remoteGeoCountry: "JP"})
	if got == nil || got.Status != model.IPOriginUnknown {
		t.Fatalf("expected unknown on local/remote country disagreement, got %+v", got)
	}

	// 7. Invalid RIR placeholder EU -> unknown
	got = ResolveIPOrigin(repo, "185.10.1.1", &model.IPIntel{
		IP: "185.10.1.1", Country: "NL",
	}, ipOriginMeta{})
	if got == nil || got.Status != model.IPOriginUnknown || got.RegistryCountry != "" {
		t.Fatalf("expected unknown for EU placeholder, got %+v", got)
	}

	// 8. Empty RIR DB degrades gracefully to nil
	emptyRepo := &stubRIRRepo{hasData: false}
	if got := ResolveIPOrigin(emptyRepo, "203.0.113.10", &model.IPIntel{IP: "203.0.113.10", Country: "JP"}, ipOriginMeta{}); got != nil {
		t.Fatalf("expected nil when RIR DB has no data, got %+v", got)
	}
}
