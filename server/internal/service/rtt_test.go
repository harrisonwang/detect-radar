package service

import (
	"math"
	"sort"
	"strings"
	"testing"
	"time"
	"unsafe"

	"detect-radar/internal/model"
)

// laCoords 生产机房洛杉矶坐标，多处复用。
var laCoords = rttServerCoords{Lat: 34.0522, Lon: -118.2437}

// ---- 头解析：µs → ms，缺失/垃圾/负数/0/离谱值一律按缺失 ----

func TestParseTCPInfoMS(t *testing.T) {
	cases := []struct {
		name   string
		raw    string
		wantMS float64
		wantOK bool
	}{
		{"正常 1500µs=1.5ms", "1500", 1.5, true},
		{"整数毫秒 42000µs=42ms", "42000", 42, true},
		{"空串（本地无 nginx）", "", 0, false},
		{"缺头等价空串", "", 0, false},
		{"非整数垃圾", "abc", 0, false},
		{"带小数点非整数", "12.5", 0, false},
		{"负数不可能", "-5", 0, false},
		{"零按无数据（否则 geo violation 恒真）", "0", 0, false},
		{"离谱 70000ms > 60s 上限", "70000000", 0, false},
		{"边界内 59999ms 仍采信", "59999000", 59999, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			ms, ok := parseTCPInfoMS(c.raw)
			if ok != c.wantOK {
				t.Fatalf("ok = %v, want %v", ok, c.wantOK)
			}
			if ok && math.Abs(ms-c.wantMS) > 1e-9 {
				t.Fatalf("ms = %v, want %v", ms, c.wantMS)
			}
		})
	}
}

// ---- 服务端 min/median/jitter 重算 ----

func TestSliceAggregates(t *testing.T) {
	if got := sliceMin([]float64{30, 10, 20}); got != 10 {
		t.Fatalf("min = %v, want 10", got)
	}
	if got := sliceMedian([]float64{10, 30, 20}); got != 20 { // 奇数取中位
		t.Fatalf("median(奇) = %v, want 20", got)
	}
	if got := sliceMedian([]float64{10, 20, 30, 40}); got != 25 { // 偶数取两中位均值
		t.Fatalf("median(偶) = %v, want 25", got)
	}
	if got := sliceJitter([]float64{10, 20, 30, 40}); got != 30 { // max-min
		t.Fatalf("jitter = %v, want 30", got)
	}
}

// deriveRTT 必须用 samples 服务端重算，不信任客户端上报的聚合。
func TestDeriveRTT_RecomputesFromSamplesNotTrustClient(t *testing.T) {
	client := &model.RTTData{
		Samples:  []float64{210, 190, 200},
		MinMS:    999, // 客户端谎报，必须被无视
		MedianMS: 999,
		JitterMS: 999,
		Count:    3,
	}
	out := deriveRTT(client, "", "", &model.IPIntel{}, laCoords)
	if out.ClientMinMS != 190 {
		t.Fatalf("client_min = %v, want 190 (重算而非信客户端)", out.ClientMinMS)
	}
	if out.ClientMedianMS != 200 {
		t.Fatalf("client_median = %v, want 200", out.ClientMedianMS)
	}
	if out.ClientJitterMS != 20 {
		t.Fatalf("client_jitter = %v, want 20", out.ClientJitterMS)
	}
}

// samples 缺失时退回客户端上报的聚合值。
func TestDeriveRTT_FallbackToClientAggregatesWhenNoSamples(t *testing.T) {
	client := &model.RTTData{Samples: nil, MinMS: 55, MedianMS: 60, JitterMS: 12, Count: 5}
	out := deriveRTT(client, "", "", &model.IPIntel{}, laCoords)
	if out.Status != "partial" {
		t.Fatalf("status = %q, want partial (只有客户端)", out.Status)
	}
	if out.ClientMinMS != 55 || out.ClientMedianMS != 60 || out.ClientJitterMS != 12 {
		t.Fatalf("聚合回退未生效: %+v", out)
	}
}

// ---- 地理-延迟下限：已知距离 → 已知最小 RTT ----

func TestHaversineAndGeoLowerBound(t *testing.T) {
	// 赤道上经度差 1° ≈ 111.19 km，往返物理下限 = 距离/100 ≈ 1.11 ms
	dist := haversineKM(0, 0, 0, 1)
	if math.Abs(dist-111.19) > 0.5 {
		t.Fatalf("赤道 1° 距离 = %.3f km, want ≈111.19", dist)
	}
	geoMin := dist * fiberMSPerKM
	if math.Abs(geoMin-1.1119) > 0.01 {
		t.Fatalf("geoMin = %.4f ms, want ≈1.1119", geoMin)
	}
	// 同点距离为 0
	if d := haversineKM(31.2304, 121.4737, 31.2304, 121.4737); d != 0 {
		t.Fatalf("同点距离 = %v, want 0", d)
	}
}

