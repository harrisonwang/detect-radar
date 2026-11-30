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
		staged = append(staged, stagedEntry{
			pfx:      pfx.Masked(),
			priority: priority,
			rec:      rec,
		})
	}

	// Tier 1: Coarse CN IPv6 carrier root guards
	rootGuards := []struct {
		cidr string
		rec  Record
	}{
		{"240e::/18", Record{Country: "CN", ISP: "中国电信", HQGuard: true, Source: "carrier_root"}},
		{"2409:8000::/20", Record{Country: "CN", ISP: "中国移动", HQGuard: true, Source: "carrier_root"}},
		{"2408:8000::/20", Record{Country: "CN", ISP: "中国联通", HQGuard: true, Source: "carrier_root"}},
		{"240a:4000::/21", Record{Country: "CN", ISP: "中国广电", HQGuard: true, Source: "carrier_root"}},
		{"240e:300::/24", Record{Country: "CN", ISP: "中国电信", NetworkType: "broadband", HQGuard: true, Source: "apnic_carrier"}},
		{"240e:400::/24", Record{Country: "CN", ISP: "中国电信", NetworkType: "mobile", OverrideGeo: true, ProvinceOnly: true, Source: "apnic_hq_guard"}},
		{"2409:8a00::/24", Record{Country: "CN", ISP: "中国移动", NetworkType: "broadband", HQGuard: true, Source: "carrier_pool"}},
		{"2409:8900::/24", Record{Country: "CN", ISP: "中国移动", NetworkType: "mobile", OverrideGeo: true, ProvinceOnly: true, Source: "carrier_hq_guard"}},
		{"2408:8200::/24", Record{Country: "CN", ISP: "中国联通", NetworkType: "broadband", HQGuard: true, Source: "carrier_pool"}},
		{"2408:8400::/24", Record{Country: "CN", ISP: "中国联通", NetworkType: "mobile", OverrideGeo: true, ProvinceOnly: true, Source: "carrier_hq_guard"}},
		{"240c::/28", Record{Country: "CN", ISP: "教育网", NetworkType: "education", HQGuard: true, Source: "carrier_root"}},
		{"2001:da8::/32", Record{Country: "CN", ISP: "教育网", NetworkType: "education", HQGuard: true, Source: "carrier_root"}},
	}
	for _, g := range rootGuards {
		stage(netip.MustParsePrefix(g.cidr), 10, g.rec)
		stats.RootGuards++
	}

	// Tier 2: Optional ZX IPv6 provincial base
	var zxBroadCovers []netip.Prefix
	for _, r := range in.ZXIPv6 {
		if r.Prefix.Bits() <= 32 {
			zxBroadCovers = append(zxBroadCovers, r.Prefix.Masked())
		}
		isp := r.ISP
		if isp == "" {
			isp = defaultCarrierISP(r.Prefix.Addr())
		}
		rec := Record{
			Country:     "CN",
			Province:    r.Province,
			ISP:         isp,
			NetworkType: r.NetworkType,
			Source:      "zx_ipv6",
		}
		if r.NetworkType == "mobile" || isCarrierMobilePool(r.Prefix.Addr()) {
			rec.NetworkType = "mobile"
			rec.OverrideGeo = true
			rec.ProvinceOnly = true
		} else {
			rec.LockProvince = true
		}
		stage(r.Prefix, 35, rec)
		stats.ZXIPv6Inserted++
	}
	zxCoversSlot := func(slot netip.Prefix) bool {
		sample := slotSampleAddr(slot)
		for _, zp := range zxBroadCovers {
			if zp.Contains(sample) {
				return true
			}
		}
		return false
	}

	// Index APNIC v6 provincial rules by /32 slot for fast slot aggregation
	apnicSlotProv := buildAPNICSlotProvinceIndex(in.APNIC)

	// Tier 3: Carrier /32 slot inference + 100%-verified Mobile/Unicom homomorphic broadband->mobile derivation
	for slot := 0; slot < 256; slot++ {
		bbPfx := netip.MustParsePrefix(fmt.Sprintf("2409:8a%02x::/32", slot))
		mobPfx := netip.MustParsePrefix(fmt.Sprintf("2409:89%02x::/32", slot))
		if zxCoversSlot(bbPfx) && zxCoversSlot(mobPfx) {
			continue
		}
		prov := inferHomomorphicSlotProvince(in, apnicSlotProv, bbPfx, mobPfx)
		if prov == "" {
			continue
		}
		if !zxCoversSlot(bbPfx) {
			stage(bbPfx, 20, Record{
				Country:      "CN",
				Province:     prov,
				ISP:          "中国移动",
				NetworkType:  "broadband",
				LockProvince: true,
				Source:       "carrier_slot",
			})
			stats.CarrierSlots++
		}
		if !zxCoversSlot(mobPfx) {
			stage(mobPfx, 20, Record{
				Country:      "CN",
				Province:     prov,
				ISP:          "中国移动",
				NetworkType:  "mobile",
				OverrideGeo:  true,
				ProvinceOnly: true,
				Source:       "carrier_homomorphic",
			})
			stats.CarrierSlots++
		}
	}

	for slot := 0; slot < 256; slot++ {
		bbPfx := netip.MustParsePrefix(fmt.Sprintf("2408:82%02x::/32", slot))
		mobPfx := netip.MustParsePrefix(fmt.Sprintf("2408:84%02x::/32", slot))
		if zxCoversSlot(bbPfx) && zxCoversSlot(mobPfx) {
			continue
		}
		prov := inferHomomorphicSlotProvince(in, apnicSlotProv, bbPfx, mobPfx)
		if prov == "" {
			continue
		}
		if !zxCoversSlot(bbPfx) {
			stage(bbPfx, 20, Record{
				Country:      "CN",
				Province:     prov,
				ISP:          "中国联通",
				NetworkType:  "broadband",
				LockProvince: true,
				Source:       "carrier_slot",
			})
			stats.CarrierSlots++
		}
		if !zxCoversSlot(mobPfx) {
			stage(mobPfx, 20, Record{
				Country:      "CN",
				Province:     prov,
				ISP:          "中国联通",
				NetworkType:  "mobile",
				OverrideGeo:  true,
				ProvinceOnly: true,
				Source:       "carrier_homomorphic",
			})
			stats.CarrierSlots++
		}
	}

	for slot := 0; slot < 256; slot++ {
		bbPfx := netip.MustParsePrefix(fmt.Sprintf("240e:3%02x::/32", slot))
		if !zxCoversSlot(bbPfx) {
			if prov := inferTelecomSlotProvince(in, apnicSlotProv, bbPfx, false); prov != "" {
				stage(bbPfx, 20, Record{
					Country:      "CN",
					Province:     prov,
					ISP:          "中国电信",
					NetworkType:  "broadband",
					LockProvince: true,
					Source:       "carrier_slot",
				})
				stats.CarrierSlots++
			}
		}

		mobPfx := netip.MustParsePrefix(fmt.Sprintf("240e:4%02x::/32", slot))
		if !zxCoversSlot(mobPfx) {
			if prov := inferTelecomSlotProvince(in, apnicSlotProv, mobPfx, true); prov != "" {
				stage(mobPfx, 20, Record{
					Country:      "CN",
					Province:     prov,
					ISP:          "中国电信",
					NetworkType:  "mobile",
					OverrideGeo:  true,
					ProvinceOnly: true,
					Source:       "carrier_slot",
				})
				stats.CarrierSlots++
			}
		}
	}

	// Tier 4: Fresh BGP Provincial ASN prefixes (IPv4 & IPv6)
	if in.ASNReader != nil && in.APNIC != nil && len(in.APNIC.ASNProvinces) > 0 {
		err := in.ASNReader.ForEachPrefix(func(pfx netip.Prefix, asn uint32) {
			meta, ok := in.APNIC.ASNProvinces[asn]
			if !ok || meta.Province == "" {
				return
			}
			if pfx.Addr().Is4() && pfx.Bits() < 8 {
				return
			}
			if pfx.Addr().Is6() && pfx.Bits() < 24 {
				return
			}
			isp := meta.ISP
			if isp == "" && pfx.Addr().Is6() {
				isp = defaultCarrierISP(pfx.Addr())
			}
			rec := Record{
				Country:  "CN",
				Province: meta.Province,
				ISP:      isp,
				Source:   "bgp_asn",
			}
			if pfx.Addr().Is6() && isCarrierMobilePool(pfx.Addr()) {
				rec.NetworkType = "mobile"
				rec.OverrideGeo = true
				rec.ProvinceOnly = true
			} else {
				if pfx.Addr().Is6() && isCarrierBroadbandPool(pfx.Addr()) {
					rec.NetworkType = "broadband"
				}
				rec.LockProvince = true
			}
			stage(pfx, 30, rec)
			stats.BGPASNInserted++
		})
		if err != nil {
			return nil, fmt.Errorf("iterate asn mmdb: %w", err)
		}
	}

	// Tier 5: Specific APNIC inet6num & route6 provincial objects
	if in.APNIC != nil && len(in.APNIC.V6Rules) > 0 {
		for _, r := range in.APNIC.V6Rules {
			if r.Province == "" || r.Prefix.Bits() < 28 {
				continue
			}
			isp := r.ISP
			if isp == "" {
				isp = defaultCarrierISP(r.Prefix.Addr())
			}
			ntype := r.NetworkType
			if ntype == "" {
				if isCarrierMobilePool(r.Prefix.Addr()) {
					ntype = "mobile"
				} else if isCarrierBroadbandPool(r.Prefix.Addr()) {
					ntype = "broadband"
				}
			}
			rec := Record{
				Country:     "CN",
				Province:    r.Province,
				ISP:         isp,
				NetworkType: ntype,
				Source:      r.Source,
			}
			if ntype == "mobile" || isCarrierMobilePool(r.Prefix.Addr()) {
				rec.NetworkType = "mobile"
				rec.OverrideGeo = true
				rec.ProvinceOnly = true
			} else {
				rec.LockProvince = true
			}
			prio := 25
			if r.Source == "apnic_inet6num" {
				prio = 32
			}
			stage(r.Prefix, prio, rec)
			stats.APNICV6Inserted++
		}
	}

	// Strictly insert shortest -> longest prefix so broad prefixes NEVER wipe more-specific children;
	// at equal prefix length, higher priority wins.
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

