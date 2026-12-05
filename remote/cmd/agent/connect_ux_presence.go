package main

import "fjk-remote/internal/ws"

// Keep this exact versioned wire message in sync with the relay helper.
const controlPresenceMessage = `{"ctl":"presence","v":1}`

func sendControlPresence(conn *ws.Conn) error {
	return conn.WriteMessage(ws.OpText, []byte(controlPresenceMessage))
}
