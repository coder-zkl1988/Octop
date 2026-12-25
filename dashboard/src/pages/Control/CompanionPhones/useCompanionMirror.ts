import { useCallback, useEffect, useRef, useState } from "react";
import { getWsUrl } from "../../../api/config";
import { getAuthToken } from "../../../api/request";
import {
  annexBToAvcc,
  avcCodecString,
  avccDescription,
  encodeTouch,
  parseClipboardFrame,
  parseH264Frame,
  type MirrorJsonAction,
  type MirrorControl,
  type TouchEvent,
} from "./mirrorProtocol";

export type MirrorStatus =
  | "connecting"
  | "open"
  | "stalled"
  | "decodeError"
  | "closed";

// Legacy JPEG senders can take four seconds between pictures. Consent and
// protected Android windows may stop frames entirely without closing the socket.
const FRAME_TIMEOUT_MS = 7000;

export interface MirrorFrameInfo {
  /** Physical screen size: the coordinate space touches are sent in. */
  screenWidth: number;
  screenHeight: number;
  currentApp?: string;
  /** "json": low-rate JPEG preview (screen capture not yet granted on the phone). */
  source: "binary" | "json";
}

/** Paint a decoded frame, cropping the encoder's macroblock padding. */
function drawVideoFrame(
  canvas: HTMLCanvasElement,
  frame: VideoFrame,
  streamWidth: number,
  streamHeight: number,
): boolean {
  const w = Math.min(streamWidth || frame.displayWidth, frame.displayWidth);
  const h = Math.min(streamHeight || frame.displayHeight, frame.displayHeight);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx || !w || !h) return false;
  ctx.drawImage(frame, 0, 0, w, h, 0, 0, w, h);
  return true;
}

/**
 * Live mirror of one companion phone over a single WebSocket.
 *
 * Frames arrive as H.264 (decoded with WebCodecs) or, until the phone grants
 * screen capture, as JPEG JSON frames. ``sendTouch`` / ``sendAction`` drive the
 * phone; touches use physical pixels from the latest frame.
 */
