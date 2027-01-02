package h2probe

import (
	"crypto/tls"
	"encoding/binary"
	"net"
	"sync"

	"golang.org/x/net/http2"
)

type pingFrameParser struct {
	prefaceRemaining int
	header           [9]byte
	headerBytes      int
	payloadRemaining int
	payloadBytes     int
	payload          [8]byte
	capturePing      bool
	onAck            func([8]byte)
}

func newPingFrameParser(onAck func([8]byte)) *pingFrameParser {
	return &pingFrameParser{prefaceRemaining: len(http2.ClientPreface), onAck: onAck}
}

func (p *pingFrameParser) Push(data []byte) {
	if p.prefaceRemaining > 0 {
		n := min(p.prefaceRemaining, len(data))
		p.prefaceRemaining -= n
		data = data[n:]
	}
	for len(data) > 0 {
		if p.payloadRemaining == 0 {
			n := copy(p.header[p.headerBytes:], data)
			p.headerBytes += n
			data = data[n:]
			if p.headerBytes < len(p.header) {
				continue
			}
			p.payloadRemaining = int(p.header[0])<<16 | int(p.header[1])<<8 | int(p.header[2])
			streamID := binary.BigEndian.Uint32(p.header[5:9]) & 0x7fffffff
			p.capturePing = p.header[3] == 0x6 && p.header[4]&0x1 != 0 && streamID == 0 && p.payloadRemaining == 8
			p.headerBytes = 0
			p.payloadBytes = 0
			if p.payloadRemaining == 0 {
				continue
			}
		}
		n := min(p.payloadRemaining, len(data))
		if p.capturePing {
			copy(p.payload[p.payloadBytes:], data[:n])
			p.payloadBytes += n
		}
		p.payloadRemaining -= n
		data = data[n:]
		if p.payloadRemaining == 0 && p.capturePing {
			p.onAck(p.payload)
			p.capturePing = false
		}
	}
}

type pingConn struct {
	net.Conn
	writeMu sync.Mutex
	parser  *pingFrameParser
	framer  *http2.Framer
}

func newPingConn(conn net.Conn, onAck func([8]byte)) *pingConn {
	wrapped := &pingConn{Conn: conn}
	wrapped.parser = newPingFrameParser(onAck)
	wrapped.framer = http2.NewFramer(conn, nil)
	return wrapped
}

func (c *pingConn) Read(data []byte) (int, error) {
	n, err := c.Conn.Read(data)
	if n > 0 {
		c.parser.Push(data[:n])
	}
	return n, err
}

func (c *pingConn) Write(data []byte) (int, error) {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.Conn.Write(data)
}

func (c *pingConn) WritePing(payload [8]byte) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.framer.WritePing(false, payload)
}

func (c *pingConn) WriteGoAway() error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.framer.WriteGoAway(1<<31-1, http2.ErrCodeNo, nil)
}

func (c *pingConn) ConnectionState() tls.ConnectionState {
	if conn, ok := c.Conn.(interface{ ConnectionState() tls.ConnectionState }); ok {
		return conn.ConnectionState()
	}
	return tls.ConnectionState{}
}
