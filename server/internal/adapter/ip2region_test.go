package adapter

import (
	"os"
	"testing"
)

// TestParseCNRegion 校验 ip2region region 串的解析（纯函数，无需 xdb 文件）。
func TestParseCNRegion(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want CNGeoResult
	}{
		{
			name: "陕西电信",
			raw:  "中国|陕西省|西安市|电信|CN",
			want: CNGeoResult{Country: "中国", Province: "陕西省", City: "西安市", ISP: "电信", ISO: "CN"},
		},
		{
			name: "阿里云简称",
			raw:  "中国|浙江省|杭州市|阿里|CN",
			want: CNGeoResult{Country: "中国", Province: "浙江省", City: "杭州市", ISP: "阿里", ISO: "CN"},
		},
		{
			name: "城市为0空段",
			raw:  "中国|江苏省|0|移动|CN",
			want: CNGeoResult{Country: "中国", Province: "江苏省", City: "", ISP: "移动", ISO: "CN"},
		},
		{
			name: "ISP空段",
			raw:  "中国|江苏省|南京市|0|CN",
			want: CNGeoResult{Country: "中国", Province: "江苏省", City: "南京市", ISP: "", ISO: "CN"},
		},
		{
			name: "非中国",
			raw:  "United States|California|0|Google LLC|US",
			want: CNGeoResult{Country: "United States", Province: "California", City: "", ISP: "Google LLC", ISO: "US"},
		},
		{
			name: "香港特别行政区",
			raw:  "中国|香港特别行政区|0|电讯盈科|CN",
			want: CNGeoResult{Country: "中国", Province: "香港特别行政区", City: "", ISP: "电讯盈科", ISO: "CN"},
		},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := parseCNRegion(c.raw)
			got.Raw = "" // 原始串不参与断言
			if got != c.want {
				t.Errorf("parseCNRegion(%q) = %+v, want %+v", c.raw, got, c.want)
			}
		})
	}
}

// TestIsChina 校验中国归属判定（含港澳台）。
func TestIsChina(t *testing.T) {
	yes := []string{"中国", "中国香港"}
	no := []string{"United States", "Australia", "Singapore", ""}
	for _, c := range yes {
		if !(CNGeoResult{Country: c}).IsChina() {
			t.Errorf("IsChina(%q) = false, want true", c)
		}
	}
	for _, c := range no {
		if (CNGeoResult{Country: c}).IsChina() {
			t.Errorf("IsChina(%q) = true, want false", c)
		}
	}
}

// TestConsumerUsageRaw 校验消费级 ISP 分类（家宽/移动/教育网）。
func TestConsumerUsageRaw(t *testing.T) {
	cases := []struct {
		isp  string
		want string
	}{
		{"电信", "isp"},
		{"中国电信", "isp"}, // 包含匹配变体
		{"中华电信", "isp"}, // 台湾运营商，含"电信"
		{"联通", "isp"},
		{"广电", "isp"},
		{"铁通", "isp"},
		{"移动", "mobile"},
		{"中国移动通信", "mobile"},
		{"教育网", "education"},
		{"科技网", "education"},
		{"阿里", ""},   // 云厂商不算消费级
		{"腾讯", ""},   // 云厂商
		{"电讯盈科", ""}, // 含"电讯"非"电信"，不匹配
		{"", ""},     // 空
		{"鹏博视", ""},  // 未收录的宽带商
	}
	for _, c := range cases {
		got := (CNGeoResult{ISP: c.isp}).ConsumerUsageRaw()
		if got != c.want {
			t.Errorf("ConsumerUsageRaw(isp=%q) = %q, want %q", c.isp, got, c.want)
		}
	}
}

// TestCloudProvider 校验国内云厂商识别（ip2region 用简称）。
func TestCloudProvider(t *testing.T) {
	hits := map[string]string{
		"阿里":     "阿里",
		"腾讯":     "腾讯",
		"华为":     "华为",
		"金山云":    "金山云",
		"百度":     "百度",
		"天翼云":    "天翼云",
		"UCLOUD": "UCLOUD",
		"青云":     "青云",
	}
	for isp, want := range hits {
		if got := (CNGeoResult{ISP: isp}).CloudProvider(); got != want {
			t.Errorf("CloudProvider(isp=%q) = %q, want %q", isp, got, want)
		}
	}
	misses := []string{"电信", "联通", "移动", "教育网", "天翼", "", "鹏博视"}
	for _, isp := range misses {
		if got := (CNGeoResult{ISP: isp}).CloudProvider(); got != "" {
			t.Errorf("CloudProvider(isp=%q) = %q, want \"\"", isp, got)
		}
	}
}

// TestIP2RegionCNLookup 集成测试：仅当 xdb 数据文件就位时运行，否则优雅跳过
// （无数据的 CI 照样绿）。断言 1.80.1.1 → 陕西省/西安市/电信。
func TestIP2RegionCNLookup(t *testing.T) {
	const (
		v4Path = "../../data/ip2region-cn/ip2region_v4.xdb"
		v6Path = "../../data/ip2region-cn/ip2region_v6.xdb"
	)
	if _, err := os.Stat(v4Path); err != nil {
		t.Skipf("ip2region v4 数据文件缺失，跳过集成测试: %v", err)
	}

	cn, err := NewIP2RegionCN(v4Path, v6Path)
	if err != nil {
		t.Fatalf("NewIP2RegionCN: %v", err)
	}
	if cn == nil {
		t.Fatal("NewIP2RegionCN 返回 nil，期望加载成功")
	}
	defer cn.Close()

	res, ok := cn.Lookup("1.80.1.1")
	if !ok {
		t.Fatal("Lookup(1.80.1.1) 未命中中国，期望命中")
	}
	if res.Province != "陕西省" || res.City != "西安市" || res.ISP != "电信" {
		t.Errorf("Lookup(1.80.1.1) = %s/%s/%s, want 陕西省/西安市/电信", res.Province, res.City, res.ISP)
	}
	if !res.IsConsumerISP() {
		t.Errorf("1.80.1.1 电信 应判为消费级 ISP")
	}

	// 非中国 IP 视为未命中
	if _, ok := cn.Lookup("8.8.8.8"); ok {
		t.Error("Lookup(8.8.8.8) 命中中国，期望未命中（非中国）")
	}
}
