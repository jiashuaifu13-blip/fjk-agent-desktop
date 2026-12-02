// Package ws 是一个极简 WebSocket 实现（RFC 6455）。
//
// 为什么不用 gorilla/websocket：中继要部署在 CentOS 7.6（已 EOL，仓库基本不可用），
// 服务器上拉依赖风险高。这里只用标准库：服务端用 http.Hijacker 升级，
// 客户端手写握手，帧编解码自己做。功能范围只需要「文本/二进制消息 + ping/pong + close」。
package ws

import (
	"bufio"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	OpText   byte = 0x1
	OpBinary byte = 0x2
	OpClose  byte = 0x8
	OpPing   byte = 0x9
	OpPong   byte = 0xA

	guid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	// 单条消息上限：聊天消息不会超过这个数，防止对端发大包打爆内存。
	MaxPayload = 8 << 20
)

// Conn 是一条已升级完成的 WebSocket 连接。
type Conn struct {
	conn   net.Conn
	br     *bufio.Reader
	client bool // 客户端发出的帧必须加掩码

	wmu    sync.Mutex
	closed atomic.Bool
}

// Close 关闭底层连接（幂等）。
func (c *Conn) Close() error {
	if c.closed.Swap(true) {
		return nil
	}
	return c.conn.Close()
}

// Closed 报告连接是否已关闭。
func (c *Conn) Closed() bool { return c.closed.Load() }

// SetReadDeadline 设置读超时。
func (c *Conn) SetReadDeadline(t time.Time) error { return c.conn.SetReadDeadline(t) }

// WriteMessage 写一条完整消息（自动处理掩码与分片首帧）。
func (c *Conn) WriteMessage(opcode byte, payload []byte) error {
	if len(payload) > MaxPayload {
		return fmt.Errorf("payload too large: %d", len(payload))
	}

	c.wmu.Lock()
	defer c.wmu.Unlock()

	var header []byte

	length := len(payload)
	maskBit := byte(0)
	if c.client {
		maskBit = 0x80
	}

	switch {
	case length < 126:
		header = []byte{0x80 | opcode, maskBit | byte(length)}
	case length < 65536:
		header = make([]byte, 4)
		header[0] = 0x80 | opcode
		header[1] = maskBit | 126
		binary.BigEndian.PutUint16(header[2:], uint16(length))
	default:
		header = make([]byte, 10)
		header[0] = 0x80 | opcode
		header[1] = maskBit | 127
		binary.BigEndian.PutUint64(header[2:], uint64(length))
	}

	if !c.client {
		_, err := c.conn.Write(append(header, payload...))
		return err
	}

	var mask [4]byte
	if _, err := rand.Read(mask[:]); err != nil {
		return err
	}

	header = append(header, mask[:]...)

	masked := make([]byte, length)
	for i := 0; i < length; i++ {
		masked[i] = payload[i] ^ mask[i%4]
	}

	_, err := c.conn.Write(append(header, masked...))
	return err
}

// ReadMessage 读一条完整消息，自动拼接分片、自动回 pong、自动处理 close。
func (c *Conn) ReadMessage() (byte, []byte, error) {
	var (
		firstOpcode byte
		payload     []byte
	)

	for {
		opcode, fin, data, err := c.readFrame()
		if err != nil {
			return 0, nil, err
		}

		switch opcode {
		case OpPing:
			_ = c.WriteMessage(OpPong, data)
			continue
		case OpPong:
			continue
		case OpClose:
			_ = c.WriteMessage(OpClose, nil)
			c.Close()
			return 0, nil, io.EOF
		}

		if firstOpcode == 0 {
			firstOpcode = opcode
		}

		payload = append(payload, data...)

		if len(payload) > MaxPayload {
			c.Close()
			return 0, nil, errors.New("payload too large")
		}

		if fin {
			return firstOpcode, payload, nil
		}
	}
}

func (c *Conn) readFrame() (opcode byte, fin bool, payload []byte, err error) {
	head := make([]byte, 2)
	if _, err = io.ReadFull(c.br, head); err != nil {
		return
	}

	fin = head[0]&0x80 != 0
	opcode = head[0] & 0x0F
	masked := head[1]&0x80 != 0

	length := uint64(head[1] & 0x7F)

	switch length {
	case 126:
		ext := make([]byte, 2)
		if _, err = io.ReadFull(c.br, ext); err != nil {
			return
		}
		length = uint64(binary.BigEndian.Uint16(ext))
	case 127:
		ext := make([]byte, 8)
		if _, err = io.ReadFull(c.br, ext); err != nil {
			return
		}
		length = binary.BigEndian.Uint64(ext)
	}

	if length > MaxPayload {
		err = errors.New("frame too large")
		return
	}

	var mask [4]byte
	if masked {
		if _, err = io.ReadFull(c.br, mask[:]); err != nil {
			return
		}
	}

	payload = make([]byte, length)
	if _, err = io.ReadFull(c.br, payload); err != nil {
		return
	}

	if masked {
		for i := range payload {
			payload[i] ^= mask[i%4]
		}
	}

	return
}

