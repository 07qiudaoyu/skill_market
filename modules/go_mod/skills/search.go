package skills

import (
	"fmt"

	"go_mod/output"

	"github.com/spf13/cobra"
)

var SearchCmd = &cobra.Command{
	Use:     "search <关键词或任务>",
	Short:   "核心词放在最前，空格分隔关键词，或用 --ai 按任务推荐技能",
	Example: "  skillctl skill search \"CLI 开发\" --json\n  skillctl skill search --ai \"从 PDF 提取表格\" --json",
	Args:    cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		ai, _ := cmd.Flags().GetBool("ai")
		if ai {
			for _, flag := range []string{"category", "sort", "page", "limit"} {
				if cmd.Flags().Changed(flag) {
					return fmt.Errorf("--ai 不支持 --%s，请移除该参数", flag)
				}
			}
			return recommend(cmd.Context(), args[0])
		}

		category, _ := cmd.Flags().GetString("category")
		sortBy, _ := cmd.Flags().GetString("sort")
		page, _ := cmd.Flags().GetInt("page")
		limit, _ := cmd.Flags().GetInt("limit")

		if err := checkPagination(page, limit); err != nil {
			return err
		}
		if sortBy != "relevance" && !validSorts[sortBy] {
			return fmt.Errorf("--sort 只能是 relevance / newest / downloads / rating（收到 %q）", sortBy)
		}
		resp, err := SearchSkills(args[0], category, sortBy, page, limit)
		if err != nil {
			return err
		}
		if output.Enabled() {
			return output.Data(resp)
		}
		printMarketList(resp)
		return nil
	},
}

func init() {
	SearchCmd.Flags().Bool("ai", false, "按任务获取 AI 推荐和理由（需登录，消耗月度额度）")
	SearchCmd.Flags().String("category", "", "按分类过滤，填分类 slug（用 skillctl skill categories 查看）")
	SearchCmd.Flags().String("sort", "relevance", "排序方式 relevance（相关性）/newest/downloads/rating")
	SearchCmd.Flags().Int("page", 1, "页码")
	SearchCmd.Flags().Int("limit", 10, "每页数量")
}
