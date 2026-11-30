import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OctopCronRow } from "../../../api/types";

const api = vi.hoisted(() => ({
  settings: vi.fn(),
  list: vi.fn(),
  listMine: vi.fn(),
  patch: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  runNow: vi.fn(),
}));
vi.mock("../../../api/modules/cronjob", () => ({ octopCronApi: api }));
// A stable `t`, like i18next's: a new one per render would refetch forever.
const translate = vi.hoisted(() => (key: string) => key);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate }),
}));
vi.mock("@/utils/antdMessage", () => ({
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
const agentState = vi.hoisted(() => ({
  agents: [] as Array<Record<string, unknown>>,
}));
vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => agentState,
}));
agentState.agents.push(
  { agent_id: "A1", name: "小通", is_owner: true },
  { agent_id: "A2", name: "运营", is_owner: true },
  { agent_id: "bridge:c1:R1", name: "远程", is_owner: true, bridge: true },
  { agent_id: "S1", name: "共享", is_owner: false, is_shared: true },
);

import { ALL_EXPERTS, jobAgentId, useCronJobs } from "./useCronJobs";

function row(id: string, agentId: string): OctopCronRow {
  return {
    id,
    name: id,
    agent_id: agentId,
    trigger: "cron:0 9 * * *",
    prompt: id,
    session_key: "",
    fresh_thread: false,
    enabled: true,
    task_type: "agent",
    model: null,
    last_run_at: null,
    last_status: null,
    last_error: null,
  };
}

describe("useCronJobs scopes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.settings.mockResolvedValue({ timezone: "Asia/Shanghai" });
  });

  it("merges my local jobs with each remote expert's jobs", async () => {
    api.listMine.mockResolvedValue([row("c1", "A1"), row("c2", "A2")]);
    // A peer reports its own agent id; the list keeps the shadow id.
    api.list.mockResolvedValue([row("c3", "PEER_LOCAL_ID")]);

    const { result } = renderHook(() => useCronJobs(ALL_EXPERTS));

    await waitFor(() => expect(result.current.jobs).toHaveLength(3));
    expect(api.list).toHaveBeenCalledWith("bridge:c1:R1");
    expect(result.current.jobs.map(jobAgentId)).toEqual([
      "A1",
      "A2",
      "bridge:c1:R1",
    ]);
  });

  it("sends changes to the job's own expert from 全部专家", async () => {
    api.listMine.mockResolvedValue([row("c2", "A2")]);
    api.list.mockResolvedValue([]);
    api.patch.mockResolvedValue({ ...row("c2", "A2"), enabled: false });

    const { result } = renderHook(() => useCronJobs(ALL_EXPERTS));
    await waitFor(() => expect(result.current.jobs).toHaveLength(1));

    await act(async () => {
      await result.current.toggleEnabled(result.current.jobs[0]);
    });
    expect(api.patch).toHaveBeenCalledWith("A2", "c2", { enabled: false });
  });

  it("lists one expert when one is picked", async () => {
    api.list.mockResolvedValue([row("c1", "A1")]);

    const { result } = renderHook(() => useCronJobs("A1"));

    await waitFor(() => expect(result.current.jobs).toHaveLength(1));
    expect(api.listMine).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledWith("A1");
  });

  it("does not list a shared expert I only use", async () => {
    const { result } = renderHook(() => useCronJobs("S1"));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.canManageJobs).toBe(false);
    expect(api.list).not.toHaveBeenCalled();
  });
});
