package service

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
	"detect-radar/internal/repository"
)

// 本地库过期场景（DMIT 案例）：即使已确认是机房，也必须自动深扫，
// 用 L3 修正过期的 geo/org，且响应中的 ASN 采用 Cymru 校准值。
func TestLookup_StaleASNForcesDeepScan(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: "191.222.212.226", ASN: "AS8167", Org: "V tal",
		Country: "BR", City: "Rio de Janeiro", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: "191.222.212.226", ASN: "AS906", Org: "DMIT Cloud Services",
		Country: "JP", City: "Tokyo", IsHosting: true, Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	det, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 906, Name: "DMIT Cloud Services (US)", NormalizedName: "dmit cloud services us", Confidence: 100},
		},
		ASNRecord{ASNumber: 8167, ASOrg: "V tal"},
		[]CymruASNInfo{{ASN: 906, CIDR: "191.222.212.0/22"}},
		nil,
	)

	svc := NewIPIntelService(reg, nil, det, nil, nil)
	intel, err := svc.Lookup(context.Background(), "191.222.212.226", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}

	if !remote.called {
		t.Fatal("remote adapter not called: stale ASN must force deep scan even when hosting confirmed")
	}
	if intel.City != "Tokyo" || intel.Country != "JP" {
		t.Errorf("geo = %s/%s, want Tokyo/JP (corrected by L3)", intel.City, intel.Country)
	}
	if intel.ASN != "AS906" {
		t.Errorf("ASN = %q, want AS906", intel.ASN)
	}
	if !intel.IsHosting || intel.UsageType != "hosting" {
		t.Errorf("IsHosting = %v, UsageType = %q, want hosting", intel.IsHosting, intel.UsageType)
	}
	// HostingDetector（L2：CIDR/ASN黑名单/Cymru/rDNS）在深扫前已跑过一遍并确认了 hosting，
	// 之后 stale ASN 仍强制触发 L3 修正 geo/org，故三层都参与了这次查询。
	if intel.Tier != "L1+L2+L3" {
		t.Errorf("Tier = %q, want L1+L2+L3", intel.Tier)
	}
}

// 本地库未过期且已确认机房：保持省配额路径，不触发深扫。
func TestLookup_CurrentHostingSkipsDeepScan(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: "104.238.128.1", ASN: "AS20473", Org: "The Constant Company, LLC",
		Country: "US", City: "Matawan", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: "104.238.128.1", IsHosting: true, Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	det, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 20473, Name: "Vultr", NormalizedName: "vultr", Confidence: 100},
		},
		ASNRecord{ASNumber: 20473, ASOrg: "The Constant Company, LLC"},
		[]CymruASNInfo{{ASN: 20473, CIDR: "104.238.128.0/18"}},
		nil,
	)

	svc := NewIPIntelService(reg, nil, det, nil, nil)
	intel, err := svc.Lookup(context.Background(), "104.238.128.1", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}

	if remote.called {
		t.Error("remote adapter called: confirmed hosting with current ASN should not deep scan")
	}
	if !intel.IsHosting || intel.ASN != "AS20473" {
		t.Errorf("IsHosting = %v, ASN = %q, want hosting via AS20473", intel.IsHosting, intel.ASN)
	}
}

// applyHostingResult 回填逻辑：过期时采信校准后的 ASN/Org 并强制标记深扫。
func TestApplyHostingResult(t *testing.T) {
	t.Run("stale hosting", func(t *testing.T) {
		intel := &model.IPIntel{ASN: "AS8167", Org: "V tal"}
		stale := applyHostingResult(intel, &HostingResult{
			ASNStale: true, ASNStr: "AS906", Org: "DMIT Cloud Services (US)",
			IsHosting: true, Confidence: 100, Method: "asn_match_cymru",
		})
		if !stale {
			t.Error("returned stale = false, want true")
		}
		if intel.ASN != "AS906" || intel.Org != "DMIT Cloud Services (US)" {
			t.Errorf("ASN/Org = %q/%q, want corrected values", intel.ASN, intel.Org)
		}
		if !intel.NeedsDeepScan {
			t.Error("NeedsDeepScan = false, want true (geo needs L3 correction)")
		}
		if !intel.IsHosting {
			t.Error("IsHosting = false, want true")
		}
	})

	t.Run("residential keeps local asn", func(t *testing.T) {
		intel := &model.IPIntel{ASN: "AS4837", Org: "China Unicom"}
		stale := applyHostingResult(intel, &HostingResult{
			IsResidential: true, Confidence: 90, Method: "rdns_residential", RDNS: "x.dyn.example.net",
		})
		if stale {
			t.Error("returned stale = true, want false")
		}
		if intel.ASN != "AS4837" || intel.UsageTypeRaw != "residential" || intel.IsHosting {
			t.Errorf("got ASN=%q UsageTypeRaw=%q IsHosting=%v, want untouched residential",
				intel.ASN, intel.UsageTypeRaw, intel.IsHosting)
		}
	})
}

