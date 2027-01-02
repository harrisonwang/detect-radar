# Archived Probe Source (Dec 24-31, 2026 UTC)

Read-only MIT-licensed archive of the standalone measurement probe used to collect the [ConnProbe 7-day dataset](../README.md). These files are preserved verbatim from the retired experiment branch (`feat/conn-shadow-probe`) so readers can inspect the exact packet capture, kernel socket snapshot, HTTP/2 `PING` frame parser, and browser Worker logic behind the write-up at `https://detectradar.com/en/research/tcp-vs-http2-rtt/`.

Production DetectRadar does **not** run this `CAP_NET_RAW` / `AF_PACKET` probe or its custom `http2.Framer` wrapper. Today, the main server uses a simpler read-only `NETLINK_SOCK_DIAG` lookup in [`server/internal/netprobe/tcpdiag_linux.go`](../../../server/internal/netprobe/tcpdiag_linux.go).

## Files

| Path | Role |
| --- | --- |
| `h2probe/tcpinfo_linux.go` | Reads Linux `TCP_INFO` (`Rtt`, `Min_rtt`, `Total_retrans`, `Ca_state`, `Pmtu`, `Snd_mss`) via `conn.SyscallConn()` and `unix.GetsockoptTCPInfo` |
| `h2probe/pingconn.go` | Wraps `*tls.Conn` with a streaming HTTP/2 `PING ACK` parser on `Read()` and a mutex-guarded `http2.Framer` for outbound `PING` frames |
| `h2probe/server.go` | Standalone TLS/HTTP/2 server driving the 5-PING burst (`FirstPingDelay` 20 ms, `PingInterval` 80 ms, `PingAckTimeout` 2 s, `WorkerReportWait` 3 s) |
| `h2probe/session.go` | Per-connection timing state, `PING` payload correlation, and before/after `TCP_INFO` capture |
| `h2probe/model.go` | Record schema and `CleanMeasurement()` filter (`ALPN == "h2"`, `>= 3` ACKed PINGs, `TotalRetrans` unchanged, `CAState == 0` before and after) |
| `connprobe/capture_linux.go` | Zero-cgo `AF_PACKET` raw socket capture binding to the probe interface with BPF filtering |
| `connprobe/filter.go` | Hand-assembled classic BPF filter restricting capture to TCP port 443 |
| `connprobe/packet.go` | Minimal IPv4/IPv6 + TCP header and option parser extracting SYN MSS, window scale, and timestamps |
| `connprobe/fingerprint.go` | `JA4TFingerprint()` and `EstimatedMTU()` (`MSS + 40` for IPv4, `MSS + 60` for IPv6) |
| `client/connProbe.ts` | Browser trigger launching the Web Worker with an 8 s hard timeout (15 s when bufferbloat mode is enabled) |
| `client/connProbeWorker.ts` | Credential-free Web Worker running 3 sequential `fetch('/probe', { cache: 'no-store' })` calls and posting `performance.now()` durations to `/report` |

## Important Caveat Before Reusing `pingConn`

`h2probe/pingconn.go` injects outbound `PING` and `GOAWAY` frames using a separate `http2.Framer` guarded only by a per-`Write()` mutex, bypassing `http2.Server`'s internal 4 KB `bufio.Writer`. That shortcut is safe here only because `/probe` responses are tiny (~200 bytes) and fit in a single flush. Do not copy this dual-framer pattern onto a server with large responses, because `bufio.Writer` splits writes across 4 KB boundaries and an interleaved `PING` frame would break framing with `PROTOCOL_ERROR`.

Also note that in `h2probe/server.go`, `PingAckTimeout` (2 s) only exits the ACK wait loop while the socket stays open for `WorkerReportWait` (3 s), so late `PING ACK` frames arriving on the still-open connection are recorded and not excluded by `CleanMeasurement()`.
