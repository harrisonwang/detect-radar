package service

import (
	"context"
	"sync/atomic"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type stubSplitLocalAdapter struct {
	records map[string]*model.IPIntel
	calls   atomic.Int32
}

func (s *stubSplitLocalAdapter) Name() string { return "local" }
func (s *stubSplitLocalAdapter) Tier() string { return "L1" }
func (s *stubSplitLocalAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	s.calls.Add(1)
	if rec, ok := s.records[ip]; ok {
		cp := *rec
		return &cp, nil
	}
	return &model.IPIntel{IP: ip}, nil
}

type stubSplitRemoteAdapter struct {
	calls atomic.Int32
}

func (s *stubSplitRemoteAdapter) Name() string { return "remote-probe" }
func (s *stubSplitRemoteAdapter) Tier() string { return "L3" }
func (s *stubSplitRemoteAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	s.calls.Add(1)
	return &model.IPIntel{IP: ip, Country: "US"}, nil
}

func TestLookupSplitExits_OfflineOnlyAndLocalized(t *testing.T) {
	local := &stubSplitLocalAdapter{
		records: map[string]*model.IPIntel{
			"222.247.54.19": {
				IP:          "222.247.54.19",
				Country:     "CN",
				CountryName: "中国",
				Region:      "湖南省",
				City:        "长沙市",
				ASN:         "4134",
				ISP:         "中国电信",
				Org:         "Chinanet",
				GeoZH:       &model.LocalizedGeo{CountryName: "中国", Region: "湖南", City: "长沙", ISP: "中国电信"},
				GeoEN:       &model.LocalizedGeo{CountryName: "China", Region: "Hunan", City: "Changsha", ISP: "China Telecom"},
			},
			"69.63.208.30": {
				IP:          "69.63.208.30",
				Country:     "US",
				CountryName: "美国",
				City:        "Los Angeles",
				ASN:         "AS906",
				ISP:         "DMIT",
				Org:         "DMIT Cloud Services",
				GeoZH:       &model.LocalizedGeo{CountryName: "美国", City: "洛杉矶"},
				GeoEN:       &model.LocalizedGeo{CountryName: "United States", City: "Los Angeles"},
			},
		},
	}
	remote := &stubSplitRemoteAdapter{}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)

	zh := LookupSplitExits(context.Background(), svc, []string{
		"127.0.0.1",
		"192.168.1.1",
		"not-an-ip",
		"222.247.54.19",
		"222.247.54.19",
		"69.63.208.30",
	}, "zh")

	if remote.calls.Load() != 0 {
		t.Fatalf("remote adapter must never be called, got %d", remote.calls.Load())
	}
	if len(zh.Exits) != 2 {
		t.Fatalf("expected 2 public exits, got %d: %+v", len(zh.Exits), zh.Exits)
	}
	ct := zh.Exits["222.247.54.19"]
	if ct.Country != "CN" || ct.City != "长沙" || ct.ASN != "AS4134" || ct.ISP != "中国电信" {
		t.Fatalf("unexpected zh CN exit: %+v", ct)
	}

	en := LookupSplitExits(context.Background(), svc, []string{"222.247.54.19", "69.63.208.30"}, "en")
	ctEN := en.Exits["222.247.54.19"]
	if ctEN.Country != "CN" || ctEN.City != "Changsha" || ctEN.ISP != "China Telecom" {
		t.Fatalf("unexpected en CN exit: %+v", ctEN)
	}
	usEN := en.Exits["69.63.208.30"]
	if usEN.Country != "US" || usEN.City != "Los Angeles" || usEN.ASN != "AS906" {
		t.Fatalf("unexpected en US exit: %+v", usEN)
	}
}
