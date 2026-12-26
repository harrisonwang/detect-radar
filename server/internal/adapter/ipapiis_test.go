package adapter

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestIPAPIISAdapter_FlexibleCompanyDecode(t *testing.T) {
	cases := []struct {
		name     string
		body     string
		wantOrg  string
		wantRaw  string
		wantVPN  bool
		wantHost bool
	}{
		{
			name:     "company as object",
			body:     `{"ip":"1.2.3.4","is_vpn":true,"company":{"name":"Acme LLC","type":"business"}}`,
			wantOrg:  "Acme LLC",
			wantRaw:  "business",
			wantVPN:  true,
			wantHost: false,
		},
		{
			name:     "company as string",
			body:     `{"ip":"1.2.3.4","is_datacenter":true,"company":"Cloud String Corp","abuse":"abuse@example.com","vpn":false}`,
			wantOrg:  "Cloud String Corp",
			wantRaw:  "",
			wantVPN:  false,
			wantHost: true,
		},
		{
			name:     "company as empty string and null",
			body:     `{"ip":"1.2.3.4","is_proxy":true,"company":"","asn":{"asn":13335,"org":"Cloudflare","type":"hosting"}}`,
			wantOrg:  "Cloudflare",
			wantRaw:  "hosting",
			wantVPN:  false,
			wantHost: false,
		},
		{
			name:     "company as unexpected array ignored",
			body:     `{"ip":"1.2.3.4","is_vpn":true,"company":["weird"]}`,
			wantOrg:  "",
			wantRaw:  "",
			wantVPN:  true,
			wantHost: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()

			a := &IPAPIISAdapter{RemoteBase: NewRemoteBase("ipapi.is", srv.URL, "")}
			got, err := a.Lookup(context.Background(), "1.2.3.4")
			if err != nil {
				t.Fatalf("Lookup failed: %v", err)
			}
			if got.Org != tc.wantOrg {
				t.Errorf("Org = %q, want %q", got.Org, tc.wantOrg)
			}
			if got.UsageTypeRaw != tc.wantRaw {
				t.Errorf("UsageTypeRaw = %q, want %q", got.UsageTypeRaw, tc.wantRaw)
			}
			if got.IsVPN != tc.wantVPN {
				t.Errorf("IsVPN = %v, want %v", got.IsVPN, tc.wantVPN)
			}
			if got.IsHosting != tc.wantHost {
				t.Errorf("IsHosting = %v, want %v", got.IsHosting, tc.wantHost)
			}
		})
	}
}

func TestIPAPIISAdapter_CompanyHostingOverridesISPASN(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"ip":"203.0.113.10",
			"is_datacenter":false,
			"is_hosting":false,
			"asn":{"asn":4134,"org":"ISP Backbone","type":"isp"},
			"company":{"name":"Leased Cloud Host","type":"hosting"}
		}`))
	}))
	defer srv.Close()

	a := &IPAPIISAdapter{RemoteBase: NewRemoteBase("ipapi.is", srv.URL, "")}
	got, err := a.Lookup(context.Background(), "203.0.113.10")
	if err != nil {
		t.Fatalf("Lookup failed: %v", err)
	}
	if !got.IsHosting {
		t.Fatalf("IsHosting = false, want true when company.type is hosting")
	}
	if got.UsageType != "hosting" || got.UsageTypeRaw != "hosting" {
		t.Fatalf("UsageType=%q UsageTypeRaw=%q, want hosting/hosting", got.UsageType, got.UsageTypeRaw)
	}
	if got.ASNType != "isp" || got.CompanyType != "hosting" {
		t.Fatalf("ASNType=%q CompanyType=%q, want isp/hosting", got.ASNType, got.CompanyType)
	}
}

func TestIPAPIISAdapter_CompanyTypeFillsWhenASNTypeEmpty(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"ip":"203.0.113.11",
			"asn":{"asn":64512,"org":"Fiber ASN"},
			"company":{"name":"Fiber Retail","type":"isp"}
		}`))
	}))
	defer srv.Close()

	a := &IPAPIISAdapter{RemoteBase: NewRemoteBase("ipapi.is", srv.URL, "")}
	got, err := a.Lookup(context.Background(), "203.0.113.11")
	if err != nil {
		t.Fatalf("Lookup failed: %v", err)
	}
	if got.Org != "Fiber ASN" {
		t.Fatalf("Org = %q, want Fiber ASN", got.Org)
	}
	if got.UsageType != "isp" || got.UsageTypeRaw != "isp" {
		t.Fatalf("UsageType=%q UsageTypeRaw=%q, want isp/isp", got.UsageType, got.UsageTypeRaw)
	}
}
