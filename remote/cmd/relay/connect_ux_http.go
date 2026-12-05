package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

// A supplied but malformed Authorization header must never trigger URL fallback.
func requestBearer(r *http.Request) (token string, present bool) {
	values := r.Header.Values("Authorization")
	if len(values) == 0 {
		return "", false
	}
	if len(values) != 1 {
		return "", true
	}
	parts := strings.Fields(values[0])
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || strings.Contains(parts[1], ",") {
		return "", true
	}
	return parts[1], true
}

// Temporary compatibility: remove the query branch after client migration.
func clientRequestToken(r *http.Request) string {
	if token, present := requestBearer(r); present {
		return token
	}
	values := r.URL.Query()["token"]
	if len(values) != 1 {
		return ""
	}
	return values[0]
}

type pairCodeReply struct {
	Code      string `json:"code"`
	ExpiresAt int64  `json:"expiresAt"`
}

func currentPairCode(secret string, now time.Time) pairCodeReply {
	window := int64(pairWindow / time.Second)
	// /remote/pair accepts current AND previous windows. A code issued
	// in window N remains accepted until the start of window N+2.
	return pairCodeReply{
		Code:      pairCode(secret, now),
		ExpiresAt: (now.Unix()/window + 2) * window,
	}
}

func agentPairCodeHandler(cfg *Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Pragma", "no-cache")
		key, present := requestBearer(r)
		if !present || key == "" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		// Normalize the bearer scheme for the existing case-sensitive
		// agentAuthorized helper. Never allow its query-string fallback here.
		auth := r.Clone(r.Context())
		auth.Header.Set("Authorization", "Bearer "+key)
		if !agentAuthorized(cfg, auth) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(currentPairCode(cfg.Secret, time.Now()))
	}
}
