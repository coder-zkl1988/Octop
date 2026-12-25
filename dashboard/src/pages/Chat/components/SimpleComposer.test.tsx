import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ChatInput, { type ChatInputHandle } from "./ChatInput";
import WelcomeScreen from "./WelcomeScreen";
import ContextWindowRing from "./ContextWindowRing";

vi.mock("../../../utils/enterpriseShell", () => ({
  isEnterpriseDesktopShell: () => true,
}));
vi.mock("../../../hooks/useVoiceInput", () => ({
  isSttAvailable: () => false,
  useVoiceInput: () => ({
    recording: false,
    transcribing: false,
    realtime: false,
  }),
}));
vi.mock("../../../hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], labelFor: vi.fn() }),
}));
vi.mock("../../../hooks/useServerUploadLimit", () => ({
  useServerUploadLimit: () => ({ maxUploadBytes: 1024, maxUploadMb: 1 }),
}));
vi.mock("../../../api/modules/preferences", () => ({
  preferencesApi: { get: async () => ({ preferred_model: null }) },
}));
const mobile = vi.hoisted(() => vi.fn(() => false));
vi.mock("../../../hooks/useIsMobile", () => ({ useIsMobile: mobile }));

function renderComposer(locked = false) {
  const onModelChange = vi.fn();
  const onSend = vi.fn();
  const ref = createRef<ChatInputHandle>();
  const result = render(
    <MemoryRouter>
      <WelcomeScreen
        templateName="agency-finance-invoice-manager"
        quickCards={[
          {
            title: "invoice",
            description: "check",
            prompt: "check",
            color: "",
          },
        ]}
        onPromptClick={(prompt, options) => {
          if (options?.prefill) ref.current?.setPrefillText(prompt, true);
          else onSend(prompt);
        }}
      />
      <ChatInput
        ref={ref}
        agentId="example"
        showPeekingMascot
        isStreaming={false}
        onSend={onSend}
        onCancel={vi.fn()}
        onNewChat={vi.fn()}
        onModelChange={onModelChange}
        availableModels={[
          {
            provider_id: 1,
            provider_name: "Demo",
            provider_kind: "openai",
            model: "mock-model",
            name: "Test",
            context_window: 128000,
          },
        ]}
        onConversationModeChange={vi.fn()}
        lockThreadSettings={locked}
        workspaceChip={<button>Workspace</button>}
        availableKnowledgeBases={[]}
        onKnowledgeBaseIdsChange={vi.fn()}
        availableSkills={[]}
        availableExperts={[{ agent_id: "s", name: "Sam" }]}
      />
    </MemoryRouter>,
  );
  return { ...result, onModelChange, onSend };
}

