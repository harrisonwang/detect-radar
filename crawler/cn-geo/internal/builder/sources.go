package builder

import (
	"fmt"
	"net/netip"
	"strings"

	"github.com/lionsoul2014/ip2region/binding/golang/xdb"
	"github.com/oschwald/maxminddb-golang/v2"
)

type CityVote struct {
	Country  string
	Province string
	ISP      string
}

type ASNReader struct {
	reader *maxminddb.Reader
}

type mmdbASNRecord struct {
	ASN uint32 `maxminddb:"autonomous_system_number"`
	Org string `maxminddb:"autonomous_system_organization"`
}

func OpenASNReader(path string) (*ASNReader, error) {
	if path == "" {
		return nil, nil
	}
	r, err := maxminddb.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open asn mmdb %s: %w", path, err)
	}
	return &ASNReader{reader: r}, nil
}

func (a *ASNReader) Close() error {
	if a == nil || a.reader == nil {
		return nil
	}
	return a.reader.Close()
}

func (a *ASNReader) LookupASN(addr netip.Addr) uint32 {
	if a == nil || a.reader == nil || !addr.IsValid() {
		return 0
	}
	var rec mmdbASNRecord
	res := a.reader.Lookup(addr)
	if !res.Found() || res.Decode(&rec) != nil {
		return 0
	}
	return rec.ASN
}

func (a *ASNReader) ForEachPrefix(fn func(pfx netip.Prefix, asn uint32)) error {
	if a == nil || a.reader == nil {
		return nil
	}
	for res := range a.reader.Networks() {
		if err := res.Err(); err != nil {
			return err
		}
		var rec mmdbASNRecord
		if err := res.Decode(&rec); err != nil || rec.ASN == 0 {
			continue
		}
		fn(res.Prefix(), rec.ASN)
	}
	return nil
}

type CityMMDBReader struct {
	reader *maxminddb.Reader
}

type mmdbCityRecord struct {
	Country struct {
		IsoCode string `maxminddb:"iso_code"`
	} `maxminddb:"country"`
	Subdivisions []struct {
		Names map[string]string `maxminddb:"names"`
	} `maxminddb:"subdivisions"`
}

func OpenCityMMDBReader(path string) (*CityMMDBReader, error) {
	if path == "" {
		return nil, nil
	}
	r, err := maxminddb.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open city mmdb %s: %w", path, err)
	}
	return &CityMMDBReader{reader: r}, nil
}

func (c *CityMMDBReader) Close() error {
	if c == nil || c.reader == nil {
		return nil
	}
	return c.reader.Close()
}

func (c *CityMMDBReader) LookupProvince(addr netip.Addr) CityVote {
	if c == nil || c.reader == nil || !addr.IsValid() {
		return CityVote{}
	}
	var rec mmdbCityRecord
	res := c.reader.Lookup(addr)
	if !res.Found() || res.Decode(&rec) != nil {
		return CityVote{}
	}
	if !strings.EqualFold(rec.Country.IsoCode, "CN") {
		return CityVote{Country: strings.ToUpper(rec.Country.IsoCode)}
	}
	var prov string
	if len(rec.Subdivisions) > 0 {
		if zh := rec.Subdivisions[0].Names["zh-CN"]; zh != "" {
			prov = CanonicalProvince(zh)
		}
		if prov == "" {
			prov = CanonicalProvince(rec.Subdivisions[0].Names["en"])
		}
	}
	return CityVote{Country: "CN", Province: prov}
}

type IP2RegionReader struct {
	v4 *xdb.Searcher
	v6 *xdb.Searcher
}

func OpenIP2RegionReader(v4Path, v6Path string) (*IP2RegionReader, error) {
	if v4Path == "" && v6Path == "" {
		return nil, nil
	}
	r := &IP2RegionReader{}
	if v4Path != "" {
		buf, err := xdb.LoadContentFromFile(v4Path)
		if err != nil {
			return nil, fmt.Errorf("load ip2region v4 %s: %w", v4Path, err)
		}
		s, err := xdb.NewWithBuffer(xdb.IPv4, buf)
		if err != nil {
			return nil, fmt.Errorf("init ip2region v4: %w", err)
		}
		r.v4 = s
	}
	if v6Path != "" {
		buf, err := xdb.LoadContentFromFile(v6Path)
		if err != nil {
			r.Close()
			return nil, fmt.Errorf("load ip2region v6 %s: %w", v6Path, err)
		}
		s, err := xdb.NewWithBuffer(xdb.IPv6, buf)
		if err != nil {
			r.Close()
			return nil, fmt.Errorf("init ip2region v6: %w", err)
		}
		r.v6 = s
	}
	return r, nil
}

func (r *IP2RegionReader) Close() error {
	if r == nil {
		return nil
	}
	if r.v4 != nil {
		r.v4.Close()
	}
	if r.v6 != nil {
		r.v6.Close()
	}
	return nil
}

func (r *IP2RegionReader) LookupProvince(addr netip.Addr) CityVote {
	if r == nil || !addr.IsValid() {
		return CityVote{}
	}
	var s *xdb.Searcher
	if addr.Is4() {
		s = r.v4
	} else {
		s = r.v6
	}
	if s == nil {
		return CityVote{}
	}
	raw, err := s.Search(addr.String())
	if err != nil || raw == "" {
		return CityVote{}
	}
	parts := strings.Split(raw, "|")
	if len(parts) < 4 || !strings.Contains(parts[0], "中国") {
		return CityVote{}
	}
	prov := CanonicalProvince(parts[1])
	isp := ""
	if p3 := strings.TrimSpace(parts[3]); p3 != "" && p3 != "0" {
		isp = DetectCarrierISP(p3)
	}
	return CityVote{Country: "CN", Province: prov, ISP: isp}
}
