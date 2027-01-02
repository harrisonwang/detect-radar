# ConnProbe 7-Day Aggregate Dataset (2026-12-24 to 2026-12-31 UTC)

Anonymized aggregate statistics from 3,932 real HTTPS/HTTP2 connections (3,682 clean samples across 2,461 distinct exit IPs) collected by an isolated Go HTTP/2 + Linux `TCP_INFO` measurement probe for DetectRadar.

- **Write-up**: https://detectradar.com/en/research/tcp-vs-http2-rtt/
- **Archived Probe Source (Go / TS)**: [`probe/`](probe/) (MIT-licensed historical snapshot of the standalone probe; production DetectRadar uses read-only `NETLINK_SOCK_DIAG` in [`server/internal/netprobe/tcpdiag_linux.go`](../../server/internal/netprobe/tcpdiag_linux.go))
- **Privacy**: Contains aggregate distributions only. No visitor IP addresses, full User-Agents, scan IDs, per-connection timestamps, or single-connection rows are included. MTU groups with fewer than 30 clean samples are merged into `other_aggregated`.

## Files

| File | Description |
| --- | --- |
| `aggregate.json` | Complete aggregate snapshot, methodology parameters, and explicit limitations |
| `percentiles.csv` | `min`, `p50`, `p95`, `p99`, `max` for TCP RTT, HTTP/2 PING RTT, delta, ratio, jitter (`n = 3,682` clean), and browser Worker RTT (`n = 3,733` real connections with `/report`, see reconciliation notes below) |
| `delta_histogram.csv` | 12-bin non-uniform distribution of `H2 min RTT - TCP min RTT` (ms), `(lower, upper]` with first bin including `0` |
| `class_distribution.csv` | Counts and percentages for `high` (`delta > 30 ms` and `ratio > 1.35`), `direct` (`delta <= 10 ms`), and `intermediate` buckets |
| `mtu_groups.csv` | Clean counts, bucket split, and median delta grouped by estimated peer MTU (connection-weighted; small groups `< 30` merged) |
| `repeatability.csv` | Group-level bucket stability (`586` stable, `9` mixed across `595` IP+UA groups; total repeat connection count `1,667` is recorded in `aggregate.json`) |
| `worker_consistency.csv` | Comparison between browser Worker RTT and HTTP/2 PING min RTT within 20 ms across the `3,546` clean connections with `/report` |
| `daily.csv` | Per-UTC-day volume, bucket counts, and `p50`/`p95` delta (`2026-12-31` flagged as partial UTC day, `n = 14`) |

## Reconciliation Notes

The 8 exported JSON/CSV snapshot files are kept unmodified as generated on `2026-12-31T01:30:19Z`. Note three exact accounting details:

1. **Exclusion funnel**: `6,767` raw HTTP/2 records minus `2,811` without a scan ID, `5` headless or labeled test runs, and `19` removed by probe-identity deduplication equals `3,932` real connections. `summary.excluded` in `aggregate.json` logs only the first two pre-deduplication filters (`2,811` and `5`).
2. **Worker RTT denominator and timeout**: `worker_min_rtt_ms` in `percentiles.csv` and `aggregate.json` (`n = 3,733`) spans all `3,932` real connections that submitted `/report` (`3,546` clean plus `187` non-clean), whereas `worker_consistency.csv` restricts to the `3,546` clean connections with `/report`. The browser Worker also enforces an `8,000 ms` hard timeout across ~6-7 serial RTTs (`probe/client/connProbe.ts`), right-truncating slow paths around `1,293 ms`.
3. **Repeatability connection count**: `repeatability.csv` stores group-level counts only (`586` stable, `9` mixed). The total number of repeat connections (`1,667`, or `45.3%` of the `3,682` clean sample) is stored in `aggregate.json` under `repeatability.repeat_connections`.

## Caveats

- Traffic comes from self-selected DetectRadar visitors auditing VPNs, proxies, and VPS exits rather than a random internet sample.
- No ground-truth proxy, VPN, residential, or datacenter labels exist on anonymous connections. Observational buckets describe measured transport structure, not verified proxy classification accuracy.
- Server-side `TCP_INFO` tracks server-to-peer retransmissions only; peer-to-server uplink retransmissions and client-to-relay packet loss are invisible to the probe server.
