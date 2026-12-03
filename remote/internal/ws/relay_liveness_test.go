package ws

import (
	"bufio"
	"errors"
	"net"
	"testing"
	"time"
)

// Pong frames are swallowed by ReadMessage. Verify that the reader wrapper
// nonetheless renews the deadline, then releases the connection after silence.
func TestRelayPongRenewsIdleDeadline(t *testing.T) {
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	server := &Conn{conn: a, br: bufio.NewReader(a)}
	client := &Conn{conn: b, br: bufio.NewReader(b), client: true}
	if err := server.EnableRelayLiveness(250*time.Millisecond, 100*time.Millisecond); err != nil {
		t.Fatal(err)
	}
	sent := make(chan error, 1)
	go func() {
		for i := 0; i < 6; i++ {
			time.Sleep(60 * time.Millisecond)
			if err := client.WriteMessage(OpPong, nil); err != nil {
				sent <- err
				return
			}
		}
		sent <- client.WriteMessage(OpText, []byte("still-alive"))
	}()
	op, data, err := server.ReadMessage()
	if err != nil || op != OpText || string(data) != "still-alive" {
		t.Fatalf("pong liveness failed: %d %q %v", op, data, err)
	}
	if err = <-sent; err != nil {
		t.Fatal(err)
	}
	_, _, err = server.ReadMessage()
	var ne net.Error
	if !errors.As(err, &ne) || !ne.Timeout() {
		t.Fatalf("expected read timeout, got %v", err)
	}
}
func TestRelayWriteDeadline(t *testing.T) {
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	c := &Conn{conn: a, br: bufio.NewReader(a)}
	if err := c.EnableRelayLiveness(time.Second, 80*time.Millisecond); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	err := c.WriteMessage(OpText, []byte("blocked"))
	var ne net.Error
	if !errors.As(err, &ne) || !ne.Timeout() || time.Since(start) > time.Second {
		t.Fatalf("expected bounded write, got %v", err)
	}
}
