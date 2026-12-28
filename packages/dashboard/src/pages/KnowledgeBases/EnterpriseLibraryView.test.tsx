import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  knowledgeBasesApi as api,
  type KnowledgeBase,
  type KnowledgeDocument,
} from "../../api/modules/knowledgeBases";
import zh from "../../locales/zh.json";
import EnterpriseLibraryView from "./EnterpriseLibraryView";

vi.unmock("react-i18next");
vi.mock("../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ id: 7, role: "member" }),
}));
vi.mock("@/utils/antdMessage", () => ({
  message: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("../../components/DocumentPreviewCore", () => ({
  default: () => null,
}));
vi.mock("../../components/Markdown", () => ({ default: () => null }));

function space(id: string, name: string, owner = 7, shared = false) {
  return {
    id,
    name,
    owner_user_id: owner,
    shared,
    doc_count: 0,
  } as KnowledgeBase;
}
const mine = space("mine", "个人笔记");
const team = space("team", "项目计划", 7, true);
const readOnly = space("read", "仅供查阅", 9, true);
const created = {
  id: "new",
  kb_id: "mine",
  filename: "周报.md",
} as KnowledgeDocument;
const docTitle = () => screen.findByRole("textbox", { name: "文档标题" });
const submit = () =>
  within(screen.getByRole("dialog")).getByRole("button", { name: /^创\s*建$/ });

function openPage() {
  render(
    <MemoryRouter>
      <EnterpriseLibraryView onSwitchToClassic={vi.fn()} />
    </MemoryRouter>,
  );
}
function openDocument(index = 0) {
  fireEvent.click(screen.getAllByRole("button", { name: "新建文档" })[index]);
}

describe("enterprise document creation", () => {
  beforeAll(async () => {
    await createInstance()
      .use(initReactI18next)
      .init({
        showSupportNotice: false,
        lng: "zh",
        resources: { zh: { translation: zh } },
        interpolation: { escapeValue: false },
      });
  });
  beforeEach(() => {
    const getStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
      getStyle(element),
    );
    vi.spyOn(api, "list").mockResolvedValue([]);
    vi.spyOn(api, "listDocuments").mockResolvedValue([]);
    vi.spyOn(api, "create").mockResolvedValue(mine);
    vi.spyOn(api, "createTextDocument").mockResolvedValue(created);
    vi.spyOn(api, "getTextDocument").mockResolvedValue({
      id: created.id,
      filename: created.filename,
      content_type: "text/markdown",
      text: "# 周报\n\n",
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("opens a document, not a space, when no libraries exist, and creates nothing on cancel", async () => {
    openPage();
    openDocument();
    expect(await docTitle()).toHaveValue("");
    expect(await screen.findByLabelText("同时创建个人资料库")).toHaveValue(
      "我的文档",
    );
    expect(submit()).toBeDisabled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /取\s*消|Cancel/,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.create).not.toHaveBeenCalled();
    expect(api.createTextDocument).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "新建资料库" })[0]);
    expect(
      await screen.findByRole("dialog", { name: "新建资料库" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("文档标题")).toBeNull();
  });
  it("creates a private destination on confirmation and opens the first Markdown document for editing", async () => {
    openPage();
    openDocument(1);
    const title = await docTitle();
    fireEvent.change(title, { target: { value: " .md " } });
    expect(submit()).toBeDisabled();
    const kb = await screen.findByLabelText("同时创建个人资料库");
    fireEvent.change(kb, { target: { value: " " } });
    fireEvent.change(title, { target: { value: " 周报.MD " } });
    expect(submit()).toBeDisabled();
    fireEvent.change(kb, { target: { value: " 个人笔记 " } });
    expect(api.create).not.toHaveBeenCalled();
    fireEvent.click(submit());
    await waitFor(() =>
      expect(api.createTextDocument).toHaveBeenCalledWith("mine", {
        name: "周报",
        format: "md",
        content: "# 周报\n\n",
      }),
    );
    expect(api.create).toHaveBeenCalledWith({
      name: "个人笔记",
      shared: false,
    });
    expect(
      await screen.findByPlaceholderText("开始使用 Markdown 撰写内容…"),
    ).toHaveValue("# 周报\n\n");
    expect(api.getTextDocument).toHaveBeenCalledWith("mine", "new");
  });
  it("does not create another space when the document request is retried", async () => {
    vi.mocked(api.list).mockResolvedValue([readOnly]);
    vi.mocked(api.createTextDocument).mockRejectedValueOnce(
      new Error("try again"),
    );
    openPage();
    openDocument();
    fireEvent.change(await docTitle(), { target: { value: "周报" } });
    await screen.findByLabelText("同时创建个人资料库");
    fireEvent.click(submit());
    await screen.findByRole("combobox");
    expect(await docTitle()).toHaveValue("周报");
    fireEvent.click(submit());
    await waitFor(() =>
      expect(api.createTextDocument).toHaveBeenCalledTimes(2),
    );
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(api.createTextDocument).mock.calls.map((call) => call[0]),
    ).toEqual(["mine", "mine"]);
  });
  it("waits for the initial list, excludes read-only spaces, and supports choosing a target", async () => {
    const user = userEvent.setup();
    let resolve!: (list: KnowledgeBase[]) => void;
    vi.mocked(api.list).mockReturnValueOnce(
      new Promise((res) => {
        resolve = res;
      }),
    );
    openPage();
    openDocument();
    const title = await docTitle();
    fireEvent.change(title, { target: { value: "周报" } });
    expect(submit()).toBeDisabled();
    fireEvent.keyDown(title, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(api.create).not.toHaveBeenCalled();
    await act(async () => resolve([readOnly, mine, team]));
    const modal = within(screen.getByRole("dialog"));
    expect(modal.getByText("我的资料 / 个人笔记")).toBeInTheDocument();
    await user.click(modal.getByRole("combobox"));
    expect(screen.queryByText("团队空间 / 仅供查阅")).toBeNull();
    await user.click(await screen.findByText("团队空间 / 项目计划"));
    await user.click(submit());
    await waitFor(() =>
      expect(api.createTextDocument).toHaveBeenCalledWith(
        "team",
        expect.objectContaining({ name: "周报" }),
      ),
    );
    expect(api.create).not.toHaveBeenCalled();
  });
  it("targets the chosen row without changing the open document on cancel", async () => {
    const user = userEvent.setup();
    vi.mocked(api.list).mockResolvedValue([mine, team]);
    vi.mocked(api.listDocuments).mockResolvedValueOnce([created]);
    openPage();
    await waitFor(() =>
      expect(api.getTextDocument).toHaveBeenCalledWith("mine", "new"),
    );
    const rows = screen.getAllByRole("button", { name: "更多" });
    await user.click(rows[rows.length - 1]);
    await user.click(await screen.findByRole("menuitem", { name: /新建文档/ }));
    expect(await screen.findByText("团队空间 / 项目计划")).toBeInTheDocument();
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /取\s*消|Cancel/,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    openDocument();
    expect(await screen.findByText("我的资料 / 个人笔记")).toBeInTheDocument();
    expect(api.getTextDocument).toHaveBeenCalledTimes(1);
    expect(api.create).not.toHaveBeenCalled();
    expect(api.createTextDocument).not.toHaveBeenCalled();
  });
  it("does not turn a load failure into an empty library", async () => {
    vi.mocked(api.list)
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce([mine]);
    openPage();
    openDocument();
    fireEvent.change(await docTitle(), { target: { value: "周报" } });
    expect(submit()).toBeDisabled();
    fireEvent.click(
      await screen.findByRole("button", { name: "重新加载资料库" }),
    );
    await screen.findByRole("combobox");
    fireEvent.click(submit());
    await waitFor(() =>
      expect(api.createTextDocument).toHaveBeenCalledTimes(1),
    );
    expect(api.create).not.toHaveBeenCalled();
  });
});
