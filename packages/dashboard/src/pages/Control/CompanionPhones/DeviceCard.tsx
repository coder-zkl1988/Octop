import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Popconfirm, Tooltip } from "antd";
import {
  Activity,
  AlertTriangle,
  AppWindow,
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  History,
  MonitorSmartphone,
  OctagonX,
  Pencil,
  Smartphone,
  Unlink,
} from "lucide-react";
import cx from "classnames";
import type { CompanionDevice } from "../../../api/modules/mobile";
import { useDeviceThumbnail } from "./useDeviceThumbnail";
import styles from "./DeviceCard.module.less";

type CardStatus = "idle" | "busy" | "offline";

function cardStatus(device: CompanionDevice): CardStatus {
  if (!device.online) return "offline";
  return device.running_task_id ? "busy" : "idle";
}

function BatteryGlyph({
  level,
  charging,
}: {
  level: number;
  charging: boolean;
}) {
  if (charging) return <BatteryCharging size={14} strokeWidth={1.9} />;
  if (level <= 20) return <BatteryLow size={14} strokeWidth={1.9} />;
  if (level <= 65) return <BatteryMedium size={14} strokeWidth={1.9} />;
  return <BatteryFull size={14} strokeWidth={1.9} />;
}

interface Props {
  device: CompanionDevice;
  /** Stream a live thumbnail (only while the page is visible). */
  liveThumbnail: boolean;
  canManage?: boolean;
  canView?: boolean;
  canStop?: boolean;
  onStop: (deviceId: string) => Promise<void>;
  onHistory: (device: CompanionDevice) => void;
  onViewScreen: (device: CompanionDevice, readOnly?: boolean) => void;
  onRename: (deviceId: string, name: string) => Promise<void>;
  onUnpair: (deviceId: string) => Promise<void>;
}

/** Live screen thumbnail inside the mini phone frame. */
function LiveThumbnail({ id }: { id: string }) {
  const src = useDeviceThumbnail(id, true);
  return src ? (
    <img src={src} alt="" className={styles.thumbImg} />
  ) : (
    <span className={styles.thumbPlaceholder}>
      <Smartphone size={24} strokeWidth={1.4} />
    </span>
  );
}

