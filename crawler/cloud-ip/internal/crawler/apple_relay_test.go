package crawler

import "testing"

func TestParseApplePrivateRelayCSVCollapsesAdjacentRanges(t *testing.T) {
	sample := []byte(`# Apple iCloud Private Relay egress ranges
172.224.226.0/27,GB,GB-EN,London,
172.224.226.32/31,GB,GB-SC,Aberdeen,
172.224.226.34/31,GB,GB-EN,Oxford,
172.224.226.36/30,GB,GB-EN,Luton,
2a09:bac2::/48,US,US-CA,San Jose,
2a09:bac2:1::/48,US,US-CA,Los Angeles,
invalid-line-without-slash,US,US-CA,San Jose,

`)

	ranges, err := parseApplePrivateRelayCSV(sample)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// 172.224.226.0/27 + .32/31 + .34/31 + .36/30 => 172.224.226.0/27 + 172.224.226.32/29
	// 2a09:bac2::/48 + 2a09:bac2:1::/48 => 2a09:bac2::/47
	if len(ranges) != 3 {
		t.Fatalf("expected 3 collapsed ranges, got %d: %+v", len(ranges), ranges)
	}
	if ranges[0].CIDR != "172.224.226.0/27" || ranges[0].Provider != "icloud_private_relay" || ranges[0].Service != "privacy_relay" {
		t.Fatalf("unexpected range[0]: %+v", ranges[0])
	}
	if ranges[1].CIDR != "172.224.226.32/29" {
		t.Fatalf("expected merged 172.224.226.32/29, got %q", ranges[1].CIDR)
	}
	if ranges[2].CIDR != "2a09:bac2::/47" || ranges[2].IPVersion != 6 {
		t.Fatalf("expected merged IPv6 2a09:bac2::/47, got %+v", ranges[2])
	}
}
