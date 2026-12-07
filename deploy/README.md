# Self-Hosting DetectRadar with Docker

**English** · [简体中文](./README_zh.md)

Deploy the DetectRadar web frontend, Go API, authoritative DNS (`CoreDNS` + `DNSTap`), same-domain UDP STUN (`:3478`), and automated ACME TLS certificates with Docker Compose.

## Prerequisites

- A public Linux server (IPv4 + optional IPv6);
- Open inbound ports: TCP `80`, `443`, TCP/UDP `53`, and UDP `3478` (same-domain WebRTC STUN);
- A domain managed on Cloudflare (**with orange-cloud proxy disabled**);
- Docker Engine and Docker Compose;
- A Cloudflare API token (`CF_Token`) with:
  - `Zone` → `DNS` → `Edit`
  - `Zone` → `Zone` → `Read`

> **Host networking required**: The stack runs with `network_mode: host` so Nginx/Go observe the real client IP (and TCP `rtt`/`mss`) and CoreDNS binds port `53` directly. Run Docker as root—do not switch to rootless Docker or bridge networking.

## Quick Deployment

```bash
mkdir detect-radar
cd detect-radar

curl -fsSLO https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/.env.example -o .env

chmod 600 .env
vi .env
docker compose up -d
```

Required fields in `.env`:

```dotenv
DOMAIN=your-domain.example
CF_Token=your_cloudflare_api_token
ACME_EMAIL=you@example.com
```

For non-production staging or preview subdomains, also set `ROBOTS_NOINDEX=1` in `.env` so Nginx emits `X-Robots-Tag: noindex, nofollow` across all responses.

On first boot, the `setup` entrypoint automatically:

- Creates or updates DNS records on Cloudflare (`proxied: false` on root, `4.` / `6.` dual-stack subdomains, and `leak.` NS delegation);
- Renders API, Nginx, and CoreDNS configs;
- Starts the static site, Go API, and UDP `:3478` STUN listener;
- Issues Let's Encrypt TLS certificates via DNS-01 (`acme.sh`);
- Starts scheduled cloud IP & ASN catalog crawlers (`crawler/`).

Initial DNS propagation and certificate issuance may take a few minutes.

## Verification

Check container status and API logs:

```bash
docker compose ps
docker compose logs --tail=100 server
```

Verify HTTP health and authoritative DNS delegation:

```bash
curl https://your-domain.example/health
dig NS leak.your-domain.example @1.1.1.1
dig A test.leak.your-domain.example @<YOUR_SERVER_IPV4>
```

Once healthy, open `https://your-domain.example` in a browser and run a full scan.

## Updating Config & Images

After editing `.env`:

```bash
docker compose up -d
docker compose restart server coredns web
```

Pull and roll out newer container images:

```bash
docker compose pull
docker compose up -d
```

Inspect ACME certificate renewal state:

```bash
docker compose exec acme acme.sh --list
```

## License

[MIT](../LICENSE)
