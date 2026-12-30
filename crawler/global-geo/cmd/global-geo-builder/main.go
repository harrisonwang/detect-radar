package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/harrisonwang/detect-radar/crawler/global-geo/internal/builder"
)

func main() {
	outPath := flag.String("out", "global-geo.mmdb", "输出 MMDB 路径")
	extraFeeds := flag.String("extra-geofeed", "", "附加 RFC 8805 Geofeed CSV 路径或 URL（逗号分隔）")
	allowPartial := flag.Bool("allow-partial", true, "单个公开源失败时继续使用其余源")
	skipVultr := flag.Bool("skip-vultr", false, "跳过 Vultr 官方 Geofeed")
	skipDO := flag.Bool("skip-do", false, "跳过 DigitalOcean 官方 Geofeed")
	skipLinode := flag.Bool("skip-linode", false, "跳过 Linode/Akamai 官方 Geofeed")
	skipAWS := flag.Bool("skip-aws", false, "跳过 AWS ip-ranges.json")
	skipOracle := flag.Bool("skip-oracle", false, "跳过 Oracle Cloud public_ip_ranges.json")
	skipGCP := flag.Bool("skip-gcp", false, "跳过 Google Cloud cloud.json")
	timeout := flag.Duration("timeout", 90*time.Second, "全量拉取超时时间")
	userAgent := flag.String("user-agent", builder.DefaultUserAgent, "自定义 HTTP User-Agent")
	showVersion := flag.Bool("version", false, "打印版本后退出")
	flag.Parse()

	if *showVersion {
		fmt.Println("global-geo-builder", builder.Version)
		return
	}

	var extras []string
	for _, s := range strings.Split(*extraFeeds, ",") {
		if t := strings.TrimSpace(s); t != "" {
			extras = append(extras, t)
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()

	entries, err := builder.FetchAllEntries(ctx, builder.FetchOptions{
		HTTPClient:   &http.Client{Timeout: 25 * time.Second},
		UserAgent:    strings.TrimSpace(*userAgent),
		AllowPartial: *allowPartial,
		SkipVultr:    *skipVultr,
		SkipDO:       *skipDO,
		SkipLinode:   *skipLinode,
		SkipAWS:      *skipAWS,
		SkipOracle:   *skipOracle,
		SkipGCP:      *skipGCP,
		ExtraFeeds:   extras,
	})
	if err != nil {
		log.Fatalf("拉取海外地理源失败: %v", err)
	}

	if dir := filepath.Dir(*outPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			log.Fatalf("创建输出目录失败: %v", err)
		}
	}

	tmpOut := *outPath + ".tmp"
	f, err := os.OpenFile(tmpOut, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		log.Fatalf("创建临时输出文件失败: %v", err)
	}

	stats, err := builder.BuildMMDB(builder.BuildInput{
		Entries:    entries,
		BuildEpoch: time.Now().Unix(),
	}, f)
	if err != nil {
		f.Close()
		os.Remove(tmpOut)
		log.Fatalf("构建 global-geo.mmdb 失败: %v", err)
	}
	if err := f.Close(); err != nil {
		os.Remove(tmpOut)
		log.Fatalf("关闭输出文件失败: %v", err)
	}
	if err := os.Rename(tmpOut, *outPath); err != nil {
		os.Remove(tmpOut)
		log.Fatalf("原子替换输出文件失败: %v", err)
	}

	fi, _ := os.Stat(*outPath)
	var sizeKB int64
	if fi != nil {
		sizeKB = fi.Size() / 1024
	}
	log.Printf("[done] %s (%d KB) | total=%d skipped_cn=%d skipped_invalid=%d sources=%v",
		*outPath, sizeKB, stats.TotalInsertions, stats.SkippedCN, stats.SkippedInvalid, stats.BySource)
}
