#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_FILE="${CONFIG_FILE:-${SCRIPT_DIR}/../configs/config.yaml}"
ONLY_MODE="all"
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: update_geodb.sh [--only=overseas|base|all] [--config=PATH] [--dry-run]

Modes:
  --only=overseas  Daily refresh: ipinfo_lite.mmdb + global-geo.mmdb
  --only=base      Monthly refresh: IP2Location DB11/ASN + ip2region v4/v6 + cn-geo.mmdb
  --only=all       Run both base and overseas (default)

Options:
  --config=PATH    Unified DetectRadar config.yaml (default: ../configs/config.yaml;
                   also overridable via CONFIG_FILE env var)
  --dry-run        Print resolved paths and settings from config.yaml and exit

Config layout (config.yaml):
  Reads database output paths from ipintel.*_db_path and updater settings from geodb.*:
    geodb:
      service_name: "detectradar"
      reload_mode: "sighup" # sighup | restart | none
      ipinfo_enabled: true
      ipinfo_token: ""
      ipinfo_lite_url: ""
      ipinfo_min_bytes: 10000000
      global_geo_enabled: true
      global_geo_min_bytes: 30000
      global_geo_extra_geofeeds: []
      ip2location_download_token: ""

Recommended root crontab (UTC):
  30 4 * * * /opt/detectradar/scripts/update_geodb.sh --config=/opt/detectradar/configs/config.yaml --only=overseas >> /var/log/detectradar-geodb.log 2>&1
  0 4 3 * * /opt/detectradar/scripts/update_geodb.sh --config=/opt/detectradar/configs/config.yaml --only=base >> /var/log/detectradar-geodb.log 2>&1
EOF
}

for arg in "$@"; do
  case "${arg}" in
    --only=*)
      ONLY_MODE="${arg#--only=}"
      ;;
    --config=*)
      CONFIG_FILE="${arg#--config=}"
      ;;
    --dry-run)
      DRY_RUN=1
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

if [[ ! -f "${CONFIG_FILE}" ]]; then
  echo "Config file not found: ${CONFIG_FILE}" >&2
  echo "Pass --config=/path/to/config.yaml or set CONFIG_FILE." >&2
  exit 2
fi