// GeoViolation：容差因子 0.8 的边界语义——实测 TCP RTT 低于「物理下限×0.8」才判违背。
func TestDeriveRTT_GeoViolationAndTolerance(t *testing.T) {
	// 上海 IP，服务器在洛杉矶：距离 ~10400 km，geoMin ~104 ms，阈值 = geoMin*0.8 ~83 ms
	shanghai := &model.IPIntel{Latitude: 31.2304, Longitude: 121.4737}
	dist := haversineKM(shanghai.Latitude, shanghai.Longitude, laCoords.Lat, laCoords.Lon)
	geoMin := dist * fiberMSPerKM
	threshold := geoMin * rttGeoTolerance

	// 5 ms 远低于阈值 → 违背（物理不可能这么快）
	out := deriveRTT(nil, "5000", "", shanghai, laCoords)
	if out.GeoViolation == nil || !*out.GeoViolation {
		t.Fatalf("5ms 应判 geo violation, got %+v (阈值 %.1fms)", out.GeoViolation, threshold)
	}
	if out.GeoDistanceKM == nil || out.GeoMinMS == nil {
		t.Fatal("geo violation 判定时 distance/min 必须一并给出")
	}
	// 派生值经 round1 收敛到 0.1，与全精度期望的偏差 ≤0.06（0.05 + 距离先收敛的传导）
	if math.Abs(*out.GeoMinMS-geoMin) > 0.06 {
		t.Fatalf("geo_min = %.3f, want ≈%.3f", *out.GeoMinMS, geoMin)
	}

	// 90 ms 落在 [阈值 83, geoMin 104] 之间：容差生效则不违背，
	// 若误用 geoMin（无容差）比较则会误判违背——用它证明 0.8 容差确实在起作用。
	if geoMin <= 90 || threshold >= 90 {
		t.Fatalf("测试前提失守: 需 threshold(%.1f) < 90 < geoMin(%.1f)", threshold, geoMin)
	}
	out2 := deriveRTT(nil, "90000", "", shanghai, laCoords)
	if out2.GeoViolation == nil || *out2.GeoViolation {
		t.Fatalf("90ms 在容差带内不应判违背, got %+v", out2.GeoViolation)
	}

	// 120 ms 高于 geoMin：显然不违背
	out3 := deriveRTT(nil, "120000", "", shanghai, laCoords)
	if out3.GeoViolation == nil || *out3.GeoViolation {
		t.Fatalf("120ms 不应判违背, got %+v", out3.GeoViolation)
	}
}

// intel 无坐标（0,0）或本机坐标未配 → geo 字段全为 nil，绝不编造。
func TestDeriveRTT_NilSafeWhenNoCoords(t *testing.T) {
	// intel 无坐标
	out := deriveRTT(nil, "5000", "", &model.IPIntel{}, laCoords)
	if out.GeoViolation != nil || out.GeoMinMS != nil || out.GeoDistanceKM != nil {
		t.Fatalf("intel 无坐标应跳过 geo, got %+v", out)
	}
	// 本机坐标未配（0,0）
	out2 := deriveRTT(nil, "5000", "", &model.IPIntel{Latitude: 31.2, Longitude: 121.4}, rttServerCoords{})
	if out2.GeoViolation != nil || out2.GeoMinMS != nil || out2.GeoDistanceKM != nil {
		t.Fatalf("本机坐标未配应跳过 geo, got %+v", out2)
	}
	// server TCP RTT 缺失 → 无从校验 geo，即便两边有坐标
	out3 := deriveRTT(nil, "", "", &model.IPIntel{Latitude: 31.2, Longitude: 121.4}, laCoords)
	if out3.GeoViolation != nil || out3.GeoMinMS != nil {
		t.Fatalf("无 server TCP RTT 应跳过 geo, got %+v", out3)
	}
}

// ============================================================================
// CN 省会质心兜底：applyCNGeo 清空坐标后，对中国 IP 仍能做 geo 下限校验。
// 坐标只喂物理计算，绝不回写 intel。省会质心带 800km 保守 slack。
// ============================================================================

