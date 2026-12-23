import { act, fireEvent, screen } from "@testing-library/react";

// Exercise the same group, page and in-page controls as the desktop user.
const paths: Record<string, string[]> = {
  总览: ["工作台", "总览"],
  执行队列: ["工作台", "执行中心"],
  运行历史: ["工作台", "执行中心", "运行历史"],
  异常与告警: ["工作台", "异常与告警"],
  项目: ["账号与养号", "项目管理"],
  人设规划: ["账号与养号", "项目管理", "人设规划"],
  账号与设备: ["账号与养号", "账号管理"],
  账号档案: ["账号与养号", "账号管理", "档案与转交"],
  新号资料: ["账号与养号", "账号管理", "新号资料"],
  老号接管: ["账号与养号", "账号管理", "老号接管"],
  日常运营: ["账号与养号", "养号计划"],
  冷启动方案: ["账号与养号", "养号计划", "冷启动方案"],
  业务资料: ["账号与养号", "项目管理", "业务资料"],
  内容计划: ["内容与发布", "内容计划"],
  素材库: ["内容与发布", "素材库"],
  内容母版: ["内容与发布", "内容母版"],
  排期日历: ["内容与发布", "内容计划", "排期日历"],
  发布管理: ["内容与发布", "发布管理"],
  批量发布: ["内容与发布", "发布管理", "批量发布"],
  评论审核: ["内容与发布", "评论互动", "主动评论"],
  笔记维护: ["内容与发布", "评论互动"],
  复盘报表: ["复盘", "养号复盘"],
  内容表现: ["复盘", "内容表现"],
  自动化与风控: ["设置", "自动化与风控"],
  授权台账: ["设置", "授权台账"],
  能力与配额: ["设置", "能力与配额"],
};

export async function openXhsTab(name: string): Promise<void> {
  const path = paths[name];
  if (!path) throw new Error(`Unknown workbench tab ${name}`);
  for (const step of path) {
    const control = await screen.findByRole("button", { name: step });
    await act(async () => {
      fireEvent.click(control);
    });
  }
}
