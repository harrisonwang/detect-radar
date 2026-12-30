package builder

import (
	"fmt"
	"io"
	"net"
	"net/netip"
	"sort"

	"github.com/maxmind/mmdbwriter"
	"github.com/maxmind/mmdbwriter/mmdbtype"
)

const Version = "1.0.0"

type Record struct {
	Country      string `maxminddb:"country"`
	Province     string `maxminddb:"province"`
	City         string `maxminddb:"city"`
	ISP          string `maxminddb:"isp"`
	NetworkType  string `maxminddb:"network_type"`
	OverrideGeo  bool   `maxminddb:"override_geo"`
	ProvinceOnly bool   `maxminddb:"province_only"`
	LockProvince bool   `maxminddb:"lock_province"`
	HQGuard      bool   `maxminddb:"hq_guard"`
	Source       string `maxminddb:"source"`
}

func (r Record) toMMDBMap() mmdbtype.Map {
	m := mmdbtype.Map{}
	if r.Country != "" {
		m["country"] = mmdbtype.String(r.Country)
	}
	if r.Province != "" {
		m["province"] = mmdbtype.String(r.Province)
	}
	if r.City != "" {
		m["city"] = mmdbtype.String(r.City)
	}
	if r.ISP != "" {
		m["isp"] = mmdbtype.String(r.ISP)
	}
	if r.NetworkType != "" {
		m["network_type"] = mmdbtype.String(r.NetworkType)
	}
	if r.OverrideGeo {
		m["override_geo"] = mmdbtype.Bool(true)
	}
	if r.ProvinceOnly {
		m["province_only"] = mmdbtype.Bool(true)
	}
	if r.LockProvince {
		m["lock_province"] = mmdbtype.Bool(true)
	}
	if r.HQGuard {
		m["hq_guard"] = mmdbtype.Bool(true)
	}
	if r.Source != "" {
		m["source"] = mmdbtype.String(r.Source)
	}
	return m
}

type BuildInput struct {
	APNIC      *APNICData
	ASNReader  *ASNReader
	CityMMDBs  []*CityMMDBReader
	IP2Region  *IP2RegionReader
	ZXIPv6     []ZXIPv6Rule
	BuildEpoch int64
}

type BuildStats struct {
	RootGuards      int
	ZXIPv6Inserted  int
	CarrierSlots    int
	BGPASNInserted  int
	APNICV6Inserted int
	TotalInsertions int
	ProvincialASNs  int
}

var (
	ctMobilePool    = netip.MustParsePrefix("240e:400::/24")
	ctBroadbandPool = netip.MustParsePrefix("240e:300::/24")
	cmMobilePool    = netip.MustParsePrefix("2409:8900::/24")
	cmBroadbandPool = netip.MustParsePrefix("2409:8a00::/24")
	cuMobilePool    = netip.MustParsePrefix("2408:8400::/24")
	cuBroadbandPool = netip.MustParsePrefix("2408:8200::/24")
)

func isCarrierMobilePool(addr netip.Addr) bool {
	return ctMobilePool.Contains(addr) || cmMobilePool.Contains(addr) || cuMobilePool.Contains(addr)
}

func isCarrierBroadbandPool(addr netip.Addr) bool {
	return ctBroadbandPool.Contains(addr) || cmBroadbandPool.Contains(addr) || cuBroadbandPool.Contains(addr)
}

func defaultCarrierISP(addr netip.Addr) string {
	switch {
	case netip.MustParsePrefix("240e::/18").Contains(addr):
		return "中国电信"
	case netip.MustParsePrefix("2409:8000::/20").Contains(addr):
		return "中国移动"
	case netip.MustParsePrefix("2408:8000::/20").Contains(addr):
		return "中国联通"
	case netip.MustParsePrefix("240a:4000::/21").Contains(addr):
		return "中国广电"
	case netip.MustParsePrefix("240c::/28").Contains(addr), netip.MustParsePrefix("2001:da8::/32").Contains(addr):
		return "教育网"
	default:
		return ""
	}
}

func prefixToIPNet(pfx netip.Prefix) *net.IPNet {
	pfx = pfx.Masked()
	if pfx.Addr().Is4() {
		a := pfx.Addr().As4()
		return &net.IPNet{
			IP:   net.IP(a[:]),
			Mask: net.CIDRMask(pfx.Bits(), 32),
		}
	}
	a := pfx.Addr().As16()
	return &net.IPNet{
		IP:   net.IP(a[:]),
		Mask: net.CIDRMask(pfx.Bits(), 128),
	}
}

func BuildMMDB(in BuildInput, w io.Writer) (*BuildStats, error) {
	opts := mmdbwriter.Options{
		DatabaseType: "DetectRadar-CN-Geo",
		Description: map[string]string{
			"en": "DetectRadar China IPv4/IPv6 Geo Calibration Database",
			"zh": "DetectRadar 中国双栈地理校准库",
		},
		IPVersion:  6,
		RecordSize: 28,
		BuildEpoch: in.BuildEpoch,
	}
	tree, err := mmdbwriter.New(opts)
	if err != nil {
		return nil, fmt.Errorf("init mmdb tree: %w", err)
	}

	stats := &BuildStats{}
	if in.APNIC != nil {
		stats.ProvincialASNs = len(in.APNIC.ASNProvinces)
	}

	type stagedEntry struct {
		pfx      netip.Prefix
		priority int
		rec      Record
	}
	var staged []stagedEntry
	stage := func(pfx netip.Prefix, priority int, rec Record) {
		if !pfx.IsValid() {
			return
		}
		staged = append(staged, stagedEntry{pfx: pfx.Masked(), priority: priority, rec: rec})
	}

	zxBroadCovers := stageRootAndZXTiers(in, stage, stats)
	stageCarrierSlots(in, zxBroadCovers, stage, stats)
	if err := stageBGPAndAPNICRules(in, stage, stats); err != nil {
		return nil, err
	}

	// Strictly insert shortest -> longest prefix so broad prefixes never wipe more-specific children.
	sort.SliceStable(staged, func(i, j int) bool {
		if staged[i].pfx.Bits() != staged[j].pfx.Bits() {
			return staged[i].pfx.Bits() < staged[j].pfx.Bits()
		}
		return staged[i].priority < staged[j].priority
	})

	for _, e := range staged {
		if err := tree.Insert(prefixToIPNet(e.pfx), e.rec.toMMDBMap()); err != nil {
			return nil, fmt.Errorf("insert %s: %w", e.pfx.String(), err)
		}
		stats.TotalInsertions++
	}

	if _, err := tree.WriteTo(w); err != nil {
		return nil, fmt.Errorf("write mmdb: %w", err)
	}
	return stats, nil
}
