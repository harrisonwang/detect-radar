#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GEODB_ENV_FILE="${GEODB_ENV_FILE:-/etc/detectradar/geodb.env}"
ONLY_MODE="all"

usage() {
  cat <<'EOF'
Usage: update_geodb.sh [--only=overseas|base|all] [--env-file=PATH]

Modes:
  --only=overseas  Daily refresh: ipinfo_lite.mmdb + global-geo.mmdb
  --only=base      Monthly refresh: IP2Location DB11/ASN + ip2region v4/v6 + cn-geo.mmdb
  --only=all       Run both base and overseas (default)

Config file:
  Reads /etc/detectradar/geodb.env by default (override via GEODB_ENV_FILE or --env-file).
  See scripts/geodb.env.example for all supported variables and recommended cron entries.
EOF
}

for arg in "$@"; do
  case "${arg}" in
    --only=*)
      ONLY_MODE="${arg#--only=}"
      ;;
    --env-file=*)
      GEODB_ENV_FILE="${arg#--env-file=}"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: ${arg}" >&2
      usage >&2
      exit 2
      ;;
  esac
done

case "${ONLY_MODE}" in
  all|overseas|base) ;;
  *)
    echo "Invalid --only value: ${ONLY_MODE} (expected overseas, base, or all)" >&2
    exit 2
    ;;
esac