// Upgrade 把一条 HTTP 请求升级成 WebSocket（服务端）。
func Upgrade(w http.ResponseWriter, r *http.Request) (*Conn, error) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		return nil, errors.New("not a websocket upgrade")
	}

	if !headerContains(r.Header, "Connection", "upgrade") {
		return nil, errors.New("connection header missing upgrade")
	}

	key := r.Header.Get("Sec-WebSocket-Key")
	if key == "" {
		return nil, errors.New("missing Sec-WebSocket-Key")
	}

	hijacker, ok := w.(http.Hijacker)
	if !ok {
		return nil, errors.New("response writer does not support hijacking")
	}

	conn, brw, err := hijacker.Hijack()
	if err != nil {
		return nil, err
	}

	accept := computeAccept(key)

	response := "HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + accept + "\r\n\r\n"

	if _, err := conn.Write([]byte(response)); err != nil {
		conn.Close()
		return nil, err
	}

	return &Conn{conn: conn, br: brw.Reader, client: false}, nil
}

func headerContains(header http.Header, name, value string) bool {
	for _, item := range header.Values(name) {
		for _, part := range strings.Split(item, ",") {
			if strings.EqualFold(strings.TrimSpace(part), value) {
				return true
			}
		}
	}

	return false
}

func computeAccept(key string) string {
	sum := sha1.Sum([]byte(key + guid))
	return base64.StdEncoding.EncodeToString(sum[:])
}

// Dial 以客户端身份连接 WebSocket（支持 ws:// 与 wss://）。
func Dial(rawURL string, header http.Header, timeout time.Duration) (*Conn, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return nil, err
	}

	secure := parsed.Scheme == "wss"
	host := parsed.Hostname()
	port := parsed.Port()

	if port == "" {
		if secure {
			port = "443"
		} else {
			port = "80"
		}
	}

	address := net.JoinHostPort(host, port)

	var conn net.Conn
	if secure {
		conn, err = tls.DialWithDialer(&net.Dialer{Timeout: timeout}, "tcp", address, &tls.Config{
			ServerName: host,
		})
	} else {
		conn, err = net.DialTimeout("tcp", address, timeout)
	}

	if err != nil {
		return nil, err
	}

	keyBytes := make([]byte, 16)
	if _, err := rand.Read(keyBytes); err != nil {
		conn.Close()
		return nil, err
	}

	key := base64.StdEncoding.EncodeToString(keyBytes)

	path := parsed.RequestURI()
	if path == "" {
		path = "/"
	}

	var builder strings.Builder
	fmt.Fprintf(&builder, "GET %s HTTP/1.1\r\n", path)
	fmt.Fprintf(&builder, "Host: %s\r\n", parsed.Host)
	builder.WriteString("Upgrade: websocket\r\n")
	builder.WriteString("Connection: Upgrade\r\n")
	fmt.Fprintf(&builder, "Sec-WebSocket-Key: %s\r\n", key)
	builder.WriteString("Sec-WebSocket-Version: 13\r\n")

	for name, values := range header {
		for _, value := range values {
			fmt.Fprintf(&builder, "%s: %s\r\n", name, value)
		}
	}

	builder.WriteString("\r\n")

	if _, err := conn.Write([]byte(builder.String())); err != nil {
		conn.Close()
		return nil, err
	}

	br := bufio.NewReader(conn)

	status, responseHeader, err := readResponseHead(br)
	if err != nil {
		conn.Close()
		return nil, err
	}

	if status != 101 {
		conn.Close()
		return nil, fmt.Errorf("handshake failed: HTTP %d", status)
	}

	if !strings.EqualFold(responseHeader.Get("Sec-WebSocket-Accept"), computeAccept(key)) {
		conn.Close()
		return nil, errors.New("invalid Sec-WebSocket-Accept")
	}

	return &Conn{conn: conn, br: br, client: true}, nil
}

func readResponseHead(br *bufio.Reader) (int, http.Header, error) {
	line, err := br.ReadString('\n')
	if err != nil {
		return 0, nil, err
	}

	parts := strings.SplitN(strings.TrimSpace(line), " ", 3)
	if len(parts) < 2 {
		return 0, nil, errors.New("malformed status line")
	}

	var status int
	if _, err := fmt.Sscanf(parts[1], "%d", &status); err != nil {
		return 0, nil, err
	}

	header := http.Header{}

	for {
		line, err := br.ReadString('\n')
		if err != nil {
			return 0, nil, err
		}

		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}

		index := strings.Index(line, ":")
		if index <= 0 {
			continue
		}

		header.Add(strings.TrimSpace(line[:index]), strings.TrimSpace(line[index+1:]))
	}

	return status, header, nil
}
