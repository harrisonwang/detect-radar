package builder

import (
	"bufio"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"os"
	"strings"
)

type FeedEntry struct {
	Prefix     netip.Prefix
	Country    string
	RegionCode string
	Region     string
	City       string
	Postal     string
	Source     string
	Priority   int
}

const (
	DefaultUserAgent = "DetectRadar-GlobalGeoBuilder/1.0 (+https://detectradar.com)"

	VultrGeofeedURL        = "https://geofeed.constant.com/"
	DigitalOceanGeofeedURL = "https://digitalocean.com/geo/google.csv"
	LinodeGeofeedURL       = "https://geoip.linode.com/"
)

func fetchBytes(ctx context.Context, client *http.Client, rawURL, userAgent string) ([]byte, error) {
	if client == nil {
		client = http.DefaultClient
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	if userAgent == "" {
		userAgent = DefaultUserAgent
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "*/*")

	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("HTTP %d from %s", resp.StatusCode, rawURL)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 64<<20))
}

func readFileOrURL(ctx context.Context, client *http.Client, target, userAgent string) ([]byte, error) {
	if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
		return fetchBytes(ctx, client, target, userAgent)
	}
	return os.ReadFile(target)
}

// ParseRFC8805CSV parses an RFC 8805 geofeed CSV stream:
// ip_prefix,alpha2code,region,city,postal_code
func ParseRFC8805CSV(r io.Reader, source string, priority int) ([]FeedEntry, error) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)

	var entries []FeedEntry
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields, err := csv.NewReader(strings.NewReader(line)).Read()
		if err != nil || len(fields) < 2 {
			continue
		}

		pfx, ok := parseGeofeedPrefix(fields[0])
		if !ok {
			continue
		}
		cc := normalizeCountryCode(fields[1])
		if cc == "" {
			continue
		}

		var regionCode, city, postal string
		if len(fields) >= 3 {
			regionCode = strings.TrimSpace(fields[2])
		}
		if len(fields) >= 4 {
			city = strings.TrimSpace(fields[3])
		}
		if len(fields) >= 5 {
			postal = strings.TrimSpace(fields[4])
		}

		entries = append(entries, FeedEntry{
			Prefix:     pfx,
			Country:    cc,
			RegionCode: regionCode,
			Region:     regionNameFromISO2(regionCode),
			City:       city,
			Postal:     postal,
			Source:     source,
			Priority:   priority,
		})
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return entries, nil
}

func parseGeofeedPrefix(raw string) (netip.Prefix, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return netip.Prefix{}, false
	}
	if !strings.Contains(s, "/") {
		addr, err := netip.ParseAddr(s)
		if err != nil {
			return netip.Prefix{}, false
		}
		addr = addr.Unmap()
		return netip.PrefixFrom(addr, addr.BitLen()), true
	}
	pfx, err := netip.ParsePrefix(s)
	if err != nil {
		return netip.Prefix{}, false
	}
	addr := pfx.Addr().Unmap()
	if pfx.Addr().Is4In6() {
		bits := pfx.Bits() - 96
		if bits < 0 {
			return netip.Prefix{}, false
		}
		return netip.PrefixFrom(addr, bits).Masked(), true
	}
	return netip.PrefixFrom(addr, pfx.Bits()).Masked(), true
}

func normalizeCountryCode(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if len(s) != 2 || s[0] < 'A' || s[0] > 'Z' || s[1] < 'A' || s[1] > 'Z' {
		return ""
	}
	return s
}

func regionNameFromISO2(code string) string {
	code = strings.ToUpper(strings.TrimSpace(code))
	if name, ok := isoSubdivisionNames[code]; ok {
		return name
	}
	return ""
}

// isoSubdivisionNames maps high-frequency ISO 3166-2 region codes used in cloud
// geofeeds to clean English region names when feeds omit a free-text region.
var isoSubdivisionNames = map[string]string{
	"US-AL": "Alabama", "US-AZ": "Arizona", "US-CA": "California", "US-CO": "Colorado",
	"US-DC": "District of Columbia", "US-FL": "Florida", "US-GA": "Georgia", "US-HI": "Hawaii",
	"US-IL": "Illinois", "US-IN": "Indiana", "US-MA": "Massachusetts", "US-MI": "Michigan",
	"US-MN": "Minnesota", "US-MO": "Missouri", "US-NC": "North Carolina", "US-NJ": "New Jersey",
	"US-NV": "Nevada", "US-NY": "New York", "US-OH": "Ohio", "US-OR": "Oregon",
	"US-PA": "Pennsylvania", "US-TX": "Texas", "US-UT": "Utah", "US-VA": "Virginia",
	"US-WA": "Washington",
	"JP-13": "Tokyo", "JP-27": "Osaka",
	"KR-11": "Seoul", "KR-28": "Incheon",
	"DE-HE": "Hesse", "DE-BY": "Bavaria", "DE-BE": "Berlin", "DE-NW": "North Rhine-Westphalia",
	"GB-ENG": "England", "GB-LND": "London", "GB-MAN": "Manchester",
	"FR-IDF": "Ile-de-France", "FR-75": "Paris",
	"NL-NH": "North Holland", "NL-ZH": "South Holland",
	"CA-ON": "Ontario", "CA-QC": "Quebec", "CA-BC": "British Columbia", "CA-AB": "Alberta",
	"AU-NSW": "New South Wales", "AU-VIC": "Victoria", "AU-QLD": "Queensland",
	"IN-MH": "Maharashtra", "IN-DL": "Delhi", "IN-KA": "Karnataka", "IN-TG": "Telangana", "IN-TN": "Tamil Nadu",
	"BR-SP": "Sao Paulo", "BR-RJ": "Rio de Janeiro",
	"CH-ZH": "Zurich", "ES-MD": "Madrid", "IT-MI": "Milan", "SE-AB": "Stockholm",
	"PL-14": "Masovia", "IE-D": "Dublin", "IL-TA": "Tel Aviv", "AE-DU": "Dubai",
	"ZA-GP": "Gauteng", "CL-RM": "Santiago", "MX-CMX": "Mexico City", "MX-QUE": "Queretaro",
}
