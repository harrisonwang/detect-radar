package scan

import (
	"context"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/model"
	"detect-radar/internal/testutil"
)

func TestIsMainlandCN(t *testing.T) {
	tests := []struct {
		name  string
		intel *model.IPIntel
		want  bool
	}{
		{"nil", nil, false},
		{"mainland_beijing", &model.IPIntel{Country: "CN", CountryName: "中国", Region: "北京", City: "北京"}, true},
		{"hong_kong_region", &model.IPIntel{Country: "CN", CountryName: "香港", Region: "香港特别行政区", City: "九龙"}, false},
		{"macau_region", &model.IPIntel{Country: "CN", CountryName: "中国", Region: "澳门特别行政区"}, false},
		{"taiwan_region", &model.IPIntel{Country: "CN", CountryName: "Taiwan", Region: "台湾"}, false},
		{"us", &model.IPIntel{Country: "US", CountryName: "United States", City: "Los Angeles"}, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isMainlandCN(tc.intel); got != tc.want {
				t.Fatalf("isMainlandCN() = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestRefineIPv6Privacy(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	_ = fakeCache.SetBasic(context.Background(), "240e:390:100::1", &model.IPIntel{
		IP: "240e:390:100::1", Country: "CN", CountryName: "中国", Region: "上海市", City: "上海", ASN: "AS4134", ISP: "China Telecom", UsageType: "isp",
	})
	_ = fakeCache.SetBasic(context.Background(), "2600:1900:41a0:fd::", &model.IPIntel{
		IP: "2600:1900:41a0:fd::", Country: "CN", CountryName: "香港", Region: "香港特别行政区", City: "九龙", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(context.Background(), "2a09:bac5:100::1", &model.IPIntel{
		IP: "2a09:bac5:100::1", Country: "SG", CountryName: "Singapore", ASN: "AS13335", ISP: "Cloudflare", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(context.Background(), "2601:646:8000::1", &model.IPIntel{
		IP: "2601:646:8000::1", Country: "US", CountryName: "United States", ASN: "AS7922", ISP: "Comcast", UsageType: "isp", UsageTypeRaw: "residential",
	})
	_ = fakeCache.SetBasic(context.Background(), "2003:c0:100::1", &model.IPIntel{
		IP: "2003:c0:100::1", Country: "DE", CountryName: "Germany", ASN: "AS3320", ISP: "Deutsche Telekom", UsageType: "isp", UsageTypeRaw: "residential",
	})
	_ = fakeCache.SetBasic(context.Background(), "2400:4050:100::1", &model.IPIntel{
		IP: "2400:4050:100::1", Country: "JP", CountryName: "Japan", ASN: "AS4713", ISP: "NTT OCN", UsageType: "isp", UsageTypeRaw: "residential",
	})
	_ = fakeCache.SetBasic(context.Background(), "2001:4860:100::1", &model.IPIntel{
		IP: "2001:4860:100::1", Country: "HK", CountryName: "Hong Kong", ASN: "AS4760", ISP: "HKT", UsageType: "isp", UsageTypeRaw: "residential",
	})

	reg := adapter.NewRegistry()
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	scanSvc := &ScanService{ipIntel: ipSvc}

	tests := []struct {
		name       string
		exitIntel  *model.IPIntel
		v6Addr     string
		wantStatus string
	}{
		{
			name:       "overseas_exit_mainland_broadband_v6_leaks",
			exitIntel:  &model.IPIntel{IP: "45.9.148.200", Country: "US", ASN: "AS906", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "240e:390:100::1",
			wantStatus: "danger",
		},
		{
			name:       "hk_exit_mainland_broadband_v6_leaks",
			exitIntel:  &model.IPIntel{IP: "103.1.1.1", Country: "CN", Region: "香港特别行政区", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "240e:390:100::1",
			wantStatus: "danger",
		},
		{
			name:       "uk_vpn_exit_us_comcast_v6_leaks",
			exitIntel:  &model.IPIntel{IP: "185.1.1.1", Country: "GB", ASN: "AS14061", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2601:646:8000::1",
			wantStatus: "danger",
		},
		{
			name:       "us_vpn_exit_us_comcast_v6_same_country_bypass_leaks",
			exitIntel:  &model.IPIntel{IP: "45.9.148.200", Country: "US", ASN: "AS906", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2601:646:8000::1",
			wantStatus: "danger",
		},
		{
			name:       "us_vpn_exit_de_telekom_v6_leaks",
			exitIntel:  &model.IPIntel{IP: "45.9.148.200", Country: "US", ASN: "AS906", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2003:c0:100::1",
			wantStatus: "danger",
		},
		{
			name:       "sg_vpn_exit_hk_hkt_v6_leaks",
			exitIntel:  &model.IPIntel{IP: "103.2.2.2", Country: "SG", ASN: "AS14061", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2001:4860:100::1",
			wantStatus: "danger",
		},
		{
			name:       "overseas_exit_hk_hosting_v6_safe",
			exitIntel:  &model.IPIntel{IP: "45.9.148.200", Country: "US", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2600:1900:41a0:fd::",
			wantStatus: "safe",
		},
		{
			name:       "overseas_exit_warp_split_v6_safe",
			exitIntel:  &model.IPIntel{IP: "45.9.148.200", Country: "US", IsHosting: true, UsageType: "hosting"},
			v6Addr:     "2a09:bac5:100::1",
			wantStatus: "safe",
		},
		{
			name:       "mainland_exit_mainland_v6_safe",
			exitIntel:  &model.IPIntel{IP: "223.104.1.1", Country: "CN", Region: "北京市", ASN: "AS9808", UsageType: "isp"},
			v6Addr:     "240e:390:100::1",
			wantStatus: "safe",
		},
		{
			name:       "jp_ntt_direct_dual_stack_safe",
			exitIntel:  &model.IPIntel{IP: "126.1.1.1", Country: "JP", ASN: "AS4713", ISP: "NTT OCN", UsageType: "isp", UsageTypeRaw: "residential"},
			v6Addr:     "2400:4050:100::1",
			wantStatus: "safe",
		},
		{
			name:       "us_comcast_direct_dual_stack_safe",
			exitIntel:  &model.IPIntel{IP: "73.1.1.1", Country: "US", ASN: "AS7922", ISP: "Comcast", UsageType: "isp", UsageTypeRaw: "residential"},
			v6Addr:     "2601:646:8000::1",
			wantStatus: "safe",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			pa := model.PrivacyAnalysis{
				WebRTC: model.PrivacyWebRTC{Status: "safe", MatchesExitIP: true},
				DNS:    model.PrivacyDNS{Status: "safe", MatchesExitIP: true},
				IPv6:   model.PrivacyIPv6{Status: "safe", Address: tc.v6Addr},
			}
			v6Req := &model.CollectorResult[model.IPv6LeakData]{
				Status: "success",
				Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: tc.v6Addr},
			}
			scanSvc.refineIPv6Privacy(context.Background(), &pa, v6Req, tc.exitIntel)
			if pa.IPv6.Status != tc.wantStatus {
				t.Fatalf("got status=%q, want %q", pa.IPv6.Status, tc.wantStatus)
			}
			if pa.IPv6.Address != tc.v6Addr {
				t.Fatalf("got address=%q, want %q", pa.IPv6.Address, tc.v6Addr)
			}
		})
	}
}

func TestRefineIPv6Privacy_HappyEyeballsAndUnclassified(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	_ = fakeCache.SetBasic(context.Background(), "2601:646:8000::1", &model.IPIntel{
		IP: "2601:646:8000::1", Country: "US", CountryName: "United States", ASN: "AS7922", ISP: "Comcast", UsageType: "isp", UsageTypeRaw: "residential",
	})
	_ = fakeCache.SetBasic(context.Background(), "185.1.1.1", &model.IPIntel{
		IP: "185.1.1.1", Country: "GB", CountryName: "United Kingdom", ASN: "AS14061", ISP: "DigitalOcean", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(context.Background(), "2403:5800:100::1", &model.IPIntel{
		IP: "2403:5800:100::1", Country: "AU", CountryName: "Australia", ASN: "AS99999", ISP: "Regional Net", UsageType: "unknown",
	})

	reg := adapter.NewRegistry()
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	scanSvc := &ScanService{ipIntel: ipSvc}

	pa := model.PrivacyAnalysis{
		WebRTC: model.PrivacyWebRTC{Status: "safe", MatchesExitIP: true},
		DNS:    model.PrivacyDNS{Status: "safe", MatchesExitIP: true},
		IPv6:   model.PrivacyIPv6{Status: "safe", Address: "2601:646:8000::1"},
	}
	v6ExitIntel := &model.IPIntel{
		IP: "2601:646:8000::1", Country: "US", CountryName: "United States", ASN: "AS7922", ISP: "Comcast", UsageType: "isp", UsageTypeRaw: "residential",
	}
	scanSvc.refineIPv6Privacy(context.Background(), &pa, &model.CollectorResult[model.IPv6LeakData]{
		Status: "success",
		Data:   &model.IPv6LeakData{Leaked: true, IPv6Address: "2601:646:8000::1", IPv4Address: "185.1.1.1"},
	}, v6ExitIntel)
	if pa.IPv6.Status != "danger" {
		t.Fatalf("happy eyeballs leaked IPv6 got status=%q, want danger", pa.IPv6.Status)
	}

	pa2 := model.PrivacyAnalysis{
		WebRTC: model.PrivacyWebRTC{Status: "safe", MatchesExitIP: true},
		DNS:    model.PrivacyDNS{Status: "safe", MatchesExitIP: true},
		IPv6:   model.PrivacyIPv6{Status: "safe", Address: "2403:5800:100::1"},
	}
	v4ExitIntel := &model.IPIntel{IP: "185.1.1.1", Country: "GB", ASN: "AS14061", IsHosting: true, UsageType: "hosting"}
	scanSvc.refineIPv6Privacy(context.Background(), &pa2, &model.CollectorResult[model.IPv6LeakData]{
		Status: "success",
		Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: "2403:5800:100::1", IPv4Address: "185.1.1.1"},
	}, v4ExitIntel)
	if pa2.IPv6.Status != "unknown" {
		t.Fatalf("unclassified cross-region IPv6 got status=%q, want unknown", pa2.IPv6.Status)
	}
}

func TestRefineIPv6Privacy_SameCarrierCrossRegionAndProxyBypass(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	_ = fakeCache.SetBasic(context.Background(), "240e:390:100::1", &model.IPIntel{
		IP: "240e:390:100::1", Country: "CN", Region: "广东省", ASN: "AS4134", ISP: "电信", UsageType: "isp",
	})
	_ = fakeCache.SetBasic(context.Background(), "2400:4050:100::1", &model.IPIntel{
		IP: "2400:4050:100::1", Country: "JP", ASN: "AS4713", ISP: "NTT OCN", UsageType: "isp", UsageTypeRaw: "residential",
	})
	reg := adapter.NewRegistry()
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	scanSvc := &ScanService{ipIntel: ipSvc}

	cases := []struct {
		name      string
		exitIntel *model.IPIntel
		v6Addr    string
	}{
		{
			name:      "hk_cn2_same_asn_mainland_ct_v6_leaks",
			exitIntel: &model.IPIntel{IP: "203.0.113.10", Country: "HK", ASN: "AS4134", ISP: "China Telecom", IsHosting: true, UsageType: "hosting"},
			v6Addr:    "240e:390:100::1",
		},
		{
			name:      "jp_ntt_hosting_same_carrier_ntt_ocn_v6_leaks",
			exitIntel: &model.IPIntel{IP: "203.0.113.20", Country: "JP", ASN: "AS2914", ISP: "NTT Communications", IsHosting: true, UsageType: "hosting"},
			v6Addr:    "2400:4050:100::1",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pa := model.PrivacyAnalysis{IPv6: model.PrivacyIPv6{Status: "safe", Address: tc.v6Addr}}
			scanSvc.refineIPv6Privacy(context.Background(), &pa, &model.CollectorResult[model.IPv6LeakData]{
				Status: "success",
				Data:   &model.IPv6LeakData{IPv6Address: tc.v6Addr},
			}, tc.exitIntel)
			if pa.IPv6.Status != "danger" {
				t.Fatalf("got status=%q, want danger", pa.IPv6.Status)
			}
		})
	}

	if got := canonicalCarrier(&model.IPIntel{ISP: "中华电信"}); got != "chunghwa-telecom" {
		t.Fatalf("canonicalCarrier(中华电信) = %q, want chunghwa-telecom", got)
	}
	if got := canonicalCarrier(&model.IPIntel{ISP: "远传电信"}); got != "fareastone" {
		t.Fatalf("canonicalCarrier(远传电信) = %q, want fareastone", got)
	}
	if got := canonicalCarrier(&model.IPIntel{ISP: "电信"}); got != "china-telecom" {
		t.Fatalf("canonicalCarrier(电信) = %q, want china-telecom", got)
	}
}

func TestIPv6Privacy_ExitIPv6FallbackWhenProbeTimedOut(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	_ = fakeCache.SetBasic(context.Background(), "175.2.56.248", &model.IPIntel{
		IP: "175.2.56.248", Country: "CN", CountryName: "中国", Region: "湖南省", ASN: "AS4134", ISP: "中国电信", UsageType: "isp", UsageTypeRaw: "mobile", IsMobile: true,
	})
	_ = fakeCache.SetBasic(context.Background(), "185.1.1.1", &model.IPIntel{
		IP: "185.1.1.1", Country: "GB", CountryName: "United Kingdom", ASN: "AS14061", ISP: "DigitalOcean", IsHosting: true, UsageType: "hosting",
	})

	reg := adapter.NewRegistry()
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	scanSvc := &ScanService{ipIntel: ipSvc}

	ctV6Intel := &model.IPIntel{
		IP: "240e:469:ea18:527::1", Country: "CN", CountryName: "中国", Region: "湖南省", ASN: "AS4134", ISP: "中国电信", UsageType: "isp", UsageTypeRaw: "mobile", IsMobile: true,
	}

	t.Run("dual_stack_same_isp_v6_probe_timeout", func(t *testing.T) {
		v6Req := &model.CollectorResult[model.IPv6LeakData]{
			Status: "success",
			Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: "", IPv4Address: "175.2.56.248"},
		}
		req := &model.ScanRequest{}
		req.Leaks.IPv6 = v6Req
		pa := buildPrivacy(req, ctV6Intel.IP, ctV6Intel)
		scanSvc.refineIPv6Privacy(context.Background(), &pa, v6Req, ctV6Intel)
		if pa.IPv6.Status != "safe" || pa.IPv6.Address != ctV6Intel.IP {
			t.Fatalf("got %+v, want safe with address %s", pa.IPv6, ctV6Intel.IP)
		}
	})

	t.Run("happy_eyeballs_proxy_v4_with_v6_probe_timeout_still_detects_leak", func(t *testing.T) {
		v6Req := &model.CollectorResult[model.IPv6LeakData]{
			Status: "success",
			Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: "", IPv4Address: "185.1.1.1"},
		}
		req := &model.ScanRequest{}
		req.Leaks.IPv6 = v6Req
		pa := buildPrivacy(req, ctV6Intel.IP, ctV6Intel)
		scanSvc.refineIPv6Privacy(context.Background(), &pa, v6Req, ctV6Intel)
		if pa.IPv6.Status != "danger" || pa.IPv6.Address != ctV6Intel.IP {
			t.Fatalf("got %+v, want danger with address %s", pa.IPv6, ctV6Intel.IP)
		}
	})

	t.Run("ipv6_only_collector_missing", func(t *testing.T) {
		req := &model.ScanRequest{}
		pa := buildPrivacy(req, ctV6Intel.IP, ctV6Intel)
		scanSvc.refineIPv6Privacy(context.Background(), &pa, nil, ctV6Intel)
		if pa.IPv6.Status != "safe" || pa.IPv6.Address != ctV6Intel.IP {
			t.Fatalf("got %+v, want safe with address %s", pa.IPv6, ctV6Intel.IP)
		}
	})
}

func TestRefineIPv6Privacy_MissingGeoFallback(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	_ = fakeCache.SetBasic(context.Background(), "240e:390:200::1", &model.IPIntel{
		IP: "240e:390:200::1", Country: "ZZ", ASN: "AS4134", ISP: "China Telecom", UsageType: "isp", UsageTypeRaw: "residential",
	})
	_ = fakeCache.SetBasic(context.Background(), "240e:390:200::2", &model.IPIntel{
		IP: "240e:390:200::2", Country: "ZZ", ASN: "AS906", ISP: "China Telecom", UsageType: "isp", UsageTypeRaw: "residential",
	})

	ipSvc := ipintel.NewIPIntelService(adapter.NewRegistry(), nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	scanSvc := &ScanService{ipIntel: ipSvc}

	hostingExit := &model.IPIntel{IP: "45.9.148.200", Country: "ZZ", ASN: "AS906", IsHosting: true, UsageType: "hosting"}
	v6ReqLeak := &model.CollectorResult[model.IPv6LeakData]{
		Status: "success",
		Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: "240e:390:200::1"},
	}
	paLeak := model.PrivacyAnalysis{
		WebRTC: model.PrivacyWebRTC{Status: "safe", MatchesExitIP: true},
		DNS:    model.PrivacyDNS{Status: "safe", MatchesExitIP: true},
		IPv6:   model.PrivacyIPv6{Status: "safe", Address: "240e:390:200::1"},
	}
	scanSvc.refineIPv6Privacy(context.Background(), &paLeak, v6ReqLeak, hostingExit)
	if paLeak.IPv6.Status != "danger" {
		t.Fatalf("missing geo hosting+access diff-ASN got %q, want danger", paLeak.IPv6.Status)
	}

	v6ReqSameASN := &model.CollectorResult[model.IPv6LeakData]{
		Status: "success",
		Data:   &model.IPv6LeakData{Leaked: false, IPv6Address: "240e:390:200::2"},
	}
	paSame := model.PrivacyAnalysis{IPv6: model.PrivacyIPv6{Status: "safe", Address: "240e:390:200::2"}}
	scanSvc.refineIPv6Privacy(context.Background(), &paSame, v6ReqSameASN, hostingExit)
	if paSame.IPv6.Status != "safe" {
		t.Fatalf("missing geo same-ASN got %q, want safe", paSame.IPv6.Status)
	}
}
