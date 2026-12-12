import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEnterpriseShellNavItems } from "../layouts/sidebarNav";
import {
  settingsSectionForLegacyPath,
  settingsSubTabForLegacyPath,
} from "./SettingsModalContext";
import {
  isEnterpriseCapabilityHubPath,
  isEnterpriseDesktopShell,
} from "../utils/enterpriseShell";
import ChatDockLauncherContent from "../pages/Chat/components/ChatDockLauncherContent";
import { EnterpriseCronView } from "../pages/Control/CronJobs/components/EnterpriseCronView";
import type { OctopUser } from "../api/modules/auth";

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
});
