package adapter

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// buildTestMMDB constructs a minimal valid dual-stack MaxMind DB file where every IP
// resolves to the given string key/value map. Zero external writer dependency required.
func buildTestMMDB(t *testing.T, dbType string, buildEpoch uint64, fields map[string]string) []byte {
	t.Helper()

	var buf bytes.Buffer
	// 1-node 24-bit binary tree: left=17, right=17 -> data offset = 17 - 1 - 16 = 0.
	buf.Write([]byte{0x00, 0x00, 0x11, 0x00, 0x00, 0x11})
	// 16-byte data section separator.
	buf.Write(make([]byte, 16))
	// Data record at offset 0.
	writeMMDBStringMap(&buf, fields)

	// Metadata marker + metadata map.
	buf.Write([]byte("\xab\xcd\xefMaxMind.com"))
	var meta bytes.Buffer
	// 7 entries in metadata map.
	meta.WriteByte(0xe0 | 7)
	writeMMDBString(&meta, "binary_format_major_version")
	writeMMDBUint16(&meta, 2)
	writeMMDBString(&meta, "binary_format_minor_version")
	writeMMDBUint16(&meta, 0)
	writeMMDBString(&meta, "build_epoch")
	writeMMDBUint64(&meta, buildEpoch)
	writeMMDBString(&meta, "database_type")
	writeMMDBString(&meta, dbType)
	writeMMDBString(&meta, "ip_version")
	writeMMDBUint16(&meta, 6)
	writeMMDBString(&meta, "node_count")
	writeMMDBUint32(&meta, 1)
	writeMMDBString(&meta, "record_size")
	writeMMDBUint16(&meta, 24)
	buf.Write(meta.Bytes())

	return buf.Bytes()
}

func writeMMDBStringMap(buf *bytes.Buffer, m map[string]string) {
	if len(m) >= 29 {
		panic("test helper supports <29 map entries")
	}
	buf.WriteByte(0xe0 | byte(len(m)))
	for k, v := range m {
		writeMMDBString(buf, k)
		writeMMDBString(buf, v)
	}
}

func writeMMDBString(buf *bytes.Buffer, s string) {
	if len(s) >= 29 {
		panic("test helper supports <29 byte strings")
	}
	buf.WriteByte(0x40 | byte(len(s)))
	buf.WriteString(s)
}

func writeMMDBUint16(buf *bytes.Buffer, v uint16) {
	var raw [2]byte
	binary.BigEndian.PutUint16(raw[:], v)
	trimmed := bytes.TrimLeft(raw[:], "\x00")
	buf.WriteByte(0xa0 | byte(len(trimmed)))
	buf.Write(trimmed)
}

func writeMMDBUint32(buf *bytes.Buffer, v uint32) {
	var raw [4]byte
	binary.BigEndian.PutUint32(raw[:], v)
	trimmed := bytes.TrimLeft(raw[:], "\x00")
	buf.WriteByte(0xc0 | byte(len(trimmed)))
	buf.Write(trimmed)
}

func writeMMDBUint64(buf *bytes.Buffer, v uint64) {
	var raw [8]byte
	binary.BigEndian.PutUint64(raw[:], v)
	trimmed := bytes.TrimLeft(raw[:], "\x00")
	// Extended type 9 (uint64): control byte high 3 bits = 0, payload len in low 5 bits, next byte = type - 7 = 2.
	buf.WriteByte(byte(len(trimmed)))
	buf.WriteByte(2)
	buf.Write(trimmed)
}

func atomicWriteFile(t *testing.T, path string, data []byte) {
	t.Helper()
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		t.Fatalf("write tmp: %v", err)
	}
	if err := os.Rename(tmp, path); err != nil {
		t.Fatalf("rename tmp: %v", err)
	}
}

