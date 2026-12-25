import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Empty, Modal, Segmented, Select } from "antd";
import {
  Bot,
  Brain,
  Cloud,
  Cpu,
  Database,
  Info,
  Keyboard,
  ListTree,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCircle2,
  Waypoints,
  X,
} from "lucide-react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import {
  useEnterpriseSettingsModal,
  type EnterpriseSettingsSection,
} from "../../enterprise/SettingsModalContext";
import { useEnterprise } from "../../enterprise/EnterpriseContext";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { navAllowed, userCan } from "../../utils/permissions";
import { ownedSoloExperts } from "../../utils/sharedExpert";
import PageLoading from "../PageLoading";
import GeneralSettingsSection from "./GeneralSettingsSection";
import ChatStreamSettingsSection from "./ChatStreamSettingsSection";
import ShortcutsSettingsSection from "./ShortcutsSettingsSection";
import styles from "./index.module.less";
import ManagedChannels from "./ManagedChannels";

const AccountPage = lazy(() => import("../../pages/Enterprise/Account"));
const SyncCenterPage = lazy(() => import("../../pages/Enterprise/SyncCenter"));
const TokenUsagePage = lazy(() => import("../../pages/Control/TokenUsage"));
const ModelsPage = lazy(() => import("../../pages/Settings/Models"));
const BridgeSettingsPanel = lazy(
  () => import("../../pages/Settings/AdvancedSettings/BridgeSettings"),
);
const EnvironmentsPage = lazy(
  () => import("../../pages/Settings/Environments"),
);
const UpdateConfig = lazy(
  () => import("../../pages/Settings/AdvancedSettings/UpdateConfig"),
);
const CloudHostsPage = lazy(() => import("../../pages/Control/CloudHosts"));
const ACPPanel = lazy(() =>
  import("../../pages/Agent/ACP").then((m) => ({ default: m.ACPPanel })),
);
const ChannelsPanel = lazy(
  () => import("../../pages/Agent/Channels/ChannelsPanel"),
);
const MemoryPanel = lazy(() => import("../../pages/Agent/Memory/MemoryPanel"));
const MBTISelector = lazy(
  () => import("../../pages/Agent/Personalization/components/MBTISelector"),
);
const SkillsTabs = lazy(
  () => import("../../pages/Agent/Skills/components/SkillsTabs"),
);
const ToolsTabs = lazy(() => import("../../pages/Agent/Tools/ToolsTabs"));
const AgentPluginsPanel = lazy(
  () =>
    import("../../pages/Agent/Personalization/components/AgentPluginsPanel"),
);
const SubagentManager = lazy(
  () => import("../../pages/Experts/components/SubagentManager"),
);
const LocalSettingsPanels = lazy(() =>
  import("../../pages/Settings/LocalSettings").then((m) => ({
    default: ({ panel }: { panel: "workspace" | "approval" | "passkeys" }) => {
      if (panel === "approval") return <m.ApprovalPanel />;
      if (panel === "passkeys") return <m.PasskeysPanel />;
      return <m.WorkspacePanel />;
    },
  })),
);

interface NavEntry {
  id: EnterpriseSettingsSection;
  group: "settings" | "features" | "security";
  labelKey: string;
  fallback: string;
  keywords: string;
  icon: typeof Settings;
}

