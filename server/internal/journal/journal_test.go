package journal

import (
	"context"
	"detect-radar/internal/scoring"
	"detect-radar/internal/testutil"
	"encoding/json"
	"path/filepath"
	"testing"

	"detect-radar/internal/model"
	"detect-radar/internal/telemetry"
)

// TestScanEvent_PersistsDiagnosisAndAnalysis 校验遥测流水在既有蒸馏字段之外，
// 还落了命中规则码（diagnosis）、完整评分输入（analysis）与判定方法（intel.method），
// 并通过 SQLite 读回完整事件。
func TestScanEvent_PersistsDiagnosisAndAnalysis(t *testing.T) {
	j, store := newTestJournal(t)

	// 构造一个必然命中多条规则的分析：机房出口 + 黑名单 + WebRTC 泄露
	a := testutil.CleanAnalysis()
	a.Identity.Verdict = "datacenter_fail"
	a.Identity.IPType = "hosting"
	a.Identity.BlacklistHits = []string{"zen.spamhaus.org"}
	a.Privacy.WebRTC.Status = "danger"
	// IsRelay 只存在于 intel（analysis.identity 不镜像），用它验证 HasProxy 输入可精确重放
	intel := &model.IPIntel{
		IsProxy: true, IsRelay: true, RelayProvider: "icloud_private_relay",
		IsCDN: true, DetectMethod: "serving_s5", Tier: "L1+L2", Source: "local",
	}

	g, diag := scoring.Grade(a, intel)
	resp := &model.ScanResponse{
		ScanID:     "scan_test_1",
		Grade:      g,
		Diagnosis:  diag,
		Analysis:   a,
		ServerData: model.ScanServerData{ClientIP: "203.0.113.7", IPIntel: intel},
	}

	if err := j.ScanEvent("instance_scan_1", resp, "test-ua/1.0"); err != nil {
		t.Fatal(err)
	}
	ev := readSingleEvent(t, store, "scan")

	// 既有蒸馏字段仍在（strictly additive）
	if ev["event"] != "scan" || ev["scan_id"] != "scan_test_1" {
		t.Fatalf("core fields missing/changed: %v", ev)
	}

	// diagnosis：命中规则码齐全，且每条带 code+status
	rawDiag, ok := ev["diagnosis"].([]any)
	if !ok || len(rawDiag) == 0 {
		t.Fatalf("diagnosis missing or empty: %v", ev["diagnosis"])
	}
	got := map[string]bool{}
	for _, d := range rawDiag {
		item, ok := d.(map[string]any)
		if !ok {
			t.Fatalf("diagnosis item not an object: %v", d)
		}
		codeStr, _ := item["code"].(string)
		if codeStr == "" {
			t.Fatalf("diagnosis item without code: %v", item)
		}
		if _, ok := item["status"]; !ok {
			t.Fatalf("diagnosis item without status: %v", item)
		}
		got[codeStr] = true
	}
	for _, want := range []string{"IP_DATACENTER", "IP_BLACKLIST", "IP_PROXY", "WEBRTC_LEAK"} {
		if !got[want] {
			t.Errorf("diagnosis missing rule code %q (got %v)", want, got)
		}
	}

	// analysis：完整评分输入落库，可用于影子回放
	analysis, ok := ev["analysis"].(map[string]any)
	if !ok {
		t.Fatalf("analysis missing or wrong type: %v", ev["analysis"])
	}
	if _, ok := analysis["identity"]; !ok {
		t.Fatalf("analysis.identity missing, replay input incomplete: %v", analysis)
	}

	// intel.method：判定方法被带出
	intelObj, ok := ev["intel"].(map[string]any)
	if !ok {
		t.Fatalf("intel sub-object missing: %v", ev["intel"])
	}
	if intelObj["method"] != "serving_s5" {
		t.Errorf("intel.method = %v, want serving_s5", intelObj["method"])
	}

	// intel 的 HasProxy() 全部输入落库，IP_PROXY 可从本行精确重放
	for key, want := range map[string]bool{
		"is_vpn":       false,
		"is_proxy":     true,
		"is_tor":       false,
		"is_relay":     true,
		"is_anonymous": false,
	} {
		got, ok := intelObj[key].(bool)
		if !ok {
			t.Errorf("intel.%s missing or not bool: %v", key, intelObj[key])
			continue
		}
		if got != want {
			t.Errorf("intel.%s = %v, want %v", key, got, want)
		}
	}
	if intelObj["relay_provider"] != "icloud_private_relay" {
		t.Errorf("intel.relay_provider = %v, want icloud_private_relay", intelObj["relay_provider"])
	}
	if intelObj["is_cdn"] != true {
		t.Errorf("intel.is_cdn = %v, want true", intelObj["is_cdn"])
	}
}

