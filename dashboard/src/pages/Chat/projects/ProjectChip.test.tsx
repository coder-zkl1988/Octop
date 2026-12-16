import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "../../../api/modules/projects";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  threads: vi.fn(),
  patchThread: vi.fn(),
  picker: vi.fn(),
}));

vi.mock("../../../api/modules/projects", () => ({
  projectsApi: {
    list: api.list,
    create: api.create,
    update: api.update,
    delete: api.delete,
    threads: api.threads,
  },
}));
vi.mock("../../../api/modules/octopThreads", () => ({
  octopThreadsApi: { patch: api.patchThread },
}));
vi.mock("../../../utils/desktopBridge", () => ({
  getDesktopBridge: () => ({ openDirectoryPicker: api.picker }),
}));
vi.mock("../hooks/useSessions", () => ({ patchStoredSession: vi.fn() }));

import ProjectChip from "./ProjectChip";
import {
  getDraftProjectId,
  resetProjectStoreForTests,
  setDraftProjectId,
  uniqueProjectName,
} from "./projectStore";

const claw: Project = {
  project_id: "p1",
  name: "Claw",
  folder: "/Users/ada/Claw",
  created_at: 1,
  updated_at: 1,
};
const report: Project = {
  project_id: "p2",
  name: "Report",
  folder: "",
  created_at: 1,
  updated_at: 1,
};

beforeEach(() => {
  localStorage.clear();
  Object.values(api).forEach((fn) => fn.mockReset());
  api.list.mockResolvedValue([claw, report]);
  api.patchThread.mockResolvedValue({ thread_id: "t1", title: null });
  resetProjectStoreForTests();
});

async function openMenu() {
  fireEvent.click(screen.getByTestId("composer-project-chip"));
  return screen.findByTestId("project-menu");
}

describe("ProjectChip", () => {
  it("files the next new chat under the chosen group", async () => {
    render(<ProjectChip agentId="a1" threadId={null} />);
    expect(screen.getByTestId("composer-project-chip")).toHaveTextContent(
      "chat.projects.choose",
    );
    const menu = await openMenu();
    await within(menu).findByText("Claw");
    expect(within(menu).queryByText("chat.projects.none")).toBeNull();
    fireEvent.click(within(menu).getByText("Claw"));
    expect(getDraftProjectId()).toBe("p1");
    expect(localStorage.getItem("octop.chat.draftProject")).toBe("p1");
    await waitFor(() =>
      expect(screen.getByTestId("composer-project-chip")).toHaveTextContent(
        "Claw",
      ),
    );
    expect(api.patchThread).not.toHaveBeenCalled();
  });

  it("moves a saved conversation and can leave the group", async () => {
    const { rerender } = render(
      <ProjectChip agentId="a1" threadId="t1" projectId={null} />,
    );
    let menu = await openMenu();
    fireEvent.click(await within(menu).findByText("Report"));
    await waitFor(() =>
      expect(api.patchThread).toHaveBeenCalledWith("a1", "t1", {
        project_id: "p2",
      }),
    );
    rerender(<ProjectChip agentId="a1" threadId="t1" projectId="p2" />);
    menu = await openMenu();
    fireEvent.click(within(menu).getByText("chat.projects.none"));
    await waitFor(() =>
      expect(api.patchThread).toHaveBeenLastCalledWith("a1", "t1", {
        project_id: null,
      }),
    );
  });

  it("filters groups by name or folder", async () => {
    render(<ProjectChip agentId="a1" threadId={null} />);
    const menu = await openMenu();
    await within(menu).findByText("Claw");
    fireEvent.change(within(menu).getByLabelText("chat.projects.search"), {
      target: { value: "ada/claw" },
    });
    expect(within(menu).getByText("Claw")).toBeInTheDocument();
    expect(within(menu).queryByText("Report")).toBeNull();
  });

  it("reuses the group already linked to a picked folder", async () => {
    api.picker.mockResolvedValue("/Users/ada/Claw/");
    render(<ProjectChip agentId="a1" threadId={null} />);
    const menu = await openMenu();
    await within(menu).findByText("Claw");
    fireEvent.click(within(menu).getByText("chat.projects.pickFolder"));
    await waitFor(() => expect(getDraftProjectId()).toBe("p1"));
    expect(api.create).not.toHaveBeenCalled();
  });

  it("creates a group named after a new folder", async () => {
    api.picker.mockResolvedValue("/Users/ada/Report");
    api.create.mockResolvedValue({
      ...report,
      project_id: "p3",
      name: "Report (2)",
      folder: "/Users/ada/Report",
    });
    render(<ProjectChip agentId="a1" threadId={null} />);
    const menu = await openMenu();
    await within(menu).findByText("Claw");
    fireEvent.click(within(menu).getByText("chat.projects.pickFolder"));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        name: "Report (2)",
        folder: "/Users/ada/Report",
      }),
    );
    await waitFor(() => expect(getDraftProjectId()).toBe("p3"));
  });

  it("is read-only on a conversation someone else started", async () => {
    setDraftProjectId(null);
    render(
      <ProjectChip agentId="a1" threadId="t1" projectId="p1" owned={false} />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("composer-project-chip")).toHaveTextContent(
        "Claw",
      ),
    );
    fireEvent.click(screen.getByTestId("composer-project-chip"));
    expect(screen.queryByTestId("project-menu")).toBeNull();
  });
});

describe("uniqueProjectName", () => {
  it("adds a counter only when the name is taken", () => {
    expect(uniqueProjectName("New", [claw])).toBe("New");
    expect(
      uniqueProjectName("Claw", [claw, { ...report, name: "Claw (2)" }]),
    ).toBe("Claw (3)");
  });
});
