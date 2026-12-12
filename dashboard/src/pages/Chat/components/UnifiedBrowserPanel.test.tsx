import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";
import type {
  DesktopEmbeddedBrowserBridge,
  DesktopEmbeddedBrowserPickedElement,
  DesktopEmbeddedBrowserState,
} from "../../../utils/desktopBridge";
import {
  dataUrlToPngFile,
  formatPickedElementPrompt,
} from "../utils/formatPickedElement";
import UnifiedBrowserPanel from "./UnifiedBrowserPanel";

vi.mock("../../../components/BrowserWorkspace", () => ({
  default: () => <div data-testid="mock-cloud-browser">Cloud Browser</div>,
}));

function makeBridge() {
  let stateListener: ((st: DesktopEmbeddedBrowserState) => void) | null = null;
  let pickedListener:
    | ((el: DesktopEmbeddedBrowserPickedElement) => void)
    | null = null;

  const state: DesktopEmbeddedBrowserState = {
    url: "",
    title: "",
    canGoBack: false,
    canGoForward: false,
    isLoading: false,
    inspecting: false,
    visible: false,
    error: null,
  };

  const bridge: DesktopEmbeddedBrowserBridge = {
    show: vi.fn(async ({ url }) => {
      if (url === "javascript:alert(1)") {
        state.error = "INVALID_URL";
        stateListener?.({ ...state });
        return { ...state };
      }
      if (url) {
        state.url = url;
        state.error = null;
      }
      state.visible = true;
      stateListener?.({ ...state });
      return { ...state };
    }),
    hide: vi.fn(() => {
      state.visible = false;
    }),
    setBounds: vi.fn(),
    navigate: vi.fn(async (url) => {
      state.url = url;
      stateListener?.({ ...state });
      return { ...state };
    }),
    back: vi.fn(async () => ({ ...state })),
    forward: vi.fn(async () => ({ ...state })),
    reload: vi.fn(async () => {
      state.error = null;
      stateListener?.({ ...state });
      return { ...state };
    }),
    stop: vi.fn(async () => ({ ...state })),
    openExternal: vi.fn(async () => {}),
    openDevTools: vi.fn(async () => {}),
    setInspectMode: vi.fn(async (enabled) => {
      state.inspecting = enabled;
      stateListener?.({ ...state });
      return { ...state };
    }),
    getState: vi.fn(async () => ({ ...state })),
    destroy: vi.fn(async () => {}),
    onState: vi.fn((cb) => {
      stateListener = cb;
      return () => {
        stateListener = null;
      };
    }),
    onElementPicked: vi.fn((cb) => {
      pickedListener = cb;
      return () => {
        pickedListener = null;
      };
    }),
  };

  return {
    bridge,
    emitPicked: (el: DesktopEmbeddedBrowserPickedElement) => {
      pickedListener?.(el);
    },
  };
}

describe("formatPickedElement helpers", () => {
  it("formats element selector, framework source, styles, and text cleanly", () => {
    const t = ((_key: string, fallback?: string) =>
      fallback ?? _key) as unknown as TFunction;
    const text = formatPickedElementPrompt(
      {
        pageUrl: "http://localhost:5173/home",
        pageTitle: "Demo App",
        tagName: "button",
        id: "save-btn",
        className: "primary-btn",
        selector: "#save-btn",
        domPath: "main > form > button#save-btn",
        text: "保存设置",
        outerHtml:
          '<button id="save-btn" class="primary-btn">保存设置</button>',
        rect: { x: 100, y: 200, width: 120, height: 36 },
        styles: {
          color: "rgb(255, 255, 255)",
          backgroundColor: "rgba(0, 0, 0, 0)",
          fontSize: "14px",
          borderRadius: "8px",
        },
        framework: {
          kind: "react",
          componentName: "SettingsForm",
          sourceFile: "src/SettingsForm.tsx",
          sourceLine: 42,
        },
      },
      t,
    );

    expect(text).toContain("Demo App (http://localhost:5173/home)");
    expect(text).toContain("`#save-btn`");
    expect(text).toContain("`SettingsForm` (`src/SettingsForm.tsx:42`)");
    expect(text).toContain("120×36px");
    expect(text).toContain("font-size: 14px");
    expect(text).not.toContain("background:");
    expect(text).toContain("保存设置");
  });

  it("decodes PNG data URLs into File instances and rejects invalid URLs", () => {
    const file = dataUrlToPngFile(
      "data:image/png;base64,iVBORw0KGgo=",
      "picked.png",
    );
    expect(file).toBeInstanceOf(File);
    expect(file?.type).toBe("image/png");
    expect(file?.name).toBe("picked.png");
    expect(dataUrlToPngFile("not-a-data-url")).toBeNull();
  });
});

