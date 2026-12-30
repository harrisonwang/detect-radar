package ipintel

import (
	"context"
	"detect-radar/internal/testutil"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type fakeRadarStore struct {
	mu   sync.Mutex
	data map[string]string
	ttls map[string]time.Duration
}

func newFakeRadarStore() *fakeRadarStore {
	return &fakeRadarStore{
		data: make(map[string]string),
		ttls: make(map[string]time.Duration),
	}
}

func (f *fakeRadarStore) Get(_ context.Context, key string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	v, ok := f.data[key]
	if !ok {
		return "", redis.Nil
	}
	return v, nil
}

func (f *fakeRadarStore) Set(_ context.Context, key string, value string, ttl time.Duration) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.data[key] = value
	f.ttls[key] = ttl
	return nil
}

func (f *fakeRadarStore) getValue(key string) (string, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	v, ok := f.data[key]
	return v, ok
}

func TestRadarService_FetchAndCacheRedis(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if got := r.Header.Get("Authorization"); got != "Bearer test-token" {
			t.Errorf("Authorization = %q, want Bearer test-token", got)
		}
		if got := r.URL.Query().Get("asn"); got != "7922" {
			t.Errorf("asn query = %q, want 7922", got)
		}
		if got := r.URL.Query().Get("dateRange"); got != "30d" {
			t.Errorf("dateRange = %q, want 30d", got)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{"human":"81.530843","bot":"18.469157"}}}`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:    "test-token",
		BaseURL:  srv.URL,
		CacheTTL: 24 * time.Hour,
	}, store)

	ratio, err := svc.GetHumanRatio(context.Background(), "AS7922")
	if err != nil {
		t.Fatalf("GetHumanRatio error: %v", err)
	}
	if ratio == nil || *ratio < 81.5 || *ratio > 81.6 {
		t.Fatalf("ratio = %v, want ~81.53", ratio)
	}
	if v, ok := store.getValue("radar:asn:7922"); !ok || v != "81.53" {
		t.Fatalf("cached value = %q (ok=%v), want 81.53", v, ok)
	}

	ratio2, err := svc.GetHumanRatio(context.Background(), "7922")
	if err != nil {
		t.Fatalf("second GetHumanRatio error: %v", err)
	}
	if ratio2 == nil || *ratio2 != 81.53 {
		t.Fatalf("ratio2 = %v, want 81.53", ratio2)
	}
	if hits.Load() != 1 {
		t.Fatalf("upstream hits = %d, want 1", hits.Load())
	}
}

func TestRadarService_NegativeCacheEmptySummary(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{}}}`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:            "test-token",
		BaseURL:          srv.URL,
		NegativeCacheTTL: 6 * time.Hour,
	}, store)

	ratio, err := svc.GetHumanRatio(context.Background(), "AS13335")
	if err != nil || ratio != nil {
		t.Fatalf("first call = (%v, %v), want (nil, nil)", ratio, err)
	}
	if v, ok := store.getValue("radar:asn:13335"); !ok || v != radarNegativeSentinel {
		t.Fatalf("negative cache = %q (ok=%v), want %q", v, ok, radarNegativeSentinel)
	}

	ratio2, err := svc.GetHumanRatio(context.Background(), "AS13335")
	if err != nil || ratio2 != nil {
		t.Fatalf("second call = (%v, %v), want (nil, nil)", ratio2, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("upstream hits = %d, want 1 (negative cached)", hits.Load())
	}
}

func TestRadarService_SlowUpstreamWarmsCacheWithoutBlocking(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(180 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{"human":"5.48","bot":"94.52"}}}`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:          "test-token",
		BaseURL:        srv.URL,
		RequestTimeout: 2 * time.Second,
		WaitTimeout:    40 * time.Millisecond,
	}, store)

	start := time.Now()
	ratio, err := svc.GetHumanRatio(context.Background(), "AS16509")
	elapsed := time.Since(start)
	if err != nil || ratio != nil {
		t.Fatalf("early return = (%v, %v), want (nil, nil)", ratio, err)
	}
	if elapsed > 120*time.Millisecond {
		t.Fatalf("wait took %v, expected prompt early return around 40ms", elapsed)
	}

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if _, ok := store.getValue("radar:asn:16509"); ok {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	ratio2, err := svc.GetHumanRatio(context.Background(), "AS16509")
	if err != nil || ratio2 == nil || *ratio2 != 5.48 {
		t.Fatalf("warmed hit = (%v, %v), want 5.48", ratio2, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("upstream hits = %d, want 1", hits.Load())
	}
}

func TestRadarService_ConcurrentSingleflight(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(50 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{"human":"39.25","bot":"60.75"}}}`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:   "test-token",
		BaseURL: srv.URL,
	}, store)

	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := svc.GetHumanRatio(context.Background(), "AS4134")
			if err != nil || r == nil || *r < 39.2 || *r > 39.3 {
				t.Errorf("unexpected result: (%v, %v)", r, err)
			}
		}()
	}
	wg.Wait()

	if hits.Load() != 1 {
		t.Fatalf("concurrent hits = %d, want 1", hits.Load())
	}
}

