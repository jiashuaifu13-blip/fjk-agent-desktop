package ws

import (
	"bufio"
	"io"
	"net"
	"time"
)

// EnableRelayLiveness installs per-write deadlines and a sliding read deadline.
// Call exactly once, immediately after Upgrade, BEFORE publishing the Conn to
// any other goroutine. The original buffered reader is preserved (including
// any bytes already read during the HTTP upgrade). Ping/pong traffic counts as
// read activity even when ReadMessage consumes it internally.
func (c *Conn) EnableRelayLiveness(readIdle, writeTimeout time.Duration) error {
	raw := c.conn
	if err := raw.SetReadDeadline(time.Now().Add(readIdle)); err != nil {
		return err
	}
	c.br = bufio.NewReader(&idleReader{Reader: c.br, raw: raw, idle: readIdle})
	c.conn = &boundedWriter{Conn: raw, timeout: writeTimeout}
	return nil
}

type idleReader struct {
	io.Reader
	raw  net.Conn
	idle time.Duration
}

func (r *idleReader) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	if n > 0 {
		if deadlineErr := r.raw.SetReadDeadline(time.Now().Add(r.idle)); err == nil && deadlineErr != nil {
			err = deadlineErr
		}
	}
	return n, err
}

type boundedWriter struct {
	net.Conn
	timeout time.Duration
}

// Existing Conn.WriteMessage serializes writes with wmu. No other goroutine
// should directly write to the wrapped connection.
func (w *boundedWriter) Write(p []byte) (int, error) {
	if err := w.Conn.SetWriteDeadline(time.Now().Add(w.timeout)); err != nil {
		return 0, err
	}
	defer w.Conn.SetWriteDeadline(time.Time{})
	return w.Conn.Write(p)
}
