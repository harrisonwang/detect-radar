package model

import "testing"

func TestInferUsageType_CanonicalSchema5NeverReturnsDatacenter(t *testing.T) {
	cases := []struct {
		name  string
		intel IPIntel
		want  UsageType
	}{
		{name: "hosting flag overrides", intel: IPIntel{IsHosting: true, UsageTypeRaw: "residential"}, want: UsageTypeHosting},
		{name: "mobile flag maps to cellular", intel: IPIntel{IsMobile: true}, want: UsageTypeCellular},
		{name: "raw datacenter normalizes to hosting", intel: IPIntel{UsageTypeRaw: "datacenter"}, want: UsageTypeHosting},
		{name: "raw hosting", intel: IPIntel{UsageTypeRaw: "hosting"}, want: UsageTypeHosting},
		{name: "raw residential", intel: IPIntel{UsageTypeRaw: "residential"}, want: UsageTypeResidential},
		{name: "raw isp", intel: IPIntel{UsageTypeRaw: "isp"}, want: UsageTypeISP},
		{name: "raw mobile normalizes to cellular", intel: IPIntel{UsageTypeRaw: "mobile"}, want: UsageTypeCellular},
		{name: "raw cellular", intel: IPIntel{UsageTypeRaw: "cellular"}, want: UsageTypeCellular},
		{name: "raw business", intel: IPIntel{UsageTypeRaw: "business"}, want: UsageTypeBusiness},
		{name: "raw education", intel: IPIntel{UsageTypeRaw: "education"}, want: UsageTypeEducation},
		{name: "raw government", intel: IPIntel{UsageTypeRaw: "government"}, want: UsageTypeGovernment},
		{name: "raw traveler", intel: IPIntel{UsageTypeRaw: "traveler"}, want: UsageTypeTraveler},
		{name: "raw satellite maps to residential", intel: IPIntel{UsageTypeRaw: "satellite"}, want: UsageTypeResidential},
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
				t.Fatalf("InferUsageType() = %q is not a valid public UsageType", got)
			}
			if got == "datacenter" {
				t.Fatalf("InferUsageType() must never return datacenter")
			}
		})
	}
}

func TestEffectiveIPType_CanonicalHosting(t *testing.T) {
	if got := (&IPIntel{IsHosting: true}).EffectiveIPType(); got != "hosting" {
		t.Fatalf("IsHosting EffectiveIPType = %q, want hosting", got)
	}
	if got := (&IPIntel{UsageTypeRaw: "datacenter"}).EffectiveIPType(); got != "hosting" {
		t.Fatalf("legacy datacenter EffectiveIPType = %q, want hosting", got)
	}
	if got := (&IPIntel{UsageType: UsageTypeResidential, AccessType: "satellite"}).EffectiveIPType(); got != "satellite" {
		t.Fatalf("satellite EffectiveIPType = %q, want satellite", got)
	}
	if got := (&IPIntel{UsageType: UsageTypeCellular, AccessType: "mobile"}).EffectiveIPType(); got != "cellular" {
		t.Fatalf("cellular EffectiveIPType = %q, want cellular", got)
	}
}

func TestUsageTypeIsValidPublic(t *testing.T) {
	for _, valid := range []UsageType{
		UsageTypeResidential, UsageTypeHosting, UsageTypeCellular,
		UsageTypeBusiness, UsageTypeEducation, UsageTypeGovernment,
		UsageTypeTraveler, UsageTypeISP, UsageTypeUnknown,
	} {
		if !valid.IsValidPublic() {
			t.Errorf("%q should be valid public UsageType", valid)
		}
	}
	for _, invalid := range []UsageType{"datacenter", UsageTypePrivate, ""} {
		if invalid.IsValidPublic() {
			t.Errorf("%q must not be valid public UsageType", invalid)
		}
	}
}
