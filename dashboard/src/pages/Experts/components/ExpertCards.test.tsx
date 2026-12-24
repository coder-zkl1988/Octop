import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { App } from "antd";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import type { ReactElement } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopAgent } from "../../../context/AgentContext";
import type { MarketExpert } from "../../../api/modules/expertMarket";
import zh from "../../../locales/zh.json";
import { AgentCard } from "./AgentCard";
import { TeamCard } from "./TeamCard";
import { TeamPresets } from "./TeamPresetGallery";
import { PublishedExpertCard } from "./PublishedExpertCard";

vi.unmock("react-i18next");
const actions = vi.hoisted(() => ({
  copy: vi.fn().mockResolvedValue(true),
  request: vi.fn().mockResolvedValue([]),
  activate: vi.fn(),
  refresh: vi.fn(),
  onEdit: vi.fn(),
  onDeleted: vi.fn(),
  onStateChange: vi.fn(),
}));
vi.mock("../../../utils/copyText", () => ({ copyText: actions.copy }));
vi.mock("../../../api/request", () => ({ request: actions.request }));
vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => ({
    agents: [],
    setActiveAgent: actions.activate,
    refresh: actions.refresh,
  }),
}));
vi.mock("../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 1, role: "user" }),
}));
vi.mock("../../../utils/antdMessage", () => ({
  message: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("../../Agent/Workspace/components/WorkspaceDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <span>workspace-open</span> : null,
}));
vi.mock("./SkillCatalogDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <span>skills-open</span> : null,
}));
vi.mock("./SubagentCatalogDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <span>subagents-open</span> : null,
}));
vi.mock("./ChannelCatalogDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <span>channels-open</span> : null,
}));
vi.mock("./PluginCatalogDrawer", () => ({ default: () => null }));
vi.mock("./ToolCatalogDrawer", () => ({ default: () => null }));
vi.mock("./MbtiCatalogDrawer", () => ({ default: () => null }));
vi.mock("./PublishExpertDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <span>publish-open</span> : null,
}));