func TestIPIntelService_CacheHitBackfillsHumanRatio(t *testing.T) {
	store := newFakeRadarStore()
	_ = store.Set(context.Background(), "radar:asn:7922", "81.53", time.Hour)
	radarSvc := newRadarServiceWithStore(RadarConfig{Token: "test-token"}, store)

	intelCache := testutil.NewFakeIntelCache()
	_ = intelCache.SetDeep(context.Background(), "73.1.2.3", &model.IPIntel{
		IP:        "73.1.2.3",
		Country:   "US",
		ASN:       "AS7922",
		Org:       "Comcast Cable",
		UsageType: "isp",
		Source:    "ipapiis",
		Tier:      "L1+L3",
	})

	svc := NewIPIntelService(adapter.NewRegistry(), nil, nil, radarSvc, nil)
	svc.cache = intelCache

	got, err := svc.Lookup(context.Background(), "73.1.2.3", LookupOptions{DeepScan: true})
	if err != nil {
		t.Fatalf("Lookup error: %v", err)
	}
	if got.HumanRatio == nil || *got.HumanRatio != 81.53 {
		t.Fatalf("HumanRatio = %v, want 81.53", got.HumanRatio)
	}
	reloaded, _ := intelCache.GetDeep(context.Background(), "73.1.2.3")
	if reloaded == nil || reloaded.HumanRatio == nil || *reloaded.HumanRatio != 81.53 {
		t.Fatalf("deep cache not backfilled: %+v", reloaded)
	}
}

func TestRadarService_CacheOnlyWarmsWithoutBlocking(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(120 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{"human":"64.20","bot":"35.80"}}}`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:          "test-token",
		BaseURL:        srv.URL,
		RequestTimeout: 2 * time.Second,
		WaitTimeout:    time.Second,
	}, store)

	start := time.Now()
	ratio, err := svc.GetHumanRatioWithOptions(context.Background(), "AS174", RadarFetchOptions{CacheOnly: true})
	elapsed := time.Since(start)
	if err != nil || ratio != nil {
		t.Fatalf("CacheOnly miss = (%v, %v), want (nil, nil)", ratio, err)
	}
	if elapsed >= 50*time.Millisecond {
		t.Fatalf("CacheOnly took %v, expected immediate return", elapsed)
	}

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if _, ok := store.getValue("radar:asn:174"); ok {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	warmed, err := svc.GetHumanRatioWithOptions(context.Background(), "AS174", RadarFetchOptions{CacheOnly: true})
	if err != nil || warmed == nil || *warmed != 64.20 {
		t.Fatalf("warmed CacheOnly hit = (%v, %v), want 64.20", warmed, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("upstream hits = %d, want 1", hits.Load())
	}
}

func TestRadarService_CooldownOn429(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`rate limited`))
	}))
	defer srv.Close()

	store := newFakeRadarStore()
	svc := newRadarServiceWithStore(RadarConfig{
		Token:   "test-token",
		BaseURL: srv.URL,
	}, store)

	r1, err := svc.GetHumanRatioWithOptions(context.Background(), "AS9001", RadarFetchOptions{WaitTimeout: time.Second})
	if err == nil || r1 != nil {
		t.Fatalf("first 429 call = (%v, %v), want (nil, err)", r1, err)
	}
	r2, err := svc.GetHumanRatioWithOptions(context.Background(), "AS9002", RadarFetchOptions{WaitTimeout: time.Second})
	if err != nil || r2 != nil {
		t.Fatalf("second call during cooldown = (%v, %v), want (nil, nil)", r2, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected cooldown to suppress second upstream call, hits=%d", hits.Load())
	}
}

func TestIPIntelService_RadarSkipAndPrefetchASNMatch(t *testing.T) {
	var radarHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		radarHits.Add(1)
		time.Sleep(40 * time.Millisecond)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"result":{"summary_0":{"human":"77.15","bot":"22.85"}}}`))
	}))
	defer srv.Close()

	radarStore := newFakeRadarStore()
	radarSvc := newRadarServiceWithStore(RadarConfig{
		Token:       "test-token",
		BaseURL:     srv.URL,
		WaitTimeout: time.Second,
	}, radarStore)

	local := &testutil.FakeAdapter{
		NameVal: "local",
		TierVal: "L1",
		Intel: model.IPIntel{
			IP: "198.51.100.1", ASN: "7922", Org: "Example Net",
			Country: "US", UsageType: "unknown", Source: "local", Tier: "L1",
		},
	}
	remote := &testutil.FakeAdapter{
		NameVal: "remote",
		TierVal: "L3",
		Delay:   40 * time.Millisecond,
		Intel: model.IPIntel{
			IP: "198.51.100.1", ASN: "AS7922", Org: "Example Net",
			Country: "US", UsageType: "isp", UsageTypeRaw: "residential", Source: "remote", Tier: "L3",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	intelCache := testutil.NewFakeIntelCache()
	svc := NewIPIntelService(reg, nil, nil, radarSvc, nil)
	svc.cache = intelCache

	skipRes, err := svc.Lookup(context.Background(), "198.51.100.2", LookupOptions{LocalOnly: true, RadarMode: RadarSkip})
	if err != nil {
		t.Fatalf("RadarSkip lookup error: %v", err)
	}
	if skipRes.HumanRatio != nil {
		t.Fatalf("RadarSkip HumanRatio = %v, want nil", skipRes.HumanRatio)
	}
	if radarHits.Load() != 0 {
		t.Fatalf("RadarSkip triggered %d upstream calls, want 0", radarHits.Load())
	}

	got, err := svc.Lookup(context.Background(), "198.51.100.1", LookupOptions{DeepScan: true, RadarMode: RadarDefault})
	if err != nil {
		t.Fatalf("DeepScan lookup error: %v", err)
	}
	if got.HumanRatio == nil || *got.HumanRatio != 77.15 {
		t.Fatalf("HumanRatio = %v, want 77.15 from matched prefetch", got.HumanRatio)
	}
	if radarHits.Load() != 1 {
		t.Fatalf("expected 1 radar call with normalized ASN prefetch match, got %d", radarHits.Load())
	}
}