// CN intel（无坐标）→ 走省会质心兜底：geo 字段齐全、geo_source 自描述、
// 且 geo_min 因 slack 严格小于「无 slack」的下限。
func TestDeriveRTT_CNCentroidFallback(t *testing.T) {
	// 湖南省家宽，ip2region 命中后 intel 无坐标（applyCNGeo 清空）
	intel := &model.IPIntel{Country: "CN", Region: "湖南省", ISP: "电信"}
	out := deriveRTT(nil, "167827", "", intel, laCoords) // server_tcp = 167.827 ms

	if out.GeoSource != "cn_province_centroid" {
		t.Fatalf("geo_source = %q, want cn_province_centroid", out.GeoSource)
	}
	if out.GeoDistanceKM == nil || out.GeoMinMS == nil || out.GeoViolation == nil {
		t.Fatalf("质心兜底应给出完整 geo 字段, got %+v", out)
	}

	// geo_distance_km 报真实大圆距离（0.1 收敛）；geo_min 用 D_eff=D-800 算，故严格小于无 slack 的下限。
	rawDist := haversineKM(28.2282, 112.9388, laCoords.Lat, laCoords.Lon)
	if math.Abs(*out.GeoDistanceKM-rawDist) > 0.06 {
		t.Fatalf("geo_distance_km = %.3f, want ≈真实大圆 %.3f", *out.GeoDistanceKM, rawDist)
	}
	noSlackMin := rawDist * fiberMSPerKM
	if *out.GeoMinMS >= noSlackMin {
		t.Fatalf("geo_min %.3f 应因 slack 严格小于无 slack 值 %.3f", *out.GeoMinMS, noSlackMin)
	}
	// slack 恰好体现为 800km * 0.01ms/km = 8ms 的下降（0.1 收敛引入 ≤0.06 偏差）
	if math.Abs((noSlackMin-*out.GeoMinMS)-cnCentroidSlackKM*fiberMSPerKM) > 0.06 {
		t.Fatalf("slack 未按 800km 生效: no_slack=%.3f slack_min=%.3f", noSlackMin, *out.GeoMinMS)
	}
	// 落库自洽性：geo_min 必须能从落库字段逐字复算（Phase 2 审计口径）
	if want := round1((*out.GeoDistanceKM - cnCentroidSlackKM) * fiberMSPerKM); math.Abs(*out.GeoMinMS-want) > 1e-9 {
		t.Fatalf("geo_min %.3f 无法从落库字段复算（want %.3f）", *out.GeoMinMS, want)
	}
}

// 载荷回归（load-bearing）：真实生产案例——湖南省家宽、server_tcp=167.827ms、client_min≈185.3，
// 长沙→LA 大圆约 11243km、扣 800km slack 后 geo_min≈104ms，绝不应误判 geo violation。
// 这条曾因 applyCNGeo 清坐标而根本跑不到 geo 校验；省会质心补回后必须是「不违背」。
func TestDeriveRTT_CNResidentialRealCaseNoViolation(t *testing.T) {
	client := &model.RTTData{Samples: []float64{185.3, 190.1, 188.7}, Count: 3}
	intel := &model.IPIntel{Country: "CN", Region: "湖南省", ISP: "电信"}
	out := deriveRTT(client, "167827", "", intel, laCoords) // 167.827 ms

	if out.GeoViolation == nil {
		t.Fatal("应算出 geo_violation（非 nil）")
	}
	if *out.GeoViolation {
		t.Fatalf("湖南住宅 167.827ms 不应判 geo violation（geo_min=%.3f, 阈值=%.3f）",
			*out.GeoMinMS, *out.GeoMinMS*rttGeoTolerance)
	}
	// geo_min 落在合理带 [100,125] ms（长沙→LA 约 104ms）
	if *out.GeoMinMS < 100 || *out.GeoMinMS > 125 {
		t.Fatalf("geo_min = %.3f ms 不在合理带 [100,125]", *out.GeoMinMS)
	}
}

// 真阳性：同样声称湖南省，但从 LA 只用 20ms 就应答——物理上不可能在湖南，判 geo violation。
// 这正是「卖中国住宅 IP、实则托管在别处」的代理商画像。
func TestDeriveRTT_CNClaimButFastAnswerIsViolation(t *testing.T) {
	intel := &model.IPIntel{Country: "CN", Region: "湖南省", ISP: "电信"}
	out := deriveRTT(nil, "20000", "", intel, laCoords) // server_tcp = 20 ms
	if out.GeoViolation == nil || !*out.GeoViolation {
		t.Fatalf("声称湖南却 20ms 应答应判 geo violation, got %+v（geo_min=%v）",
			out.GeoViolation, out.GeoMinMS)
	}
	if out.GeoSource != "cn_province_centroid" {
		t.Fatalf("geo_source = %q, want cn_province_centroid", out.GeoSource)
	}
}

// 非 CN 且 intel 自带真实坐标 → geo_source=intel、slack=0、行为不变。
func TestDeriveRTT_IntelCoordsSourceAndNoSlack(t *testing.T) {
	shanghai := &model.IPIntel{Country: "CN", Latitude: 31.2304, Longitude: 121.4737}
	out := deriveRTT(nil, "5000", "", shanghai, laCoords)
	if out.GeoSource != "intel" {
		t.Fatalf("有真实坐标应 geo_source=intel, got %q", out.GeoSource)
	}
	// slack=0：geo_min ≈ 大圆距离/100（0.1 收敛）
	dist := haversineKM(shanghai.Latitude, shanghai.Longitude, laCoords.Lat, laCoords.Lon)
	if out.GeoMinMS == nil || math.Abs(*out.GeoMinMS-dist*fiberMSPerKM) > 0.06 {
		t.Fatalf("intel 坐标 slack 应为 0: geo_min=%v want ≈%.3f", out.GeoMinMS, dist*fiberMSPerKM)
	}
}

