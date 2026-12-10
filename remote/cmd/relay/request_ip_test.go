package main

import (
	"net/http"
	"testing"
)

// 默认不应采信 X-Real-IP：否则任意客户端都能伪造头绕过限流。
func TestRequestIPIgnoresHeaderByDefault(t *testing.T) {
	t.Setenv("FJK_RELAY_TRUST_PROXY", "")
	r := &http.Request{RemoteAddr: "10.0.0.9:5555", Header: http.Header{}}
	r.Header.Set("X-Real-IP", "1.2.3.4")
	if got := requestIP(r); got != "10.0.0.9" {
		t.Fatalf("默认应使用 RemoteAddr，实际 %q", got)
	}
}

// 显式开启后，采信代理注入的请求头。
func TestRequestIPTrustsConfiguredHeader(t *testing.T) {
	t.Setenv("FJK_RELAY_TRUST_PROXY", "X-Real-IP")
	r := &http.Request{RemoteAddr: "127.0.0.1:5555", Header: http.Header{}}
	r.Header.Set("X-Real-IP", "1.2.3.4")
	if got := requestIP(r); got != "1.2.3.4" {
		t.Fatalf("应采信 X-Real-IP，实际 %q", got)
	}
}

// 请求头不是合法 IP 时回退 RemoteAddr，避免污染限流表。
func TestRequestIPRejectsInvalidHeader(t *testing.T) {
	t.Setenv("FJK_RELAY_TRUST_PROXY", "X-Real-IP")
	r := &http.Request{RemoteAddr: "127.0.0.1:5555", Header: http.Header{}}
	r.Header.Set("X-Real-IP", "not-an-ip")
	if got := requestIP(r); got != "127.0.0.1" {
		t.Fatalf("非法头应回退 RemoteAddr，实际 %q", got)
	}
}

// 头存在但为空时同样回退。
func TestRequestIPEmptyHeader(t *testing.T) {
	t.Setenv("FJK_RELAY_TRUST_PROXY", "X-Real-IP")
	r := &http.Request{RemoteAddr: "127.0.0.1:5555", Header: http.Header{}}
	if got := requestIP(r); got != "127.0.0.1" {
		t.Fatalf("空头应回退 RemoteAddr，实际 %q", got)
	}
}
