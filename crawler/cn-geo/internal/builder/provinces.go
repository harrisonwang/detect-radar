package builder

import (
	"regexp"
	"strings"
)

type provinceSpec struct {
	full     string
	short    string
	enNames  []string
	patterns []*regexp.Regexp
}

var cnProvinces = []provinceSpec{
	{
		full: "北京市", short: "北京", enNames: []string{"beijing", "peking"},
		patterns: compilePatterns(
			`\bbeijing\s+(?:province|telecom|unicom|mobile|city|municipality|branch|network)\b`,
			`\bbeijing[-_](?:telecom|unicom|mobile|cmnet|man|idc|ct|cu)\b`,
			`\b(?:china169|chinanet|cmnet|unicom|ct|cu)[-_]bj\b`,
			`\bcmnet[-_]beijing\b`,
			`\bbj[-_](?:telecom|unicom|mobile|cmnet|man|idc|ct|cu)\b`,
		),
	},
	{
		full: "天津市", short: "天津", enNames: []string{"tianjin"},
		patterns: compilePatterns(`\btianjin\b`, `[-_]tj(?:\b|[-_])`),
	},
	{
		full: "河北省", short: "河北", enNames: []string{"hebei"},
		patterns: compilePatterns(`\bhebei\b`, `[-_]he(?:\b|[-_])`, `[-_]heb\b`),
	},
	{
		full: "山西省", short: "山西", enNames: []string{"shanxi"},
		patterns: compilePatterns(`\bshanxi\b`, `[-_]sx(?:\b|[-_])`),
	},
	{
		full: "内蒙古自治区", short: "内蒙古", enNames: []string{"inner mongolia", "nei mongol", "neimenggu", "neimeng"},
		patterns: compilePatterns(`\bneimeng\w*\b`, `\binner\s*mongolia\b`, `\bnei\s*mongol\b`, `[-_]nm(?:\b|[-_])`, `[-_]nmg\b`),
	},
	{
		full: "辽宁省", short: "辽宁", enNames: []string{"liaoning"},
		patterns: compilePatterns(`\bliaoning\b`, `[-_]ln(?:\b|[-_])`),
	},
	{
		full: "吉林省", short: "吉林", enNames: []string{"jilin"},
		patterns: compilePatterns(`\bjilin\b`, `[-_]jl(?:\b|[-_])`),
	},
	{
		full: "黑龙江省", short: "黑龙江", enNames: []string{"heilongjiang"},
		patterns: compilePatterns(`\bheilongjiang\b`, `[-_]hl(?:\b|[-_])`, `[-_]hlj\b`),
	},
	{
		full: "上海市", short: "上海", enNames: []string{"shanghai"},
		patterns: compilePatterns(
			`\bshanghai\s+(?:province|telecom|unicom|mobile|city|municipality|branch|network)\b`,
			`\b(?:chinanet|china169|cmnet|unicom|ct|cu)[-_]sh\b`,
			`\bcmnet[-_]shanghai\b`,
			`\bct[-_]network[-_]security[-_]shanghai\b`,
			`[-_]shanghai\b`,
		),
	},
	{
		full: "江苏省", short: "江苏", enNames: []string{"jiangsu"},
		patterns: compilePatterns(`\bjiangsu\b`, `[-_]js(?:\b|[-_])`),
	},
	{
		full: "浙江省", short: "浙江", enNames: []string{"zhejiang"},
		patterns: compilePatterns(`\bzhejiang\b`, `[-_]zj(?:\b|[-_])`),
	},
	{
		full: "安徽省", short: "安徽", enNames: []string{"anhui"},
		patterns: compilePatterns(`\banhui\b`, `[-_]ah(?:\b|[-_])`),
	},
	{
		full: "福建省", short: "福建", enNames: []string{"fujian"},
		patterns: compilePatterns(`\bfujian\b`, `[-_]fj(?:\b|[-_])`),
	},
	{
		full: "江西省", short: "江西", enNames: []string{"jiangxi"},
		patterns: compilePatterns(`\bjiangxi\b`, `[-_]jx(?:\b|[-_])`),
	},
	{
		full: "山东省", short: "山东", enNames: []string{"shandong"},
		patterns: compilePatterns(`\bshandong\b`, `[-_]sd(?:\b|[-_])`),
	},
	{
		full: "河南省", short: "河南", enNames: []string{"henan"},
		patterns: compilePatterns(`\bhenan\b`, `[-_]ha(?:\b|[-_])`, `[-_]hen\b`),
	},
	{
		full: "湖北省", short: "湖北", enNames: []string{"hubei"},
		patterns: compilePatterns(`\bhubei\b`, `[-_]hb(?:\b|[-_])`, `[-_]hub\b`),
	},
	{
		full: "湖南省", short: "湖南", enNames: []string{"hunan"},
		patterns: compilePatterns(`\bhunan\b`, `[-_]hn(?:\b|[-_])`, `[-_]hun\b`),
	},
	{
		full: "广东省", short: "广东", enNames: []string{"guangdong"},
		patterns: compilePatterns(
			`\bguangdong\b`,
			`[-_]gd(?:\b|[-_])`,
			`\bshenzhen\s+(?:telecom|unicom|mobile|catv|topway)\b`,
			`\bguangzhou\s+(?:telecom|unicom|mobile)\b`,
		),
	},
	{
		full: "广西壮族自治区", short: "广西", enNames: []string{"guangxi"},
		patterns: compilePatterns(`\bguangxi\b`, `[-_]gx(?:\b|[-_])`),
	},
	{
		full: "海南省", short: "海南", enNames: []string{"hainan"},
		patterns: compilePatterns(`\bhainan\b`, `[-_]hi(?:\b|[-_])`, `[-_]han\b`),
	},
	{
		full: "重庆市", short: "重庆", enNames: []string{"chongqing"},
		patterns: compilePatterns(`\bchongqing\b`, `[-_]cq(?:\b|[-_])`),
	},
	{
		full: "四川省", short: "四川", enNames: []string{"sichuan"},
		patterns: compilePatterns(`\bsichuan\b`, `[-_]sc(?:\b|[-_])`),
	},
	{
		full: "贵州省", short: "贵州", enNames: []string{"guizhou"},
		patterns: compilePatterns(`\bguizhou\b`),
	},
	{
		full: "云南省", short: "云南", enNames: []string{"yunnan"},
		patterns: compilePatterns(`\byunnan\b`, `[-_]yn(?:\b|[-_])`),
	},
	{
		full: "西藏自治区", short: "西藏", enNames: []string{"tibet", "xizang"},
		patterns: compilePatterns(`\bxizang\b`, `\btibet\b`, `[-_]xz(?:\b|[-_])`),
	},
	{
		full: "陕西省", short: "陕西", enNames: []string{"shaanxi"},
		patterns: compilePatterns(`\bshaanxi\b`, `[-_]sn(?:\b|[-_])`, `[-_]saa\b`),
	},
	{
		full: "甘肃省", short: "甘肃", enNames: []string{"gansu"},
		patterns: compilePatterns(`\bgansu\b`, `[-_]gs(?:\b|[-_])`),
	},
	{
		full: "青海省", short: "青海", enNames: []string{"qinghai"},
		patterns: compilePatterns(`\bqinghai\b`, `[-_]qh(?:\b|[-_])`),
	},
	{
		full: "宁夏回族自治区", short: "宁夏", enNames: []string{"ningxia"},
		patterns: compilePatterns(`\bningxia\b`, `[-_]nx(?:\b|[-_])`),
	},
	{
		full: "新疆维吾尔自治区", short: "新疆", enNames: []string{"xinjiang"},
		patterns: compilePatterns(`\bxinjiang\b`, `[-_]xj(?:\b|[-_])`),
	},
}

