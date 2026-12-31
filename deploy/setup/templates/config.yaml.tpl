# 由 setup 容器渲染生成 —— 不要手改；改 deploy/.env 后执行：
#   docker compose up -d && docker compose restart server
server:
  port: "127.0.0.1:8080"
  read_timeout: 10s
  write_timeout: 10s
  trusted_proxies:
    - "127.0.0.1"
    - "::1"
  proxy_header: "X-Real-IP"

cors:
  allow_origins:
    - "https://${DOMAIN}"
    - "https://4.${DOMAIN}"
    - "https://6.${DOMAIN}"
  allow_methods:
    - "GET"
    - "POST"
    - "OPTIONS"
  allow_headers:
    - "Content-Type"
  allow_credentials: false

rate_limit:
  max: 100
  expiration: 60s

dns:
  domain: "${LEAK_ZONE}"
  ttl: 1h
  dnstap_addr: "127.0.0.1:6000"

stun:
  addr: ":3478"

ipintel:
  # 可选：挂载自建 Schema 5 离线身份库后填写路径（如 "./data/ip_intel_serving.sqlite"）；留空则自动降级使用地理库与远程 API
  serving_db_path: ""
  city_db_path: "./data/dbip-city-lite.mmdb"
  asn_db_path: "./data/dbip-asn-lite.mmdb"
  ipinfo_lite_db_path: "./data/ipinfo/ipinfo_lite.mmdb"
  global_geo_db_path: "./data/global-geo/global-geo.mmdb"
  cn_v4_db_path: "./data/ip2region-cn/ip2region_v4.xdb"
  cn_v6_db_path: "./data/ip2region-cn/ip2region_v6.xdb"
  cn_geo_db_path: "./data/cn-geo/cn-geo.mmdb"
  cache_ttl: 24h
  ipapiis_key: "${IPAPIIS_KEY}"
  bigdatacloud_key: "${BIGDATACLOUD_KEY}"
  ipregistry_key: "${IPREGISTRY_KEY}"
  ip2location_key: "${IP2LOCATION_KEY}"
  cloudflare_radar_token: "${CLOUDFLARE_RADAR_TOKEN}"

redis:
  # 默认不部署 Redis：连不上仅缓存降级，不影响功能
  addr: "127.0.0.1:6379"
  password: ""
  db: 0

catalog:
  seed_path: "/app/seed/catalog_seed.json"

reputation:
  enabled: true
  tor_list_url: "https://check.torproject.org/torbulkexitlist"

telemetry:
  path: "./data/scans.db"
  retention_enabled: true
  scan_retention_days: 90
  feedback_retention_days: 90
  cleanup_interval: 1h

rtt:
  # 本机经纬度：地理-延迟物理下限校验的锚点，setup 自动探测（.env 可覆盖）
  server_lat: ${SERVER_LAT}
  server_lon: ${SERVER_LON}

geodb:
  # scripts/update_geodb.sh 统一读取本配置块与上方 ipintel.*_db_path，不再单独维护 geodb.env
  # 宿主机 systemd 部署请将 service_name 设为 "detectradar"；容器部署留空即可
  service_name: ""
  reload_mode: "sighup" # sighup | restart | none
  ipinfo_enabled: true
  ipinfo_token: ""
  ipinfo_lite_url: ""
  ipinfo_min_bytes: 10000000
  global_geo_enabled: true
  global_geo_min_bytes: 30000
  global_geo_extra_geofeeds: []
  ip2location_download_token: ""
