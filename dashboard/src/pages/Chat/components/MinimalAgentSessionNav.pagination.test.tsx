import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../Experts/components/EditAgentDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Experts/components/TeamDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Experts/components/CreateFromExpertDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Settings/AdvancedSettings/BridgeSettings", () => ({
  default: () => null,
}));
import {
  octopThreadsApi,
  type OctopThread,
} from "../../../api/modules/octopThreads";
import type { OctopAgent } from "../../../context/AgentContext";
import { projectsApi } from "../../../api/modules/projects";
import { SIDEBAR_SEARCH_TOGGLE_EVENT } from "../../../utils/enterpriseShell";
import { resetProjectStoreForTests } from "../projects/projectStore";
import { emitSessionEvent } from "../hooks/chatStore";
import type { Session } from "../hooks/useSessions";
import MinimalAgentSessionNav from "./MinimalAgentSessionNav";

function agent(
  partial: Pick<OctopAgent, "id" | "agent_id" | "name">,
): OctopAgent {
  return {
    description: null,
    persona_mbti: null,
    default_model: null,
    system_prompt: null,
    template_name: null,
    state: "running",
    last_error: null,
    icon: null,
    icon_name: null,
    icon_url: null,
    color: null,
    config: {},
    ...partial,
  };
}

const agents = [
  agent({ id: 2, agent_id: "shared", name: "共享专家" }),
  agent({ id: 1, agent_id: "other", name: "其他专家" }),
];

function threads(agentId: string, count: number): OctopThread[] {
  return Array.from({ length: count }, (_, index) => ({
    thread_id: `${agentId}-${index + 1}`,
    title: `${agentId} 会话 ${index + 1}`,
    channel_type: "dashboard",
    session_key: `${agentId}:dash`,
    last_active: 1000 - index,
    created_at: 1000 - index,
    has_messages: true,
  }));
}

function pageFor(agentId: string): OctopThread[] {
  return threads(agentId, agentId === "other" ? 10 : 23);
}

function asSession(row: OctopThread): Session {
  return {
    id: row.thread_id,
    threadId: row.thread_id,
    name: row.title ?? "",
    updatedAt: new Date(row.last_active * 1000).toISOString(),
    channelType: "dashboard",
  };
}

function renderNav(
  extra?: Partial<ComponentProps<typeof MinimalAgentSessionNav>>,
) {
  const onSelect = extra?.onSelect ?? vi.fn();
  const view = render(
    <MemoryRouter>
      <MinimalAgentSessionNav
        agents={agents}
        activeId={null}
        activeAgentId={null}
        activeSessions={[]}
        onSelect={onSelect}
        onAgentSelect={vi.fn()}
        onNewChat={vi.fn()}
        onDeleteActive={vi.fn()}
        onRenameActive={vi.fn()}
        onPinActive={vi.fn()}
        onFork={vi.fn()}
        {...extra}
      />
    </MemoryRouter>,
  );
  return { ...view, onSelect };
}

