import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SIDEBAR_GROUPED_NAV_KEYS,
  SIDEBAR_NAV_KEYS,
  buildNavSections,
  isGroupedNavKey,
  navItemLabel,
} from "./sidebarNav";
import type { OctopUser } from "../api/modules/auth";

const adminUser = {
  id: 1,
  username: "admin",
  role: "admin",
  permissions: ["*"],
} as OctopUser;

describe("sidebarNav", () => {
  it("marks catalog keys as grouped", () => {
    for (const key of SIDEBAR_GROUPED_NAV_KEYS) {
      expect(isGroupedNavKey(key)).toBe(true);
    }
    expect(isGroupedNavKey("chat")).toBe(false);
    expect(isGroupedNavKey("experts")).toBe(false);
  });

  it("places grouped keys only under sections with groupKey", () => {
    const sections = buildNavSections(adminUser, { mobileEnabled: true });
    const flatKeys = new Set(
      sections
        .filter((s) => !s.groupKey)
        .flatMap((s) => s.items.map((i) => i.key)),
    );
    const groupedKeys = new Set(
      sections
        .filter((s) => s.groupKey)
        .flatMap((s) => s.items.map((i) => i.key)),
    );
    for (const key of groupedKeys) {
      expect(isGroupedNavKey(key)).toBe(true);
      expect(flatKeys.has(key)).toBe(false);
    }
    for (const key of flatKeys) {
      expect(isGroupedNavKey(key)).toBe(false);
    }
  });

  it("covers every non-admin catalog key from the admin nav", () => {
    const keys = buildNavSections(adminUser, { mobileEnabled: true }).flatMap(
      (section) => section.items.map((item) => item.key),
    );
    const enterpriseMode = import.meta.env.VITE_ENTERPRISE_MODE === "1";
    expect(new Set(keys)).toEqual(
      new Set(
        enterpriseMode
          ? SIDEBAR_NAV_KEYS.filter((key) => !key.startsWith("admin-"))
          : SIDEBAR_NAV_KEYS.filter((key) => key !== "local-settings"),
      ),
    );
    const grouped = buildNavSections(adminUser, { mobileEnabled: true }).filter(
      (section) => section.id,
    );
    expect(grouped.map((section) => section.id)).toEqual(
      enterpriseMode
        ? ["resources", "control", "settings"]
        : ["resources", "control", "settings", "admin"],
    );
    const settings = grouped.find((section) => section.id === "settings");
    expect(settings?.items.map((item) => item.key)).toEqual(
      enterpriseMode
        ? [
            "personalization",
            "models",
            "channels",
            "bridge",
            "token-usage",
            "local-settings",
          ]
        : ["personalization", "models", "channels", "bridge", "token-usage"],
    );
    expect(grouped[0]?.items.map((item) => item.key)).toEqual([
      "knowledge-bases",
      "skill-packages",
      "connectors",
      "apps",
    ]);
  });

  it("opens Memory through Personalization for users with memory access", () => {
    const user = {
      ...adminUser,
      role: "user" as const,
      permissions: ["memory"],
    };
    const items = buildNavSections(user).flatMap((section) => section.items);

    expect(items.map(({ key, path }) => [key, path])).toEqual([
      ["chat", "/chat"],
      ["apps", "/apps"],
      ["personalization", "/personalization/memory"],
    ]);
  });

  it("renders plugin apps under the apps section with localized labels", () => {
    const sections = buildNavSections(adminUser, {
      mobileEnabled: false,
      locale: "zh-CN",
      pluginApps: [
        {
          key: "app:expert-workbench-app:workbench",
          permission: "plugin_app:expert-workbench-app:workbench",
          plugin_id: "expert-workbench-app",
          app_id: "workbench",
          name: "Expert Workbench",
          labels: { zh: "专家工作台", en: "Expert Workbench" },
          icon: "radar",
          mode: "iframe",
          entry: "ui/workbench/index.html",
          entry_url:
            "/api/plugins/expert-workbench-app/ui/workbench/index.html",
          asset_base_url: "/api/plugins/expert-workbench-app/ui/",
        },
      ],
    });
    const appsSection = sections.find((s) => s.id === "apps");
    expect(appsSection).toBeDefined();
    expect(appsSection?.groupKey).toBe("nav.apps");
    expect(appsSection?.items).toHaveLength(1);
    const item = appsSection!.items[0]!;
    expect(item.key).toBe("app:expert-workbench-app:workbench");
    expect(item.path).toBe("/apps/expert-workbench-app/workbench");
    expect(navItemLabel(item, (k) => k)).toBe("专家工作台");
  });

  describe("enterprise desktop", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("keeps 个性化, 用量 and 本机设置 for a member with the personal permissions", () => {
      vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
      // What the backend grants every enterprise member (enterprise_policy.py).
      const member = {
        ...adminUser,
        role: "user" as const,
        permissions: [
          "agent_plugins",
          "mbti",
          "memory",
          "subagents",
          "token_usage",
          "tools",
        ],
      };
      const settings = buildNavSections(member).find(
        (section) => section.id === "settings",
      );
      expect(settings?.items.map((item) => item.key)).toEqual([
        "personalization",
        "token-usage",
        "local-settings",
      ]);
    });
  });
});
