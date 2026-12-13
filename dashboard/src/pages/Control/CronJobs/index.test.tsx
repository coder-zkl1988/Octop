import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopAgent } from "../../../context/AgentContext";

const state = vi.hoisted(() => ({
  activeAgentId: null as string | null,
  lastScope: null as string | null,
}));
const agents = [
  { agent_id: "writer", name: "Writer", kind: "expert", is_owner: true },
  { agent_id: "crew", name: "Research team", kind: "team", is_owner: true },
  {
    agent_id: "shared",
    name: "Shared team",
    kind: "team",
    is_owner: false,
    is_shared: true,
  },
] as OctopAgent[];

vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => ({
    agents,
    activeAgentId: state.activeAgentId,
    activeAgent: agents.find((agent) => agent.agent_id === state.activeAgentId),
    loading: false,
    setActiveAgent: (id: string) => {
      state.activeAgentId = id;
    },
  }),
}));

vi.mock("./useTaskExamples", () => ({ useTaskExamples: () => [] }));
vi.mock("../../../components/RemoteDisconnectBanner", () => ({
  default: () => null,
}));
vi.mock("../../../components/EmptyState", () => ({
  OctopEmptyMascot: () => null,
}));
vi.mock("./components", () => ({
  createColumns: () => [],
  CronJobCard: () => null,
  ExecuteNowModal: () => null,
  JobDrawer: () => null,
  JobDetailDrawer: () => null,
  RunHistoryDrawer: () => null,
  useCronJobs: (scope: string | null) => {
    state.lastScope = scope;
    return {
      jobs: [],
      canManageJobs: true,
      loading: false,
      listRefreshing: false,
      listStale: false,
      cronTimezone: "Asia/Shanghai",
    };
  },
}));

import CronJobsPage from "./index";

describe("cron task scope picker", () => {
  beforeEach(() => {
    state.activeAgentId = null;
    state.lastScope = null;
  });

  it.each([null, "writer", "crew"])(
    "allows selecting an owned team from activeAgentId %s while hiding shared teams",
    (initialScope) => {
      state.activeAgentId = initialScope;
      render(
        <MemoryRouter>
          <CronJobsPage />
        </MemoryRouter>,
      );

      expect(screen.getByText("cronJobs.noJobs")).toBeInTheDocument();
      expect(
        screen.queryByText("cronJobs.noAgentSelected"),
      ).not.toBeInTheDocument();

      const combobox = screen.getByRole("combobox", {
        name: "cronJobs.col.expert",
      });
      fireEvent.mouseDown(combobox);

      expect(
        screen.getByRole("option", { name: "Writer" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("option", { name: "Research team" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Shared team")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("option", { name: "Research team" }));
      expect(state.lastScope).toBe("crew");
      expect(screen.getByText("cronJobs.noJobs")).toBeInTheDocument();
      expect(
        screen.queryByText("cronJobs.noAgentSelected"),
      ).not.toBeInTheDocument();
    },
  );
});
