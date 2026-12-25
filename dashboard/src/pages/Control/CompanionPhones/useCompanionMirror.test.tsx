import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCompanionMirror } from "./useCompanionMirror";

vi.mock("../../../api/config", () => ({ getWsUrl: (path: string) => path }));
vi.mock("../../../api/request", () => ({ getAuthToken: () => "test" }));

const sockets: Socket[] = [];
const images: Picture[] = [];
const decoders: Decoder[] = [];
const drawImage = vi.fn();
class Socket {
  static OPEN = 1;
  readyState = 0;
  onopen?: () => void;
  onmessage?: (message: { data: string | ArrayBuffer }) => void;
  onclose?: () => void;
  send = vi.fn();
  constructor(readonly url: string) {
    sockets.push(this);
  }
  open() {
    this.readyState = Socket.OPEN;
    this.onopen?.();
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  frame(data: string | ArrayBuffer) {
    this.onmessage?.({ data });
  }
}
class Picture {
  naturalWidth = 240;
  naturalHeight = 540;
  onload?: () => void;
  constructor() {
    images.push(this);
  }
}
class Decoder {
  state = "configured";
  decodeQueueSize = 0;
  configure = vi.fn();
  decode = vi.fn();
  close() {
    this.state = "closed";
  }
  constructor(readonly init: VideoDecoderInit) {
    decoders.push(this);
  }
  paint() {
    const frame = { displayWidth: 540, displayHeight: 1200, close: vi.fn() };
    this.init.output(frame as unknown as VideoFrame);
    expect(frame.close).toHaveBeenCalledOnce();
  }
}
const jpeg = JSON.stringify({
  channel: "mirror",
  type: "realtime",
  screenshot: "test",
  width: 1080,
  height: 2400,
});
function packet(key: boolean) {
  return new Uint8Array([
    1,
    key ? 1 : 0,
    28,
    2,
    176,
    4,
    56,
    4,
    96,
    9,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    0x67,
    0x42,
    0,
    0x1f,
    0xaa,
    0,
    0,
    0,
    1,
    0x68,
    0xce,
    0x3c,
    0x80,
    0,
    0,
    1,
    key ? 0x65 : 0x41,
    0x88,
  ]).buffer;
}
function connect(fps = 30) {
  const canvas = {
    getContext: () => ({ drawImage }),
  } as unknown as HTMLCanvasElement;
  const clipboard = vi.fn();
  const hook = renderHook(
    (rate) => useCompanionMirror("test-phone", canvas, clipboard, rate),
    { initialProps: fps },
  );
  const ws = sockets[0];
  act(() => ws.open());
  return { ...hook, ws, clipboard };
}
beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = images.length = decoders.length = 0;
  drawImage.mockClear();
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("Image", Picture);
  vi.stubGlobal("VideoDecoder", Decoder);
  vi.stubGlobal("EncodedVideoChunk", class {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("companion mirror presentation", () => {
  it("waits for actual pixels and recovers after consent without reconnecting", () => {
    const { ws, result } = connect();
    act(() => {
      ws.frame(
        JSON.stringify({
          channel: "mirror",
          type: "control_state",
          state: "automatic",
          taskId: "",
          version: 2,
        }),
      );
      ws.frame(packet(true));
    });
    expect(result.current.status).toBe("connecting");
    expect(result.current.frame).toBeNull();
    act(() => vi.advanceTimersByTime(7200));
    expect(result.current.status).toBe("stalled");
    act(() => decoders[0].paint());
    expect(result.current.status).toBe("open");
    expect(result.current.frame).toMatchObject({
      source: "binary",
      screenWidth: 1080,
      screenHeight: 2400,
    });
    expect(sockets).toHaveLength(1);
  });
  it("expires frozen JPEG even on a healthy socket and accepts new pixels with identical metadata", () => {
    const { ws, result } = connect();
    act(() => {
      ws.frame(jpeg);
      images[0].onload?.();
    });
    expect(result.current.frame?.source).toBe("json");
    act(() => {
      vi.advanceTimersByTime(4300);
      ws.frame(jpeg);
      images[1].onload?.();
      vi.advanceTimersByTime(4400);
    });
    expect(result.current.status).toBe("open");
    act(() => vi.advanceTimersByTime(3100));
    expect(result.current.status).toBe("stalled");
    act(() => {
      ws.frame(jpeg);
      images[2].onload?.();
    });
    expect(result.current.status).toBe("open");
    expect(sockets).toHaveLength(1);
  });
  it("does not starve slow images or let late JPEGs replace painted video", () => {
    const { ws, result } = connect();
    act(() => {
      ws.frame(jpeg);
      ws.frame(jpeg);
      images[0].onload?.();
    });
    expect(drawImage).toHaveBeenCalledOnce();
    act(() => {
      ws.frame(packet(true));
      decoders[0].paint();
      images[1].onload?.();
    });
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(result.current.frame?.source).toBe("binary");
  });
  it("recreates a failed decoder only on the next keyframe and discards its old callbacks", () => {
    const { ws, result } = connect();
    act(() => {
      ws.frame(packet(true));
      decoders[0].init.error(new DOMException("hardware"));
      ws.frame(packet(false));
      decoders[0].paint();
    });
    expect(decoders).toHaveLength(1);
    expect(drawImage).not.toHaveBeenCalled();
    act(() => {
      ws.frame(packet(true));
      decoders[1].paint();
    });
    expect(decoders[1].configure).toHaveBeenCalledWith(
      expect.objectContaining({ hardwareAcceleration: "prefer-software" }),
    );
    expect(result.current.status).toBe("open");
    act(() => {
      decoders[1].decodeQueueSize = 4;
      ws.frame(packet(false));
    });
    expect(decoders[1].state).toBe("closed");
    expect(decoders[1].decode).toHaveBeenCalledOnce();
    act(() => {
      ws.frame(packet(true));
      decoders[2].paint();
    });
    expect(drawImage).toHaveBeenCalledTimes(2);
  });
  it("recovers a silent decoder at a keyframe and prevents old output after JPEG fallback", () => {
    const { ws, result } = connect();
    act(() => {
      ws.frame(packet(true));
      vi.advanceTimersByTime(7500);
      ws.frame(packet(true));
    });
    expect(decoders[0].state).toBe("closed");
    expect(decoders[1].configure).toHaveBeenCalledWith(
      expect.objectContaining({ hardwareAcceleration: "prefer-software" }),
    );
    act(() => decoders[1].paint());
    expect(result.current.status).toBe("open");
    act(() => {
      ws.frame(jpeg);
      images[0].onload?.();
      decoders[1].paint();
    });
    expect(result.current.frame?.source).toBe("json");
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(1);
  });

  it("makes failures actionable and cancels old timers and output when switching to read-only preview", () => {
    const { ws, result, rerender, clipboard } = connect();
    act(() => {
      ws.frame(packet(true));
      decoders[0].init.error(new DOMException());
      ws.frame(packet(true));
      decoders[1].init.error(new DOMException());
    });
    expect(result.current.status).toBe("decodeError");
    rerender(5);
    expect(ws.readyState).toBe(3);
    const next = sockets[1];
    act(() => {
      next.open();
      next.frame(new Uint8Array(14).buffer);
      next.frame(jpeg);
      images[0].onload?.();
      decoders[1].paint();
    });
    expect(next.url).toContain("?fps=5&");
    act(() => result.current.sendAction({ type: "press_key", key: "back" }));
    expect(next.send).not.toHaveBeenCalled();
    expect(clipboard).not.toHaveBeenCalled();
    expect(result.current.frame?.source).toBe("json");
    act(() => {
      next.close();
      vi.advanceTimersByTime(20000);
    });
    expect(result.current.status).toBe("closed");
  });
});
