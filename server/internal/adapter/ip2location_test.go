package adapter

import "testing"

func TestNormalizeIP2LocationASN(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"16509", "AS16509"},
		{"AS16509", "AS16509"},
		{"as134972", "AS134972"},
		{" - ", ""},
		{"0", ""},
		{"AS0", ""},
		{"", ""},
	}
	for _, tc := range cases {
		if got := normalizeIP2LocationASN(tc.in); got != tc.want {
			t.Errorf("normalizeIP2LocationASN(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestIP2LocationTransformNormalizesASN(t *testing.T) {
	a := NewIP2LocationAdapter("k")
	got := a.transform(&ip2lResponse{
		IP:          "54.1.2.3",
		CountryCode: "US",
		ASN:         "16509",
		AS:          "Amazon.com, Inc.",
		UsageType:   "DCH",
	})
	if got.ASN != "AS16509" {
		t.Fatalf("ASN = %q, want AS16509", got.ASN)
	}
	if got.FraudScoreKnown {
		t.Fatalf("omitted fraud_score must keep FraudScoreKnown=false, got true")
	}

	zero := 0
	gotZero := a.transform(&ip2lResponse{
		IP:          "54.1.2.3",
		CountryCode: "US",
		FraudScore:  &zero,
	})
	if !gotZero.FraudScoreKnown || gotZero.FraudScore != 0 {
		t.Fatalf("explicit fraud_score=0 must set FraudScoreKnown=true, got known=%v score=%d", gotZero.FraudScoreKnown, gotZero.FraudScore)
	}
}
