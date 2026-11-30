package builder

import (
	"bytes"
	"encoding/binary"
	"net/netip"
	"os"
	"path/filepath"
	"testing"

	"github.com/oschwald/maxminddb-golang/v2"
)

func TestCanonicalProvinceAndStrictDetect(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"湖南", "湖南省"},
		{"湖南省", "湖南省"},
		{"Hunan", "湖南省"},
		{"Shaanxi", "陕西省"},
		{"Shanxi", "山西省"},
		{"Inner Mongolia", "内蒙古自治区"},
		{"内蒙古区", "内蒙古自治区"},
		{"Guangxi", "广西壮族自治区"},
		{"Hong Kong", ""},
		{"香港特别行政区", ""},
		{"台湾省", ""},
	}
	for _, tc := range cases {
		if got := CanonicalProvince(tc.in); got != tc.want {
			t.Errorf("CanonicalProvince(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	if got := DetectStrictProvince("CHINANET-BACKBONE", []string{"No.31,Jin-rong Street, Beijing 100032"}); got != "" {
		t.Errorf("HQ mailing address leaked as province: %q", got)
	}
	if got := DetectStrictProvince("CMNET-Hunan-AP", []string{"China Mobile Hunan Province Network"}); got != "湖南省" {
		t.Errorf("CMNET-Hunan-AP = %q, want 湖南省", got)
	}
	if got := DetectStrictProvince("CHINA169-BJ", []string{"China Unicom Beijing Province Network"}); got != "北京市" {
		t.Errorf("CHINA169-BJ = %q, want 北京市", got)
	}
	if got := DetectStrictProvince("ALIBABA-CN-NET", []string{"Hangzhou, Zhejiang, China"}); got != "" {
		t.Errorf("cloud ASN should be excluded, got %q", got)
	}
}

func TestLoadAPNICAndBuildMMDB(t *testing.T) {
	dir := t.TempDir()
	autPath := filepath.Join(dir, "aut-num.txt")
	inet6Path := filepath.Join(dir, "inet6num.txt")
	route6Path := filepath.Join(dir, "route6.txt")

	autContent := `aut-num:        AS4134
as-name:        CHINANET-BACKBONE
descr:          No.31,Jin-rong Street, Beijing 100032
country:        CN

aut-num:        AS56047
as-name:        CMNET-HUNAN-AP
descr:          China Mobile Hunan Province Network
country:        CN

aut-num:        AS4812
as-name:        CHINANET-SH-AP
descr:          China Telecom Shanghai Province Network
country:        CN
`
	inet6Content := `inet6num:       240e:400::/24
netname:        CT-IPV6-MOBILE-ADDRESS
descr:          Chinatelecom IPv6 address for mobile
country:        CN

inet6num:       240e:16::/31
netname:        CHINANET-SC-IPv6-USER-ADDRESS
descr:          CHINANET Sichuan province network
country:        CN
`
	route6Content := `route6:         2408:822a:9200::/39
descr:          CNC Group CHINA169 Neimeng Province Network
origin:         AS4837

route6:         240e:404::/32
descr:          China Telecom Shanghai Mobile
origin:         AS4812
`
	for path, body := range map[string]string{
		autPath:    autContent,
		inet6Path:  inet6Content,
		route6Path: route6Content,
	} {
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
	}

	apnic, err := LoadAPNIC(autPath, inet6Path, route6Path)
	if err != nil {
		t.Fatalf("LoadAPNIC: %v", err)
	}
	if _, exists := apnic.ASNProvinces[4134]; exists {
		t.Fatal("nationwide backbone AS4134 must not be indexed as single-province")
	}
	if meta := apnic.ASNProvinces[56047]; meta.Province != "湖南省" || meta.ISP != "中国移动" {
		t.Fatalf("AS56047 meta = %+v, want 湖南省/中国移动", meta)
	}

	var buf bytes.Buffer
	stats, err := BuildMMDB(BuildInput{
		APNIC:      apnic,
		BuildEpoch: 1700000000,
	}, &buf)
	if err != nil {
		t.Fatalf("BuildMMDB: %v", err)
	}
	if stats.RootGuards == 0 || stats.APNICV6Inserted == 0 {
		t.Fatalf("unexpected stats: %+v", stats)
	}

	reader, err := maxminddb.OpenBytes(buf.Bytes())
	if err != nil {
		t.Fatalf("OpenBytes: %v", err)
	}
	defer reader.Close()

	lookup := func(ip string) (Record, bool) {
		var rec Record
		res := reader.Lookup(netip.MustParseAddr(ip))
		if !res.Found() {
			return rec, false
		}
		if err := res.Decode(&rec); err != nil {
			t.Fatalf("decode %s: %v", ip, err)
		}
		return rec, true
	}

	// Uncovered China Telecom mobile IPv6 must hit HQ guard (Province="", OverrideGeo=true, mobile)
	rec, ok := lookup("240e:469:ea19:162c:e870:2e57:261f:6f31")
	if !ok || !rec.OverrideGeo || !rec.ProvinceOnly || rec.Province != "" || rec.NetworkType != "mobile" || rec.ISP != "中国电信" {
		t.Fatalf("240e:469 guard mismatch: ok=%v rec=%+v", ok, rec)
	}

	// Unicom 2408:822a::/32 derived from APNIC route6 sub-prefix must mirror 100% onto 2408:842a::/32 mobile!
	recMob, ok := lookup("2408:842a::1234")
	if !ok || recMob.Province != "内蒙古自治区" || !recMob.OverrideGeo || !recMob.ProvinceOnly || recMob.NetworkType != "mobile" {
		t.Fatalf("2408:842a homomorphic mismatch: ok=%v rec=%+v", ok, recMob)
	}

	// Specific APNIC inet6num 240e:16::/31 -> 四川省
	recSC, ok := lookup("240e:16:1234::1")
	if !ok || recSC.Province != "四川省" || !recSC.LockProvince {
		t.Fatalf("240e:16 mismatch: ok=%v rec=%+v", ok, recSC)
	}

	// Non-CN IP must NOT match
	if _, found := lookup("8.8.8.8"); found {
		t.Fatal("8.8.8.8 must not exist in cn-geo.mmdb")
	}
}

func TestLoadZXIPv6MergingAndBuild(t *testing.T) {
	// Synthesize a tiny valid ZX ipv6wry.db with 3 ranges:
	//   240e:469:0000:: - 240e:469:7fff:ffff:: -> 中国\t湖南省 | 中国电信CTNET网络
	//   240e:469:8000:: - 240e:469:ffff:ffff:: -> 中国\t湖南省 | 中国电信CTNET网络 (should merge into 240e:469::/32!)
	//   240e:46a::      - ...                  -> Sentinel
	dir := t.TempDir()
	zxPath := filepath.Join(dir, "ipv6wry.db")

	var data bytes.Buffer
	header := make([]byte, 24)
	copy(header[:4], "IPDB")
	header[6] = 3 // offLen
	header[7] = 8 // ipLen
	data.Write(header)

	rec1Off := uint32(data.Len())
	data.WriteString("中国\t湖南省\x00中国电信CTNET网络\x00")
	rec2Off := uint32(data.Len())
	data.WriteString("中国\t香港特别行政区\x00电讯盈科\x00")

	idxStart := uint64(data.Len())
	writeEntry := func(hi uint64, off uint32) {
		var b [11]byte
		binary.LittleEndian.PutUint64(b[:8], hi)
		b[8] = byte(off)
		b[9] = byte(off >> 8)
		b[10] = byte(off >> 16)
		data.Write(b[:])
	}
	writeEntry(0x240e046900000000, rec1Off)
	writeEntry(0x240e046980000000, rec1Off)
	writeEntry(0x240e046a00000000, rec2Off)
	writeEntry(0x240e046b00000000, rec2Off)

	raw := data.Bytes()
	binary.LittleEndian.PutUint64(raw[8:16], 4)
	binary.LittleEndian.PutUint64(raw[16:24], idxStart)
	if err := os.WriteFile(zxPath, raw, 0o644); err != nil {
		t.Fatalf("write zx: %v", err)
	}

	rules, err := LoadZXIPv6(zxPath)
	if err != nil {
		t.Fatalf("LoadZXIPv6: %v", err)
	}
	if len(rules) != 1 {
		t.Fatalf("expected 1 merged mainland rule (excluding HK), got %d: %+v", len(rules), rules)
	}
	if rules[0].Prefix.String() != "240e:469::/32" || rules[0].Province != "湖南省" || rules[0].NetworkType != "mobile" || rules[0].ISP != "中国电信" {
		t.Fatalf("unexpected merged rule: %+v", rules[0])
	}

	var mmdbBuf bytes.Buffer
	if _, err := BuildMMDB(BuildInput{ZXIPv6: rules, BuildEpoch: 1700000000}, &mmdbBuf); err != nil {
		t.Fatalf("BuildMMDB: %v", err)
	}
	reader, err := maxminddb.OpenBytes(mmdbBuf.Bytes())
	if err != nil {
		t.Fatalf("OpenBytes: %v", err)
	}
	defer reader.Close()

	var rec Record
	res := reader.Lookup(netip.MustParseAddr("240e:469:ea19:162c:e870:2e57:261f:6f31"))
	if !res.Found() || res.Decode(&rec) != nil {
		t.Fatalf("expected match for 240e:469::, found=%v", res.Found())
	}
	if rec.Province != "湖南省" || !rec.OverrideGeo || !rec.ProvinceOnly || rec.NetworkType != "mobile" {
		t.Fatalf("240e:469 with ZX layer mismatch: %+v", rec)
	}
}

func TestDetectZXNetworkType_AvoidsGeoCloudFalsePositivesAndExtractsBusiness(t *testing.T) {
	const neutralHi uint64 = 0x240e000100000000
	cases := []struct {
		name    string
		hi      uint64
		country string
		area    string
		want    string
	}{
		{"yunnan metro not idc", neutralHi, "中国\t云南省", "中国联通城域网", ""},
		{"yunxiao leased line is business", neutralHi, "中国\t福建省\t漳州市\t云霄县", "中国电信政企专线", "business"},
		{"jinyun leased line is business", neutralHi, "中国\t浙江省\t丽水市\t缙云县", "中国电信政企专线", "business"},
		{"telecom cloud is idc", neutralHi, "中国\t北京市", "中国电信股份有限公司云计算分公司", "idc"},
		{"telecom idc is idc", neutralHi, "中国\t广东省\t深圳市", "中国电信IDC", "idc"},
		{"yunnan university is education", neutralHi, "中国\t云南省\t昆明市", "云南大学", "education"},
		{"cmcc broadband pool overrides", 0x24098a0000000000, "中国\t广东省", "中国移动", "broadband"},
		{"cmcc mobile pool overrides", 0x2409890000000000, "中国\t广东省", "中国移动", "mobile"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := detectZXNetworkType(tc.hi, tc.country, tc.area); got != tc.want {
				t.Errorf("detectZXNetworkType(%q, %q) = %q, want %q", tc.country, tc.area, got, tc.want)
			}
		})
	}
}