load_yaml_config() {
  python3 - "${CONFIG_FILE}" <<'PY'
import os, re, shlex, sys

cfg_path = os.path.abspath(sys.argv[1])
cfg_dir = os.path.dirname(cfg_path)
if os.path.basename(cfg_dir) == "configs":
    base_dir = os.path.dirname(cfg_dir)
elif os.path.basename(os.path.dirname(cfg_dir)) == "releases":
    base_dir = os.path.dirname(os.path.dirname(cfg_dir))
else:
    base_dir = cfg_dir

def strip_comment(val: str) -> str:
    in_s = False
    in_d = False
    esc = False
    out = []
    for i, ch in enumerate(val):
        if esc:
            out.append(ch)
            esc = False
            continue
        if in_d and ch == "\\":
            out.append(ch)
            esc = True
            continue
        if ch == "'" and not in_d:
            in_s = not in_s
            out.append(ch)
            continue
        if ch == '"' and not in_s:
            in_d = not in_d
            out.append(ch)
            continue
        if ch == "#" and not in_s and not in_d and (i == 0 or val[i - 1].isspace()):
            break
        out.append(ch)
    return "".join(out).strip()

def unquote(val: str) -> str:
    if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
        inner = val[1:-1]
        if val[0] == '"':
            inner = inner.replace('\\"', '"').replace("\\\\", "\\")
        else:
            inner = inner.replace("''", "'")
        return inner
    return val

def parse_inline_list(val: str):
    inner = val[1:-1].strip()
    if not inner:
        return []
    items, buf = [], []
    in_s = in_d = esc = False
    for ch in inner:
        if esc:
            buf.append(ch); esc = False; continue
        if in_d and ch == "\\":
            buf.append(ch); esc = True; continue
        if ch == "'" and not in_d:
            in_s = not in_s; buf.append(ch); continue
        if ch == '"' and not in_s:
            in_d = not in_d; buf.append(ch); continue
        if ch == "," and not in_s and not in_d:
            tok = unquote("".join(buf).strip())
            if tok:
                items.append(tok)
            buf = []
            continue
        buf.append(ch)
    tok = unquote("".join(buf).strip())
    if tok:
        items.append(tok)
    return items

sections = {"ipintel": {}, "geodb": {}}
cur_section = None
cur_list_key = None

with open(cfg_path, "r", encoding="utf-8") as f:
    for raw_line in f:
        line = raw_line.rstrip("\r\n")
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if indent == 0:
            cur_list_key = None
            m = re.match(r"^([A-Za-z0-9_]+)\s*:\s*(?:#.*)?$", line)
            cur_section = m.group(1) if (m and m.group(1) in sections) else None
            continue
        if cur_section is None:
            continue
        if cur_list_key is not None and stripped.startswith("- "):
            item = unquote(strip_comment(stripped[2:].strip()))
            if item:
                sections[cur_section].setdefault(cur_list_key, []).append(item)
            continue
        m = re.match(r"^([A-Za-z0-9_]+)\s*:\s*(.*)$", stripped)
        if not m:
            cur_list_key = None
            continue
        key, rest = m.group(1), strip_comment(m.group(2))
        cur_list_key = None
        if rest == "":
            sections[cur_section][key] = []
            cur_list_key = key
        elif rest.startswith("[") and rest.endswith("]"):
            sections[cur_section][key] = parse_inline_list(rest)
        else:
            sections[cur_section][key] = unquote(rest)

def get_str(sec: str, key: str, default: str = "") -> str:
    val = sections[sec].get(key)
    if val is None or isinstance(val, list):
        return default
    return str(val)

def get_bool(sec: str, key: str, default: bool = True) -> str:
    val = sections[sec].get(key)
    if val is None or isinstance(val, list):
        return "1" if default else "0"
    s = str(val).strip().lower()
    if s in ("1", "true", "yes", "on"):
        return "1"
    if s in ("0", "false", "no", "off"):
        return "0"
    return "1" if default else "0"

def get_int(sec: str, key: str, default: int) -> str:
    val = get_str(sec, key, "")
    try:
        return str(int(val))
    except ValueError:
        return str(default)

def get_list_csv(sec: str, key: str) -> str:
    val = sections[sec].get(key)
    if isinstance(val, list):
        return ",".join(str(x).strip() for x in val if str(x).strip())
    if isinstance(val, str):
        return val.strip()
    return ""

def resolve_path(p: str, default_rel: str) -> str:
    raw = p.strip() or default_rel
    if os.path.isabs(raw):
        return raw
    return os.path.normpath(os.path.join(base_dir, raw))

emit = {
    "BASE_DIR": base_dir,
    "DATA_DIR": os.path.join(base_dir, "data"),
    "IP2LOC_DB11_DEST": resolve_path(get_str("ipintel", "city_db_path"), "data/ip2location/IP2LOCATION-LITE-DB11.MMDB"),
    "IP2LOC_ASN_DEST": resolve_path(get_str("ipintel", "asn_db_path"), "data/ip2location/IP2LOCATION-LITE-ASN.MMDB"),
    "IP2REG_V4_DEST": resolve_path(get_str("ipintel", "cn_v4_db_path"), "data/ip2region-cn/ip2region_v4.xdb"),
    "IP2REG_V6_DEST": resolve_path(get_str("ipintel", "cn_v6_db_path"), "data/ip2region-cn/ip2region_v6.xdb"),
    "CNGEO_DEST": resolve_path(get_str("ipintel", "cn_geo_db_path"), "data/cn-geo/cn-geo.mmdb"),
    "IPINFO_LITE_DEST": resolve_path(get_str("ipintel", "ipinfo_lite_db_path"), "data/ipinfo/ipinfo_lite.mmdb"),
    "GLOBAL_GEO_DEST": resolve_path(get_str("ipintel", "global_geo_db_path"), "data/global-geo/global-geo.mmdb"),
    "SERVICE_NAME": get_str("geodb", "service_name", ""),
    "RELOAD_MODE": get_str("geodb", "reload_mode", "sighup") or "sighup",
    "IPINFO_ENABLED": get_bool("geodb", "ipinfo_enabled", True),
    "IPINFO_TOKEN": get_str("geodb", "ipinfo_token", ""),
    "IPINFO_LITE_URL": get_str("geodb", "ipinfo_lite_url", ""),
    "IPINFO_MIN_BYTES": get_int("geodb", "ipinfo_min_bytes", 10000000),
    "GLOBAL_GEO_ENABLED": get_bool("geodb", "global_geo_enabled", True),
    "GLOBAL_GEO_MIN_BYTES": get_int("geodb", "global_geo_min_bytes", 30000),
    "GLOBAL_GEO_EXTRA_GEOFEEDS": get_list_csv("geodb", "global_geo_extra_geofeeds"),
    "IP2LOCATION_DOWNLOAD_TOKEN": get_str("geodb", "ip2location_download_token", ""),
    "CNGEO_BUILDER": resolve_path(get_str("geodb", "cn_geo_builder"), "cn-geo-builder"),
    "GLOBAL_GEO_BUILDER": resolve_path(get_str("geodb", "global_geo_builder"), "global-geo-builder"),
    "ZXIPV6_DB": resolve_path(get_str("geodb", "zx_ipv6_db"), "data/zx-ipv6/ipv6wry.db"),
}

for k, v in emit.items():
    print(f"{k}={shlex.quote(v)}")
PY
}

eval "$(load_yaml_config)"

