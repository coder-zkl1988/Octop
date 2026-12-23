import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../hooks/useChat";
import { ChatAgentProfileProvider } from "../ChatAgentProfileContext";
import { TurnProcessBlocks } from "./TurnProcessBlocks";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { name?: string; defaultValue?: string }) =>
      key === "chat.teamHostHover"
        ? `[${opts?.name ?? ""}] 主持人`
        : key === "chat.teamHostRole"
        ? opts?.defaultValue ?? "主持人"
        : key,
    i18n: { exists: () => false },
  }),
}));

vi.mock("../../../context/AgentContext", () => ({
  useAgent: () => ({
    activeAgent: {
      agent_id: "host",
      name: "主持团队",
      kind: "team",
      icon_name: "bot",
    },
    agents: [
      {
        agent_id: "host",
        name: "主持团队",
        kind: "team",
        icon_name: "bot",
      },
      {
        agent_id: "doctor",
        name: "临床辅助专家",
        icon_name: "sparkles",
      },
    ],
  }),
}));

function toolMessage(speaker?: string): ChatMessage {
  return {
    id: "tool-1",
    role: "assistant",
    content: "",
    status: "done",
    timestamp: Date.now(),
    speakerAgentId: speaker,
    toolData: { name: "ask_agent", arguments: "{}" },
  };
}

function splitWithTool(speaker?: string) {
  const tool = toolMessage(speaker);
  return {
    tools: [tool],
    thinkings: [],
    processSteps: [{ kind: "tool" as const, message: tool }],
    answerMessage: null,
  };
}

describe("TurnProcessBlocks team speaker chrome", () => {
  it("labels the host process avatar as team host and shows host name + role", () => {
    render(
      <ChatAgentProfileProvider canOpen onOpen={vi.fn()} isTeam>
        <TurnProcessBlocks
          split={splitWithTool("host")}
          isStreaming={false}
          hideToolMedia
          agentId="host"
          showAvatar
        />
      </ChatAgentProfileProvider>,
    );
    expect(
      screen.getByRole("button", { name: "[主持团队] 主持人" }),
    ).toBeInTheDocument();
    expect(screen.getByText("主持团队")).toBeInTheDocument();
    expect(screen.getByText("主持人")).toBeInTheDocument();
  });

  it("opens the member profile and displays the member name from the process row", () => {
    const onOpen = vi.fn();
    render(
      <ChatAgentProfileProvider canOpen onOpen={onOpen} isTeam>
        <TurnProcessBlocks
          split={splitWithTool("doctor")}
          isStreaming={false}
          hideToolMedia
          agentId="doctor"
          showAvatar
        />
      </ChatAgentProfileProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "临床辅助专家" }));
    expect(onOpen).toHaveBeenCalledWith("doctor");
    expect(screen.getByText("临床辅助专家")).toBeInTheDocument();
    expect(screen.queryByText("主持人")).not.toBeInTheDocument();
  });
});
