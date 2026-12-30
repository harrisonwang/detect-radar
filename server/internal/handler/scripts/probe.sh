#!/bin/sh
set -u

BASE="__DETECTRADAR_ORIGIN__"
CODE="${1:-__DETECTRADAR_CODE__}"
if [ "$CODE" = "--base" ] && [ -n "${2:-}" ]; then
  BASE="$2"
  CODE="${3:-}"
fi

if [ -z "$CODE" ]; then
  printf '%s\n' "Usage: curl -fsSL $BASE/c/<code>.sh | sh" >&2
  exit 1
fi

case "$CODE" in
  *[!a-zA-Z0-9]* )
    printf '%s\n' "Invalid pairing code." >&2
    exit 1
    ;;
esac

if ! command -v curl >/dev/null 2>&1; then
  printf '%s\n' "curl is required." >&2
  exit 1
fi

TMP="$(mktemp -d 2>/dev/null || mktemp -d -t drprobe)"
trap 'rm -rf "$TMP"' EXIT INT TERM

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\000-\037'
}

int_val() {
  v="$(printf '%s' "${1:-0}" | awk '{print ($1 ~ /^[0-9]+$/) ? int($1) : 0}')"
  printf '%s' "${v:-0}"
}

sanitize_proxy_url() {
  raw="$1"
  [ -z "$raw" ] && return 0
  scheme=""
  rest="$raw"
  case "$raw" in
    *://*)
      scheme="$(printf '%s' "$raw" | sed -e 's|://.*||' | tr '[:upper:]' '[:lower:]')"
      rest="$(printf '%s' "$raw" | sed -e 's|^[^:]*://||')"
      ;;
  esac
  rest="$(printf '%s' "$rest" | sed -e 's|/.*||' -e 's|^.*@||')"
  [ -z "$rest" ] && return 0
  if [ -n "$scheme" ]; then
    printf '%s://%s' "$scheme" "$rest"
  else
    printf '%s' "$rest"
  fi
}

OS_NAME="linux"
UNAME_S="$(uname -s 2>/dev/null || echo Linux)"
case "$UNAME_S" in
  Darwin*) OS_NAME="macos" ;;
  Linux*)  OS_NAME="linux" ;;
  MINGW*|MSYS*|CYGWIN*) OS_NAME="windows" ;;
esac

ENV_RAW="${HTTPS_PROXY:-${https_proxy:-${ALL_PROXY:-${all_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}}}"
ENV_PROXY="$(sanitize_proxy_url "$ENV_RAW")"
NO_PROXY_SET="false"
if [ -n "${NO_PROXY:-${no_proxy:-}}" ]; then
  NO_PROXY_SET="true"
fi

SYS_HOST=""
PAC_HOST=""
TUN_ACTIVE="false"
FAKE_IP_DNS="false"

if [ "$OS_NAME" = "macos" ] && command -v scutil >/dev/null 2>&1; then
  SC_PROXY="$(scutil --proxy 2>/dev/null || true)"
  HTTPS_EN="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPSEnable[[:space:]]*:/ {print $3; exit}')"
  HTTP_EN="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPEnable[[:space:]]*:/ {print $3; exit}')"
  SOCKS_EN="$(printf '%s\n' "$SC_PROXY" | awk '/SOCKSEnable[[:space:]]*:/ {print $3; exit}')"
  PAC_EN="$(printf '%s\n' "$SC_PROXY" | awk '/ProxyAutoConfigEnable[[:space:]]*:/ {print $3; exit}')"

  if [ "$HTTPS_EN" = "1" ]; then
    H="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPSProxy[[:space:]]*:/ {print $3; exit}')"
    P="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPSPort[[:space:]]*:/ {print $3; exit}')"
    [ -n "$H" ] && SYS_HOST="$H${P:+:$P}"
  elif [ "$HTTP_EN" = "1" ]; then
    H="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPProxy[[:space:]]*:/ {print $3; exit}')"
    P="$(printf '%s\n' "$SC_PROXY" | awk '/HTTPPort[[:space:]]*:/ {print $3; exit}')"
    [ -n "$H" ] && SYS_HOST="$H${P:+:$P}"
  elif [ "$SOCKS_EN" = "1" ]; then
    H="$(printf '%s\n' "$SC_PROXY" | awk '/SOCKSProxy[[:space:]]*:/ {print $3; exit}')"
    P="$(printf '%s\n' "$SC_PROXY" | awk '/SOCKSPort[[:space:]]*:/ {print $3; exit}')"
    [ -n "$H" ] && SYS_HOST="$H${P:+:$P}"
  fi

  if [ "$PAC_EN" = "1" ]; then
    PAC_URL="$(printf '%s\n' "$SC_PROXY" | awk '/ProxyAutoConfigURLString[[:space:]]*:/ {print $3; exit}')"
    PAC_HOST="$(sanitize_proxy_url "$PAC_URL" | sed -e 's|^[^:]*://||')"
  fi

  if scutil --dns 2>/dev/null | grep -Eq 'nameserver\[[0-9]+\][[:space:]]*:[[:space:]]*198\.1[89]\.'; then
    FAKE_IP_DNS="true"
  fi
  if command -v route >/dev/null 2>&1; then
    DEF_IF="$(route -n get 1.1.1.1 2>/dev/null | awk '/interface:/ {print $2; exit}')"
    case "$DEF_IF" in
      utun*) TUN_ACTIVE="true" ;;
    esac
  fi
  if [ "$FAKE_IP_DNS" = "true" ]; then
    TUN_ACTIVE="true"
  fi
