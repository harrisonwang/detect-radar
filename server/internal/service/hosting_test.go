package service

import (
	"database/sql"
	"errors"
	"net"
	"path/filepath"
	"testing"
	"time"

	"detect-radar/internal/database"
	"detect-radar/internal/repository"
)

// newTestDetector 构造一个不依赖 MMDB 文件与真实网络的检测器：
// MMDB/Cymru/rDNS 三个查询用注入函数替换，SQLite 用临时库。
func newTestDetector(t *testing.T, providers []repository.HostingProvider, mmdb ASNRecord, cymru []CymruASNInfo, cymruErr error) (*HostingDetector, *sql.DB) {
	t.Helper()

	sqliteDB, err := database.NewSQLiteDB(database.SQLiteConfig{
		Path: filepath.Join(t.TempDir(), "hosting.db"),
	})
	if err != nil {
		t.Fatalf("init sqlite: %v", err)
	}
	t.Cleanup(func() { sqliteDB.Close() })

	db := sqliteDB.DB()
	providerRepo := repository.NewHostingProviderRepository(db)
	for i := range providers {
		if err := providerRepo.Insert(&providers[i]); err != nil {
			t.Fatalf("insert provider: %v", err)
		}
	}
	keywordRepo := repository.NewHostingKeywordRepository(db)
	if err := keywordRepo.LoadAll(); err != nil {
		t.Fatalf("load keywords: %v", err)
	}

	d := &HostingDetector{
		cloudIPRepo:  repository.NewCloudIPRangeRepository(db),
		providerRepo: providerRepo,
		keywordRepo:  keywordRepo,
		lookupASNRecord: func(net.IP) (ASNRecord, error) {
			return mmdb, nil
		},
		lookupCymru: func(string) ([]CymruASNInfo, error) {
			return cymru, cymruErr
		},
		lookupRDNS: func(string) (string, bool) {
			return "", false
		},
	}
	return d, db
}

// 真实线上案例（2026-07）：巴西家宽段 191.222.212.0/22 于 2026-06-22 租给
// DMIT(AS906) 重新宣告，本地 MMDB 仍记录旧 ASN AS8167(V tal)。
// 期望：以 Cymru 实时宣告为准，ASN 校准为 AS906、org 换成黑名单命中的厂商名，并标记 ASNStale。
func TestDetect_StaleASNCorrectedByCymru(t *testing.T) {
	d, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 906, Name: "DMIT Cloud Services (US)", NormalizedName: "dmit cloud services us", Confidence: 100},
		},
		ASNRecord{ASNumber: 8167, ASOrg: "V tal"},
		[]CymruASNInfo{{ASN: 906, CIDR: "191.222.212.0/22"}},
		nil,
	)

	r, err := d.Detect("191.222.212.226")
	if err != nil {
		t.Fatal(err)
	}
	if !r.ASNStale {
		t.Error("ASNStale = false, want true")
	}
	if r.ASNStr != "AS906" {
		t.Errorf("ASNStr = %q, want AS906", r.ASNStr)
	}
	if !r.IsHosting {
		t.Error("IsHosting = false, want true")
	}
	if r.Method != "asn_match_cymru" {
		t.Errorf("Method = %q, want asn_match_cymru", r.Method)
	}
	if r.Org != "DMIT Cloud Services (US)" {
		t.Errorf("Org = %q, want DMIT Cloud Services (US)", r.Org)
	}
	if r.Confidence != 100 {
		t.Errorf("Confidence = %d, want 100", r.Confidence)
	}
}

// MMDB 与 Cymru 一致且 ASN 在黑名单：保持原有 asn_match 标签，不标记过期。
func TestDetect_CurrentASNKeepsAsnMatchLabel(t *testing.T) {
	d, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 20473, Name: "Vultr", NormalizedName: "vultr", Confidence: 100},
		},
		ASNRecord{ASNumber: 20473, ASOrg: "The Constant Company, LLC"},
		[]CymruASNInfo{{ASN: 20473, CIDR: "104.238.128.0/18"}},
		nil,
	)

	r, err := d.Detect("104.238.128.1")
	if err != nil {
		t.Fatal(err)
	}
	if r.ASNStale {
		t.Error("ASNStale = true, want false")
	}
	if !r.IsHosting || r.Method != "asn_match" {
		t.Errorf("IsHosting = %v, Method = %q, want hosting via asn_match", r.IsHosting, r.Method)
	}
	// org 未过期，保留 MMDB 的原始组织名
	if r.Org != "The Constant Company, LLC" {
		t.Errorf("Org = %q, want MMDB org preserved", r.Org)
	}
}

