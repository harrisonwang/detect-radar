package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"sort"

	"detect-radar/internal/service"
	"detect-radar/internal/telemetry"
)

var skipReasonLabel = map[string]string{
	service.SkipMalformedJSON: "非法 JSON",
	service.SkipNotScanEvent:  "非扫描事件(如 DNS 观测)",
	service.SkipOldFormat:     "旧格式(缺 analysis,不可回放)",
}

type report struct {
	Database     string                 `json:"database"`
	TotalEvents  int                    `json:"total_events"`
	Replayable   int                    `json:"replayable"`
	Skipped      int                    `json:"skipped"`
	SkipReasons  map[string]int         `json:"skip_reasons"`
	ChangedCount int                    `json:"changed_count"`
	OldGradeDist map[string]int         `json:"old_grade_dist"`
	NewGradeDist map[string]int         `json:"new_grade_dist"`
	Flips        []service.ReplayResult `json:"flips"`
}

func main() {
	dbPath := flag.String("db", "data/scans.db", "SQLite 文件路径（只读）")
	failOnDiff := flag.Bool("fail-on-diff", false, "存在结论翻转时以非零退出（部署前闸门用）")
	asJSON := flag.Bool("json", false, "输出机器可读 JSON 而非中文报告")
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "用法：replay [-db 数据库] [-json] [-fail-on-diff]")
		flag.PrintDefaults()
	}
	flag.Parse()

	rep, err := run(*dbPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "回放失败：%v\n", err)
		os.Exit(1)
	}

	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		if err := enc.Encode(rep); err != nil {
			fmt.Fprintf(os.Stderr, "回放结果编码为 JSON 失败：%v\n", err)
			os.Exit(1)
		}
	} else {
		printReport(os.Stdout, rep)
	}

	if *failOnDiff && rep.ChangedCount > 0 {
		os.Exit(2)
	}
}

func run(dbPath string) (*report, error) {
	rep := &report{
		Database:     dbPath,
		SkipReasons:  map[string]int{},
		OldGradeDist: map[string]int{},
		NewGradeDist: map[string]int{},
	}

	visit := func(event []byte) error {
		rep.TotalEvents++
		res := service.ReplayLine(event)
		if !res.Replayable {
			rep.Skipped++
			rep.SkipReasons[res.SkipReason]++
			return nil
		}
		rep.Replayable++
		rep.OldGradeDist[res.OldGrade]++
		rep.NewGradeDist[res.NewGrade]++
		if res.Changed {
			rep.ChangedCount++
			rep.Flips = append(rep.Flips, res)
		}
		return nil
	}
	store, err := telemetry.OpenReadOnly(dbPath)
	if err != nil {
		return nil, err
	}
	defer store.Close()
	if err := store.Walk(context.Background(), visit); err != nil {
		return nil, err
	}
	return rep, nil
}

var gradeOrder = []string{
	service.GradeSS,
	service.GradeS,
	service.GradeA,
	service.GradeB,
	service.GradeC,
	service.GradeD,
	service.GradeLimited,
}

func printReport(w *os.File, rep *report) {
	gradeLabels := map[string]string{
		service.GradeSS:      "SS 极度纯净",
		service.GradeS:       "S 纯净",
		service.GradeA:       "A 基本纯净",
		service.GradeB:       "B 微瑕",
		service.GradeC:       "C 高危风险",
		service.GradeD:       "D 极度高危",
		service.GradeLimited: "? 检测受限",
	}
	displayGrade := func(g string) string {
		if label, ok := gradeLabels[g]; ok {
			return label
		}
		return "未知（" + g + "）"
	}
	fmt.Fprintln(w, "影子回放对比报告")
	fmt.Fprintln(w, "================")
	fmt.Fprintf(w, "数据库:    %s\n", rep.Database)
	fmt.Fprintf(w, "总事件数:  %d\n", rep.TotalEvents)
	fmt.Fprintf(w, "可回放数:  %d\n", rep.Replayable)
	fmt.Fprintf(w, "跳过数:    %d\n", rep.Skipped)

	if rep.Skipped > 0 {
		fmt.Fprintln(w, "\n跳过原因分布:")
		for _, r := range sortedKeys(rep.SkipReasons) {
			label := skipReasonLabel[r]
			if label == "" {
				label = "未知原因（" + r + "）"
			}
			fmt.Fprintf(w, "  %-28s %d\n", label, rep.SkipReasons[r])
		}
	}

	fmt.Fprintf(w, "\n结论翻转: %d / %d 可回放事件\n", rep.ChangedCount, rep.Replayable)
	if rep.ChangedCount > 0 {
		fmt.Fprintln(w, "结论翻转清单:")
		for _, r := range rep.Flips {
			fmt.Fprintf(w, "  %s  评级 %s→%s\n",
				scanPrefix(r.ScanID), displayGrade(r.OldGrade), displayGrade(r.NewGrade))
			if len(r.AddedCodes) > 0 {
				fmt.Fprintf(w, "      + 新增命中: %v\n", r.AddedCodes)
			}
			if len(r.RemovedCodes) > 0 {
				fmt.Fprintf(w, "      - 消失命中: %v\n", r.RemovedCodes)
			}
		}
	}

	if rep.Replayable > 0 {
		fmt.Fprintln(w, "\n评级分布对比 (旧 → 新):")
		fmt.Fprintf(w, "  %-14s %6s %6s\n", "评级", "旧", "新")
		for _, g := range gradeDisplayOrder(rep) {
			fmt.Fprintf(w, "  %-14s %6d %6d\n", displayGrade(g), rep.OldGradeDist[g], rep.NewGradeDist[g])
		}
	}
}

func gradeDisplayOrder(rep *report) []string {
	seen := map[string]bool{}
	var out []string
	for _, g := range gradeOrder {
		if rep.OldGradeDist[g] > 0 || rep.NewGradeDist[g] > 0 {
			out = append(out, g)
			seen[g] = true
		}
	}
	extra := map[string]bool{}
	for g := range rep.OldGradeDist {
		extra[g] = true
	}
	for g := range rep.NewGradeDist {
		extra[g] = true
	}
	var rest []string
	for g := range extra {
		if !seen[g] {
			rest = append(rest, g)
		}
	}
	sort.Strings(rest)
	return append(out, rest...)
}

func sortedKeys(m map[string]int) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func scanPrefix(id string) string {
	const n = 12
	if len(id) <= n {
		if id == "" {
			return "(无 scan_id)"
		}
		return id
	}
	return id[:n] + "…"
}
