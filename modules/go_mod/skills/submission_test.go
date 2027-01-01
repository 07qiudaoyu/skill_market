package skills

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testServer(t *testing.T, handler http.HandlerFunc) {
	t.Helper()
	t.Setenv("DR_ACCESS_TOKEN", "test-only")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer test-only" {
			t.Error("expected authenticated POST")
		}
		handler(w, r)
	}))
	t.Cleanup(server.Close)
	t.Setenv("SKILLCTL_SERVER", server.URL+"/")
}

func TestRecommendation(t *testing.T) {
	question := strings.Repeat("图", 500)
	testServer(t, func(w http.ResponseWriter, r *http.Request) {
		var msg struct{ Question string }
		if r.URL.Path != "/api/v1/skills/recommend" || r.Header.Get("Content-Type") != "application/json" ||
			json.NewDecoder(r.Body).Decode(&msg) != nil || msg.Question != question {
			t.Error("wrong AI request")
		}
		fmt.Fprint(w, `{"message":"没有匹配","items":[],"usage":{"remaining":4,"limit":5,"used":1,"reset_date":"2027-02-01"}}`)
	})
	if err := recommend(t.Context(), " "+question+" "); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{"  ", question + "a"} {
		if recommend(t.Context(), invalid) == nil {
			t.Error("expected invalid question")
		}
	}
}

func TestRecommendationQuota(t *testing.T) {
	testServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(429)
		fmt.Fprint(w, `{"detail":"本月额度已用完"}`)
	})
	if err := recommend(t.Context(), "整理笔记"); err == nil || !strings.Contains(err.Error(), "本月额度已用完") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestUploadZIP(t *testing.T) {
	path := filepath.Join(t.TempDir(), "一个 技能.ZIP")
	content := "PK\x03\x04\x00test"
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
	testServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/skills/upload_zip" || r.ContentLength <= 0 {
			t.Error("wrong upload request")
		}
		file, _, err := r.FormFile("upload_zip")
		if err != nil {
			t.Error(err)
			return
		}
		defer file.Close()
		data, err := io.ReadAll(file)
		if err != nil || string(data) != content {
			t.Error("ZIP changed during upload")
		}
		fmt.Fprint(w, `{"message":"文件上传成功","file_name":"demo.zip","storage_key":"internal"}`)
	})
	result, err := upload(t.Context(), path)
	if err != nil || result.FileName != "demo.zip" || result.Status != "pending_review" {
		t.Fatalf("%v %v", result, err)
	}
}

func TestUploadGitHub(t *testing.T) {
	repo := "https://github.com/team/repo/tree/main/skills/my%20skill"
	testServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/skills/GitHub_post" || r.URL.Query().Get("url1") != repo {
			t.Error("wrong import URL")
		}
		fmt.Fprint(w, `{"message":"ok","limit":"30"}`)
	})
	result, err := upload(t.Context(), repo+"?a=1#readme")
	if err != nil || result.Source != "github" || result.Status != "pending_review" {
		t.Fatalf("%v %v", result, err)
	}
}

func TestRejectInvalidUpload(t *testing.T) {
	testServer(t, func(w http.ResponseWriter, r *http.Request) { t.Error("invalid input reached server") })
	path := filepath.Join(t.TempDir(), "large.zip")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(path, (50<<20)+1); err != nil {
		t.Fatal(err)
	}
	for _, input := range []string{path, "SKILL.md", "https://github.com/a/b/blob/main/SKILL.md", "https://other.example/a/b"} {
		if _, err := upload(t.Context(), input); err == nil {
			t.Errorf("accepted %s", input)
		}
	}
}

func TestUploadConflict(t *testing.T) {
	testServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(409)
		fmt.Fprint(w, `{"detail":"版本冲突"}`)
	})
	_, err := upload(t.Context(), "https://github.com/a/b")
	if err == nil || !strings.Contains(err.Error(), "版本冲突") {
		t.Fatalf("unexpected error: %v", err)
	}
}
