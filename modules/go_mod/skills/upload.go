package skills

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"go_mod/output"

	"github.com/spf13/cobra"
)

var UploadCmd = &cobra.Command{
	Use:     "upload <ZIP路径或GitHub链接>",
	Short:   "提交单个技能审核（需登录）",
	Long:    "上传本地 ZIP 或导入 GitHub 仓库中的一个技能。多技能仓库请指定含 SKILL.md 的 tree 目录。审核通过后包内文件将公开。",
	Example: "  skillctl skill upload ./demo.zip\n  skillctl skill upload https://github.com/owner/repo/tree/main/skills/demo --json",
	Args:    cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		result, err := upload(cmd.Context(), args[0])
		if err != nil {
			return err
		}
		if output.Enabled() {
			return output.Data(result)
		}
		fmt.Println("已提交审核，通过后才会公开。", result.FileName)
		return nil
	},
}

type submission struct {
	Source   string `json:"source"`
	Status   string `json:"status"`
	FileName string `json:"file_name,omitempty"`
}

func upload(ctx context.Context, source string) (*submission, error) {
	if strings.Contains(source, "://") {
		u, err := url.Parse(source)
		if err != nil || u.Scheme != "https" || u.Host != "github.com" || u.User != nil {
			return nil, fmt.Errorf("请使用 https://github.com/ 开头的仓库或技能目录链接")
		}
		parts := strings.Split(strings.Trim(u.Path, "/"), "/")
		if len(parts) < 2 || parts[0] == "" || parts[1] == "" || (len(parts) > 2 && (parts[2] != "tree" || len(parts) < 4 || parts[3] == "")) {
			return nil, fmt.Errorf("请使用仓库根链接，或打开包含 SKILL.md 的目录并复制 tree 链接")
		}
		u.RawQuery, u.Fragment, u.ForceQuery = "", "", false
		var reply struct{ Message string }
		if err := postSkill(ctx, "GitHub_post?url1="+url.QueryEscape(u.String()), "", nil, 0, &reply); err != nil {
			return nil, err
		}
		if reply.Message != "ok" {
			return nil, fmt.Errorf("未收到 GitHub 导入确认，请检查待审记录")
		}
		return &submission{Source: "github", Status: "pending_review"}, nil
	}
	if !strings.EqualFold(filepath.Ext(source), ".zip") {
		return nil, fmt.Errorf("请选择 .zip 文件或 GitHub 链接")
	}
	info, err := os.Stat(source)
	if err != nil {
		return nil, fmt.Errorf("读取 ZIP 失败: %w", err)
	}
	if !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > 50<<20 {
		return nil, fmt.Errorf("请使用非空且不超过 50 MiB 的 ZIP 文件")
	}
	file, err := os.Open(source)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	// 仅缓冲表单头尾，文件直接从磁盘发送。
	var form bytes.Buffer
	writer := multipart.NewWriter(&form)
	if _, err := writer.CreateFormFile("upload_zip", "skill.zip"); err != nil {
		return nil, err
	}
	split := form.Len()
	if err := writer.Close(); err != nil {
		return nil, err
	}
	body := io.MultiReader(bytes.NewReader(form.Bytes()[:split]), io.LimitReader(file, info.Size()), bytes.NewReader(form.Bytes()[split:]))
	var reply struct {
		FileName string `json:"file_name"`
	}
	if err := postSkill(ctx, "upload_zip", writer.FormDataContentType(), body, info.Size()+int64(form.Len()), &reply); err != nil {
		return nil, err
	}
	if reply.FileName == "" {
		return nil, fmt.Errorf("未收到 ZIP 上传确认，请检查待审记录")
	}
	return &submission{Source: "zip", Status: "pending_review", FileName: reply.FileName}, nil
}
