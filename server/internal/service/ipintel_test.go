package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type stubCNGeo struct {
	records map[string]*adapter.CNGeoResult
}

func (s *stubCNGeo) Lookup(ip string) (*adapter.CNGeoResult, bool) {
	if s == nil {
		return nil, false
	}
	rec, ok := s.records[ip]
	return rec, ok && rec != nil
}

func openTestServing(t *testing.T) *ServingReader {
	t.Helper()
	r, err := OpenServingReader(buildTestServingDB(t, "5"))
	if err != nil {
		t.Fatalf("OpenServingReader: %v", err)
	}
	t.Cleanup(func() { _ = r.Close() })
	return r
}

// Fast-resolved Schema 5 records NEVER invoke remote L3 APIs (even with DeepScan=true),
// preserving authoritative offline verdicts, canonical "hosting" enum, and zero API burn.
func TestLookup_Schema5ResolvedSkipsRemoteL3(t *testing.T) {
	serving := openTestServing(t)
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: "82.108.61.80", Country: "GB", City: "London", Timezone: "Europe/London", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: "82.108.61.80", UsageType: model.UsageTypeResidential, UsageTypeRaw: "residential", Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, serving, nil, nil)

	res, err := svc.Lookup(context.Background(), "82.108.61.80", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if remote.calls.Load() != 0 {
		t.Fatalf("resolved Schema 5 IP must not call remote L3, got %d calls", remote.calls.Load())
	}
	if !res.IsHosting || res.UsageType != model.UsageTypeHosting || res.EffectiveIPType() != "hosting" {
		t.Fatalf("expected canonical hosting verdict, got IsHosting=%v UsageType=%q Effective=%q", res.IsHosting, res.UsageType, res.EffectiveIPType())
	}
	if res.IPOrigin == nil || res.IPOrigin.Status != model.IPOriginLeased {
		t.Fatalf("expected origin=leased from Schema 5 RPKI flag, got %+v", res.IPOrigin)
	}
	if res.Privacy == nil || res.Privacy.IsTorExit == nil || !*res.Privacy.IsTorExit || !res.IsTor {
		t.Fatalf("expected L2 Tor exit preserved on IPIntel, got privacy=%+v isTor=%v", res.Privacy, res.IsTor)
	}
	if res.ASN != "AS197213" || res.City != "London" {
		t.Fatalf("unexpected ASN/geo: asn=%q city=%q", res.ASN, res.City)
	}
}

// Residential dual-ISP from Schema 5 resolves offline with native origin and zero L3 calls.
func TestLookup_Schema5ResidentialDualISP(t *testing.T) {
	serving := openTestServing(t)
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: "107.207.102.217", Country: "US", City: "Irvine", Timezone: "America/Los_Angeles", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: "107.207.102.217", IsHosting: true, Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, serving, nil, nil)
	res, err := svc.Lookup(context.Background(), "107.207.102.217", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if remote.calls.Load() != 0 {
		t.Fatalf("expected 0 remote calls for resolved residential, got %d", remote.calls.Load())
	}
	if res.UsageType != model.UsageTypeResidential || res.AccessType != "fixed" || res.ISPClass != ISPClassDual {
		t.Fatalf("unexpected residential record: usage=%q access=%q ispClass=%q", res.UsageType, res.AccessType, res.ISPClass)
	}
	if res.IPOrigin == nil || res.IPOrigin.Status != model.IPOriginNative {
		t.Fatalf("expected native origin, got %+v", res.IPOrigin)
	}
}

