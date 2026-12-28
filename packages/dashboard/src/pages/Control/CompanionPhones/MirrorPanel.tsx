import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw, Send, Smartphone, X } from "lucide-react";
import type { CompanionDevice } from "../../../api/modules/mobile";
import {
  appendSample,
  legacyPointerAction,
  type Sample,
  type EditMode,
  type SwipeSpeed,
} from "./mirrorProtocol";
import { useCompanionMirror } from "./useCompanionMirror";
import styles from "./MirrorPanel.module.less";

const ns = "companionPhone.mirror.";
type PointerRecord = {
  id: number;
  gestureId: number;
  started: number;
  width: number;
  height: number;
  app?: string;
  versioned: boolean;
  samples: Sample[];
  rect: DOMRect;
};

interface Props {
  device: CompanionDevice;
  previewOnly: boolean;
  onPreviewChange: (value: boolean) => void;
  lockedPreview?: boolean;
  onClose: () => void;
}

/** Live screen of a companion phone, driven with the mouse (ported from tabby). */
export default function MirrorPanel({
  device,
  onClose,
  previewOnly,
  onPreviewChange,
  lockedPreview = false,
}: Props) {
  const { t } = useTranslation();
  const titleId = useId();
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const [textInput, setTextInput] = useState("");
  const [speed, setSpeed] = useState<SwipeSpeed>("precise");
  const [mode, setMode] = useState<EditMode>("replace");
  const lastClipboardRef = useRef("");
  const taskId = device.running_task_id ?? "";
  const { status, frame, control, sendAction, reconnect } = useCompanionMirror(
    device.device_id,
    canvasEl,
    (text) => {
      if (taskId || previewOnly) return;
      lastClipboardRef.current = text;
      navigator.clipboard?.writeText(text).catch(() => {});
    },
    previewOnly ? 5 : 30,
    taskId,
  );
  const isConnected = status === "open";
  const supported = (control?.version ?? 0) >= 2;
  const matching = control?.taskId === taskId;
  const state = matching ? control.state : "automatic";
  const manual =
    !!taskId &&
    (state === "manual" ||
      state === "verify_page" ||
      state === "input_blocked");
  const canInput =
    !previewOnly && isConnected && (taskId ? manual : !control?.taskId);
  const restricted = manual && control?.readOnly;
  const canType = canInput && !restricted;
  const permitted = ["task", "account_identity", "audit"].includes(
    device.running_operation ?? "task",
  );
  const busy = state === "requesting" || state === "returning";
  const pointer = useRef<PointerRecord | null>(null);
  const nextId = useRef(0);
  const trail = useRef<SVGPolylineElement | null>(null);
  const cancelPointer = useCallback(() => {
    const p = pointer.current;
    pointer.current = null;
    trail.current?.removeAttribute("points");
    if (p?.versioned)
      sendAction({ type: "gesture_cancel", gestureId: p.gestureId });
  }, [sendAction]);
  useEffect(() => {
    window.addEventListener("blur", cancelPointer);
    window.addEventListener("resize", cancelPointer);
    document.addEventListener("visibilitychange", cancelPointer);
    return () => {
      window.removeEventListener("blur", cancelPointer);
      window.removeEventListener("resize", cancelPointer);
      document.removeEventListener("visibilitychange", cancelPointer);
      cancelPointer();
    };
  }, [
    cancelPointer,
    canInput,
    frame?.screenWidth,
    frame?.screenHeight,
    frame?.currentApp,
    supported,
  ]);

  // Push the computer's clipboard to the phone when the window regains focus.
  useEffect(() => {
    if (!isConnected || taskId || previewOnly) return;
    const controller = new AbortController();
    const onFocus = async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (controller.signal.aborted) return;
        if (text && text !== lastClipboardRef.current) {
          lastClipboardRef.current = text;
          sendAction({
            type: "set_clipboard",
            text,
            paste: false,
            sequence: Date.now(),
          });
        }
      } catch {
        /* clipboard permission denied */
      }
    };
    window.addEventListener("focus", onFocus, { signal: controller.signal });
    return () => controller.abort();
  }, [isConnected, previewOnly, sendAction, taskId]);

  const toDevice = (cx: number, cy: number) => {
    if (!canvasEl || !frame) return null;
    const rect = canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const rx = (cx - rect.left) / rect.width,
      ry = (cy - rect.top) / rect.height;
    if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return null;
    return {
      x: Math.round(rx * (frame.screenWidth - 1)),
      y: Math.round(ry * (frame.screenHeight - 1)),
    };
  };
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointer.current || !e.isPrimary || e.button !== 0) {
      cancelPointer();
      return;
    }
    const point = toDevice(e.clientX, e.clientY);
    if (!point || !frame || !canInput) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = ++nextId.current;
    const width = frame.screenWidth,
      height = frame.screenHeight;
    pointer.current = {
      id: e.pointerId,
      gestureId: id,
      width,
      height,
      app: frame.currentApp,
      started: e.timeStamp,
      samples: [[point.x, point.y, 0]],
      versioned: supported,
      rect: e.currentTarget.getBoundingClientRect(),
    };
    if (supported)
      sendAction({
        type: "gesture_begin",
        gestureId: id,
        width,
        height,
        ...point,
      });
  };
  const sample = (
    e: React.PointerEvent<HTMLCanvasElement>,
    release: boolean,
  ) => {
    const p = pointer.current;
    if (!p) return;
    const point = toDevice(e.clientX, e.clientY);
    const box = e.currentTarget.getBoundingClientRect();
    if (
      !canInput ||
      !point ||
      !frame ||
      p.id !== e.pointerId ||
      p.app !== frame.currentApp ||
      p.width !== frame.screenWidth ||
      p.height !== frame.screenHeight ||
      p.rect.width !== box.width ||
      p.rect.height !== box.height ||
      p.rect.left !== box.left ||
      p.rect.top !== box.top ||
      e.buttons > 1 ||
      !appendSample(p.samples, point, e.timeStamp - p.started)
    ) {
      cancelPointer();
      return;
    }
    if (!release) {
      // Browsers emit no MOVE events during a stationary hold. Retain the hold before a drag.
      if (p.samples.length === 2 && p.samples[1][2] > 520) {
        const [x, y] = p.samples[0];
        p.samples.splice(1, 0, [x, y, p.samples[1][2] - 16]);
      }
      trail.current?.setAttribute(
        "points",
        p.samples.map(([x, y]) => [x, y].join(",")).join(" "),
      );
      return;
    }
    pointer.current = null;
    trail.current?.removeAttribute("points");
    if (p.versioned)
      sendAction({
        type: "gesture_commit",
        gestureId: p.gestureId,
        width: p.width,
        height: p.height,
        samples: p.samples,
        speed,
      });
    else {
      const action = legacyPointerAction(p.samples);
      if (action) sendAction(action);
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const point = toDevice(e.clientX, e.clientY);
    if (!canInput || !point || !frame || !e.deltaY || pointer.current) return;
    const delta = Math.abs(e.deltaY);
    const distance =
      speed === "fine"
        ? Math.max(52, Math.min(130, delta))
        : Math.max(76, Math.min(500, delta * 2));
    const endY = Math.round(
      Math.max(
        0,
        Math.min(
          frame.screenHeight - 1,
          point.y - Math.sign(e.deltaY) * distance,
        ),
      ),
    );
    if (Math.abs(endY - point.y) < 40) return;
    sendAction({
      type: "swipe",
      startX: point.x,
      startY: point.y,
      endX: point.x,
      endY,
      speed,
    });
  };
  const sendText = () => {
    if (!canType || !textInput || (!supported && mode !== "replace")) return;
    sendAction({ type: "input_text", text: textInput, mode });
    setTextInput("");
  };

  const preview = frame?.source === "json";
  const interrupted =
    status === "stalled" || status === "decodeError" || status === "closed";
  const statusLabel = {
    connecting: t(ns + "statusConnecting"),
    open: previewOnly
      ? t(ns + "previewOnly")
      : preview
        ? t(ns + "standard")
        : t(ns + "statusOpen"),
    stalled: t(ns + "stalled"),
    decodeError: t(ns + "decodeError"),
    closed: t(ns + "statusClosed"),
  }[status];
  const recovery = interrupted && (
    <>
      <span role="status">
        {status === "closed"
          ? t(ns + "closedHint")
          : status === "decodeError"
            ? t(ns + "decodeHint")
            : t(ns + "stalledHint")}
      </span>
      {!manual && !busy && (
        <button
          type="button"
          className={frame ? styles.overlayRetry : styles.retry}
          onClick={reconnect}
        >
          <RefreshCw size={13} aria-hidden />
          {t(ns + "retry")}
        </button>
      )}
    </>
  );

  const hint = !supported
    ? "legacy"
    : !permitted
      ? "restricted"
      : state === "manual" && restricted
        ? "readOnly"
        : state;
  return (
    <aside aria-labelledby={titleId} className={styles.panel}>
      <div className={styles.header}>
        <div className={styles.headerText} id={titleId}>
          <div className={styles.title}>
            {t("companionPhone.mirror.title", "实时画面")}
          </div>
          <div className={styles.subtitle}>
            {device.name || device.model || device.device_id}
          </div>
        </div>
        <span className={`${styles.status} ${styles[`status_${status}`]}`}>
          <span className={styles.statusDot} />
          {statusLabel}
        </span>
        <button
          type="button"
          className={styles.iconButton}
          onClick={onClose}
          aria-label={t("companionPhone.mirror.close", "关闭")}
        >
          <X size={16} />
        </button>
      </div>

      {!taskId &&
        !control?.taskId &&
        (previewOnly || preview || !isConnected) && (
          <div className={styles.streamHint}>
            <span>
              {t(ns + (previewOnly ? "previewHint" : "authorizationHint"))}
            </span>
            <button
              type="button"
              disabled={lockedPreview}
              onClick={() => {
                cancelPointer();
                onPreviewChange(!previewOnly);
              }}
            >
              {t(ns + (previewOnly ? "requestLive" : "previewOnly"))}
            </button>
          </div>
        )}
      {taskId && !previewOnly && (
        <div className={styles.takeover} data-manual={manual}>
          <span role="status">{t(ns + "control." + hint)}</span>
          {permitted && supported && (
            <button
              type="button"
              disabled={busy || (!isConnected && !manual) || !matching}
              onClick={() => {
                cancelPointer();
                sendAction({ type: manual ? "resume" : "takeover" });
              }}
            >
              {manual || state === "returning"
                ? t(ns + "handBack")
                : t(ns + "takeOver")}
            </button>
          )}
        </div>
      )}
      <div className={styles.body}>
        {frame === null && (
          <div className={styles.placeholder}>
            {interrupted ? (
              <>
                <div className={styles.placeholderIcon}>
                  <Smartphone size={24} strokeWidth={1.5} aria-hidden />
                </div>
                {recovery}
              </>
            ) : (
              <>
                <span className={styles.spinner} />
                <span className={styles.placeholderText}>
                  {t(ns + "waitingFrame")}
                </span>
              </>
            )}
          </div>
        )}
        <div
          className={styles.screen}
          style={{ display: frame === null ? "none" : undefined }}
        >
          <canvas
            ref={setCanvasEl}
            className={styles.canvas}
            style={{
              aspectRatio: frame
                ? `${frame.screenWidth}/${frame.screenHeight}`
                : "9/20",
              ["--screen-ratio" as string]: frame
                ? frame.screenWidth / frame.screenHeight
                : 9 / 20,
              opacity: isConnected ? 1 : 0.5,
            }}
            onPointerDown={canInput ? onPointerDown : undefined}
            onPointerMove={canInput ? (e) => sample(e, false) : undefined}
            onPointerUp={canInput ? (e) => sample(e, true) : undefined}
            onPointerCancel={cancelPointer}
            onLostPointerCapture={cancelPointer}
            onWheel={canInput ? onWheel : undefined}
            onContextMenu={(e) => e.preventDefault()}
          />
          {interrupted && frame !== null && (
            <div className={styles.overlay}>{recovery}</div>
          )}
          {frame && (
            <svg
              className={styles.swipe}
              viewBox={"0 0 " + frame.screenWidth + " " + frame.screenHeight}
              aria-hidden
            >
              <polyline
                ref={trail}
                stroke="#2c87f6"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          )}
        </div>
      </div>

      {frame !== null && (
        <div className={styles.footer}>
          {canInput &&
            supported &&
            (!restricted ||
              device.running_operation === "account_identity") && (
              <div className={styles.options}>
                {(!restricted || device.running_operation === "audit") && (
                  <label>
                    {t(ns + "wheel")}
                    <select
                      value={restricted ? "precise" : speed}
                      disabled={restricted}
                      onChange={(e) => setSpeed(e.target.value as SwipeSpeed)}
                    >
                      {["fast", "steady", "precise", "fine"].map((k) => (
                        <option value={k} key={k}>
                          {t(ns + "speeds." + k)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {canType && (
                  <label>
                    {t(ns + "editMode")}
                    <select
                      value={mode}
                      onChange={(e) => setMode(e.target.value as EditMode)}
                    >
                      {["replace", "append", "insert", "replace_selection"].map(
                        (k) => (
                          <option value={k} key={k}>
                            {t(ns + "modes." + k)}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                )}
                {(!restricted ||
                  device.running_operation === "account_identity") && (
                  <button
                    type="button"
                    onClick={() =>
                      sendAction({ type: "press_key", key: "back" })
                    }
                  >
                    {t(ns + "back")}
                  </button>
                )}
              </div>
            )}
          {canType && (
            <div className={styles.inputRow}>
              <input
                maxLength={10000}
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  // Enter mid-IME-composition confirms the candidate, not a send.
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    sendText();
                  if (e.key === "Escape") setTextInput("");
                }}
                placeholder={t(
                  "companionPhone.mirror.textPlaceholder",
                  "输入文字发送到手机…",
                )}
                className={styles.textInput}
              />
              <button
                type="button"
                className={styles.sendButton}
                onClick={sendText}
                disabled={!textInput || (!supported && mode !== "replace")}
                aria-label={t("companionPhone.mirror.send", "发送")}
              >
                <Send size={14} />
              </button>
            </div>
          )}
          <div className={styles.infoRow}>
            <span>
              {frame.source === "binary" ? "H.264" : t(ns + "standard")} ·{" "}
              {frame.screenWidth}×{frame.screenHeight}
            </span>
            {frame.currentApp && (
              <span className={styles.currentApp}>{frame.currentApp}</span>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
