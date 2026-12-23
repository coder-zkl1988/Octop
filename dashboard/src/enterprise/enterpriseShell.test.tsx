import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEnterpriseShellNavItems } from "../layouts/sidebarNav";
import {
  settingsSectionForLegacyPath,
  settingsSubTabForLegacyPath,
} from "./SettingsModalContext";
import {
  isEnterpriseAppsDevicesHubPath,
  isEnterpriseCapabilityHubPath,
  isEnterpriseDesktopShell,
} from "../utils/enterpriseShell";
import EnterpriseAppsDevicesHubBar from "../components/EnterpriseAppsDevicesHubBar";
import ChatDockLauncherContent from "../pages/Chat/components/ChatDockLauncherContent";
import WelcomeScreen from "../pages/Chat/components/WelcomeScreen";
import { useChatDockPanel } from "../pages/Chat/hooks/useChatDockPanel";
import { EnterpriseCronView } from "../pages/Control/CronJobs/components/EnterpriseCronView";
import EnterpriseLibraryView from "../pages/KnowledgeBases/EnterpriseLibraryView";
import { knowledgeBasesApi } from "../api/modules/knowledgeBases";
import type { OctopUser } from "../api/modules/auth";
import type { CronJobSpecOutput } from "../api/types";

vi.mock("../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    id: 1,
    username: "admin",
    role: "admin",
    permissions: ["*"],
  }),
}));

const adminUser = {
  id: 1,
  username: "admin",
  role: "admin",
  permissions: ["*"],
} as OctopUser;