// CN intel 但省份不在表内 → geo 字段全 nil，绝不 panic、绝不编造。
func TestDeriveRTT_CNUnmappedRegionNilSafe(t *testing.T) {
	intel := &model.IPIntel{Country: "CN", Region: "火星省"}
	out := deriveRTT(nil, "5000", "", intel, laCoords)
	if out.GeoViolation != nil || out.GeoMinMS != nil || out.GeoDistanceKM != nil || out.GeoSource != "" {
		t.Fatalf("未映射省份应跳过 geo, got %+v", out)
	}
}

// ---- Status 三态转换 + Δ 计算 ----

func TestDeriveRTT_StatusAndDelta(t *testing.T) {
	client := &model.RTTData{Samples: []float64{200, 210, 205}, Count: 3}

	// ok：两侧都有；Δ = client_min - server_tcp_min
	ok := deriveRTTWithServerMin(client, "20000", "3000", 20, &model.IPIntel{}, laCoords)
	if ok.Status != "ok" {
		t.Fatalf("status = %q, want ok", ok.Status)
	}
	if ok.ServerTCPMS != 20 || ok.ServerRTTVarMS != 3 {
		t.Fatalf("server tcp/var = %v/%v, want 20/3", ok.ServerTCPMS, ok.ServerRTTVarMS)
	}
	if ok.DeltaMinMS == nil || math.Abs(*ok.DeltaMinMS-(200-20)) > 1e-9 {
		t.Fatalf("delta_min = %v, want 180", ok.DeltaMinMS)
	}

	// partial：只有客户端
	pc := deriveRTT(client, "", "", &model.IPIntel{}, laCoords)
	if pc.Status != "partial" || pc.DeltaMinMS != nil {
		t.Fatalf("client-only 应 partial 且无 delta, got status=%q delta=%v", pc.Status, pc.DeltaMinMS)
	}

	// partial：只有服务端
	ps := deriveRTTWithServerMin(nil, "20000", "", 20, &model.IPIntel{}, laCoords)
	if ps.Status != "partial" || ps.DeltaMinMS != nil {
		t.Fatalf("server-only 应 partial 且无 delta, got status=%q delta=%v", ps.Status, ps.DeltaMinMS)
	}

	// unavailable：两侧都无
	un := deriveRTT(nil, "", "", &model.IPIntel{}, laCoords)
	if un.Status != "unavailable" {
		t.Fatalf("status = %q, want unavailable", un.Status)
	}
}

// 数值卫生：派生值统一收敛到 0.1 精度，杜绝 152.82299999999998 这类浮点尾噪进 journal/API。
// 用生产真实重现：client_min 157.7（客户端已 0.1 收敛）- server_tcp_min 4.877（µs 换算）
// 在 float64 下等于 152.82299999999998，必须收敛为 152.8。
func TestDeriveRTT_Round1Hygiene(t *testing.T) {
	client := &model.RTTData{Samples: []float64{157.7, 160.34567, 158.9}, Count: 3}
	out := deriveRTTWithServerMin(client, "4877", "", 4.877, &model.IPIntel{Latitude: 31.2304, Longitude: 121.4737}, laCoords)

	assertTenth := func(name string, v float64) {
		t.Helper()
		if math.Abs(v*10-math.Round(v*10)) > 1e-9 {
			t.Fatalf("%s = %v 未收敛到 0.1 精度", name, v)
		}
	}
	assertTenth("client_min", out.ClientMinMS)
	assertTenth("client_median", out.ClientMedianMS)
	assertTenth("client_jitter", out.ClientJitterMS)
	if out.DeltaMinMS != nil {
		assertTenth("delta_min", *out.DeltaMinMS)
	}
	if out.GeoMinMS != nil {
		assertTenth("geo_min", *out.GeoMinMS)
	}
	if out.GeoDistanceKM != nil {
		assertTenth("geo_distance", *out.GeoDistanceKM)
	}
	if out.DeltaMinMS == nil || *out.DeltaMinMS != 152.8 {
		t.Fatalf("delta_min = %v, want 152.8（尾噪重现案例）", out.DeltaMinMS)
	}
}

// connect_ms / conn_reused 原样透传。
func TestDeriveRTT_PassThroughResourceTiming(t *testing.T) {
	cm := 12.5
	reused := true
	client := &model.RTTData{Samples: []float64{100}, Count: 1, ConnectMS: &cm, ConnReused: &reused}
	out := deriveRTT(client, "", "", &model.IPIntel{}, laCoords)
	if out.ConnectMS == nil || *out.ConnectMS != 12.5 {
		t.Fatalf("connect_ms 未透传: %v", out.ConnectMS)
	}
	if out.ConnReused == nil || !*out.ConnReused {
		t.Fatalf("conn_reused 未透传: %v", out.ConnReused)
	}
}

