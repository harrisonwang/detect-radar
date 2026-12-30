package main

import (
	"context"
	"log"
	"strings"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/cache"
	"detect-radar/internal/compare"
	"detect-radar/internal/config"
	"detect-radar/internal/dnsleak"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/netcatalog"
	"detect-radar/internal/netprobe"
	"detect-radar/internal/repository"
	"detect-radar/internal/reputation"
	"detect-radar/internal/scan"
	"detect-radar/internal/telemetry"
)

func initInfrastructure(cfg *config.Config) *Infrastructure {
	infra := &Infrastructure{}

	redisCache, err := cache.NewRedisCache(cache.RedisConfig{
		Addr:     cfg.Redis.Addr,
		Password: cfg.Redis.Password,
		DB:       cfg.Redis.DB,
	}, cfg.IPIntel.CacheTTL)
	if err != nil {
		log.Printf("警告：连接 Redis 失败：%v（已禁用缓存）", err)
	} else {
		infra.RedisCache = redisCache
		log.Printf("已连接 Redis：%s", cfg.Redis.Addr)
	}

	catalog, err := netcatalog.NewNetworkCatalogFromSeedFile(cfg.Catalog.SeedPath)
	if err != nil {
		log.Printf("警告：初始化网络目录失败：%v", err)
	} else {
		infra.Catalog = catalog
		netcatalog.SetDefaultCatalog(catalog)
		cstats := catalog.Stats()
		log.Printf("已从种子文件加载只读内存网络目录（ASN：%d，接入网：%d，别名：%d，公共 DNS：%d，地名：%d）",
			cstats["asn_count"], cstats["access_asn_count"], cstats["alias_count"], cstats["public_dns_count"], cstats["geo_name_count"])
	}

	return infra
}

func cleanupInfrastructure(infra *Infrastructure) {
	if infra.RedisCache != nil {
		infra.RedisCache.Close()
	}
}

func openServingReader(cfg *config.Config, infra *Infrastructure) *ipintel.ServingReader {
	if strings.TrimSpace(cfg.IPIntel.ServingDBPath) == "" {
		return nil
	}
	sr, err := ipintel.OpenServingReader(cfg.IPIntel.ServingDBPath)
	if err != nil {
		log.Fatalf("加载离线 Schema 5 IP 库失败（%s）：%v", cfg.IPIntel.ServingDBPath, err)
	}
	meta := sr.Meta()
	log.Printf("已加载离线 IP Serving 库：%s（schema=%d，L1=%d，L2=%d，ASN=%d，version=%s）",
		cfg.IPIntel.ServingDBPath, meta.SchemaVersion, meta.L1RangeCount, meta.L2OverlayCount, meta.ASNDictCount, sr.VersionKey())
	if infra.RedisCache != nil {
		infra.RedisCache.SetNamespace(sr.VersionKey())
		log.Printf("Redis 缓存命名空间已绑定 Serving 版本：%s", sr.VersionKey())
	}
	return sr
}

func initIPIntelService(cfg *config.Config, infra *Infrastructure, serving *ipintel.ServingReader) *ipintel.IPIntelService {
	registry := adapter.NewRegistry()

	if cfg.IPIntel.CityDBPath != "" || cfg.IPIntel.ASNDBPath != "" {
		local, err := adapter.NewLocalAdapter(cfg.IPIntel.CityDBPath, cfg.IPIntel.ASNDBPath)
		if err != nil {
			log.Printf("警告：加载本地地理数据库失败：%v", err)
		} else {
			registry.SetLocal(local)
			log.Printf("已加载本地地理数据库：城市库=%s，ASN 回退库=%s", cfg.IPIntel.CityDBPath, cfg.IPIntel.ASNDBPath)
		}
	}

	var cnGeo *adapter.IP2RegionCN
	if cfg.IPIntel.CNV4DBPath != "" || cfg.IPIntel.CNV6DBPath != "" {
		cn, err := adapter.NewIP2RegionCN(cfg.IPIntel.CNV4DBPath, cfg.IPIntel.CNV6DBPath)
		if err != nil {
			log.Printf("警告：加载 ip2region 中国地理数据库失败：%v", err)
		} else if cn != nil {
			cnGeo = cn
			log.Printf("已加载 ip2region 中国地理数据库：IPv4=%s，IPv6=%s", cfg.IPIntel.CNV4DBPath, cfg.IPIntel.CNV6DBPath)
		}
	}

	if cfg.IPIntel.IP2LocationKey != "" {
		registry.AddRemote(adapter.NewIP2LocationAdapter(cfg.IPIntel.IP2LocationKey))
		log.Println("已添加 IP2Location 适配器（仅用于离线未覆盖 deep 回退）")
	}
	if cfg.IPIntel.IPAPIISKey != "" {
		registry.AddRemote(adapter.NewIPAPIISAdapter(cfg.IPIntel.IPAPIISKey))
		log.Println("已添加 ipapi.is 适配器（仅用于离线未覆盖 deep 回退）")
	}
	if cfg.IPIntel.BigDataCloudKey != "" {
		registry.AddRemote(adapter.NewBigDataCloudAdapter(cfg.IPIntel.BigDataCloudKey))
		log.Println("已添加 BigDataCloud 适配器（仅用于离线未覆盖 deep 回退）")
	}
	if cfg.IPIntel.IPRegistryKey != "" {
		registry.AddRemote(adapter.NewIPRegistryAdapter(cfg.IPIntel.IPRegistryKey))
		log.Println("已添加 IPRegistry 适配器（仅用于离线未覆盖 deep 回退）")
	}

	var radarService *ipintel.RadarService
	if cfg.IPIntel.CloudflareRadarToken != "" {
		if infra.RedisCache != nil {
			radarService = ipintel.NewRadarService(ipintel.RadarConfig{
				Token:    cfg.IPIntel.CloudflareRadarToken,
				CacheTTL: 24 * time.Hour,
			}, infra.RedisCache.Client())
			log.Println("已初始化 Cloudflare Radar 服务")
		} else {
			log.Printf("警告：Cloudflare Radar 服务依赖 Redis 缓存，已跳过初始化")
		}
	}

	var cnCal *adapter.CNGeoCalibrator
	if cfg.IPIntel.CNGeoDBPath != "" {
		cal, err := adapter.NewCNGeoCalibrator(cfg.IPIntel.CNGeoDBPath)
		if err != nil {
			log.Printf("警告：加载中国地理校准库失败：%v", err)
		} else if cal != nil {
			cnCal = cal
		}
	}

	svc := ipintel.NewIPIntelService(registry, infra.RedisCache, serving, radarService, cnGeo)
	svc.SetCNGeoCalibrator(cnCal)
	svc.SetL3DailyLimit(cfg.IPIntel.L3DailyLimit)
	if cfg.IPIntel.L3DailyLimit > 0 {
		log.Printf("已启用 L3 远程 API 每日熔断保护：上限 %d 次/天", cfg.IPIntel.L3DailyLimit)
	}
	return svc
}