describe("enterpriseShell helpers", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("gates the enterprise shell strictly on VITE_ENTERPRISE_MODE=1", () => {
    vi.stubEnv("VITE_ENTERPRISE_MODE", "0");
    expect(isEnterpriseDesktopShell()).toBe(false);
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    expect(isEnterpriseDesktopShell()).toBe(true);
  });

  it("builds the 5-item enterprise primary nav and respects permissions", () => {
    const items = buildEnterpriseShellNavItems(adminUser);
    expect(items.map((item) => item.key)).toEqual([
      "new-task",
      "tasks",
      "knowledge-bases",
      "capability-hub",
      "apps",
    ]);
    expect(items.find((item) => item.key === "apps")?.labelKey).toBe(
      "enterpriseShell.nav.appsAndDevices",
    );

    const limitedUser = {
      ...adminUser,
      role: "user" as const,
      permissions: ["connector_enabled"],
    };
    const limited = buildEnterpriseShellNavItems(limitedUser);
    expect(limited.map((i) => [i.key, i.path])).toEqual([
      ["new-task", "/chat"],
      ["capability-hub", "/connectors"],
      ["apps", "/apps"],
    ]);
  });

  it("identifies capability hub paths across experts, skills, and connectors", () => {
    expect(isEnterpriseCapabilityHubPath("/experts")).toBe(true);
    expect(isEnterpriseCapabilityHubPath("/skill-packages")).toBe(true);
    expect(isEnterpriseCapabilityHubPath("/connectors")).toBe(true);
    expect(isEnterpriseCapabilityHubPath("/tasks")).toBe(false);
  });

  it("identifies Apps · Devices hub paths and renders the top hub bar", async () => {
    expect(isEnterpriseAppsDevicesHubPath("/apps")).toBe(true);
    expect(isEnterpriseAppsDevicesHubPath("/phone")).toBe(true);
    expect(isEnterpriseAppsDevicesHubPath("/phone/app")).toBe(true);
    expect(isEnterpriseAppsDevicesHubPath("/phone/adb")).toBe(true);
    expect(isEnterpriseAppsDevicesHubPath("/apps/xhs-ops")).toBe(false);
    expect(isEnterpriseAppsDevicesHubPath("/tasks")).toBe(false);

    render(
      <MemoryRouter initialEntries={["/apps"]}>
        <EnterpriseAppsDevicesHubBar />
      </MemoryRouter>,
    );

    const appsTab = screen.getByRole("tab", { name: /应用|apps/i });
    const devicesTab = screen.getByRole("tab", { name: /设备|devices/i });
    expect(appsTab).toHaveAttribute("aria-selected", "true");
    expect(devicesTab).toHaveAttribute("aria-selected", "false");
  });

  it("maps legacy settings paths onto unified settings modal sections", () => {
    expect(settingsSectionForLegacyPath("/local-settings")).toBe("general");
    expect(
      settingsSectionForLegacyPath("/local-settings", "?tab=approval"),
    ).toBe("security");
    expect(
      settingsSectionForLegacyPath("/local-settings", "?tab=workspace"),
    ).toBe("data");
    expect(settingsSectionForLegacyPath("/admin/models")).toBe("models");
    expect(settingsSectionForLegacyPath("/personalization/channels")).toBe(
      "channels",
    );
    expect(settingsSectionForLegacyPath("/personalization/memory")).toBe(
      "memory",
    );
    expect(settingsSectionForLegacyPath("/account")).toBe("account");
    expect(settingsSectionForLegacyPath("/bridge")).toBe("devices");

    expect(settingsSubTabForLegacyPath("/token-usage")).toBe("usage");
    expect(settingsSubTabForLegacyPath("/sync")).toBe("sync");
    expect(settingsSubTabForLegacyPath("/acp")).toBe("acp");
    expect(
      settingsSubTabForLegacyPath("/local-settings", "?tab=passkeys"),
    ).toBe("passkeys");
  });

  it("renders right-dock launcher actions including browser, phone, and desktop", async () => {
    const onOpenBrowser = vi.fn();
    const onOpenPhone = vi.fn();
    const onOpenDesktop = vi.fn();
    const onOpenTerminal = vi.fn();

    render(
      <ChatDockLauncherContent
        addTab={{
          onOpenBrowser,
          onOpenPhone,
          onOpenDesktop,
          onOpenTerminal,
        }}
      />,
    );

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: /打开浏览器|openBrowser/i }),
    );
    await user.click(
      screen.getByRole("button", { name: /连接手机|openPhone/i }),
    );
    await user.click(
      screen.getByRole("button", { name: /远程桌面|openDesktop/i }),
    );
    await user.click(
      screen.getByRole("button", { name: /打开终端|openTerminal/i }),
    );

    expect(onOpenBrowser).toHaveBeenCalledTimes(1);
    expect(onOpenPhone).toHaveBeenCalledTimes(1);
    expect(onOpenDesktop).toHaveBeenCalledTimes(1);
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
  });

  it("renders EnterpriseCronView empty state templates and invokes template creation", async () => {
    const onCreateBlank = vi.fn();
    const onCreateFromTemplate = vi.fn();

    render(
      <EnterpriseCronView
        jobs={[]}
        visibleJobs={[]}
        loading={false}
        statusFilter="all"
        onStatusFilterChange={() => {}}
        query=""
        onQueryChange={() => {}}
        scope="all"
        onScopeChange={() => {}}
        allScopeValue="all"
        expertOptions={[{ value: "a1", label: "Tabby" }]}
        expertNameOf={() => "Tabby"}
        onCreateBlank={onCreateBlank}
        onCreateFromTemplate={onCreateFromTemplate}
        onToggleEnabled={() => {}}
        onExecuteNow={() => {}}
        onEdit={() => {}}
        onDetail={() => {}}
        onDelete={() => {}}
      />,
    );

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: /每日 AI 新闻推送|aiNews/i }),
    );
    expect(onCreateFromTemplate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: /新建|newBtn/i }));
    expect(onCreateBlank).toHaveBeenCalledTimes(1);
  });

  it("preserves host-scoped dock tabs across expert switches in enterprise mode", () => {
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    const { result, rerender } = renderHook(
      ({ agentId }: { agentId: string }) => useChatDockPanel(false, agentId),
      { initialProps: { agentId: "agent-a" } },
    );

    act(() => {
      result.current.openWorkspaceTab();
      result.current.openPhoneTab();
      result.current.openBrowserTab();
    });
    expect(result.current.openTabs.map((t) => t.kind)).toEqual([
      "workspace",
      "phone",
      "browser",
    ]);

    rerender({ agentId: "agent-b" });

    expect(result.current.dockOpen).toBe(true);
    expect(result.current.openTabs.map((t) => t.kind)).toEqual([
      "phone",
      "browser",
    ]);
    expect(result.current.activeTabId).toBe("browser");
  });

  it("shows the expert name without a mention and switches experts", async () => {
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    const onSelectExpert = vi.fn();
    render(
      <WelcomeScreen
        agentName="研究员"
        activeAgentId="exp-1"
        experts={[
          { agent_id: "exp-1", name: "研究员" },
          { agent_id: "exp-2", name: "写作助手" },
        ]}
        onSelectExpert={onSelectExpert}
        onBrowseExperts={vi.fn()}
        quickCards={[]}
        onPromptClick={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: /切换对话专家|switchExpert/i,
    });
    expect(trigger).toHaveTextContent(/^研究员$/);
    const user = userEvent.setup();
    await user.click(trigger);
    await user.click(await screen.findByText("写作助手"));
    expect(onSelectExpert).toHaveBeenCalledWith("exp-2");
  });

  it("places owner-created shared knowledge bases under Team spaces", async () => {
    const listSpy = vi.spyOn(knowledgeBasesApi, "list").mockResolvedValue([
      {
        id: "kb-private",
        name: "个人笔记",
        description: "",
        owner_user_id: 1,
        shared: false,
        doc_count: 0,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "kb-team-mine",
        name: "团队产品库",
        description: "",
        owner_user_id: 1,
        shared: true,
        doc_count: 0,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    const listDocsSpy = vi
      .spyOn(knowledgeBasesApi, "listDocuments")
      .mockResolvedValue([]);

    try {
      render(
        <MemoryRouter>
          <EnterpriseLibraryView onSwitchToClassic={vi.fn()} />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByText("团队产品库")).toBeInTheDocument();
      });

      const mineHeading = screen.getByRole("button", {
        name: /^(我的资料|myMaterials|My library)$/i,
      });
      const teamHeading = screen.getByRole("button", {
        name: /^(团队空间|teamSpaces|Team spaces)$/i,
      });
      const mineGroup = mineHeading.closest("div")?.parentElement;
      const teamGroup = teamHeading.closest("div")?.parentElement;

      expect(mineGroup).toHaveTextContent("个人笔记");
      expect(mineGroup).not.toHaveTextContent("团队产品库");
      expect(teamGroup).toHaveTextContent("团队产品库");
    } finally {
      listSpy.mockRestore();
      listDocsSpy.mockRestore();
    }
  });

  it("displays last-run error status badge on EnterpriseCronView job cards", () => {
    const failingJob: CronJobSpecOutput = {
      id: "job-err",
      name: "早报任务",
      enabled: true,
      schedule: { type: "cron", cron: "0 9 * * *", timezone: "Asia/Shanghai" },
      task_type: "agent",
      request: {
        input: [
          { role: "user", content: [{ type: "text", text: "生成早报" }] },
        ],
      },
      dispatch: {
        type: "channel",
        channel: "console",
        target: { user_id: "admin", session_id: "default" },
        mode: "final",
      },
      meta: {
        octop_last_status: "error",
        octop_last_error: "LLM timeout",
      },
    };

    render(
      <EnterpriseCronView
        jobs={[failingJob]}
        visibleJobs={[failingJob]}
        loading={false}
        statusFilter="all"
        onStatusFilterChange={() => {}}
        query=""
        onQueryChange={() => {}}
        scope="all"
        onScopeChange={() => {}}
        allScopeValue="all"
        expertOptions={[{ value: "a1", label: "Tabby" }]}
        expertNameOf={() => "Tabby"}
        onCreateBlank={() => {}}
        onCreateFromTemplate={() => {}}
        onToggleEnabled={() => {}}
        onExecuteNow={() => {}}
        onEdit={() => {}}
        onDetail={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(
      screen.getByText(/cronJobs\.lastStatusError|失败|Error/i),
    ).toBeInTheDocument();
  });
});
