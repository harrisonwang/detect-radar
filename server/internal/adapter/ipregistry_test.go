package adapter

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestIPRegistryAdapter_CompanyHostingOverridesISPASN(t *testing.T) {
	cases := []struct {
		name         string
		body         string
		wantHosting  bool
		wantUsage    string
		wantRaw      string
		wantASNType  string
		wantCompType string
	}{
		{
			name: "company hosting overrides isp connection type",
			body: `{
				"ip":"203.0.113.20",
				"company":{"name":"Leased VPS LLC","type":"hosting"},
				"connection":{"asn":4134,"organization":"Carrier ISP","type":"isp"},
				"security":{"is_cloud_provider":false}
			}`,
			wantHosting:  true,
			wantUsage:    "hosting",
			wantRaw:      "hosting",
			wantASNType:  "isp",
			wantCompType: "hosting",
		},
		{
			name: "dual isp stays non-hosting",
			body: `{
				"ip":"203.0.113.21",
				"company":{"name":"Home Broadband","type":"isp"},
				"connection":{"asn":7922,"organization":"Comcast","type":"isp"},
				"security":{"is_cloud_provider":false}
			}`,
			wantHosting:  false,
			wantUsage:    "isp",
			wantRaw:      "isp",
			wantASNType:  "isp",
			wantCompType: "isp",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()

			a := &IPRegistryAdapter{RemoteBase: NewRemoteBase("ipregistry", srv.URL, "test-key")}
			got, err := a.Lookup(context.Background(), "203.0.113.20")
			if err != nil {
				t.Fatalf("Lookup failed: %v", err)
			}
			if got.IsHosting != tc.wantHosting {
				t.Errorf("IsHosting = %v, want %v", got.IsHosting, tc.wantHosting)
			}
			if string(got.UsageType) != tc.wantUsage || got.UsageTypeRaw != tc.wantRaw {
				t.Errorf("UsageType=%q UsageTypeRaw=%q, want %q/%q", got.UsageType, got.UsageTypeRaw, tc.wantUsage, tc.wantRaw)
			}
			if got.ASNType != tc.wantASNType || got.CompanyType != tc.wantCompType {
				t.Errorf("ASNType=%q CompanyType=%q, want %q/%q", got.ASNType, got.CompanyType, tc.wantASNType, tc.wantCompType)
			}
		})
	}
}