func startTelemetry(cfg *config.Config) (*telemetry.Store, *journal.Journal, func()) {
	store, err := telemetry.Open(telemetry.Options{
		Path:              cfg.Telemetry.Path,
		RetentionEnabled:  cfg.Telemetry.RetentionEnabled,
		ScanRetention:     time.Duration(cfg.Telemetry.ScanRetentionDays) * 24 * time.Hour,
		FeedbackRetention: time.Duration(cfg.Telemetry.FeedbackRetentionDays) * 24 * time.Hour,
	})
	if err != nil {
		log.Fatal("打开遥测数据库失败：", err)
	}

	var cleanups []func()
	cleanups = append(cleanups, func() { _ = store.Close() })

	var mailer *journal.Mailer
	if cfg.Mail.Enabled() {
		outbox, err := repository.NewMailOutbox(store.DB())
		if err != nil {
			log.Fatal("初始化邮件队列失败：", err)
		}
		mailer = journal.NewMailer(outbox, cfg.Mail)
		mailCtx, cancelMail := context.WithCancel(context.Background())
		mailDone := make(chan struct{})
		go func() {
			defer close(mailDone)
			mailer.Run(mailCtx)
		}()
		cleanups = append(cleanups, func() { cancelMail(); <-mailDone })
		log.Println("[邮件] Cloudflare 发信已启用")
	}

	j := journal.NewJournal(store, mailer)
	if cfg.Telemetry.RetentionEnabled {
		cleanupCtx, cancelCleanup := context.WithCancel(context.Background())
		cleanupDone := make(chan struct{})
		go func() {
			defer close(cleanupDone)
			cleanupTelemetry(cleanupCtx, store, cfg.Telemetry.CleanupInterval)
		}()
		cleanups = append(cleanups, func() { cancelCleanup(); <-cleanupDone })
	}

	stop := func() {
		for i := len(cleanups) - 1; i >= 0; i-- {
			cleanups[i]()
		}
	}
	return store, j, stop
}

func buildServices(cfg *config.Config, infra *Infrastructure, servingReader *ipintel.ServingReader, ipIntelService *ipintel.IPIntelService, j *journal.Journal) (*Services, func()) {
	consistencyService := scan.NewConsistencyService()
	reputationService := reputation.NewReputationService(cfg.Reputation)

	var ipLookupService *ipintel.IPLookupService
	if servingReader != nil {
		ipLookupService = ipintel.NewIPLookupService(servingReader, ipIntelService, reputationService)
	}

	dnsService := dnsleak.NewDNSService(cfg.DNS, ipIntelService, j)
	dnsService.SetCatalog(infra.Catalog)
	dnsTapService := dnsleak.NewDNSTapService(cfg.DNS.Domain, dnsService)
	stunService := netprobe.NewSTUNService()
	rttProbes := netprobe.NewRTTProbeStore()
	compareService := compare.NewCompareService()

	services := &Services{
		IPIntel:     ipIntelService,
		IPLookup:    ipLookupService,
		Serving:     servingReader,
		Consistency: consistencyService,
		Reputation:  reputationService,
		DNS:         dnsService,
		DNSTap:      dnsTapService,
		STUN:        stunService,
		RTTProbes:   rttProbes,
		Compare:     compareService,
		Scan:        scan.NewScanService(ipIntelService, consistencyService, reputationService, cfg.RTT.ServerLat, cfg.RTT.ServerLon, j),
		Journal:     j,
	}
	dnsService.SetScanService(services.Scan)
	services.Scan.SetRTTProbeStore(rttProbes)

	stop := func() {
		_ = services.Scan.Close()
		reputationService.Close()
		_ = dnsService.Close()
		_ = rttProbes.Close()
		compareService.Close()
	}
	return services, stop
}

func cleanupTelemetry(ctx context.Context, store *telemetry.Store, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		for ctx.Err() == nil {
			n, err := store.Prune(ctx, time.Now())
			if err != nil {
				if ctx.Err() == nil {
					log.Printf("[遥测] 清理过期数据失败：%v", err)
				}
				break
			}
			if n < 1000 {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
