package h2probe

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"detect-radar/internal/connprobe"
	"golang.org/x/net/http2"
)

type Config struct {
	MaxConcurrent     int
	MaxRequests       int
	HandshakeTimeout  time.Duration
	ConnectionTimeout time.Duration
	PingCount         int
	FirstPingDelay    time.Duration
	PingInterval      time.Duration
	PingAckTimeout    time.Duration
	WorkerReportWait  time.Duration
	AllowedOrigins    []string
	Bufferbloat       bool
	DownloadBytes     int
	UploadBytes       int
}

type Stats struct {
	Accepted        uint64
	Rejected        uint64
	HandshakeErrors uint64
	Completed       uint64
}

type Server struct {
	config          Config
	tlsConfig       *tls.Config
	h2              *http2.Server
	emit            func(Observation)
	slots           chan struct{}
	active          map[net.Conn]struct{}
	activeMu        sync.Mutex
	wg              sync.WaitGroup
	accepted        atomic.Uint64
	rejected        atomic.Uint64
	handshakeErrors atomic.Uint64
	completed       atomic.Uint64
	downloadPayload []byte
}

type probeResponse struct {
	status          int
	body            string
	header          http.Header
	close           bool
	payload         []byte
	captureDownload bool
}

type clientReport struct {
	ProbeID    string    `json:"probe_id"`
	ScanID     string    `json:"scan_id"`
	RTTMS      []float64 `json:"rtts_ms"`
	DownloadMS float64   `json:"download_ms,omitempty"`
	UploadMS   float64   `json:"upload_ms,omitempty"`
}

func NewServer(config Config, tlsConfig *tls.Config, emit func(Observation)) (*Server, error) {
	if tlsConfig == nil || emit == nil {
		return nil, errors.New("TLS config and observation emitter are required")
	}
	if config.MaxConcurrent <= 0 {
		config.MaxConcurrent = 1024
	}
	if config.MaxRequests <= 0 {
		config.MaxRequests = 8
	}
	if config.HandshakeTimeout <= 0 {
		config.HandshakeTimeout = 5 * time.Second
	}
	if config.ConnectionTimeout <= 0 {
		config.ConnectionTimeout = 10 * time.Second
	}
	if config.PingCount <= 0 {
		config.PingCount = 5
	}
	if config.PingCount > 20 {
		return nil, errors.New("ping count must not exceed 20")
	}
	if config.FirstPingDelay <= 0 {
		config.FirstPingDelay = 20 * time.Millisecond
	}
	if config.PingInterval <= 0 {
		config.PingInterval = 80 * time.Millisecond
	}
	if config.PingAckTimeout <= 0 {
		config.PingAckTimeout = 2 * time.Second
	}
	if config.WorkerReportWait <= 0 {
		config.WorkerReportWait = 3 * time.Second
	}
	var downloadPayload []byte
	if config.Bufferbloat {
		if config.DownloadBytes <= 0 {
			config.DownloadBytes = 128 * 1024
		}
		if config.UploadBytes <= 0 {
			config.UploadBytes = 32 * 1024
		}
		if config.DownloadBytes > 256*1024 || config.UploadBytes > 64*1024 {
			return nil, errors.New("bufferbloat payload exceeds configured limits")
		}
		downloadPayload = make([]byte, config.DownloadBytes)
		if _, err := rand.Read(downloadPayload); err != nil {
			return nil, err
		}
	}
	server := &Server{
		config:    config,
		tlsConfig: tlsConfig,
		h2: &http2.Server{
			MaxConcurrentStreams: 16,
			IdleTimeout:          config.ConnectionTimeout,
		},
		emit:            emit,
		slots:           make(chan struct{}, config.MaxConcurrent),
		active:          make(map[net.Conn]struct{}),
		downloadPayload: downloadPayload,
	}
	return server, nil
}

func (s *Server) Stats() Stats {
	return Stats{
		Accepted:        s.accepted.Load(),
		Rejected:        s.rejected.Load(),
		HandshakeErrors: s.handshakeErrors.Load(),
		Completed:       s.completed.Load(),
	}
}