describe("Tabby simple composer", () => {
  it.each([false, true])(
    "keeps files, model and empty usage accessible (mobile %s)",
    async (value) => {
      mobile.mockReturnValue(value);
      const { container } = renderComposer();
      const input =
        container.querySelector<HTMLInputElement>('input[type="file"]')!;
      const mascot = container.querySelector('img[src*="tabby-wave"]');
      if (value) expect(mascot).toBeNull();
      else expect(mascot).toHaveAttribute("aria-hidden", "true");
      const open = vi.spyOn(input, "click");
      fireEvent.click(screen.getByTestId("composer-plus"));
      fireEvent.click(await screen.findByTestId("composer-plus-upload"));
      fireEvent.click(await screen.findByText("chat.composerLocalFiles"));
      expect(open).toHaveBeenCalledOnce();
      expect(screen.getByTestId("composer-model-chip")).toBeEnabled();
      const usage = screen.getByText("0%");
      fireEvent.click(usage);
      expect(
        await screen.findByText("chat.composerEmptyUsage"),
      ).toBeInTheDocument();
      expect(screen.queryByTestId("composer-mode-chip")).toBeNull();
      expect(screen.queryByTestId("composer-context-chip")).toBeNull();
      expect(screen.queryByTestId("composer-skill")).toBeNull();
      expect(screen.queryByTestId("composer-expert")).toBeNull();
      expect(
        within(screen.getByTestId("composer-footer")).getByText("Workspace"),
      ).toBeInTheDocument();
    },
  );
  it("keeps the draft while the expanded editor takes the mascot's space", () => {
    mobile.mockReturnValue(false);
    const { container } = renderComposer();
    const edit = screen.getByRole("textbox");
    fireEvent.change(edit, { target: { value: "计划草稿" } });
    fireEvent.click(
      screen.getByRole("button", { name: "chat.composerExpand" }),
    );
    expect(container.querySelector('img[src*="tabby-wave"]')).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "chat.composerCollapse" }),
    );
    expect(container.querySelector('img[src*="tabby-wave"]')).toBeVisible();
    expect(edit).toHaveValue("计划草稿");
  });
  it("keeps the branded greeting and quick actions accessible by text", () => {
    const pick = vi.fn();
    render(
      <WelcomeScreen
        templateName="agency-marketing-xiaohongshu-operator"
        quickCards={[]}
        onPromptClick={pick}
      />,
    );
    expect(screen.getByRole("heading")).toHaveTextContent("Tabby，我帮你");
    const actions = ["xhsWeek", "xhsDraft", "xhsReview"];
    for (const key of actions) {
      const button = screen.getByRole("button", {
        name: `chat.starterTasks.${key}.label`,
      });
      expect(button.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
      fireEvent.click(button);
      expect(pick).toHaveBeenLastCalledWith(`chat.starterTasks.${key}.prompt`, {
        prefill: true,
      });
    }
  });
  it("retains the model picker and honors shared thread settings", async () => {
    mobile.mockReturnValue(false);
    const { onModelChange, unmount } = renderComposer();
    fireEvent.click(screen.getByTestId("composer-model-chip"));
    expect(
      await screen.findByRole("group", { name: "Demo" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Test"));
    expect(onModelChange).toHaveBeenCalledWith("Demo/mock-model");
    unmount();
    renderComposer(true);
    expect(screen.getByTestId("composer-model-chip")).toBeDisabled();
  });
  it("groups the plus menu: inputs first, then mode, experts and skills", async () => {
    mobile.mockReturnValue(false);
    renderComposer();
    const plus = screen.getByTestId("composer-plus");
    expect(plus).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(plus);
    const menu = await screen.findByRole("menu");
    expect(plus).toHaveAttribute("aria-expanded", "true");
    const rows = within(menu)
      .getAllByRole("button")
      .map((row) => row.getAttribute("data-testid"));
    expect(rows).toEqual([
      "composer-plus-upload",
      "composer-plus-shortcut",
      "composer-plus-mode",
      "composer-plus-expert",
      "composer-plus-skill",
    ]);
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
    // Workspace stays on the tray under the card, not in the menu.
    expect(within(menu).queryByText("Workspace")).toBeNull();

    fireEvent.click(screen.getByTestId("composer-plus-upload"));
    expect(
      await screen.findByText("chat.composerLocalFiles"),
    ).toBeInTheDocument();
    expect(screen.getByText("upload.folder")).toBeInTheDocument();
    fireEvent.click(screen.getByText("chat.composerLibrary"));
    expect(screen.queryByText("chat.composerLocalFiles")).toBeNull();
    expect(screen.getByTestId("composer-plus-upload")).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
  it("opens a submenu when its row is hovered", async () => {
    mobile.mockReturnValue(false);
    renderComposer();
    fireEvent.click(screen.getByTestId("composer-plus"));
    fireEvent.mouseEnter(await screen.findByTestId("composer-plus-expert"));
    expect(await screen.findByText("Sam")).toBeInTheDocument();
    expect(screen.getByTestId("composer-plus-panel")).toBeInTheDocument();
  });
  it("sends with an icon-only round button", () => {
    mobile.mockReturnValue(false);
    renderComposer();
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toHaveTextContent("");
    expect(send.querySelector("svg.lucide-arrow-up")).not.toBeNull();
  });
  it("fills an editable starter, preserving text written by the user", () => {
    const { onSend } = renderComposer();
    const input = screen.getByRole("textbox");
    const starter = screen.getByText("chat.starterTasks.duplicates.label");
    fireEvent.click(starter);
    expect(input).toHaveValue("chat.starterTasks.duplicates.prompt");
    fireEvent.click(screen.getByText("chat.starterTasks.expenses.label"));
    expect(input).toHaveValue("chat.starterTasks.expenses.prompt");
    fireEvent.change(input, { target: { value: "Q2" } });
    fireEvent.click(starter);
    expect(input).toHaveValue("Q2\n\nchat.starterTasks.duplicates.prompt");
    expect(onSend).not.toHaveBeenCalled();
  });
  it("prefills team routing and keeps custom quick cards accessible", async () => {
    const pick = vi.fn();
    render(
      <WelcomeScreen
        isTeam
        templateName="agency-finance-invoice-manager"
        onPromptClick={pick}
        quickCards={["first", "second", "third", "custom"].map((title) => ({
          title,
          description: "",
          prompt: title,
          color: "",
          expertName: "Alex Lee",
        }))}
      />,
    );
    fireEvent.click(screen.getByText("chat.composerMoreExamples"));
    fireEvent.click(await screen.findByText("custom"));
    expect(pick).toHaveBeenCalledWith("@Alex-Lee custom", { prefill: true });
  });
  it("displays percentages for low and high context usage", () => {
    const { rerender } = render(
      <ContextWindowRing alwaysVisible usedTokens={1} maxTokens={1000} />,
    );
    expect(screen.getByText("1%")).toBeInTheDocument();
    rerender(
      <ContextWindowRing alwaysVisible usedTokens={876} maxTokens={1000} />,
    );
    expect(screen.getByText("88%")).toBeInTheDocument();
  });
});
