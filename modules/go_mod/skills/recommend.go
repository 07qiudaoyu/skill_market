package skills

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"go_mod/output"
)

type recommendations struct {
	Message string `json:"message"`
	Items   []struct {
		PublicID    string `json:"public_id"`
		Slug        string `json:"slug"`
		DisplayName string `json:"display_name"`
		Summary     string `json:"summary"`
		Reason      string `json:"reason"`
	} `json:"items"`
	Usage struct {
		Limit     int    `json:"limit"`
		Used      int    `json:"used"`
		Remaining int    `json:"remaining"`
		ResetDate string `json:"reset_date"`
	} `json:"usage"`
}

func recommend(ctx context.Context, question string) error {
	question = strings.TrimSpace(question)
	if question == "" || utf8.RuneCountInString(question) > 500 {
		return fmt.Errorf("请用 1 到 500 个字符描述任务")
	}
	body, err := json.Marshal(map[string]string{"question": question})
	if err != nil {
		return err
	}
	var result recommendations
	if err := postSkill(ctx, "recommend", "application/json", bytes.NewReader(body), int64(len(body)), &result); err != nil {
		return err
	}
	if result.Items == nil || result.Usage.ResetDate == "" {
		return fmt.Errorf("AI 推荐响应缺少结果或额度信息")
	}
	if output.Enabled() {
		return output.Data(result)
	}
	fmt.Println(result.Message)
	for i, item := range result.Items {
		fmt.Printf("\n%d. %s (%s)\n", i+1, item.DisplayName, item.Slug)
		if item.Summary != "" {
			fmt.Println("   " + item.Summary)
		}
		fmt.Println("   推荐理由：" + item.Reason)
	}
	fmt.Printf("\n本月剩余 %d/%d 次，%s 重置\n", result.Usage.Remaining, result.Usage.Limit, result.Usage.ResetDate)
	return nil
}