const NAV_ENTRIES: NavEntry[] = [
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

const GROUP_LABELS: Record<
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

export default function EnterpriseSettingsModal() {
  const { t } = useTranslation();
  const location = useLocation();
  const { open, section, subTab, setSection, closeSettings } =
    useEnterpriseSettingsModal();
  const { snapshot } = useEnterprise();
  const user = useCurrentUser();
  const { agents, activeAgentId } = useAgent();
  const [query, setQuery] = useState("");
  const [channelRevision, refreshChannels] = useState(0);
  const [selectedExpertId, setSelectedExpertId] = useState<string | null>(null);
  const [accountTab, setAccountTab] = useState<"account" | "usage">("account");
  const [personalTab, setPersonalTab] = useState<"mbti" | "skills">("mbti");
  const [agentTab, setAgentTab] = useState<
    "subagents" | "tools" | "plugins" | "acp"
  >("subagents");
  const [devicesTab, setDevicesTab] = useState<"bridge" | "cloud">("bridge");
  const [dataTab, setDataTab] = useState<"workspace" | "sync">("workspace");
  const [securityTab, setSecurityTab] = useState<
    "approval" | "env" | "passkeys"
  >("approval");
  const wasOpenRef = useRef(false);
  const lastPathRef = useRef(location.pathname);

  // Close the modal automatically if an embedded panel triggers route
  // navigation (e.g. WorkspacePanel's "管理专家" link to /experts).
  useEffect(() => {
    if (open && location.pathname !== lastPathRef.current) {
      closeSettings();
    }
    lastPathRef.current = location.pathname;
  }, [open, location.pathname, closeSettings]);

  const myExperts = useMemo(() => ownedSoloExperts(agents), [agents]);

  // Refresh target expert to the currently active chat expert whenever the
  // modal opens (e.g. clicking ChatTitleBar's Remote Channel button after
  // switching experts), and recover if a picked expert was deleted.
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;
    if (
      !justOpened &&
      selectedExpertId &&
      myExperts.some((a) => a.agent_id === selectedExpertId)
    ) {
      return;
    }
    const activeOwned = myExperts.find((a) => a.agent_id === activeAgentId);
    setSelectedExpertId(
      activeOwned?.agent_id ?? myExperts[0]?.agent_id ?? null,
    );
  }, [open, activeAgentId, myExperts, selectedExpertId]);

  useEffect(() => {
    if (!open || !subTab) return;
    if (subTab === "account" || subTab === "usage") setAccountTab(subTab);
    else if (subTab === "mbti" || subTab === "skills") setPersonalTab(subTab);
    else if (
      subTab === "subagents" ||
      subTab === "tools" ||
      subTab === "plugins" ||
      subTab === "acp"
    ) {
      setAgentTab(subTab);
    } else if (subTab === "bridge" || subTab === "cloud") {
      setDevicesTab(subTab);
    } else if (subTab === "workspace" || subTab === "sync") {
      setDataTab(subTab);
    } else if (
      subTab === "approval" ||
      subTab === "env" ||
      subTab === "passkeys"
    ) {
      setSecurityTab(subTab);
    }
  }, [open, subTab]);

  const targetExpert = useMemo(
    () => myExperts.find((a) => a.agent_id === selectedExpertId) ?? null,
    [myExperts, selectedExpertId],
  );
  const targetExpertId = targetExpert?.agent_id ?? null;

  const governed = snapshot?.policy?.schema === 2;
  const can = (key: string) => !governed || userCan(user, key);
  const canSubTab = (value: string) => {
    const key = (
      {
        usage: "token_usage",
        mbti: "mbti",
        skills: "skills",
        subagents: "subagents",
        tools: "tools",
        plugins: "agent_plugins",
        acp: "acp",
        bridge: "bridge",
        cloud: "cloud",
        env: "envs",
      } as Record<string, string>
    )[value];
    return !key || can(key);
  };
  const effectivePersonal = canSubTab(personalTab) ? personalTab : "skills";
  const effectiveAgent = canSubTab(agentTab)
    ? agentTab
    : ["subagents", "tools", "plugins", "acp"].find(canSubTab);
  const effectiveDevices = canSubTab(devicesTab) ? devicesTab : "cloud";
  const effectiveSecurity = canSubTab(securityTab) ? securityTab : "approval";
  const effectiveAccount = canSubTab(accountTab) ? accountTab : "account";
  const allowedEntries = useMemo(() => {
    return NAV_ENTRIES.filter((entry) => {
      if (governed && entry.id === "personalization")
        return userCan(user, "mbti") || userCan(user, "skills");
      if (governed && entry.id === "devices")
        return userCan(user, "bridge") || userCan(user, "cloud");
      if (governed && entry.id === "agents")
        return ["subagents", "tools", "agent_plugins", "acp"].some((k) =>
          userCan(user, k),
        );
      if (entry.id === "models") return navAllowed(user, "models");
      if (entry.id === "channels") return navAllowed(user, "channels");
      if (entry.id === "memory") return userCan(user, "memory");
      return true;
    });
  }, [user, governed]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allowedEntries;
    return allowedEntries.filter((entry) => {
      const label = t(entry.labelKey, entry.fallback).toLowerCase();
      return label.includes(q) || entry.keywords.toLowerCase().includes(q);
    });
  }, [allowedEntries, query, t]);

  const activeMeta = useMemo(() => {
    if (section === "about") {
      return {
        label: t("enterpriseShell.settings.sections.about", "关于与更新"),
      };
    }
    const found = NAV_ENTRIES.find((e) => e.id === section);
    return {
      label: found ? t(found.labelKey, found.fallback) : t("account.settings"),
    };
  }, [section, t]);

  const renderExpertBar = (title: string, hint: string) => (
    <div className={styles.expertBar}>
      <div className={styles.expertBarInfo}>
        <span className={styles.expertBarTitle}>{title}</span>
        <span className={styles.expertBarHint}>{hint}</span>
      </div>
      <Select
        style={{ width: 210 }}
        value={targetExpertId ?? undefined}
        placeholder={t("enterpriseShell.settings.selectExpert", "选择专家")}
        onChange={setSelectedExpertId}
        options={myExperts.map((a) => ({
          value: a.agent_id,
          label: a.name || a.agent_id,
        }))}
      />
    </div>
  );

  const renderBody = () => {
    if (
      governed &&
      section !== "about" &&
      !allowedEntries.some((e) => e.id === section)
    ) {
      return <Empty description={t("apiErrors.FORBIDDEN", "没有访问权限")} />;
    }
    switch (section) {
      case "general":
        return <GeneralSettingsSection />;
      case "shortcuts":
        return <ShortcutsSettingsSection />;
      case "chat-stream":
        return <ChatStreamSettingsSection />;
      case "account":
        return (
          <div className={styles.embeddedSurface}>
            <div className={styles.subTabsBar}>
              <Segmented
                value={effectiveAccount}
                onChange={(v) => setAccountTab(v as "account" | "usage")}
                options={[
                  {
                    value: "account",
                    label: t(
                      "enterprise.core.accountAndUsage",
                      "企业账户与设备",
                    ),
                  },
                  {
                    value: "usage",
                    label: t("nav.tokenUsage", "Token 用量"),
                  },
                ].filter((item) => canSubTab(item.value))}
              />
            </div>
            {effectiveAccount === "usage" ? (
              <TokenUsagePage embedded />
            ) : (
              <AccountPage embedded />
            )}
          </div>
        );
      case "personalization":
        return (
          <div className={styles.embeddedSurface}>
            {renderExpertBar(
              t("enterpriseShell.settings.targetExpert", "当前配置专家"),
              t(
                "enterpriseShell.settings.personalizationExpertHint",
                "个性化风格与技能配置将应用到所选专家",
              ),
            )}
            {!targetExpertId ? (
              <Empty description={t("chat.noAgentsTitle", "暂无可用专家")} />
            ) : (
              <>
                <div className={styles.subTabsBar}>
                  <Segmented
                    value={effectivePersonal}
                    onChange={(v) => setPersonalTab(v as "mbti" | "skills")}
                    options={[
                      {
                        value: "mbti",
                        label: t(
                          "enterpriseShell.settings.styleAndPersona",
                          "人格与风格",
                        ),
                      },
                      {
                        value: "skills",
                        label: t(
                          "enterpriseShell.settings.expertEnabledSkills",
                          "当前专家已启用技能",
                        ),
                      },
                    ].filter((item) => canSubTab(item.value))}
                  />
                </div>
                {effectivePersonal === "mbti" ? (
                  <MBTISelector
                    key={targetExpertId}
                    agentId={targetExpertId}
                    showHeader={false}
                    showTestAction
                  />
                ) : (
                  <SkillsTabs key={targetExpertId} agentId={targetExpertId} />
                )}
              </>
            )}
          </div>
        );
      case "memory":
        return (
          <div className={styles.embeddedSurface}>
            {renderExpertBar(
              t("enterpriseShell.settings.targetExpert", "当前配置专家"),
              t(
                "enterpriseShell.settings.memoryExpertHint",
                "查看并管理所选专家的长期记忆与记忆偏好",
              ),
            )}
            {!targetExpertId ? (
              <Empty description={t("chat.noAgentsTitle", "暂无可用专家")} />
            ) : (
              <MemoryPanel
                key={targetExpertId}
                agentId={targetExpertId}
                fill={false}
              />
            )}
          </div>
        );
      case "agents":
        return (
          <div className={styles.embeddedSurface}>
            {renderExpertBar(
              t("enterpriseShell.settings.targetExpert", "当前配置专家"),
              t(
                "enterpriseShell.settings.agentsExpertHint",
                "管理所选专家的子智能体、工具权限与插件能力",
              ),
            )}
            <div className={styles.subTabsBar}>
              <Segmented
                value={effectiveAgent}
                onChange={(v) =>
                  setAgentTab(v as "subagents" | "tools" | "plugins" | "acp")
                }
                options={[
                  {
                    value: "subagents",
                    label: t(
                      "enterpriseShell.settings.agentsTabs.subagents",
                      "子智能体",
                    ),
                  },
                  {
                    value: "tools",
                    label: t(
                      "enterpriseShell.settings.agentsTabs.tools",
                      "工具",
                    ),
                  },
                  {
                    value: "plugins",
                    label: t(
                      "enterpriseShell.settings.agentsTabs.plugins",
                      "插件",
                    ),
                  },
                  ...(navAllowed(user, "acp")
                    ? [
                        {
                          value: "acp",
                          label: t("nav.acp", "ACP"),
                        },
                      ]
                    : []),
                ].filter((item) => canSubTab(item.value))}
              />
            </div>
            {effectiveAgent === "acp" ? (
              <ACPPanel agentId={targetExpertId} />
            ) : !targetExpertId ? (
              <Empty
                description={t(
                  "subagents.pickAgent",
                  "请选择一个单角色专家进行配置",
                )}
              />
            ) : effectiveAgent === "tools" ? (
              <ToolsTabs key={targetExpertId} agentId={targetExpertId} />
            ) : effectiveAgent === "plugins" ? (
              <AgentPluginsPanel
                key={targetExpertId}
                agentId={targetExpertId}
              />
            ) : (
              <SubagentManager
                key={targetExpertId}
                agentId={targetExpertId}
                agentState={targetExpert?.state ?? "stopped"}
                fillHeight={false}
              />
            )}
          </div>
        );
      case "models":
        return (
          <div className={styles.embeddedSurface}>
            <ModelsPage />
          </div>
        );
      case "channels":
        return (
          <div className={styles.embeddedSurface}>
            {renderExpertBar(
              t(
                "enterpriseShell.settings.channelsExpertTitle",
                "绑定远程通道的专家",
              ),
              t(
                "enterpriseShell.settings.channelsExpertHint",
                "连接微信、飞书、钉钉、Slack 等消息通道，远程指挥所选专家执行任务",
              ),
            )}
            {!targetExpertId ? (
              <Empty description={t("chat.noAgentsTitle", "暂无可用专家")} />
            ) : (
              <>
                <ManagedChannels
                  agentId={targetExpertId}
                  onChange={() => refreshChannels((n) => n + 1)}
                />
                <ChannelsPanel
                  key={`${targetExpertId}:${channelRevision}`}
                  agentId={targetExpertId}
                />
              </>
            )}
          </div>
        );
      case "devices":
        return (
          <div className={styles.embeddedSurface}>
            <div className={styles.sectionHintBanner}>
              {t(
                "enterpriseShell.settings.devicesDockHint",
                "这里用于连接与管理云端 Tabby（Bridge 节点与云主机）；本地手机连接请前往左侧「应用·设备 → 设备」或在对话右侧扩展栏中打开。",
              )}
            </div>
            <div className={styles.subTabsBar}>
              <Segmented
                value={effectiveDevices}
                onChange={(v) => setDevicesTab(v as "bridge" | "cloud")}
                options={[
                  {
                    value: "bridge",
                    label: t("nav.bridge", "Bridge 节点"),
                  },
                  {
                    value: "cloud",
                    label: t(
                      "enterpriseShell.settings.devicesTabs.cloud",
                      "云主机",
                    ),
                  },
                ].filter((item) => canSubTab(item.value))}
              />
            </div>
            {effectiveDevices === "cloud" ? (
              <CloudHostsPage />
            ) : (
              <BridgeSettingsPanel asPage />
            )}
          </div>
        );
      case "data":
        return (
          <div className={styles.embeddedSurface}>
            <div className={styles.subTabsBar}>
              <Segmented
                value={dataTab}
                onChange={(v) => setDataTab(v as "workspace" | "sync")}
                options={[
                  {
                    value: "workspace",
                    label: t(
                      "localSettings.tabs.workspace",
                      "本地工作空间与导出",
                    ),
                  },
                  {
                    value: "sync",
                    label: t("enterprise.account.sync.title", "同步中心"),
                  },
                ]}
              />
            </div>
            {dataTab === "sync" ? (
              <SyncCenterPage />
            ) : (
              <LocalSettingsPanels panel="workspace" />
            )}
          </div>
        );
      case "security":
        return (
          <div className={styles.embeddedSurface}>
            <div className={styles.subTabsBar}>
              <Segmented
                value={effectiveSecurity}
                onChange={(v) =>
                  setSecurityTab(v as "approval" | "env" | "passkeys")
                }
                options={[
                  {
                    value: "approval",
                    label: t("localSettings.tabs.approval", "审批策略"),
                  },
                  {
                    value: "env",
                    label: t("nav.environments", "环境变量"),
                  },
                  {
                    value: "passkeys",
                    label: t("nav.passkeys", "通行密钥"),
                  },
                ].filter((item) => canSubTab(item.value))}
              />
            </div>
            {effectiveSecurity === "env" ? (
              <EnvironmentsPage />
            ) : effectiveSecurity === "passkeys" ? (
              <LocalSettingsPanels panel="passkeys" />
            ) : (
              <LocalSettingsPanels panel="approval" />
            )}
          </div>
        );
      case "about":
        return userCan(user, "update") ? (
          <div className={styles.embeddedSurface}>
            <UpdateConfig />
          </div>
        ) : (
          <div className={styles.sectionStack}>
            <div className={styles.card}>
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <div className={styles.settingTitle}>
                    {t(
                      "enterpriseShell.settings.aboutProductTitle",
                      "Tabby 企业桌面端",
                    )}
                  </div>
                  <div className={styles.settingDesc}>
                    {snapshot?.tenant?.name
                      ? t("enterpriseShell.settings.aboutTenantLine", {
                          tenant: snapshot.tenant.name,
                          defaultValue: `当前企业空间：${snapshot.tenant.name}`,
                        })
                      : t(
                          "enterpriseShell.settings.aboutManagedHint",
                          "当前客户端由企业统一托管，版本更新由桌面端更新通道或企业管理员发布。",
                        )}
                  </div>
                </div>
              </div>
              {snapshot?.tenant?.name ? (
                <>
                  <div className={styles.rowDivider} />
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <div className={styles.settingTitle}>
                        {t(
                          "enterpriseShell.settings.aboutUpdateTitle",
                          "版本更新",
                        )}
                      </div>
                      <div className={styles.settingDesc}>
                        {t(
                          "enterpriseShell.settings.aboutManagedHint",
                          "当前客户端由企业统一托管，版本更新由桌面端更新通道或企业管理员发布。",
                        )}
                      </div>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        );
      default:
        return <GeneralSettingsSection />;
    }
  };

  const groups: NavEntry["group"][] = ["settings", "features", "security"];

  return (
    <Modal
      open={open}
      onCancel={closeSettings}
      footer={null}
      closable={false}
      width="min(1040px, 92vw)"
      centered
      destroyOnClose={false}
      rootClassName={styles.modalWrap}
      maskClosable
    >
      <div className={styles.shell}>
        <aside className={styles.navCol}>
          <div className={styles.navTop}>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label={t("common.close", "关闭")}
              onClick={closeSettings}
            >
              <X size={16} strokeWidth={2} />
            </button>
            <div className={styles.searchWrap}>
              <Search size={14} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(
                  "enterpriseShell.settings.searchPlaceholder",
                  "搜索设置项",
                )}
                aria-label={t(
                  "enterpriseShell.settings.searchPlaceholder",
                  "搜索设置项",
                )}
              />
            </div>
          </div>

          <div className={styles.navScroll}>
            {filteredEntries.length === 0 ? (
              <div className={styles.emptyNavSearch}>
                {t("enterpriseShell.settings.noMatch", "没有匹配的设置项")}
              </div>
            ) : (
              groups.map((group) => {
                const items = filteredEntries.filter((e) => e.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} className={styles.navGroup}>
                    <div className={styles.navGroupTitle}>
                      {t(GROUP_LABELS[group].key, GROUP_LABELS[group].fallback)}
                    </div>
                    {items.map((entry) => {
                      const Icon = entry.icon;
                      const active = section === entry.id;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          className={cx(
                            styles.navItem,
                            active && styles.navItemActive,
                          )}
                          onClick={() => setSection(entry.id)}
                        >
                          <Icon size={15} strokeWidth={1.8} aria-hidden />
                          <span>{t(entry.labelKey, entry.fallback)}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>

          <div className={styles.navFooter}>
            <button
              type="button"
              className={cx(
                styles.navItem,
                section === "about" && styles.navItemActive,
              )}
              onClick={() => setSection("about")}
            >
              <Info size={15} strokeWidth={1.8} aria-hidden />
              <span>
                {t("enterpriseShell.settings.sections.about", "关于与更新")}
              </span>
            </button>
          </div>
        </aside>

        <section className={styles.contentCol}>
          <header className={styles.contentHeader}>
            <h2 className={styles.contentTitle}>{activeMeta.label}</h2>
          </header>
          <div className={styles.contentScroll}>
            <Suspense fallback={<PageLoading />}>{renderBody()}</Suspense>
          </div>
        </section>
      </div>
    </Modal>
  );
}
