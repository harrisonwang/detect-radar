//go:build !linux

package netprobe

func querySockDiag(_ TCPTuple) (TCPConnMeta, bool) {
	return TCPConnMeta{}, false
}
