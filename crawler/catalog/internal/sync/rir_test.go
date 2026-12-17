package sync

import (
	"bytes"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"

	_ "modernc.org/sqlite"
)

func TestParseRIRDelegated(t *testing.T) {
	sample := `
# comment line
2|apnic|20261215|50|19850101|20261215|+1000
apnic|*|asn|*|10|summary
apnic|*|ipv4|*|20|summary
apnic|JP|ipv4|203.0.113.0|256|20200101|allocated|A1
apnic|AU|ipv4|1.0.0.0|768|20110811|assigned|A2
apnic|HK|ipv4|202.1.0.0|256|20200101|available|A3
apnic|TW|ipv6|2001:b000::|32|20100101|allocated|A4
apnic|JP|asn|2516|2|20000101|allocated|A5
apnic||ipv6|2400::|32|20200101|allocated|A6
apnic|CN|asn|4134|1|19950101|reserved|A7
`
	parsed, err := ParseRIRDelegated([]byte(sample), "apnic")
	if err != nil {
		t.Fatalf("ParseRIRDelegated failed: %v", err)
	}
	if len(parsed.IPRanges) != 4 {
		t.Fatalf("expected 4 IP ranges, got %d", len(parsed.IPRanges))
	}
	if len(parsed.ASNRanges) != 1 {
		t.Fatalf("expected 1 ASN range, got %d", len(parsed.ASNRanges))
	}

	// Non-power-of-2 IPv4 count (1.0.0.0 + 768 -> 1.0.2.255)
	au := parsed.IPRanges[1]
	wantStart := netip.MustParseAddr("1.0.0.0").As4()
	wantEnd := netip.MustParseAddr("1.0.2.255").As4()
	if au.RegCountry != "AU" || !bytes.Equal(au.IPStart, wantStart[:]) || !bytes.Equal(au.IPEnd, wantEnd[:]) {
		t.Fatalf("unexpected non-pow2 IPv4 range: %+v", au)
	}

	// IPv6 /32 (2001:b000:: -> 2001:b000:ffff:ffff:ffff:ffff:ffff:ffff)
	tw := parsed.IPRanges[2]
	wantV6Start := netip.MustParseAddr("2001:b000::").As16()
	wantV6End := netip.MustParseAddr("2001:b000:ffff:ffff:ffff:ffff:ffff:ffff").As16()
	if tw.IPVersion != 6 || tw.RegCountry != "TW" || !bytes.Equal(tw.IPStart, wantV6Start[:]) || !bytes.Equal(tw.IPEnd, wantV6End[:]) {
		t.Fatalf("unexpected IPv6 range: %+v", tw)
	}

	// Blank country preserved as empty string
	if parsed.IPRanges[3].RegCountry != "" {
		t.Fatalf("expected blank country to remain empty, got %q", parsed.IPRanges[3].RegCountry)
	}

	// ASN range 2516..2517
	asn := parsed.ASNRanges[0]
	if asn.ASNStart != 2516 || asn.ASNEnd != 2517 || asn.ASNCountry != "JP" {
		t.Fatalf("unexpected ASN range: %+v", asn)
	}
}

func TestSyncRIRSourceAnd304(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()
	if err := EnsureSchema(db); err != nil {
		t.Fatalf("EnsureSchema: %v", err)
	}

	const etag = `"rir-v1"`
	payload := "arin|US|ipv4|8.8.8.0|256|20200101|allocated|X1\narin|US|asn|15169|1|20000101|allocated|X2\n"
	hits := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", etag)
		_, _ = w.Write([]byte(payload))
	}))
	defer srv.Close()

	src := RIRSource{Name: "arin", URL: srv.URL}
	written, notMod, err := SyncRIRSource(db, src, false, "")
	if err != nil || notMod || written != 2 {
		t.Fatalf("first sync unexpected: written=%d notMod=%v err=%v", written, notMod, err)
	}

	// Second sync should hit 304 Not Modified
	written2, notMod2, err := SyncRIRSource(db, src, false, "")
	if err != nil || !notMod2 || written2 != 0 {
		t.Fatalf("second sync expected 304: written=%d notMod=%v err=%v", written2, notMod2, err)
	}
	if hits != 2 {
		t.Fatalf("expected 2 server requests, got %d", hits)
	}

	// Verify DB contents via O(log N) range query
	key := netip.MustParseAddr("8.8.8.8").As4()
	var rir, cc string
	var ipEnd []byte
	err = db.QueryRow(
		"SELECT rir, reg_country, ip_end FROM rir_ip_ranges WHERE ip_version = 4 AND ip_start <= ? ORDER BY ip_start DESC LIMIT 1",
		key[:],
	).Scan(&rir, &cc, &ipEnd)
	if err != nil {
		t.Fatalf("query rir_ip_ranges failed: %v", err)
	}
	if rir != "arin" || cc != "US" || bytes.Compare(ipEnd, key[:]) < 0 {
		t.Fatalf("unexpected row: rir=%s cc=%s end=%x", rir, cc, ipEnd)
	}
}

func TestSyncRIRSourceFallbackMirror(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()
	if err := EnsureSchema(db); err != nil {
		t.Fatalf("EnsureSchema: %v", err)
	}

	payload := "afrinic|ZA|ipv4|41.0.0.0|256|20200101|allocated|F1\nafrinic|ZA|asn|37100|1|20000101|allocated|F2\n"
	primary := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer primary.Close()

	var fallbackSawIfNoneMatch string
	fallback := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fallbackSawIfNoneMatch = r.Header.Get("If-None-Match")
		w.Header().Set("ETag", `"mirror-etag"`)
		_, _ = w.Write([]byte(payload))
	}))
	defer fallback.Close()

	if err := SetSyncMeta(db, "rir:afrinic", `etag:"primary-etag"`, 0); err != nil {
		t.Fatalf("SetSyncMeta: %v", err)
	}

	src := RIRSource{
		Name:         "afrinic",
		URL:          primary.URL,
		FallbackURLs: []string{fallback.URL},
	}
	written, notMod, err := SyncRIRSource(db, src, false, "TestUA")
	if err != nil || notMod || written != 2 {
		t.Fatalf("fallback sync unexpected: written=%d notMod=%v err=%v", written, notMod, err)
	}
	if fallbackSawIfNoneMatch != "" {
		t.Fatalf("fallback must not send primary If-None-Match, got %q", fallbackSawIfNoneMatch)
	}
	meta, err := GetSyncMeta(db, "rir:afrinic")
	if err != nil {
		t.Fatalf("GetSyncMeta: %v", err)
	}
	if meta.Cursor == `etag:"mirror-etag"` {
		t.Fatalf("fallback cursor should store sha256 rather than mirror ETag, got %q", meta.Cursor)
	}

	// Second sync via fallback with identical content should be skipped via sha256 dedup
	written2, notMod2, err := SyncRIRSource(db, src, false, "TestUA")
	if err != nil || !notMod2 || written2 != 0 {
		t.Fatalf("second fallback sync expected dedup: written=%d notMod=%v err=%v", written2, notMod2, err)
	}
}
