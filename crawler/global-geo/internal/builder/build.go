package builder

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"sort"
	"strings"

	"github.com/maxmind/mmdbwriter"
	"github.com/maxmind/mmdbwriter/mmdbtype"
)

const Version = "1.0.0"

type Record struct {
	Country    string `maxminddb:"country"`
	RegionCode string `maxminddb:"region_code"`
	Region     string `maxminddb:"region"`
	City       string `maxminddb:"city"`
	Postal     string `maxminddb:"postal"`
	Source     string `maxminddb:"source"`
}

func (r Record) toMMDBMap() mmdbtype.Map {
	m := mmdbtype.Map{}
	if r.Country != "" {
		m["country"] = mmdbtype.String(r.Country)
	}
	if r.RegionCode != "" {
		m["region_code"] = mmdbtype.String(r.RegionCode)
	}
	if r.Region != "" {
		m["region"] = mmdbtype.String(r.Region)
	}
	if r.City != "" {
		m["city"] = mmdbtype.String(r.City)
	}
	if r.Postal != "" {
		m["postal"] = mmdbtype.String(r.Postal)
	}
	if r.Source != "" {
		m["source"] = mmdbtype.String(r.Source)
	}
	return m
}

type FetchOptions struct {
	HTTPClient   *http.Client
	UserAgent    string
	AllowPartial bool
	SkipVultr    bool
	SkipDO       bool
	SkipLinode   bool
	SkipAWS      bool
	SkipOracle   bool
	SkipGCP      bool
	ExtraFeeds   []string
}

type BuildInput struct {
	Entries    []FeedEntry
	BuildEpoch int64
}

type BuildStats struct {
	BySource        map[string]int
	SkippedCN       int
	SkippedInvalid  int
	TotalInsertions int
}

func FetchAllEntries(ctx context.Context, opts FetchOptions) ([]FeedEntry, error) {
	type sourceSpec struct {
		name     string
		url      string
		skip     bool
		priority int
		parse    func([]byte) ([]FeedEntry, error)
	}

	sources := []sourceSpec{
		{
			name: "aws", url: AWSIPRangesURL, skip: opts.SkipAWS, priority: 10,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseAWSIPRanges(b, 10) },
		},
		{
			name: "gcp", url: GCPIPRangesURL, skip: opts.SkipGCP, priority: 10,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseGCPIPRanges(b, 10) },
		},
		{
			name: "oracle", url: OracleIPRangesURL, skip: opts.SkipOracle, priority: 10,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseOracleIPRanges(b, 10) },
		},
		{
			name: "vultr", url: VultrGeofeedURL, skip: opts.SkipVultr, priority: 20,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseRFC8805CSV(bytes.NewReader(b), "vultr", 20) },
		},
		{
			name: "digitalocean", url: DigitalOceanGeofeedURL, skip: opts.SkipDO, priority: 20,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseRFC8805CSV(bytes.NewReader(b), "digitalocean", 20) },
		},
		{
			name: "linode", url: LinodeGeofeedURL, skip: opts.SkipLinode, priority: 20,
			parse: func(b []byte) ([]FeedEntry, error) { return ParseRFC8805CSV(bytes.NewReader(b), "linode", 20) },
		},
	}

	var all []FeedEntry
	succeeded := 0
	for _, src := range sources {
		if src.skip {
			continue
		}
		raw, err := fetchBytes(ctx, opts.HTTPClient, src.url, opts.UserAgent)
		if err != nil {
			if opts.AllowPartial {
				log.Printf("[global-geo] WARN fetch %s failed: %v", src.name, err)
				continue
			}
			return nil, fmt.Errorf("fetch %s: %w", src.name, err)
		}
		parsed, err := src.parse(raw)
		if err != nil {
			if opts.AllowPartial {
				log.Printf("[global-geo] WARN parse %s failed: %v", src.name, err)
				continue
			}
			return nil, fmt.Errorf("parse %s: %w", src.name, err)
		}
		log.Printf("[global-geo] loaded %-12s entries=%d", src.name, len(parsed))
		all = append(all, parsed...)
		succeeded++
	}

	for idx, extra := range opts.ExtraFeeds {
		target := strings.TrimSpace(extra)
		if target == "" {
			continue
		}
		raw, err := readFileOrURL(ctx, opts.HTTPClient, target, opts.UserAgent)
		if err != nil {
			if opts.AllowPartial {
				log.Printf("[global-geo] WARN extra feed %s failed: %v", target, err)
				continue
			}
			return nil, fmt.Errorf("load extra feed %s: %w", target, err)
		}
		srcName := fmt.Sprintf("geofeed-%d", idx+1)
		parsed, err := ParseRFC8805CSV(bytes.NewReader(raw), srcName, 30)
		if err != nil {
			if opts.AllowPartial {
				log.Printf("[global-geo] WARN parse extra feed %s failed: %v", target, err)
				continue
			}
			return nil, fmt.Errorf("parse extra feed %s: %w", target, err)
		}
		log.Printf("[global-geo] loaded %-12s (%s) entries=%d", srcName, target, len(parsed))
		all = append(all, parsed...)
		succeeded++
	}

	if succeeded == 0 {
		return nil, fmt.Errorf("no global-geo sources loaded")
	}
	return all, nil
}

