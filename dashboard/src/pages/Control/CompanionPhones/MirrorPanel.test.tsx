import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CompanionDevice } from "../../../api/modules/mobile";
import type { MirrorControl } from "./mirrorProtocol";
import MirrorPanel from "./MirrorPanel";

const mock = vi.hoisted(() => ({
  sendAction: vi.fn(),
  reconnect: vi.fn(),
  status: "open",
  control: {
    version: 2,
    state: "automatic",
    taskId: "",
    readOnly: false,
  } as MirrorControl,
  frame: {
    screenWidth: 1080,
    screenHeight: 2400,
    currentApp: "fixture",
    source: "binary",
  },
}));
vi.mock("./useCompanionMirror", () => ({ useCompanionMirror: () => mock }));
const device = {
  device_id: "one",
  model: "Lab",
  pairing_id: "pair1",
  running_task_id: null,
} as CompanionDevice;
function view(phone = device) {
  const result = render(
    <MirrorPanel
      device={phone}
      previewOnly={false}
      onPreviewChange={vi.fn()}
      onClose={() => {}}
    />,
  );
  const node = result.container.querySelector("canvas")!;
  node.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 270, height: 600 }) as DOMRect;
  node.setPointerCapture = vi.fn();
  function point(kind: string, y: number, ms: number, id = 1) {
    const event = new MouseEvent(kind, {
      bubbles: true,
      clientX: 60,
      clientY: y,
      button: 0,
      buttons: kind === "pointerup" ? 0 : 1,
    });
    Object.defineProperties(event, {
      pointerId: { value: id },
      isPrimary: { value: id === 1 },
      timeStamp: { value: ms },
    });
    fireEvent(node, event);
  }
  return {
    node,
    point,
    update: () =>
      result.rerender(
        <MirrorPanel
          device={phone}
          previewOnly={false}
          onPreviewChange={vi.fn()}
          onClose={() => {}}
        />,
      ),
  };
}

beforeEach(() => {
  mock.sendAction.mockReset();
  mock.status = "open";
  mock.frame.source = "binary";
  mock.reconnect.mockReset();
  mock.control = {
    version: 2,
    state: "automatic",
    taskId: "",
    readOnly: false,
  };
  mock.frame.currentApp = "fixture";
});
afterEach(cleanup);

describe("mirror input ownership", () => {
  it("disarms input and offers retry when the last picture goes stale", () => {
    const { point, update } = view();
    mock.status = "stalled";
    update();
    expect(screen.getByText("companionPhone.mirror.stalledHint")).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    point("pointerdown", 10, 0);
    point("pointerup", 10, 140);
    expect(mock.sendAction).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "companionPhone.mirror.retry" }),
    );
    expect(mock.reconnect).toHaveBeenCalledOnce();
    mock.status = "open";
    update();
    expect(screen.getByRole("textbox")).toBeVisible();
  });

  it("keeps read-only previews separate from gestures and text input", () => {
    const change = vi.fn();
    mock.frame.source = "json";
    const { container } = render(
      <MirrorPanel
        device={device}
        previewOnly
        onPreviewChange={change}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.wheel(container.querySelector("canvas")!, { deltaY: 35 });
    expect(mock.sendAction).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "companionPhone.mirror.requestLive" }),
    );
    expect(change).toHaveBeenCalledWith(false);
  });
  it("retains the real clock and a returning drag without a synthetic click", () => {
    const { point } = view();
    point("pointerdown", 520, 400);
    point("pointermove", 300, 480);
    point("pointermove", 240, 810);
    point("pointerup", 520, 1150);
    expect(mock.sendAction.mock.calls.map(([p]) => p.type)).toEqual([
      "gesture_begin",
      "gesture_commit",
    ]);
    const samples = mock.sendAction.mock.calls[1][0].samples;
    expect(samples.map((p: number[]) => p[2])).toEqual([0, 80, 410, 750]);
    expect(samples[0][1]).toBe(samples[3][1]);
    expect(samples[1][1]).toBeLessThan(samples[0][1]);
  });
  it.each(["cancel", "blur", "second finger", "change app"])(
    "disarms on %s",
    (mode) => {
      const { point, update } = view();
      point("pointerdown", 420, 0);
      if (mode === "cancel") point("pointercancel", 420, 21);
      if (mode === "blur") fireEvent.blur(window);
      if (mode === "second finger") point("pointerdown", 340, 30, 2);
      if (mode === "change app") {
        mock.frame.currentApp = "another";
        update();
      }
      point("pointerup", 420, 201);
      expect(mock.sendAction.mock.calls.map(([p]) => p.type)).toEqual([
        "gesture_begin",
        "gesture_cancel",
      ]);
    },
  );
  it("waits for the phone before accepting input and preserves the read-only boundary", () => {
    const task = {
      ...device,
      running_task_id: "task1",
      running_operation: "audit",
    };
    mock.control.taskId = "task1";
    const { point, update } = view(task);
    fireEvent.click(
      screen.getByRole("button", { name: "companionPhone.mirror.takeOver" }),
    );
    point("pointerdown", 200, 0);
    point("pointerup", 200, 70);
    expect(mock.sendAction).toHaveBeenCalledTimes(1);
    mock.control.state = "manual";
    mock.control.readOnly = true;
    update();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "companionPhone.mirror.handBack" }),
    );
    expect(mock.sendAction).toHaveBeenLastCalledWith({ type: "resume" });
    mock.control.taskId = "unrelated";
    update();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("does not offer takeover for a restricted write", () => {
    view({
      ...device,
      running_task_id: "t",
      running_operation: "reply_delete",
    });
    expect(
      screen.queryByRole("button", { name: "companionPhone.mirror.takeOver" }),
    ).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("clamps wheel input without converting an edge into a click and preserves typed whitespace", () => {
    const { node } = view();
    fireEvent.wheel(node, { clientX: 30, clientY: 0, deltaY: 80 });
    fireEvent.wheel(node, { clientX: 30, clientY: 400, deltaY: 0 });
    expect(mock.sendAction).not.toHaveBeenCalled();
    fireEvent.wheel(node, { clientX: 30, clientY: 45, deltaY: 250 });
    expect(mock.sendAction.mock.calls[0][0].endY).toBe(0);
    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "append" },
    });
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: " tail " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mock.sendAction).toHaveBeenLastCalledWith({
      type: "input_text",
      text: " tail ",
      mode: "append",
    });
  });
});
