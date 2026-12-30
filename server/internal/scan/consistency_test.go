package scan

import (
	"testing"
)

func TestTZOffsetMinutes(t *testing.T) {
	cases := []struct {
		in   string
		want int
		ok   bool
	}{
		{"UTC", 0, true},
		{"GMT", 0, true},
		{"+08:00", 480, true},
		{"+0800", 480, true},
		{"-05:00", -300, true},
		{"Asia/Shanghai", 480, true},
		{"", 0, false},
		{"not-a-zone", 0, false},
	}
	for _, c := range cases {
		got, ok := tzOffsetMinutes(c.in)
		if ok != c.ok {
			t.Errorf("tzOffsetMinutes(%q) ok = %v, want %v", c.in, ok, c.ok)
			continue
		}
		if ok && got != c.want {
			t.Errorf("tzOffsetMinutes(%q) = %d, want %d", c.in, got, c.want)
		}
	}
}

func TestCheckTimezone(t *testing.T) {
	s := &ConsistencyService{}
	if got := s.checkTimezone("Asia/Shanghai", ""); !got.Passed {
		t.Error("unknown ip tz should pass")
	}
	if got := s.checkTimezone("Asia/Shanghai", "Asia/Shanghai"); !got.Passed {
		t.Error("identical tz should pass")
	}
	if got := s.checkTimezone("Asia/Shanghai", "+08:00"); !got.Passed {
		t.Error("Asia/Shanghai vs +08:00 should pass after UTC-offset normalization")
	}
	if got := s.checkTimezone("Asia/Shanghai", "America/New_York"); got.Passed {
		t.Error("Shanghai vs New_York should fail")
	}
}

func TestCheckLanguage(t *testing.T) {
	s := &ConsistencyService{}
	if got := s.checkLanguage("zh-CN", nil, "CN"); !got.Passed {
		t.Error("zh-CN should match CN")
	}
	if got := s.checkLanguage("en-US", []string{"en", "zh-CN"}, "CN"); !got.Passed {
		t.Error("secondary zh-CN should match CN")
	}
	if got := s.checkLanguage("ja", nil, "CN"); got.Passed {
		t.Error("ja should not match CN")
	}
	if got := s.checkLanguage("zh-CN", nil, "MN"); !got.Passed {
		t.Error("unmapped country MN should pass")
	}
	if got := s.checkLanguage("tr-TR", nil, ""); !got.Passed {
		t.Error("empty ip country should pass")
	}
	if got := s.checkLanguage("tr-TR", nil, "TR"); !got.Passed {
		t.Error("tr-TR should match TR")
	}
	if got := s.checkLanguage("zh-CN", nil, "TR"); got.Passed {
		t.Error("zh-CN should not match TR")
	}
	if got := s.checkLanguage("en-GB", nil, "MO"); !got.Passed {
		t.Error("en-GB should match MO")
	}
}