describe("UnifiedBrowserPanel", () => {
  afterEach(() => {
    delete window.octopDesktop;
  });

  it("falls back to Cloud BrowserWorkspace when desktop embedded bridge is absent", () => {
    render(
      <UnifiedBrowserPanel
        engineMode="local"
        onEngineModeChange={vi.fn()}
        visible
      />,
    );
    expect(screen.getByTestId("mock-cloud-browser")).toBeInTheDocument();
  });

  it("renders Local/Cloud tabs, navigates locally, toggles annotate mode, and emits picked elements", async () => {
    const { bridge, emitPicked } = makeBridge();
    window.octopDesktop = {
      embeddedBrowser: bridge,
      getPlatformInfo: vi.fn(),
      openDirectoryPicker: vi.fn(),
      openFilePicker: vi.fn(),
      onBackendReady: vi.fn(() => () => {}),
      setWindowChrome: vi.fn(),
      clientSettings: { get: vi.fn(), set: vi.fn() },
      checkForUpdates: vi.fn(),
      installUpdate: vi.fn(),
    };

    const onModeChange = vi.fn();
    const onElementPicked = vi.fn();
    const user = userEvent.setup();

    render(
      <UnifiedBrowserPanel
        engineMode="local"
        onEngineModeChange={onModeChange}
        visible
        onElementPicked={onElementPicked}
      />,
    );

    expect(screen.getByRole("tab", { name: /本地|localTab/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "localhost:5173" }));
    await waitFor(() => {
      expect(bridge.show).toHaveBeenCalledWith(
        expect.objectContaining({ url: "http://localhost:5173" }),
      );
    });

    const annotateBtn = screen.getByRole("button", {
      name: /标注元素|pickElement/i,
    });
    await user.click(annotateBtn);
    expect(bridge.setInspectMode).toHaveBeenCalledWith(true);

    const sampleElement: DesktopEmbeddedBrowserPickedElement = {
      pageUrl: "http://localhost:5173/",
      pageTitle: "Vite App",
      tagName: "button",
      id: null,
      className: "cta",
      selector: "button.cta",
      domPath: "body > button.cta",
      text: "Submit",
      outerHtml: '<button class="cta">Submit</button>',
      rect: { x: 10, y: 10, width: 80, height: 32 },
      styles: { fontSize: "14px" },
      screenshotDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    };
    act(() => {
      emitPicked(sampleElement);
    });
    expect(onElementPicked).toHaveBeenCalledWith(sampleElement);

    await user.click(screen.getByRole("tab", { name: /云端|cloudTab/i }));
    expect(onModeChange).toHaveBeenCalledWith("cloud");
  });

  it("exits inspect mode on host Escape key, pauses during dock drag/dialog overlay, and dismisses invalid URL error", async () => {
    const { bridge } = makeBridge();
    window.octopDesktop = {
      embeddedBrowser: bridge,
      getPlatformInfo: vi.fn(),
      openDirectoryPicker: vi.fn(),
      openFilePicker: vi.fn(),
      onBackendReady: vi.fn(() => () => {}),
      setWindowChrome: vi.fn(),
      clientSettings: { get: vi.fn(), set: vi.fn() },
      checkForUpdates: vi.fn(),
      installUpdate: vi.fn(),
    };

    const user = userEvent.setup();
    render(
      <div data-testid="dock-host" data-dock-panel="">
        <UnifiedBrowserPanel
          engineMode="local"
          onEngineModeChange={vi.fn()}
          visible
        />
      </div>,
    );

    // Invalid URL on landing page displays localized error with dismiss button.
    const addressInput = screen.getByRole("textbox", {
      name: /输入网址|addressPlaceholder/i,
    });
    await user.type(addressInput, "javascript:alert(1){Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/地址无效|invalidUrl/i);
    expect(screen.queryByRole("button", { name: /重试|retry/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /关闭|close/i }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
    });

    // Load a valid URL and enter inspect mode, then press Esc in host window.
    await user.click(screen.getByRole("button", { name: "localhost:5173" }));
    await waitFor(() => {
      expect(bridge.show).toHaveBeenCalledWith(
        expect.objectContaining({ url: "http://localhost:5173" }),
      );
    });
    await user.click(
      screen.getByRole("button", { name: /标注元素|pickElement/i }),
    );
    expect(bridge.setInspectMode).toHaveBeenCalledWith(true);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(bridge.setInspectMode).toHaveBeenCalledWith(false);
    });

    // Dock dragging temporarily hides WebContentsView and restores on end.
    const hideCallsBeforeDrag = (bridge.hide as ReturnType<typeof vi.fn>).mock
      .calls.length;
    const showCallsBeforeDrag = (bridge.show as ReturnType<typeof vi.fn>).mock
      .calls.length;
    const dockHost = screen.getByTestId("dock-host");
    act(() => {
      dockHost.setAttribute("data-dock-dragging", "1");
    });
    await waitFor(() => {
      expect(
        (bridge.hide as ReturnType<typeof vi.fn>).mock.calls.length,
      ).toBeGreaterThan(hideCallsBeforeDrag);
    });
    act(() => {
      dockHost.removeAttribute("data-dock-dragging");
    });
    await waitFor(() => {
      expect(
        (bridge.show as ReturnType<typeof vi.fn>).mock.calls.length,
      ).toBeGreaterThan(showCallsBeforeDrag);
    });

    // Non-AntD role="dialog" overlay hides WebContentsView.
    const hideCallsBeforeDialog = (bridge.hide as ReturnType<typeof vi.fn>).mock
      .calls.length;
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 400,
        bottom: 300,
        width: 400,
        height: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(dialog);
    try {
      await waitFor(() => {
        expect(
          (bridge.hide as ReturnType<typeof vi.fn>).mock.calls.length,
        ).toBeGreaterThan(hideCallsBeforeDialog);
      });
    } finally {
      dialog.remove();
    }
  });
});
