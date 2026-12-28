import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillInstallTarget } from "./skillInstallTarget";
import zh from "../../../../locales/zh.json";
import SkillHubTab from "./SkillHubTab";
import { skillTopic } from "./SkillFolder";

vi.unmock("react-i18next");
const request = vi.hoisted(() => vi.fn());
vi.mock("../../../../api/request", () => ({ request }));
vi.mock("@/utils/antdMessage", () => ({
  message: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
const i18n = createInstance();
void i18n.init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  showSupportNotice: false,
  initImmediate: false,
});
const skill = {
  slug: "web-search",
  name: "联网搜索",
  description: "检索网页",
  verified: true,
  downloads: 42,
  version: "1.1",
  labels: { requires_api_key: "true" },
};
const agent = { type: "agent", agentId: "a1" } as const;
const pack = { type: "package", packageId: "p1" } as const;
const initial = { rankings: { recommended: { skills: [skill] } } };
function tab(target: SkillInstallTarget, props = {}) {
  return (
    <I18nextProvider i18n={i18n}>
      <SkillHubTab target={target} {...props} />
    </I18nextProvider>
  );
}
function installed() {
  return screen.findByRole("button", { name: "已安装" });
}
function posted() {
  return request.mock.calls.filter(([, opts]) => opts?.method === "POST");
}

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
  request
    .mockReset()
    .mockImplementation(async (url: string) =>
      url.includes("rankings")
        ? initial
        : url.endsWith("/install")
          ? { installed: true }
          : [],
    );
  const getStyle = window.getComputedStyle.bind(window);
  const spy = vi
    .spyOn(window, "getComputedStyle")
    .mockImplementation((el) => getStyle(el));
  return () => spy.mockRestore();
});
afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe("SkillHub folder cards", () => {
  it("keeps verification and key requirements separate from install state", async () => {
    render(tab(agent));
    const card = await screen.findByRole("button", { name: skill.name });
    expect(within(card).getByText("信息检索")).toBeInTheDocument();
    expect(within(card).getByLabelText("已认证")).toBeInTheDocument();
    expect(within(card).getByText("需配置 API Key")).toBeInTheDocument();
    expect(within(card).getByText("42")).toBeInTheDocument();
    fireEvent.keyDown(card, { key: " " });
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      skill.description,
    );
    expect(posted()).toHaveLength(0);
  });
  it("installs once and only overwrites an existing installation on an explicit menu choice", async () => {
    const onInstalled = vi.fn();
    render(tab(agent, { onInstalled }));
    fireEvent.click(await screen.findByRole("button", { name: "安装" }));
    fireEvent.click(await installed());
    expect(await screen.findByText("重新安装")).toBeInTheDocument();
    expect(posted()).toHaveLength(1);
    expect(posted()[0][0]).toBe("/agents/a1/skills/hub/install");
    expect(JSON.parse(posted()[0][1].body)).toMatchObject({
      enable: true,
      skill_name: skill.slug,
      overwrite: true,
    });
    fireEvent.click(screen.getByText("重新安装"));
    await waitFor(() => expect(onInstalled).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("ignores the previous expert's slow installed list after switching to a package", async () => {
    let resolve!: (rows: unknown[]) => void;
    request.mockImplementation(async (url: string) =>
      url.includes("rankings")
        ? initial
        : url === "/agents/a1/skills"
          ? new Promise((r) => {
              resolve = r;
            })
          : url.endsWith("install")
            ? { installed: true }
            : [],
    );
    const view = render(tab(agent));
    await screen.findByText(skill.name);
    view.rerender(tab(pack));
    await act(async () => resolve([skill]));
    fireEvent.click(await screen.findByRole("button", { name: "安装" }));
    await installed();
    expect(posted()[0][0]).toBe("/skill-packages/p1/skills/hub/install");
    expect(JSON.parse(posted()[0][1].body)).not.toHaveProperty("enable");
  });
  it("does not apply a late install to a newly selected destination", async () => {
    let finish!: () => void;
    request.mockImplementation(async (url: string) =>
      url.includes("rankings")
        ? initial
        : url.endsWith("install")
          ? new Promise((r) => {
              finish = () => r({ installed: true });
            })
          : [],
    );
    const view = render(tab(agent));
    fireEvent.click(await screen.findByRole("button", { name: "安装" }));
    view.rerender(tab(pack));
    await act(async () => finish());
    expect(screen.queryByText("已安装")).toBeNull();
    expect(screen.getByRole("button", { name: "安装" })).toBeEnabled();
    expect(posted()).toHaveLength(1);
  });
  it("keeps picking for an expert separate from installation", async () => {
    const onPick = vi.fn();
    const target = { type: "browse" } as const;
    const view = render(tab(target, { onPick }));
    fireEvent.click(await screen.findByRole("button", { name: "选择" }));
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ slug: skill.slug }),
    );
    view.rerender(tab(target, { onPick, pickedSlugs: new Set([skill.slug]) }));
    expect(screen.getByRole("button", { name: "已选择" })).toBeDisabled();
    expect(posted()).toHaveLength(0);
  });
  it("uses the category when the slug is unknown and retains a generic fallback", () => {
    expect(
      skillTopic({ slug: "demo", name: "Example", category: "数据分析" }),
    ).toBe("data");
    expect(skillTopic({ slug: "demo", name: "Example" })).toBe("general");
  });
});
