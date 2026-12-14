package service

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"detect-radar/internal/model"
)

func TestMain(m *testing.M) {
	cat, err := NewNetworkCatalogFromSeedFile("")
	if err == nil && cat != nil {
		SetDefaultCatalog(cat)
	}
	os.Exit(m.Run())
}

type fakeIntelCache struct {
	mu       sync.Mutex
	basic    map[string]*model.IPIntel
	deep     map[string]*model.IPIntel
	counters map[string]int64
}

func newFakeIntelCache() *fakeIntelCache {
	return &fakeIntelCache{
		basic:    make(map[string]*model.IPIntel),
		deep:     make(map[string]*model.IPIntel),
		counters: make(map[string]int64),
	}
}

func (c *fakeIntelCache) GetBasic(_ context.Context, ip string) (*model.IPIntel, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return cloneIntel(c.basic[ip]), nil
}

func (c *fakeIntelCache) GetDeep(_ context.Context, ip string) (*model.IPIntel, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return cloneIntel(c.deep[ip]), nil
}

func (c *fakeIntelCache) SetBasic(_ context.Context, ip string, intel *model.IPIntel) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.basic[ip] = cloneIntel(intel)
	return nil
}

func (c *fakeIntelCache) SetDeep(_ context.Context, ip string, intel *model.IPIntel) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.deep[ip] = cloneIntel(intel)
	return nil
}

func (c *fakeIntelCache) IncrDailyCounter(_ context.Context, name, day string, _ time.Duration) (int64, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	k := name + ":" + day
	c.counters[k]++
	return c.counters[k], nil
}

type fakeAdapter struct {
	name   string
	tier   string
	intel  model.IPIntel
	err    error
	called bool
	calls  atomic.Int32
	delay  time.Duration
}

func (f *fakeAdapter) Name() string { return f.name }
func (f *fakeAdapter) Tier() string { return f.tier }
func (f *fakeAdapter) Lookup(ctx context.Context, ip string) (*model.IPIntel, error) {
	if f.delay > 0 {
		select {
		case <-time.After(f.delay):
		case <-ctx.Done():
			f.called = true
			f.calls.Add(1)
			return nil, ctx.Err()
		}
	}
	f.called = true
	f.calls.Add(1)
	if f.err != nil {
		return nil, f.err
	}
	intel := f.intel
	if intel.IP == "" {
		intel.IP = ip
	}
	return &intel, nil
}

func cleanAnalysis() model.ScanAnalysis {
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
			Characteristics: []string{ConnCharNoObviousAnomalies},
		},
	}
}
