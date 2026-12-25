import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Sidebar's import graph reaches pdfjs, which reads DOMMatrix at load time.
vi.hoisted(() => {
  if (typeof globalThis.DOMMatrix === "undefined") {
    globalThis.DOMMatrix = class DOMMatrix {} as unknown as typeof DOMMatrix;
  }
});
import { EnterpriseProvider } from "../enterprise/EnterpriseContext";
import { enterpriseApi } from "../enterprise/api/core";
import { buildMockSnapshot } from "../enterprise/mock/core";
import { LayoutModeProvider } from "../context/LayoutModeContext";
import { LAYOUT_MODE_KEY } from "./layoutModeStorage";
import { applyBranding, defaultBranding } from "../context/branding";
import Sidebar from "./Sidebar";
import styles from "./Sidebar.module.less";

vi.mock("../components/AvatarDropdown", () => ({
  default: () => null,
}));
vi.mock("../components/AppVersionBadge", () => ({
  default: () => null,
}));
vi.mock("../components/CurrentVersionBadge", () => ({
  default: () => null,
}));
vi.mock("../hooks/useUpdateStatus", () => ({
  useUpdateStatus: () => ({ hasUpdate: false }),
}));
vi.mock("../hooks/useServerCapabilities", () => ({
  useServerCapabilities: () => ({ mobileEnabled: false, loading: false }),
}));

function renderSidebar(opts: {
  collapsed: boolean;
  onToggle?: () => void;
  isMobile?: boolean;
}) {
  return render(
    <LayoutModeProvider>
      <MemoryRouter initialEntries={["/chat"]}>
        <Sidebar
          selectedKey="chat"
          collapsed={opts.collapsed}
          onToggle={opts.onToggle ?? (() => undefined)}
          isMobile={opts.isMobile ?? false}
        />
      </MemoryRouter>
    </LayoutModeProvider>,
  );
}

/**
 * The standard rail folds from its edge, the enterprise rail from its toolbar.
 */
describe("nav rail fold control", () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_MODE_KEY);
  });

  it("keeps the enterprise fold control in the toolbar when branding changes", async () => {
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    vi.stubGlobal("BASE_URL", "");
    const onNavFold = vi.fn();
    try {
      const { container } = render(
        <LayoutModeProvider>
          <MemoryRouter initialEntries={["/chat"]}>
            <Sidebar
              selectedKey="chat"
              collapsed={false}
              onToggle={vi.fn()}
              onNavFold={onNavFold}
              isMobile={false}
            />
          </MemoryRouter>
        </LayoutModeProvider>,
      );
      const fold = screen.getByRole("button", { name: "收起导航栏" });
      expect(fold).toHaveAttribute("aria-expanded", "true");
      expect(
        container.querySelector(`.${styles.brandMeta}`),
      ).toBeInTheDocument();
      act(() =>
        applyBranding({
          ...defaultBranding,
          light: true,
          show_version: false,
          page_title: "Acme",
        }),
      );
      expect(
        screen.getByRole("img", { name: "Acme" }).getAttribute("src"),
      ).toContain("/branding/image");
      expect(container.querySelector(`.${styles.brandMeta}`)).toBeNull();
      await userEvent.setup().click(fold);
      expect(onNavFold).toHaveBeenCalledTimes(1);
      act(() => applyBranding(defaultBranding));
      expect(
        container.querySelector(`.${styles.brandMeta}`),
      ).toBeInTheDocument();
    } finally {
      act(() => applyBranding(defaultBranding));
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it("does not cover the mark when the rail is collapsed", () => {
    renderSidebar({ collapsed: true });
    expect(
      screen.queryByRole("button", { name: /收起导航栏|展开导航栏/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps the mobile close control in its drawer header", async () => {
    const onToggle = vi.fn();
    renderSidebar({ collapsed: false, isMobile: true, onToggle });
    expect(
      screen.queryByRole("button", { name: /收起导航栏|展开导航栏/ }),
    ).not.toBeInTheDocument();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "nav.collapseSidebar" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("对话行上的会话开关", () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_MODE_KEY);
    localStorage.setItem("octop:chat-sidebar:open", "false");
  });

  it("用左右箭头按钮展开或收起对话历史", async () => {
    renderSidebar({ collapsed: false });
    const toggle = screen.getByRole("button", {
      name: /展开对话历史|收起对话历史/,
    });
    const wasOpen = toggle.getAttribute("aria-expanded") === "true";
    await userEvent.setup().click(toggle);
    expect(
      screen.getByRole("button", {
        name: wasOpen ? "展开对话历史" : "收起对话历史",
      }),
    ).toHaveAttribute("aria-expanded", wasOpen ? "false" : "true");
  });
});

describe("enterprise sidebar tenant card", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([false, true])(
    "groups the tenant, edition and balance in one footer button (mobile %s)",
    async (isMobile) => {
      vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
      const snapshot = buildMockSnapshot();
      vi.spyOn(enterpriseApi, "getSnapshot").mockResolvedValue(snapshot);
      render(
        <MemoryRouter initialEntries={["/chat"]}>
          <EnterpriseProvider>
            <LayoutModeProvider>
              <Sidebar
                selectedKey="chat"
                collapsed={false}
                onToggle={vi.fn()}
                isMobile={isMobile}
              />
            </LayoutModeProvider>
          </EnterpriseProvider>
        </MemoryRouter>,
      );
      const card = await screen.findByRole("button", {
        name: /enterprise.core.tenantRemaining/,
      });
      expect(screen.getAllByText(snapshot.tenant.name)).toHaveLength(1);
      expect(card).toHaveTextContent(snapshot.tenant.name);
      expect(card).toHaveTextContent("enterprise.core.edition");
      expect(card).toHaveTextContent("128,450.00");
      expect(card).not.toHaveTextContent("enterprise.core.monthUsage");
      expect(card).not.toContainElement(
        screen.getByRole("button", { name: "enterprise.core.sync.synced" }),
      );
    },
  );
});
