/**
 * CompanionPhones panel — phones paired through the companion app.
 *
 * Covers: tabby-style device cards (status, battery, stop / view screen,
 * rename), the pairing QR dialog and the admin-only model picker.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../../api/modules/mobile", () => ({
  companionApi: {
    devices: vi.fn(),
    receipts: vi.fn(),
    taskStatus: vi.fn(),
    taskSnapshot: vi.fn(),
    createPairing: vi.fn(),
    rename: vi.fn(),
    unpair: vi.fn(),
    cancelTask: vi.fn(),
    snapshot: vi.fn(),
    settings: vi.fn(),
    saveSettings: vi.fn(),
  },
}));

// Live thumbnails stream over WebSocket + WebCodecs; return a fixed image here.
vi.mock("./useDeviceThumbnail", () => ({
  useDeviceThumbnail: (_id: string, enabled: boolean) =>
    enabled ? "data:image/jpeg;base64,aGk=" : null,
}));

// The live mirror needs WebSocket + WebCodecs; the panel itself is not under test here.
vi.mock("./MirrorPanel", () => ({
  default: ({
    device,
    previewOnly,
  }: {
    device: { device_id: string };
    previewOnly: boolean;
  }) => (
    <div data-testid="mirror-panel" data-preview-only={previewOnly}>
      {device.device_id}
    </div>
  ),
}));

const currentUser = vi.hoisted(() => ({
  value: { role: "admin" } as { role: string },
}));
vi.mock("../../../hooks/useCurrentUser", () => ({
  useCurrentUser: () => currentUser.value,
}));

import { companionApi } from "../../../api/modules/mobile";
import CompanionPhonesPanel from "./index";

const api = vi.mocked(companionApi, true);

const render = (ui: ReactElement) =>
  rtlRender(<MemoryRouter>{ui}</MemoryRouter>);

const DEVICE = {
  device_id: "24094RAD4C-abc",
  pairing_id: "previous",
  name: "",
  model: "24094RAD4C",
  manufacturer: "Xiaomi",
  online: true,
  android_sdk: 36,
  screen_width: 1080,
  screen_height: 2400,
  battery_level: 76,
  is_charging: true,
  current_app: "com.android.settings",
  paired_at: 1_800_000_000,
  last_seen: 1_800_000_100,
  has_snapshot: true,
  running_task_id: "t_1",
  running_task: "打开设置，查看 Android 版本",
  running_step: 3,
};

const SETTINGS = {
  provider: "",
  model: "",
  max_tokens: null,
  ready: false,
  candidates: [{ provider: "step", model: "step-3.7-flash", vision: true }],
};

function pairingCode(id: string) {
  return {
    pairing_id: id,
    url: `ws://example.test/api/mobile/companion/ws?token=${id}-test`,
    expires_at: Math.floor(Date.now() / 1000) + 600,
    reachable_from_lan: true,
  };
}

let firstVisible = true;
const observeChanges = new Map<Element, (visible: boolean) => void>();
beforeEach(() => {
  firstVisible = true;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      element?: Element;
      constructor(private readonly update: IntersectionObserverCallback) {}
      observe(element: Element) {
        this.element = element;
        const set = (visible: boolean) =>
          this.update(
            [
              {
                target: element,
                isIntersecting: visible,
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
        observeChanges.set(element, set);
        set(firstVisible);
      }
      disconnect() {
        if (this.element) observeChanges.delete(this.element);
      }
    },
  );
  vi.clearAllMocks();
  currentUser.value = { role: "admin" };
  api.settings.mockResolvedValue(SETTINGS);
  api.snapshot.mockResolvedValue({ jpeg_base64: "aGk=" });
  api.cancelTask.mockResolvedValue({});
  api.rename.mockResolvedValue({ ...DEVICE, name: "测试机" });
});

afterEach(() => {
  vi.unstubAllGlobals();
  observeChanges.clear();
});

describe("<CompanionPhonesPanel />", () => {
  it("opens streams for visible cards only and retires off-screen subscriptions", async () => {
    firstVisible = false;
    api.devices.mockResolvedValue({
      devices: Array.from({ length: 80 }, (_, i) => ({
        ...DEVICE,
        device_id: "device-" + i,
        model: "Model-" + i,
        background_restricted: i === 0,
        power_save: i === 1,
        battery_optimized: i === 2,
        not_ready_reason: i === 3 ? "DEVICE_LOCKED" : null,
      })),
    });
    const { unmount } = render(<CompanionPhonesPanel />);
    await screen.findByText("Model-79", {}, { timeout: 8000 });
    const cards = screen.getAllByRole("article");
    const count = () =>
      document.querySelectorAll("img[src^='data:image/jpeg']").length;
    expect(count()).toBe(0);
    expect(screen.getByText("后台受限")).toBeInTheDocument();
    expect(screen.getByText("省电模式")).toBeInTheDocument();
    expect(screen.getByText("电池优化中")).toBeInTheDocument();
    expect(screen.getByText("已锁屏")).toBeInTheDocument();
    act(() => cards.slice(0, 4).forEach((c) => observeChanges.get(c)?.(true)));
    expect(count()).toBe(3);
    act(() => {
      cards.slice(0, 4).forEach((c) => observeChanges.get(c)?.(false));
      observeChanges.get(cards[68])?.(true);
    });
    expect(count()).toBe(1);
    unmount();
    expect(observeChanges.size).toBe(0);
  }, 15000);

  it("renders a busy phone card and stops its task", async () => {
    api.devices.mockResolvedValue({ devices: [DEVICE] });

    render(<CompanionPhonesPanel />);

    expect(await screen.findByText("24094RAD4C")).toBeInTheDocument();
    expect(screen.getByText("执行中")).toBeInTheDocument();
    expect(screen.getByText("com.android.settings")).toBeInTheDocument();
    expect(screen.getByText("76%")).toBeInTheDocument();
    expect(screen.getByText("⚡")).toBeInTheDocument();
    expect(
      document.querySelector("img[src^='data:image/jpeg']"),
    ).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /紧急停止/ }));
    await waitFor(() =>
      expect(api.cancelTask).toHaveBeenCalledWith("24094RAD4C-abc"),
    );
  });

  it("disables the stop button when idle and opens the live mirror", async () => {
    api.devices.mockResolvedValue({
      devices: [{ ...DEVICE, running_task_id: null, running_task: null }],
    });

    render(<CompanionPhonesPanel />);

    expect(await screen.findByText("空闲")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /紧急停止/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /查看屏幕/ }));
    expect(await screen.findByTestId("mirror-panel")).toHaveTextContent(
      "24094RAD4C-abc",
    );
    expect(screen.getByTestId("mirror-panel")).toHaveAttribute(
      "data-preview-only",
      "false",
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "companionPhone.mirror.previewDevice",
      }),
    );
    expect(await screen.findByTestId("mirror-panel")).toHaveAttribute(
      "data-preview-only",
      "true",
    );
  });

  it("suspends the focused mirror as well as thumbnails on a hidden panel", async () => {
    api.devices.mockResolvedValue({ devices: [DEVICE] });
    const { rerender } = render(<CompanionPhonesPanel />);
    await screen.findByText("24094RAD4C");
    fireEvent.click(screen.getByRole("button", { name: /查看屏幕/ }));
    expect(await screen.findByTestId("mirror-panel")).toBeInTheDocument();
    expect(document.querySelector("article img")).toBeNull();
    rerender(
      <MemoryRouter>
        <CompanionPhonesPanel isVisible={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("mirror-panel")).toBeNull();
    expect(document.querySelector("article img")).toBeNull();
    rerender(
      <MemoryRouter>
        <CompanionPhonesPanel />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("mirror-panel")).toBeInTheDocument();
  });

  it("renames a phone inline", async () => {
    api.devices.mockResolvedValue({ devices: [DEVICE] });

    render(<CompanionPhonesPanel />);
    await screen.findByText("24094RAD4C");

    fireEvent.click(screen.getByTitle("重命名"));
    const input = screen.getByDisplayValue("24094RAD4C");
    fireEvent.change(input, { target: { value: "测试机" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(api.rename).toHaveBeenCalledWith("24094RAD4C-abc", "测试机"),
    );
  });

  it("shows offline phones without a live view", async () => {
    api.devices.mockResolvedValue({
      devices: [{ ...DEVICE, online: false, running_task_id: null }],
    });

    render(<CompanionPhonesPanel />);

    expect(await screen.findByText("离线")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /查看屏幕/ })).toBeDisabled();
  });

  it("opens the pairing QR dialog and warns about loopback-only URLs", async () => {
    api.devices.mockResolvedValue({ devices: [] });
    api.createPairing.mockResolvedValue({
      pairing_id: "first",
      url: "ws://127.0.0.1:18088/api/mobile/companion/ws?token=abc",
      expires_at: Math.floor(Date.now() / 1000) + 600,
      reachable_from_lan: false,
    });

    render(<CompanionPhonesPanel />);
    expect(await screen.findByText("还没有配对的手机")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /扫码连接手机/ }));

    expect(await screen.findByText("扫码添加手机")).toBeInTheDocument();
    expect(
      screen.getByText(
        "ws://127.0.0.1:18088/api/mobile/companion/ws?token=abc",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Tabby 只监听本机，手机无法通过 Wi-Fi 连接"),
    ).toBeInTheDocument();
  });

  it("keeps the dialog open and replaces only the code the phone scanned", async () => {
    const first = pairingCode("first");
    const second = pairingCode("second");
    const third = pairingCode("third");
    api.createPairing
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(third);
    api.devices.mockResolvedValue({ devices: [DEVICE] });
    const other = { ...DEVICE, device_id: "other", pairing_id: "unrelated" };
    const poll = () => act(() => vi.advanceTimersByTimeAsync(3000));

    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<CompanionPhonesPanel />);
      await screen.findByText(DEVICE.model);
      fireEvent.click(screen.getByRole("button", { name: "扫码连接" }));
      await screen.findByText(first.url);

      // A different desktop's pairing must leave this QR available.
      api.devices.mockResolvedValue({ devices: [DEVICE, other] });
      await poll();
      expect(screen.getByText(first.url)).toBeInTheDocument();
      expect(api.createPairing).toHaveBeenCalledTimes(1);

      // Even a previously listed phone can claim the displayed QR.
      const paired = { ...DEVICE, pairing_id: first.pairing_id };
      api.devices.mockResolvedValue({ devices: [paired, other] });
      await poll();
      expect(screen.queryByText(first.url)).not.toBeInTheDocument();
      expect(screen.getByText(second.url)).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(DEVICE.model);

      api.devices.mockResolvedValue({
        devices: [
          paired,
          other,
          { ...DEVICE, device_id: "next", pairing_id: second.pairing_id },
        ],
      });
      await poll();
      expect(screen.queryByText(second.url)).not.toBeInTheDocument();
      expect(screen.getByText(third.url)).toBeInTheDocument();
      expect(api.createPairing).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides a claimed code when renewal fails and ignores a retry after dismissal", async () => {
    const first = pairingCode("first");
    let finishRetry!: (code: typeof first) => void;
    const retry = new Promise<typeof first>((resolve) => {
      finishRetry = resolve;
    });
    api.devices.mockResolvedValue({ devices: [] });
    api.createPairing
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(retry);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<CompanionPhonesPanel />);
      fireEvent.click(
        await screen.findByRole("button", { name: "扫码连接手机" }),
      );
      await screen.findByText(first.url);
      api.devices.mockResolvedValue({
        devices: [{ ...DEVICE, pairing_id: first.pairing_id }],
      });
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText("生成配对二维码失败")).toBeInTheDocument();
      expect(screen.queryByText(first.url)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "重新生成" }));
      expect(api.createPairing).toHaveBeenCalledTimes(3);
      fireEvent.click(screen.getByRole("button", { name: /close|关闭/i }));
      await act(async () => {
        finishRetry(pairingCode("late"));
      });
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(api.createPairing).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("points admins to the models page when no phone model is set", async () => {
    api.devices.mockResolvedValue({ devices: [] });

    const { unmount } = render(<CompanionPhonesPanel />);
    expect(
      await screen.findByText(
        "还没有配置手机端视觉模型，手机暂时无法执行任务。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "前往配置" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    unmount();

    currentUser.value = { role: "user" };
    render(<CompanionPhonesPanel />);
    expect(
      await screen.findByText("请联系管理员配置手机端模型"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "前往配置" })).toBeNull();
  });

  it("hides the model hint once a phone model is ready", async () => {
    api.devices.mockResolvedValue({ devices: [] });
    api.settings.mockResolvedValue({
      ...SETTINGS,
      provider: "step",
      model: "step-3.7-flash",
      ready: true,
    });

    render(<CompanionPhonesPanel />);
    await screen.findByText("还没有配对的手机");
    await waitFor(() => expect(api.settings).toHaveBeenCalled());
    expect(
      screen.queryByText("还没有配置手机端视觉模型，手机暂时无法执行任务。"),
    ).toBeNull();
  });
});

const receipt = {
  device_id: DEVICE.device_id,
  task_id: "original-task-9876",
  operation: "audit",
  started_ms: 1_800_000_000_000,
  updated_ms: 1_800_000_001_000,
  terminal_ms: null,
  duration_ms: 1400,
  error_code: null,
  state: "unknown",
  ack_ms: null,
  steps: 4,
  has_body: false,
  has_screenshot: false,
  had_screenshot: false,
  summary: {},
  trace: [
    {
      at_ms: 1_800_000_000_050,
      step: 2,
      state: "running",
      action: "phone_scroll",
    },
  ],
};

it("loads receipts on demand, checks the exact task and never requests a live screenshot", async () => {
  api.devices.mockResolvedValue({ devices: [{ ...DEVICE, online: false }] });
  api.receipts.mockResolvedValue([receipt]);
  api.taskStatus.mockResolvedValue({
    ...receipt,
    state: "completed",
    terminal_ms: receipt.updated_ms,
    ack_ms: receipt.updated_ms,
    has_body: true,
    had_screenshot: true,
    has_screenshot: true,
    summary: { coverage: "partial" },
  });
  api.taskSnapshot.mockResolvedValue({ jpeg_base64: "aGk=" });
  const { unmount } = render(<CompanionPhonesPanel />);
  const history = await screen.findByRole("button", { name: "任务记录与对账" });
  expect(api.receipts).not.toHaveBeenCalled();
  fireEvent.click(history);
  fireEvent.click(await screen.findByText(/task-9876/));
  expect(await screen.findByText("#2")).toBeInTheDocument();
  expect(api.taskStatus).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("更新原任务状态"));
  expect(await screen.findByText(/手机盘点证据.*partial/)).toBeInTheDocument();
  expect(api.taskStatus).toHaveBeenCalledWith(
    DEVICE.device_id,
    receipt.task_id,
    expect.any(AbortSignal),
  );
  expect(api.taskSnapshot).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("查看结果截图"));
  expect(await screen.findByAltText("本次任务的结果截图")).toHaveAttribute(
    "src",
    "data:image/jpeg;base64,aGk=",
  );
  expect(api.snapshot).not.toHaveBeenCalled();
  expect(api.cancelTask).not.toHaveBeenCalled();
  unmount();
  expect(api.taskSnapshot.mock.calls[0][2].aborted).toBe(true);
});

it("cancels receipt requests when the page is hidden", async () => {
  api.devices.mockResolvedValue({ devices: [DEVICE] });
  api.receipts.mockImplementation(() => new Promise(() => {}));
  const { rerender } = render(<CompanionPhonesPanel />);
  fireEvent.click(
    await screen.findByRole("button", { name: "任务记录与对账" }),
  );
  await waitFor(() => expect(api.receipts).toHaveBeenCalled());
  rerender(
    <MemoryRouter>
      <CompanionPhonesPanel isVisible={false} />
    </MemoryRouter>,
  );
  expect(api.receipts.mock.calls[0][1].aborted).toBe(true);
});

it("identifies a local takeover without disclosing a managed prompt", async () => {
  api.devices.mockResolvedValue({
    devices: [
      {
        ...DEVICE,
        running_task: null,
        running_operation: "audit",
        running_state: "waiting_confirmation",
      },
    ],
  });
  render(<CompanionPhonesPanel />);
  expect(await screen.findByText("待处理")).toBeVisible();
  expect(screen.getByText("请在手机上处理")).toBeVisible();
  expect(api.receipts).not.toHaveBeenCalled();
});
