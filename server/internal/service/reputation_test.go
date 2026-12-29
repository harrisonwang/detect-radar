package service

import (
	"context"
	"fmt"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/model"
)

func TestDnsblHit(t *testing.T) {
	const zen = "zen.spamhaus.org"
	cases := []struct {
		name  string
		zone  string
		addrs []string
		want  bool
	}{
		{"zen 仅 PBL(10) 不算命中", zen, []string{"127.0.0.10"}, false},
		{"zen 仅 PBL(11) 不算命中", zen, []string{"127.0.0.11"}, false},
		{"zen 双 PBL 不算命中", zen, []string{"127.0.0.10", "127.0.0.11"}, false},
		{"zen SBL 命中", zen, []string{"127.0.0.2"}, true},
		{"zen SBL CSS 命中", zen, []string{"127.0.0.3"}, true},
		{"zen XBL(4) 命中", zen, []string{"127.0.0.4"}, true},
		{"zen XBL(7) 命中", zen, []string{"127.0.0.7"}, true},
		{"zen SBL DROP(9) 命中", zen, []string{"127.0.0.9"}, true},
		{"zen 混合 PBL+SBL 命中", zen, []string{"127.0.0.10", "127.0.0.2"}, true},
		{"zen DQS 仅 PBL(10) 不算命中", "dqskey.zen.dq.spamhaus.net", []string{"127.0.0.10"}, false},
		{"zen DQS SBL 命中", "dqskey.zen.dq.spamhaus.net", []string{"127.0.0.2"}, true},
		{"zen 查询被拒 127.255.255.x 不算命中", zen, []string{"127.255.255.254"}, false},
		{"zen 空返回不算命中", zen, nil, false},
		{"spamcop 127.0.0.2 命中", "bl.spamcop.net", []string{"127.0.0.2"}, true},
		{"barracuda 127.0.0.2 命中", "b.barracudacentral.org", []string{"127.0.0.2"}, true},
		{"dronebl 127.0.0.10 也算命中(非 zen)", "dnsbl.dronebl.org", []string{"127.0.0.10"}, true},
		{"其它 zone 127.255.255.x 不算命中", "bl.spamcop.net", []string{"127.255.255.254"}, false},
		{"其它 zone 空返回不算命中", "bl.spamcop.net", nil, false},
	}
	for _, c := range cases {
		if got := dnsblHit(c.zone, c.addrs); got != c.want {
			t.Errorf("dnsblHit(%q, %v) = %v, want %v", c.zone, c.addrs, got, c.want)
		}
	}
}

func TestReputation_CheckDNSBLConcurrentAndOrdered(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer svc.Close()

	svc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		time.Sleep(60 * time.Millisecond)
		if strings.HasSuffix(host, ".zen.spamhaus.org") {
			return []string{"127.0.0.10", "127.0.0.2"}, nil
		}
		if strings.HasSuffix(host, ".dnsbl.dronebl.org") {
			return []string{"127.0.0.10"}, nil
		}
		return nil, fmt.Errorf("nxdomain")
	}

	start := time.Now()
	sources := svc.checkDNSBL(context.Background(), "203.0.113.10")
	elapsed := time.Since(start)

	if elapsed >= 180*time.Millisecond {
		t.Fatalf("expected concurrent DNSBL lookups (<180ms), took %v", elapsed)
	}
	if len(sources) != 2 || sources[0] != "zen.spamhaus.org" || sources[1] != "dnsbl.dronebl.org" {
		t.Fatalf("sources = %v, want [zen.spamhaus.org dnsbl.dronebl.org]", sources)
	}
}

func TestReputation_CachePruneAndCap(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer svc.Close()
	svc.cacheTTL = 10 * time.Minute
	svc.maxCacheEntries = 2

	now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)
	svc.nowFunc = func() time.Time { return now }

	svc.storeCache("1.1.1.1", &model.ReputationResult{IP: "1.1.1.1"})
	svc.storeCache("2.2.2.2", &model.ReputationResult{IP: "2.2.2.2"})
	if got := svc.cacheCount.Load(); got != 2 {
		t.Fatalf("cacheCount = %d, want 2", got)
	}

	svc.storeCache("3.3.3.3", &model.ReputationResult{IP: "3.3.3.3"})
	if got := svc.cacheCount.Load(); got > 2 {
		t.Fatalf("cacheCount after cap = %d, want <= 2", got)
	}

	now = now.Add(15 * time.Minute)
	svc.pruneCache(false)
	if got := svc.cacheCount.Load(); got != 0 {
		t.Fatalf("cacheCount after expiry prune = %d, want 0", got)
	}
}