func (s *Server) Serve(ctx context.Context, listener net.Listener) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() {
		<-ctx.Done()
		listener.Close()
		s.activeMu.Lock()
		for conn := range s.active {
			conn.Close()
		}
		s.activeMu.Unlock()
	}()
	defer s.wg.Wait()
	var delay time.Duration
	for {
		conn, err := listener.Accept()
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
				return nil
			}
			if temporary, ok := err.(interface{ Temporary() bool }); ok && temporary.Temporary() {
				if delay == 0 {
					delay = 5 * time.Millisecond
				} else {
					delay *= 2
				}
				if delay > time.Second {
					delay = time.Second
				}
				time.Sleep(delay)
				continue
			}
			return err
		}
		delay = 0
		select {
		case s.slots <- struct{}{}:
		default:
			s.rejected.Add(1)
			conn.Close()
			continue
		}
		s.accepted.Add(1)
		s.activeMu.Lock()
		s.active[conn] = struct{}{}
		s.activeMu.Unlock()
		s.wg.Add(1)
		go s.handle(ctx, conn)
	}
}

func (s *Server) handle(ctx context.Context, conn net.Conn) {
	defer s.wg.Done()
	defer func() {
		<-s.slots
		s.activeMu.Lock()
		delete(s.active, conn)
		s.activeMu.Unlock()
		conn.Close()
		s.completed.Add(1)
	}()
	tcpConn, ok := conn.(*net.TCPConn)
	if !ok {
		return
	}
	startedAt := time.Now().UTC()
	tuple := connectionTuple(conn)
	conn.SetDeadline(time.Now().Add(s.config.HandshakeTimeout))
	tlsConn := tls.Server(conn, s.tlsConfig)
	if err := tlsConn.HandshakeContext(ctx); err != nil {
		s.handshakeErrors.Add(1)
		return
	}
	conn.SetDeadline(time.Now().Add(s.config.ConnectionTimeout))
	state := tlsConn.ConnectionState()
	sess := newSession(startedAt, tuple, tcpConn, state, s.emit)
	if state.NegotiatedProtocol == "h2" {
		s.serveH2(ctx, tlsConn, sess)
		return
	}
	reason := s.serveHTTP1(tlsConn, sess)
	probeID, _ := sess.metadata()
	if probeID == "" {
		reason = "no_probe_request"
	}
	sess.finish(reason)
}

func (s *Server) serveH2(ctx context.Context, conn *tls.Conn, sess *session) {
	measurementCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	wrapped := newPingConn(conn, sess.ack)
	go s.measureH2(measurementCtx, wrapped, sess)
	s.h2.ServeConn(wrapped, &http2.ServeConnOpts{
		Context: measurementCtx,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			response := s.processRequest(sess, r)
			for key, values := range response.header {
				w.Header()[key] = values
			}
			w.WriteHeader(response.status)
			if response.body != "" {
				io.WriteString(w, response.body)
			}
			if len(response.payload) > 0 {
				w.Write(response.payload)
			}
			if response.captureDownload {
				if flusher, ok := w.(http.Flusher); ok {
					flusher.Flush()
				}
				sess.captureDownload()
			}
			if response.close {
				if flusher, ok := w.(http.Flusher); ok {
					flusher.Flush()
				}
				sess.markResponseDone()
			}
		}),
	})
	probeID, _ := sess.metadata()
	if probeID == "" {
		sess.finish("no_probe_request")
	} else {
		sess.finish("connection_closed")
	}
}

func (s *Server) measureH2(ctx context.Context, conn *pingConn, sess *session) {
	select {
	case <-sess.firstProbe:
	case <-sess.bufferStart:
		select {
		case <-sess.workerDone:
			if waitClientResponse(ctx, sess) {
				gracefulH2Close(ctx, conn, sess, "")
			}
		case <-ctx.Done():
		}
		return
	case <-ctx.Done():
		return
	}
	for index := 0; index < s.config.PingCount; index++ {
		delay := s.config.PingInterval
		if index == 0 {
			delay = s.config.FirstPingDelay
		}
		select {
		case <-time.After(delay):
		case <-ctx.Done():
			return
		}
		var payload [8]byte
		if _, err := rand.Read(payload[:]); err != nil {
			sess.finish("ping_random_failed")
			conn.Close()
			return
		}
		sess.addPing(payload, time.Now())
		if err := conn.WritePing(payload); err != nil {
			sess.pingWriteFailed(payload, err)
			sess.finish("ping_write_failed")
			conn.Close()
			return
		}
	}
	ackTimer := time.NewTimer(s.config.PingAckTimeout)
	reason := ""
	for sess.completedPings() < s.config.PingCount && reason == "" {
		select {
		case <-sess.ackSignal:
		case <-ackTimer.C:
			reason = "ping_ack_timeout"
		case <-ctx.Done():
			ackTimer.Stop()
			return
		}
	}
	if !ackTimer.Stop() {
		select {
		case <-ackTimer.C:
		default:
		}
	}
	select {
	case <-sess.workerDone:
		if !waitClientResponse(ctx, sess) {
			return
		}
	case <-time.After(s.config.WorkerReportWait):
		reason = strings.Trim(strings.Join([]string{reason, "worker_report_missing"}, ","), ",")
	case <-ctx.Done():
		return
	}
	gracefulH2Close(ctx, conn, sess, reason)
}