describe("minimal expert conversation pagination", () => {
  const list = vi.spyOn(octopThreadsApi, "list");

  beforeEach(() => {
    localStorage.clear();
    list.mockReset();
    list.mockImplementation(async (id: string, limit = 50) =>
      pageFor(id).slice(0, limit),
    );
  });

  it("reloads expert sessions from the refresh button", async () => {
    renderNav();
    await screen.findByText("shared 会话 10");
    const callsBefore = list.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "刷新会话" }));
    await waitFor(() => {
      expect(list.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it("loads older sessions per expert and keeps them when the live page is shorter", async () => {
    const { onSelect, rerender } = renderNav();
    await screen.findByText("shared 会话 10");
    expect(screen.queryByText("shared 会话 11")).toBeNull();

    const shared = screen.getByText("共享专家").closest("section")!;
    const other = screen.getByText("其他专家").closest("section")!;
    expect(within(other).queryByText("展开更多")).toBeNull();

    fireEvent.click(within(shared).getByText("展开更多"));
    await within(shared).findByText("shared 会话 20");
    expect(within(other).queryByText("other 会话 11")).toBeNull();

    fireEvent.click(within(shared).getByText("shared 会话 11"));
    expect(onSelect).toHaveBeenCalledWith("shared-11", "shared");

    rerender(
      <MemoryRouter>
        <MinimalAgentSessionNav
          agents={agents}
          activeId="shared-11"
          activeAgentId="shared"
          activeSessions={pageFor("shared").slice(0, 10).map(asSession)}
          onSelect={onSelect}
          onAgentSelect={vi.fn()}
          onNewChat={vi.fn()}
          onDeleteActive={vi.fn()}
          onRenameActive={vi.fn()}
          onPinActive={vi.fn()}
          onFork={vi.fn()}
        />
      </MemoryRouter>,
    );
    const sharedAfter = screen.getByText("共享专家").closest("section")!;
    expect(within(sharedAfter).getByText("shared 会话 11")).toBeTruthy();

    fireEvent.click(within(sharedAfter).getByText("展开更多"));
    await within(sharedAfter).findByText("shared 会话 23");
    expect(within(sharedAfter).queryByText("展开更多")).toBeNull();
  });

  it("keeps the expand button available after a request fails", async () => {
    renderNav();
    await screen.findByText("shared 会话 10");
    const shared = screen.getByText("共享专家").closest("section")!;
    list.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(within(shared).getByText("展开更多"));
    await waitFor(() =>
      expect(within(shared).getByText("展开更多")).not.toBeDisabled(),
    );
    fireEvent.click(within(shared).getByText("展开更多"));
    await within(shared).findByText("shared 会话 11");
  });

  it("keeps the requested page size when a session event refreshes during expansion", async () => {
    let resolveOlder: (value: OctopThread[]) => void = () => {};
    renderNav();
    await screen.findByText("shared 会话 10");
    const shared = screen.getByText("共享专家").closest("section")!;
    list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOlder = resolve;
        }),
    );
    fireEvent.click(within(shared).getByText("展开更多"));
    act(() => {
      emitSessionEvent({
        kind: "sessionsChanged",
        sessionId: "shared-1",
        agentId: "shared",
      });
    });
    await within(shared).findByText("shared 会话 20");
    expect(list).toHaveBeenLastCalledWith("shared", 21);
    await act(async () => {
      resolveOlder(pageFor("shared").slice(0, 21));
    });
    expect(within(shared).getByText("shared 会话 20")).toBeTruthy();
    expect(within(shared).queryByText("shared 会话 21")).toBeNull();
  });

  it("hides expand while search is showing the session catalog", async () => {
    renderNav();
    await screen.findByText("shared 会话 10");
    expect(screen.getAllByText("展开更多")).toHaveLength(1);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "会话 23" },
    });
    await screen.findByText("shared 会话 23");
    expect(screen.queryByText("展开更多")).toBeNull();
  });

  it("clears the working spinner in place on turnSettled without refetching", async () => {
    list.mockImplementation(async (id: string, limit = 50) => {
      const rows = pageFor(id).slice(0, limit);
      if (id === "shared") {
        return rows.map((row) =>
          row.thread_id === "shared-1" ? { ...row, turn_active: true } : row,
        );
      }
      return rows;
    });

    renderNav();
    const shared = (await screen.findByText("共享专家")).closest("section")!;
    await within(shared).findByLabelText("chat.sessionWorking");
    const callsBefore = list.mock.calls.length;

    act(() => {
      emitSessionEvent({
        kind: "turnSettled",
        sessionId: "shared-1",
        agentId: "shared",
        lastTurn: {
          id: "turn-1",
          status: "aborted",
          phase: "done",
          updated_at: 1,
        },
      });
    });

    await waitFor(() => {
      expect(within(shared).queryByLabelText("chat.sessionWorking")).toBeNull();
    });
    expect(list.mock.calls.length).toBe(callsBefore);
  });
});

