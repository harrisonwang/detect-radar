package dnsassessment

import (
	"encoding/json"
	"os"
	"sort"
	"strings"
	"testing"
)

type seedCatalog struct {
	asns         map[uint64]CatalogEntry
	exactAliases map[string]CatalogEntry
	subAliases   []struct {
		key      string
		priority int
		entry    CatalogEntry
	}
	publicDNSIPs map[string]CatalogEntry
}

func (c *seedCatalog) LookupPublicDNSIP(ip string) (CatalogEntry, bool) {
	e, ok := c.publicDNSIPs[strings.TrimSpace(ip)]
	return e, ok
}

func (c *seedCatalog) LookupASN(asn uint64) (CatalogEntry, bool) {
	e, ok := c.asns[asn]
	return e, ok
}

func (c *seedCatalog) MatchNetworkAlias(raw string) (CatalogEntry, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return CatalogEntry{}, false
	}
	lower := strings.ToLower(trimmed)
	norm := key(trimmed)
	if e, ok := c.exactAliases[norm]; ok {
		return e, true
	}
	if lower != norm {
		if e, ok := c.exactAliases[lower]; ok {
			return e, true
		}
	}
	for _, s := range c.subAliases {
		if strings.Contains(lower, s.key) || strings.Contains(norm, s.key) {
			return s.entry, true
		}
	}
	return CatalogEntry{}, false
}

func loadSeedCatalogForTest(t *testing.T) Catalog {
	t.Helper()
	raw, err := os.ReadFile("../../data/catalog_seed.json")
	if err != nil {
		t.Fatalf("read catalog_seed.json: %v", err)
	}
	var seed struct {
		ASNCatalog []struct {
			ASN    uint64 `json:"asn"`
			Role   string `json:"role"`
			NameEN string `json:"name_en"`
			NameZH string `json:"name_zh"`
		} `json:"asn_catalog"`
		NetworkAliases []struct {
			AliasKey  string `json:"alias_key"`
			MatchMode string `json:"match_mode"`
			Priority  int    `json:"priority"`
			Role      string `json:"role"`
			NameEN    string `json:"name_en"`
			NameZH    string `json:"name_zh"`
		} `json:"network_aliases"`
		PublicDNSIPs []struct {
			IP     string `json:"ip"`
			NameEN string `json:"name_en"`
			NameZH string `json:"name_zh"`
		} `json:"public_dns_ips"`
	}
	if err := json.Unmarshal(raw, &seed); err != nil {
		t.Fatalf("unmarshal catalog_seed.json: %v", err)
	}
	cat := &seedCatalog{
		asns:         make(map[uint64]CatalogEntry, len(seed.ASNCatalog)),
		exactAliases: make(map[string]CatalogEntry, len(seed.NetworkAliases)),
		publicDNSIPs: make(map[string]CatalogEntry, len(seed.PublicDNSIPs)),
	}
	for _, a := range seed.ASNCatalog {
		cat.asns[a.ASN] = CatalogEntry{
			Role: a.Role, NameEN: a.NameEN, NameZH: a.NameZH,
		}
	}
	for _, a := range seed.NetworkAliases {
		k := strings.ToLower(strings.TrimSpace(a.AliasKey))
		entry := CatalogEntry{
			Role: a.Role, NameEN: a.NameEN, NameZH: a.NameZH,
		}
		cat.exactAliases[k] = entry
		if a.MatchMode == "contains" {
			cat.subAliases = append(cat.subAliases, struct {
				key      string
				priority int
				entry    CatalogEntry
			}{key: k, priority: a.Priority, entry: entry})
		}
	}
	sort.Slice(cat.subAliases, func(i, j int) bool {
		if cat.subAliases[i].priority != cat.subAliases[j].priority {
			return cat.subAliases[i].priority < cat.subAliases[j].priority
		}
		if len(cat.subAliases[i].key) != len(cat.subAliases[j].key) {
			return len(cat.subAliases[i].key) > len(cat.subAliases[j].key)
		}
		return cat.subAliases[i].key < cat.subAliases[j].key
	})
	for _, p := range seed.PublicDNSIPs {
		cat.publicDNSIPs[p.IP] = CatalogEntry{
			Role: "public_dns", NameEN: p.NameEN, NameZH: p.NameZH,
		}
	}
	return cat
}

