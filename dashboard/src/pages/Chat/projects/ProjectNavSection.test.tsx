import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), threads: vi.fn() }));

vi.mock("../../../api/modules/projects", () => ({
  projectsApi: { list: api.list, threads: api.threads },
}));

import ProjectNavSection from "./ProjectNavSection";
import {
  getDraftProjectId,
  notifyProjectThreadsChanged,
  resetProjectStoreForTests,
} from "./projectStore";

beforeEach(() => {
  localStorage.clear();
  api.list.mockReset().mockResolvedValue([
    {
      project_id: "p1",
      name: "Claw",
      folder: "/Users/ada/Claw",
      created_at: 1,
      updated_at: 1,
    },
  ]);
  api.threads.mockReset().mockResolvedValue([
    {
      thread_id: "t1",
      agent_id: "writer",
      title: "周报",
      last_active: 0,
      created_at: 0,
      pinned: false,
    },
    {
      thread_id: "t2",
      agent_id: "gone",
      title: "Hidden",
      last_active: 0,
      created_at: 0,
      pinned: false,
    },
  ]);
  resetProjectStoreForTests();
});

describe("ProjectNavSection", () => {
  it("expands a group into its conversations across experts", async () => {
    const onSelect = vi.fn();
    render(
      <ProjectNavSection
        activeThreadId={null}
        activeAgentId="writer"
        visibleAgentIds={new Set(["writer"])}
        onSelect={onSelect}
        onNewChat={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByText("Claw"));
    fireEvent.click(await screen.findByText("周报"));
    expect(onSelect).toHaveBeenCalledWith("t1", "writer");
    // A conversation on an expert this user can no longer open stays hidden.
    expect(screen.queryByText("Hidden")).toBeNull();
    expect(api.threads).toHaveBeenCalledTimes(1);
    notifyProjectThreadsChanged();
    await vi.waitFor(() => expect(api.threads).toHaveBeenCalledTimes(2));
  });

  it("starts a new conversation filed under the group", async () => {
    const onNewChat = vi.fn();
    render(
      <ProjectNavSection
        activeThreadId={null}
        activeAgentId="writer"
        visibleAgentIds={new Set(["writer"])}
        onSelect={vi.fn()}
        onNewChat={onNewChat}
      />,
    );
    await screen.findByText("Claw");
    fireEvent.click(screen.getByLabelText("更多"));
    fireEvent.click(await screen.findByText("chat.projects.newChat"));
    expect(getDraftProjectId()).toBe("p1");
    expect(onNewChat).toHaveBeenCalledWith("writer");
  });
});