export function useCompanionMirror(
  deviceId: string | null,
  canvas: HTMLCanvasElement | null,
  onClipboard?: (text: string) => void,
  fps = 30,
  taskId = "",
) {
  const [status, setStatus] = useState<MirrorStatus>("closed");
  const [control, setControl] = useState<MirrorControl | null>(null);
  const [frame, setFrame] = useState<MirrorFrameInfo | null>(null);
  const [reconnectKey, setReconnectKey] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const canvasRef = useRef(canvas);
  canvasRef.current = canvas;
  const frameRef = useRef<MirrorFrameInfo | null>(null);
  const onClipboardRef = useRef(onClipboard);
  onClipboardRef.current = onClipboard;

  useEffect(() => {
    setControl(null);
    setFrame(null);
    frameRef.current = null;
    if (deviceId === null) {
      setStatus("closed");
      return;
    }
    const url = `${getWsUrl(
      `/mobile/companion/devices/${encodeURIComponent(deviceId)}/mirror`,
    )}?fps=${fps}&token=${encodeURIComponent(getAuthToken())}`;
    const ws = new WebSocket(url);
    if (fps > 5)
      ws.onopen = () => ws.send(JSON.stringify({ type: "control_status" }));
    ws.binaryType = "arraybuffer";
    // Thumbnails and read-only previews must never send input or clipboard data.
    wsRef.current = fps > 5 ? ws : null;
    setStatus("connecting");
    let disposed = false;
    let decoder: VideoDecoder | null = null;
    let decoderSize: { width: number; height: number } | undefined;
    let software = false;
    let imageId = 0;
    let paintedImage = 0;
    let timer: number | undefined;
    let lastPaint = performance.now();
    const isLive = () => !disposed && ws.readyState === WebSocket.OPEN;

    // A successful socket handshake, control message or decoder enqueue does
    // not prove that the user has seen anything. Only painted frames count.
    const checkFrames = () => {
      const remaining = FRAME_TIMEOUT_MS - (performance.now() - lastPaint);
      if (remaining > 0) {
        timer = window.setTimeout(checkFrames, remaining);
      } else {
        timer = undefined;
        setStatus((current) =>
          current === "decodeError" ? current : "stalled",
        );
      }
    };
    if (fps > 1) checkFrames();

    const publish = (info: MirrorFrameInfo) => {
      lastPaint = performance.now();
      if (fps > 1 && timer === undefined) checkFrames();
      setStatus("open");
      const prev = frameRef.current;
      if (
        prev?.source === info.source &&
        prev.screenWidth === info.screenWidth &&
        prev.screenHeight === info.screenHeight &&
        prev.currentApp === info.currentApp
      )
        return;
      frameRef.current = info;
      setFrame(info);
    };

    const dropDecoder = () => {
      const old = decoder;
      decoder = null;
      if (old && old.state !== "closed") old.close();
    };
    const decodeFailed = () => {
      dropDecoder();
      // Android sends SPS/PPS with every keyframe. Retry from the next one
      // on the same socket so a decoder failure never prompts for consent again.
      if (software) setStatus("decodeError");
      software = true;
    };
    const onH264 = (buf: ArrayBuffer) => {
      const parsed = parseH264Frame(buf);
      if (!parsed || !parsed.nal.length) return;
      if (
        typeof VideoDecoder === "undefined" ||
        typeof EncodedVideoChunk === "undefined"
      ) {
        setStatus("decodeError");
        return;
      }
      try {
        // Some hardware decoders accept packets without producing output or
        // reporting an error. Recover in-band when a fresh keyframe arrives.
        if (
          decoder &&
          parsed.keyframe &&
          performance.now() - lastPaint >= FRAME_TIMEOUT_MS
        ) {
          software = true;
          dropDecoder();
        }
        // Never feed a delta across a missing reference or a stream restart.
        if (
          decoder &&
          (decoder.state === "closed" ||
            decoder.decodeQueueSize > 3 ||
            parsed.width !== decoderSize?.width ||
            parsed.height !== decoderSize?.height)
        )
          dropDecoder();
        if (!decoder) {
          if (!parsed.keyframe) return;
          const description = avccDescription(parsed.nal);
          if (!description) return;
          const { width, height, screenWidth, screenHeight } = parsed;
          decoderSize = { width, height };
          const active = new VideoDecoder({
            output: (vf) => {
              try {
                const target = canvasRef.current;
                if (
                  !isLive() ||
                  decoder !== active ||
                  !target ||
                  !drawVideoFrame(target, vf, width, height)
                )
                  return;
                // Ignore a JPEG which started loading before this video frame.
                paintedImage = imageId;
                publish({
                  screenWidth: screenWidth || width,
                  screenHeight: screenHeight || height,
                  currentApp: frameRef.current?.currentApp,
                  source: "binary",
                });
              } finally {
                vf.close();
              }
            },
            error: () => {
              if (isLive() && decoder === active) decodeFailed();
            },
          });
          decoder = active;
          decoder.configure({
            codec: avcCodecString(description),
            description,
            optimizeForLatency: true,
            hardwareAcceleration: software
              ? "prefer-software"
              : "no-preference",
          });
        }
        decoder.decode(
          new EncodedVideoChunk({
            type: parsed.keyframe ? "key" : "delta",
            timestamp: parsed.timestamp * 1000,
            data: annexBToAvcc(parsed.nal),
          }),
        );
      } catch {
        decodeFailed();
      }
    };

    const onJpeg = (msg: Record<string, unknown>) => {
      const screenshot =
        typeof msg.screenshot === "string" ? msg.screenshot : "";
      const width = Number(msg.width) || 0;
      const height = Number(msg.height) || 0;
      if (!screenshot) return;
      // Rotation or encoder failure can switch the phone back to JPEG.
      if (decoder && msg.type === "realtime") dropDecoder();
      const id = ++imageId;
      const img = new Image();
      img.onload = () => {
        if (!isLive() || id <= paintedImage) return;
        const target = canvasRef.current;
        if (!target) return;
        if (target.width !== img.naturalWidth) target.width = img.naturalWidth;
        if (target.height !== img.naturalHeight)
          target.height = img.naturalHeight;
        const ctx = target.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        paintedImage = id;
        publish({
          screenWidth: width || frameRef.current?.screenWidth || 1080,
          screenHeight: height || frameRef.current?.screenHeight || 2400,
          currentApp:
            typeof msg.currentApp === "string" && msg.currentApp
              ? msg.currentApp
              : frameRef.current?.currentApp,
          source: "json",
        });
      };
      img.src = `data:image/jpeg;base64,${screenshot}`;
    };

    ws.onmessage = (event: MessageEvent) => {
      if (!isLive()) return;
      if (event.data instanceof ArrayBuffer) {
        const text = parseClipboardFrame(event.data);
        if (text !== null) {
          if (fps > 5) onClipboardRef.current?.(text);
        } else onH264(event.data);
        return;
      }
      try {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        if (msg.channel !== "mirror") return;
        if (msg.type === "device_disconnected") {
          ws.close();
          return;
        }
        if (msg.type === "control_state") {
          if (
            typeof msg.taskId === "string" &&
            typeof msg.state === "string" &&
            typeof msg.version === "number"
          )
            setControl({
              taskId: msg.taskId,
              state: msg.state as MirrorControl["state"],
              version: msg.version,
              readOnly: msg.readOnly === true,
            });
          return;
        }
        onJpeg(msg);
      } catch {
        /* ignore malformed frames */
      }
    };
    const dispose = () => {
      disposed = true;
      window.clearTimeout(timer);
      dropDecoder();
    };
    ws.onclose = ws.onerror = () => {
      dispose();
      setControl(null);
      setStatus("closed");
    };

    return () => {
      ws.onopen = null;
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      dispose();
      ws.close();
      wsRef.current = null;
    };
  }, [deviceId, fps, reconnectKey]);

  const send = useCallback((payload: string | Uint8Array) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(payload);
  }, []);

  const sendAction = useCallback(
    (action: MirrorJsonAction) => {
      if (action.type === "takeover" || action.type === "resume") {
        const next = action.type === "takeover" ? "requesting" : "returning";
        setControl((prev) => prev && { ...prev, state: next });
      }
      send(JSON.stringify({ ...action, taskId }));
    },
    [send, taskId],
  );

  const sendTouch = useCallback(
    (ev: TouchEvent) => {
      const info = frameRef.current;
      if (!info) return;
      send(encodeTouch(ev, info.screenWidth, info.screenHeight));
    },
    [send],
  );

  const reconnect = useCallback(() => setReconnectKey((k) => k + 1), []);

  useEffect(() => {
    if (fps > 5 && wsRef.current?.readyState === WebSocket.OPEN)
      sendAction({ type: "control_status" });
  }, [fps, sendAction]);

  return { status, frame, control, sendAction, sendTouch, reconnect };
}