func buildAPNICSlotProvinceIndex(apnic *APNICData) map[netip.Prefix]string {
	if apnic == nil {
		return nil
	}
	buckets := make(map[netip.Prefix]map[string]int)
	for _, r := range apnic.V6Rules {
		if r.Province == "" || r.Prefix.Bits() < 32 {
			continue
		}
		p32, err := r.Prefix.Addr().Prefix(32)
		if err != nil {
			continue
		}
		if buckets[p32] == nil {
			buckets[p32] = make(map[string]int)
		}
		buckets[p32][r.Province]++
	}
	out := make(map[netip.Prefix]string, len(buckets))
	for p32, counts := range buckets {
		if len(counts) == 1 {
			for prov := range counts {
				out[p32] = prov
			}
		}
	}
	return out
}

func slotSampleAddr(pfx netip.Prefix) netip.Addr {
	b := pfx.Addr().As16()
	b[15] = 1
	return netip.AddrFrom16(b)
}

func bgpSlotProvince(in BuildInput, pfx netip.Prefix) string {
	if in.ASNReader == nil || in.APNIC == nil {
		return ""
	}
	asn := in.ASNReader.LookupASN(slotSampleAddr(pfx))
	if asn == 0 {
		return ""
	}
	return in.APNIC.ASNProvinces[asn].Province
}

