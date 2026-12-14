package mail

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"detect-radar/internal/config"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

var testConfig = config.MailConfig{AccountID: strings.Repeat("a", 32), APIToken: "test-token", From: "noreply@detectradar.com", To: "feedback@detectradar.com"}

func testMessage(reply string) Message {
	return Message{From: testConfig.From, To: testConfig.To, Subject: "Test notice", Text: "Test content", ReplyTo: reply}
}

func TestCloudflareRequestAndOptionalReply(t *testing.T) {
	for _, reply := range []string{"", "visitor@example.com"} {
		t.Run(reply, func(t *testing.T) {
			s := NewClient(testConfig)
			s.http.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
				if r.Method != "POST" || r.URL.String() != "https://api.cloudflare.com/client/v4/accounts/"+testConfig.AccountID+"/email/sending/send" {
					t.Errorf("wrong request: %s %s", r.Method, r.URL)
				}
				if r.Header.Get("Authorization") != "Bearer test-token" || r.Header.Get("Content-Type") != "application/json" || r.ContentLength <= 0 {
					t.Error("missing API headers/content length")
				}
				var body map[string]string
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Fatal(err)
				}
				if body["from"] != testConfig.From || body["to"] != testConfig.To || body["reply_to"] != reply {
					t.Errorf("wrong addressing: %v", body)
				}
				if _, present := body["reply_to"]; present != (reply != "") {
					t.Error("empty reply_to must be omitted")
				}
				if body["text"] != "Test content" || body["subject"] != "Test notice" {
					t.Error("missing feedback details")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"success":true,"result":{"queued":["feedback@detectradar.com"]}}`))}, nil
			})
			if _, err := s.Send(context.Background(), testMessage(reply)); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestDeliveryClassification(t *testing.T) {
	for _, tc := range []struct {
		name       string
		status     int
		body       string
		networkErr bool
		retry      bool
		ok         bool
	}{
		{"delivered", 200, `{"success":true,"result":{"delivered":["feedback@detectradar.com"]}}`, false, false, true},
		{"queued", 200, `{"success":true,"result":{"queued":["feedback@detectradar.com"]}}`, false, false, true},
		{"bounced", 200, `{"success":true,"result":{"permanent_bounces":["feedback@detectradar.com"]}}`, false, false, false},
		{"suppressed", 200, `{"success":true,"result":{"suppressed_recipients":["feedback@detectradar.com"]}}`, false, false, false},
		{"wrong_recipient", 200, `{"success":true,"result":{"queued":["other@example.com"]}}`, false, false, false},
		{"false_success", 200, `{"success":false,"result":{"queued":["feedback@detectradar.com"]}}`, false, false, false},
		{"malformed", 200, `not json`, false, true, false},
		{"rate_limit", 429, ``, false, true, false},
		{"unavailable", 503, ``, false, true, false},
		{"invalid_token", 401, ``, false, false, false},
		{"network", 0, ``, true, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := NewClient(testConfig)
			s.http.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
				if tc.networkErr {
					return nil, errors.New("offline")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})
			retry, err := s.Send(context.Background(), testMessage(""))
			if retry != tc.retry || (err == nil) != tc.ok {
				t.Fatalf("got retry=%v err=%v", retry, err)
			}
		})
	}
}