func TestIPInfoLiteReaderHotReload(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "ipinfo_lite.mmdb")

	// 1. Missing on boot: reader stays active and awaits first SIGHUP reload.
	reader, err := NewIPInfoLiteReader(dbPath)
	if err != nil {
		t.Fatalf("NewIPInfoLiteReader missing file error: %v", err)
	}
	if reader == nil {
		t.Fatal("expected non-nil reader when path is configured")
	}
	defer reader.Close()

	if _, ok := reader.Lookup("64.176.152.6"); ok {
		t.Fatal("expected miss before db exists")
	}

	// 2. First delivery + Reload activates reader immediately.
	mmdbJP := buildTestMMDB(t, "ipinfo_lite", 1700000001, map[string]string{
		"country_code": "JP",
		"country":      "Japan",
	})
	atomicWriteFile(t, dbPath, mmdbJP)
	if err := reader.Reload(); err != nil {
		t.Fatalf("first Reload failed: %v", err)
	}
	rec, ok := reader.Lookup("64.176.152.6")
	if !ok || rec.CountryCode != "JP" {
		t.Fatalf("after first reload got (%+v, %v), want JP", rec, ok)
	}

	// 3. Unchanged file reload is a safe no-op.
	if err := reader.Reload(); err != nil {
		t.Fatalf("unchanged Reload failed: %v", err)
	}

	// 4. Atomic replacement with new content updates lookups immediately.
	mmdbSG := buildTestMMDB(t, "ipinfo_lite", 1700000002, map[string]string{
		"country_code": "SG",
		"country":      "Singapore",
	})
	atomicWriteFile(t, dbPath, mmdbSG)
	if err := reader.Reload(); err != nil {
		t.Fatalf("second Reload failed: %v", err)
	}
	rec, ok = reader.Lookup("64.176.152.6")
	if !ok || rec.CountryCode != "SG" {
		t.Fatalf("after second reload got (%+v, %v), want SG", rec, ok)
	}

	// 5. Corrupt file fails Reload and preserves the last known good DB in memory.
	atomicWriteFile(t, dbPath, []byte("<html>429 Too Many Requests</html>"))
	if err := reader.Reload(); err == nil {
		t.Fatal("expected Reload error for corrupt file")
	}
	rec, ok = reader.Lookup("64.176.152.6")
	if !ok || rec.CountryCode != "SG" {
		t.Fatalf("expected existing SG reader preserved after corrupt reload, got (%+v, %v)", rec, ok)
	}

	// 6. Deleted file fails Reload and still preserves the in-memory DB.
	if err := os.Remove(dbPath); err != nil {
		t.Fatalf("remove db: %v", err)
	}
	if err := reader.Reload(); err == nil {
		t.Fatal("expected Reload error when active file disappears")
	}
	rec, ok = reader.Lookup("64.176.152.6")
	if !ok || rec.CountryCode != "SG" {
		t.Fatalf("expected existing SG reader preserved after delete, got (%+v, %v)", rec, ok)
	}
}

func TestGlobalGeoAndCNGeoHotReloadConcurrent(t *testing.T) {
	dir := t.TempDir()
	ggPath := filepath.Join(dir, "global-geo.mmdb")
	cnPath := filepath.Join(dir, "cn-geo.mmdb")

	v1 := buildTestMMDB(t, "DetectRadar-Global-Geo", 1700000100, map[string]string{
		"country": "JP",
		"city":    "Osaka",
		"source":  "vultr",
	})
	v2 := buildTestMMDB(t, "DetectRadar-Global-Geo", 1700000200, map[string]string{
		"country": "JP",
		"city":    "Tokyo",
		"source":  "vultr",
	})
	atomicWriteFile(t, ggPath, v1)

	gg, err := NewGlobalGeoReader(ggPath)
	if err != nil {
		t.Fatalf("NewGlobalGeoReader: %v", err)
	}
	defer gg.Close()

	cn, err := NewCNGeoCalibrator(cnPath)
	if err != nil {
		t.Fatalf("NewCNGeoCalibrator missing: %v", err)
	}
	defer cn.Close()

	cnData := buildTestMMDB(t, "DetectRadar-CN-Geo", 1700000300, map[string]string{
		"country":  "CN",
		"province": "广东省",
		"city":     "深圳市",
	})
	atomicWriteFile(t, cnPath, cnData)
	if err := cn.Reload(); err != nil {
		t.Fatalf("CNGeoCalibrator Reload: %v", err)
	}
	cnRec, ok := cn.Lookup("114.114.114.114")
	if !ok || cnRec.City != "深圳市" {
		t.Fatalf("CNGeoCalibrator got (%+v, %v), want 深圳市", cnRec, ok)
	}

	// Stress concurrent lookups while swapping MMDB handles to verify race & mmap safety.
	stop := make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					rec, ok := gg.Lookup("64.176.152.6")
					if !ok || (rec.City != "Osaka" && rec.City != "Tokyo") {
						t.Errorf("unexpected lookup during reload: (%+v, %v)", rec, ok)
						return
					}
				}
			}
		}()
	}

	for i := 0; i < 12; i++ {
		if i%2 == 0 {
			atomicWriteFile(t, ggPath, v2)
		} else {
			atomicWriteFile(t, ggPath, v1)
		}
		if err := gg.Reload(); err != nil {
			t.Errorf("concurrent Reload %d failed: %v", i, err)
		}
		time.Sleep(2 * time.Millisecond)
	}

	close(stop)
	wg.Wait()
}
