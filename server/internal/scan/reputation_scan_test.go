package scan

import (
	"context"
	"net"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/model"
	"detect-radar/internal/reputation"
	"detect-radar/internal/telemetry"
	"detect-radar/internal/testutil"
)

func startSlowNXDomainDNS(t *testing.T, delay time.Duration) string {
	t.Helper()
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pc.Close() })
	go func() {
		buf := make([]byte, 512)
		for {
			n, addr, err := pc.ReadFrom(buf)
			if err != nil {
				return
			}
			if n < 12 {
				continue
			}
			req := append([]byte(nil), buf[:n]...)
			go func(pkt []byte, to net.Addr) {
				time.Sleep(delay)
				resp := append([]byte(nil), pkt...)
				resp[2] = 0x85
				resp[3] = 0x80
				resp[6], resp[7] = 0, 0
				resp[8], resp[9] = 0, 0
				resp[10], resp[11] = 0, 0
				_, _ = pc.WriteTo(resp, to)
			}(req, addr)
		}
	}()
	return pc.LocalAddr().String()
}

func TestScanAnalyze_ParallelIPIntelAndReputation(t *testing.T) {
	dnsAddr := startSlowNXDomainDNS(t, 120*time.Millisecond)
	repSvc := reputation.NewReputationService(config.ReputationConfig{
		Enabled:       true,
		DNSBLResolver: dnsAddr,
		DNSBLZones:    []string{"zen.spamhaus.org"},
	})
	defer repSvc.Close()

	local := &testutil.FakeAdapter{
		NameVal: "local",
		TierVal: "L1",
		Delay:   200 * time.Millisecond,
		Intel: model.IPIntel{
			IP: "203.0.113.55", ASN: "AS64500", Org: "Example ISP",
			Country: "US", City: "LA", Timezone: "America/Los_Angeles",
			UsageType: "isp", UsageTypeRaw: "residential", Source: "local", Tier: "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	store, err := telemetry.Open(telemetry.Options{Path: t.TempDir() + "/scans.db"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	j := journal.NewJournal(store, nil)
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
	if elapsed >= 350*time.Millisecond {
		t.Fatalf("expected parallel ipIntel (200ms) + reputation (>=240ms) < 350ms, took %v", elapsed)
	}
}
