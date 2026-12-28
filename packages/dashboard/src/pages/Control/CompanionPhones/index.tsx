import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Modal, Popover, Space, Spin, Typography } from "antd";
import { QRCodeSVG } from "qrcode.react";
import { Download, QrCode, RefreshCw, Smartphone } from "lucide-react";
import { message } from "@/utils/antdMessage";
import {
  companionApi,
  type CompanionDevice,
  type CompanionPairing,
  type CompanionSettings,
} from "../../../api/modules/mobile";
import { useEnterprise } from "../../../enterprise/EnterpriseContext";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import DeviceCard from "./DeviceCard";
import MirrorPanel from "./MirrorPanel";
import ReceiptDrawer from "./ReceiptDrawer";
import styles from "./index.module.less";

const DEVICES_POLL_MS = 3000;
/** Where tabby publishes the companion app (same link as its devices page). */
const APP_DOWNLOAD_URL =
  "https://downloads.happywork.today/releases/app-release.apk";

interface CompanionPhonesPanelProps {
  isVisible?: boolean;
}

export default function CompanionPhonesPanel({
  isVisible = true,
}: CompanionPhonesPanelProps) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const isAdmin = user?.role === "admin";
  const { snapshot } = useEnterprise();
  const permits = (key: string) =>
    snapshot?.policy?.schema !== 2 ||
    !!snapshot.policy.permissions?.includes(key);
  const canPair = permits("mobile_pair");
  const canView = permits("mobile_view");
  const canControl = permits("mobile_control");
  const navigate = useNavigate();
  const [foreground, setForeground] = useState(() => !document.hidden);
  useEffect(() => {
    const changed = () => setForeground(!document.hidden);
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  const active = isVisible && foreground;
  const [devices, setDevices] = useState<CompanionDevice[] | null>(null);
  const [settings, setSettings] = useState<CompanionSettings | null>(null);
  const [pairingState, setPairingState] = useState<
    CompanionPairing | "loading" | "failed" | null
  >(null);
  const [history, setHistory] = useState<CompanionDevice | null>(null);
  const historyDevice =
    history &&
    devices?.find(
      (d) =>
        d.device_id === history.device_id &&
        d.pairing_id === history.pairing_id,
    );
  const [lastPaired, setLastPaired] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [previewOnly, setPreviewOnly] = useState(false);
  const [mirrorDevice, setMirrorDevice] = useState<CompanionDevice | null>(
    null,
  );
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const pairing = typeof pairingState === "object" ? pairingState : null;
  const claimedBy = pairing?.pairing_id
    ? devices?.find((d) => d.pairing_id === pairing.pairing_id)
    : undefined;
  const pairingBusy = pairingState === "loading" || !!claimedBy;
  const pollMs = pairingState !== null ? 1000 : DEVICES_POLL_MS;

  const pending = useRef<Promise<void> | null>(null);
  const loadDevices = useCallback(() => {
    if (!pending.current) {
      pending.current = companionApi
        .devices()
        .then((data) => setDevices(data.devices))
        .catch(() => setDevices((prev) => prev ?? []))
        .finally(() => {
          pending.current = null;
        });
    }
    return pending.current;
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await companionApi.settings());
    } catch {
      setSettings(null);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadSettings();
    const timer = window.setInterval(() => void loadSettings(), 15_000);
    return () => window.clearInterval(timer);
  }, [active, loadSettings]);

  useEffect(() => {
    if (!active) return;
    void loadDevices();
    const timer = window.setInterval(() => void loadDevices(), pollMs);
    return () => window.clearInterval(timer);
  }, [active, loadDevices, pollMs]);

  useEffect(() => {
    if (!isVisible) {
      setPairingState(null);
      return;
    }
    if (pairingState !== "loading") return;
    let active = true;
    void companionApi.createPairing().then(
      (data) => {
        if (!active) return;
        setNow(Math.floor(Date.now() / 1000));
        setPairingState(data);
      },
      () => {
        if (active) setPairingState("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [isVisible, pairingState]);

  useEffect(() => {
    if (!claimedBy || !isVisible) return;
    setLastPaired(claimedBy.name || claimedBy.model || claimedBy.device_id);
    setPairingState("loading");
  }, [claimedBy, isVisible]);

  useEffect(() => {
    if (!pairing) return;
    const timer = window.setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [pairing]);

  // Keep the open mirror's header in sync, and drop it if the phone is unpaired.
  useEffect(() => {
    if (!mirrorDevice || !devices) return;
    const current = devices.find((d) => d.device_id === mirrorDevice.device_id);
    if (!current || current.pairing_id !== mirrorDevice.pairing_id)
      setMirrorDevice(null);
    else if (current !== mirrorDevice) setMirrorDevice(current);
  }, [devices, mirrorDevice]);

  useEffect(() => {
    if (!canPair) setPairingState(null);
    if (!canView) setMirrorDevice(null);
  }, [canPair, canView]);

  const startPairing = () => {
    if (!canPair) return;
    setLastPaired("");
    setPairingState("loading");
  };

  const refresh = () => {
    setRefreshing(true);
    void Promise.all([loadDevices(), loadSettings()]).finally(() =>
      window.setTimeout(() => setRefreshing(false), 300),
    );
  };

  const stopTask = useCallback(
    async (deviceId: string) => {
      try {
        await companionApi.cancelTask(deviceId);
        message.success(t("companionPhone.stopped", "已停止任务"));
      } catch {
        message.error(t("companionPhone.stopFailed", "停止失败"));
      } finally {
        void loadDevices();
      }
    },
    [loadDevices, t],
  );

  const renameDevice = useCallback(
    async (deviceId: string, name: string) => {
      try {
        await companionApi.rename(deviceId, name);
      } catch {
        message.error(t("companionPhone.renameFailed", "重命名失败"));
      } finally {
        void loadDevices();
      }
    },
    [loadDevices, t],
  );

  const unpair = useCallback(
    async (deviceId: string) => {
      try {
        await companionApi.unpair(deviceId);
        message.success(t("companionPhone.unpaired", "已解绑"));
      } catch {
        message.error(t("companionPhone.unpairFailed", "解绑失败"));
      } finally {
        void loadDevices();
      }
    },
    [loadDevices, t],
  );

  const viewScreen = useCallback(
    (device: CompanionDevice, readOnly = false) => {
      setPreviewOnly(readOnly);
      if (mirrorDevice?.device_id === device.device_id) {
        // Same phone again: remount to reconnect the stream.
        setMirrorDevice(null);
        requestAnimationFrame(() => setMirrorDevice(device));
      } else {
        setMirrorDevice(device);
      }
    },
    [mirrorDevice?.device_id],
  );

  const secondsLeft = pairing ? Math.max(0, pairing.expires_at - now) : 0;
  const activeCode = secondsLeft > 0 && !claimedBy ? pairing : null;

  const downloadButton = (
    <Popover
      trigger="click"
      placement="bottomRight"
      content={
        <div className={styles.downloadPopover}>
          <div className={styles.qrBox}>
            <QRCodeSVG value={APP_DOWNLOAD_URL} size={160} level="M" />
          </div>
          <span>{t("companionPhone.downloadHint", "扫描下载 Tabby App")}</span>
        </div>
      }
    >
      <Button icon={<Download size={14} />}>
        {t("companionPhone.download", "下载 Tabby")}
      </Button>
    </Popover>
  );

  return (
    <div className={styles.page}>
      <div className={styles.main} data-companion-phones="main">
        <div className={styles.toolbar}>
          <Typography.Text type="secondary" className={styles.intro}>
            {t(
              "companionPhone.intro",
              "在手机上安装 Tabby App 并扫码配对后，Agent 可以把整段任务交给手机自主完成，无需 USB 或 ADB。",
            )}
          </Typography.Text>
          <Space size={8} wrap>
            {downloadButton}
            <Button
              icon={<RefreshCw size={14} />}
              onClick={refresh}
              loading={refreshing}
            >
              {t("companionPhone.refresh", "刷新")}
            </Button>
            <Button
              type="primary"
              icon={<QrCode size={14} />}
              disabled={!canPair}
              loading={pairingBusy}
              onClick={startPairing}
            >
              {t("companionPhone.addPhone", "扫码连接")}
            </Button>
          </Space>
        </div>

        {settings && !settings.ready ? (
          <Alert
            type="warning"
            showIcon
            message={t(
              "companionPhone.modelNotReady",
              "还没有配置手机端视觉模型，手机暂时无法执行任务。",
            )}
            action={
              isAdmin ? (
                <Button
                  size="small"
                  type="primary"
                  onClick={() => navigate("/admin/models?tab=phone")}
                >
                  {t("companionPhone.configureModel", "前往配置")}
                </Button>
              ) : undefined
            }
            description={
              isAdmin
                ? undefined
                : t("companionPhone.askAdmin", "请联系管理员配置手机端模型")
            }
          />
        ) : null}

        {devices === null ? (
          <div className={styles.loading}>
            <Spin />
          </div>
        ) : devices.length === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}>
              <Smartphone size={24} strokeWidth={1.5} />
            </div>
            <div className={styles.emptyTitle}>
              {t("companionPhone.empty", "还没有配对的手机")}
            </div>
            <div className={styles.emptyHint}>
              {t(
                "companionPhone.emptyHint",
                "在手机上打开 Tabby App，点击「扫码连接」扫描配对二维码即可连接。",
              )}
            </div>
            <Button
              type="primary"
              icon={<QrCode size={14} />}
              disabled={!canPair}
              loading={pairingBusy}
              onClick={startPairing}
            >
              {t("companionPhone.addPhoneLong", "扫码连接手机")}
            </Button>
          </div>
        ) : (
          <div className={styles.grid}>
            {devices.map((device) => (
              <DeviceCard
                key={device.device_id}
                device={device}
                canManage={canPair}
                canView={canView}
                canStop={permits("mobile_tasks")}
                liveThumbnail={
                  canView &&
                  active &&
                  mirrorDevice?.device_id !== device.device_id
                }
                onStop={stopTask}
                onViewScreen={viewScreen}
                onHistory={setHistory}
                onRename={renameDevice}
                onUnpair={unpair}
              />
            ))}
          </div>
        )}
      </div>

      {active && historyDevice && (
        <ReceiptDrawer
          key={historyDevice.pairing_id}
          device={historyDevice}
          onClose={() => setHistory(null)}
        />
      )}
      {active && canView && mirrorDevice && (
        <div className={styles.mirrorColumn}>
          <MirrorPanel
            key={mirrorDevice.pairing_id}
            device={mirrorDevice}
            previewOnly={previewOnly || !canControl}
            lockedPreview={!canControl}
            onPreviewChange={setPreviewOnly}
            onClose={() => setMirrorDevice(null)}
          />
        </div>
      )}

      <Modal
        open={isVisible && pairingState !== null}
        title={t("companionPhone.pairTitle", "扫码添加手机")}
        footer={null}
        onCancel={() => setPairingState(null)}
        destroyOnHidden
      >
        {pairingState !== null ? (
          <div className={styles.pairBody}>
            {pairing && !pairing.reachable_from_lan ? (
              <Alert
                type="warning"
                showIcon
                message={t(
                  "companionPhone.loopbackTitle",
                  "Tabby 只监听本机，手机无法通过 Wi-Fi 连接",
                )}
                description={t(
                  "companionPhone.loopbackDesc",
                  "请用 OCTOP_BIND_HOST=0.0.0.0 启动 Tabby 后重新生成二维码，或在 USB 连接下执行 adb reverse 把端口转发到手机。",
                )}
              />
            ) : null}
            <div role="status">
              {lastPaired && activeCode
                ? t(
                    "companionPhone.pairedNext",
                    "{{model}} 已配对，可用下一台手机扫描新码。",
                    { model: lastPaired },
                  )
                : null}
            </div>
            <div className={styles.qr}>
              {activeCode ? (
                <QRCodeSVG value={activeCode.url} size={220} />
              ) : pairingBusy ? (
                <div className={styles.qrExpired}>
                  <Spin />
                </div>
              ) : (
                <div className={styles.qrExpired}>
                  <span role={pairingState === "failed" ? "alert" : undefined}>
                    {pairingState === "failed"
                      ? t("companionPhone.pairFailed", "生成配对二维码失败")
                      : t("companionPhone.expired", "二维码已过期")}
                  </span>
                  <Button
                    size="small"
                    onClick={() => setPairingState("loading")}
                  >
                    {t("companionPhone.regenerate", "重新生成")}
                  </Button>
                </div>
              )}
            </div>
            {activeCode ? (
              <>
                <Typography.Text type="secondary" className={styles.expiry}>
                  {t(
                    "companionPhone.expiresIn",
                    "{{minutes}}:{{seconds}} 后过期",
                    {
                      minutes: Math.floor(secondsLeft / 60),
                      seconds: String(secondsLeft % 60).padStart(2, "0"),
                    },
                  )}
                </Typography.Text>
                <Typography.Paragraph
                  copyable={{ text: activeCode.url }}
                  className={styles.pairUrl}
                >
                  {activeCode.url}
                </Typography.Paragraph>
              </>
            ) : null}
            <ol className={styles.steps}>
              <li>
                {t("companionPhone.step1", "在手机上安装并打开 Tabby App")}
              </li>
              <li>
                {t(
                  "companionPhone.step2",
                  "按 App 提示开启无障碍服务，并保持手机解锁",
                )}
              </li>
              <li>
                {t(
                  "companionPhone.step3",
                  "每台手机使用一个二维码。连接成功后，等新码出现，再用下一台手机扫描。",
                )}
              </li>
            </ol>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