elif [ "$OS_NAME" = "linux" ]; then
  if command -v ip >/dev/null 2>&1; then
    DEF_DEV="$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
    case "$DEF_DEV" in
      tun*|utun*|Meta*|mihomo*|sing*|wg*|tailscale*) TUN_ACTIVE="true" ;;
    esac
  fi
  if [ -r /etc/resolv.conf ] && grep -Eq 'nameserver[[:space:]]+198\.1[89]\.' /etc/resolv.conf; then
    FAKE_IP_DNS="true"
    TUN_ACTIVE="true"
  fi
fi

MODE="direct"
if [ "$TUN_ACTIVE" = "true" ] && [ -n "$SYS_HOST$PAC_HOST" ]; then
  MODE="tun_and_proxy"
elif [ "$TUN_ACTIVE" = "true" ]; then
  MODE="tun"
elif [ -n "$SYS_HOST" ]; then
  MODE="system_proxy"
elif [ -n "$PAC_HOST" ]; then
  MODE="pac"
elif [ -n "$ENV_PROXY" ]; then
  MODE="env_proxy"
fi

CLI_MISMATCH="false"
if [ "$TUN_ACTIVE" = "false" ] && [ -z "$ENV_PROXY" ] && [ -n "$SYS_HOST$PAC_HOST" ]; then
  CLI_MISMATCH="true"
fi

