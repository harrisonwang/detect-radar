package util

import "testing"

func TestIsValidScanID(t *testing.T) {
	valid := []string{
		"550e8400-e29b-41d4-a716-446655440000",
		"scan_123",
		"abcDEF090",
	}
	for _, id := range valid {
		if !IsValidScanID(id) {
			t.Errorf("IsValidScanID(%q) = false, want true", id)
		}
	}

	invalid := []string{
		"",                       // 空
		"has space",              // 空格
		"has/slash",              // 非法字符
		"<script>",               // 注入类
		string(make([]byte, 65)), // 超长（65 个 NUL，且含非法字符）
		"0123456789012345678901234567890123456789012345678901234567890123456789", // 70 字符超长
	}
	for _, id := range invalid {
		if IsValidScanID(id) {
			t.Errorf("IsValidScanID(%q) = true, want false", id)
		}
	}
}

func TestIsPrivateIP(t *testing.T) {
	private := []string{"10.0.0.1", "192.168.1.1", "172.16.0.1", "127.0.0.1", "::1"}
	for _, ip := range private {
		if !IsPrivateIP(ip) {
			t.Errorf("IsPrivateIP(%q) = false, want true", ip)
		}
	}
	public := []string{"8.8.8.8", "1.1.1.1", "203.0.113.50"}
	for _, ip := range public {
		if IsPrivateIP(ip) {
			t.Errorf("IsPrivateIP(%q) = true, want false", ip)
		}
	}
}
