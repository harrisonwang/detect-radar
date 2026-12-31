package main

import (
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/logger"
	"github.com/gofiber/fiber/v2/middleware/recover"

	"detect-radar/internal/cache"
	"detect-radar/internal/compare"
	"detect-radar/internal/config"
	"detect-radar/internal/dnsleak"
	"detect-radar/internal/handler"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/middleware"
	"detect-radar/internal/netcatalog"
	"detect-radar/internal/netprobe"
	"detect-radar/internal/reputation"
	"detect-radar/internal/scan"
	"detect-radar/internal/util"
)

type Services struct {
	IPIntel     *ipintel.IPIntelService
	IPLookup    *ipintel.IPLookupService
	Serving     *ipintel.ServingReader
	Scan        *scan.ScanService
	Consistency *scan.ConsistencyService
	DNS         *dnsleak.DNSService
	DNSTap      *dnsleak.DNSTapService
	STUN        *netprobe.STUNService
	Reputation  *reputation.ReputationService
	RTTProbes   *netprobe.RTTProbeStore
	Compare     *compare.CompareService
	Journal     *journal.Journal
}

type Infrastructure struct {
	RedisCache *cache.RedisCache
	Catalog    *netcatalog.NetworkCatalog
}

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatal("加载配置失败：", err)
	}

	infra := initInfrastructure(cfg)
	defer cleanupInfrastructure(infra)

	servingReader := openServingReader(cfg, infra)
	if servingReader != nil {
		defer servingReader.Close()
	}

	ipIntelService, geoMgr := initIPIntelService(cfg, infra, servingReader)
	defer geoMgr.Close()
	_, j, stopTelemetry := startTelemetry(cfg)
	defer stopTelemetry()

	services, stopServices := buildServices(cfg, infra, servingReader, ipIntelService, j)
	defer stopServices()

	if cfg.DNS.DNSTapAddr != "" {
		if err := services.DNSTap.Start(cfg.DNS.DNSTapAddr); err != nil {
			log.Printf("警告：启动 DNSTap 服务失败：%v", err)
		}
	}
	if cfg.STUN.Addr != "" {
		if err := services.STUN.Start(cfg.STUN.Addr); err != nil {
			log.Printf("警告：启动 STUN 服务失败：%v", err)
		}
	}

	app := fiber.New(fiber.Config{
		AppName:                 "Detect Radar API",
		Immutable:               true,
		ReadTimeout:             cfg.Server.ReadTimeout,
		WriteTimeout:            cfg.Server.WriteTimeout,
		BodyLimit:               256 * 1024,
		EnableTrustedProxyCheck: true,
		TrustedProxies:          cfg.Server.TrustedProxies,
		ProxyHeader:             cfg.Server.ProxyHeader,
		EnableIPValidation:      true,
	})

	app.Use(recover.New())
	app.Use(logger.New())
	app.Use(middleware.CORS(cfg.CORS))
	app.Use(middleware.RateLimit(cfg.RateLimit))

	setupRoutes(app, services, cfg)

	go func() {
		if err := app.Listen(cfg.Server.Port); err != nil {
			log.Fatal("启动服务失败：", err)
		}
	}()

	log.Printf("服务已启动，监听端口：%s（支持 SIGHUP 无感热重载离线地理库）", cfg.Server.Port)

	reloadCh := make(chan os.Signal, 1)
	signal.Notify(reloadCh, syscall.SIGHUP)
	reloadStop := make(chan struct{})
	reloadDone := make(chan struct{})
	go func() {
		defer close(reloadDone)
		for {
			select {
			case <-reloadCh:
				geoMgr.ReloadAll()
			case <-reloadStop:
				return
			}
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, os.Interrupt, syscall.SIGTERM)
	<-quit

	signal.Stop(reloadCh)
	close(reloadStop)
	<-reloadDone

	log.Println("正在关闭服务……")
	if services.DNSTap != nil {
		services.DNSTap.Stop()
	}
	if services.STUN != nil {
		services.STUN.Stop()
	}
	if err := app.Shutdown(); err != nil {
		log.Fatal("服务关闭失败：", err)
	}

	log.Println("服务已退出")
}