func TestScanAnalyze_ParallelIPIntelAndReputation(t *testing.T) {
	repSvc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer repSvc.Close()
	repSvc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		time.Sleep(120 * time.Millisecond)
		return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
	}

	local := &fakeAdapter{
		name:  "local",
		tier:  "L1",
		delay: 120 * time.Millisecond,
		intel: model.IPIntel{
			IP: "203.0.113.55", ASN: "AS64500", Org: "Example ISP",
			Country: "US", City: "LA", Timezone: "America/Los_Angeles",
			UsageType: "isp", UsageTypeRaw: "residential", Source: "local", Tier: "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := NewIPIntelService(reg, nil, nil, nil, nil)
	j, _ := newTestJournal(t)
	scanSvc := NewScanService(ipSvc, NewConsistencyService(), repSvc, 22.3, 114.1, j)
	defer scanSvc.Close()

	start := time.Now()
	resp, err := scanSvc.Analyze(context.Background(), &model.ScanRequest{ScanID: "parallel-test"}, "203.0.113.55", "HTTP/2.0", "", "", nil, "test-ua")
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("Analyze: %v", err)
	}
	if resp.ServerData.IPIntel == nil || resp.ServerData.IPIntel.City != "LA" {
		t.Fatalf("unexpected intel: %+v", resp.ServerData.IPIntel)
	}
	if elapsed >= 220*time.Millisecond {
		t.Fatalf("expected parallel ipIntel + reputation (<220ms), took %v", elapsed)
	}
}

func TestReputation_TimeoutDoesNotPoisonCache(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer svc.Close()

	var dnsFail atomic.Bool
	dnsFail.Store(true)
	svc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		if dnsFail.Load() {
			return nil, &net.DNSError{Err: "i/o timeout", IsTimeout: true}
		}
		if strings.HasSuffix(host, ".zen.spamhaus.org") {
			return []string{"127.0.0.2"}, nil
		}
		return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
	}

	r1 := svc.Check(context.Background(), "203.0.113.44")
	if len(r1.CheckedSources) != 1 || r1.CheckedSources[0] != "tor" {
		t.Fatalf("incomplete CheckedSources = %v, want [tor]", r1.CheckedSources)
	}
	if _, cached := svc.cache.Load("203.0.113.44"); cached {
		t.Fatal("incomplete reputation check must not be cached")
	}

	dnsFail.Store(false)
	r2 := svc.Check(context.Background(), "203.0.113.44")
	if len(r2.CheckedSources) != 2 || !r2.BlacklistHit || r2.Level != "exposed" {
		t.Fatalf("second healthy check = %+v, want 2 CheckedSources (tor+dnsbl) and exposed", r2)
	}
	if _, cached := svc.cache.Load("203.0.113.44"); !cached {
		t.Fatal("complete healthy reputation check should be cached")
	}
}

func TestReputation_SingleflightAndEarlyCallerTimeout(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer svc.Close()

	var dnsblHits atomic.Int32
	svc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		if strings.HasSuffix(host, ".zen.spamhaus.org") {
			dnsblHits.Add(1)
			time.Sleep(220 * time.Millisecond)
			return []string{"127.0.0.2"}, nil
		}
		return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
	}

	callerCtx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res := svc.Check(callerCtx, "203.0.113.77")
			if !hasCheckedSource(res.CheckedSources, "tor") {
				t.Errorf("expected tor in early timeout result: %+v", res)
			}
		}()
	}
	wg.Wait()

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if _, ok := svc.cache.Load("203.0.113.77"); ok {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	cached := svc.Check(context.Background(), "203.0.113.77")
	if !cached.BlacklistHit || cached.Level != "exposed" {
		t.Fatalf("warmed singleflight cache = %+v, want exposed", cached)
	}
	if dnsblHits.Load() != 1 {
		t.Fatalf("dnsblHits = %d, want 1 via singleflight", dnsblHits.Load())
	}
}