// TestDNSLeakEvent_CarriesRescore 校验 post-DNS 事件带上重算后的总分与命中规则码。
func TestDNSLeakEvent_CarriesRescore(t *testing.T) {
	j, store := newTestJournal(t)

	result := &model.DNSLeakResult{
		ID:         "leak_dns_abcd1234",
		Leaked:     true,
		Level:      "danger",
		DNSServers: []model.DNSQuery{{IP: "8.8.8.8", Country: "US", ISP: "Google"}},
	}

	a := testutil.CleanAnalysis()
	a.Privacy.DNS.Status = "danger"
	g, diag := scoring.Grade(a, &model.IPIntel{})
	resp := &model.ScanResponse{ScanID: "scan_dns_1", Grade: g, Diagnosis: diag, Analysis: a}

	if err := j.ScanEvent("instance_dns_1", resp, "test-ua/1.0"); err != nil {
		t.Fatal(err)
	}
	if err := j.DNSLeakEvent("instance_dns_1", "scan_dns_1", result, resp); err != nil {
		t.Fatal(err)
	}
	ev := readSingleEvent(t, store, "dns_leak")
	if ev["event"] != "dns_leak" {
		t.Fatalf("event = %v, want dns_leak", ev["event"])
	}
	if ev["grade"] != scoring.GradeC {
		t.Errorf("dns_leak event grade = %v, want %q", ev["grade"], scoring.GradeC)
	}
	diagArr, ok := ev["diagnosis"].([]any)
	if !ok || len(diagArr) == 0 {
		t.Fatalf("dns_leak diagnosis missing/empty: %v", ev["diagnosis"])
	}
	foundDNS := false
	for _, d := range diagArr {
		if item, ok := d.(map[string]any); ok && item["code"] == "DNS_LEAK" {
			foundDNS = true
		}
	}
	if !foundDNS {
		t.Errorf("post-DNS diagnosis should include DNS_LEAK, got %v", diagArr)
	}
}

func newTestJournal(t *testing.T) (*Journal, *telemetry.Store) {
	t.Helper()
	store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return NewJournal(store, nil), store
}

// readSingleEvent 通过公开存储接口读回指定类型，断言恰好一条事件。
func readSingleEvent(t *testing.T, store *telemetry.Store, kind string) map[string]any {
	t.Helper()
	var found []map[string]any
	err := store.Walk(context.Background(), func(raw []byte) error {
		var event map[string]any
		if err := json.Unmarshal(raw, &event); err != nil {
			return err
		}
		if event["event"] == kind {
			found = append(found, event)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(found) != 1 {
		t.Fatalf("expected exactly one %s event, got %d", kind, len(found))
	}
	return found[0]
}

func TestDistillRTT_IncludesConnectionCharacteristics(t *testing.T) {
	ts := true
	ws := 6
	d := 87.2
	m := distillRTT(model.RTTAnalysis{
		Status:          "ok",
		ClientMinMS:     128.4,
		ServerTCPMS:     41.2,
		ServerTCPMinMS:  41.2,
		DeltaMinMS:      &d,
		PeerMSS:         1452,
		EstMTU:          1492,
		ServerMTU:       1460,
		MTUClamped:      true,
		IPVersion:       4,
		TCPTimestamps:   &ts,
		PeerWScale:      &ws,
		Characteristics: []model.ConnectionCharacteristic{model.ConnCharSuspectedTunneling, model.ConnCharSuspectedProxyRelay},
	})
	if m == nil {
		t.Fatal("expected non-nil distilled RTT")
	}
	if m["peer_mss"] != 1452 || m["est_mtu"] != 1492 || m["server_mtu"] != 1460 || m["mtu_clamped"] != true || m["ip_version"] != 4 || m["tcp_timestamps"] != true || m["peer_wscale"] != 6 {
		t.Fatalf("unexpected distilled connection meta: %v", m)
	}
	chars, ok := m["characteristics"].([]model.ConnectionCharacteristic)
	if !ok || len(chars) != 2 || chars[0] != model.ConnCharSuspectedTunneling || chars[1] != model.ConnCharSuspectedProxyRelay {
		t.Fatalf("unexpected characteristics: %v", m["characteristics"])
	}
}