function DeviceCard({
  device,
  liveThumbnail,
  canManage = true,
  canView = true,
  canStop = true,
  onStop,
  onViewScreen,
  onHistory,
  onRename,
  onUnpair,
}: Props) {
  const { t } = useTranslation();
  const [stopping, setStopping] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const status = cardStatus(device);
  const card = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !card.current) return;
    const observer = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) setVisible(latest.isIntersecting);
    });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, []);
  const streaming =
    visible && liveThumbnail && device.online && !device.not_ready_reason;
  const isBlockingWarning = Boolean(device.online && device.not_ready_reason);
  const warning = !device.online
    ? null
    : device.not_ready_reason === "ACCESSIBILITY_OFF"
      ? t("companionPhone.accessibilityOff", "无障碍已关闭")
      : device.not_ready_reason === "DEVICE_LOCKED"
        ? t("companionPhone.locked", "已锁屏")
        : device.background_restricted
          ? t("companionPhone.backgroundRestricted", "后台受限")
          : device.power_save
            ? t("companionPhone.powerSave", "省电模式")
            : device.battery_optimized
              ? t("companionPhone.batteryOptimized", "电池优化中")
              : null;
  const displayName = device.name || device.model || device.device_id;
  const subtitleText = device.name ? device.model : device.device_id;
  const currentTask =
    device.running_task ||
    (device.running_operation
      ? t(
          "companionPhone.receipts.kinds." + device.running_operation,
          t("companionPhone.receipts.kinds.task", "桌面任务"),
        )
      : "");
  const waiting = device.running_state?.startsWith("waiting_");
  const statusLabel = {
    idle: t("companionPhone.status.idle", "空闲"),
    busy: waiting
      ? t("companionPhone.receipts.needsYou", "待处理")
      : t("companionPhone.status.busy", "执行中"),
    offline: t("companionPhone.status.offline", "离线"),
  }[status];

  const batteryLevel =
    device.battery_level !== null
      ? Math.max(0, Math.min(100, device.battery_level))
      : null;
  const batteryTone =
    batteryLevel === null
      ? "normal"
      : device.is_charging
        ? "charging"
        : batteryLevel <= 20
          ? "low"
          : "normal";

  const commitRename = async () => {
    setEditing(false);
    const name = draft.trim();
    if (name !== device.name) await onRename(device.device_id, name);
  };

  const stop = async () => {
    setStopping(true);
    try {
      await onStop(device.device_id);
    } finally {
      setStopping(false);
    }
  };

  return (
    <article
      className={cx(styles.card, status === "offline" && styles.cardOffline)}
      ref={card}
    >
      <div className={styles.thumbStage}>
        <button
          type="button"
          disabled={!device.online || !canView}
          aria-label={t("companionPhone.mirror.previewDevice", {
            device: device.name || device.device_id,
          })}
          className={cx(
            styles.phoneFrame,
            device.online && styles.phoneFrameClickable,
          )}
          onClick={() => onViewScreen(device, true)}
        >
          <span className={styles.phoneNotch} aria-hidden />
          {streaming ? (
            <LiveThumbnail id={device.device_id} />
          ) : (
            <span className={styles.thumbPlaceholder}>
              <Smartphone size={26} strokeWidth={1.4} />
            </span>
          )}
          {device.online && (
            <span className={styles.thumbHoverScrim} aria-hidden>
              <MonitorSmartphone size={16} strokeWidth={1.9} />
              {t("companionPhone.mirror.previewOnly")}
            </span>
          )}
        </button>
      </div>

      <div className={styles.content}>
        <div className={styles.header}>
          <div className={styles.titleRow}>
            <div className={styles.nameWrap}>
              {editing ? (
                <input
                  autoFocus
                  className={styles.nameInput}
                  value={draft}
                  maxLength={64}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => void commitRename()}
                  onKeyDown={(e) => {
                    // Device names are often Chinese: Enter mid-IME-composition
                    // confirms the candidate and must not commit the rename.
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.currentTarget.blur();
                    }
                    if (e.key === "Escape") setEditing(false);
                  }}
                />
              ) : (
                <>
                  <span className={styles.name} title={displayName}>
                    {displayName}
                  </span>
                  <button
                    type="button"
                    className={styles.iconButton}
                    disabled={!canManage}
                    title={t("companionPhone.rename", "重命名")}
                    onClick={() => {
                      setDraft(device.name || device.model);
                      setEditing(true);
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                </>
              )}
            </div>

            <div className={styles.headerRight}>
              <Tooltip
                title={
                  currentTask
                    ? t(
                        "companionPhone.runningTask",
                        "第 {{step}} 步：{{task}}",
                        {
                          step: device.running_step ?? 0,
                          task: currentTask,
                        },
                      )
                    : undefined
                }
              >
                <span className={cx(styles.status, styles[status])}>
                  <span className={styles.statusDot} />
                  {statusLabel}
                </span>
              </Tooltip>

              <button
                type="button"
                className={styles.iconButton}
                title={t("companionPhone.receipts.title", "任务记录与对账")}
                aria-label={t(
                  "companionPhone.receipts.title",
                  "任务记录与对账",
                )}
                onClick={() => onHistory(device)}
              >
                <History size={15} aria-hidden />
              </button>
              <Popconfirm
                title={t("companionPhone.unpairConfirm", "解绑这台手机？")}
                description={t(
                  "companionPhone.unpairConfirmDesc",
                  "解绑后手机需要重新扫码才能连接。",
                )}
                onConfirm={() => onUnpair(device.device_id)}
              >
                <button
                  type="button"
                  className={cx(styles.iconButton, styles.unpairButton)}
                  disabled={!canManage}
                  title={t("companionPhone.unpair", "解绑")}
                >
                  <Unlink size={13} />
                </button>
              </Popconfirm>
            </div>
          </div>

          <div className={styles.modelRow}>
            <span className={styles.model} title={subtitleText}>
              {subtitleText}
            </span>
          </div>
        </div>

        {warning && (
          <div
            className={cx(
              styles.warningPill,
              isBlockingWarning
                ? styles.warningBlocking
                : styles.warningCaution,
            )}
            title={warning}
          >
            <AlertTriangle size={13} strokeWidth={2} aria-hidden />
            <span className={styles.warningLabel}>
              {t("companionPhone.deviceState", "手机状态")}
            </span>
            <span className={styles.warningValue}>{warning}</span>
          </div>
        )}

        <dl className={styles.meta}>
          {status === "busy" && currentTask ? (
            <div className={styles.metaRow}>
              <dt className={styles.metaTerm}>
                <Activity size={13} strokeWidth={1.8} aria-hidden />
                <span>{t("companionPhone.currentTask", "当前任务")}</span>
              </dt>
              <dd
                className={cx(styles.metaVal, styles.metaTask)}
                title={currentTask}
              >
                {waiting
                  ? t(
                      "companionPhone.receipts.states." + device.running_state,
                      "请在手机上处理",
                    )
                  : t(
                      "companionPhone.runningTask",
                      "第 {{step}} 步：{{task}}",
                      {
                        step: device.running_step ?? 0,
                        task: currentTask,
                      },
                    )}
              </dd>
            </div>
          ) : null}

          {device.current_app ? (
            <div className={styles.metaRow}>
              <dt className={styles.metaTerm}>
                <AppWindow size={13} strokeWidth={1.8} aria-hidden />
                <span>{t("companionPhone.currentApp", "当前应用")}</span>
              </dt>
              <dd
                className={cx(styles.metaVal, styles.metaMono)}
                title={device.current_app}
              >
                {device.current_app}
              </dd>
            </div>
          ) : null}

          {batteryLevel !== null ? (
            <div className={styles.metaRow}>
              <dt className={styles.metaTerm}>
                <span
                  className={cx(
                    styles.batteryIcon,
                    styles[`battery_${batteryTone}`],
                  )}
                  aria-hidden
                >
                  <BatteryGlyph
                    level={batteryLevel}
                    charging={Boolean(device.is_charging)}
                  />
                </span>
                <span>{t("companionPhone.battery", "电量")}</span>
              </dt>
              <dd className={styles.batteryVal}>
                <span className={styles.batteryBar} aria-hidden>
                  <span
                    className={cx(
                      styles.batteryFill,
                      styles[`batteryFill_${batteryTone}`],
                    )}
                    style={{ width: `${batteryLevel}%` }}
                  />
                </span>
                <span className={styles.batteryPct}>{batteryLevel}%</span>
                {device.is_charging ? (
                  <span className={styles.charging}>⚡</span>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>

        <div className={styles.actions}>
          {/* Always rendered, disabled when idle, so the control has a fixed spot. */}
          <Button
            size="small"
            danger
            type={status === "busy" ? "primary" : "text"}
            className={cx(
              styles.stopBtn,
              status !== "busy" && styles.stopBtnIdle,
            )}
            icon={<OctagonX size={13} />}
            disabled={!canStop || status !== "busy"}
            loading={stopping}
            onClick={() => void stop()}
          >
            {t("companionPhone.emergencyStop", "紧急停止")}
          </Button>
          <Button
            size="small"
            type={device.online ? "primary" : "default"}
            className={styles.viewBtn}
            icon={<MonitorSmartphone size={14} />}
            disabled={!device.online || !canView}
            onClick={() => onViewScreen(device)}
          >
            {t("companionPhone.viewScreen", "查看屏幕")}
          </Button>
        </div>
      </div>
    </article>
  );
}

// A heartbeat updates last_seen but does not change any visible card fields.
// Skip hundreds of unchanged Ant controls while preserving local edit state.
const cardFields = [
  "device_id",
  "pairing_id",
  "model",
  "name",
  "manufacturer",
  "online",
  "running_task_id",
  "running_operation",
  "running_state",
  "running_step",
  "running_task",
  "current_app",
  "battery_level",
  "is_charging",
  "power_save",
  "battery_optimized",
  "background_restricted",
  "not_ready_reason",
  "android_sdk",
  "screen_width",
  "screen_height",
] as const;

export default memo(
  DeviceCard,
  (before, after) =>
    before.canManage === after.canManage &&
    before.canView === after.canView &&
    before.canStop === after.canStop &&
    before.liveThumbnail === after.liveThumbnail &&
    before.onStop === after.onStop &&
    before.onRename === after.onRename &&
    before.onViewScreen === after.onViewScreen &&
    before.onHistory === after.onHistory &&
    before.onUnpair === after.onUnpair &&
    cardFields.every((key) => before.device[key] === after.device[key]),
);