// 镜像场景：网段从机房商(黑名单 ASN)迁出到 ISP。
// 旧逻辑先查 MMDB 黑名单会直接误判 hosting；新逻辑以实时宣告为准，进入灰区交给 L3。
func TestDetect_MovedAwayFromBlacklistedASN(t *testing.T) {
	d, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 20473, Name: "Vultr", NormalizedName: "vultr", Confidence: 100},
		},
		ASNRecord{ASNumber: 20473, ASOrg: "The Constant Company, LLC"},
		[]CymruASNInfo{{ASN: 4134, CIDR: "1.2.3.0/24"}}, // 现由中国电信宣告
		nil,
	)

	r, err := d.Detect("1.2.3.4")
	if err != nil {
		t.Fatal(err)
	}
	if r.IsHosting {
		t.Error("IsHosting = true, want false (stale blacklist ASN must not match)")
	}
	if !r.ASNStale || r.Method != "asn_stale" || !r.NeedsDeepScan {
		t.Errorf("got ASNStale=%v Method=%q NeedsDeepScan=%v, want stale gray zone",
			r.ASNStale, r.Method, r.NeedsDeepScan)
	}
	if r.ASNStr != "AS4134" {
		t.Errorf("ASNStr = %q, want AS4134", r.ASNStr)
	}
	// 过期 ASN 的 org 必须清空，避免误导下游
	if r.Org != "" {
		t.Errorf("Org = %q, want empty", r.Org)
	}
}

// Cymru 不可用时退回 MMDB 黑名单精确匹配（保持旧行为兜底）。
func TestDetect_CymruDownFallbackToMMDB(t *testing.T) {
	d, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 20473, Name: "Vultr", NormalizedName: "vultr", Confidence: 100},
		},
		ASNRecord{ASNumber: 20473, ASOrg: "The Constant Company, LLC"},
		nil,
		errors.New("cymru dns timeout"),
	)

	r, err := d.Detect("104.238.128.1")
	if err != nil {
		t.Fatal(err)
	}
	if !r.IsHosting || r.Method != "asn_match" {
		t.Errorf("IsHosting = %v, Method = %q, want hosting via asn_match fallback", r.IsHosting, r.Method)
	}
	if r.ASNStale {
		t.Error("ASNStale = true, want false (cannot verify without cymru)")
	}
}

// 嵌套网段：更具体路由不在黑名单，但父级 ASN 在。
func TestDetect_ParentASNMatch(t *testing.T) {
	d, _ := newTestDetector(t,
		[]repository.HostingProvider{
			{ASN: 3356, Name: "Lumen", NormalizedName: "lumen", Confidence: 90},
		},
		ASNRecord{ASNumber: 64512, ASOrg: "Sub Org"},
		[]CymruASNInfo{
			{ASN: 64512, CIDR: "10.0.1.0/24"},
			{ASN: 3356, CIDR: "10.0.0.0/8"},
		},
		nil,
	)

	r, err := d.Detect("10.0.1.1")
	if err != nil {
		t.Fatal(err)
	}
	if r.ASNStale {
		t.Error("ASNStale = true, want false (MMDB ASN still announced)")
	}
	if !r.IsHosting || r.Method != "asn_match_parent(AS3356)" {
		t.Errorf("IsHosting = %v, Method = %q, want asn_match_parent(AS3356)", r.IsHosting, r.Method)
	}
}

// 本地库过期时，基于旧 org 的名称匹配与关键词匹配必须跳过（旧 org 会导致误判）。
func TestDetect_StaleSkipsOrgHeuristics(t *testing.T) {
	d, db := newTestDetector(t,
		[]repository.HostingProvider{
			// 名称与过期 org 完全一致，但 ASN 不同——若不跳过会被 name_match 误判
			{ASN: 999, Name: "DMIT LLC", NormalizedName: "dmit llc", Confidence: 100},
		},
		ASNRecord{ASNumber: 906, ASOrg: "DMIT LLC"},
		[]CymruASNInfo{{ASN: 4837, CIDR: "1.2.3.0/24"}}, // 现由中国联通宣告
		nil,
	)
	// 关键词同样会命中过期 org（weight 100 ≥ 阈值 70）——若不跳过会被 keyword_match 误判
	if _, err := db.Exec(
		`INSERT INTO hosting_keywords (keyword, provider, weight, is_standalone) VALUES (?, ?, ?, ?)`,
		"dmit", "DMIT", 100, false,
	); err != nil {
		t.Fatalf("insert keyword: %v", err)
	}
	if err := d.keywordRepo.LoadAll(); err != nil {
		t.Fatalf("reload keywords: %v", err)
	}

	r, err := d.Detect("1.2.3.4")
	if err != nil {
		t.Fatal(err)
	}
	if r.IsHosting {
		t.Errorf("IsHosting = true via %q, want false (stale org heuristics must be skipped)", r.Method)
	}
	if r.Method != "asn_stale" {
		t.Errorf("Method = %q, want asn_stale", r.Method)
	}
}