func isValidPublicPrefix(pfx netip.Prefix) bool {
	if !pfx.IsValid() {
		return false
	}
	addr := pfx.Addr().Unmap()
	if !addr.IsGlobalUnicast() || addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsMulticast() {
		return false
	}
	if addr.Is4() && pfx.Bits() < 8 {
		return false
	}
	if addr.Is6() && pfx.Bits() < 16 {
		return false
	}
	return true
}

func prefixToIPNet(pfx netip.Prefix) *net.IPNet {
	pfx = pfx.Masked()
	if pfx.Addr().Is4() {
		a := pfx.Addr().As4()
		return &net.IPNet{IP: net.IP(a[:]), Mask: net.CIDRMask(pfx.Bits(), 32)}
	}
	a := pfx.Addr().As16()
	return &net.IPNet{IP: net.IP(a[:]), Mask: net.CIDRMask(pfx.Bits(), 128)}
}

func BuildMMDB(in BuildInput, w io.Writer) (*BuildStats, error) {
	opts := mmdbwriter.Options{
		DatabaseType: "DetectRadar-Global-Geo",
		Description: map[string]string{
			"en": "DetectRadar Global First-Party Geofeed & Cloud IP Geo Overlay",
			"zh": "DetectRadar 海外官方 Geofeed 与云商地理校准库",
		},
		IPVersion:  6,
		RecordSize: 28,
		BuildEpoch: in.BuildEpoch,
	}
	tree, err := mmdbwriter.New(opts)
	if err != nil {
		return nil, fmt.Errorf("init mmdb tree: %w", err)
	}

	stats := &BuildStats{BySource: make(map[string]int)}
	dedup := make(map[netip.Prefix]FeedEntry, len(in.Entries))
	for _, e := range in.Entries {
		cc := normalizeCountryCode(e.Country)
		if cc == "" || !isValidPublicPrefix(e.Prefix) {
			stats.SkippedInvalid++
			continue
		}
		// Mainland China is owned exclusively by ip2region + cn-geo.mmdb.
		if cc == "CN" {
			stats.SkippedCN++
			continue
		}
		e.Country = cc
		e.Prefix = e.Prefix.Masked()
		if prev, exists := dedup[e.Prefix]; exists {
			if e.Priority < prev.Priority {
				continue
			}
			if e.Priority == prev.Priority && e.City == "" && prev.City != "" {
				continue
			}
		}
		dedup[e.Prefix] = e
	}

	ordered := make([]FeedEntry, 0, len(dedup))
	for _, e := range dedup {
		ordered = append(ordered, e)
	}
	// Insert shortest -> longest prefix so specific subnets override broader ranges.
	sort.Slice(ordered, func(i, j int) bool {
		if ordered[i].Prefix.Bits() != ordered[j].Prefix.Bits() {
			return ordered[i].Prefix.Bits() < ordered[j].Prefix.Bits()
		}
		if ordered[i].Priority != ordered[j].Priority {
			return ordered[i].Priority < ordered[j].Priority
		}
		return ordered[i].Prefix.String() < ordered[j].Prefix.String()
	})

	for _, e := range ordered {
		rec := Record{
			Country:    e.Country,
			RegionCode: e.RegionCode,
			Region:     e.Region,
			City:       e.City,
			Postal:     e.Postal,
			Source:     e.Source,
		}
		if err := tree.Insert(prefixToIPNet(e.Prefix), rec.toMMDBMap()); err != nil {
			return nil, fmt.Errorf("insert %s: %w", e.Prefix.String(), err)
		}
		stats.TotalInsertions++
		stats.BySource[e.Source]++
	}

	if _, err := tree.WriteTo(w); err != nil {
		return nil, fmt.Errorf("write mmdb: %w", err)
	}
	return stats, nil
}
