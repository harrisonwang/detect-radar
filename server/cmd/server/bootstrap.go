package main

import (
	"context"
	"log"
	"strings"
	"sync"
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

type geoReloader struct {
	name   string
	reload func() error
	close  func() error
}

type GeoManager struct {
	mu        sync.Mutex
	reloaders []geoReloader
}

func (m *GeoManager) add(name string, reload func() error, closeFn func() error) {
	m.reloaders = append(m.reloaders, geoReloader{
		name:   name,
		reload: reload,
		close:  closeFn,
	})
}

func (m *GeoManager) ReloadAll() {
	if m == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	log.Println("[GeoReload] 收到 SIGHUP，开始检查并热重载离线地理库……")
	var failed int
	for _, r := range m.reloaders {
		if err := r.reload(); err != nil {
			failed++
			log.Printf("[GeoReload] 警告：%s 热重载失败（已保留旧库继续服务）：%v", r.name, err)
		}
	}
	if failed == 0 {
		log.Println("[GeoReload] 地理库热重载检查完成")
	} else {
		log.Printf("[GeoReload] 地理库热重载完成（%d 项失败，已回退保留旧库）", failed)
	}
}

func (m *GeoManager) Close() {
	if m == nil {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := len(m.reloaders) - 1; i >= 0; i-- {
		if m.reloaders[i].close != nil {
			if err := m.reloaders[i].close(); err != nil {
				log.Printf("[GeoReload] 关闭 %s 失败：%v", m.reloaders[i].name, err)
			}
		}
	}
}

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

func registerRemoteAdapters(cfg *config.Config, registry *adapter.Registry) {
	if cfg.IPIntel.IP2LocationKey != "" {
		registry.AddRemote(adapter.NewIP2LocationAdapter(cfg.IPIntel.IP2LocationKey))
		log.Println("已启用远程适配器：IP2Location（仅用于离线未覆盖段补全）")
	}
	if cfg.IPIntel.IPAPIISKey != "" {
		registry.AddRemote(adapter.NewIPAPIISAdapter(cfg.IPIntel.IPAPIISKey))
		log.Println("已启用远程适配器：ipapi.is（仅用于离线未覆盖段补全）")
	}
	if cfg.IPIntel.BigDataCloudKey != "" {
		registry.AddRemote(adapter.NewBigDataCloudAdapter(cfg.IPIntel.BigDataCloudKey))
		log.Println("已启用远程适配器：BigDataCloud（仅用于离线未覆盖段补全）")
	}
	if cfg.IPIntel.IPRegistryKey != "" {
		registry.AddRemote(adapter.NewIPRegistryAdapter(cfg.IPIntel.IPRegistryKey))
		log.Println("已启用远程适配器：IPRegistry（仅用于离线未覆盖段补全）")
	}
}

func initIPIntelService(cfg *config.Config, infra *Infrastructure, serving *ipintel.ServingReader) (*ipintel.IPIntelService, *GeoManager) {
	registry := adapter.NewRegistry()
	geoMgr := &GeoManager{}

	if cfg.IPIntel.CityDBPath != "" || cfg.IPIntel.ASNDBPath != "" {
		local, err := adapter.NewLocalAdapter(cfg.IPIntel.CityDBPath, cfg.IPIntel.ASNDBPath)
		if err != nil {
			log.Printf("警告：加载本地地理数据库失败：%v", err)
		} else {
			registry.SetLocal(local)
			geoMgr.add("LocalAdapter", local.Reload, local.Close)
		}
	}

	var cnGeo *adapter.IP2RegionCN
	if cfg.IPIntel.CNV4DBPath != "" || cfg.IPIntel.CNV6DBPath != "" {
		cn, err := adapter.NewIP2RegionCN(cfg.IPIntel.CNV4DBPath, cfg.IPIntel.CNV6DBPath)
		if err != nil {
			log.Printf("警告：加载 ip2region 中国地理数据库失败：%v", err)
		} else if cn != nil {
			cnGeo = cn
			geoMgr.add("IP2RegionCN", cn.Reload, cn.Close)
		}
	}

	registerRemoteAdapters(cfg, registry)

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
			geoMgr.add("CNGeoCalibrator", cal.Reload, cal.Close)
		}
	}

	var globalGeo *adapter.GlobalGeoReader
	if cfg.IPIntel.GlobalGeoDBPath != "" {
		gg, err := adapter.NewGlobalGeoReader(cfg.IPIntel.GlobalGeoDBPath)
		if err != nil {
			log.Printf("警告：加载海外官方 Geofeed 地理库失败：%v", err)
		} else if gg != nil {
			globalGeo = gg
			geoMgr.add("GlobalGeo", gg.Reload, gg.Close)
		}
	}

	var ipinfoLite *adapter.IPInfoLiteReader
	if cfg.IPIntel.IPInfoLiteDBPath != "" {
		ii, err := adapter.NewIPInfoLiteReader(cfg.IPIntel.IPInfoLiteDBPath)
		if err != nil {
			log.Printf("警告：加载 IPinfo Lite 地理库失败：%v", err)
		} else if ii != nil {
			ipinfoLite = ii
			geoMgr.add("IPInfoLite", ii.Reload, ii.Close)
		}
	}

	svc := ipintel.NewIPIntelService(registry, infra.RedisCache, serving, radarService, cnGeo)
	svc.SetCNGeoCalibrator(cnCal)
	if globalGeo != nil {
		svc.SetGlobalGeo(globalGeo)
	}
	if ipinfoLite != nil {
		svc.SetIPInfoLite(ipinfoLite)
	}
	svc.SetL3DailyLimit(cfg.IPIntel.L3DailyLimit)
	if cfg.IPIntel.L3DailyLimit > 0 {
		log.Printf("已启用远程 API 每日熔断保护：上限 %d 次/天", cfg.IPIntel.L3DailyLimit)
	}
	return svc, geoMgr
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
