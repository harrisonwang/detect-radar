package service

import "testing"

func TestExtractTestID(t *testing.T) {
	s := NewDNSTapService("leak.example.com", nil)
	const id = "84e8da85387926485e5a4e18ec3d13d1"

	cases := []struct {
		name  string
		query string
		want  string
	}{
		{"单级子域（现行客户端格式）", "r35034580-" + id + ".leak.example.com", id},
		{"两级子域（旧格式兼容）", "r35034580." + id + ".leak.example.com", id},
		{"裸 testID", id + ".leak.example.com", id},
		{"带末尾点", "r1-" + id + ".leak.example.com.", id},
		{"大小写混合", "R1-" + "84E8DA85387926485E5A4E18EC3D13D1" + ".Leak.Example.Com", id},
		{"域名不匹配", "r1-" + id + ".leak.other.com", ""},
		{"无 testID 时回退首 label", "abc.leak.example.com", "abc"},
	}

	for _, c := range cases {
		if got := s.extractTestID(c.query); got != c.want {
			t.Errorf("%s: extractTestID(%q) = %q, want %q", c.name, c.query, got, c.want)
		}
	}
}
