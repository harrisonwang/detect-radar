package netcatalog

import (
	"testing"

	"detect-radar/internal/util"
)

// ---- 省级 Region 归一化：各种真实/边界形态都要归到省会表的短键 ----

func TestNormalizeCNRegion(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		// 生产 journal 观测到的真实取值
		{"湖南省", "湖南"},
		{"上海", "上海"},  // 直辖市不带「市」后缀
		{"北京", "北京"},  // 直辖市不带「市」后缀
		{"上海市", "上海"}, // 带「市」也剥
		{"香港特别行政区", "香港"},
		{"台湾省", "台湾"},
		// 自治区：多字后缀先剥
		{"内蒙古自治区", "内蒙古"},
		{"广西壮族自治区", "广西"},
		{"新疆维吾尔自治区", "新疆"},
		{"宁夏回族自治区", "宁夏"},
		{"西藏自治区", "西藏"},
		{"澳门特别行政区", "澳门"},
		// 空白修剪
		{"  广东省  ", "广东"},
	}
	for _, c := range cases {
		if got := util.TrimCNAdminSuffix(c.in); got != c.want {
			t.Errorf("util.TrimCNAdminSuffix(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

// lookupCNProvinceCoords：命中返回坐标，未知/空一律 ok=false（geo 保持 nil，无回归）。
func TestLookupCNProvinceCoords(t *testing.T) {
	// 命中：湖南省 → 长沙坐标
	lat, lon, ok := LookupCNProvinceCoords("湖南省")
	if !ok {
		t.Fatal("湖南省 应命中")
	}
	if lat != 28.2282 || lon != 112.9388 {
		t.Fatalf("湖南省 坐标 = %v,%v, want 28.2282,112.9388", lat, lon)
	}

	// 命中：香港特别行政区（key off Region，city 可能是 Hong Kong）
	if _, _, ok := LookupCNProvinceCoords("香港特别行政区"); !ok {
		t.Fatal("香港特别行政区 应命中")
	}

	// 未知/空/垃圾 → ok=false
	for _, bad := range []string{"火星省", "", "0", "   ", "New York"} {
		if lat, lon, ok := LookupCNProvinceCoords(bad); ok {
			t.Errorf("LookupCNProvinceCoords(%q) 应 ok=false, got %v,%v", bad, lat, lon)
		}
	}
}

// 表完整性：34 个省级行政区，且每个坐标落在中国合理经纬度盒内
// （粗查转置/打错的坐标：lat∈[18,54]、lon∈[73,135]）。
func TestCNProvinceCoordsTableComplete(t *testing.T) {
	if len(cnProvinceCoords) != 34 {
		t.Fatalf("省会表应有 34 个省级行政区，实有 %d", len(cnProvinceCoords))
	}
	for name, c := range cnProvinceCoords {
		if c.lat < 18 || c.lat > 54 {
			t.Errorf("%s 纬度 %.4f 越界 [18,54]（疑似转置/打错）", name, c.lat)
		}
		if c.lon < 73 || c.lon > 135 {
			t.Errorf("%s 经度 %.4f 越界 [73,135]（疑似转置/打错）", name, c.lon)
		}
	}
}