func inferHomomorphicSlotProvince(in BuildInput, apnicSlots map[netip.Prefix]string, bbPfx, mobPfx netip.Prefix) string {
	if p := apnicSlots[bbPfx]; p != "" {
		return p
	}
	if p := apnicSlots[mobPfx]; p != "" {
		return p
	}
	if p := bgpSlotProvince(in, bbPfx); p != "" {
		return p
	}
	if p := bgpSlotProvince(in, mobPfx); p != "" {
		return p
	}
	return consensusBroadbandSlotProvince(in, bbPfx)
}

func inferTelecomSlotProvince(in BuildInput, apnicSlots map[netip.Prefix]string, pfx netip.Prefix, mobile bool) string {
	if p := apnicSlots[pfx]; p != "" {
		return p
	}
	if p := bgpSlotProvince(in, pfx); p != "" {
		return p
	}
	if mobile {
		return corroboratedNonHQProvince(in, pfx)
	}
	return consensusBroadbandSlotProvince(in, pfx)
}

func consensusBroadbandSlotProvince(in BuildInput, pfx netip.Prefix) string {
	addr := slotSampleAddr(pfx)
	var xdbProv string
	if in.IP2Region != nil {
		xdbProv = in.IP2Region.LookupProvince(addr).Province
	}
	mmdbVotes := map[string]int{}
	for _, c := range in.CityMMDBs {
		if v := c.LookupProvince(addr); v.Country == "CN" && v.Province != "" {
			mmdbVotes[v.Province]++
		}
	}
	if xdbProv != "" && !IsHQPoisonProvince(xdbProv) {
		return xdbProv
	}
	if xdbProv != "" && mmdbVotes[xdbProv] > 0 {
		return xdbProv
	}
	for prov, count := range mmdbVotes {
		if !IsHQPoisonProvince(prov) && count >= 2 {
			return prov
		}
	}
	return ""
}

func corroboratedNonHQProvince(in BuildInput, pfx netip.Prefix) string {
	addr := slotSampleAddr(pfx)
	counts := map[string]int{}
	if in.IP2Region != nil {
		if p := in.IP2Region.LookupProvince(addr).Province; p != "" && !IsHQPoisonProvince(p) {
			counts[p]++
		}
	}
	for _, c := range in.CityMMDBs {
		if v := c.LookupProvince(addr); v.Country == "CN" && v.Province != "" && !IsHQPoisonProvince(v.Province) {
			counts[v.Province]++
		}
	}
	bestProv := ""
	bestCount := 0
	for p, n := range counts {
		if n > bestCount {
			bestProv = p
			bestCount = n
		}
	}
	if bestCount >= 2 {
		return bestProv
	}
	return ""
}