func TestReputation_EarlyTimeoutPreservesAlreadyCompletedHit(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{Enabled: true})
	defer svc.Close()

	svc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		if strings.HasSuffix(host, ".zen.spamhaus.org") {
			time.Sleep(20 * time.Millisecond)
			return []string{"127.0.0.2"}, nil
		}
		if strings.HasSuffix(host, ".dnsbl.dronebl.org") {
			time.Sleep(350 * time.Millisecond)
			return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
		}
		return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
	}

	callerCtx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	res := svc.Check(callerCtx, "203.0.113.88")
	if !res.BlacklistHit || res.Level != "exposed" {
		t.Fatalf("early timeout result = %+v, want BlacklistHit=true and Level=exposed from fast zone", res)
	}
	if len(res.BlacklistSources) != 1 || res.BlacklistSources[0] != "zen.spamhaus.org" {
		t.Fatalf("BlacklistSources = %v, want [zen.spamhaus.org]", res.BlacklistSources)
	}

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if _, ok := svc.cache.Load("203.0.113.88"); ok {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	cached := svc.Check(context.Background(), "203.0.113.88")
	if !cached.BlacklistHit || !hasCheckedSource(cached.CheckedSources, "dnsbl") {
		t.Fatalf("warmed cache = %+v, want complete exposed result", cached)
	}
}

func TestReputation_CustomDNSBLZonesAndDQSKeyMasked(t *testing.T) {
	svc := NewReputationService(config.ReputationConfig{
		Enabled:    true,
		DNSBLZones: []string{"secretkey123.zen.dq.spamhaus.net", "bl.spamcop.net"},
	})
	defer svc.Close()

	var queried []string
	var mu sync.Mutex
	svc.lookupHostFunc = func(ctx context.Context, host string) ([]string, error) {
		mu.Lock()
		queried = append(queried, host)
		mu.Unlock()
		if strings.HasSuffix(host, ".secretkey123.zen.dq.spamhaus.net") {
			return []string{"127.0.0.2"}, nil
		}
		return nil, &net.DNSError{Err: "no such host", IsNotFound: true}
	}

	sources, complete := svc.checkDNSBLWithStatus(context.Background(), "203.0.113.99")
	if !complete {
		t.Fatal("expected complete DNSBL check")
	}
	if len(queried) != 2 {
		t.Fatalf("queried %d zones (%v), want 2", len(queried), queried)
	}
	if len(sources) != 1 || sources[0] != "zen.spamhaus.org" {
		t.Fatalf("sources = %v, want [zen.spamhaus.org] (DQS key must be masked)", sources)
	}
}

func TestReputation_CustomDNSBLResolver(t *testing.T) {
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen udp: %v", err)
	}
	defer pc.Close()

	var reqCount atomic.Int32
	done := make(chan struct{})
	go func() {
		defer close(done)
		buf := make([]byte, 512)
		for {
			_ = pc.SetReadDeadline(time.Now().Add(2 * time.Second))
			n, addr, err := pc.ReadFrom(buf)
			if err != nil || n < 12 {
				return
			}
			reqCount.Add(1)
			qEnd := 12
			for qEnd < n && buf[qEnd] != 0 {
				qEnd += int(buf[qEnd]) + 1
			}
			qEnd += 5
			if qEnd > n {
				return
			}
			qType := uint16(buf[qEnd-4])<<8 | uint16(buf[qEnd-3])
			resp := make([]byte, 0, qEnd+16)
			resp = append(resp, buf[0], buf[1], 0x81, 0x80, 0x00, 0x01)
			if qType == 1 {
				resp = append(resp, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00)
				resp = append(resp, buf[12:qEnd]...)
				resp = append(resp, 0xc0, 0x0c, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3c, 0x00, 0x04, 127, 0, 0, 2)
			} else {
				resp = append(resp, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00)
				resp = append(resp, buf[12:qEnd]...)
			}
			_, _ = pc.WriteTo(resp, addr)
		}
	}()

	svc := NewReputationService(config.ReputationConfig{
		Enabled:       true,
		DNSBLZones:    []string{"zen.spamhaus.org"},
		DNSBLResolver: pc.LocalAddr().String(),
	})
	defer svc.Close()

	sources, complete := svc.checkDNSBLWithStatus(context.Background(), "203.0.113.5")
	_ = pc.Close()
	<-done

	if !complete {
		t.Fatal("expected complete custom resolver lookup")
	}
	if reqCount.Load() == 0 {
		t.Fatal("expected custom DNSBL resolver to receive DNS query")
	}
	if len(sources) != 1 || sources[0] != "zen.spamhaus.org" {
		t.Fatalf("sources = %v, want [zen.spamhaus.org]", sources)
	}
}