// Unresolved Schema 5 fallback record (NeedsDeepScan=true) skips L3 in LocalOnly mode,
// then upgrades cleanly via L3 on homepage scan and caches into deep cache.
func TestLookup_Schema5FallbackUpgradesViaL3AndRespectsLocalOnly(t *testing.T) {
	const ip = "185.50.11.42"
	serving := openTestServing(t)
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, Country: "GB", City: "London", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		IP: ip, Country: "GB", Source: "ip2location", Tier: "L3",
	}}
	remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
		IP: ip, Country: "GB", IsHosting: true, UsageType: model.UsageTypeHosting, UsageTypeRaw: "hosting",
		ASNType: "hosting", CompanyType: "hosting", IsProxy: true, Source: "ipapi.is", Tier: "L3", Confidence: 90,
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, serving, nil, nil)
	svc.cache = fakeCache

	// 1. LocalOnly probe populates basic cache with unknown + NeedsDeepScan, zero L3 calls.
	localRes, err := svc.Lookup(context.Background(), ip, LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if localRes.UsageType != model.UsageTypeUnknown || !localRes.NeedsDeepScan {
		t.Fatalf("expected unknown+NeedsDeepScan from LocalOnly, got usage=%q needsDeep=%v", localRes.UsageType, localRes.NeedsDeepScan)
	}
	if remote1.calls.Load() != 0 || remote2.calls.Load() != 0 {
		t.Fatalf("LocalOnly must not invoke L3, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}

	// 2. Homepage scan bypasses unresolved basic cache and upgrades via L3 primary + secondary.
	scanRes, err := svc.Lookup(context.Background(), ip, LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !scanRes.IsHosting || scanRes.UsageType != model.UsageTypeHosting || !scanRes.IsProxy || !scanRes.IsAnonymous {
		t.Fatalf("expected hosting+proxy upgrade from L3, got hosting=%v usage=%q proxy=%v", scanRes.IsHosting, scanRes.UsageType, scanRes.IsProxy)
	}
	if remote1.calls.Load() != 1 || remote2.calls.Load() != 1 {
		t.Fatalf("expected primary+secondary L3 called once each, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
	if strings.Count(scanRes.Tier, "L3") != 1 {
		t.Fatalf("expected single L3 marker in Tier, got %q", scanRes.Tier)
	}

	// 3. Subsequent LocalOnly reuses deep cache with zero extra calls.
	localCallsBefore := local.calls.Load()
	reused, err := svc.Lookup(context.Background(), ip, LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if !reused.IsHosting || local.calls.Load() != localCallsBefore || remote1.calls.Load() != 1 {
		t.Fatalf("expected deep cache reuse on LocalOnly, got hosting=%v local=%d r1=%d", reused.IsHosting, local.calls.Load(), remote1.calls.Load())
	}
}

// iCloud Private Relay in Schema 5 never triggers L3 and stays relay (never hosting/anonymous).
func TestLookup_Schema5ICloudPrivateRelay(t *testing.T) {
	const ip = "172.224.226.10"
	serving := openTestServing(t)
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, Country: "US", City: "San Jose", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: ip, IsHosting: true, IsAnonymous: true, Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, serving, nil, nil)
	res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if remote.calls.Load() != 0 {
		t.Fatalf("expected 0 remote calls for iCloud Private Relay, got %d", remote.calls.Load())
	}
	if !res.IsICloudPrivateRelay() || res.IsHosting || res.UsageTypeRaw != "relay" || res.EffectiveIPType() != "relay" {
		t.Fatalf("unexpected iCloud Private Relay result: %+v", res)
	}
}

// Cloudflare IPv6 in Schema 5 resolves ASN/Org/CDN offline and feeds DNS leak assessment cleanly.
func TestLookup_Schema5CloudflareIPv6AndDNS(t *testing.T) {
	serving := openTestServing(t)
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		Country: "US", ASN: "AS0", Source: "local", Tier: "L1",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	ipSvc := NewIPIntelService(reg, nil, serving, nil, nil)
	const cfV6 = "2400:cb00:1407:1024::6816:c29b"
	intel, err := ipSvc.Lookup(context.Background(), cfV6, LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}
	if !intel.IsHosting || intel.UsageType != model.UsageTypeHosting || !intel.IsCDN {
		t.Fatalf("expected hosting+CDN, got %+v", intel)
	}
	if intel.ASN != "AS13335" || intel.Org != "Cloudflare, Inc." {
		t.Fatalf("unexpected ASN/Org: asn=%q org=%q", intel.ASN, intel.Org)
	}

	dnsSvc := &DNSService{ipIntel: ipSvc}
	geo := dnsSvc.getGeoInfo(cfV6)
	res := dnsSvc.analyzeLeakage(&model.DNSLeakTest{
		TestID:          "0123456789abcdef0123456789abcdef",
		ExpectedCountry: "US",
		Exit:            dnsExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true}),
		DNSQueries: []model.DNSQuery{{
			IP: cfV6, Country: geo.Country, ISP: geo.ISP, ASN: geo.ASN, NetworkType: geo.NetworkType,
		}},
	})
	if res.Assessment == nil || res.Assessment.State != "clear" {
		t.Fatalf("Cloudflare IPv6 DNS assessment = %+v, want clear", res.Assessment)
	}
}

// Daily L3 quota circuit breaker degrades cleanly to offline S5 without polluting deep cache.
func TestLookup_L3DailyLimitDegradesGracefully(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "AS64500", Org: "Local ISP", Country: "US", City: "LA", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		ASN: "AS64500", Org: "Remote ISP", Country: "US", City: "San Jose",
		UsageTypeRaw: "residential", Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = fakeCache
	svc.SetL3DailyLimit(1)

	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	svc.nowFunc = func() time.Time { return now }

	r1, err := svc.Lookup(context.Background(), "1.1.1.1", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r1.UsageType != model.UsageTypeResidential || remote.calls.Load() != 1 {
		t.Fatalf("first deep scan should pass L3: usage=%q calls=%d", r1.UsageType, remote.calls.Load())
	}

	r2, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r2.UsageType != model.UsageTypeUnknown || remote.calls.Load() != 1 {
		t.Fatalf("second deep scan should degrade cleanly: usage=%q calls=%d", r2.UsageType, remote.calls.Load())
	}
	if gotDeep, _ := fakeCache.GetDeep(context.Background(), "2.2.2.2"); gotDeep != nil {
		t.Fatal("quota-degraded result must not pollute deep cache")
	}

	now = now.Add(24 * time.Hour)
	r3, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r3.UsageType != model.UsageTypeResidential || remote.calls.Load() != 2 {
		t.Fatalf("next day deep scan should recover: usage=%q calls=%d", r3.UsageType, remote.calls.Load())
	}
}

func TestLookup_SingleflightCoalescesConcurrentRequests(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", delay: 40 * time.Millisecond, intel: model.IPIntel{
		ASN: "AS13335", Org: "Cloudflare", Country: "US", City: "SF", IsHosting: true, Source: "local", Tier: "L1",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = newFakeIntelCache()

	const workers = 6
	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, err := svc.Lookup(context.Background(), "104.16.1.1", LookupOptions{LocalOnly: true})
			if err != nil {
				errs <- err
				return
			}
			if res.City != "SF" {
				errs <- context.DeadlineExceeded
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	if got := local.calls.Load(); got != 1 {
		t.Fatalf("expected 1 coalesced local lookup, got %d", got)
	}
}

func TestLookup_RemoteRateLimitCooldownAndTimeout(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "AS64500", Org: "Local ISP", Country: "US", City: "LA", Source: "local", Tier: "L1",
	}}
	r1 := &fakeAdapter{
		name: "ipapi.is",
		tier: "L3",
		err:  fmt.Errorf("ipapi.is lookup failed: %w", &adapter.HTTPStatusError{StatusCode: 429}),
	}
	r2 := &fakeAdapter{
		name: "bigdatacloud",
		tier: "L3",
		intel: model.IPIntel{
			ASN: "AS64500", Org: "Remote ISP", Country: "US",
			UsageTypeRaw: "residential", Source: "bigdatacloud", Tier: "L3",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(r1)
	reg.AddRemote(r2)

	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = fakeCache
	svc.SetL3DailyLimit(100)
	now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)
	svc.nowFunc = func() time.Time { return now }

	res1, err := svc.Lookup(context.Background(), "1.1.1.1", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res1.UsageType != model.UsageTypeResidential || r1.calls.Load() != 1 || r2.calls.Load() != 1 {
		t.Fatalf("first lookup mismatch: usage=%q r1=%d r2=%d", res1.UsageType, r1.calls.Load(), r2.calls.Load())
	}

	res2, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res2.UsageType != model.UsageTypeResidential || r1.calls.Load() != 1 || r2.calls.Load() != 2 {
		t.Fatalf("second lookup should skip cooled-down r1: r1=%d r2=%d", r1.calls.Load(), r2.calls.Load())
	}

	// Timeout fast fallback
	slow := &fakeAdapter{name: "slow", tier: "L3", delay: 400 * time.Millisecond}
	fast := &fakeAdapter{name: "fast", tier: "L3", intel: model.IPIntel{
		ASN: "AS64500", Country: "US", UsageTypeRaw: "residential", Source: "fast", Tier: "L3",
	}}
	reg2 := adapter.NewRegistry()
	reg2.SetLocal(local)
	reg2.AddRemote(slow)
	reg2.AddRemote(fast)
	svc2 := NewIPIntelService(reg2, nil, nil, nil, nil)
	svc2.remoteTimeout = 60 * time.Millisecond
	start := time.Now()
	res3, err := svc2.Lookup(context.Background(), "5.5.5.5", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res3.UsageType != model.UsageTypeResidential || time.Since(start) > 250*time.Millisecond {
		t.Fatalf("expected fast timeout fallback, usage=%q took=%v", res3.UsageType, time.Since(start))
	}
}

func TestLookup_RemoteConsecutiveFailuresNoDeepCachePoison(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "AS64500", Org: "Local ISP", Country: "US", City: "LA", Source: "local", Tier: "L1",
	}}
	r1 := &fakeAdapter{name: "ipapi.is", tier: "L3", err: errors.New("connection refused")}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(r1)

	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = fakeCache

	for i, ip := range []string{"1.1.1.1", "2.2.2.2", "3.3.3.3"} {
		if _, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true}); err != nil {
			t.Fatalf("lookup %d: %v", i, err)
		}
		if gotDeep, _ := fakeCache.GetDeep(context.Background(), ip); gotDeep != nil {
			t.Fatalf("failed L3 lookup for %s must not write deep cache", ip)
		}
	}
	if r1.calls.Load() != 3 {
		t.Fatalf("r1 calls = %d, want 3", r1.calls.Load())
	}
	if _, err := svc.Lookup(context.Background(), "4.4.4.4", LookupOptions{DeepScan: true}); err != nil {
		t.Fatal(err)
	}
	if r1.calls.Load() != 3 {
		t.Fatalf("4th lookup should skip cooled-down r1, calls = %d", r1.calls.Load())
	}
}

func TestLookup_CacheHitPopulatesExitTraitsAndHealsTimezone(t *testing.T) {
	reg := adapter.NewRegistry()
	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = fakeCache

	_ = fakeCache.SetBasic(context.Background(), "104.16.1.1", &model.IPIntel{
		IP: "104.16.1.1", ASN: "AS13335", Country: "US", IsHosting: true, UsageType: model.UsageTypeHosting,
	})
	res, err := svc.Lookup(context.Background(), "104.16.1.1", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !res.IsCDN {
		t.Fatalf("expected cache-hit lookup to populate IsCDN for AS13335, got %+v", res)
	}

	_ = fakeCache.SetBasic(context.Background(), "47.75.1.1", &model.IPIntel{
		IP: "47.75.1.1", Country: "HK", Timezone: "Asia/Tokyo", Source: "ip2region-cn",
	})
	hkRes, err := svc.Lookup(context.Background(), "47.75.1.1", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if hkRes.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("expected healed HK timezone Asia/Hong_Kong, got %q", hkRes.Timezone)
	}
}

func TestLookup_CNGeoPreservedAcrossDeepFallback(t *testing.T) {
	const ip = "203.0.113.142"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Country: "US", City: "Wrong City",
		IsHosting: true, IsProxy: true, UsageType: model.UsageTypeHosting, UsageTypeRaw: "hosting",
		Source: "ipapi.is", Tier: "L3", Confidence: 90,
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cnGeo = &stubCNGeo{records: map[string]*adapter.CNGeoResult{
		ip: {Country: "中国", Province: "香港", City: "香港", ISP: "iKuuu", ISO: "HK"},
	}}

	res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res.Country != "HK" || res.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("CN/HK geo must be preserved across L3 fallback, got country=%q tz=%q", res.Country, res.Timezone)
	}
	if !res.IsHosting || res.UsageType != model.UsageTypeHosting || !res.IsProxy {
		t.Fatalf("expected hosting+proxy from L3, got hosting=%v usage=%q proxy=%v", res.IsHosting, res.UsageType, res.IsProxy)
	}
}
