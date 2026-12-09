package model

import "testing"

func TestInferUsageType_PublicEnumNeverReturnsDatacenter(t *testing.T) {
	cases := []struct {
		name  string
		intel IPIntel
		want  UsageType
	}{
		{name: "hosting flag overrides", intel: IPIntel{IsHosting: true, UsageTypeRaw: "residential"}, want: UsageTypeHosting},
		{name: "mobile flag maps to isp", intel: IPIntel{IsMobile: true}, want: UsageTypeISP},
		{name: "raw datacenter normalizes to hosting", intel: IPIntel{UsageTypeRaw: "datacenter"}, want: UsageTypeHosting},
		{name: "raw hosting", intel: IPIntel{UsageTypeRaw: "hosting"}, want: UsageTypeHosting},
		{name: "raw residential", intel: IPIntel{UsageTypeRaw: "residential"}, want: UsageTypeISP},
		{name: "raw isp", intel: IPIntel{UsageTypeRaw: "isp"}, want: UsageTypeISP},
		{name: "raw mobile", intel: IPIntel{UsageTypeRaw: "mobile"}, want: UsageTypeISP},
		{name: "raw business", intel: IPIntel{UsageTypeRaw: "business"}, want: UsageTypeISP},
		{name: "raw education", intel: IPIntel{UsageTypeRaw: "education"}, want: UsageTypeISP},
		{name: "raw government", intel: IPIntel{UsageTypeRaw: "government"}, want: UsageTypeISP},
		{name: "raw satellite", intel: IPIntel{UsageTypeRaw: "satellite"}, want: UsageTypeISP},
		{name: "legacy datacenter in UsageType normalizes", intel: IPIntel{UsageType: "datacenter"}, want: UsageTypeHosting},
		{name: "empty defaults to unknown", intel: IPIntel{}, want: UsageTypeUnknown},
		{name: "unrecognized value defaults to unknown", intel: IPIntel{UsageTypeRaw: "unrecognized"}, want: UsageTypeUnknown},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := tc.intel.InferUsageType()
			if got != tc.want {
				t.Fatalf("InferUsageType() = %q, want %q", got, tc.want)
			}
			if !got.IsValidPublic() {
				t.Fatalf("InferUsageType() = %q is not a valid public UsageType (isp/hosting/unknown)", got)
			}
			if got == "datacenter" {
				t.Fatalf("InferUsageType() must never return datacenter")
			}
		})
	}
}

func TestUsageTypeIsValidPublic(t *testing.T) {
	for _, valid := range []UsageType{UsageTypeISP, UsageTypeHosting, UsageTypeUnknown} {
		if !valid.IsValidPublic() {
			t.Errorf("%q should be valid public UsageType", valid)
		}
	}
	for _, invalid := range []UsageType{"datacenter", "residential", UsageTypePrivate, ""} {
		if invalid.IsValidPublic() {
			t.Errorf("%q must not be valid public UsageType", invalid)
		}
	}
}
