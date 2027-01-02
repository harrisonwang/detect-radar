package h2probe

import (
	"math"
	"time"

	"detect-radar/internal/connprobe"
)

const SchemaVersion = 1

type TCPSnapshot struct {
	CapturedAt          time.Time `json:"captured_at"`
	RTTMicros           uint32    `json:"rtt_us"`
	RTTVarMicros        uint32    `json:"rttvar_us"`
	MinRTTMicros        uint32    `json:"min_rtt_us"`
	TotalRetrans        uint32    `json:"total_retrans"`
	CAState             uint8     `json:"ca_state"`
	PMTU                uint32    `json:"pmtu"`
	SendMSS             uint32    `json:"send_mss"`
	DeliveryRateBytesPS uint64    `json:"delivery_rate_bps"`
	BytesReceived       uint64    `json:"bytes_received"`
}

type PingObservation struct {
	Sequence   int        `json:"sequence"`
	SentAt     time.Time  `json:"sent_at"`
	AckedAt    *time.Time `json:"acked_at,omitempty"`
	RTTMicros  int64      `json:"rtt_us,omitempty"`
	Acked      bool       `json:"acked"`
	WriteError string     `json:"write_error,omitempty"`
}

type Observation struct {
	SchemaVersion     int               `json:"schema_version"`
	StartedAt         time.Time         `json:"started_at"`
	CompletedAt       time.Time         `json:"completed_at"`
	Tuple             connprobe.Tuple   `json:"tuple"`
	ProbeID           string            `json:"probe_id,omitempty"`
	ScanID            string            `json:"scan_id,omitempty"`
	Label             string            `json:"label,omitempty"`
	MeasurementMode   string            `json:"measurement_mode"`
	ALPN              string            `json:"alpn,omitempty"`
	TLSVersion        string            `json:"tls_version,omitempty"`
	TLSSessionResumed bool              `json:"tls_session_resumed"`
	UserAgent         string            `json:"user_agent,omitempty"`
	RequestCount      int               `json:"request_count"`
	ClientRTTMS       []float64         `json:"client_rtt_ms,omitempty"`
	ClientDownloadMS  float64           `json:"client_download_ms,omitempty"`
	ClientUploadMS    float64           `json:"client_upload_ms,omitempty"`
	TCPBefore         *TCPSnapshot      `json:"tcp_before,omitempty"`
	TCPAfter          *TCPSnapshot      `json:"tcp_after,omitempty"`
	TCPDownload       *TCPSnapshot      `json:"tcp_download,omitempty"`
	TCPUpload         *TCPSnapshot      `json:"tcp_upload,omitempty"`
	Pings             []PingObservation `json:"pings,omitempty"`
	IncompleteReason  string            `json:"incomplete_reason,omitempty"`
}

func (o Observation) ValidPings() int {
	count := 0
	for _, ping := range o.Pings {
		if ping.Acked && ping.RTTMicros > 0 {
			count++
		}
	}
	return count
}

func (o Observation) CleanMeasurement() bool {
	if o.ALPN != "h2" || o.ValidPings() < 3 || o.TCPBefore == nil || o.TCPAfter == nil {
		return false
	}
	if o.TCPAfter.TotalRetrans != o.TCPBefore.TotalRetrans {
		return false
	}
	return o.TCPBefore.CAState == 0 && o.TCPAfter.CAState == 0
}

func (o Observation) PingDurationsMS() []float64 {
	values := make([]float64, 0, len(o.Pings))
	for _, ping := range o.Pings {
		if ping.Acked && ping.RTTMicros > 0 {
			values = append(values, float64(ping.RTTMicros)/1000)
		}
	}
	return values
}

func PingSpreadMS(values []float64) (min, std, spread float64, ok bool) {
	if len(values) == 0 {
		return 0, 0, 0, false
	}
	min = values[0]
	max := values[0]
	var sum float64
	for _, value := range values {
		sum += value
		if value < min {
			min = value
		}
		if value > max {
			max = value
		}
	}
	mean := sum / float64(len(values))
	for _, value := range values {
		delta := value - mean
		std += delta * delta
	}
	std = math.Sqrt(std / float64(len(values)))
	return min, std, max - min, true
}
