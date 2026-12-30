package util

import (
	"net/netip"
	"strings"
	"unicode"
)

func SameIPOrV6Prefix64(a, b string) bool {
	pa, errA := netip.ParseAddr(strings.TrimSpace(a))
	pb, errB := netip.ParseAddr(strings.TrimSpace(b))
	if errA != nil || errB != nil {
		return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b)) && strings.TrimSpace(a) != ""
	}
	pa, pb = pa.Unmap(), pb.Unmap()
	if pa == pb {
		return true
	}
	return SameIPv6Prefix64Addr(pa, pb)
}

func SameIPv6Prefix64Addr(a, b netip.Addr) bool {
	a, b = a.Unmap(), b.Unmap()
	if !a.Is6() || !b.Is6() {
		return false
	}
	ba, bb := a.As16(), b.As16()
	for i := 0; i < 8; i++ {
		if ba[i] != bb[i] {
			return false
		}
	}
	return true
}

func NormalizeASN(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if strings.HasPrefix(s, "AS") {
		s = strings.TrimSpace(s[2:])
	}
	if s == "" {
		return ""
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return ""
		}
	}
	return s
}

func FormatDisplayASN(raw string) string {
	num := NormalizeASN(raw)
	if num == "" {
		return ""
	}
	return "AS" + num
}

func ContainsCJK(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Han) {
			return true
		}
	}
	return false
}

func TrimCNAdminSuffix(s string) string {
	s = strings.TrimSpace(s)
	for _, suf := range []string{"特别行政区", "壮族自治区", "回族自治区", "维吾尔自治区", "自治区", "地区", "省", "市", "盟", "县"} {
		if strings.HasSuffix(s, suf) && len(s) > len(suf) {
			return strings.TrimSuffix(s, suf)
		}
	}
	return s
}