const i18n = createInstance();
void i18n.init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  initImmediate: false,
  showSupportNotice: false,
});
const agent: OctopAgent = {
  id: 1,
  agent_id: "expert-304",
  name: "小通 · 通用助手",
  description: "日常助理",
  state: "running",
  is_owner: true,
  default_model: null,
  config: {},
  icon: null,
  system_prompt: null,
  template_name: "general-assistant",
  icon_name: "sparkles",
  icon_url: "/experts/avatars/general-assistant.svg",
  color: null,
  last_error: null,
  persona_mbti: null,
};
const template: MarketExpert = {
  id: "general-assistant",
  slug: "general-assistant",
  label: { zh: agent.name },
  description: { zh: "日常助理" },
  skill_slugs: ["role", "write", "repeat"],
  skill_labels: {
    role: { zh: "小通 · 通用助手工作方法" },
    write: { zh: "写作辅助" },
    repeat: { zh: "写作辅助" },
  },
};
const team: OctopAgent = {
  ...agent,
  id: 2,
  agent_id: "team-02",
  name: "内容团队",
  kind: "team",
  icon_url: null,
  member_ids: [agent.agent_id, "design", "write", "review", "operations"],
  members: [
    {
      agent_id: "design",
      name: "视觉设计",
      icon_url: "/experts/avatars/design.webp",
    },
    { agent_id: "write", name: "文案编辑" },
    { agent_id: "review", name: "合规审核" },
    { agent_id: "operations", name: "内容运营" },
  ],
};
const handlers = {
  onEdit: actions.onEdit,
  onDeleted: actions.onDeleted,
  onStateChange: actions.onStateChange,
};
function ActivePath() {
  return <output>{useLocation().pathname}</output>;
}
function mount(card: ReactElement) {
  return render(
    <I18nextProvider i18n={i18n}>
      <App>
        <MemoryRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <ActivePath />
          {card}
        </MemoryRouter>
      </App>
    </I18nextProvider>,
  );
}
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom does not implement the scrollbar pseudo-element measured by Ant's modal.
  const getStyle = window.getComputedStyle.bind(window);
  const styles = vi
    .spyOn(window, "getComputedStyle")
    .mockImplementation((node) => getStyle(node));
  return () => styles.mockRestore();
});
describe("expert passes and team rosters", () => {
  it("uses the original sticker, localized skills and a copyable public ID", () => {
    const { container } = mount(
      <AgentCard {...handlers} agent={agent} template={template} />,
    );
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/experts/avatars/general-assistant.webp",
    );
    expect(screen.getByTitle("小通 · 通用助手工作方法")).toHaveTextContent(
      "工作方法",
    );
    expect(screen.getAllByText("写作辅助")).toHaveLength(1);
    click(/点击复制专家 ID/);
    expect(actions.copy).toHaveBeenCalledWith(agent.agent_id);
    click("开始对话");
    expect(actions.activate).toHaveBeenCalledWith(agent.agent_id);
    expect(screen.getByText("/chat/expert-304")).toBeInTheDocument();
  });
  it("keeps workspace, skills, subagents, publishing and edit actions reachable", async () => {
    mount(<AgentCard {...handlers} agent={agent} />);
    click("工作区");
    click("技能");
    click("子智能体");
    click("发布模板");
    for (const value of [
      "workspace-open",
      "skills-open",
      "subagents-open",
      "publish-open",
    ])
      expect(screen.getByText(value)).toBeInTheDocument();
    expect(actions.request).not.toHaveBeenCalled();
    click("更多");
    fireEvent.click(await screen.findByText("编辑"));
    expect(actions.onEdit).toHaveBeenCalledWith(agent.agent_id);
  });
  it("keeps the owner switch and failed-model recovery wired to the correct expert", async () => {
    mount(
      <AgentCard
        {...handlers}
        agent={{
          ...agent,
          state: "failed",
          last_error: "octop:agent_errors.no_models_configured",
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "工作区" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: /启动 小通/ })).not.toBeChecked();
    click("去配置模型");
    expect(screen.getByText("/admin/models")).toBeInTheDocument();
    click("重试启动");
    await waitFor(() =>
      expect(actions.onStateChange).toHaveBeenCalledWith(
        agent.agent_id,
        "starting",
      ),
    );
    expect(actions.request).toHaveBeenCalledWith("/agents/expert-304/start", {
      method: "POST",
    });
  });
  it("limits shared viewers to existing non-management actions", () => {
    mount(
      <AgentCard
        {...handlers}
        agent={{
          ...agent,
          is_owner: false,
          is_shared: true,
          owner_username: "小明",
        }}
      />,
    );
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /发布模板|更多/ })).toBeNull();
    expect(screen.getByLabelText(/小明/)).toBeInTheDocument();
    click("开始对话");
    expect(actions.activate).toHaveBeenCalledWith(agent.agent_id);
  });
  it("keeps summary-only members and expands the full ordered roster without making requests", async () => {
    mount(
      <TeamCard
        {...handlers}
        agent={{ ...team, is_owner: false, is_shared: true }}
        experts={[agent]}
      />,
    );
    expect(screen.getByText("共 5 人")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("小通")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /更多|团队记忆|通道/ }),
    ).toBeNull();
    expect(
      screen.getByRole("listitem", { name: agent.name }).querySelector("img"),
    ).toHaveAttribute("src", "/experts/avatars/general-assistant.webp");
    click(/\+2/);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getAllByRole("listitem").map((el) => el.textContent)).toEqual(
      [agent.name, "视觉设计", "文案编辑", "合规审核", "内容运营"],
    );
    expect(actions.request).not.toHaveBeenCalled();
    expect(actions.onEdit).not.toHaveBeenCalled();
  });
  it("opens team details without edit, and routes management and chat to the team", async () => {
    mount(<TeamCard {...handlers} agent={team} experts={[agent]} />);
    click(/点击复制团队 ID/);
    expect(actions.copy).toHaveBeenCalledWith(team.agent_id);
    click("通道");
    expect(screen.getByText("channels-open")).toBeInTheDocument();
    click("开始对话");
    expect(screen.getByText("/chat/team-02")).toBeInTheDocument();
    click("查看详情");
    expect(await screen.findByRole("dialog")).toHaveTextContent("内容运营");
    expect(actions.onEdit).not.toHaveBeenCalled();
  });
  it("keeps team on/off requests separate from the member agents", async () => {
    mount(<TeamCard {...handlers} agent={team} experts={[agent]} />);
    fireEvent.click(screen.getByRole("switch", { name: /停止 内容团队/ }));
    await waitFor(() =>
      expect(actions.onStateChange).toHaveBeenCalledWith(
        team.agent_id,
        "stopping",
      ),
    );
    expect(actions.request).toHaveBeenCalledWith("/agents/team-02/stop", {
      method: "POST",
    });
  });
  it("previews preset members when offline without creating or installing agents", async () => {
    mount(
      <TeamPresets
        catalog={{
          items: [],
          loading: false,
          localError: false,
          portalError: null,
          reload: vi.fn(),
        }}
        lang="zh"
        query="经营数据分析"
        hasTeams={false}
        standalone
      />,
    );
    expect(screen.getByText("业务数据分析师")).toBeInTheDocument();
    click("查看成员");
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("textbox")).toHaveValue("经营数据分析");
    expect(dialog.getByText("业务数据分析师")).toBeInTheDocument();
    expect(actions.request).not.toHaveBeenCalled();
  });
  it("keeps the published card's keyboard action and nested create button independent", () => {
    const onInstall = vi.fn();
    const published = {
      id: "template-1",
      slug: "demo",
      name: "已分享的专家",
      description: "模板说明",
      created_by: "2",
      creator_username: "Tabby",
      source_agent_id: null,
      icon_name: null,
      color: null,
      created_at: "",
      updated_at: "",
    };
    mount(
      <PublishedExpertCard
        expert={published}
        onInstall={onInstall}
        onDeleted={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "取消发布" })).toBeNull();
    click("创建");
    expect(onInstall).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("button", { name: /已分享的专家/ }), {
      key: "Enter",
    });
    expect(onInstall).toHaveBeenCalledTimes(2);
  });
});
