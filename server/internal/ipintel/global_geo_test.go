package ipintel

import (
	"context"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type stubGlobalGeo map[string]*adapter.GlobalGeoRecord

func (m stubGlobalGeo) Lookup(ip string) (*adapter.GlobalGeoRecord, bool) {
	rec, ok := m[ip]
	return rec, ok && rec != nil
}

type stubIPInfoLite map[string]*adapter.IPInfoLiteRecord

func (m stubIPInfoLite) Lookup(ip string) (*adapter.IPInfoLiteRecord, bool) {
	rec, ok := m[ip]
	return rec, ok && rec != nil
}

type stubCityAdapter struct {
	records map[string]*model.IPIntel
}

func (s *stubCityAdapter) Name() string { return "local" }
func (s *stubCityAdapter) Tier() string { return "L1" }
func (s *stubCityAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	if rec, ok := s.records[ip]; ok {
		return rec.Clone(), nil
	}
	return &model.IPIntel{IP: ip, Source: "local", Tier: "L1"}, nil
}

func TestOverseasGeo_GeofeedOverridesStaleCityMMDB(t *testing.T) {
	reg := adapter.NewRegistry()
	reg.SetLocal(&stubCityAdapter{records: map[string]*model.IPIntel{
		"64.176.152.6": {
			IP:          "64.176.152.6",
			Country:     "US",
			CountryName: "美国",
			Region:      "佛罗里达",
			City:        "West Palm Beach",
			Postal:      "33401",
			Timezone:    "America/New_York",
			Latitude:    26.71574,
			Longitude:   -80.05337,
			GeoZH:       &model.LocalizedGeo{CountryName: "美国", Region: "佛罗里达", City: "West Palm Beach"},
			GeoEN:       &model.LocalizedGeo{CountryName: "United States", Region: "Florida", City: "West Palm Beach"},
		},
	}})

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetGlobalGeo(stubGlobalGeo{
		"64.176.152.6": {
			Country:    "JP",
			RegionCode: "JP-27",
			Region:     "Osaka",
			City:       "Osaka",
			Postal:     "540-0001",
			Source:     "vultr",
		},
	})

	raw := svc.LookupOfflineGeo(context.Background(), "64.176.152.6")
	if raw == nil {
		t.Fatal("expected non-nil LookupOfflineGeo")
	}
	zh := ProjectIPIntel(raw, "zh")
	if zh.Country != "JP" || zh.CountryName != "日本" || zh.City != "Osaka" || zh.Postal != "540-0001" {
		t.Fatalf("zh geo = %s/%s/%s/%s, want JP/日本/Osaka/540-0001", zh.Country, zh.CountryName, zh.City, zh.Postal)
	}
	if zh.Timezone != "Asia/Tokyo" {
		t.Fatalf("timezone = %q, want Asia/Tokyo", zh.Timezone)
	}
	if zh.Latitude != 0 || zh.Longitude != 0 {
		t.Fatalf("stale US coords must be cleared, got (%v, %v)", zh.Latitude, zh.Longitude)
	}

	en := ProjectIPIntel(raw, "en")
	if en.CountryName != "Japan" || en.Region != "Osaka" || en.City != "Osaka" {
		t.Fatalf("en geo = %s/%s/%s, want Japan/Osaka/Osaka", en.CountryName, en.Region, en.City)
	}
}

func TestOverseasGeo_IPInfoLiteArbitratesCountryAndClearsStaleCity(t *testing.T) {
	reg := adapter.NewRegistry()
	reg.SetLocal(&stubCityAdapter{records: map[string]*model.IPIntel{
		"64.176.152.6": {
			IP:          "64.176.152.6",
			Country:     "US",
			CountryName: "美国",
			Region:      "佛罗里达",
			City:        "West Palm Beach",
			Postal:      "33401",
			Timezone:    "America/New_York",
			Latitude:    26.71574,
			Longitude:   -80.05337,
			GeoZH:       &model.LocalizedGeo{CountryName: "美国", Region: "佛罗里达", City: "West Palm Beach"},
			GeoEN:       &model.LocalizedGeo{CountryName: "United States", Region: "Florida", City: "West Palm Beach"},
		},
		"23.161.196.76": {
			IP:          "23.161.196.76",
			Country:     "DE",
			CountryName: "德国",
			Region:      "Hesse",
			City:        "Frankfurt",
			Timezone:    "Europe/Berlin",
			GeoZH:       &model.LocalizedGeo{CountryName: "德国", Region: "Hesse", City: "Frankfurt"},
			GeoEN:       &model.LocalizedGeo{CountryName: "Germany", Region: "Hesse", City: "Frankfurt"},
		},
		"85.234.83.24": {
			IP:          "85.234.83.24",
			Country:     "JP",
			CountryName: "日本",
			Region:      "Tokyo",
			City:        "Tokyo",
			Timezone:    "Asia/Tokyo",
			Latitude:    35.6895,
			Longitude:   139.6917,
		},
	}})

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetIPInfoLite(stubIPInfoLite{
		"64.176.152.6":  {CountryCode: "JP", Country: "Japan"},
		"23.161.196.76": {CountryCode: "US", Country: "United States"},
		"85.234.83.24":  {CountryCode: "JP", Country: "Japan"},
	})

	// 1. Single-TZ country conflict (DB11=US -> IPInfo=JP): clears wrong Florida/West Palm Beach, sets Asia/Tokyo.
	jp := ProjectIPIntel(svc.LookupOfflineGeo(context.Background(), "64.176.152.6"), "zh")
	if jp.Country != "JP" || jp.CountryName != "日本" || jp.Region != "" || jp.City != "" || jp.Timezone != "Asia/Tokyo" {
		t.Fatalf("JP arbitration = %+v", jp)
	}

	// 2. Multi-TZ country conflict (DB11=DE -> IPInfo=US): clears wrong Frankfurt AND Europe/Berlin.
	us := ProjectIPIntel(svc.LookupOfflineGeo(context.Background(), "23.161.196.76"), "en")
	if us.Country != "US" || us.CountryName != "United States" || us.Region != "" || us.City != "" || us.Timezone != "" {
		t.Fatalf("US arbitration = %+v", us)
	}

	// 3. Country agrees (JP == JP): keeps city, region, timezone, and coords intact.
	same := svc.LookupOfflineGeo(context.Background(), "85.234.83.24")
	if same.Country != "JP" || same.City != "Tokyo" || same.Latitude != 35.6895 {
		t.Fatalf("same-country lookup modified unexpectedly: %+v", same)
	}
}

func TestOverseasGeo_NeverOverridesMainlandCN(t *testing.T) {
	reg := adapter.NewRegistry()
	reg.SetLocal(&stubCityAdapter{records: map[string]*model.IPIntel{
		"114.114.114.114": {
			IP:          "114.114.114.114",
			Country:     "CN",
			CountryName: "中国",
			Region:      "江苏省",
			City:        "南京市",
			Timezone:    "Asia/Shanghai",
		},
	}})

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetIPInfoLite(stubIPInfoLite{
		"114.114.114.114": {CountryCode: "US", Country: "United States"},
	})

	cn := svc.LookupOfflineGeo(context.Background(), "114.114.114.114")
	if cn.Country != "CN" || cn.Region != "江苏省" || cn.City != "南京市" {
		t.Fatalf("mainland CN must never be overwritten by overseas arbiter, got %+v", cn)
	}
}