probe_one() {
  name="$1"
  kind="$2"
  method="$3"
  url="$4"
  body_file="$TMP/$name.body"
  hdr_file="$TMP/$name.hdr"
  out_file="$TMP/$name.out"

  if [ "$method" = "POST" ]; then
    META="$(curl -sS --max-time 5 --connect-timeout 4 -X POST -H "Content-Type: application/json" -d "{}" -D "$hdr_file" -o "$body_file" -w "%{http_code} %{time_starttransfer}" "$url" 2>"$TMP/$name.err")"
  else
    META="$(curl -sS --max-time 5 --connect-timeout 4 -D "$hdr_file" -o "$body_file" -w "%{http_code} %{time_starttransfer}" "$url" 2>"$TMP/$name.err")"
  fi
  RC=$?

  HTTP_CODE="$(int_val "$(printf '%s' "$META" | awk '{print $1}')")"
  TTFB_SEC="$(printf '%s' "$META" | awk '{print $2}')"
  LAT_MS="$(awk -v t="${TTFB_SEC:-0}" 'BEGIN { printf "%d", (t + 0) * 1000 }')"
  LAT_MS="$(int_val "$LAT_MS")"

  STATUS="unknown"
  DETAIL=""

  if [ "$RC" -ne 0 ]; then
    HTTP_CODE="0"
    case "$RC" in
      35|51|58|60|77|83)
        STATUS="tls_error"
        DETAIL="curl_tls_$RC"
        ;;
      28)
        STATUS="timeout"
        DETAIL="timeout"
        ;;
      *)
        STATUS="unreachable"
        DETAIL="curl_$RC"
        ;;
    esac
  else
    CT="$(grep -i '^content-type:' "$hdr_file" 2>/dev/null | head -n 1 | tr '[:upper:]' '[:lower:]')"
    CF_MIT="$(grep -i '^cf-mitigated:' "$hdr_file" 2>/dev/null | head -n 1 | tr '[:upper:]' '[:lower:]')"
    LOC="$(grep -i '^location:' "$hdr_file" 2>/dev/null | head -n 1 | tr '[:upper:]' '[:lower:]')"
    BODY_LOW="$(head -c 1024 "$body_file" 2>/dev/null | tr '[:upper:]' '[:lower:]')"
    IS_JSON="false"
    case "$CT" in
      *application/json*) IS_JSON="true" ;;
    esac

    case "$kind" in
      anthropic)
        if [ "$HTTP_CODE" = "401" ] && [ "$IS_JSON" = "true" ]; then
          STATUS="available"; DETAIL="HTTP 401 auth layer"
        elif [ "$HTTP_CODE" = "302" ] || [ "$HTTP_CODE" = "301" ]; then
          case "$LOC" in
            *unavailable*|*region*|*country*) STATUS="geo_blocked"; DETAIL="HTTP $HTTP_CODE region redirect" ;;
            *) STATUS="restricted"; DETAIL="HTTP $HTTP_CODE redirect" ;;
          esac
        elif [ "$HTTP_CODE" = "403" ]; then
          case "$BODY_LOW" in
            *unsupported*region*|*unsupported*country*|*not*available*in*your*)
              STATUS="geo_blocked"; DETAIL="HTTP 403 geo" ;;
            *)
              STATUS="restricted"; DETAIL="HTTP 403" ;;
          esac
        elif [ "$HTTP_CODE" = "429" ]; then
          STATUS="restricted"; DETAIL="HTTP 429"
        else
          STATUS="unknown"; DETAIL="HTTP $HTTP_CODE"
        fi
        ;;
      openai)
        if [ "$HTTP_CODE" = "401" ] && [ "$IS_JSON" = "true" ]; then
          STATUS="available"; DETAIL="HTTP 401 auth layer"
        elif [ "$HTTP_CODE" = "403" ]; then
          case "$BODY_LOW" in
            *unsupported_country_region_territory*|*unsupported*country*|*unsupported*region*)
              STATUS="geo_blocked"; DETAIL="HTTP 403 geo" ;;
            *)
              STATUS="restricted"; DETAIL="HTTP 403" ;;
          esac
        elif [ "$HTTP_CODE" = "429" ]; then
          STATUS="restricted"; DETAIL="HTTP 429"
        else
          STATUS="unknown"; DETAIL="HTTP $HTTP_CODE"
        fi
        ;;
      openai_auth)
        if [ "$HTTP_CODE" = "200" ] && [ "$IS_JSON" = "true" ]; then
          STATUS="available"; DETAIL="HTTP 200 OIDC"
        elif [ "$HTTP_CODE" = "403" ]; then
          case "$BODY_LOW" in
            *unsupported_country*|*unsupported*region*|*unsupported*country*|*not*available*in*your*) STATUS="geo_blocked"; DETAIL="HTTP 403 geo" ;;
            *) STATUS="restricted"; DETAIL="HTTP 403" ;;
          esac
        elif [ "$HTTP_CODE" = "429" ]; then
          STATUS="restricted"; DETAIL="HTTP 429"
        else
          STATUS="unknown"; DETAIL="HTTP $HTTP_CODE"
        fi
        ;;
      gemini)
        if [ "$HTTP_CODE" = "400" ] && [ "$IS_JSON" = "true" ]; then
          case "$BODY_LOW" in
            *user\ location\ is\ not\ supported*|*failed_precondition*)
              STATUS="geo_blocked"; DETAIL="HTTP 400 geo" ;;
            *api_key_invalid*|*api\ key\ not\ valid*)
              STATUS="available"; DETAIL="HTTP 400 auth layer" ;;
            *)
              STATUS="unknown"; DETAIL="HTTP 400" ;;
          esac
        elif [ "$HTTP_CODE" = "403" ] && [ "$IS_JSON" = "true" ]; then
          case "$BODY_LOW" in
            *location*not*supported*|*unsupported*region*|*unsupported*country*)
              STATUS="geo_blocked"; DETAIL="HTTP 403 geo" ;;
            *api_key*|*unregistered*caller*|*permission_denied*)
              STATUS="available"; DETAIL="HTTP 403 auth layer" ;;
            *)
              STATUS="restricted"; DETAIL="HTTP 403" ;;
          esac
        elif [ "$HTTP_CODE" = "403" ] || [ "$HTTP_CODE" = "429" ]; then
          STATUS="restricted"; DETAIL="HTTP $HTTP_CODE"
        else
          STATUS="unknown"; DETAIL="HTTP $HTTP_CODE"
        fi
        ;;
      cloudcode)
        if [ "$HTTP_CODE" = "401" ] && [ "$IS_JSON" = "true" ]; then
          STATUS="available"; DETAIL="HTTP 401 auth layer"
        elif [ "$HTTP_CODE" = "400" ] || [ "$HTTP_CODE" = "403" ]; then
          case "$BODY_LOW" in
            *location*not*supported*|*not*available*country*|*unsupported*region*)
              STATUS="geo_blocked"; DETAIL="HTTP $HTTP_CODE geo" ;;
            *)
              STATUS="restricted"; DETAIL="HTTP $HTTP_CODE" ;;
          esac
        elif [ "$HTTP_CODE" = "429" ]; then
          STATUS="restricted"; DETAIL="HTTP 429"
        else
          STATUS="unknown"; DETAIL="HTTP $HTTP_CODE"
        fi
        ;;
    esac

    if [ -n "$CF_MIT" ] && [ "$STATUS" != "available" ]; then
      STATUS="restricted"
      DETAIL="HTTP $HTTP_CODE challenge"
    fi
  fi

  printf '%s|%s|%s|%s\n' "$STATUS" "$HTTP_CODE" "$LAT_MS" "$DETAIL" >"$out_file"
}

