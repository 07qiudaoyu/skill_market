package skills

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	constantquantity "go_mod/constant_quantity"
	"go_mod/security"
)

// 推荐会消耗额度，上传会创建待审版本。两者都不自动重试或跟随重定向。
func postSkill(ctx context.Context, path, contentType string, body io.Reader, size int64, result any) error {
	endpoint := strings.TrimRight(constantquantity.ServerURL(), "/") + "/api/v1/skills/" + path
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, body)
	if err != nil {
		return fmt.Errorf("服务地址无效，请检查 --server")
	}
	if err := security.JwtHeader(req); err != nil {
		return err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	req.ContentLength = size
	client := constantquantity.NewHTTPClient()
	client.Timeout = 2 * time.Minute
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("请求未完成，请先核对额度或待审记录再重试: %w", err)
	}
	defer res.Body.Close()
	decoder := json.NewDecoder(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		var problem struct{ Detail string }
		if decoder.Decode(&problem) == nil && problem.Detail != "" {
			return fmt.Errorf("HTTP %d: %s", res.StatusCode, problem.Detail)
		}
		return fmt.Errorf("请求失败: %s", res.Status)
	}
	if err := decoder.Decode(result); err != nil {
		return fmt.Errorf("无法解析服务响应: %w", err)
	}
	return nil
}
