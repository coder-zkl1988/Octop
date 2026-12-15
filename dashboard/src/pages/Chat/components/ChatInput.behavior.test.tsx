import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi } from "vitest";
import { uploadFile, type UploadResponse } from "../../../api/modules/upload";
import { textAssistApi } from "../../../api/modules/textAssist";
import ChatInput from "./ChatInput";

vi.mock("../../../hooks/useVoiceInput", () => ({
  isSttAvailable: () => false,
  useVoiceInput: () => ({
    recording: false,
    transcribing: false,
    realtime: false,
    start: vi.fn(),
    stop: vi.fn(),
    toggle: vi.fn(),
  }),
}));
vi.mock("../../../api/modules/upload", () => ({ uploadFile: vi.fn() }));
vi.mock("../../../hooks/useServerUploadLimit", () => ({
  useServerUploadLimit: () => ({ maxUploadBytes: 1024, maxUploadMb: 1 }),
}));
vi.mock("../../../hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], labelFor: vi.fn() }),
}));
vi.mock("../../../api/modules/textAssist", () => ({
  textAssistApi: { assist: vi.fn() },
}));
vi.mock("../../../hooks/useIsMobile", () => ({ useIsMobile: () => false }));

function composer(
  state: { isStreaming?: boolean; isTeam?: boolean; holdSend?: boolean } = {},
) {
  const onSend = vi.fn(),
    onQueue = vi.fn().mockReturnValue("ok"),
    onCancel = vi.fn();
  const view = render(
    <MemoryRouter>
      <ChatInput
        agentId="test"
        isStreaming={false}
        {...state}
        onSend={onSend}
        onQueue={onQueue}
        onCancel={onCancel}
        onNewChat={vi.fn()}
      />
    </MemoryRouter>,
  );
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: "Summarize the report" } });
  return { input, view, onSend, onQueue, onCancel };
}

describe("composer interactions", () => {
  it("holds Enter and clicks during a pending upload, then sends the file with the draft", async () => {
    let finish!: (value: UploadResponse) => void;
    vi.mocked(uploadFile).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { input, view, onSend } = composer();
    fireEvent.change(view.container.querySelector('input[type="file"]')!, {
      target: {
        files: [new File(["a"], "report.txt", { type: "text/plain" })],
      },
    });
    const button = screen.getByRole("button", {
      name: "chat.composerWaitUpload",
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(input).toHaveValue("Summarize the report");
    await act(async () =>
      finish({
        path: "inbound/report.txt",
        workspace_path: "inbound/report.txt",
        filename: "report.txt",
        media_type: "text/plain",
        url: "",
        access_url: "/files/report.txt",
      }),
    );
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("Summarize the report", [
      expect.objectContaining({ filename: "report.txt" }),
    ]);
  });

  it.each([
    [{ isStreaming: true }, true],
    [{ isTeam: true, isStreaming: true }, false],
    [{ isTeam: true, holdSend: true }, true],
  ] as const)("keeps stop independent from sending for %o", (state, queued) => {
    const { input, onSend, onQueue, onCancel } = composer(state);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(input).toHaveValue("Summarize the report");
    fireEvent.click(
      screen.getByRole("button", {
        name: queued ? "chat.queue.action" : "Send",
      }),
    );
    expect(onQueue).toHaveBeenCalledTimes(queued ? 1 : 0);
    expect(onSend).toHaveBeenCalledTimes(queued ? 0 : 1);
  });

  it("keeps the same draft and caret through expansion, Enter and Escape", () => {
    const { input, onSend } = composer();
    input.setSelectionRange(2, 2);
    fireEvent.click(
      screen.getByRole("button", { name: "chat.composerExpand" }),
    );
    expect(input.selectionStart).toBe(2);
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("Summarize the report");
    fireEvent.click(
      screen.getByRole("button", { name: "chat.composerExpand" }),
    );
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(onSend).toHaveBeenCalledOnce();
    expect(input).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "chat.composerExpand" }),
    ).toBeInTheDocument();
  });

  it("does not overwrite continued typing with a late polish result", async () => {
    let finish!: (value: { text: string }) => void;
    vi.mocked(textAssistApi.assist).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { input } = composer();
    fireEvent.click(
      screen.getByRole("button", { name: "chat.polish.tooltip" }),
    );
    fireEvent.change(input, { target: { value: "New draft" } });
    await act(async () => finish({ text: "Old result" }));
    expect(input).toHaveValue("New draft");
  });
});
