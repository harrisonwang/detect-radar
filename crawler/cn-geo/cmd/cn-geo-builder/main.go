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

func main() {
	outPath := flag.String("out", "cn-geo.mmdb", "输出 MMDB 路径")
	apnicDir := flag.String("apnic-dir", "", "APNIC 缓存目录（存放 apnic.db.{aut-num,inet6num,route6}.gz）")
	fetchAPNIC := flag.Bool("fetch-apnic", false, "强制重新从 APNIC 拉取最新 WHOIS 快照")
	asnMMDB := flag.String("asn-mmdb", "", "ASN MMDB 路径（如 IP2LOCATION-LITE-ASN.MMDB 或 GeoLite2-ASN.mmdb）")
	cityMMDBs := flag.String("city-mmdb", "", "城市 MMDB 路径（支持逗号分隔多个，如 IP2LOCATION-LITE-DB11.MMDB,GeoLite2-City.mmdb）")
	ip2regionV4 := flag.String("ip2region-v4", "", "ip2region_v4.xdb 路径（可选）")
	ip2regionV6 := flag.String("ip2region-v6", "", "ip2region_v6.xdb 路径（可选）")
	zxIPv6DB := flag.String("zx-ipv6-db", "", "ZX IP 地址数据库 ipv6wry.db 路径（可选，仅非商业/公益用途需注明来源）")
	userAgent := flag.String("user-agent", "", "自定义 HTTP User-Agent")
	showVersion := flag.Bool("version", false, "打印版本后退出")
	flag.Parse()

	if *showVersion {
		fmt.Println("cn-geo-builder", builder.Version)
		return
	}

	var apnicData *builder.APNICData
	if *apnicDir != "" || *fetchAPNIC {
		dir := *apnicDir
		if dir == "" {
			tmpDir, err := os.MkdirTemp("", "cn-geo-apnic-*")
			if err != nil {
				log.Fatalf("创建临时目录失败: %v", err)
			}
			defer os.RemoveAll(tmpDir)
			dir = tmpDir
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		autPath, inet6Path, route6Path, err := builder.EnsureAPNICFiles(ctx, dir, *fetchAPNIC, strings.TrimSpace(*userAgent))
		if err != nil {
			log.Fatalf("获取 APNIC 数据失败: %v", err)
		}
		apnicData, err = builder.LoadAPNIC(autPath, inet6Path, route6Path)
		if err != nil {
			log.Fatalf("解析 APNIC 数据失败: %v", err)
		}
		log.Printf("[apnic] 省级 ASN=%d, IPv6 规则=%d", len(apnicData.ASNProvinces), len(apnicData.V6Rules))
	}

	var asnReader *builder.ASNReader
	if *asnMMDB != "" {
		var err error
		asnReader, err = builder.OpenASNReader(*asnMMDB)
		if err != nil {
			log.Fatalf("打开 ASN MMDB 失败: %v", err)
		}
		defer asnReader.Close()
	}

	var cityReaders []*builder.CityMMDBReader
	for _, raw := range strings.Split(*cityMMDBs, ",") {
		p := strings.TrimSpace(raw)
		if p == "" {
			continue
		}
		r, err := builder.OpenCityMMDBReader(p)
		if err != nil {
			log.Fatalf("打开城市 MMDB 失败: %v", err)
		}
		defer r.Close()
		cityReaders = append(cityReaders, r)
	}

	var xdbReader *builder.IP2RegionReader
	if *ip2regionV4 != "" || *ip2regionV6 != "" {
		var err error
		xdbReader, err = builder.OpenIP2RegionReader(*ip2regionV4, *ip2regionV6)
		if err != nil {
			log.Fatalf("打开 ip2region 失败: %v", err)
		}
		defer xdbReader.Close()
	}

	var zxRules []builder.ZXIPv6Rule
	if *zxIPv6DB != "" {
		var err error
		zxRules, err = builder.LoadZXIPv6(*zxIPv6DB)
		if err != nil {
			log.Fatalf("加载 ZX IPv6 库失败: %v", err)
		}
		log.Printf("[zx-ipv6] 已提取合并国内省级 IPv6 前缀=%d", len(zxRules))
	}

	if err := os.MkdirAll(filepath.Dir(*outPath), 0o755); err != nil && filepath.Dir(*outPath) != "." {
		log.Fatalf("创建输出目录失败: %v", err)
	}
	tmpOut := *outPath + ".tmp"
	f, err := os.OpenFile(tmpOut, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		log.Fatalf("创建输出文件失败: %v", err)
	}

	stats, err := builder.BuildMMDB(builder.BuildInput{
		APNIC:      apnicData,
		ASNReader:  asnReader,
		CityMMDBs:  cityReaders,
		IP2Region:  xdbReader,
		ZXIPv6:     zxRules,
		BuildEpoch: time.Now().Unix(),
	}, f)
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