// ============================================================================
// Phase 1「绝不计分」契约的守卫：RTT 块无论零值还是塞满极端值，score() 结论必须一致。
// 这是 rules.go 不得读 a.RTT 的回归护栏——一旦有人让 RTT 参与评分，此测试立即 fail。
// ============================================================================

func TestGrade_RTTNeverDowngradesBelowS(t *testing.T) {
	bases := map[string]func() model.ScanAnalysis{
		"clean": cleanAnalysis,
		"dirty": func() model.ScanAnalysis {
			a := cleanAnalysis()
			a.Identity.Verdict = "datacenter_fail"
			a.Identity.BlacklistHits = []string{"zen.spamhaus.org"}
			a.Privacy.WebRTC.Status = "danger"
			a.Automation.WebdriverDetected = true
			return a
		},
	}
	intel := &model.IPIntel{IP: "203.0.113.1", Country: "US", IsProxy: true, FraudScore: 90}

	extreme := func() model.RTTAnalysis {
		dMin, gmin, dist := 4350.0, 42.0, 12000.0
		viol := true
		reused := false
		return model.RTTAnalysis{
			Status:          "ok",
			ClientMinMS:     4400,
			ClientMedianMS:  4600,
			ClientJitterMS:  3000,
			ServerTCPMS:     0.9,
			ServerTCPMinMS:  0.7,
			ServerRTTVarMS:  800,
			DeltaMinMS:      &dMin,
			GeoMinMS:        &gmin,
			GeoDistanceKM:   &dist,
			GeoViolation:    &viol,
			ConnReused:      &reused,
			Characteristics: []string{ConnCharSuspectedProxyRelay, ConnCharSuspectedTunneling},
		}
	}

	for name, mk := range bases {
		t.Run(name, func(t *testing.T) {
			withZero := mk()
			withZero.RTT = model.RTTAnalysis{}

			withExtreme := mk()
			withExtreme.RTT = extreme()

			g0, diag0 := grade(withZero, intel)
			g1, diag1 := grade(withExtreme, intel)

			if g0 != g1 {
				t.Fatalf("RTT altered grade beyond S cap: zero=%q extreme=%q", g0, g1)
			}
			if c0, c1 := codeSet(diag0), codeSet(diag1); !sameStringSet(c0, c1) {
				t.Fatalf("RTT altered fired diagnosis codes: zero=%v extreme=%v", c0, c1)
			}
		})
	}
}

func codeSet(diag []model.DiagnosisItem) []string {
	var out []string
	for _, d := range diag {
		if d.Code != "" {
			out = append(out, d.Code)
		}
	}
	sort.Strings(out)
	return out
}