// LocalOnly 模式（GET /api/v1/ip 默认路径）：即使遇到 stale ASN 或 unknown 灰区，
// 也严禁触发自动深扫或第二远程 API 确认，确保零 L3 额度消耗。
func TestLookup_LocalOnlySkipsRemoteEvenWhenStaleOrUnknown(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: "191.222.212.226", ASN: "AS8167", Org: "V tal",
		Country: "BR", City: "Rio de Janeiro", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		Country: "JP", City: "Tokyo", IsHosting: true, Source: "ipapiis", Tier: "L3",
	}}
	remote2 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		Country: "JP", City: "Tokyo", IsHosting: true, Source: "ip2location", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, _ := newTestDetector(t, nil,
		ASNRecord{ASNumber: 8167, ASOrg: "V tal"},
		[]CymruASNInfo{{ASN: 906, CIDR: "191.222.212.0/22"}},
		nil,
	)

	svc := NewIPIntelService(reg, nil, det, nil, nil)
	intel, err := svc.Lookup(context.Background(), "191.222.212.226", LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if remote1.calls.Load() != 0 || remote2.calls.Load() != 0 {
		t.Fatalf("remote called in LocalOnly mode: r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
	if intel.Tier != "L1+L2" {
		t.Errorf("Tier = %q, want L1+L2", intel.Tier)
	}
	if intel.UsageType != "unknown" {
		t.Errorf("UsageType = %q, want unknown", intel.UsageType)
	}
}

// LocalOnly 查询应优先复用首页深扫写入的 deep 缓存，零额外成本且保证同 IP 结论一致。
func TestLookup_LocalOnlyReusesDeepCache(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "AS8167", Org: "V tal", Country: "BR", City: "Rio", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		ASN: "AS906", Org: "DMIT Cloud Services", Country: "JP", City: "Tokyo",
		IsHosting: true, Source: "ipapiis", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = newFakeIntelCache()

	// 1. 首页深扫写入 deep 缓存
	deepRes, err := svc.Lookup(context.Background(), "191.222.212.226", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if deepRes.City != "Tokyo" || remote.calls.Load() != 1 {
		t.Fatalf("deep scan failed: city=%q remoteCalls=%d", deepRes.City, remote.calls.Load())
	}

	// 2. 随后专项页 / curl 调用默认 LocalOnly：命中 deep 缓存，不重复查本地或远程
	localCallsBefore := local.calls.Load()
	basicRes, err := svc.Lookup(context.Background(), "191.222.212.226", LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	if basicRes.City != "Tokyo" || basicRes.Tier != "L1+L3" {
		t.Errorf("got city=%q tier=%q, want cached deep Tokyo / L1+L3", basicRes.City, basicRes.Tier)
	}
	if local.calls.Load() != localCallsBefore || remote.calls.Load() != 1 {
		t.Errorf("cache miss on LocalOnly: local=%d remote=%d", local.calls.Load(), remote.calls.Load())
	}
}

// 每日全局 L3 熔断：超限后优雅降级返回 L1+L2，不报错且不污染 deep 缓存；跨 UTC 日后恢复。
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

	// 第 1 次深扫放行
	r1, err := svc.Lookup(context.Background(), "1.1.1.1", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r1.City != "San Jose" || remote.calls.Load() != 1 {
		t.Fatalf("first deep scan should pass L3: city=%q calls=%d", r1.City, remote.calls.Load())
	}

	// 第 2 次不同 IP 深扫触发熔断 → 降级 L1，不报错，且不写入 deep 缓存
	r2, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r2.City != "LA" || r2.Tier != "L1" || remote.calls.Load() != 1 {
		t.Fatalf("second deep scan should degrade to L1: city=%q tier=%q calls=%d", r2.City, r2.Tier, remote.calls.Load())
	}
	if gotDeep, _ := fakeCache.GetDeep(context.Background(), "2.2.2.2"); gotDeep != nil {
		t.Fatal("quota-degraded result must not pollute deep cache")
	}

	// 次日 UTC 额度重置后，同一 IP 可正常深扫
	now = now.Add(24 * time.Hour)
	r3, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if r3.City != "San Jose" || remote.calls.Load() != 2 {
		t.Fatalf("next day deep scan should succeed: city=%q calls=%d", r3.City, remote.calls.Load())
	}
}

// 并发请求同一冷缓存 IP 时合并为一次底层查询。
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

func TestLookup_CloudflareIPv6CloudRangeFallback(t *testing.T) {
	det, db := newTestDetector(t, nil, ASNRecord{}, nil, nil)
	start := net.ParseIP("2400:cb00::").To16()
	end := net.ParseIP("2400:cb00:ffff:ffff:ffff:ffff:ffff:ffff").To16()
	if _, err := db.Exec(
		`INSERT INTO cloud_ip_ranges (provider, cidr, ip_start, ip_end, region, service, ip_version) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		"cloudflare", "2400:cb00::/32", []byte(start), []byte(end), "", "", 6,
	); err != nil {
		t.Fatalf("insert cloud_ip_ranges: %v", err)
	}

	local := &fakeAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country: "US",
			ASN:     "AS0",
			Org:     "",
			Source:  "local",
			Tier:    "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	ipSvc := NewIPIntelService(reg, nil, det, nil, nil)
	const cfV6 = "2400:cb00:1407:1024::6816:c29b"
	intel, err := ipSvc.Lookup(context.Background(), cfV6, LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}
	if !intel.IsHosting || intel.UsageType != "hosting" {
		t.Fatalf("expected hosting, got %+v", intel)
	}
	if intel.ASN != "AS13335" || intel.ISP != "Cloudflare" || intel.Org != "Cloudflare" {
		t.Fatalf("cloud_ip_ranges fallback mismatch: asn=%q isp=%q org=%q", intel.ASN, intel.ISP, intel.Org)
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
	if len(res.DNSServers) != 1 || res.DNSServers[0].ISP != "Cloudflare" || res.DNSServers[0].NetworkType != "public" {
		t.Fatalf("Cloudflare IPv6 resolver = %+v, want Cloudflare/public", res.DNSServers)
	}

	start2 := net.ParseIP("2606:4700::").To16()
	end2 := net.ParseIP("2606:4700:ffff:ffff:ffff:ffff:ffff:ffff").To16()
	if _, err := db.Exec(
		`INSERT INTO cloud_ip_ranges (provider, cidr, ip_start, ip_end, region, service, ip_version) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		"hosting", "2606:4700::/32", []byte(start2), []byte(end2), "US", "AS13335 CLOUDFLARENET", 6,
	); err != nil {
		t.Fatalf("insert hosting fallback range: %v", err)
	}
	intel2, err := ipSvc.Lookup(context.Background(), "2606:4700::1111", LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatalf("Lookup hosting fallback: %v", err)
	}
	if intel2.ASN != "AS13335" || intel2.Org != "CLOUDFLARENET" || intel2.ISP != "CLOUDFLARENET" {
		t.Fatalf("hosting service ASN fallback mismatch: asn=%q org=%q isp=%q", intel2.ASN, intel2.Org, intel2.ISP)
	}
}

func TestLookup_RemoteRateLimitCooldownSkipsFailingSource(t *testing.T) {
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
			ASN: "AS64500", Org: "Remote ISP", Country: "US", City: "Seattle",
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
	if res1.City != "Seattle" || r1.calls.Load() != 1 || r2.calls.Load() != 1 {
		t.Fatalf("first lookup mismatch: city=%q r1=%d r2=%d", res1.City, r1.calls.Load(), r2.calls.Load())
	}

	// 第二次请求不同 IP：ipapi.is 处于 10 分钟冷却，不应被调用也不应扣配额
	res2, err := svc.Lookup(context.Background(), "2.2.2.2", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res2.City != "Seattle" || r1.calls.Load() != 1 || r2.calls.Load() != 2 {
		t.Fatalf("second lookup should skip cooled-down r1: city=%q r1=%d r2=%d", res2.City, r1.calls.Load(), r2.calls.Load())
	}
	if gotQuota := fakeCache.counters["l3:daily:2026-11-30"]; gotQuota != 3 {
		t.Fatalf("l3 quota consumed = %d, want 3 (2 on first + 1 on second)", gotQuota)
	}

	// 冷却结束后重新尝试 ipapi.is
	r1.err = nil
	r1.intel = model.IPIntel{ASN: "AS64500", Country: "US", City: "Austin", UsageTypeRaw: "residential", Source: "ipapi.is", Tier: "L3"}
	now = now.Add(remoteRateLimitCooldown + time.Second)
	res3, err := svc.Lookup(context.Background(), "3.3.3.3", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res3.City != "Austin" || r1.calls.Load() != 2 {
		t.Fatalf("after cooldown r1 should recover: city=%q r1=%d", res3.City, r1.calls.Load())
	}
}

func TestLookup_RemoteConsecutiveFailuresCooldownAndNoDeepCachePoison(t *testing.T) {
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
	now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)
	svc.nowFunc = func() time.Time { return now }

	for i, ip := range []string{"1.1.1.1", "2.2.2.2", "3.3.3.3"} {
		res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
		if err != nil {
			t.Fatalf("lookup %d: %v", i, err)
		}
		if res.City != "LA" {
			t.Fatalf("lookup %d city = %q, want LA", i, res.City)
		}
		if gotDeep, _ := fakeCache.GetDeep(context.Background(), ip); gotDeep != nil {
			t.Fatalf("failed L3 lookup for %s must not write deep cache", ip)
		}
		if gotBasic, _ := fakeCache.GetBasic(context.Background(), ip); gotBasic == nil {
			t.Fatalf("failed L3 lookup for %s should still populate basic cache", ip)
		}
	}
	if r1.calls.Load() != 3 {
		t.Fatalf("r1 calls = %d, want 3", r1.calls.Load())
	}

	// 第 4 次应跳过冷却中的 r1
	if _, err := svc.Lookup(context.Background(), "4.4.4.4", LookupOptions{DeepScan: true}); err != nil {
		t.Fatal(err)
	}
	if r1.calls.Load() != 3 {
		t.Fatalf("4th lookup should skip cooled-down r1, calls = %d", r1.calls.Load())
	}
}

func TestLookup_RemoteTimeoutFallsBackFast(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "AS64500", Country: "US", City: "LA", Source: "local", Tier: "L1",
	}}
	slow := &fakeAdapter{name: "slow", tier: "L3", delay: 500 * time.Millisecond}
	fast := &fakeAdapter{name: "fast", tier: "L3", intel: model.IPIntel{
		ASN: "AS64500", Country: "US", City: "Denver", UsageTypeRaw: "residential", Source: "fast", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(slow)
	reg.AddRemote(fast)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.remoteTimeout = 60 * time.Millisecond

	start := time.Now()
	res, err := svc.Lookup(context.Background(), "5.5.5.5", LookupOptions{DeepScan: true})
	elapsed := time.Since(start)
	if err != nil {
		t.Fatal(err)
	}
	if res.City != "Denver" {
		t.Fatalf("City = %q, want Denver", res.City)
	}
	if elapsed > 250*time.Millisecond {
		t.Fatalf("expected fast timeout fallback, took %v", elapsed)
	}
}

func TestLookup_AutoDeepScanPopulatesDeepCacheAndNormalizesASN(t *testing.T) {
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		ASN: "16509", Org: "Unknown Org", Country: "US", City: "LA", Source: "local", Tier: "L1",
	}}
	remote := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		ASN: "16509", Org: "Amazon.com, Inc.", Country: "US", City: "Seattle",
		IsHosting: true, UsageTypeRaw: "hosting", Source: "ip2location", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 16509, ASOrg: "Unknown Org"}, nil, nil)
	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, det, nil, nil)
	svc.cache = fakeCache

	res, err := svc.Lookup(context.Background(), "54.1.2.3", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if remote.calls.Load() != 1 {
		t.Fatalf("expected auto deep scan to call remote once, got %d", remote.calls.Load())
	}
	if res.ASN != "AS16509" {
		t.Fatalf("ASN = %q, want AS16509", res.ASN)
	}
	if gotDeep, _ := fakeCache.GetDeep(context.Background(), "54.1.2.3"); gotDeep == nil || gotDeep.ASN != "AS16509" {
		t.Fatalf("auto deep scan result not stored in deep cache: %+v", gotDeep)
	}
}

func TestLookup_ICloudPrivateRelaySkipsL3ConfirmationAndKeepsRelay(t *testing.T) {
	const ip = "172.224.226.10"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS13335", Org: "Cloudflare", Country: "US", City: "San Jose", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ipapiis", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS13335", Org: "Cloudflare", Country: "US",
		IsHosting: true, IsRelay: true, IsAnonymous: true, UsageTypeRaw: "hosting", Source: "ipapiis", Tier: "L3",
	}}
	remote2 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS13335", Org: "Cloudflare", Country: "US",
		IsHosting: true, UsageTypeRaw: "hosting", Source: "ip2location", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, db := newTestDetector(t, nil, ASNRecord{ASNumber: 13335, ASOrg: "Cloudflare"}, nil, nil)
	_, err := db.Exec(`INSERT INTO cloud_ip_ranges (provider, cidr, ip_start, ip_end, region, service, ip_version) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		"icloud_private_relay", "172.224.226.0/24",
		net.ParseIP("172.224.226.0").To4(), net.ParseIP("172.224.226.255").To4(),
		"", "privacy_relay", 4,
	)
	if err != nil {
		t.Fatalf("insert icloud range: %v", err)
	}

	svc := NewIPIntelService(reg, nil, det, nil, nil)

	// Default scan: 0 remote calls, not overwritten to hosting
	res, err := svc.Lookup(context.Background(), ip, LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if remote1.calls.Load() != 0 || remote2.calls.Load() != 0 {
		t.Fatalf("expected 0 remote calls for local iCloud Private Relay, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
	if !res.IsICloudPrivateRelay() || res.IsHosting || res.UsageTypeRaw != "relay" || res.EffectiveIPType() != "relay" {
		t.Fatalf("unexpected iCloud Private Relay result: %+v", res)
	}

	// Deep scan: calls only 1st remote, skips 2nd unknown-confirmation remote, never clobbers back to hosting
	deepRes, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if remote1.calls.Load() != 1 || remote2.calls.Load() != 0 {
		t.Fatalf("expected deep scan to call r1 once and skip r2, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
	if !deepRes.IsICloudPrivateRelay() || deepRes.IsHosting || deepRes.UsageTypeRaw != "relay" || deepRes.IsAnonymous {
		t.Fatalf("deep scan clobbered iCloud Private Relay fields: %+v", deepRes)
	}
}

func TestLookup_CacheHitPopulatesExitTraits(t *testing.T) {
	reg := adapter.NewRegistry()
	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cache = fakeCache

	// Pre-populate cache with a legacy Cloudflare hosting record lacking IsCDN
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
	cached, _ := fakeCache.GetBasic(context.Background(), "104.16.1.1")
	if cached == nil || !cached.IsCDN {
		t.Fatalf("expected upgraded IsCDN to be persisted back to cache, got %+v", cached)
	}

	// Pre-populate cache with a legacy HK record carrying a stale overseas timezone
	_ = fakeCache.SetBasic(context.Background(), "47.75.1.1", &model.IPIntel{
		IP: "47.75.1.1", Country: "HK", Timezone: "Asia/Tokyo", Source: "ip2region-cn",
	})
	hkRes, err := svc.Lookup(context.Background(), "47.75.1.1", LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if hkRes.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("expected cache-hit lookup to heal stale HK timezone to Asia/Hong_Kong, got %q", hkRes.Timezone)
	}
	hkCached, _ := fakeCache.GetBasic(context.Background(), "47.75.1.1")
	if hkCached == nil || hkCached.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("expected healed HK timezone to be persisted back to cache, got %+v", hkCached)
	}
}

func TestLookup_SecondL3ConfirmationHonorsHostingAndPreservesISPClass(t *testing.T) {
	t.Run("usage_type_raw_hosting_without_is_hosting_stays_hosting", func(t *testing.T) {
		const ip = "203.0.113.42"
		local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
			IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "local", Tier: "L1",
		}}
		remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "ip2location", Tier: "L3",
		}}
		remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK",
			IsHosting: false, UsageType: model.UsageTypeHosting, UsageTypeRaw: "hosting",
			ASNType: "hosting", CompanyType: "hosting", Source: "ipapi.is", Tier: "L3",
		}}
		reg := adapter.NewRegistry()
		reg.SetLocal(local)
		reg.AddRemote(remote1)
		reg.AddRemote(remote2)

		det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 134972, ASOrg: "iKuuu Network Ltd"}, nil, nil)
		svc := NewIPIntelService(reg, nil, det, nil, nil)

		res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
		if err != nil {
			t.Fatal(err)
		}
		if !res.IsHosting || res.UsageType != model.UsageTypeHosting || res.UsageTypeRaw != "hosting" {
			t.Fatalf("expected hosting from secondary L3, got IsHosting=%v UsageType=%q UsageTypeRaw=%q", res.IsHosting, res.UsageType, res.UsageTypeRaw)
		}
		if res.ASNType != "hosting" || res.CompanyType != "hosting" || res.ISPClass != "" {
			t.Fatalf("unexpected entity traits on hosting secondary L3: asn=%q company=%q isp_class=%q", res.ASNType, res.CompanyType, res.ISPClass)
		}
	})

	t.Run("isp_confirmation_preserves_asn_company_types_for_dual_isp", func(t *testing.T) {
		const ip = "203.0.113.43"
		local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
			IP: ip, ASN: "AS7018", Org: "AT&T", Country: "US", Source: "local", Tier: "L1",
		}}
		remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS7018", Org: "AT&T", Country: "US", Source: "ip2location", Tier: "L3",
		}}
		remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS7018", Org: "AT&T", Country: "US",
			UsageType: model.UsageTypeISP, UsageTypeRaw: "isp",
			ASNType: "isp", CompanyType: "isp", Source: "ipapi.is", Tier: "L3",
		}}
		reg := adapter.NewRegistry()
		reg.SetLocal(local)
		reg.AddRemote(remote1)
		reg.AddRemote(remote2)

		det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 7018, ASOrg: "AT&T"}, nil, nil)
		svc := NewIPIntelService(reg, nil, det, nil, nil)

		res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
		if err != nil {
			t.Fatal(err)
		}
		if res.IsHosting || res.UsageType != model.UsageTypeISP || res.ISPClass != ISPClassDual {
			t.Fatalf("expected dual_isp from secondary L3, got IsHosting=%v UsageType=%q ASNType=%q CompanyType=%q ISPClass=%q",
				res.IsHosting, res.UsageType, res.ASNType, res.CompanyType, res.ISPClass)
		}
	})
}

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

func TestLookup_SecondL3SkipsFirstRemoteAfterCNGeoOverwriteAndMergesSecurityFlags(t *testing.T) {
	const ip = "203.0.113.142"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK",
		UsageTypeRaw: "", Source: "ip2location", Tier: "L3", Confidence: 0,
	}}
	remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK",
		IsHosting: true, IsProxy: true, UsageType: model.UsageTypeHosting, UsageTypeRaw: "hosting",
		ASNType: "hosting", CompanyType: "hosting", Source: "ipapi.is", Tier: "L3", Confidence: 90,
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 134972, ASOrg: "iKuuu Network Ltd"}, nil, nil)
	svc := NewIPIntelService(reg, nil, det, nil, nil)
	svc.cnGeo = &stubCNGeo{records: map[string]*adapter.CNGeoResult{
		ip: {Country: "中国", Province: "香港", City: "香港", ISP: "iKuuu", ISO: "HK"},
	}}

	res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if remote1.calls.Load() != 1 {
		t.Fatalf("expected ip2location to be called once, got %d", remote1.calls.Load())
	}
	if remote2.calls.Load() != 1 {
		t.Fatalf("expected ipapi.is to be called once after CN geo overwrite, got %d", remote2.calls.Load())
	}
	if !res.IsHosting || res.UsageType != model.UsageTypeHosting || !res.IsProxy || !res.IsAnonymous {
		t.Fatalf("expected hosting+proxy+anonymous from secondary L3, got hosting=%v usage=%q proxy=%v anon=%v",
			res.IsHosting, res.UsageType, res.IsProxy, res.IsAnonymous)
	}
	if strings.Count(res.Tier, "L3") != 1 {
		t.Fatalf("expected single L3 in Tier, got %q", res.Tier)
	}
	if res.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("expected HK timezone preserved, got %q", res.Timezone)
	}
}

func TestLookup_CNGeoDoesNotInflateConfidenceForUnknown(t *testing.T) {
	const ip = "203.0.113.143"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "ip2location", Tier: "L3",
	}}
	remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "ipapi.is", Tier: "L3",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 134972, ASOrg: "iKuuu Network Ltd"}, nil, nil)
	svc := NewIPIntelService(reg, nil, det, nil, nil)
	svc.cnGeo = &stubCNGeo{records: map[string]*adapter.CNGeoResult{
		ip: {Country: "中国", Province: "香港", City: "香港", ISP: "iKuuu", ISO: "HK"},
	}}

	res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res.UsageType != model.UsageTypeUnknown {
		t.Fatalf("expected unknown usage type, got %q", res.UsageType)
	}
	if res.Confidence >= 95 {
		t.Fatalf("CN geo-only enrichment must not inflate unknown Confidence to >=95, got %d", res.Confidence)
	}
}

func TestLookup_FirstL3AllFailedDoesNotRetrySecondPass(t *testing.T) {
	const ip = "203.0.113.144"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS134972", Org: "iKuuu Network Ltd", Country: "HK", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ip2location", tier: "L3", err: errors.New("upstream timeout")}
	remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", err: errors.New("upstream timeout")}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 134972, ASOrg: "iKuuu Network Ltd"}, nil, nil)
	svc := NewIPIntelService(reg, nil, det, nil, nil)

	res, err := svc.Lookup(context.Background(), ip, LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatal(err)
	}
	if res.UsageType != model.UsageTypeUnknown {
		t.Fatalf("expected unknown on all-remote failure, got %q", res.UsageType)
	}
	if remote1.calls.Load() != 1 || remote2.calls.Load() != 1 {
		t.Fatalf("expected each remote called once without second-pass retry, got remote1=%d remote2=%d",
			remote1.calls.Load(), remote2.calls.Load())
	}
}

func TestLookup_SkipNetworkDNSSkipsCymruRDNSAndCacheWrite(t *testing.T) {
	const ip = "198.51.100.77"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS64512", Org: "Test Local ISP", Country: "TW", Source: "local", Tier: "L1",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	cymruCalls := 0
	rdnsCalls := 0
	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 64512, ASOrg: "Test Local ISP"}, nil, nil)
	det.lookupCymru = func(string) ([]CymruASNInfo, error) {
		cymruCalls++
		return nil, nil
	}
	det.lookupRDNS = func(string) (string, bool) {
		rdnsCalls++
		return "dyn.example.net", true
	}
	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, det, nil, nil)
	svc.cache = fakeCache

	res, err := svc.Lookup(context.Background(), ip, LookupOptions{
		LocalOnly:      true,
		SkipNetworkDNS: true,
		RadarMode:      RadarSkip,
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Country != "TW" || res.ASN != "AS64512" {
		t.Fatalf("unexpected localfast lookup result: %+v", res)
	}
	if cymruCalls != 0 || rdnsCalls != 0 {
		t.Fatalf("SkipNetworkDNS must not invoke network DNS: cymru=%d rdns=%d", cymruCalls, rdnsCalls)
	}
	if cached, _ := fakeCache.GetBasic(context.Background(), ip); cached != nil {
		t.Fatalf("SkipNetworkDNS lookup must not pollute BasicCache, got %+v", cached)
	}
}

func TestLookup_LocalOnlyUnknownBasicCacheUpgradesToL3OnScan(t *testing.T) {
	const ip = "203.0.113.201"
	local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
		IP: ip, ASN: "AS152320", Org: "GoalNow Network Technology Co. Limited", Country: "HK", Source: "local", Tier: "L1",
	}}
	remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS152320", Org: "GoalNow Network Technology Co. Limited", Country: "HK", Source: "ip2location", Tier: "L3",
	}}
	remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
		IP: ip, ASN: "AS152320", Org: "GoalNow Network Technology Co. Limited", Country: "HK",
		IsHosting: true, UsageType: model.UsageTypeHosting, UsageTypeRaw: "hosting",
		Source: "ipapi.is", Tier: "L3", Confidence: 90,
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote1)
	reg.AddRemote(remote2)

	det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 152320, ASOrg: "GoalNow Network Technology Co. Limited"}, nil, nil)
	fakeCache := newFakeIntelCache()
	svc := NewIPIntelService(reg, nil, det, nil, nil)
	svc.cache = fakeCache
	svc.cnGeo = &stubCNGeo{records: map[string]*adapter.CNGeoResult{
		ip: {Country: "中国", Province: "香港", City: "香港", ISP: "GoalNow", ISO: "HK"},
	}}

	// 1. Pre-scan LocalOnly probe (e.g., 4.detectradar.com/api/v1/ip) populates basic cache with unknown.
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

	// 2. Repeated LocalOnly still hits basic cache without extra L1 or L3 work.
	if _, err := svc.Lookup(context.Background(), ip, LookupOptions{LocalOnly: true}); err != nil {
		t.Fatal(err)
	}
	if local.calls.Load() != 1 || remote1.calls.Load() != 0 || remote2.calls.Load() != 0 {
		t.Fatalf("expected repeated LocalOnly to hit basic cache, got local=%d r1=%d r2=%d",
			local.calls.Load(), remote1.calls.Load(), remote2.calls.Load())
	}

	// 3. Homepage scan (LocalOnly=false, DeepScan=false) must bypass unresolved basic cache and upgrade via L3.
	scanRes, err := svc.Lookup(context.Background(), ip, LookupOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !scanRes.IsHosting || scanRes.UsageType != model.UsageTypeHosting {
		t.Fatalf("expected homepage scan to upgrade unknown basic cache to hosting, got hosting=%v usage=%q",
			scanRes.IsHosting, scanRes.UsageType)
	}
	if remote1.calls.Load() != 1 || remote2.calls.Load() != 1 {
		t.Fatalf("expected L3 primary+secondary each called once, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
	if deepCached, _ := fakeCache.GetDeep(context.Background(), ip); deepCached == nil || !deepCached.IsHosting {
		t.Fatalf("expected upgraded result persisted in deep cache, got %+v", deepCached)
	}

	// 4. Subsequent scan hits deep cache with zero extra L3 calls.
	if _, err := svc.Lookup(context.Background(), ip, LookupOptions{}); err != nil {
		t.Fatal(err)
	}
	if remote1.calls.Load() != 1 || remote2.calls.Load() != 1 {
		t.Fatalf("expected second scan to hit deep cache, got r1=%d r2=%d", remote1.calls.Load(), remote2.calls.Load())
	}
}

func TestLookup_BasicCacheStillServesResolvedIPAndDeepCacheStopsRepeatUnknownL3(t *testing.T) {
	t.Run("resolved_basic_cache_skips_L3", func(t *testing.T) {
		const ip = "203.0.113.202"
		local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
			IP: ip, ASN: "AS16509", Org: "Amazon.com, Inc.", Country: "US", Source: "local", Tier: "L1",
		}}
		remote := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
			IP: ip, IsHosting: true, UsageTypeRaw: "hosting", Source: "ip2location", Tier: "L3",
		}}
		reg := adapter.NewRegistry()
		reg.SetLocal(local)
		reg.AddRemote(remote)

		fakeCache := newFakeIntelCache()
		_ = fakeCache.SetBasic(context.Background(), ip, &model.IPIntel{
			IP: ip, ASN: "AS16509", Country: "US", IsHosting: true, UsageType: model.UsageTypeHosting, Source: "local", Tier: "L1+L2",
		})
		svc := NewIPIntelService(reg, nil, nil, nil, nil)
		svc.cache = fakeCache

		res, err := svc.Lookup(context.Background(), ip, LookupOptions{})
		if err != nil {
			t.Fatal(err)
		}
		if !res.IsHosting || remote.calls.Load() != 0 || local.calls.Load() != 0 {
			t.Fatalf("expected resolved basic cache hit without L1/L3, got hosting=%v local=%d remote=%d",
				res.IsHosting, local.calls.Load(), remote.calls.Load())
		}
	})

	t.Run("deep_cached_unknown_does_not_repeat_L3", func(t *testing.T) {
		const ip = "203.0.113.203"
		local := &fakeAdapter{name: "local", tier: "L1", intel: model.IPIntel{
			IP: ip, ASN: "AS64599", Org: "Mystery Net", Country: "US", Source: "local", Tier: "L1",
		}}
		remote1 := &fakeAdapter{name: "ip2location", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS64599", Org: "Mystery Net", Country: "US", Source: "ip2location", Tier: "L3",
		}}
		remote2 := &fakeAdapter{name: "ipapi.is", tier: "L3", intel: model.IPIntel{
			IP: ip, ASN: "AS64599", Org: "Mystery Net", Country: "US", Source: "ipapi.is", Tier: "L3",
		}}
		reg := adapter.NewRegistry()
		reg.SetLocal(local)
		reg.AddRemote(remote1)
		reg.AddRemote(remote2)

		det, _ := newTestDetector(t, nil, ASNRecord{ASNumber: 64599, ASOrg: "Mystery Net"}, nil, nil)
		fakeCache := newFakeIntelCache()
		svc := NewIPIntelService(reg, nil, det, nil, nil)
		svc.cache = fakeCache

		if _, err := svc.Lookup(context.Background(), ip, LookupOptions{}); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.Lookup(context.Background(), ip, LookupOptions{}); err != nil {
			t.Fatal(err)
		}
		if remote1.calls.Load() != 1 || remote2.calls.Load() != 1 {
			t.Fatalf("expected deep-cached unknown to prevent repeat L3 calls, got r1=%d r2=%d",
				remote1.calls.Load(), remote2.calls.Load())
		}
	})
}
