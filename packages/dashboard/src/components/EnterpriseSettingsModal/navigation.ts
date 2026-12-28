import {
  Bot,
  Brain,
  Cloud,
  Cpu,
  Database,
  Keyboard,
  ListTree,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCircle2,
  Waypoints,
} from "lucide-react";
import { type EnterpriseSettingsSection } from "../../enterprise/SettingsModalContext";

export interface NavEntry {
  id: EnterpriseSettingsSection;
  group: "settings" | "features" | "security";
  labelKey: string;
  fallback: string;
  keywords: string;
  icon: typeof Settings;
}

export const NAV_ENTRIES: NavEntry[] = [
  {
    id: "general",
    group: "settings",
    labelKey: "enterpriseShell.settings.sections.general",
    fallback: "通用",
    keywords: "语言 外观 浅色 深色 休眠 开机 后台 language theme appearance",
    icon: Settings,
  },
  {
    id: "account",
    group: "settings",
    labelKey: "enterpriseShell.settings.sections.account",
    fallback: "账号与额度",
    keywords: "账号 套餐 积分 点数 配额 用量 token account quota usage",
    icon: UserCircle2,
  },
  {
    id: "shortcuts",
    group: "settings",
    labelKey: "enterpriseShell.settings.sections.shortcuts",
    fallback: "快捷键",
    keywords: "快捷键 keyboard shortcut hotkey",
    icon: Keyboard,
  },
  {
    id: "personalization",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.personalization",
    fallback: "个性化",
    keywords: "个性化 风格 mbti 人设 技能 soul personalization style",
    icon: Sparkles,
  },
  {
    id: "memory",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.memory",
    fallback: "记忆与进化",
    keywords: "记忆 长期记忆 进化 memory recall",
    icon: Brain,
  },
  {
    id: "agents",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.agents",
    fallback: "智能体",
    keywords: "智能体 子智能体 工具 插件 acp agent subagent tools plugins",
    icon: Bot,
  },
  {
    id: "models",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.models",
    fallback: "模型",
    keywords: "模型 提供商 自定义模型 本地模型 model provider llm",
    icon: Cpu,
  },
  {
    id: "channels",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.channels",
    fallback: "远程通道",
    keywords:
      "远程通道 通道 助理 微信 企业微信 飞书 钉钉 slack discord channel",
    icon: Waypoints,
  },
  {
    id: "devices",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.devices",
    fallback: "云端 Tabby",
    keywords: "云端 Tabby bridge 节点 云主机 远程 cloud bridge host",
    icon: Cloud,
  },
  {
    id: "chat-stream",
    group: "features",
    labelKey: "enterpriseShell.settings.sections.chatStream",
    fallback: "对话流",
    keywords: "对话流 思考 折叠 工具展示 stream thinking collapse",
    icon: ListTree,
  },
  {
    id: "data",
    group: "security",
    labelKey: "enterpriseShell.settings.sections.data",
    fallback: "数据管理",
    keywords: "数据 工作空间 导出 同步 缓存 workspace export sync data",
    icon: Database,
  },
  {
    id: "security",
    group: "security",
    labelKey: "enterpriseShell.settings.sections.security",
    fallback: "安全中心",
    keywords: "安全 审批 权限 环境变量 通行密钥 passkey approval env security",
    icon: ShieldCheck,
  },
];

export const GROUP_LABELS: Record<
  NavEntry["group"],
  { key: string; fallback: string }
> = {
  settings: {
    key: "enterpriseShell.settings.groups.settings",
    fallback: "设置",
  },
  features: {
    key: "enterpriseShell.settings.groups.features",
    fallback: "功能",
  },
  security: {
    key: "enterpriseShell.settings.groups.security",
    fallback: "数据与安全",
  },
};
