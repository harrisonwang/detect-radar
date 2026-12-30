param(
  [Parameter(Position = 0)][string]$Code = "",
  [string]$Base = "__DETECTRADAR_ORIGIN__"
)

if (-not $Code) { $Code = $env:DR_CODE }
if (-not $Code) { $Code = "__DETECTRADAR_CODE__" }

$ErrorActionPreference = "Stop"

if (-not $Code -or $Code -notmatch '^[a-zA-Z0-9]{6,16}$') {
  Write-Error "Usage: powershell -c `"irm $Base/c/<code>.ps1|iex`""
  exit 1
}

function Sanitize-ProxyHost([string]$Raw, [bool]$KeepScheme) {
  if ([string]::IsNullOrWhiteSpace($Raw)) { return "" }
  $v = $Raw.Trim()
  $cand = if ($v -match '^[a-zA-Z][a-zA-Z0-9+\-.]*://') { $v } else { "http://$v" }
  try {
    $u = [Uri]$cand
    $hp = if ($u.IsDefaultPort -or $u.Port -le 0) { $u.Host } else { "$($u.Host):$($u.Port)" }
    if ($KeepScheme -and ($v -match '^[a-zA-Z][a-zA-Z0-9+\-.]*://')) {
      return "$($u.Scheme.ToLower())://$hp"
    }
    return $hp
  } catch {
    return ""
  }
}

$envRaw = $env:HTTPS_PROXY
if (-not $envRaw) { $envRaw = $env:ALL_PROXY }
if (-not $envRaw) { $envRaw = $env:HTTP_PROXY }
$envProxy = Sanitize-ProxyHost $envRaw $true
$noProxySet = -not [string]::IsNullOrWhiteSpace($env:NO_PROXY)

$sysHost = ""
$pacHost = ""
try {
  $inet = Get-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" -ErrorAction SilentlyContinue
  if ($inet -and $inet.ProxyEnable -eq 1 -and $inet.ProxyServer) {
    $first = ($inet.ProxyServer -split ';' | Select-Object -First 1) -replace '^[a-zA-Z]+=', ''
    $sysHost = Sanitize-ProxyHost $first $false
  }
  if ($inet -and $inet.AutoConfigURL) {
    $pacHost = Sanitize-ProxyHost $inet.AutoConfigURL $false
  }
} catch {}

$tunActive = $false
$fakeIPDNS = $false
try {
  $adapters = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' }
  foreach ($a in $adapters) {
    $desc = "$($a.Name) $($a.InterfaceDescription)"
    if ($desc -match 'wintun|clash|mihomo|sing-?box|wireguard|tailscale|meta|utun') {
      $tunActive = $true
      break
    }
  }
  $dns = Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue
  foreach ($d in $dns) {
    foreach ($addr in $d.ServerAddresses) {
      if ($addr -match '^198\.1[89]\.') {
        $fakeIPDNS = $true
        $tunActive = $true
      }
    }
  }
} catch {}

$mode = "direct"
if ($tunActive -and ($sysHost -or $pacHost)) { $mode = "tun_and_proxy" }
elseif ($tunActive) { $mode = "tun" }
elseif ($sysHost) { $mode = "system_proxy" }
elseif ($pacHost) { $mode = "pac" }
elseif ($envProxy) { $mode = "env_proxy" }

$cliMismatch = (-not $tunActive) -and (-not $envProxy) -and [bool]($sysHost -or $pacHost)

Add-Type -AssemblyName System.Net.Http
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.AllowAutoRedirect = $false
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromSeconds(5)

function Probe-Endpoint([string]$Kind, [string]$Method, [string]$Url) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $req = New-Object System.Net.Http.HttpRequestMessage($Method, $Url)
    if ($Method -eq "POST") {
      $req.Content = New-Object System.Net.Http.StringContent("{}", [System.Text.Encoding]::UTF8, "application/json")
    }
    $resp = $client.SendAsync($req).GetAwaiter().GetResult()
    $sw.Stop()
    $code = [int]$resp.StatusCode
    $ct = if ($resp.Content.Headers.ContentType) { $resp.Content.Headers.ContentType.MediaType.ToLower() } else { "" }
    $isJson = $ct -like "*application/json*"
    $body = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if ($body.Length -gt 1024) { $body = $body.Substring(0, 1024) }
    $bodyLow = $body.ToLower()
    $loc = if ($resp.Headers.Location) { $resp.Headers.Location.ToString().ToLower() } else { "" }
    $cfMit = $resp.Headers.Contains("cf-mitigated")

    $status = "unknown"
    $detail = "HTTP $code"
    switch ($Kind) {
      "anthropic" {
        if ($code -eq 401 -and $isJson) { $status = "available"; $detail = "HTTP 401 auth layer" }
        elseif ($code -in 301, 302) {
          if ($loc -match 'unavailable|region|country') { $status = "geo_blocked"; $detail = "HTTP $code geo" }
          else { $status = "restricted" }
        }
        elseif ($code -eq 403) {
          if ($bodyLow -match 'unsupported.*region|unsupported.*country|not.*available') { $status = "geo_blocked"; $detail = "HTTP 403 geo" }
          else { $status = "restricted" }
        }
        elseif ($code -eq 429) { $status = "restricted" }
      }
      "openai" {
        if ($code -eq 401 -and $isJson) { $status = "available"; $detail = "HTTP 401 auth layer" }
        elseif ($code -eq 403) {
          if ($bodyLow -match 'unsupported_country_region_territory|unsupported.*country|unsupported.*region') { $status = "geo_blocked"; $detail = "HTTP 403 geo" }
          else { $status = "restricted" }
        }
        elseif ($code -eq 429) { $status = "restricted" }
      }
      "openai_auth" {
        if ($code -eq 200 -and $isJson) { $status = "available"; $detail = "HTTP 200 OIDC" }
        elseif ($code -eq 403) {
          if ($bodyLow -match 'unsupported_country|unsupported.*region|unsupported.*country|not.*available.*in.*your') { $status = "geo_blocked"; $detail = "HTTP 403 geo" }
          else { $status = "restricted" }
        }
        elseif ($code -eq 429) { $status = "restricted" }
      }
      "gemini" {
        if ($code -eq 400 -and $isJson) {
          if ($bodyLow -match 'user location is not supported|failed_precondition') { $status = "geo_blocked"; $detail = "HTTP 400 geo" }
          elseif ($bodyLow -match 'api_key_invalid|api key not valid') { $status = "available"; $detail = "HTTP 400 auth layer" }
        }
        elseif ($code -eq 403 -and $isJson) {
          if ($bodyLow -match 'location.*not.*supported|unsupported.*region|unsupported.*country') { $status = "geo_blocked"; $detail = "HTTP 403 geo" }
          elseif ($bodyLow -match 'api_key|unregistered.*caller|permission_denied') { $status = "available"; $detail = "HTTP 403 auth layer" }
          else { $status = "restricted" }
        }
        elseif ($code -in 403, 429) { $status = "restricted" }
      }
      "cloudcode" {
        if ($code -eq 401 -and $isJson) { $status = "available"; $detail = "HTTP 401 auth layer" }
        elseif ($code -in 400, 403) {
          if ($bodyLow -match 'location.*not.*supported|unsupported.*region|not.*available.*country') { $status = "geo_blocked"; $detail = "HTTP $code geo" }
          else { $status = "restricted" }
        }
        elseif ($code -eq 429) { $status = "restricted" }
      }
    }
    if ($cfMit -and $status -ne "available") { $status = "restricted"; $detail = "HTTP $code challenge" }
    return @{ status = $status; http_status = $code; latency_ms = [int]$sw.ElapsedMilliseconds; detail = $detail }
  } catch {
    $sw.Stop()
    $msg = $_.Exception.ToString()
    if ($msg -match 'AuthenticationException|Certificate|SSL|TLS') {
      return @{ status = "tls_error"; http_status = 0; latency_ms = [int]$sw.ElapsedMilliseconds; detail = "TLS error" }
    }
    if ($msg -match 'TaskCanceledException|timed out|Timeout') {
      return @{ status = "timeout"; http_status = 0; latency_ms = [int]$sw.ElapsedMilliseconds; detail = "timeout" }
    }
    return @{ status = "unreachable"; http_status = 0; latency_ms = [int]$sw.ElapsedMilliseconds; detail = "connect error" }
  }
}

$rank = @{ available = 0; unknown = 1; restricted = 2; geo_blocked = 3; tls_error = 4; timeout = 5; unreachable = 6 }

$ant = Probe-Endpoint "anthropic"   "GET"  "https://api.anthropic.com/v1/models"
$oai = Probe-Endpoint "openai"      "GET"  "https://api.openai.com/v1/models"
$aut = Probe-Endpoint "openai_auth" "GET"  "https://auth.openai.com/.well-known/openid-configuration"
$gem = Probe-Endpoint "gemini"      "GET"  "https://generativelanguage.googleapis.com/v1beta/models?key=invalid"
$agy = Probe-Endpoint "cloudcode"   "POST" "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist"

$cdx = $oai.Clone()
if ($rank[$aut.status] -gt $rank[$oai.status]) {
  $cdx.status = $aut.status
  $cdx.http_status = $aut.http_status
  $cdx.detail = $aut.detail
}
if ($aut.latency_ms -gt $cdx.latency_ms) { $cdx.latency_ms = $aut.latency_ms }

$regHandler = New-Object System.Net.Http.HttpClientHandler
$regHandler.AllowAutoRedirect = $true
$regClient = New-Object System.Net.Http.HttpClient($regHandler)
$regClient.Timeout = [TimeSpan]::FromSeconds(5)
$regClient.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "Mozilla/5.0") | Out-Null

$regTasks = @{
  google     = $regClient.GetStringAsync("https://www.youtube.com/premium")
  apple      = $regClient.GetStringAsync("https://gspe1-ssl.ls.apple.com/pep/gcc")
  cloudflare = $regClient.GetStringAsync("https://www.cloudflare.com/cdn-cgi/trace")
}

function Resolve-PlatformRegion([string]$Id) {
  try {
    $body = $regTasks[$Id].GetAwaiter().GetResult()
    if ($Id -eq "google") {
      if ($body -match '"INNERTUBE_CONTEXT_GL":"([A-Z]{2})"') {
        return @{ id = "google"; country = $Matches[1]; status = "ok" }
      }
    } elseif ($Id -eq "apple") {
      $cc = $body.Trim().ToUpper()
      if ($cc -match '^[A-Z]{2}$') {
        return @{ id = "apple"; country = $cc; status = "ok" }
      }
    } elseif ($Id -eq "cloudflare") {
      if ($body -match '(?m)^loc=([A-Z]{2})\s*$') {
        return @{ id = "cloudflare"; country = $Matches[1]; status = "ok" }
      }
    }
  } catch {}
  return @{ id = $Id; status = "unavailable" }
}

$regGoogle = Resolve-PlatformRegion "google"
$regApple  = Resolve-PlatformRegion "apple"
$regCf     = Resolve-PlatformRegion "cloudflare"

$payload = @{
  source = "script"
  os = "windows"
  proxy = @{
    mode = $mode
    system_host = $sysHost
    pac_host = $pacHost
    tun_active = $tunActive
    fake_ip_dns = $fakeIPDNS
    env_proxy = $envProxy
    no_proxy_set = $noProxySet
    cli_mismatch = $cliMismatch
  }
  ai_probes = @(
    @{ id = "claude_code"; status = $ant.status; http_status = $ant.http_status; latency_ms = $ant.latency_ms; detail = $ant.detail },
    @{ id = "codex";       status = $cdx.status; http_status = $cdx.http_status; latency_ms = $cdx.latency_ms; detail = $cdx.detail },
    @{ id = "antigravity"; status = $agy.status; http_status = $agy.http_status; latency_ms = $agy.latency_ms; detail = $agy.detail },
    @{ id = "claude_api";  status = $ant.status; http_status = $ant.http_status; latency_ms = $ant.latency_ms; detail = $ant.detail },
    @{ id = "gpt_api";     status = $oai.status; http_status = $oai.http_status; latency_ms = $oai.latency_ms; detail = $oai.detail },
    @{ id = "gemini_api";  status = $gem.status; http_status = $gem.http_status; latency_ms = $gem.latency_ms; detail = $gem.detail }
  )
  platform_regions = @($regGoogle, $regApple, $regCf)
} | ConvertTo-Json -Depth 4 -Compress

try {
  $resp = Invoke-RestMethod -Method Post -Uri "$Base/c/$Code" -ContentType "application/json" -Body $payload -TimeoutSec 10
  Write-Output $resp
} catch {
  $errText = ""
  try {
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
      $errText = $_.ErrorDetails.Message.Trim()
    }
  } catch {}
  if (-not $errText) {
    try {
      $httpResp = $_.Exception.Response
      if ($httpResp -and ($httpResp.PSObject.Methods.Name -contains 'GetResponseStream')) {
        $stream = $httpResp.GetResponseStream()
        if ($stream) {
          $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
          $errText = $reader.ReadToEnd().Trim()
          $reader.Dispose()
        }
      }
    } catch {}
  }
  if ($errText) {
    Write-Output $errText
  } else {
    Write-Output "Request failed: $($_.Exception.Message)"
  }
  return
}