probe_region_google() {
  CC="$(curl -fsSL --max-time 5 --connect-timeout 4 -A "Mozilla/5.0" "https://www.youtube.com/premium" 2>/dev/null \
    | grep -oE '"INNERTUBE_CONTEXT_GL":"[A-Z]{2}"' | head -n 1 | sed -e 's/.*"INNERTUBE_CONTEXT_GL":"\([A-Z][A-Z]\)".*/\1/')"
  printf '%s\n' "${CC:-}" >"$TMP/reg_google.out"
}

probe_region_apple() {
  CC="$(curl -fsSL --max-time 5 --connect-timeout 4 "https://gspe1-ssl.ls.apple.com/pep/gcc" 2>/dev/null \
    | tr -d '\r\n ' | grep -oE '^[A-Z]{2}$' | head -n 1)"
  printf '%s\n' "${CC:-}" >"$TMP/reg_apple.out"
}

probe_region_cf() {
  CC="$(curl -fsSL --max-time 5 --connect-timeout 4 "https://www.cloudflare.com/cdn-cgi/trace" 2>/dev/null \
    | awk -F'=' '$1=="loc"{print $2; exit}' | tr -d '\r\n ' | grep -oE '^[A-Z]{2}$' | head -n 1)"
  printf '%s\n' "${CC:-}" >"$TMP/reg_cf.out"
}

probe_one anthropic   anthropic   GET  "https://api.anthropic.com/v1/models" &
probe_one openai      openai      GET  "https://api.openai.com/v1/models" &
probe_one openai_auth openai_auth GET  "https://auth.openai.com/.well-known/openid-configuration" &
probe_one gemini      gemini      GET  "https://generativelanguage.googleapis.com/v1beta/models?key=invalid" &
probe_one cloudcode   cloudcode   POST "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist" &
probe_region_google &
probe_region_apple &
probe_region_cf &
wait

read_region() {
  tr -d '\r\n ' <"$TMP/$1.out" 2>/dev/null || true
}

REG_GOOGLE="$(read_region reg_google)"
REG_APPLE="$(read_region reg_apple)"
REG_CF="$(read_region reg_cf)"

region_json() {
  if [ -n "$2" ]; then
    printf '{"id":"%s","country":"%s","status":"ok"}' "$1" "$(json_escape "$2")"
  else
    printf '{"id":"%s","status":"unavailable"}' "$1"
  fi
}

