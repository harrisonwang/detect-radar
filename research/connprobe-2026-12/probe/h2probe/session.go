package h2probe

import (
	"crypto/tls"
	"net"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/connprobe"
)

type session struct {
	mu           sync.Mutex
	obs          Observation
	raw          *net.TCPConn
	emit         func(Observation)
	pending      map[[8]byte]int
	probeStarted bool
	complete     sync.Once
	firstOnce    sync.Once
	reportOnce   sync.Once
	bufferOnce   sync.Once
	responseOnce sync.Once
	firstProbe   chan struct{}
	workerDone   chan struct{}
	bufferStart  chan struct{}
	responseDone chan struct{}
	ackSignal    chan struct{}
}

func newSession(startedAt time.Time, tuple connprobe.Tuple, raw *net.TCPConn, state tls.ConnectionState, emit func(Observation)) *session {
	before, _ := readTCPSnapshot(raw)
	return &session{
		obs: Observation{
			SchemaVersion:     SchemaVersion,
			StartedAt:         startedAt.UTC(),
			MeasurementMode:   "h2_ping",
			Tuple:             tuple,
			ALPN:              state.NegotiatedProtocol,
			TLSVersion:        tlsVersionName(state.Version),
			TLSSessionResumed: state.DidResume,
			TCPBefore:         before,
		},
		raw:          raw,
		emit:         emit,
		pending:      make(map[[8]byte]int),
		firstProbe:   make(chan struct{}),
		workerDone:   make(chan struct{}),
		bufferStart:  make(chan struct{}),
		responseDone: make(chan struct{}),
		ackSignal:    make(chan struct{}, 1),
	}
}

func (s *session) setMetadata(probeID, scanID, label, userAgent string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.obs.ProbeID != "" && (s.obs.ProbeID != probeID || s.obs.ScanID != scanID) {
		return false
	}
	s.obs.ProbeID = probeID
	s.obs.ScanID = scanID
	s.obs.Label = label
	if s.obs.UserAgent == "" {
		s.obs.UserAgent = userAgent
	}
	return true
}

func (s *session) metadata() (probeID, scanID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.obs.ProbeID, s.obs.ScanID
}

func (s *session) addRequest() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.obs.RequestCount++
	return s.obs.RequestCount
}

func (s *session) markProbe() bool {
	s.mu.Lock()
	if s.obs.MeasurementMode != "h2_ping" {
		s.mu.Unlock()
		return false
	}
	s.probeStarted = true
	s.mu.Unlock()
	s.firstOnce.Do(func() { close(s.firstProbe) })
	return true
}

func (s *session) markBufferbloat() bool {
	s.mu.Lock()
	if s.probeStarted {
		s.mu.Unlock()
		return false
	}
	s.obs.MeasurementMode = "bufferbloat"
	s.mu.Unlock()
	s.bufferOnce.Do(func() { close(s.bufferStart) })
	return true
}

func (s *session) isBufferbloat() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.obs.MeasurementMode == "bufferbloat"
}

func (s *session) captureDownload() {
	if snapshot, err := readTCPSnapshot(s.raw); err == nil {
		s.mu.Lock()
		s.obs.TCPDownload = snapshot
		s.mu.Unlock()
	}
}

func (s *session) captureUpload() {
	if snapshot, err := readTCPSnapshot(s.raw); err == nil {
		s.mu.Lock()
		s.obs.TCPUpload = snapshot
		s.mu.Unlock()
	}
}

func (s *session) setClientRTTs(values []float64, downloadMS, uploadMS float64) bool {
	s.mu.Lock()
	if s.obs.ProbeID == "" || s.obs.ClientRTTMS != nil {
		s.mu.Unlock()
		return false
	}
	s.obs.ClientRTTMS = append([]float64(nil), values...)
	s.obs.ClientDownloadMS = downloadMS
	s.obs.ClientUploadMS = uploadMS
	s.mu.Unlock()
	s.reportOnce.Do(func() { close(s.workerDone) })
	return true
}

func (s *session) markResponseDone() {
	s.responseOnce.Do(func() { close(s.responseDone) })
}

func (s *session) addPing(payload [8]byte, sentAt time.Time) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	index := len(s.obs.Pings)
	s.obs.Pings = append(s.obs.Pings, PingObservation{Sequence: index + 1, SentAt: sentAt})
	s.pending[payload] = index
	return index
}

func (s *session) pingWriteFailed(payload [8]byte, err error) {
	s.mu.Lock()
	if index, ok := s.pending[payload]; ok {
		s.obs.Pings[index].WriteError = err.Error()
	}
	s.mu.Unlock()
	s.signalAck()
}

func (s *session) ack(payload [8]byte) {
	s.mu.Lock()
	if index, ok := s.pending[payload]; ok && !s.obs.Pings[index].Acked && s.obs.Pings[index].WriteError == "" {
		now := time.Now()
		ackedAt := now.UTC()
		s.obs.Pings[index].AckedAt = &ackedAt
		s.obs.Pings[index].RTTMicros = now.Sub(s.obs.Pings[index].SentAt).Microseconds()
		s.obs.Pings[index].Acked = true
	}
	s.mu.Unlock()
	s.signalAck()
}

func (s *session) signalAck() {
	select {
	case s.ackSignal <- struct{}{}:
	default:
	}
}

func (s *session) completedPings() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	count := 0
	for _, ping := range s.obs.Pings {
		if ping.Acked || ping.WriteError != "" {
			count++
		}
	}
	return count
}

func (s *session) finish(reason string) {
	s.complete.Do(func() {
		after, _ := readTCPSnapshot(s.raw)
		s.mu.Lock()
		s.obs.CompletedAt = time.Now().UTC()
		s.obs.TCPAfter = after
		s.obs.IncompleteReason = strings.Trim(strings.Join([]string{s.obs.IncompleteReason, reason}, ","), ",")
		obs := s.obs
		obs.Pings = append([]PingObservation(nil), s.obs.Pings...)
		obs.ClientRTTMS = append([]float64(nil), s.obs.ClientRTTMS...)
		s.mu.Unlock()
		s.emit(obs)
	})
}

func tlsVersionName(version uint16) string {
	switch version {
	case tls.VersionTLS13:
		return "TLSv1.3"
	case tls.VersionTLS12:
		return "TLSv1.2"
	case tls.VersionTLS11:
		return "TLSv1.1"
	case tls.VersionTLS10:
		return "TLSv1.0"
	default:
		return "unknown"
	}
}