var cloudKeywordRe = regexp.MustCompile(`(?i)\b(aliyun|alibaba|alicloud|tencent|qcloud|huawei|baidu|bytedance|volcengine|ucloud|ksyun|kingsoft|jdcloud|chinacache|wangsu|cdn)\b`)

var hqAddressMarkers = []string{
	"jin-rong", "jinrong", "100032", "100033", "financial street",
	"xicheng", "fuxingmen", "dongdan", "no.21", "no.31", "no.29",
}

var multiProvinceASNs = map[uint32]bool{
	4134: true, 4809: true, 4837: true, 9929: true, 9808: true, 58453: true,
	4538: true, 23910: true, 24400: true, 4847: true, 9394: true, 7497: true, 17430: true,
	37963: true, 45102: true, 45090: true, 132203: true, 132591: true, 38365: true,
	55967: true, 55990: true, 136907: true, 139646: true, 59019: true, 137718: true,
	24429: true, 58563: true, 134764: true,
	13335: true, 15169: true, 16509: true, 8075: true, 32934: true,
}

func compilePatterns(exprs ...string) []*regexp.Regexp {
	out := make([]*regexp.Regexp, 0, len(exprs))
	for _, e := range exprs {
		out = append(out, regexp.MustCompile(`(?i)`+e))
	}
	return out
}

