package netprobe

import (
	"testing"

	"detect-radar/internal/model"
	"detect-radar/internal/scoring"
	"detect-radar/internal/testutil"
)

func TestDeriveRTTWithMeta_Characteristics(t *testing.T) {
	ethMeta := &TCPConnMeta{PeerMSS: 1460, EstMTU: 1500, ServerMTU: 1500, IPVersion: 4, SndMSS: 1448, Timestamps: true, PeerWScale: 6}
	clampedMeta := &TCPConnMeta{PeerMSS: 1420, EstMTU: 1460, ServerMTU: 1460, MTUClamped: true, IPVersion: 4, SndMSS: 1408, Timestamps: true, PeerWScale: 7}
	pppoeMeta := &TCPConnMeta{PeerMSS: 1452, EstMTU: 1492, ServerMTU: 1500, IPVersion: 4, SndMSS: 1440, Timestamps: true, PeerWScale: 6}
	wgMeta := &TCPConnMeta{PeerMSS: 1380, EstMTU: 1420, ServerMTU: 1500, IPVersion: 4, SndMSS: 1368, Timestamps: true, PeerWScale: 7}
	cellularMeta := &TCPConnMeta{PeerMSS: 1312, EstMTU: 1372, ServerMTU: 1460, IPVersion: 6, SndMSS: 1300, Timestamps: true, PeerWScale: 7}

	ispIntel := &model.IPIntel{UsageType: "isp", UsageTypeRaw: "isp"}
	mobileIntel := &model.IPIntel{IsMobile: true, UsageType: "isp", UsageTypeRaw: "mobile"}
	hostingIntel := &model.IPIntel{IsHosting: true, UsageType: "hosting", UsageTypeRaw: "hosting"}

	cases := []struct {
		name     string
		client   *model.RTTData
		tcpRTT   string
		minMS    float64
		meta     *TCPConnMeta
		intel    *model.IPIntel
		wantTags []model.ConnectionCharacteristic
	}{
		{
			name:     "no_obvious_anomalies",
			client:   &model.RTTData{Samples: []float64{156.2}},
			tcpRTT:   "154700",
			minMS:    154.7,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "gcp_clamped_direct_is_clean",
			client:   &model.RTTData{Samples: []float64{52.1}},
			tcpRTT:   "51400",
			minMS:    51.4,
			meta:     clampedMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "gcp_clamped_proxy_only_tags_relay",
			client:   &model.RTTData{Samples: []float64{310.6}},
			tcpRTT:   "143000",
			minMS:    143.0,
			meta:     clampedMeta,
			intel:    hostingIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedProxyRelay},
		},
		{
			name:     "isp_1492_mtu_is_clean",
			client:   &model.RTTData{Samples: []float64{42.1}},
			tcpRTT:   "41300",
			minMS:    41.3,
			meta:     pppoeMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "hosting_pppoe_mtu_suppresses_pppoe_tag",
			client:   &model.RTTData{Samples: []float64{42.1}},
			tcpRTT:   "41300",
			minMS:    41.3,
			meta:     pppoeMeta,
			intel:    hostingIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "hosting_low_mtu_tags_suspected_tunneling",
			client:   &model.RTTData{Samples: []float64{198.4}},
			tcpRTT:   "197800",
			minMS:    197.8,
			meta:     wgMeta,
			intel:    hostingIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedTunneling},
		},
		{
			name:     "isp_low_mtu_without_delta_is_clean",
			client:   &model.RTTData{Samples: []float64{262.2}},
			tcpRTT:   "321700",
			minMS:    313.2,
			meta:     cellularMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "mobile_low_mtu_without_delta_is_clean",
			client:   &model.RTTData{Samples: []float64{198.4}},
			tcpRTT:   "197800",
			minMS:    197.8,
			meta:     cellularMeta,
			intel:    mobileIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "mobile_low_mtu_with_proxy_delta_tags_relay_only",
			client:   &model.RTTData{Samples: []float64{246.8}},
			tcpRTT:   "98500",
			minMS:    98.5,
			meta:     cellularMeta,
			intel:    mobileIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedProxyRelay},
		},
		{
			name:     "suspected_proxy_relay",
			client:   &model.RTTData{Samples: []float64{199.3}},
			tcpRTT:   "98700",
			minMS:    98.7,
			meta:     ethMeta,
			intel:    hostingIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedProxyRelay},
		},
		{
			name:     "high_rtt_ratio_guards_minor_delta",
			client:   &model.RTTData{Samples: []float64{235.0}},
			tcpRTT:   "200000",
			minMS:    200.0,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
		{
			name:     "isp_1492_mtu_with_proxy_relay_tags_relay_only",
			client:   &model.RTTData{Samples: []float64{128.4}},
			tcpRTT:   "41200",
			minMS:    41.2,
			meta:     pppoeMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedProxyRelay},
		},
		{
			name:     "dual_isp_low_mtu_and_proxy_relay_upgrades_to_tunneling",
			client:   &model.RTTData{Samples: []float64{246.8}},
			tcpRTT:   "98500",
			minMS:    98.5,
			meta:     wgMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedTunneling, model.ConnCharSuspectedProxyRelay},
		},
		{
			name:     "inconclusive_missing_mtu",
			client:   &model.RTTData{Samples: []float64{156.2}},
			tcpRTT:   "154700",
			minMS:    154.7,
			meta:     nil,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharInconclusive},
		},
		{
			name:     "inconclusive_missing_delta",
			client:   nil,
			tcpRTT:   "154700",
			minMS:    0,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharInconclusive},
		},
		{
			name:     "partial_missing_delta_with_hosting_tunnel_mtu_tags_tunneling",
			client:   nil,
			tcpRTT:   "197800",
			minMS:    0,
			meta:     wgMeta,
			intel:    hostingIntel,
			wantTags: []model.ConnectionCharacteristic{model.ConnCharSuspectedTunneling},
		},
		{
			name:     "unavailable",
			client:   nil,
			tcpRTT:   "",
			minMS:    0,
			meta:     nil,
			intel:    ispIntel,
			wantTags: nil,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out := DeriveRTTWithMeta(tc.client, tc.tcpRTT, "", tc.minMS, tc.meta, tc.intel, laCoords)
			if !sameStringSet(out.Characteristics, tc.wantTags) {
				t.Fatalf("Characteristics = %v, want %v (out=%+v)", out.Characteristics, tc.wantTags, out)
			}
		})
	}

	// Strict connection hint caps grade at S (never downgrades to B/C/D).
	a := testutil.CleanAnalysis()
	a.RTT = DeriveRTTWithMeta(
		&model.RTTData{Samples: []float64{246.8}},
		"98500", "", 98.5, wgMeta, &model.IPIntel{}, laCoords,
	)
	g, _ := scoring.GradeForScenario(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"}, scoring.ScenarioStrict)
	if g != scoring.GradeS {
		t.Fatalf("strict grade with conn hint = %q, want %q", g, scoring.GradeS)
	}
}

