package service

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
		{"Asia/Shanghai", 480, true}, // 中国无夏令时，偏移稳定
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

	// IP 时区未知 → 不制造假阳性，判通过
	if got := s.checkTimezone("Asia/Shanghai", ""); !got.Passed {
		t.Error("unknown ip tz should pass")
	}
	// 完全相同
	if got := s.checkTimezone("Asia/Shanghai", "Asia/Shanghai"); !got.Passed {
		t.Error("identical tz should pass")
	}
	// 关键回归：IANA 名 vs ±HH:MM 偏移，归一化后应等价，不该误报
	if got := s.checkTimezone("Asia/Shanghai", "+08:00"); !got.Passed {
		t.Error("Asia/Shanghai vs +08:00 should pass after UTC-offset normalization")
	}
	// 真正不一致
	if got := s.checkTimezone("Asia/Shanghai", "America/New_York"); got.Passed {
		t.Error("Shanghai vs New_York should fail")
	}
}

func TestCheckLanguage(t *testing.T) {
	s := &ConsistencyService{}

	if got := s.checkLanguage("zh-CN", nil, "CN"); !got.Passed {
		t.Error("zh-CN should match CN")
	}
	// 主语言不匹配，但 languages 列表命中
	if got := s.checkLanguage("en-US", []string{"en", "zh-CN"}, "CN"); !got.Passed {
		t.Error("secondary zh-CN should match CN")
	}
	// 完全不匹配
	if got := s.checkLanguage("ja", nil, "CN"); got.Passed {
		t.Error("ja should not match CN")
	}
	// 未收录国家 → 无法判定，判通过，不制造假阳性
	if got := s.checkLanguage("zh-CN", nil, "MN"); !got.Passed {
		t.Error("unmapped country MN should pass")
	}
	// IP 国家为空 → 同理判通过
	if got := s.checkLanguage("tr-TR", nil, ""); !got.Passed {
		t.Error("empty ip country should pass")
	}
	// 已收录土耳其 + tr-TR → 大小写不敏感前缀命中
	if got := s.checkLanguage("tr-TR", nil, "TR"); !got.Passed {
		t.Error("tr-TR should match TR")
	}
	// 已收录土耳其 + 仅 zh-CN → 真正不一致，应报错
	if got := s.checkLanguage("zh-CN", nil, "TR"); got.Passed {
		t.Error("zh-CN should not match TR")
	}
	// 澳门与香港一致，允许英文浏览器语言
	if got := s.checkLanguage("en-GB", nil, "MO"); !got.Passed {
		t.Error("en-GB should match MO")
	}
}
