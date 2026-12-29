package service

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/redis/go-redis/v9"

	"detect-radar/internal/database"
	"detect-radar/internal/model"
	"detect-radar/internal/repository"
)

func TestNetworkCatalog_SeedOverridesAndHotReload(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "hosting.db")
	sqliteDB, err := database.NewSQLiteDB(database.SQLiteConfig{Path: dbPath})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer sqliteDB.Close()

	repo := repository.NewCatalogRepository(sqliteDB.DB())
	cat, err := NewNetworkCatalog(repo, nil, "")
	if err != nil {
		t.Fatalf("NewNetworkCatalog: %v", err)
	}

	stats := cat.Stats()
	if stats["access_asn_count"] < 100 || stats["alias_count"] < 150 || stats["public_dns_count"] < 20 || stats["geo_name_count"] < 350 {
		t.Fatalf("unexpected seeded stats: %+v", stats)
	}

	// Priority check: 天翼云 (hosting, priority 15) must beat 电信 (access, priority 40)
	if alias, ok := cat.MatchAliasRow("天翼云电信节点"); !ok || alias.CanonicalKey != "ctyun" || alias.Role != "hosting" {
		t.Fatalf("天翼云 priority match = (%+v, %v), want ctyun/hosting", alias, ok)
	}
	// Public DNS zh->en round-trip must stay public_dns (not alibaba-cloud/tencent-cloud)
	if alias, ok := cat.MatchAliasRow("阿里 DNS"); !ok || alias.CanonicalKey != "alidns" || alias.Role != "public_dns" {
		t.Fatalf("阿里 DNS match = (%+v, %v), want alidns/public_dns", alias, ok)
	}
	if alias, ok := cat.MatchAliasRow("腾讯 DNSPod"); !ok || alias.CanonicalKey != "dnspod" || alias.Role != "public_dns" {
		t.Fatalf("腾讯 DNSPod match = (%+v, %v), want dnspod/public_dns", alias, ok)
	}
	// HK PCCW/HKT bilingual projection
	if got := cat.TranslateISPEN("电讯盈科"); got != "PCCW / HKT" {
		t.Fatalf("TranslateISPEN(电讯盈科) = %q, want PCCW / HKT", got)
	}
	// Geo names
	if got := cat.TranslateProvinceEN("陕西省"); got != "Shaanxi" {
		t.Fatalf("TranslateProvinceEN(陕西省) = %q, want Shaanxi", got)
	}
	if got := cat.TranslateCityEN("绵阳市"); got != "Mianyang" {
		t.Fatalf("TranslateCityEN(绵阳市) = %q, want Mianyang", got)
	}

	// Verify NormalizeIntelISP produces standardized zh/en names directly on /api/v1/ip
	if got := cat.NormalizeIntelISP("电信", "Chinanet", "AS4134", "zh"); got != "中国电信" {
		t.Fatalf("NormalizeIntelISP(电信, zh) = %q, want 中国电信", got)
	}
	if got := cat.NormalizeIntelISP("电信", "Chinanet", "AS4134", "en"); got != "China Telecom" {
		t.Fatalf("NormalizeIntelISP(电信, en) = %q, want China Telecom", got)
	}
	if got := cat.NormalizeIntelISP("", "Comcast Cable Communications, LLC", "AS7922", "zh"); got != "Comcast" {
		t.Fatalf("NormalizeIntelISP(Comcast fallback) = %q, want Comcast", got)
	}

	// Simulate crawler + manual override update and bump catalog_version
	if _, err := sqliteDB.DB().Exec(`
		INSERT INTO asn_catalog (asn, role, network_kind, country, name_en, name_zh, carrier_group, source, override_role, override_name_en, override_name_zh, updated_at)
		VALUES (64555, 'hosting', '', 'JP', 'Crawler Name', '', 'crawler-net', 'peeringdb', 'access', 'Override ISP', '自定义宽带', 1700000000)
	`); err != nil {
		t.Fatalf("insert override row: %v", err)
	}
	if _, err := sqliteDB.DB().Exec(`UPDATE sync_meta SET cursor = '2' WHERE source = 'catalog_version'`); err != nil {
		t.Fatalf("bump version: %v", err)
	}

	if err := cat.SyncIfChanged(context.Background()); err != nil {
		t.Fatalf("SyncIfChanged: %v", err)
	}
	row, ok := cat.LookupAccessASN(64555)
	if !ok {
		t.Fatal("expected AS64555 to be reloaded as access via override_role")
	}
	if row.NameEN != "Override ISP" || row.NameZH != "自定义宽带" {
		t.Fatalf("override names not applied: %+v", row)
	}

	// Carrier group resolves via ASN and alias
	cmIntel := &model.IPIntel{ASN: "AS56046", Org: "China Mobile Jiangsu", ISP: "移动"}
	if got := cat.CarrierGroup(cmIntel); got != "china-mobile" {
		t.Fatalf("CarrierGroup(China Mobile) = %q, want china-mobile", got)
	}

	// Snapshot JSON round-trip (same payload stored in Redis)
	raw, err := json.Marshal(cat.Snapshot())
	if err != nil {
		t.Fatalf("marshal snapshot: %v", err)
	}
	var decoded repository.CatalogSnapshot
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal snapshot: %v", err)
	}
	if decoded.Version != "2" || decoded.ASNs[64555].NameEN != "Override ISP" {
		t.Fatalf("redis snapshot round-trip mismatch: version=%q asn=%+v", decoded.Version, decoded.ASNs[64555])
	}

	// Second SeedIfEmpty call must be a no-op
	seeded, err := repo.SeedIfEmpty("")
	if err != nil || seeded {
		t.Fatalf("second SeedIfEmpty = (%v, %v), want (false, nil)", seeded, err)
	}
}