func setupRoutes(app *fiber.App, services *Services, cfg *config.Config) {
	api := app.Group("/api/v1")

	api.Get("/health", func(c *fiber.Ctx) error {
		resp := fiber.Map{
			"status":    "healthy",
			"version":   "2.0.0",
			"timestamp": time.Now().UTC().Format(time.RFC3339),
		}
		if services.Serving != nil {
			meta := services.Serving.Meta()
			resp["serving_db"] = fiber.Map{
				"schema_version":   meta.SchemaVersion,
				"built_at":         meta.BuiltAt,
				"l1_range_count":   meta.L1RangeCount,
				"l2_overlay_count": meta.L2OverlayCount,
				"version_key":      services.Serving.VersionKey(),
			}
		}
		return c.JSON(resp)
	})

	api.Get("/ping", func(c *fiber.Ctx) error {
		if services.RTTProbes != nil && c.IsProxyTrusted() {
			if probeID := c.Query("probe_id"); probeID != "" {
				var metaPtr *netprobe.TCPConnMeta
				if !services.RTTProbes.HasMeta(probeID) {
					clientIP := strings.TrimSpace(c.Get("X-Real-IP"))
					if clientIP == "" {
						clientIP = c.IP()
					}
					if meta, ok := netprobe.InspectTCPConnection(clientIP, c.Get("X-Client-Port"), c.Get("X-Server-Addr"), c.Get("X-Server-Port")); ok {
						metaPtr = &meta
					}
				}
				services.RTTProbes.RecordWithMeta(probeID, c.Get("X-TCP-RTT"), metaPtr)
			}
		}
		if ip := util.CanonicalIP(c.IP()); util.IsGlobalPublicIP(ip) {
			if strings.Contains(ip, ":") {
				c.Set("X-IP-Family", "6")
			} else {
				c.Set("X-IP-Family", "4")
			}
		}
		c.Set("Cache-Control", "no-store")
		return c.SendStatus(fiber.StatusNoContent)
	})

	ipIntelHandler := handler.NewIPIntelHandler(services.IPIntel)
	ipIntelHandler.SetReputationService(services.Reputation)
	ipIntelHandler.SetLookupService(services.IPLookup)
	api.Get("/ip", ipIntelHandler.GetMyIPIntel)
	var lookupAllowedOrigins []string
	if cfg != nil {
		lookupAllowedOrigins = cfg.CORS.AllowOrigins
	}
	api.Get("/ip/lookup", middleware.SameSiteOnly(lookupAllowedOrigins), middleware.RateLimit(config.RateLimitConfig{
		Max:        40,
		Expiration: time.Minute,
	}), ipIntelHandler.LookupIP)
	api.Get("/ip/text", ipIntelHandler.GetMyIPText)
	api.Get("/card.svg", ipIntelHandler.GetMyIPCardSVG)

	scanHandler := handler.NewScanHandler(services.Scan, services.Journal)
	scanHandler.SetDNSService(services.DNS)
	api.Post("/scans", scanHandler.CreateScan)
	api.Get("/scans/:id", scanHandler.GetScan)
	api.Post("/scans/:id/feedback", scanHandler.SubmitFeedback)

	dnsHandler := handler.NewDNSHandler(services.DNS)
	api.Post("/leaks/dns", dnsHandler.CreateLeakTest)
	api.Post("/leaks/dns/assessment", dnsHandler.Assess)
	api.Get("/leaks/dns/:id", dnsHandler.GetLeakResult)

	webrtcHandler := handler.NewWebRTCHandler(services.IPIntel)
	api.Post("/leaks/webrtc/assessment", webrtcHandler.Assess)

	splitHandler := handler.NewSplitHandler(services.IPIntel)
	api.Post("/split/exits", middleware.RateLimit(config.RateLimitConfig{
		Max:        30,
		Expiration: time.Minute,
	}), splitHandler.LookupExits)

	compareHandler := handler.NewCompareHandler(services.Compare, services.IPIntel, services.Scan)
	if cfg != nil {
		compareHandler.SetAllowedOrigins(cfg.CORS.AllowOrigins)
	}
	api.Post("/compare", compareHandler.CreateSession)
	api.Get("/compare/:code", compareHandler.GetSession)
	api.Get("/compare/:code/terminal", compareHandler.SubmitTerminal)
	api.Post("/compare/:code/terminal", compareHandler.SubmitTerminal)
	app.Get("/c/probe.sh", compareHandler.ServeProbeScriptSH)
	app.Get("/c/probe.ps1", compareHandler.ServeProbeScriptPS1)
	app.Get("/c/:code", compareHandler.SubmitTerminal)
	app.Post("/c/:code", compareHandler.SubmitTerminal)
}
