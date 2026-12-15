import { fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import zh from "../../../locales/zh.json";
import { COLLAPSE_THINKING_SOLO_KEY } from "../hooks/useCollapseThinking";
import type { ChatMessage } from "../hooks/useChat";
import AssistantTurnView from "./AssistantTurnView";
import MessageList from "./MessageList";

vi.unmock("react-i18next");
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../../../hooks/useServerTimezone", () => ({
  useServerTimezone: () => "UTC",
}));
vi.mock("../../../context/VoiceOutputContext", () => ({
  useVoiceOutputContext: () => ({ speakingId: null, speak: vi.fn() }),
}));
vi.mock("../../../components/Markdown/LazyMarkdown", () => ({
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

function message(id: string, fields: Partial<ChatMessage>): ChatMessage {
  return {
    id,
    role: "assistant",
    status: "done",
    timestamp: 1,
    content: "",
    ...fields,
  };
}
const thought = (n: number) =>
  message("thought-" + n, { type: "reasoning", content: "记录 " + n });
const tool = (n: number, name = "read_file") =>
  message("tool-" + n, {
    toolData: {
      name,
      arguments: '{"path":"docs/example.md"}',
      output: "结果 " + n,
    },
  });
const answer = message("answer", { content: "本周排期草案" });
const activity = () => screen.getByRole("button", { name: /执行过程/ });

describe("Tabby conversation activity", () => {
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
    vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it("shows one row before the answer and lazily opens individual steps in order", () => {
    const messages = [
      thought(1),
      tool(1),
      tool(2),
      thought(2),
      tool(3, "ls"),
      thought(3),
      tool(4),
      tool(5),
      thought(4),
      tool(6, "current_time"),
      thought(5),
      tool(7, "ask_user_question"),
      thought(6),
      answer,
    ];
    render(<AssistantTurnView messages={messages} />);
    expect(activity()).toHaveAccessibleName(/6 段思考 · 7 次工具调用/);
    expect(activity()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(answer.content)).toBeVisible();
    expect(screen.queryByText("读取文件")).not.toBeInTheDocument();
    expect(screen.queryByText("思考过程")).not.toBeInTheDocument();
    fireEvent.click(activity());
    const thoughts = screen.getAllByText("思考过程");
    const reads = screen.getAllByText("读取文件");
    expect(reads).toHaveLength(4);
    expect(screen.getAllByText("example.md").length).toBeGreaterThan(1);
    expect(screen.queryByText(/docs\//)).not.toBeInTheDocument();
    expect(thoughts).toHaveLength(6);
    expect(
      reads[1].compareDocumentPosition(thoughts[1]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(thoughts[1]);
    expect(screen.getByText("记录 2")).toBeVisible();
    expect(screen.queryByText("记录 1")).not.toBeInTheDocument();
    fireEvent.click(reads[0]);
    expect(screen.getByText("结果 1")).toBeVisible();
    fireEvent.click(activity());
    expect(screen.queryByText("结果 1")).not.toBeInTheDocument();
    expect(screen.getByText(answer.content)).toBeVisible();
  });

  it("keeps the live tool name visible without its arguments and holds manual expansion until completion", () => {
    const running = message("t", {
      status: "streaming",
      toolData: {
        name: "call_deferred_tool",
        arguments: '{"name":"read_file","path":"example.md"}',
      },
    });
    const { rerender } = render(
      <AssistantTurnView messages={[thought(1), running]} isTurnInProgress />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "正在执行「读取文件」",
    );
    expect(screen.queryByText(/example.md/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /正在执行/ }));
    rerender(
      <AssistantTurnView messages={[thought(1), tool(1)]} isTurnInProgress />,
    );
    expect(screen.getByText("整理结果中")).toBeVisible();
    expect(screen.getByText("读取文件")).toBeVisible();
    rerender(<AssistantTurnView messages={[thought(1), tool(1), answer]} />);
    expect(activity()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("整理结果中")).not.toBeInTheDocument();
    expect(screen.getByText(answer.content)).toBeVisible();
  });

  it("honors detailed streaming and folds history even when detailed mode was selected", () => {
    localStorage.setItem(COLLAPSE_THINKING_SOLO_KEY, "false");
    const messages = [thought(1), tool(1)];
    const { rerender } = render(
      <AssistantTurnView messages={messages} isTurnInProgress />,
    );
    expect(screen.getByText("记录 1")).toBeVisible();
    expect(screen.getByText("读取文件")).toBeVisible();
    rerender(<AssistantTurnView messages={[...messages, answer]} />);
    expect(activity()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("记录 1")).not.toBeInTheDocument();
  });

  it("does not add a wrapper to plain answers or nest two disclosures for one thought", () => {
    const { rerender } = render(<AssistantTurnView messages={[answer]} />);
    expect(screen.queryByText("执行过程")).not.toBeInTheDocument();
    rerender(<AssistantTurnView messages={[thought(1), answer]} />);
    fireEvent.click(screen.getByRole("button", { name: "思考过程" }));
    expect(screen.getByText("记录 1")).toBeVisible();
    expect(screen.getAllByText("思考过程")).toHaveLength(1);
  });

  it("surfaces failed calls in the closed summary and in the tool row", () => {
    const failed = message("failed", {
      status: "error",
      toolData: { name: "read_file", output: "读取异常" },
    });
    render(<AssistantTurnView messages={[thought(1), failed, answer]} />);
    expect(activity()).toHaveTextContent("1 次失败");
    fireEvent.click(activity());
    expect(screen.getByText("调用失败")).toBeVisible();
    expect(screen.queryByText("已完成")).not.toBeInTheDocument();
  });

  it("leaves both the approval and the preceding answer outside the disclosure", () => {
    const approval = message("approval", {
      hitlData: {
        pending_id: "approval-1",
        action_requests: [{ name: "write_file", args: { path: "example.md" } }],
      },
    });
    render(
      <AssistantTurnView
        messages={[thought(1), tool(1), answer, approval]}
        isTurnInProgress
      />,
    );
    expect(activity()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(answer.content)).toBeVisible();
    expect(screen.getByText("需要确认这次操作")).toBeVisible();
    expect(screen.queryByText("整理结果中")).not.toBeInTheDocument();
  });

  it("keeps ACP actions clickable outside both folds and counts pinned calls once", () => {
    const onSelect = vi.fn();
    const prompt = message("acp", {
      toolData: {
        name: "acp_runner",
        output:
          "[permission_required] 确认操作\n- 允许一次 (id=once)\n- 拒绝 (id=no)",
      },
    });
    render(
      <AssistantTurnView
        messages={[thought(1), tool(1), prompt]}
        onAcpPermissionSelect={onSelect}
      />,
    );
    expect(activity()).toHaveTextContent("2 次工具调用");
    fireEvent.click(screen.getByRole("button", { name: "允许一次" }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.stringContaining('message="once"'),
    );
    fireEvent.click(activity());
    expect(screen.getAllByRole("button", { name: "允许一次" })).toHaveLength(1);
  });

  it("opens a single completed tool directly and distinguishes missing from empty output", () => {
    const { rerender } = render(
      <AssistantTurnView messages={[tool(1), answer]} />,
    );
    expect(screen.queryByText("执行过程")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("读取文件"));
    expect(screen.getByText("结果 1")).toBeVisible();
    const stopped = message("stopped", { toolData: { name: "read_file" } });
    rerender(<AssistantTurnView messages={[thought(1), stopped]} />);
    expect(activity()).toHaveTextContent("已停止");
    const empty = message("empty", {
      status: "streaming",
      toolData: { name: "read_file", output: "" },
    });
    rerender(
      <AssistantTurnView messages={[thought(1), empty]} isTurnInProgress />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("整理结果中");
    expect(screen.queryByText("已停止")).not.toBeInTheDocument();
  });

  it("keeps plugin output visible when all ordinary tool rows are folded", () => {
    const pinned = message("rich", {
      toolData: {
        name: "get_server_status",
        output: JSON.stringify({
          octop_ui: { renderer: "server_status_card" },
          data: { ok: true },
          text: "运行状态可用",
        }),
      },
    });
    render(<AssistantTurnView messages={[thought(1), pinned, answer]} />);
    expect(activity()).toHaveTextContent("1 次工具调用");
    expect(screen.getByText("运行状态可用")).toBeVisible();
    fireEvent.click(activity());
    expect(screen.getAllByText("运行状态可用")).toHaveLength(1);
    expect(screen.getByText("记录 1")).toBeVisible();
  });

  it("preserves a manually opened first thought when the first tool arrives", () => {
    const first = thought(1);
    const { rerender } = render(
      <MessageList
        messages={[{ ...first, status: "streaming" }]}
        isStreaming
      />,
    );
    const summary = screen.getByRole("button", { name: /深度思考中/ });
    fireEvent.click(summary);
    expect(screen.getByText("记录 1")).toBeVisible();
    rerender(<MessageList messages={[first, tool(1)]} isStreaming />);
    expect(summary).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("记录 1")).toBeVisible();
    expect(screen.getByText("读取文件")).toBeVisible();
  });
});
