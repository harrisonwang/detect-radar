package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/harrisonwang/detect-radar/crawler/cn-geo/internal/builder"
)

type buildFlags struct {
	apnicDir    string
	fetchAPNIC  bool
	asnMMDB     string
	cityMMDBs   string
	ip2regionV4 string
	ip2regionV6 string
	zxIPv6DB    string
	userAgent   string
}

func openBuildInputs(opts buildFlags) (builder.BuildInput, func(), error) {
	var cleanups []func()
	cleanup := func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}
	in := builder.BuildInput{BuildEpoch: time.Now().Unix()}

	if opts.apnicDir != "" || opts.fetchAPNIC {
		dir := opts.apnicDir
		if dir == "" {
			tmpDir, err := os.MkdirTemp("", "cn-geo-apnic-*")
			if err != nil {
				cleanup()
				return in, nil, fmt.Errorf("创建临时目录失败: %w", err)
			}
			cleanups = append(cleanups, func() { _ = os.RemoveAll(tmpDir) })
			dir = tmpDir
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		autPath, inet6Path, route6Path, err := builder.EnsureAPNICFiles(ctx, dir, opts.fetchAPNIC, strings.TrimSpace(opts.userAgent))
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("获取 APNIC 数据失败: %w", err)
		}
		apnicData, err := builder.LoadAPNIC(autPath, inet6Path, route6Path)
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("解析 APNIC 数据失败: %w", err)
		}
		in.APNIC = apnicData
		log.Printf("[apnic] 省级 ASN=%d, IPv6 规则=%d", len(apnicData.ASNProvinces), len(apnicData.V6Rules))
	}

	if opts.asnMMDB != "" {
		r, err := builder.OpenASNReader(opts.asnMMDB)
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("打开 ASN MMDB 失败: %w", err)
		}
		cleanups = append(cleanups, func() { _ = r.Close() })
		in.ASNReader = r
	}

	for _, raw := range strings.Split(opts.cityMMDBs, ",") {
		p := strings.TrimSpace(raw)
		if p == "" {
			continue
		}
		r, err := builder.OpenCityMMDBReader(p)
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("打开城市 MMDB 失败: %w", err)
		}
		cleanups = append(cleanups, func() { _ = r.Close() })
		in.CityMMDBs = append(in.CityMMDBs, r)
	}

	if opts.ip2regionV4 != "" || opts.ip2regionV6 != "" {
		r, err := builder.OpenIP2RegionReader(opts.ip2regionV4, opts.ip2regionV6)
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("打开 ip2region 失败: %w", err)
		}
		cleanups = append(cleanups, func() { _ = r.Close() })
		in.IP2Region = r
	}

	if opts.zxIPv6DB != "" {
		zxRules, err := builder.LoadZXIPv6(opts.zxIPv6DB)
		if err != nil {
			cleanup()
			return in, nil, fmt.Errorf("加载 ZX IPv6 库失败: %w", err)
		}
		in.ZXIPv6 = zxRules
		log.Printf("[zx-ipv6] 已提取合并国内省级 IPv6 前缀=%d", len(zxRules))
	}

	return in, cleanup, nil
}

func main() {
	outPath := flag.String("out", "cn-geo.mmdb", "输出 MMDB 路径")
	var opts buildFlags
	flag.StringVar(&opts.apnicDir, "apnic-dir", "", "APNIC 缓存目录（存放 apnic.db.{aut-num,inet6num,route6}.gz）")
	flag.BoolVar(&opts.fetchAPNIC, "fetch-apnic", false, "强制重新从 APNIC 拉取最新 WHOIS 快照")
	flag.StringVar(&opts.asnMMDB, "asn-mmdb", "", "ASN MMDB 路径（如 IP2LOCATION-LITE-ASN.MMDB 或 GeoLite2-ASN.mmdb）")
	flag.StringVar(&opts.cityMMDBs, "city-mmdb", "", "城市 MMDB 路径（支持逗号分隔多个，如 IP2LOCATION-LITE-DB11.MMDB,GeoLite2-City.mmdb）")
	flag.StringVar(&opts.ip2regionV4, "ip2region-v4", "", "ip2region_v4.xdb 路径（可选）")
	flag.StringVar(&opts.ip2regionV6, "ip2region-v6", "", "ip2region_v6.xdb 路径（可选）")
	flag.StringVar(&opts.zxIPv6DB, "zx-ipv6-db", "", "ZX IP 地址数据库 ipv6wry.db 路径（可选，仅非商业/公益用途需注明来源）")
	flag.StringVar(&opts.userAgent, "user-agent", "", "自定义 HTTP User-Agent")
	showVersion := flag.Bool("version", false, "打印版本后退出")
	flag.Parse()

	if *showVersion {
		fmt.Println("cn-geo-builder", builder.Version)
		return
	}

	in, cleanup, err := openBuildInputs(opts)
	if err != nil {
		log.Fatal(err)
	}
	defer cleanup()

	if err := os.MkdirAll(filepath.Dir(*outPath), 0o755); err != nil && filepath.Dir(*outPath) != "." {
		log.Fatalf("创建输出目录失败: %v", err)
	}
	tmpOut := *outPath + ".tmp"
	f, err := os.OpenFile(tmpOut, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		log.Fatalf("创建输出文件失败: %v", err)
	}

	stats, err := builder.BuildMMDB(in, f)
	if err != nil {
		f.Close()
		os.Remove(tmpOut)
		log.Fatalf("构建 cn-geo.mmdb 失败: %v", err)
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
	log.Printf("[done] %s (%d KB) | root=%d zx=%d slots=%d bgp_asn=%d apnic_v6=%d total=%d",
		*outPath, sizeKB, stats.RootGuards, stats.ZXIPv6Inserted, stats.CarrierSlots,
		stats.BGPASNInserted, stats.APNICV6Inserted, stats.TotalInsertions)
}