if [[ -f "${GEODB_ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  source "${GEODB_ENV_FILE}"
fi

DATA_DIR="${DATA_DIR:-${SCRIPT_DIR}/../data}"
IP2LOC_DIR="${IP2LOC_DIR:-${DATA_DIR}/ip2location}"
IP2REG_DIR="${IP2REG_DIR:-${DATA_DIR}/ip2region-cn}"
CNGEO_DIR="${CNGEO_DIR:-${DATA_DIR}/cn-geo}"
IPINFO_DIR="${IPINFO_DIR:-${DATA_DIR}/ipinfo}"
GLOBAL_GEO_DIR="${GLOBAL_GEO_DIR:-${DATA_DIR}/global-geo}"

ZXIPV6_DB="${ZXIPV6_DB:-${DATA_DIR}/zx-ipv6/ipv6wry.db}"
CNGEO_BUILDER="${CNGEO_BUILDER:-${SCRIPT_DIR}/../cn-geo-builder}"
GLOBAL_GEO_BUILDER="${GLOBAL_GEO_BUILDER:-${SCRIPT_DIR}/../global-geo-builder}"

# Backwards-compatible with legacy RESTART_SERVICE in /etc/detectradar/geodb.env.
SERVICE_NAME="${SERVICE_NAME:-${RESTART_SERVICE:-}}"
RELOAD_MODE="${RELOAD_MODE:-sighup}" # sighup | restart | none

IP2LOCATION_DOWNLOAD_TOKEN="${IP2LOCATION_DOWNLOAD_TOKEN:-}"
IP2LOC_DB11_CODE="${IP2LOC_DB11_CODE:-DB11LITEMMDB}"
IP2LOC_ASN_CODE="${IP2LOC_ASN_CODE:-DBASNLITEMMDB}"
IP2REG_V4_URL="${IP2REG_V4_URL:-https://github.com/lionsoul2014/ip2region/raw/master/data/ip2region_v4.xdb}"
IP2REG_V6_URL="${IP2REG_V6_URL:-https://github.com/lionsoul2014/ip2region/raw/master/data/ip2region_v6.xdb}"

IPINFO_ENABLED="${IPINFO_ENABLED:-1}"
IPINFO_TOKEN="${IPINFO_TOKEN:-}"
IPINFO_LITE_URL="${IPINFO_LITE_URL:-}"
IPINFO_LITE_DEST="${IPINFO_LITE_DEST:-${IPINFO_DIR}/ipinfo_lite.mmdb}"
IPINFO_MIN_BYTES="${IPINFO_MIN_BYTES:-10000000}"

GLOBAL_GEO_ENABLED="${GLOBAL_GEO_ENABLED:-1}"
GLOBAL_GEO_DEST="${GLOBAL_GEO_DEST:-${GLOBAL_GEO_DIR}/global-geo.mmdb}"
GLOBAL_GEO_MIN_BYTES="${GLOBAL_GEO_MIN_BYTES:-30000}"
GLOBAL_GEO_EXTRA_GEOFEEDS="${GLOBAL_GEO_EXTRA_GEOFEEDS:-}"

LOCK_FILE="${LOCK_FILE:-/tmp/detectradar-geodb.lock}"
if command -v flock >/dev/null 2>&1; then
  exec 9>"${LOCK_FILE}"
  if ! flock -w 300 9; then
    echo "Failed to acquire lock ${LOCK_FILE}" >&2
    exit 1
  fi
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

UPDATED=0
FAILED=0

log() {
  printf '%s [geodb:%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "${ONLY_MODE}" "$*"
}

file_sha256() {
  if [[ ! -f "$1" ]]; then
    echo ""
    return 0
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

install_if_changed() {
  local src="$1"
  local dest="$2"
  local label="$3"
  local old_hash new_hash size_hr
  mkdir -p "$(dirname "${dest}")"
  old_hash="$(file_sha256 "${dest}")"
  new_hash="$(file_sha256 "${src}")"
  size_hr="$(du -h "${src}" | awk '{print $1}')"
  if [[ -n "${old_hash}" && "${old_hash}" == "${new_hash}" ]]; then
    log "${label}: unchanged (${size_hr}, sha256=${new_hash:0:12})"
    return 0
  fi
  local stage="${dest}.tmp.$$"
  cp "${src}" "${stage}"
  chmod 0644 "${stage}"
  mv -f "${stage}" "${dest}"
  UPDATED=$((UPDATED + 1))
  log "${label}: updated (${size_hr}, sha256=${new_hash:0:12})"
}

validate_mmdb() {
  local path="$1"
  local min_bytes="$2"
  python3 - "${path}" "${min_bytes}" <<'PY'
import os, sys

path, min_bytes = sys.argv[1], int(sys.argv[2])
size = os.path.getsize(path)
if size < min_bytes:
    raise SystemExit(f"mmdb too small: {size} < {min_bytes}")

with open(path, "rb") as f:
    head = f.read(64)
    if head.lstrip().startswith((b"<", b"{")):
        raise SystemExit("mmdb appears to be HTML/JSON error payload")
    f.seek(max(0, size - 131072))
    tail = f.read()

marker = b"\xab\xcd\xefMaxMind.com"
idx = tail.rfind(marker)
if idx < 0:
    raise SystemExit("missing MaxMind metadata marker")
meta = tail[idx + len(marker):]

def read_uint_field(buf: bytes, key: bytes) -> int:
    pos = buf.find(key)
    if pos < 0:
        raise SystemExit(f"missing {key.decode()} metadata")
    i = pos + len(key)
    if i >= len(buf):
        raise SystemExit(f"truncated {key.decode()} metadata")
    ctrl = buf[i]
    dtype = ctrl >> 5
    length = ctrl & 0x1f
    if dtype not in (5, 6):
        raise SystemExit(f"unexpected {key.decode()} type={dtype}")
    if i + 1 + length > len(buf):
        raise SystemExit(f"truncated {key.decode()} value")
    return int.from_bytes(buf[i + 1 : i + 1 + length], "big")

ip_ver = read_uint_field(meta, b"ip_version")
if ip_ver != 6:
    raise SystemExit(f"expected dual-stack ip_version=6, got {ip_ver}")
node_count = read_uint_field(meta, b"node_count")
if node_count <= 0:
    raise SystemExit(f"invalid node_count={node_count}")
PY
}

validate_xdb() {
  local path="$1"
  local min_bytes="$2"
  python3 - "${path}" "${min_bytes}" <<'PY'
import os, sys
path, min_bytes = sys.argv[1], int(sys.argv[2])
size = os.path.getsize(path)
if size < min_bytes:
    raise SystemExit(f"xdb too small: {size} < {min_bytes}")
with open(path, "rb") as f:
    head = f.read(64)
if head.lstrip().startswith((b"<", b"{")):
    raise SystemExit("xdb appears to be HTML/JSON error payload")
PY
}

# Downloads a URL without exposing query tokens on the process command line.
curl_download_hidden_url() {
  local url="$1"
  local out_path="$2"
  local max_time="${3:-300}"
  local http_code
  http_code="$(
    curl -sSL --retry 3 --retry-delay 2 --connect-timeout 20 --max-time "${max_time}" \
      --output "${out_path}" --write-out '%{http_code}' --config - <<EOF
url = "${url}"
EOF
  )" || return 1
  if [[ "${http_code}" != "200" ]]; then
    log "ERROR: download returned HTTP ${http_code} for $(basename "${out_path}")"
    return 1
  fi
}

update_ip2location_mmdb() {
  local code="$1"
  local dest="$2"
  local min_bytes="$3"
  local zip_path="${TMP_DIR}/${code}.zip"
  local extract_dir="${TMP_DIR}/${code}"
  mkdir -p "${extract_dir}"

  log "downloading IP2Location ${code}..."
  if ! curl_download_hidden_url \
    "https://www.ip2location.com/download?token=${IP2LOCATION_DOWNLOAD_TOKEN}&file=${code}" \
    "${zip_path}" 300; then
    log "ERROR: download failed for ${code}"
    FAILED=$((FAILED + 1))
    return 1
  fi

  local mmdb_path
  if ! mmdb_path="$(python3 - "${zip_path}" "${extract_dir}" <<'PY'
import os, sys, zipfile
zip_path, extract_dir = sys.argv[1], sys.argv[2]
if not zipfile.is_zipfile(zip_path):
    with open(zip_path, "rb") as f:
        snippet = f.read(160).decode("utf-8", "replace").strip()
    raise SystemExit(f"not a valid zip archive: {snippet}")
with zipfile.ZipFile(zip_path) as zf:
    members = [n for n in zf.namelist() if n.upper().endswith(".MMDB")]
    if not members:
        raise SystemExit(f"no .MMDB file inside zip: {zf.namelist()}")
    target = members[0]
    out_path = os.path.join(extract_dir, os.path.basename(target))
    with zf.open(target) as src, open(out_path, "wb") as dst:
        while True:
            chunk = src.read(1024 * 1024)
            if not chunk:
                break
            dst.write(chunk)
    print(out_path)
PY
  )"; then
    log "ERROR: extract failed for ${code}"
    FAILED=$((FAILED + 1))
    return 1
  fi

  if ! validate_mmdb "${mmdb_path}" "${min_bytes}"; then
    log "ERROR: validation failed for ${code}"
    FAILED=$((FAILED + 1))
    return 1
  fi

  install_if_changed "${mmdb_path}" "${dest}" "IP2Location ${code}"
}

update_ip2region_xdb() {
  local url="$1"
  local dest="$2"
  local min_bytes="$3"
  local label="$4"
  local tmp_file="${TMP_DIR}/$(basename "${dest}")"

  log "downloading ${label}..."
  if ! curl -fsSL --retry 3 --connect-timeout 20 --max-time 180 -o "${tmp_file}" "${url}"; then
    log "ERROR: download failed for ${label}"
    FAILED=$((FAILED + 1))
    return 1
  fi

  if ! validate_xdb "${tmp_file}" "${min_bytes}"; then
    log "ERROR: validation failed for ${label}"
    FAILED=$((FAILED + 1))
    return 1
  fi

  install_if_changed "${tmp_file}" "${dest}" "${label}"
}

build_cn_geo_mmdb() {
  if [[ ! -x "${CNGEO_BUILDER}" ]]; then
    log "cn-geo-builder not found at ${CNGEO_BUILDER}; skipping cn-geo.mmdb"
    return 0
  fi
  local out_tmp="${TMP_DIR}/cn-geo.mmdb"
  local apnic_tmp="${TMP_DIR}/apnic"
  local args=(
    --out "${out_tmp}"
    --apnic-dir "${apnic_tmp}"
    --fetch-apnic
  )
  [[ -f "${IP2LOC_DIR}/IP2LOCATION-LITE-ASN.MMDB" ]] && args+=(--asn-mmdb "${IP2LOC_DIR}/IP2LOCATION-LITE-ASN.MMDB")
  [[ -f "${IP2LOC_DIR}/IP2LOCATION-LITE-DB11.MMDB" ]] && args+=(--city-mmdb "${IP2LOC_DIR}/IP2LOCATION-LITE-DB11.MMDB")
  [[ -f "${IP2REG_DIR}/ip2region_v4.xdb" ]] && args+=(--ip2region-v4 "${IP2REG_DIR}/ip2region_v4.xdb")
  [[ -f "${IP2REG_DIR}/ip2region_v6.xdb" ]] && args+=(--ip2region-v6 "${IP2REG_DIR}/ip2region_v6.xdb")
  [[ -f "${ZXIPV6_DB}" ]] && args+=(--zx-ipv6-db "${ZXIPV6_DB}")

  log "building cn-geo.mmdb via cn-geo-builder..."
  if ! "${CNGEO_BUILDER}" "${args[@]}"; then
    log "ERROR: cn-geo-builder failed"
    FAILED=$((FAILED + 1))
    return 1
  fi
  if ! validate_mmdb "${out_tmp}" 100000; then
    log "ERROR: cn-geo.mmdb validation failed"
    FAILED=$((FAILED + 1))
    return 1
  fi
  install_if_changed "${out_tmp}" "${CNGEO_DIR}/cn-geo.mmdb" "cn-geo.mmdb"
}

update_ipinfo_lite_mmdb() {
  if [[ "${IPINFO_ENABLED}" != "1" ]]; then
    log "IPINFO_ENABLED=${IPINFO_ENABLED}; skipping ipinfo_lite.mmdb"
    return 0
  fi
  local download_url="${IPINFO_LITE_URL}"
  if [[ -z "${download_url}" ]]; then
    if [[ -z "${IPINFO_TOKEN}" ]]; then
      log "IPINFO_TOKEN not set; skipping ipinfo_lite.mmdb"
      return 0
    fi
    download_url="https://ipinfo.io/data/ipinfo_lite.mmdb?token=${IPINFO_TOKEN}"
  fi

  local out_tmp="${TMP_DIR}/ipinfo_lite.mmdb"
  log "downloading ipinfo_lite.mmdb..."
  if ! curl_download_hidden_url "${download_url}" "${out_tmp}" 300; then
    log "ERROR: download failed for ipinfo_lite.mmdb"
    FAILED=$((FAILED + 1))
    return 1
  fi

  if ! validate_mmdb "${out_tmp}" "${IPINFO_MIN_BYTES}"; then
    log "ERROR: validation failed for ipinfo_lite.mmdb"
    FAILED=$((FAILED + 1))
    return 1
  fi

  install_if_changed "${out_tmp}" "${IPINFO_LITE_DEST}" "ipinfo_lite.mmdb"
}

build_global_geo_mmdb() {
  if [[ "${GLOBAL_GEO_ENABLED}" != "1" ]]; then
    log "GLOBAL_GEO_ENABLED=${GLOBAL_GEO_ENABLED}; skipping global-geo.mmdb"
    return 0
  fi
  if [[ ! -x "${GLOBAL_GEO_BUILDER}" ]]; then
    log "global-geo-builder not found at ${GLOBAL_GEO_BUILDER}; skipping global-geo.mmdb"
    return 0
  fi

  local out_tmp="${TMP_DIR}/global-geo.mmdb"
  local args=(--out "${out_tmp}")
  if [[ -n "${GLOBAL_GEO_EXTRA_GEOFEEDS}" ]]; then
    local IFS=','
    for item in ${GLOBAL_GEO_EXTRA_GEOFEEDS}; do
      item="$(printf '%s' "${item}" | xargs)"
      [[ -n "${item}" ]] && args+=(--extra-geofeed "${item}")
    done
  fi

  log "building global-geo.mmdb via global-geo-builder..."
  if ! "${GLOBAL_GEO_BUILDER}" "${args[@]}"; then
    log "ERROR: global-geo-builder failed"
    FAILED=$((FAILED + 1))
    return 1
  fi

  if ! validate_mmdb "${out_tmp}" "${GLOBAL_GEO_MIN_BYTES}"; then
    log "ERROR: global-geo.mmdb validation failed"
    FAILED=$((FAILED + 1))
    return 1
  fi

  install_if_changed "${out_tmp}" "${GLOBAL_GEO_DEST}" "global-geo.mmdb"
}

if [[ "${ONLY_MODE}" == "all" || "${ONLY_MODE}" == "base" ]]; then
  mkdir -p "${IP2LOC_DIR}" "${IP2REG_DIR}" "${CNGEO_DIR}"
  if [[ -n "${IP2LOCATION_DOWNLOAD_TOKEN}" ]]; then
    update_ip2location_mmdb "${IP2LOC_DB11_CODE}" "${IP2LOC_DIR}/IP2LOCATION-LITE-DB11.MMDB" 30000000 || true
    update_ip2location_mmdb "${IP2LOC_ASN_CODE}" "${IP2LOC_DIR}/IP2LOCATION-LITE-ASN.MMDB" 5000000 || true
  else
    log "IP2LOCATION_DOWNLOAD_TOKEN not set; skipping IP2Location MMDB"
  fi
  update_ip2region_xdb "${IP2REG_V4_URL}" "${IP2REG_DIR}/ip2region_v4.xdb" 5000000 "ip2region_v4.xdb" || true
  update_ip2region_xdb "${IP2REG_V6_URL}" "${IP2REG_DIR}/ip2region_v6.xdb" 10000000 "ip2region_v6.xdb" || true
  build_cn_geo_mmdb || true
fi

if [[ "${ONLY_MODE}" == "all" || "${ONLY_MODE}" == "overseas" ]]; then
  mkdir -p "${IPINFO_DIR}" "${GLOBAL_GEO_DIR}"
  update_ipinfo_lite_mmdb || true
  build_global_geo_mmdb || true
fi

if [[ "${UPDATED}" -gt 0 && -n "${SERVICE_NAME}" ]]; then
  case "${RELOAD_MODE}" in
    sighup)
      log "sending SIGHUP to ${SERVICE_NAME} (${UPDATED} file(s) updated)..."
      systemctl kill -s HUP --kill-who=main "${SERVICE_NAME}"
      sleep 1
      systemctl is-active --quiet "${SERVICE_NAME}"
      log "${SERVICE_NAME} reloaded cleanly via SIGHUP"
      ;;
    restart)
      log "restarting ${SERVICE_NAME} (${UPDATED} file(s) updated)..."
      systemctl restart "${SERVICE_NAME}"
      sleep 2
      systemctl is-active --quiet "${SERVICE_NAME}"
      log "${SERVICE_NAME} is active"
      ;;
    none)
      log "RELOAD_MODE=none; skipping signal/restart for ${SERVICE_NAME}"
      ;;
    *)
      log "ERROR: unknown RELOAD_MODE=${RELOAD_MODE}"
      exit 1
      ;;
  esac
fi

if [[ "${FAILED}" -gt 0 ]]; then
  log "completed with ${UPDATED} updated, ${FAILED} failed"
  exit 1
fi

log "completed cleanly (${UPDATED} file(s) updated)"
