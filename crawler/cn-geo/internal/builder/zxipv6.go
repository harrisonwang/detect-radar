package builder

import (
	"encoding/binary"
	"fmt"
	"net/netip"
	"os"
	"strings"

	"go4.org/netipx"
)

type ZXIPv6Rule struct {
	Prefix      netip.Prefix
	Province    string
	ISP         string
	NetworkType string
}

type zxFile struct {
	data     []byte
	offLen   int
	ipLen    int
	recCount uint64
	idxStart uint64
}

func LoadZXIPv6(path string) ([]ZXIPv6Rule, error) {
	if path == "" {
		return nil, nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read zx ipv6 db %s: %w", path, err)
	}
	if len(b) < 24 || string(b[:4]) != "IPDB" {
		return nil, fmt.Errorf("invalid zx ipv6 db header: %s", path)
	}
	z := &zxFile{
		data:     b,
		offLen:   int(b[6]),
		ipLen:    int(b[7]),
		recCount: binary.LittleEndian.Uint64(b[8:16]),
		idxStart: binary.LittleEndian.Uint64(b[16:24]),
	}
	if z.ipLen <= 0 || z.ipLen > 8 || z.offLen <= 0 || z.offLen > 8 || z.recCount < 2 {
		return nil, fmt.Errorf("corrupt zx ipv6 db metadata: ipLen=%d offLen=%d count=%d", z.ipLen, z.offLen, z.recCount)
	}
	recSize := uint64(z.ipLen + z.offLen)
	if z.idxStart+z.recCount*recSize > uint64(len(b)) {
		return nil, fmt.Errorf("zx ipv6 db index out of bounds")
	}

	type mergedSpan struct {
		start64 uint64
		end64   uint64
		prov    string
		isp     string
		ntype   string
	}
	var spans []mergedSpan

	for i := uint64(0); i+1 < z.recCount; i++ {
		off := z.idxStart + i*recSize
		nextOff := off + recSize
		start64 := z.readInt(off, z.ipLen)
		nextStart64 := z.readInt(nextOff, z.ipLen)
		if nextStart64 <= start64 {
			continue
		}
		end64 := nextStart64 - 1
		recOff := z.readInt(off+uint64(z.ipLen), z.offLen)
		country, area := z.readRec(recOff)
		if !strings.Contains(country, "中国") {
			continue
		}
		prov := extractZXProvince(country)
		if prov == "" {
			continue
		}
		isp := DetectCarrierISP(country + " " + area)
		ntype := detectZXNetworkType(start64, country, area)

		if n := len(spans); n > 0 {
			prev := &spans[n-1]
			if prev.end64+1 == start64 &&
				prev.prov == prov &&
				prev.isp == isp &&
				prev.ntype == ntype &&
				(prev.start64>>40) == (end64>>40) {
				prev.end64 = end64
				continue
			}
		}
		spans = append(spans, mergedSpan{
			start64: start64,
			end64:   end64,
			prov:    prov,
			isp:     isp,
			ntype:   ntype,
		})
	}

	out := make([]ZXIPv6Rule, 0, len(spans))
	for _, sp := range spans {
		startAddr := u64ToIPv6(sp.start64, 0)
		endAddr := u64ToIPv6(sp.end64, ^uint64(0))
		r := netipx.IPRangeFrom(startAddr, endAddr)
		for _, pfx := range r.Prefixes() {
			if pfx.Bits() < 24 {
				continue
			}
			ntype := sp.ntype
			if isCarrierMobilePool(pfx.Addr()) {
				ntype = "mobile"
			}
			out = append(out, ZXIPv6Rule{
				Prefix:      pfx,
				Province:    sp.prov,
				ISP:         sp.isp,
				NetworkType: ntype,
			})
		}
	}
	return out, nil
}

func u64ToIPv6(hi, lo uint64) netip.Addr {
	var b [16]byte
	binary.BigEndian.PutUint64(b[:8], hi)
	binary.BigEndian.PutUint64(b[8:], lo)
	return netip.AddrFrom16(b)
}