read_field() {
  awk -F'|' -v idx="$2" '{print $idx; exit}' "$TMP/$1.out" 2>/dev/null
}

status_rank() {
  case "$1" in
    available)   echo 0 ;;
    unknown)     echo 1 ;;
    restricted)  echo 2 ;;
    geo_blocked) echo 3 ;;
    tls_error)   echo 4 ;;
    timeout)     echo 5 ;;
    unreachable) echo 6 ;;
    *)           echo 1 ;;
  esac
}

ANT_S="$(read_field anthropic 1)"; ANT_C="$(read_field anthropic 2)"; ANT_L="$(read_field anthropic 3)"; ANT_D="$(read_field anthropic 4)"
OAI_S="$(read_field openai 1)";    OAI_C="$(read_field openai 2)";    OAI_L="$(read_field openai 3)";    OAI_D="$(read_field openai 4)"
AUT_S="$(read_field openai_auth 1)"; AUT_C="$(read_field openai_auth 2)"; AUT_L="$(read_field openai_auth 3)"; AUT_D="$(read_field openai_auth 4)"
GEM_S="$(read_field gemini 1)";    GEM_C="$(read_field gemini 2)";    GEM_L="$(read_field gemini 3)";    GEM_D="$(read_field gemini 4)"
AGY_S="$(read_field cloudcode 1)"; AGY_C="$(read_field cloudcode 2)"; AGY_L="$(read_field cloudcode 3)"; AGY_D="$(read_field cloudcode 4)"

CDX_S="$OAI_S"; CDX_C="$OAI_C"; CDX_L="$OAI_L"; CDX_D="$OAI_D"
if [ "$(status_rank "${AUT_S:-unknown}")" -gt "$(status_rank "${OAI_S:-unknown}")" ]; then
  CDX_S="$AUT_S"; CDX_C="$AUT_C"; CDX_D="$AUT_D"
fi
if [ "${AUT_L:-0}" -gt "${CDX_L:-0}" ] 2>/dev/null; then
  CDX_L="$AUT_L"
fi

probe_json() {
  printf '{"id":"%s","status":"%s","http_status":%s,"latency_ms":%s,"detail":"%s"}' \
    "$1" "${2:-unknown}" "$(int_val "${3:-0}")" "$(int_val "${4:-0}")" "$(json_escape "${5:-}")"
}

PAYLOAD="$(printf '{"source":"script","os":"%s","proxy":{"mode":"%s","system_host":"%s","pac_host":"%s","tun_active":%s,"fake_ip_dns":%s,"env_proxy":"%s","no_proxy_set":%s,"cli_mismatch":%s},"ai_probes":[%s,%s,%s,%s,%s,%s],"platform_regions":[%s,%s,%s]}' \
  "$OS_NAME" \
  "$MODE" \
  "$(json_escape "$SYS_HOST")" \
  "$(json_escape "$PAC_HOST")" \
  "$TUN_ACTIVE" \
  "$FAKE_IP_DNS" \
  "$(json_escape "$ENV_PROXY")" \
  "$NO_PROXY_SET" \
  "$CLI_MISMATCH" \
  "$(probe_json claude_code "$ANT_S" "$ANT_C" "$ANT_L" "$ANT_D")" \
  "$(probe_json codex "$CDX_S" "$CDX_C" "$CDX_L" "$CDX_D")" \
  "$(probe_json antigravity "$AGY_S" "$AGY_C" "$AGY_L" "$AGY_D")" \
  "$(probe_json claude_api "$ANT_S" "$ANT_C" "$ANT_L" "$ANT_D")" \
  "$(probe_json gpt_api "$OAI_S" "$OAI_C" "$OAI_L" "$OAI_D")" \
  "$(probe_json gemini_api "$GEM_S" "$GEM_C" "$GEM_L" "$GEM_D")" \
  "$(region_json google "$REG_GOOGLE")" \
  "$(region_json apple "$REG_APPLE")" \
  "$(region_json cloudflare "$REG_CF")" \
)"

curl -sS --max-time 10 -X POST -H "Content-Type: application/json" --data "$PAYLOAD" "$BASE/c/$CODE"
