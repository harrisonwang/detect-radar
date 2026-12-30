package journal

import (
	"detect-radar/internal/scoring"
	"detect-radar/internal/testutil"
	"strings"
	"testing"

	"detect-radar/internal/model"
)

func TestValidFeedbackCategory(t *testing.T) {
	valid := []string{
		FeedbackFalsePositive, FeedbackMissedDetection, FeedbackDataWrong, FeedbackOther,
	}
	for _, c := range valid {
		if !ValidFeedbackCategory(c) {
			t.Errorf("ValidFeedbackCategory(%q) = false, want true", c)
		}
	}
	invalid := []string{"", "spam", "FALSE_POSITIVE", "false-positive", "误报"}
	for _, c := range invalid {
		if ValidFeedbackCategory(c) {
			t.Errorf("ValidFeedbackCategory(%q) = true, want false", c)
		}
	}
}

func TestNormalizeFeedbackNote(t *testing.T) {
	// 去首尾空白 + 制表/换行归并为空格 + 剔除控制字符
	got, ok := NormalizeFeedbackNote("  我在家用宽带\t没开任何代理\n\x00  ")
	if !ok {
		t.Fatalf("normalize: ok = false, want true")
	}
	if got != "我在家用宽带 没开任何代理" {
		t.Errorf("normalize = %q, want %q", got, "我在家用宽带 没开任何代理")
	}

	// 空备注合法（可选字段）
	if got, ok := NormalizeFeedbackNote(""); !ok || got != "" {
		t.Errorf("normalize(\"\") = (%q,%v), want (\"\",true)", got, ok)
	}

	// 500 个中文码点：边界内合法
	at := strings.Repeat("字", feedbackNoteMaxRunes)
	if _, ok := NormalizeFeedbackNote(at); !ok {
		t.Errorf("normalize(500 runes): ok = false, want true (按码点计，中文一字算一个)")
	}

	// 501 个中文码点：超长判非法
	over := strings.Repeat("字", feedbackNoteMaxRunes+1)
	if _, ok := NormalizeFeedbackNote(over); ok {
		t.Errorf("normalize(501 runes): ok = true, want false")
	}
}

// TestFeedbackEvent_WithContext 校验扫描仍在内存时，反馈行附带评分现场（score/risk_level/fired）。
func TestFeedbackEvent_WithContext(t *testing.T) {
	j, store := newTestJournal(t)

	a := testutil.CleanAnalysis()
	a.Identity.Verdict = "datacenter_fail"
	a.Identity.IPType = "datacenter"
	g, diag := scoring.Grade(a, &model.IPIntel{IP: "45.32.1.1", Country: "US", IsHosting: true})
	resp := &model.ScanResponse{
		ScanID: "scan_fb_1", Grade: g, Diagnosis: diag, Analysis: a,
	}

	if err := j.ScanEvent("instance_fb_1", resp, "test-ua/1.0"); err != nil {
		t.Fatal(err)
	}
	if err := j.FeedbackEvent("scan_fb_1", FeedbackFalsePositive, "我是正常网络", "user@example.com", resp); err != nil {
		t.Fatal(err)
	}

	ev := readSingleEvent(t, store, "feedback")
	if ev["event"] != "feedback" || ev["scan_id"] != "scan_fb_1" {
		t.Fatalf("core fields wrong: %v", ev)
	}
	if ev["category"] != FeedbackFalsePositive {
		t.Errorf("category = %v, want %v", ev["category"], FeedbackFalsePositive)
	}
	if ev["note"] != "我是正常网络" {
		t.Errorf("note = %v, want 我是正常网络", ev["note"])
	}
	if ev["reply_email"] != "user@example.com" {
		t.Errorf("reply_email = %v", ev["reply_email"])
	}
	ctx, ok := ev["context"].(map[string]any)
	if !ok {
		t.Fatalf("context missing, want 评分现场: %v", ev["context"])
	}
	if ctx["grade"] != scoring.GradeB {
		t.Errorf("context.grade = %v, want %q", ctx["grade"], scoring.GradeB)
	}
	fired, ok := ctx["fired"].([]any)
	if !ok || len(fired) == 0 {
		t.Errorf("context.fired missing/empty, want 命中规则: %v", ctx["fired"])
	}
}

// TestFeedbackEvent_Expired 校验扫描已过期（resp=nil）时反馈照落，仅无 context，无 note 字段不出现。
func TestFeedbackEvent_Expired(t *testing.T) {
	j, store := newTestJournal(t)

	if err := j.FeedbackEvent("scan_fb_2", FeedbackMissedDetection, "", "", nil); err != nil {
		t.Fatal(err)
	}

	ev := readSingleEvent(t, store, "feedback")
	if ev["event"] != "feedback" || ev["scan_id"] != "scan_fb_2" {
		t.Fatalf("core fields wrong: %v", ev)
	}
	if ev["category"] != FeedbackMissedDetection {
		t.Errorf("category = %v, want %v", ev["category"], FeedbackMissedDetection)
	}
	if _, ok := ev["context"]; ok {
		t.Errorf("expired feedback should carry no context, got %v", ev["context"])
	}
	if _, ok := ev["note"]; ok {
		t.Errorf("empty note should be omitted, got %v", ev["note"])
	}
}
