package builder

import (
	"bytes"
	"net/netip"
	"strings"
	"testing"

	"github.com/oschwald/maxminddb-golang/v2"
)

func TestParseAndBuildGlobalGeoMMDB(t *testing.T) {
	vultrCSV := `
# Vultr official geofeed sample
64.176.144.0/21,IN,IN-MH,Mumbai,400072
64.176.152.0/21,JP,JP-27,Osaka,540-0001
10.0.0.0/8,US,US-NY,New York,10001
2001:19f0:7001::/48,JP,JP-13,Tokyo,142-0002
`
	awsJSON := `{
		"prefixes": [
			{"ip_prefix": "3.112.0.0/14", "region": "ap-northeast-1", "service": "EC2"},
			{"ip_prefix": "13.32.0.0/15", "region": "GLOBAL", "service": "CLOUDFRONT"},
			{"ip_prefix": "52.80.0.0/16", "region": "cn-north-1", "service": "EC2"}
		],
		"ipv6_prefixes": [
			{"ipv6_prefix": "2406:da14::/32", "region": "ap-northeast-1", "service": "EC2"}
		]
	}`
	oracleJSON := `{
		"regions": [
			{"region": "ap-osaka-1", "cidrs": [{"cidr": "140.83.32.0/19"}]}
		]
	}`
	gcpJSON := `{
		"prefixes": [
			{"ipv4Prefix": "34.84.0.0/14", "scope": "asia-northeast1"},
			{"ipv6Prefix": "2600:1900:4180::/44", "scope": "asia-northeast2"}
		]
	}`

	vultrEntries, err := ParseRFC8805CSV(strings.NewReader(vultrCSV), "vultr", 20)
	if err != nil {
		t.Fatalf("ParseRFC8805CSV: %v", err)
	}
	awsEntries, err := ParseAWSIPRanges([]byte(awsJSON), 10)
	if err != nil {
		t.Fatalf("ParseAWSIPRanges: %v", err)
	}
	oracleEntries, err := ParseOracleIPRanges([]byte(oracleJSON), 10)
	if err != nil {
		t.Fatalf("ParseOracleIPRanges: %v", err)
	}
	gcpEntries, err := ParseGCPIPRanges([]byte(gcpJSON), 10)
	if err != nil {
		t.Fatalf("ParseGCPIPRanges: %v", err)
	}

	// Add a broader /16 parent and verify specific /21 wins.
	var all []FeedEntry
	all = append(all, FeedEntry{
		Prefix:   netip.MustParsePrefix("64.176.0.0/16"),
		Country:  "US",
		Region:   "Florida",
		City:     "West Palm Beach",
		Source:   "broad-parent",
		Priority: 5,
	})
	all = append(all, vultrEntries...)
	all = append(all, awsEntries...)
	all = append(all, oracleEntries...)
	all = append(all, gcpEntries...)

	var buf bytes.Buffer
	stats, err := BuildMMDB(BuildInput{Entries: all, BuildEpoch: 1798630000}, &buf)
	if err != nil {
		t.Fatalf("BuildMMDB: %v", err)
	}
	if stats.SkippedInvalid != 1 {
		t.Fatalf("SkippedInvalid = %d, want 1 (RFC1918 10.0.0.0/8)", stats.SkippedInvalid)
	}

	reader, err := maxminddb.OpenBytes(buf.Bytes())
	if err != nil {
		t.Fatalf("OpenBytes: %v", err)
	}
	defer reader.Close()

	cases := []struct {
		ip      string
		country string
		region  string
		city    string
		postal  string
		source  string
	}{
		{"64.176.152.6", "JP", "Osaka", "Osaka", "540-0001", "vultr"},
		{"64.176.144.6", "IN", "Maharashtra", "Mumbai", "400072", "vultr"},
		{"2001:19f0:7001::1", "JP", "Tokyo", "Tokyo", "142-0002", "vultr"},
		{"3.112.1.1", "JP", "Tokyo", "Tokyo", "", "aws"},
		{"2406:da14::1", "JP", "Tokyo", "Tokyo", "", "aws"},
		{"140.83.32.10", "JP", "Osaka", "Osaka", "", "oracle"},
		{"34.84.10.10", "JP", "Tokyo", "Tokyo", "", "gcp"},
		{"2600:1900:4180::1", "JP", "Osaka", "Osaka", "", "gcp"},
	}

	for _, tc := range cases {
		var rec Record
		if err := reader.Lookup(netip.MustParseAddr(tc.ip)).Decode(&rec); err != nil {
			t.Fatalf("Lookup %s: %v", tc.ip, err)
		}
		if rec.Country != tc.country || rec.Region != tc.region || rec.City != tc.city || rec.Postal != tc.postal || rec.Source != tc.source {
			t.Errorf("%s got %+v, want country=%s region=%s city=%s postal=%s source=%s",
				tc.ip, rec, tc.country, tc.region, tc.city, tc.postal, tc.source)
		}
	}

	// CloudFront GLOBAL & CN prefixes must not be inserted.
	for _, skipIP := range []string{"13.32.0.1", "52.80.0.1", "10.0.0.1"} {
		var rec Record
		if err := reader.Lookup(netip.MustParseAddr(skipIP)).Decode(&rec); err != nil {
			t.Fatalf("Lookup %s: %v", skipIP, err)
		}
		if rec.Country != "" {
			t.Errorf("%s unexpectedly matched %+v", skipIP, rec)
		}
	}
}
