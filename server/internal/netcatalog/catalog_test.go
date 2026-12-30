package netcatalog

import (
	"testing"

	"detect-radar/internal/model"
)

func TestNetworkCatalog_SeedLoadingAndLookups(t *testing.T) {
	cat, err := NewNetworkCatalogFromSeedFile("")
	if err != nil {
		t.Fatalf("NewNetworkCatalogFromSeedFile: %v", err)
	}

	stats := cat.Stats()
	if stats["access_asn_count"] < 100 || stats["alias_count"] < 150 || stats["public_dns_count"] < 20 || stats["geo_name_count"] < 350 {
		t.Fatalf("unexpected seeded stats: %+v", stats)
	}

	// Priority check: 天翼云 (hosting, priority 15) must beat 电信 (access, priority 40)
	if alias, ok := cat.MatchAliasRow("天翼云电信节点"); !ok || alias.CanonicalKey != "ctyun" || alias.Role != "hosting" {
		t.Fatalf("天翼云 priority match = (%+v, %v), want ctyun/hosting", alias, ok)
	}
	// Public DNS zh->en round-trip must stay public_dns (not alibaba-cloud/tencent-cloud)
	if alias, ok := cat.MatchAliasRow("阿里 DNS"); !ok || alias.CanonicalKey != "alidns" || alias.Role != "public_dns" {
		t.Fatalf("阿里 DNS match = (%+v, %v), want alidns/public_dns", alias, ok)
	}
	if alias, ok := cat.MatchAliasRow("腾讯 DNSPod"); !ok || alias.CanonicalKey != "dnspod" || alias.Role != "public_dns" {
		t.Fatalf("腾讯 DNSPod match = (%+v, %v), want dnspod/public_dns", alias, ok)
	}
	// HK PCCW/HKT bilingual projection
	if got := cat.TranslateISPEN("电讯盈科"); got != "PCCW / HKT" {
		t.Fatalf("TranslateISPEN(电讯盈科) = %q, want PCCW / HKT", got)
	}
	// Geo names
	if got := cat.TranslateProvinceEN("陕西省"); got != "Shaanxi" {
		t.Fatalf("TranslateProvinceEN(陕西省) = %q, want Shaanxi", got)
	}
	if got := cat.TranslateCityEN("绵阳市"); got != "Mianyang" {
		t.Fatalf("TranslateCityEN(绵阳市) = %q, want Mianyang", got)
	}

	// Verify NormalizeIntelISP produces standardized zh/en names directly on /api/v1/ip
	if got := cat.NormalizeIntelISP("电信", "Chinanet", "AS4134", "zh"); got != "中国电信" {
		t.Fatalf("NormalizeIntelISP(电信, zh) = %q, want 中国电信", got)
	}
	if got := cat.NormalizeIntelISP("电信", "Chinanet", "AS4134", "en"); got != "China Telecom" {
		t.Fatalf("NormalizeIntelISP(电信, en) = %q, want China Telecom", got)
	}
	if got := cat.NormalizeIntelISP("", "Comcast Cable Communications, LLC", "AS7922", "zh"); got != "Comcast" {
		t.Fatalf("NormalizeIntelISP(Comcast fallback) = %q, want Comcast", got)
	}

	// Carrier group resolves via ASN and alias
	cmIntel := &model.IPIntel{ASN: "AS56046", Org: "China Mobile Jiangsu", ISP: "移动"}
	if got := cat.CarrierGroup(cmIntel); got != "china-mobile" {
		t.Fatalf("CarrierGroup(China Mobile) = %q, want china-mobile", got)
	}
}

func TestNetworkCatalog_NormalizeIntelISPExcludesPublicDNSAndSymmetric(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("DefaultCatalog is nil")
	}

	if got := cat.NormalizeIntelISP("Mullvad VPN", "Mullvad VPN AB", "AS198093", "zh"); got != "Mullvad VPN" {
		t.Fatalf("Mullvad VPN zh = %q, want Mullvad VPN", got)
	}
	if got := cat.NormalizeIntelISP("Mullvad VPN", "Mullvad VPN AB", "AS198093", "en"); got != "Mullvad VPN" {
		t.Fatalf("Mullvad VPN en = %q, want Mullvad VPN", got)
	}
	if got := cat.NormalizeIntelISP("31173 Services AB", "31173 Services AB", "AS39351", "zh"); got != "31173 Services AB" {
		t.Fatalf("AS39351 zh = %q, want 31173 Services AB", got)
	}
	if got := cat.NormalizeIntelISP("", "Mullvad VPN AB", "AS198093", "zh"); got != "" {
		t.Fatalf("empty ISP on Mullvad ASN zh = %q, want empty", got)
	}
	if got := cat.NormalizeIntelISP("Google Cloud", "Google LLC", "AS15169", "zh"); got != "Google Cloud" {
		t.Fatalf("Google Cloud zh = %q, want Google Cloud", got)
	}
	if got := cat.NormalizeIntelISP("Google Cloud", "Google LLC", "AS15169", "en"); got != "Google Cloud" {
		t.Fatalf("Google Cloud en = %q, want Google Cloud", got)
	}
	if got := cat.NormalizeIntelISP("Windscribe Limited", "Windscribe Limited", "", "en"); got != "Windscribe Limited" {
		t.Fatalf("Windscribe en = %q, want Windscribe Limited", got)
	}
	if got := cat.LocalizeNetwork("某未知地方网", "", "en"); got != "" {
		t.Fatalf("LocalizeNetwork unmapped CJK en = %q, want empty", got)
	}
}

func TestNetworkCatalog_CarrierGroupGuardsCloudAndBroadnet(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("DefaultCatalog is nil")
	}

	cases := []struct {
		name  string
		intel *model.IPIntel
		want  string
	}{
		{
			name:  "ctyun telecom node",
			intel: &model.IPIntel{Country: "CN", ISP: "天翼云电信节点", Org: "China Telecom Cloud"},
			want:  "",
		},
		{
			name:  "mobile cloud",
			intel: &model.IPIntel{Country: "CN", ISP: "移动云", Org: "China Mobile Cloud"},
			want:  "",
		},
		{
			name:  "unicom idc",
			intel: &model.IPIntel{Country: "CN", ISP: "联通政企IDC"},
			want:  "",
		},
		{
			name:  "china broadnet mobile",
			intel: &model.IPIntel{Country: "CN", ISP: "中国广电移动网络"},
			want:  "china-broadnet",
		},
		{
			name:  "heilongjiang mobile",
			intel: &model.IPIntel{Country: "CN", Org: "HeiLongJiang Mobile Communications Co.,Ltd"},
			want:  "china-mobile",
		},
	}

	for _, tc := range cases {
		if got := cat.CarrierGroup(tc.intel); got != tc.want {
			t.Errorf("%s: CarrierGroup(%+v) = %q, want %q", tc.name, tc.intel, got, tc.want)
		}
	}
}
