import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../api/modules/expertMarket", () => ({
  expertMarketApi: {
    list: vi.fn(),
  },
}));

vi.mock("../../api/modules/skillPackages", () => ({
  skillPackagesApi: {
    fromSkillHub: vi.fn(),
  },
}));

vi.mock("../../utils/showApiToast", () => ({ showApiError: vi.fn() }));

import { expertMarketApi } from "../../api/modules/expertMarket";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import { showApiError } from "../../utils/showApiToast";
import { SkillPackageMarketPanel } from "./SkillPackageMarketPanel";
import { SkillsetFromHubDrawer } from "./SkillsetFromHubDrawer";

const createdPackage = {
  id: "pkg-1",
  name: "Writing",
  description: "Writing skills",
  created_by: "1",
  skill_count: 2,
  created_at: "2026-07-30T00:00:00Z",
  updated_at: "2026-07-30T00:00:00Z",
  skills: [],
};

const marketApi = vi.mocked(expertMarketApi, true);
const packagesApi = vi.mocked(skillPackagesApi, true);
const getComputedStyle = window.getComputedStyle;

beforeAll(() => {
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) =>
    getComputedStyle(element),
  );
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe("<SkillsetFromHubDrawer />", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    marketApi.list.mockResolvedValue({
      items: [
        {
          id: "writing",
          slug: "writing",
          label: { zh: "写作", en: "Writing" },
          description: { zh: "写作技能", en: "Writing skills" },
          icon_name: "pen-tool",
          skill_count: 2,
        },
      ],
      scenes: [],
    });
  });

  it("loads market skillsets and imports a selected one", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    packagesApi.fromSkillHub.mockResolvedValue(createdPackage);

    render(
      <SkillsetFromHubDrawer open onClose={vi.fn()} onCreated={onCreated} />,
    );

    expect(marketApi.list).toHaveBeenCalledWith("", "", { skillset: true });
    await screen.findByText("写作");

    const importButton = screen.getByRole("button", {
      name: "skillPackages.addAsPackage",
    });
    expect(importButton).toBeEnabled();
    await user.click(importButton);

    await waitFor(() => {
      expect(packagesApi.fromSkillHub).toHaveBeenCalledWith({
        slug: "writing",
      });
      expect(onCreated).toHaveBeenCalledWith(createdPackage);
    });
  });

  it("previews the full introduction and the package's own skills without importing", async () => {
    const user = userEvent.setup();
    const description =
      "从单元测试到跨语言端到端测试。".repeat(15) + "生成覆盖率报告。";
    marketApi.list.mockResolvedValueOnce({
      items: [
        {
          id: "test-kit",
          slug: "test-kit",
          label: { zh: "自动化测试专家" },
          description: { zh: description },
          skill_slugs: ["unit-test", "e2e-testing"],
          skill_labels: { "unit-test": { zh: "单元测试" } },
        },
      ],
      scenes: [],
    });
    render(<SkillPackageMarketPanel onCreated={vi.fn()} />);

    await user.click(
      await screen.findByRole("button", { name: "common.viewDetail" }),
    );
    const modal = await screen.findByRole("dialog", { name: /自动化测试专家/ });
    const dialog = within(modal);
    await waitFor(() => expect(dialog.getByText(description)).toBeVisible());
    expect(
      dialog.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["单元测试", "e2e-testing"]);
    fireEvent.keyDown(modal, { key: "Escape", keyCode: 27 });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(marketApi.list).toHaveBeenCalledTimes(1);
    expect(packagesApi.fromSkillHub).not.toHaveBeenCalled();
  });

  it("keeps details available for retry when import fails, then imports only the chosen package", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const error = new Error("Import failed");
    packagesApi.fromSkillHub
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(createdPackage);
    render(<SkillPackageMarketPanel onCreated={onCreated} />);

    await user.click(
      await screen.findByRole("button", { name: "common.viewDetail" }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: /写作/ }));
    await waitFor(() =>
      expect(dialog.getByText("skillPackages.noSkillPreview")).toBeVisible(),
    );
    const add = dialog.getByRole("button", {
      name: "skillPackages.addAsPackage",
    });
    await user.click(add);
    expect(showApiError).toHaveBeenCalledWith(
      error,
      "skillPackages.importFailed",
      expect.any(Function),
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(add).toBeEnabled();
    await user.click(add);
    expect(packagesApi.fromSkillHub).toHaveBeenLastCalledWith({
      slug: "writing",
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith(createdPackage);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