IP2LOC_DB11_CODE="${IP2LOC_DB11_CODE:-DB11LITEMMDB}"
IP2LOC_ASN_CODE="${IP2LOC_ASN_CODE:-DBASNLITEMMDB}"
IP2REG_V4_URL="${IP2REG_V4_URL:-https://github.com/lionsoul2014/ip2region/raw/master/data/ip2region_v4.xdb}"
IP2REG_V6_URL="${IP2REG_V6_URL:-https://github.com/lionsoul2014/ip2region/raw/master/data/ip2region_v6.xdb}"

if [[ "${DRY_RUN}" == "1" ]]; then
  mask_token() { [[ -n "$1" ]] && printf 'set (len=%d)' "${#1}" || printf '(empty)'; }
  cat <<EOF
config_file                = ${CONFIG_FILE}
base_dir                   = ${BASE_DIR}
only_mode                  = ${ONLY_MODE}
service_name               = ${SERVICE_NAME:-"(none)"}
reload_mode                = ${RELOAD_MODE}
ipinfo_enabled             = ${IPINFO_ENABLED}
ipinfo_token               = $(mask_token "${IPINFO_TOKEN}")
ipinfo_lite_url            = ${IPINFO_LITE_URL:-"(default)"}
ipinfo_lite_dest           = ${IPINFO_LITE_DEST}
ipinfo_min_bytes           = ${IPINFO_MIN_BYTES}
global_geo_enabled         = ${GLOBAL_GEO_ENABLED}
global_geo_builder         = ${GLOBAL_GEO_BUILDER}
global_geo_dest            = ${GLOBAL_GEO_DEST}
global_geo_min_bytes       = ${GLOBAL_GEO_MIN_BYTES}
global_geo_extra_geofeeds  = ${GLOBAL_GEO_EXTRA_GEOFEEDS:-"(none)"}
ip2location_download_token = $(mask_token "${IP2LOCATION_DOWNLOAD_TOKEN}")
ip2loc_db11_dest           = ${IP2LOC_DB11_DEST}
ip2loc_asn_dest            = ${IP2LOC_ASN_DEST}
ip2reg_v4_dest             = ${IP2REG_V4_DEST}
ip2reg_v6_dest             = ${IP2REG_V6_DEST}
cngeo_builder              = ${CNGEO_BUILDER}
cngeo_dest                 = ${CNGEO_DEST}
zxipv6_db                  = ${ZXIPV6_DB}
EOF
  exit 0
fi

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
  [[ -f "${IP2LOC_ASN_DEST}" ]] && args+=(--asn-mmdb "${IP2LOC_ASN_DEST}")
  [[ -f "${IP2LOC_DB11_DEST}" ]] && args+=(--city-mmdb "${IP2LOC_DB11_DEST}")
  [[ -f "${IP2REG_V4_DEST}" ]] && args+=(--ip2region-v4 "${IP2REG_V4_DEST}")
  [[ -f "${IP2REG_V6_DEST}" ]] && args+=(--ip2region-v6 "${IP2REG_V6_DEST}")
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
  install_if_changed "${out_tmp}" "${CNGEO_DEST}" "cn-geo.mmdb"
}

update_ipinfo_lite_mmdb() {
  if [[ "${IPINFO_ENABLED}" != "1" ]]; then
    log "geodb.ipinfo_enabled=false; skipping ipinfo_lite.mmdb"
    return 0
  fi
  local download_url="${IPINFO_LITE_URL}"
  if [[ -z "${download_url}" ]]; then
    if [[ -z "${IPINFO_TOKEN}" ]]; then
      log "geodb.ipinfo_token not set; skipping ipinfo_lite.mmdb"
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
    log "geodb.global_geo_enabled=false; skipping global-geo.mmdb"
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
  if [[ -n "${IP2LOCATION_DOWNLOAD_TOKEN}" ]]; then
    update_ip2location_mmdb "${IP2LOC_DB11_CODE}" "${IP2LOC_DB11_DEST}" 30000000 || true
    update_ip2location_mmdb "${IP2LOC_ASN_CODE}" "${IP2LOC_ASN_DEST}" 5000000 || true
  else
    log "geodb.ip2location_download_token not set; skipping IP2Location MMDB"
  fi
  update_ip2region_xdb "${IP2REG_V4_URL}" "${IP2REG_V4_DEST}" 5000000 "ip2region_v4.xdb" || true
  update_ip2region_xdb "${IP2REG_V6_URL}" "${IP2REG_V6_DEST}" 10000000 "ip2region_v6.xdb" || true
  build_cn_geo_mmdb || true
fi

if [[ "${ONLY_MODE}" == "all" || "${ONLY_MODE}" == "overseas" ]]; then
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
      log "geodb.reload_mode=none; skipping signal/restart for ${SERVICE_NAME}"
      ;;
    *)
      log "ERROR: unknown geodb.reload_mode=${RELOAD_MODE}"
      exit 1
      ;;
  esac
fi

if [[ "${FAILED}" -gt 0 ]]; then
  log "completed with ${UPDATED} updated, ${FAILED} failed"
  exit 1
fi

log "completed cleanly (${UPDATED} file(s) updated)"