func IsMultiProvinceASN(asn uint32) bool {
	return multiProvinceASNs[asn]
}

func IsHQPoisonProvince(prov string) bool {
	return prov == "北京市" || prov == "上海市"
}

func CanonicalProvince(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || s == "0" {
		return ""
	}
	low := strings.ToLower(s)
	if strings.Contains(low, "hong kong") || strings.Contains(s, "香港") ||
		strings.Contains(low, "macau") || strings.Contains(low, "macao") || strings.Contains(s, "澳门") || strings.Contains(s, "澳門") ||
		strings.Contains(low, "taiwan") || strings.Contains(s, "台湾") || strings.Contains(s, "臺灣") {
		return ""
	}
	if strings.Contains(low, "shaanxi") {
		return "陕西省"
	}
	for _, p := range cnProvinces {
		if strings.HasPrefix(s, p.short) {
			return p.full
		}
		for _, en := range p.enNames {
			if low == en || strings.Contains(low, en) {
				return p.full
			}
		}
	}
	return ""
}

func isHQAddressLine(line string) bool {
	low := strings.ToLower(line)
	for _, m := range hqAddressMarkers {
		if strings.Contains(low, m) {
			return true
		}
	}
	return false
}

func DetectStrictProvince(name string, descr []string) string {
	firstDescr := ""
	allCheck := name
	for i, d := range descr {
		if i < 2 {
			allCheck += " " + d
		}
		if firstDescr == "" && !isHQAddressLine(d) {
			firstDescr = d
		}
	}
	if cloudKeywordRe.MatchString(allCheck) {
		return ""
	}
	head := strings.TrimSpace(name + " ; " + firstDescr)
	if head == ";" {
		return ""
	}

	var matched string
	for _, p := range cnProvinces {
		for _, re := range p.patterns {
			if re.MatchString(head) {
				if matched != "" && matched != p.full {
					return ""
				}
				matched = p.full
				break
			}
		}
	}
	return matched
}

func DetectCarrierISP(text string) string {
	low := strings.ToLower(text)
	switch {
	case strings.Contains(low, "chinanet") || strings.Contains(low, "chinatelecom") || strings.Contains(low, "china telecom") || strings.Contains(text, "电信"):
		return "中国电信"
	case strings.Contains(low, "cmnet") || strings.Contains(low, "china mobile") || strings.Contains(low, "chinamobile") || strings.Contains(text, "移动"):
		return "中国移动"
	case strings.Contains(low, "china169") || strings.Contains(low, "unicom") || strings.Contains(low, "cnc group") || strings.Contains(text, "联通"):
		return "中国联通"
	case strings.Contains(low, "cernet") || strings.Contains(text, "教育网"):
		return "教育网"
	case strings.Contains(low, "cbnet") || strings.Contains(low, "china broadcasting") || strings.Contains(text, "广电"):
		return "中国广电"
	default:
		return ""
	}
}