func TestEvaluateDNSObservations(t *testing.T) {
	cat := loadSeedCatalogForTest(t)
	SetDefaultCatalog(cat)
	t.Cleanup(func() { SetDefaultCatalog(nil) })

	usResidential := &Exit{IP: "203.0.113.1", Country: "US", Network: "Comcast Cable Communications LLC", ASN: "AS7922"}
	usHosting := &Exit{IP: "203.0.113.2", Country: "US", Network: "DMIT", ASN: "AS906", Type: "hosting"}
	usProxy := &Exit{IP: "203.0.113.3", Country: "US", Network: "VPN Provider", Type: "proxy"}
	cnTelecomExit := &Exit{IP: "203.0.113.4", Country: "CN", Network: "Chinanet", ASN: "AS4134"}
	ukHosting := &Exit{IP: "203.0.113.5", Country: "GB", Network: "UK VPN", ASN: "AS14061", Type: "hosting"}
	jpNTTExit := &Exit{IP: "203.0.113.6", Country: "JP", Network: "NTT OCN", ASN: "AS4713", Type: "access"}
	hkDirectExit := &Exit{IP: "203.0.113.7", Country: "HK", Network: "HKT", ASN: "AS4760", Type: "access"}

	cloudflare := Resolver{IP: "192.0.2.1", Country: "JP", ISP: "Cloudflare, Inc."}
	cnMobile := Resolver{IP: "192.0.2.2", Country: "CN", ISP: "China Mobile"}
	cnTelecom := Resolver{IP: "192.0.2.3", Country: "CN", ISP: "电信"}
	usComcast := Resolver{IP: "192.0.2.4", Country: "US", ISP: "Comcast", ASN: "AS7922"}
	usDmit := Resolver{IP: "192.0.2.5", Country: "US", ISP: "DMIT", ASN: "AS906", NetworkType: "hosting"}
	usHostingTenant := Resolver{IP: "192.0.2.6", Country: "US", ISP: "Unrelated Tenant", ASN: "AS906", NetworkType: "hosting"}
	jpAnexia := Resolver{IP: "192.0.2.7", Country: "JP", ISP: "Anexia", NetworkType: "hosting"}
	alidns := Resolver{IP: "223.5.5.5", Country: "CN", ISP: "Alibaba", NetworkType: "hosting"}
	quad9 := Resolver{IP: "9.9.9.9", Country: "CH", ISP: "WoodyNet"}
	nextdns := Resolver{IP: "198.51.100.1", Country: "DE", ISP: "NextDNS Inc", ASN: "AS34939"}
	deTelekom := Resolver{IP: "198.51.100.2", Country: "DE", ISP: "Deutsche Telekom AG", ASN: "AS3320"}
	jpNTT := Resolver{IP: "198.51.100.3", Country: "JP", ISP: "NTT OCN", ASN: "AS4713"}
	hkHKT := Resolver{IP: "198.51.100.4", Country: "HK", ISP: "HKT", ASN: "AS4760"}

	for _, test := range []struct {
		name      string
		exit      *Exit
		resolvers []Resolver
		observed  int
		state     string
		reason    string
	}{
		{"CN mobile leak on US residential exit", usResidential, []Resolver{cnMobile, cloudflare}, 3, "suspected", "cross-region-isp"},
		{"US Comcast leak on US proxy exit (same-region bypass)", usProxy, []Resolver{usComcast}, 3, "suspected", "proxy-isp-bypass"},
		{"US Comcast leak on US hosting VPN (same-region bypass)", usHosting, []Resolver{usComcast, cloudflare}, 3, "suspected", "proxy-isp-bypass"},
		{"US Comcast leak on UK VPN exit (cross-region)", ukHosting, []Resolver{usComcast, cloudflare}, 3, "suspected", "cross-region-isp"},
		{"DE Telekom leak on US VPN exit (cross-region)", usHosting, []Resolver{deTelekom}, 3, "suspected", "cross-region-isp"},
		{"HK HKT leak on US VPN exit (cross-region)", usHosting, []Resolver{hkHKT}, 3, "suspected", "cross-region-isp"},
		{"positive evidence from one round", usHosting, []Resolver{cnMobile}, 1, "suspected", "cross-region-isp"},
		{"self-hosted resolver on hosting exit", usHosting, []Resolver{usDmit}, 3, "clear", "public-or-hosting-only"},
		{"same operator and ASN across countries", usResidential, []Resolver{{IP: "192.0.2.8", Country: "CA", ISP: "Comcast", ASN: "AS7922"}}, 3, "clear", "same-isp-exit"},
		{"identified hosting tenant", usHosting, []Resolver{usHostingTenant}, 3, "clear", "public-or-hosting-only"},
		{"public DNS across countries (Cloudflare + AliDNS + Quad9 + NextDNS)", usHosting, []Resolver{cloudflare, alidns, quad9, nextdns}, 3, "clear", "public-or-hosting-only"},
		{"foreign hosting resolver", usHosting, []Resolver{jpAnexia}, 3, "clear", "public-or-hosting-only"},
		{"CN direct broadband split", cnTelecomExit, []Resolver{cnTelecom, cnMobile, cloudflare}, 3, "clear", "same-isp-exit"},
		{"CN direct same access network plus public DNS", cnTelecomExit, []Resolver{cnTelecom, cloudflare}, 3, "clear", "same-isp-exit"},
		{"JP NTT direct broadband", jpNTTExit, []Resolver{jpNTT, cloudflare}, 3, "clear", "same-isp-exit"},
		{"HK direct broadband", hkDirectExit, []Resolver{hkHKT, cloudflare}, 3, "clear", "same-isp-exit"},
		{"partial samples", usHosting, []Resolver{usDmit}, 2, "unknown", "partial-samples"},
		{"unable to read the exit", nil, []Resolver{cloudflare}, 3, "unknown", "missing-exit"},
		{"unknown exit region", &Exit{IP: usHosting.IP}, []Resolver{cnMobile}, 3, "unknown", "missing-exit"},
		{"unknown resolver alongside public DNS", usHosting, []Resolver{cloudflare, {IP: "192.0.2.10", Country: "CN", ISP: "Unknown"}}, 3, "unknown", "unclassified-resolver"},
		{"carrier without a region", usHosting, []Resolver{{IP: "192.0.2.10", ISP: "China Mobile"}}, 3, "unknown", "unclassified-resolver"},
		{"HK carrier branch leaks on US hosting exit", usHosting, []Resolver{{IP: "192.0.2.10", ISP: "China Mobile", Country: "HK"}}, 3, "suspected", "cross-region-isp"},
		{"mainland public DNS does not mask a carrier", usHosting, []Resolver{alidns, cnMobile, {IP: "192.0.2.12"}}, 1, "suspected", "cross-region-isp"},
		{"carrier even if exit operator is unknown", &Exit{IP: usHosting.IP, Country: "US"}, []Resolver{cnTelecom}, 3, "suspected", "cross-region-isp"},
		{"China Unicom alias", usHosting, []Resolver{{IP: "2001:db8::1", ISP: "China Unicom China169 Backbone", Country: "CN"}}, 3, "suspected", "cross-region-isp"},
		{"access ISP identified solely by ASN", usHosting, []Resolver{{IP: "192.0.2.10", Country: "CN", ASN: "AS4134"}}, 3, "suspected", "cross-region-isp"},
		{"global access ISP identified solely by ASN (DE Telekom)", usHosting, []Resolver{{IP: "198.51.100.9", Country: "DE", ASN: "3320"}}, 3, "suspected", "cross-region-isp"},
		{"public DNS on carrier infrastructure", usHosting, []Resolver{{IP: "192.0.2.10", Country: "CN", ISP: "DNSPod", ASN: "AS4134"}}, 3, "clear", "public-or-hosting-only"},
		{"mainland cloud is distinct from an access carrier", usHosting, []Resolver{{IP: "192.0.2.10", Country: "CN", ISP: "Tencent Cloud", NetworkType: "hosting"}}, 3, "clear", "public-or-hosting-only"},
		{"carrier-branded cloud stays hosting even on carrier ASN", usHosting, []Resolver{{IP: "192.0.2.11", Country: "CN", ISP: "天翼云", ASN: "AS4134", NetworkType: "hosting"}}, 3, "clear", "public-or-hosting-only"},
		{"CN Telecom IDC recursive IPv4 marked hosting still leaks on US exit", usResidential, []Resolver{{IP: "220.181.94.225", Country: "CN", ISP: "China Telecom", ASN: "AS23724", NetworkType: "hosting"}, cloudflare}, 3, "suspected", "cross-region-isp"},
		{"CN Telecom IDC recursive IPv6 marked hosting still leaks on US exit", usResidential, []Resolver{{IP: "240e:83:205:2bc0:e4bd:5067:e4bd:5068", Country: "CN", ISP: "China Telecom", ASN: "AS23724", NetworkType: "hosting"}}, 3, "suspected", "cross-region-isp"},
		{"CN Unicom IDC recursive resolver marked hosting still leaks on US exit", usHosting, []Resolver{{IP: "112.91.94.84", Country: "CN", ISP: "China Unicom", ASN: "AS134543", NetworkType: "hosting"}}, 3, "suspected", "cross-region-isp"},
		{"access carrier ASN without ISP marked hosting still leaks on US exit", usHosting, []Resolver{{IP: "220.181.94.224", Country: "CN", ASN: "AS4134", NetworkType: "hosting"}}, 3, "suspected", "cross-region-isp"},
		{"CN Telecom IDC resolver on CN direct exit remains clear", cnTelecomExit, []Resolver{{IP: "220.181.94.225", Country: "CN", ISP: "China Telecom", ASN: "AS23724", NetworkType: "hosting"}, cloudflare}, 3, "clear", "same-isp-exit"},
		{"no samples", usHosting, nil, 0, "unobserved", "no-samples"},
	} {
		t.Run(test.name, func(t *testing.T) {
			result := Evaluate(Input{Exit: test.exit, Resolvers: test.resolvers, ObservedRounds: test.observed, TotalRounds: 3})
			if result.Verdict.State != test.state || result.Verdict.Reason != test.reason {
				t.Fatalf("got %+v, want %s/%s", result.Verdict, test.state, test.reason)
			}
		})
	}

	result := Evaluate(Input{Exit: usResidential, Resolvers: []Resolver{cloudflare, cnMobile}, ObservedRounds: 3, TotalRounds: 3})
	if len(result.Verdict.SuspectIPs) != 1 || result.Verdict.SuspectIPs[0] != cnMobile.IP ||
		result.Resolvers[0].ISP != "Cloudflare" || result.Resolvers[1].ISP != "China Mobile" {
		t.Fatalf("unexpected normalization or evidence: %+v", result)
	}
	result = Evaluate(Input{Exit: cnTelecomExit, Resolvers: []Resolver{cnTelecom, cloudflare, alidns}, ObservedRounds: 3, TotalRounds: 3})
	if result.Exit.Network != "China Telecom" ||
		result.Resolvers[2].ISP != "AliDNS" || result.Verdict.PolicyVersion != PolicyVersion {
		t.Fatalf("unexpected exit or public DNS attribution: %+v", result)
	}

	zhRes := EvaluateWithCatalog(Input{
		Exit:           cnTelecomExit,
		Resolvers:      []Resolver{cnTelecom, alidns, {IP: "119.29.29.29", Country: "CN", ISP: "DNSPod"}},
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "zh")
	if zhRes.Exit.Network != "中国电信" || zhRes.Resolvers[0].ISP != "中国电信" ||
		zhRes.Resolvers[1].ISP != "阿里 DNS" || zhRes.Resolvers[2].ISP != "腾讯 DNSPod" {
		t.Fatalf("unexpected zh localization: exit=%+v resolvers=%+v", zhRes.Exit, zhRes.Resolvers)
	}
	enRoundTrip := EvaluateWithCatalog(Input{
		Exit:           zhRes.Exit,
		Resolvers:      zhRes.Resolvers,
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "en")
	if enRoundTrip.Exit.Network != "China Telecom" || enRoundTrip.Resolvers[0].ISP != "China Telecom" ||
		enRoundTrip.Resolvers[1].ISP != "AliDNS" || enRoundTrip.Resolvers[1].NetworkType != "public" ||
		enRoundTrip.Resolvers[2].ISP != "DNSPod" || enRoundTrip.Resolvers[2].NetworkType != "public" {
		t.Fatalf("unexpected zh->en round-trip: exit=%+v resolvers=%+v", enRoundTrip.Exit, enRoundTrip.Resolvers)
	}

	for _, isp := range []string{"鹏博士", "Dr. Peng", "长城宽带", "Great Wall Broadband"} {
		r := Evaluate(Input{
			Exit:           usHosting,
			Resolvers:      []Resolver{{IP: "192.0.2.55", Country: "CN", ISP: isp}},
			ObservedRounds: 3,
			TotalRounds:    3,
		})
		if r.Verdict.State != "suspected" || r.Verdict.Reason != "cross-region-isp" {
			t.Fatalf("ISP %q got %+v, want suspected/cross-region-isp", isp, r.Verdict)
		}
	}
	for _, isp := range []string{"电讯盈科", "PCCW / HKT", "HKT"} {
		r := Evaluate(Input{
			Exit:           usHosting,
			Resolvers:      []Resolver{{IP: "192.0.2.56", Country: "HK", ISP: isp}},
			ObservedRounds: 3,
			TotalRounds:    3,
		})
		if r.Verdict.State != "suspected" || r.Verdict.Reason != "cross-region-isp" {
			t.Fatalf("HK ISP %q got %+v, want suspected/cross-region-isp", isp, r.Verdict)
		}
	}

	cjkWithASN := EvaluateWithCatalog(Input{
		Exit:           &Exit{IP: "203.0.113.9", Country: "CN", Network: "某省未知宽带", ASN: "AS4134"},
		Resolvers:      []Resolver{{IP: "192.0.2.77", Country: "CN", ISP: "某省未知宽带", ASN: "AS4134"}},
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "en")
	if cjkWithASN.Exit.Network != "China Telecom" || cjkWithASN.Resolvers[0].ISP != "China Telecom" {
		t.Fatalf("CJK with AS4134 in en = exit %q / resolver %q, want China Telecom", cjkWithASN.Exit.Network, cjkWithASN.Resolvers[0].ISP)
	}

	cjkNoASN := EvaluateWithCatalog(Input{
		Exit:           &Exit{IP: "203.0.113.9", Country: "CN", Network: "某未知本地宽带"},
		Resolvers:      []Resolver{{IP: "192.0.2.78", Country: "CN", ISP: "某未知本地宽带"}},
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "en")
	if cjkNoASN.Exit.Network != "" || cjkNoASN.Resolvers[0].ISP != "" {
		t.Fatalf("unmapped CJK leaked in en = exit %q / resolver %q", cjkNoASN.Exit.Network, cjkNoASN.Resolvers[0].ISP)
	}

	enWithCNASN := EvaluateWithCatalog(Input{
		Exit:           &Exit{IP: "203.0.113.9", Country: "US", Network: "DMIT", ASN: "AS906", Type: "hosting"},
		Resolvers:      []Resolver{{IP: "192.0.2.79", Country: "CN", ISP: "Shanghai Network", ASN: "AS4812"}},
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "zh")
	if enWithCNASN.Resolvers[0].ISP != "中国电信" {
		t.Fatalf("AS4812 in zh = %q, want 中国电信", enWithCNASN.Resolvers[0].ISP)
	}

	hostingAndPCH := EvaluateWithCatalog(Input{
		Exit: &Exit{IP: "203.0.113.10", Country: "US", Network: "DMIT", ASN: "AS906", Type: "hosting"},
		Resolvers: []Resolver{
			{IP: "198.51.100.1", Country: "JP", ISP: "xTom Japan Corporation", ASN: "AS3258"},
			{IP: "198.51.100.2", Country: "US", ISP: "Packet Clearing House Inc.", ASN: "AS3856"},
			{IP: "198.51.100.3", Country: "US", ISP: "Eons Data Communications Limited", ASN: "AS138997"},
			{IP: "198.51.100.4", Country: "JP", ISP: "Misaka Network Inc.", ASN: "AS57695"},
			{IP: "198.51.100.5", Country: "US", ISP: "Level 3 Parent LLC", ASN: "AS3356"},
		},
		ObservedRounds: 3,
		TotalRounds:    3,
	}, cat, "en")
	if hostingAndPCH.Verdict.State != "clear" || hostingAndPCH.Verdict.Reason != "public-or-hosting-only" {
		t.Fatalf("hosting/PCH resolvers got %+v, want clear/public-or-hosting-only", hostingAndPCH.Verdict)
	}
	if hostingAndPCH.Resolvers[1].NetworkType != "public" || hostingAndPCH.Resolvers[1].ISP != "Quad9" {
		t.Fatalf("PCH AS3856 normalized = %+v, want public/Quad9", hostingAndPCH.Resolvers[1])
	}
}