func sameStringSet(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// ---- /ping 窗口采样归集池 + 同窗口 delta_min_ms ----

func TestRTTProbeStore_MinAndSingleUseConsume(t *testing.T) {
	now := time.Unix(1700000000, 0)
	store := newRTTProbeStore(5*time.Minute, 16, 16, 0, func() time.Time { return now })
	defer store.Close()

	if !store.Record("probe_abcd1234", "42000") {
		t.Fatal("第一次 Record 应该成功")
	}
	if !store.Record("probe_abcd1234", "18500") {
		t.Fatal("第二次 Record 应该成功")
	}
	if !store.Record("probe_abcd1234", "25000") {
		t.Fatal("第三次 Record 应该成功")
	}

	minMS, ok := store.Consume("probe_abcd1234")
	if !ok || math.Abs(minMS-18.5) > 1e-9 {
		t.Fatalf("Consume = (%v, %v), want (18.5, true)", minMS, ok)
	}
	if _, ok := store.Consume("probe_abcd1234"); ok {
		t.Fatal("Consume 必须一次性消费并删除条目")
	}
}

func TestRTTProbeStore_ValidationCapsAndTTL(t *testing.T) {
	now := time.Unix(1700000000, 0)
	store := newRTTProbeStore(5*time.Minute, 2, 2, 0, func() time.Time { return now })
	defer store.Close()

	// 非法 probe_id 与非法 X-TCP-RTT 直接拒绝且不占容量
	for _, badID := range []string{"", "short", strings.Repeat("a", 65), "bad/id+123", "bad id 123"} {
		if store.Record(badID, "10000") {
			t.Fatalf("非法 probe_id %q 应被拒绝", badID)
		}
	}
	for _, badHeader := range []string{"", "0", "-100", "abc", "70000000"} {
		if store.Record("valid_id_1234", badHeader) {
			t.Fatalf("非法 X-TCP-RTT %q 应被拒绝", badHeader)
		}
	}
	if len(store.entries) != 0 {
		t.Fatalf("无效输入不应占用条目数，got=%d", len(store.entries))
	}

	// 单 ID 采样上限（maxSamples=2）：第 3 次更小值也不得被写入
	if !store.Record("probe_cap_1111", "30000") || !store.Record("probe_cap_1111", "20000") {
		t.Fatal("上限内采样应成功")
	}
	if store.Record("probe_cap_1111", "5000") {
		t.Fatal("超过单 ID maxSamples 上限应拒绝")
	}

	// 总条目上限（maxEntries=2）：插入第 3 个新 ID 时淘汰最老的 probe_cap_1111
	now = now.Add(time.Second)
	if !store.Record("probe_cap_2222", "15000") {
		t.Fatal("第 2 个条目应成功")
	}
	now = now.Add(time.Second)
	if !store.Record("probe_cap_3333", "25000") {
		t.Fatal("达到上限后应淘汰最老条目并写入第 3 个")
	}
	if _, ok := store.Consume("probe_cap_1111"); ok {
		t.Fatal("最老条目应被淘汰")
	}

	// TTL 过期后无法被 Consume，且下次同 ID Record 视为全新窗口
	now = now.Add(6 * time.Minute)
	if _, ok := store.Consume("probe_cap_2222"); ok {
		t.Fatal("过期条目不得被 Consume")
	}
	if !store.Record("probe_cap_3333", "40000") {
		t.Fatal("过期后同 ID 应可作为新窗口重新记录")
	}
	if minMS, ok := store.Consume("probe_cap_3333"); !ok || minMS != 40 {
		t.Fatalf("重新记录后应仅见新窗口值 40ms，got=(%v, %v)", minMS, ok)
	}
}

func TestDeriveRTTWithServerMin_CoexistsWithLegacyDeltaAndGeoViolation(t *testing.T) {
	shanghai := &model.IPIntel{Latitude: 31.2304, Longitude: 121.4737}
	// client_min=55.5, POST /scans srtt=70ms(旧口径 delta_ms=-14.5), /ping 最小 srtt=48.123ms(新口径 delta_min_ms=7.4)
	client := &model.RTTData{ProbeID: "probe_12345678", Samples: []float64{55.5, 62.0, 58.0}, Count: 3}
	out := deriveRTTWithServerMin(client, "70000", "5000", 48.123, shanghai, laCoords)

	if out.Status != "ok" {
		t.Fatalf("status = %q, want ok", out.Status)
	}
	if out.ServerTCPMS != 70 {
		t.Fatalf("server_tcp_ms = %v, want 70", out.ServerTCPMS)
	}
	if out.ServerTCPMinMS != 48.123 {
		t.Fatalf("server_tcp_min_ms = %v, want 48.123（不截断小数）", out.ServerTCPMinMS)
	}
	if out.DeltaMinMS == nil || *out.DeltaMinMS != 7.4 {
		t.Fatalf("delta_min_ms = %v, want 7.4", out.DeltaMinMS)
	}
	if out.GeoViolation == nil || !*out.GeoViolation {
		t.Fatalf("geo_violation 应仍按 server_tcp_ms(70ms < threshold) 判定，got=%v", out.GeoViolation)
	}
}

func TestDeriveRTT_GreaterChinaHKMOTWCoords(t *testing.T) {
	for _, tc := range []struct {
		name  string
		intel *model.IPIntel
	}{
		{"hk_zero_coords", &model.IPIntel{Country: "HK", Region: "香港特别行政区"}},
		{"mo_empty_region", &model.IPIntel{Country: "MO"}},
		{"tw_english_region", &model.IPIntel{Country: "TW", Region: "Taiwan"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := deriveRTT(nil, "50000", "", tc.intel, laCoords)
			if out.GeoSource != "cn_province_centroid" || out.GeoViolation == nil || !*out.GeoViolation {
				t.Fatalf("got GeoSource=%q GeoViolation=%v, want cn_province_centroid + true", out.GeoSource, out.GeoViolation)
			}
		})
	}
}

func TestRTTProbeStore_RecordWithMetaAndConsumeSnapshot(t *testing.T) {
	now := time.Unix(1700000000, 0)
	store := newRTTProbeStore(5*time.Minute, 16, 16, 0, func() time.Time { return now })
	defer store.Close()

	firstMeta := &TCPConnMeta{PeerMSS: 1452, EstMTU: 1492, IPVersion: 4, SndMSS: 1440, Timestamps: true, PeerWScale: 6}
	secondMeta := &TCPConnMeta{PeerMSS: 1460, EstMTU: 1500, IPVersion: 4, SndMSS: 1448, Timestamps: true, PeerWScale: 7}

	if store.HasMeta("probe_meta_1111") {
		t.Fatal("HasMeta should be false before recording")
	}
	if !store.RecordWithMeta("probe_meta_1111", "42000", firstMeta) {
		t.Fatal("RecordWithMeta should succeed")
	}
	if !store.HasMeta("probe_meta_1111") {
		t.Fatal("HasMeta should be true after recording valid meta")
	}
	if !store.RecordWithMeta("probe_meta_1111", "21500", secondMeta) {
		t.Fatal("second RecordWithMeta should succeed")
	}

	minMS, gotMeta, ok := store.ConsumeSnapshot("probe_meta_1111")
	if !ok || math.Abs(minMS-21.5) > 1e-9 || gotMeta == nil || gotMeta.EstMTU != 1492 {
		t.Fatalf("ConsumeSnapshot = (%v, %+v, %v), want minMS=21.5 + firstMeta(EstMTU=1492)", minMS, gotMeta, ok)
	}
	if _, _, ok := store.ConsumeSnapshot("probe_meta_1111"); ok {
		t.Fatal("ConsumeSnapshot should consume entry once")
	}

	if !store.RecordWithMeta("probe_meta_only", "", firstMeta) {
		t.Fatal("meta-only RecordWithMeta should succeed")
	}
	if _, ok := store.Consume("probe_meta_only"); ok {
		t.Fatal("Consume without server RTT should return false and clear entry")
	}

	buf := []byte("cbd2d26945566384")
	aliasedID := unsafe.String(unsafe.SliceData(buf), len(buf))
	if !store.RecordWithMeta(aliasedID, "92058", firstMeta) {
		t.Fatal("RecordWithMeta with aliased probeID should succeed")
	}
	copy(buf, "GET /api/v1/ip  ")
	minMS, gotMeta, ok = store.ConsumeSnapshot("cbd2d26945566384")
	if !ok || math.Abs(minMS-92.058) > 1e-9 || gotMeta == nil {
		t.Fatalf("aliased probeID mutated map key: got (%v, %+v, %v)", minMS, gotMeta, ok)
	}
}

func TestDeriveRTTWithMeta_Characteristics(t *testing.T) {
	ethMeta := &TCPConnMeta{PeerMSS: 1460, EstMTU: 1500, ServerMTU: 1500, IPVersion: 4, SndMSS: 1448, Timestamps: true, PeerWScale: 6}
	clampedMeta := &TCPConnMeta{PeerMSS: 1420, EstMTU: 1460, ServerMTU: 1460, MTUClamped: true, IPVersion: 4, SndMSS: 1408, Timestamps: true, PeerWScale: 7}
	pppoeMeta := &TCPConnMeta{PeerMSS: 1452, EstMTU: 1492, ServerMTU: 1500, IPVersion: 4, SndMSS: 1440, Timestamps: true, PeerWScale: 6}
	wgMeta := &TCPConnMeta{PeerMSS: 1380, EstMTU: 1420, ServerMTU: 1500, IPVersion: 4, SndMSS: 1368, Timestamps: true, PeerWScale: 7}
	cellularMeta := &TCPConnMeta{PeerMSS: 1312, EstMTU: 1372, ServerMTU: 1460, IPVersion: 6, SndMSS: 1300, Timestamps: true, PeerWScale: 7}

	ispIntel := &model.IPIntel{UsageType: "isp", UsageTypeRaw: "isp"}
	mobileIntel := &model.IPIntel{IsMobile: true, UsageType: "isp", UsageTypeRaw: "mobile"}
	hostingIntel := &model.IPIntel{IsHosting: true, UsageType: "hosting", UsageTypeRaw: "hosting"}

	cases := []struct {
		name     string
		client   *model.RTTData
		tcpRTT   string
		minMS    float64
		meta     *TCPConnMeta
		intel    *model.IPIntel
		wantTags []string
	}{
		{
			name:     "no_obvious_anomalies",
			client:   &model.RTTData{Samples: []float64{156.2}},
			tcpRTT:   "154700",
			minMS:    154.7,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "gcp_clamped_direct_is_clean",
			client:   &model.RTTData{Samples: []float64{52.1}},
			tcpRTT:   "51400",
			minMS:    51.4,
			meta:     clampedMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "gcp_clamped_proxy_only_tags_relay",
			client:   &model.RTTData{Samples: []float64{310.6}},
			tcpRTT:   "143000",
			minMS:    143.0,
			meta:     clampedMeta,
			intel:    hostingIntel,
			wantTags: []string{ConnCharSuspectedProxyRelay},
		},
		{
			name:     "isp_1492_mtu_is_clean",
			client:   &model.RTTData{Samples: []float64{42.1}},
			tcpRTT:   "41300",
			minMS:    41.3,
			meta:     pppoeMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "hosting_pppoe_mtu_suppresses_pppoe_tag",
			client:   &model.RTTData{Samples: []float64{42.1}},
			tcpRTT:   "41300",
			minMS:    41.3,
			meta:     pppoeMeta,
			intel:    hostingIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "hosting_low_mtu_tags_suspected_tunneling",
			client:   &model.RTTData{Samples: []float64{198.4}},
			tcpRTT:   "197800",
			minMS:    197.8,
			meta:     wgMeta,
			intel:    hostingIntel,
			wantTags: []string{ConnCharSuspectedTunneling},
		},
		{
			name:     "isp_low_mtu_without_delta_is_clean",
			client:   &model.RTTData{Samples: []float64{262.2}},
			tcpRTT:   "321700",
			minMS:    313.2,
			meta:     cellularMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "mobile_low_mtu_without_delta_is_clean",
			client:   &model.RTTData{Samples: []float64{198.4}},
			tcpRTT:   "197800",
			minMS:    197.8,
			meta:     cellularMeta,
			intel:    mobileIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "mobile_low_mtu_with_proxy_delta_tags_relay_only",
			client:   &model.RTTData{Samples: []float64{246.8}},
			tcpRTT:   "98500",
			minMS:    98.5,
			meta:     cellularMeta,
			intel:    mobileIntel,
			wantTags: []string{ConnCharSuspectedProxyRelay},
		},
		{
			name:     "suspected_proxy_relay",
			client:   &model.RTTData{Samples: []float64{199.3}},
			tcpRTT:   "98700",
			minMS:    98.7,
			meta:     ethMeta,
			intel:    hostingIntel,
			wantTags: []string{ConnCharSuspectedProxyRelay},
		},
		{
			name:     "high_rtt_ratio_guards_minor_delta",
			client:   &model.RTTData{Samples: []float64{235.0}},
			tcpRTT:   "200000",
			minMS:    200.0,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharNoObviousAnomalies},
		},
		{
			name:     "isp_1492_mtu_with_proxy_relay_tags_relay_only",
			client:   &model.RTTData{Samples: []float64{128.4}},
			tcpRTT:   "41200",
			minMS:    41.2,
			meta:     pppoeMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharSuspectedProxyRelay},
		},
		{
			name:     "dual_isp_low_mtu_and_proxy_relay_upgrades_to_tunneling",
			client:   &model.RTTData{Samples: []float64{246.8}},
			tcpRTT:   "98500",
			minMS:    98.5,
			meta:     wgMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharSuspectedTunneling, ConnCharSuspectedProxyRelay},
		},
		{
			name:     "inconclusive_missing_mtu",
			client:   &model.RTTData{Samples: []float64{156.2}},
			tcpRTT:   "154700",
			minMS:    154.7,
			meta:     nil,
			intel:    ispIntel,
			wantTags: []string{ConnCharInconclusive},
		},
		{
			name:     "inconclusive_missing_delta",
			client:   nil,
			tcpRTT:   "154700",
			minMS:    0,
			meta:     ethMeta,
			intel:    ispIntel,
			wantTags: []string{ConnCharInconclusive},
		},
		{
			name:     "partial_missing_delta_with_hosting_tunnel_mtu_tags_tunneling",
			client:   nil,
			tcpRTT:   "197800",
			minMS:    0,
			meta:     wgMeta,
			intel:    hostingIntel,
			wantTags: []string{ConnCharSuspectedTunneling},
		},
		{
			name:     "unavailable",
			client:   nil,
			tcpRTT:   "",
			minMS:    0,
			meta:     nil,
			intel:    ispIntel,
			wantTags: nil,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out := deriveRTTWithMeta(tc.client, tc.tcpRTT, "", tc.minMS, tc.meta, tc.intel, laCoords)
			if !sameStringSet(out.Characteristics, tc.wantTags) {
				t.Fatalf("Characteristics = %v, want %v (out=%+v)", out.Characteristics, tc.wantTags, out)
			}
		})
	}

	// Strict connection hint caps grade at S (never downgrades to B/C/D).
	a := cleanAnalysis()
	a.RTT = deriveRTTWithMeta(
		&model.RTTData{Samples: []float64{246.8}},
		"98500", "", 98.5, wgMeta, &model.IPIntel{}, laCoords,
	)
	g, _ := gradeForScenario(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"}, ScenarioStrict)
	if g != GradeS {
		t.Fatalf("strict grade with conn hint = %q, want %q", g, GradeS)
	}
}

func TestDeriveRTT_AnycastExemptFromGeoViolation(t *testing.T) {
	serverCoords := rttServerCoords{Lat: 22.3193, Lon: 114.1694} // HK
	for _, tc := range []struct {
		name  string
		intel *model.IPIntel
	}{
		{
			name: "warp_anycast",
			intel: &model.IPIntel{
				Country: "FR", Latitude: 48.8566, Longitude: 2.3522,
				IsHosting: true, IsWARP: true,
			},
		},
		{
			name: "cdn_anycast",
			intel: &model.IPIntel{
				Country: "DE", Latitude: 50.1109, Longitude: 8.6821,
				IsHosting: true, IsCDN: true,
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := deriveRTT(nil, "54000", "", tc.intel, serverCoords)
			if out.GeoViolation != nil || out.GeoDistanceKM != nil || out.GeoMinMS != nil {
				t.Fatalf("Anycast exit must skip geo violation check, got %+v", out)
			}
		})
	}
}