describe("enterprise conversation rail", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    localStorage.clear();
    resetProjectStoreForTests();
    vi.spyOn(octopThreadsApi, "list").mockImplementation(
      async (id, limit = 50) => pageFor(id).slice(0, limit),
    );
    vi.spyOn(projectsApi, "list").mockResolvedValue([
      {
        project_id: "p",
        name: "推广项目",
        folder: "",
        created_at: 1,
        updated_at: 1,
      },
    ]);
    vi.spyOn(projectsApi, "threads").mockResolvedValue([
      {
        agent_id: "shared",
        thread_id: "shared-1",
        title: "shared 会话 1",
        created_at: 1,
        last_active: 1,
        pinned: false,
      },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("lists five recent conversations, with expert rows starting a fresh chat", async () => {
    const onNewChat = vi.fn();
    const onAgentSelect = vi.fn();
    renderNav({ onNewChat, onAgentSelect });
    await screen.findByText("shared 会话 1");
    expect(screen.getAllByText(/会话 \d/)).toHaveLength(5);
    expect(screen.getByText("常用专家")).toBeVisible();
    const shortcut = screen.getByText("共享专家").closest("section")!;
    expect(shortcut.querySelector("[aria-expanded]")).toBeNull();
    expect(within(shortcut).queryByText(/会话/)).toBeNull();
    fireEvent.click(within(shortcut).getByText("共享专家"));
    expect(onNewChat).toHaveBeenCalledWith("shared");
    expect(onAgentSelect).not.toHaveBeenCalled();
  });

  it("keeps the latest activity in Recents when the first preview is all old pins", async () => {
    const rows = threads("shared", 20);
    const pins = rows.slice(7).map((row) => ({ ...row, pinned: true }));
    vi.spyOn(octopThreadsApi, "list").mockImplementation(
      async (id, limit = 50) =>
        id === "shared" ? [...pins, ...rows.slice(0, 7)].slice(0, limit) : [],
    );
    renderNav();
    await screen.findByText("shared 会话 1");
    expect(screen.getAllByText(/会话 \d/)).toHaveLength(5);
    expect(screen.queryByText("shared 会话 8")).toBeNull();
    fireEvent.click(screen.getByText("查看全部"));
    expect(screen.getAllByText(/会话 \d/)[0]).toHaveTextContent(
      "shared 会话 8",
    );
  });

  it("keeps pinned shortcuts first, even when the custom picker starts with the five most recent", async () => {
    const roster = Array.from({ length: 7 }, (_, i) =>
      agent({ id: i + 1, agent_id: "id" + i, name: "专家" + i }),
    );
    localStorage.setItem("octop:pinned-experts", JSON.stringify(["id0"]));
    const { container } = renderNav({ agents: roster });
    await screen.findByText("推广项目");
    expect(
      within(container)
        .getAllByText(/^专家\d$/)
        .map((e) => e.textContent),
    ).toEqual(["专家0", "专家6", "专家5", "专家4", "专家3"]);
    fireEvent.click(screen.getByLabelText("管理常用专家"));
    const query = await screen.findByLabelText("搜索专家或团队");
    fireEvent.change(query, { target: { value: "专家1" } });
    fireEvent.click(
      screen.getByRole("button", { name: "专家1", pressed: false }),
    );
    expect(within(container).getAllByText(/^专家\d$/)).toHaveLength(6);
  });

  it("hands selection to the visible group row and back, even across history", async () => {
    const { container } = renderNav({
      activeAgentId: "shared",
      activeId: "shared-1",
    });
    const active = () => container.querySelectorAll('[aria-current="page"]');
    const group = screen.getByTestId("project-nav");
    await screen.findByText("shared 会话 1");
    expect(active()).toHaveLength(1);
    expect(group).not.toContainElement(active()[0]);
    fireEvent.click(await screen.findByText("推广项目"));
    await within(group).findByText("shared 会话 1");
    expect(active()).toHaveLength(1);
    expect(group).toContainElement(active()[0]);
    fireEvent.click(screen.getByText("查看全部"));
    await screen.findByText("shared 会话 23");
    expect(active()).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("common.back"));
    expect(screen.getByTestId("project-nav")).toContainElement(active()[0]);
    fireEvent.click(screen.getByText("推广项目"));
    expect(active()).toHaveLength(1);
    expect(screen.getByTestId("project-nav")).not.toContainElement(active()[0]);
  });

  it("opens an expert's history including older pages and can widen the filter", async () => {
    const { onSelect } = renderNav({
      activeAgentId: "shared",
      activeSessions: pageFor("shared")
        .slice(0, 5)
        .map((row) => ({ ...asSession(row), hasActivity: true })),
    });
    const row = (await screen.findByText("共享专家")).closest("section")!;
    fireEvent.click(within(row).getByLabelText("common.more"));
    fireEvent.click(await screen.findByText("历史会话"));
    const filter = screen.getByRole("combobox");
    expect(filter).toHaveValue("shared");
    await screen.findByText("shared 会话 23");
    expect(screen.queryByText("other 会话 1")).toBeNull();
    fireEvent.change(filter, { target: { value: "" } });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "其他专家" },
    });
    expect(screen.queryByText("shared 会话 23")).toBeNull();
    fireEvent.click(screen.getByText("other 会话 10"));
    expect(onSelect).toHaveBeenCalledWith("other-10", "other");
    expect(screen.getByText("查看全部")).toBeVisible();
  });

  it("can search and open sessions beyond the first history page", async () => {
    vi.spyOn(octopThreadsApi, "list").mockImplementation(
      async (id, limit = 50) =>
        threads(id, id === "shared" ? 125 : 0).slice(0, limit),
    );
    const { onSelect } = renderNav();
    await screen.findByText("shared 会话 1");
    act(() => {
      window.dispatchEvent(new Event(SIDEBAR_SEARCH_TOGGLE_EVENT));
    });
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "会话 125" } });
    await waitFor(() => expect(screen.getByText("展开更多")).toBeEnabled());
    fireEvent.click(screen.getByText("展开更多"));
    fireEvent.click(await screen.findByText("shared 会话 125"));
    expect(onSelect).toHaveBeenCalledWith("shared-125", "shared");
  });

  it("removes only the shortcut, remembers the choice, and supports adding it back", async () => {
    const first = renderNav();
    const row = (await screen.findByText("共享专家")).closest("section")!;
    fireEvent.click(within(row).getByLabelText("common.more"));
    fireEvent.click(await screen.findByText("从常用移除"));
    expect(screen.queryByText("共享专家")).toBeNull();
    expect(screen.getByText("shared 会话 1")).toBeVisible();
    first.unmount();
    const { container } = renderNav();
    await screen.findByText("shared 会话 1");
    expect(screen.queryByText("共享专家")).toBeNull();
    fireEvent.click(screen.getByLabelText("管理常用专家"));
    const pick = await screen.findByRole("button", {
      name: "共享专家",
      pressed: false,
    });
    fireEvent.click(pick);
    expect(within(container).getByText("共享专家")).toBeVisible();
    expect(pick).toHaveAttribute("aria-pressed", "true");
  });
});
