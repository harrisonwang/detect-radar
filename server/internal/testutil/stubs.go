package testutil

import (
	"context"
	"sync"
	"sync/atomic"
	"time"

	"detect-radar/internal/model"
	"detect-radar/internal/netcatalog"
)

func InitDefaultCatalog() {
	cat, err := netcatalog.NewNetworkCatalogFromSeedFile("")
	if err == nil && cat != nil {
		netcatalog.SetDefaultCatalog(cat)
	}
}

type FakeIntelCache struct {
	mu       sync.Mutex
	basic    map[string]*model.IPIntel
	deep     map[string]*model.IPIntel
	counters map[string]int64
}

func NewFakeIntelCache() *FakeIntelCache {
	return &FakeIntelCache{
		basic:    make(map[string]*model.IPIntel),
		deep:     make(map[string]*model.IPIntel),
		counters: make(map[string]int64),
	}
}

func (c *FakeIntelCache) GetBasic(_ context.Context, ip string) (*model.IPIntel, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.basic[ip].Clone(), nil
}

func (c *FakeIntelCache) GetDeep(_ context.Context, ip string) (*model.IPIntel, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.deep[ip].Clone(), nil
}

func (c *FakeIntelCache) SetBasic(_ context.Context, ip string, intel *model.IPIntel) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.basic[ip] = intel.Clone()
	return nil
}

func (c *FakeIntelCache) SetDeep(_ context.Context, ip string, intel *model.IPIntel) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.deep[ip] = intel.Clone()
	return nil
}

func (c *FakeIntelCache) IncrDailyCounter(_ context.Context, name, day string, _ time.Duration) (int64, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	k := name + ":" + day
	c.counters[k]++
	return c.counters[k], nil
}

type FakeAdapter struct {
	NameVal string
	TierVal string
	Intel   model.IPIntel
	Err     error
	Called  bool
	Calls   atomic.Int32
	Delay   time.Duration
}

func (f *FakeAdapter) Name() string { return f.NameVal }
func (f *FakeAdapter) Tier() string { return f.TierVal }
func (f *FakeAdapter) Lookup(ctx context.Context, ip string) (*model.IPIntel, error) {
	if f.Delay > 0 {
		select {
		case <-time.After(f.Delay):
		case <-ctx.Done():
			f.Called = true
			f.Calls.Add(1)
			return nil, ctx.Err()
		}
	}
	f.Called = true
	f.Calls.Add(1)
	if f.Err != nil {
		return nil, f.Err
	}
	intel := f.Intel
	if intel.IP == "" {
		intel.IP = ip
	}
	return &intel, nil
}

func CleanAnalysis() model.ScanAnalysis {
	return model.ScanAnalysis{
		Identity: model.IdentityAnalysis{
			IPType:           "residential",
			Verdict:          "residential_pass",
			IPTypeConfidence: 95,
		},
		Consistency: model.ConsistencyChecks{
			Timezone: model.TimezoneCheck{Browser: "Asia/Shanghai", Expected: "Asia/Shanghai", Passed: true},
			Language: model.LanguageCheck{Browser: "zh-CN", IPCountry: "CN", Passed: true},
		},
		Privacy: model.PrivacyAnalysis{
			WebRTC:        model.PrivacyWebRTC{Status: "safe", LeakedIPs: []string{}, MatchesExitIP: true},
			DNS:           model.PrivacyDNS{Status: "safe", MatchesExitIP: true},
			IPv6:          model.PrivacyIPv6{Status: "safe"},
			OverallStatus: "safe",
		},
		Fingerprint: model.FingerprintAnalysis{
			Canvas:        model.FPCanvasAnalysis{Status: "native", IsStable: true},
			Audio:         model.FPAudioAnalysis{Status: "native"},
			WebGL:         model.FPWebGLAnalysis{Status: "match", VendorMatchsUA: true},
			OverallStatus: "native",
		},
		Automation: model.AutomationAnalysis{
			AutomationTraces: []string{},
			OverallStatus:    "safe",
		},
		RTT: model.RTTAnalysis{
			Status:          "ok",
			Characteristics: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies},
		},
	}
}