func gracefulH2Close(ctx context.Context, conn *pingConn, sess *session, reason string) {
	sess.finish(reason)
	select {
	case <-time.After(250 * time.Millisecond):
	case <-ctx.Done():
		return
	}
	conn.WriteGoAway()
	select {
	case <-time.After(20 * time.Millisecond):
	case <-ctx.Done():
		return
	}
	conn.Close()
}

func waitClientResponse(ctx context.Context, sess *session) bool {
	select {
	case <-sess.responseDone:
		return true
	case <-time.After(time.Second):
		return false
	case <-ctx.Done():
		return false
	}
}

func (s *Server) serveHTTP1(conn *tls.Conn, sess *session) string {
	reader := bufio.NewReaderSize(conn, 16*1024)
	for count := 0; count < s.config.MaxRequests; count++ {
		request, err := http.ReadRequest(reader)
		if err != nil {
			return "worker_report_missing"
		}
		response := s.processRequest(sess, request)
		request.Body.Close()
		body := []byte(response.body)
		if len(response.payload) > 0 {
			body = response.payload
		}
		header := response.header
		if response.close {
			header.Set("Connection", "close")
		}
		wire := http.Response{
			Status:        strconv.Itoa(response.status) + " " + http.StatusText(response.status),
			StatusCode:    response.status,
			Proto:         "HTTP/1.1",
			ProtoMajor:    1,
			ProtoMinor:    1,
			Header:        header,
			Body:          io.NopCloser(bytes.NewReader(body)),
			ContentLength: int64(len(body)),
			Request:       request,
			Close:         response.close || request.Close,
		}
		writer := bufio.NewWriterSize(conn, 16*1024)
		if err := wire.Write(writer); err != nil {
			return "response_write_failed"
		}
		if err := writer.Flush(); err != nil {
			return "response_write_failed"
		}
		if response.captureDownload {
			sess.captureDownload()
		}
		if response.close {
			return ""
		}
		if request.Close {
			return "worker_report_missing"
		}
	}
	return "request_limit"
}