func TestNetworkCatalog_NormalizeIntelISPExcludesPublicDNSAndSymmetric(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("DefaultCatalog is nil")
	}

	if got := cat.NormalizeIntelISP("Mullvad VPN", "Mullvad VPN AB", "AS198093", "zh"); got != "Mullvad VPN" {
		t.Fatalf("Mullvad VPN zh = %q, want Mullvad VPN", got)
	}
	if got := cat.NormalizeIntelISP("Mullvad VPN", "Mullvad VPN AB", "AS198093", "en"); got != "Mullvad VPN" {
		t.Fatalf("Mullvad VPN en = %q, want Mullvad VPN", got)
	}
	if got := cat.NormalizeIntelISP("31173 Services AB", "31173 Services AB", "AS39351", "zh"); got != "31173 Services AB" {
		t.Fatalf("AS39351 zh = %q, want 31173 Services AB", got)
	}
	if got := cat.NormalizeIntelISP("", "Mullvad VPN AB", "AS198093", "zh"); got != "" {
		t.Fatalf("empty ISP on Mullvad ASN zh = %q, want empty", got)
	}
	if got := cat.NormalizeIntelISP("Google Cloud", "Google LLC", "AS15169", "zh"); got != "Google Cloud" {
		t.Fatalf("Google Cloud zh = %q, want Google Cloud", got)
	}
	if got := cat.NormalizeIntelISP("Google Cloud", "Google LLC", "AS15169", "en"); got != "Google Cloud" {
		t.Fatalf("Google Cloud en = %q, want Google Cloud", got)
	}
	if got := cat.NormalizeIntelISP("Windscribe Limited", "Windscribe Limited", "", "en"); got != "Windscribe Limited" {
		t.Fatalf("Windscribe en = %q, want Windscribe Limited", got)
	}
	if got := cat.LocalizeNetwork("某未知地方网", "", "en"); got != "" {
		t.Fatalf("LocalizeNetwork unmapped CJK en = %q, want empty", got)
	}
}

type stubRedisServer struct {
	ln   net.Listener
	mu   sync.Mutex
	kv   map[string]string
	gets map[string]int
}

func startStubRedisServer(t *testing.T) *stubRedisServer {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen stub redis: %v", err)
	}
	s := &stubRedisServer{ln: ln, kv: map[string]string{}, gets: map[string]int{}}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go s.serve(conn)
		}
	}()
	t.Cleanup(func() { ln.Close() })
	return s
}

func (s *stubRedisServer) serve(conn net.Conn) {
	defer conn.Close()
	r := bufio.NewReader(conn)
	w := bufio.NewWriter(conn)
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		if !strings.HasPrefix(line, "*") {
			continue
		}
		n, _ := strconv.Atoi(line[1:])
		args := make([]string, 0, n)
		for i := 0; i < n; i++ {
			hdr, err := r.ReadString('\n')
			if err != nil {
				return
			}
			l, _ := strconv.Atoi(strings.TrimRight(hdr[1:], "\r\n"))
			buf := make([]byte, l+2)
			if _, err := io.ReadFull(r, buf); err != nil {
				return
			}
			args = append(args, string(buf[:l]))
		}
		if len(args) == 0 {
			continue
		}
		cmd := strings.ToUpper(args[0])
		switch cmd {
		case "HELLO":
			fmt.Fprint(w, "-ERR unknown command\r\n")
		case "CLIENT", "PING":
			fmt.Fprint(w, "+OK\r\n")
		case "GET":
			s.mu.Lock()
			s.gets[args[1]]++
			val, ok := s.kv[args[1]]
			s.mu.Unlock()
			if !ok {
				fmt.Fprint(w, "$-1\r\n")
			} else {
				fmt.Fprintf(w, "$%d\r\n%s\r\n", len(val), val)
			}
		case "SET":
			s.mu.Lock()
			s.kv[args[1]] = args[2]
			s.mu.Unlock()
			fmt.Fprint(w, "+OK\r\n")
		default:
			fmt.Fprint(w, "+OK\r\n")
		}
		w.Flush()
	}
}