// 本地库过期但 rDNS 实锤家宽：家宽结论保留，同时仍标记 ASNStale 供上层修正 geo。
func TestDetect_StaleWithResidentialRDNS(t *testing.T) {
	d, _ := newTestDetector(t,
		nil,
		ASNRecord{ASNumber: 8167, ASOrg: "V tal"},
		[]CymruASNInfo{{ASN: 4837, CIDR: "1.2.3.0/24"}},
		nil,
	)
	d.lookupRDNS = func(string) (string, bool) {
		return "123-45-67-89.dyn.example.net", true
	}

	r, err := d.Detect("1.2.3.4")
	if err != nil {
		t.Fatal(err)
	}
	if !r.IsResidential || r.Method != "rdns_residential" {
		t.Errorf("IsResidential = %v, Method = %q, want rdns_residential", r.IsResidential, r.Method)
	}
	if !r.ASNStale {
		t.Error("ASNStale = false, want true (upper layer still needs geo correction)")
	}
}

// 重复检测同一 IP 时，Team Cymru 与 rDNS 均命中内存 TTL 缓存；过期后重新查询。
func TestDetect_CachesCymruAndRDNS(t *testing.T) {
	d, _ := newTestDetector(t,
		nil,
		ASNRecord{ASNumber: 4837, ASOrg: "China Unicom"},
		nil,
		nil,
	)
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	d.cymruCache = make(map[string]cymruCacheEntry)
	d.rdnsCache = make(map[string]rdnsCacheEntry)
	d.nowFunc = func() time.Time { return now }

	cymruCalls := 0
	rdnsCalls := 0
	d.lookupCymru = func(string) ([]CymruASNInfo, error) {
		cymruCalls++
		return []CymruASNInfo{{ASN: 4837, CIDR: "1.2.3.0/24"}}, nil
	}
	d.lookupRDNS = func(string) (string, bool) {
		rdnsCalls++
		return "1-2-3-4.dyn.example.net", true
	}

	if _, err := d.Detect("1.2.3.4"); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Detect("1.2.3.4"); err != nil {
		t.Fatal(err)
	}
	if cymruCalls != 1 || rdnsCalls != 1 {
		t.Fatalf("expected cached lookups (1/1), got cymru=%d rdns=%d", cymruCalls, rdnsCalls)
	}

	// 超过 6h TTL 后重新拉取
	now = now.Add(7 * time.Hour)
	if _, err := d.Detect("1.2.3.4"); err != nil {
		t.Fatal(err)
	}
	if cymruCalls != 2 || rdnsCalls != 2 {
		t.Fatalf("expected refreshed lookups after TTL (2/2), got cymru=%d rdns=%d", cymruCalls, rdnsCalls)
	}
}

func TestDetect_KnownAccessASNSkipsRDNS(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("default catalog unavailable")
	}
	d, _ := newTestDetector(t,
		nil,
		ASNRecord{ASNumber: 4134, ASOrg: "Chinanet"},
		nil,
		errors.New("ipv6 cymru unsupported"),
	)
	d.SetCatalog(cat)

	rdnsCalled := false
	d.lookupRDNS = func(string) (string, bool) {
		rdnsCalled = true
		return "", false
	}

	r, err := d.Detect("240e:469:ea18:527::1")
	if err != nil {
		t.Fatal(err)
	}
	if rdnsCalled {
		t.Fatal("expected known access ASN to skip rDNS lookup")
	}
	if r.IsHosting || !r.IsResidential || r.Method != "access_asn" || r.NeedsDeepScan {
		t.Fatalf("unexpected result: %+v", r)
	}
}

func TestDetect_CatalogHostingRole(t *testing.T) {
	cat := DefaultCatalog()
	if cat == nil {
		t.Fatal("default catalog unavailable")
	}

	dDirect, _ := newTestDetector(t,
		nil,
		ASNRecord{ASNumber: 138997, ASOrg: "Eons Data Communications"},
		[]CymruASNInfo{{ASN: 138997, CIDR: "198.51.100.0/24"}},
		nil,
	)
	dDirect.SetCatalog(cat)

	rDirect, err := dDirect.Detect("198.51.100.10")
	if err != nil {
		t.Fatal(err)
	}
	if !rDirect.IsHosting || rDirect.Confidence != 90 || rDirect.Method != "catalog_hosting" {
		t.Fatalf("direct catalog hosting mismatch: %+v", rDirect)
	}

	dStale, _ := newTestDetector(t,
		nil,
		ASNRecord{ASNumber: 8167, ASOrg: "V tal"},
		[]CymruASNInfo{{ASN: 138997, CIDR: "198.51.100.0/24"}},
		nil,
	)
	dStale.SetCatalog(cat)

	rStale, err := dStale.Detect("198.51.100.11")
	if err != nil {
		t.Fatal(err)
	}
	if !rStale.IsHosting || !rStale.ASNStale || rStale.Method != "catalog_hosting_cymru" || rStale.Org != "Eons Data" {
		t.Fatalf("stale catalog hosting mismatch: %+v", rStale)
	}
}