func (s *Server) processRequest(sess *session, request *http.Request) probeResponse {
	requestCount := sess.addRequest()
	response := probeResponse{status: http.StatusOK, header: make(http.Header)}
	response.header.Set("Cache-Control", "no-store")
	response.header.Set("X-Content-Type-Options", "nosniff")
	if requestCount > s.config.MaxRequests {
		response.status = http.StatusTooManyRequests
		response.body = `{"ok":false}`
		return response
	}
	origin := request.Header.Get("Origin")
	if origin != "" {
		if !s.originAllowed(origin) {
			response.status = http.StatusForbidden
			response.body = `{"ok":false}`
			return response
		}
		response.header.Set("Access-Control-Allow-Origin", origin)
		response.header.Add("Vary", "Origin")
	}
	if request.Method == http.MethodOptions {
		response.status = http.StatusNoContent
		response.header.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		response.header.Set("Access-Control-Allow-Headers", "Content-Type")
		response.header.Set("Access-Control-Max-Age", "300")
		return response
	}
	if request.URL.Path == "/healthz" {
		response.header.Set("Content-Type", "application/json")
		response.body = `{"ok":true}`
		return response
	}
	switch request.URL.Path {
	case "/probe":
		if request.Method != http.MethodGet {
			response.status = http.StatusMethodNotAllowed
			return response
		}
		probeID := request.URL.Query().Get("probe_id")
		scanID := request.URL.Query().Get("scan_id")
		if !validID(probeID) || (scanID != "" && !validID(scanID)) {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		label := requestLabel(request)
		if !validLabel(label) {
			label = ""
		}
		if !sess.setMetadata(probeID, scanID, label, request.UserAgent()) || !sess.markProbe() {
			response.status = http.StatusConflict
			response.body = `{"ok":false}`
			return response
		}
		response.header.Set("Content-Type", "application/json")
		response.body = `{"ok":true}`
		return response
	case "/bufferbloat/download":
		if !s.config.Bufferbloat || request.Method != http.MethodGet {
			response.status = http.StatusNotFound
			return response
		}
		probeID := request.URL.Query().Get("probe_id")
		scanID := request.URL.Query().Get("scan_id")
		if !validID(probeID) || (scanID != "" && !validID(scanID)) || !sess.setMetadata(probeID, scanID, requestLabel(request), request.UserAgent()) || !sess.markBufferbloat() {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		response.header.Set("Content-Type", "application/octet-stream")
		response.header.Set("Content-Length", strconv.Itoa(len(s.downloadPayload)))
		response.payload = s.downloadPayload
		response.captureDownload = true
		return response
	case "/bufferbloat/upload":
		if !s.config.Bufferbloat || request.Method != http.MethodPost {
			response.status = http.StatusNotFound
			return response
		}
		probeID := request.URL.Query().Get("probe_id")
		scanID := request.URL.Query().Get("scan_id")
		if !validID(probeID) || (scanID != "" && !validID(scanID)) || !sess.setMetadata(probeID, scanID, requestLabel(request), request.UserAgent()) || !sess.markBufferbloat() {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		body, err := io.ReadAll(io.LimitReader(request.Body, int64(s.config.UploadBytes+1)))
		if err != nil || len(body) != s.config.UploadBytes {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		sess.captureUpload()
		response.status = http.StatusNoContent
		return response
	case "/report":
		if request.Method != http.MethodPost {
			response.status = http.StatusMethodNotAllowed
			return response
		}
		var report clientReport
		raw, err := io.ReadAll(io.LimitReader(request.Body, 4097))
		if err != nil || len(raw) > 4096 || json.Unmarshal(raw, &report) != nil || !validID(report.ProbeID) || (report.ScanID != "" && !validID(report.ScanID)) || !validClientRTTs(report.RTTMS) || !optionalDuration(report.DownloadMS) || !optionalDuration(report.UploadMS) {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		probeID, scanID := sess.metadata()
		if probeID != report.ProbeID || scanID != report.ScanID {
			response.status = http.StatusConflict
			response.body = `{"ok":false}`
			return response
		}
		if sess.isBufferbloat() && (report.DownloadMS <= 0 || report.UploadMS <= 0) {
			response.status = http.StatusBadRequest
			response.body = `{"ok":false}`
			return response
		}
		if !sess.setClientRTTs(report.RTTMS, report.DownloadMS, report.UploadMS) {
			response.status = http.StatusConflict
			response.body = `{"ok":false}`
			return response
		}
		response.status = http.StatusNoContent
		response.close = true
		return response
	default:
		response.status = http.StatusNotFound
		response.body = `{"ok":false}`
		return response
	}
}

func (s *Server) originAllowed(origin string) bool {
	for _, allowed := range s.config.AllowedOrigins {
		if origin == strings.TrimRight(allowed, "/") {
			return true
		}
	}
	return false
}

func validID(value string) bool {
	if len(value) < 8 || len(value) > 128 {
		return false
	}
	for _, char := range value {
		if (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || (char >= '0' && char <= '9') || char == '-' || char == '_' {
			continue
		}
		return false
	}
	return true
}

func validLabel(label string) bool {
	switch label {
	case "", "direct", "vpn", "socks5", "http_connect", "vps_local":
		return true
	default:
		return false
	}
}

func requestLabel(request *http.Request) string {
	label := request.URL.Query().Get("label")
	if !validLabel(label) {
		return ""
	}
	return label
}

func optionalDuration(value float64) bool {
	return !math.IsNaN(value) && !math.IsInf(value, 0) && value >= 0 && value <= 120000
}

func validClientRTTs(values []float64) bool {
	if len(values) < 1 || len(values) > 10 {
		return false
	}
	for _, value := range values {
		if math.IsNaN(value) || math.IsInf(value, 0) || value <= 0 || value > 120000 {
			return false
		}
	}
	return true
}

func connectionTuple(conn net.Conn) connprobe.Tuple {
	var tuple connprobe.Tuple
	if remote, ok := conn.RemoteAddr().(*net.TCPAddr); ok {
		tuple.ClientIP = remote.IP.String()
		tuple.ClientPort = uint16(remote.Port)
	}
	if local, ok := conn.LocalAddr().(*net.TCPAddr); ok {
		tuple.ServerIP = local.IP.String()
		tuple.ServerPort = uint16(local.Port)
	}
	return tuple
}