func extractZXProvince(country string) string {
	for _, seg := range strings.Split(country, "\t") {
		seg = strings.TrimSpace(seg)
		if seg == "" || seg == "中国" {
			continue
		}
		if p := CanonicalProvince(seg); p != "" {
			return p
		}
	}
	return ""
}

func detectZXNetworkType(start64 uint64, country, area string) string {
	addr := u64ToIPv6(start64, 0)
	if isCarrierMobilePool(addr) {
		return "mobile"
	}
	if isCarrierBroadbandPool(addr) {
		return "broadband"
	}
	areaUpper := strings.ToUpper(area)
	countryUpper := strings.ToUpper(country)
	switch {
	case strings.Contains(area, "基站") || strings.Contains(area, "无线") ||
		strings.Contains(areaUpper, "CTNET") || strings.Contains(areaUpper, "CMNET") || strings.Contains(areaUpper, "3GNET"):
		return "mobile"
	case strings.Contains(area, "宽带"):
		return "broadband"
	case strings.Contains(area, "教育网") || strings.Contains(country, "教育网") ||
		strings.Contains(areaUpper, "CERNET") || strings.Contains(countryUpper, "CERNET") ||
		strings.Contains(area, "大学") || strings.Contains(area, "学院") || strings.Contains(area, "小学") || strings.Contains(area, "中学"):
		return "education"
	case strings.Contains(areaUpper, "IDC") || strings.Contains(area, "数据中心") ||
		strings.Contains(area, "云计算") || strings.Contains(area, "云主机") || strings.Contains(area, "云服务器") ||
		strings.Contains(area, "云存储") || strings.Contains(area, "云平台") ||
		strings.Contains(area, "阿里云") || strings.Contains(area, "腾讯云") || strings.Contains(area, "华为云") ||
		strings.Contains(area, "天翼云") || strings.Contains(area, "百度云") || strings.Contains(area, "金山云") ||
		strings.Contains(area, "京东云") || strings.Contains(area, "西云数据") || strings.Contains(area, "青云") ||
		strings.Contains(areaUpper, "UCLOUD"):
		return "idc"
	case strings.Contains(area, "政企") || strings.Contains(area, "专线"):
		return "business"
	default:
		return ""
	}
}

func (z *zxFile) readInt(off uint64, n int) uint64 {
	if off+uint64(n) > uint64(len(z.data)) {
		return 0
	}
	var v uint64
	for i := 0; i < n; i++ {
		v |= uint64(z.data[off+uint64(i)]) << uint(8*i)
	}
	return v
}

func (z *zxFile) readCStr(off uint64) (string, uint64) {
	if off >= uint64(len(z.data)) {
		return "", uint64(len(z.data))
	}
	end := off
	for end < uint64(len(z.data)) && z.data[end] != 0 {
		end++
	}
	return string(z.data[off:end]), end + 1
}

func (z *zxFile) readArea(off uint64) string {
	if off >= uint64(len(z.data)) {
		return ""
	}
	mode := z.data[off]
	if mode == 1 || mode == 2 {
		ptr := z.readInt(off+1, z.offLen)
		if ptr == 0 {
			return ""
		}
		s, _ := z.readCStr(ptr)
		return s
	}
	s, _ := z.readCStr(off)
	return s
}

func (z *zxFile) readRec(off uint64) (string, string) {
	if off >= uint64(len(z.data)) {
		return "", ""
	}
	mode := z.data[off]
	if mode == 1 {
		return z.readRec(z.readInt(off+1, z.offLen))
	}
	if mode == 2 {
		cPtr := z.readInt(off+1, z.offLen)
		c, _ := z.readCStr(cPtr)
		a := z.readArea(off + 1 + uint64(z.offLen))
		return c, a
	}
	c, next := z.readCStr(off)
	a := z.readArea(next)
	return c, a
}