func TestDeriveRTT_AnycastExemptFromGeoViolation(t *testing.T) {
	serverCoords := ServerCoords{Lat: 22.3193, Lon: 114.1694} // HK
	for _, tc := range []struct {
		name  string
		intel *model.IPIntel
	}{
		{
			name: "warp_anycast",
			intel: &model.IPIntel{
				Country: "FR", Latitude: 48.8566, Longitude: 2.3522,
				IsHosting: true, IsWARP: true,
			},
		},
		{
			name: "cdn_anycast",
			intel: &model.IPIntel{
				Country: "DE", Latitude: 50.1109, Longitude: 8.6821,
				IsHosting: true, IsCDN: true,
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := DeriveRTT(nil, "54000", "", tc.intel, serverCoords)
			if out.GeoViolation != nil || out.GeoDistanceKM != nil || out.GeoMinMS != nil {
				t.Fatalf("Anycast exit must skip geo violation check, got %+v", out)
			}
		})
	}
}

func TestDeriveRTT_GreaterChinaHKMOTWCoords(t *testing.T) {
	for _, tc := range []struct {
		name  string
		intel *model.IPIntel
	}{
		{"hk_zero_coords", &model.IPIntel{Country: "HK", Region: "香港特别行政区"}},
		{"mo_empty_region", &model.IPIntel{Country: "MO"}},
		{"tw_english_region", &model.IPIntel{Country: "TW", Region: "Taiwan"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := DeriveRTT(nil, "50000", "", tc.intel, laCoords)
			if out.GeoSource != "cn_province_centroid" || out.GeoViolation == nil || !*out.GeoViolation {
				t.Fatalf("got GeoSource=%q GeoViolation=%v, want cn_province_centroid + true", out.GeoSource, out.GeoViolation)
			}
		})
	}
}