func TestNetworkCatalog_SyncIfChangedSQLiteAuthoritativeAndEmptyVersion(t *testing.T) {
	stub := startStubRedisServer(t)
	rdb := redis.NewClient(&redis.Options{Addr: stub.ln.Addr().String(), Protocol: 2})
	defer rdb.Close()

	dbPath := filepath.Join(t.TempDir(), "hosting.db")
	sqliteDB, err := database.NewSQLiteDB(database.SQLiteConfig{Path: dbPath})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer sqliteDB.Close()

	repo := repository.NewCatalogRepository(sqliteDB.DB())
	cat, err := NewNetworkCatalog(repo, rdb, "")
	if err != nil {
		t.Fatalf("NewNetworkCatalog: %v", err)
	}

	// Simulate stale Redis version different from SQLite version "1"
	staleSnap, _ := json.Marshal(&repository.CatalogSnapshot{Version: "99", ASNs: map[uint64]repository.CatalogASN{}})
	stub.mu.Lock()
	stub.kv[catalogRedisVersionKey] = "99"
	stub.kv[catalogRedisSnapshotKey] = string(staleSnap)
	stub.mu.Unlock()

	if err := cat.SyncIfChanged(context.Background()); err != nil {
		t.Fatalf("SyncIfChanged stale redis: %v", err)
	}
	if gotVer := cat.Snapshot().Version; gotVer != "1" {
		t.Fatalf("SQLite snapshot overwritten by stale Redis: version=%q, want 1", gotVer)
	}
	stub.mu.Lock()
	redisVerAfter := stub.kv[catalogRedisVersionKey]
	stub.mu.Unlock()
	if redisVerAfter != "1" {
		t.Fatalf("Redis version = %q, want republished 1", redisVerAfter)
	}

	// Simulate missing catalog_version row in sync_meta: Reload must stamp non-empty version so SyncIfChanged does not loop.
	if _, err := sqliteDB.DB().Exec("DELETE FROM sync_meta WHERE source = 'catalog_version'"); err != nil {
		t.Fatalf("delete catalog_version: %v", err)
	}
	if err := cat.Reload(context.Background()); err != nil {
		t.Fatalf("Reload empty version: %v", err)
	}
	if cat.Snapshot().Version == "" {
		t.Fatal("Reload left Snapshot.Version empty")
	}
	stub.mu.Lock()
	beforeSnapGets := stub.gets[catalogRedisSnapshotKey]
	stub.mu.Unlock()

	if err := cat.SyncIfChanged(context.Background()); err != nil {
		t.Fatalf("SyncIfChanged empty db version: %v", err)
	}
	stub.mu.Lock()
	afterSnapGets := stub.gets[catalogRedisSnapshotKey]
	stub.mu.Unlock()
	if afterSnapGets != beforeSnapGets {
		t.Fatalf("empty db version triggered redundant Redis snapshot GET (%d -> %d)", beforeSnapGets, afterSnapGets)
	}
}

func TestNetworkCatalog_CarrierGroupGuardsCloudAndBroadnet(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("DefaultCatalog is nil")
	}

	cases := []struct {
		name  string
		intel *model.IPIntel
		want  string
	}{
		{
			name:  "ctyun telecom node",
			intel: &model.IPIntel{Country: "CN", ISP: "天翼云电信节点", Org: "China Telecom Cloud"},
			want:  "",
		},
		{
			name:  "mobile cloud",
			intel: &model.IPIntel{Country: "CN", ISP: "移动云", Org: "China Mobile Cloud"},
			want:  "",
		},
		{
			name:  "unicom idc",
			intel: &model.IPIntel{Country: "CN", ISP: "联通政企IDC"},
			want:  "",
		},
		{
			name:  "china broadnet mobile",
			intel: &model.IPIntel{Country: "CN", ISP: "中国广电移动网络"},
			want:  "china-broadnet",
		},
		{
			name:  "heilongjiang mobile",
			intel: &model.IPIntel{Country: "CN", Org: "HeiLongJiang Mobile Communications Co.,Ltd"},
			want:  "china-mobile",
		},
	}

	for _, tc := range cases {
		if got := cat.CarrierGroup(tc.intel); got != tc.want {
			t.Errorf("%s: CarrierGroup(%+v) = %q, want %q", tc.name, tc.intel, got, tc.want)
		}
	}
}
