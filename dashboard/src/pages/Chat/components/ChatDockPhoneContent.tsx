import { lazy, Suspense, useState } from "react";
import { Segmented, Spin } from "antd";
import { QrCode, Usb } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useServerCapabilities } from "../../../hooks/useServerCapabilities";
import styles from "./ChatDockPhoneContent.module.less";

const CompanionPhonesPanel = lazy(
  () => import("../../Control/CompanionPhones"),
);
const RemoteAndroidPage = lazy(() => import("../../Control/RemoteAndroid"));

interface ChatDockPhoneContentProps {
  isVisible: boolean;
}

export default function ChatDockPhoneContent({
  isVisible,
}: ChatDockPhoneContentProps) {
  const { t } = useTranslation();
  const { mobileEnabled, companionEnabled } = useServerCapabilities();
  const defaultTab = companionEnabled || !mobileEnabled ? "app" : "adb";
  const [tab, setTab] = useState<"app" | "adb">(defaultTab);

  const showSwitch = companionEnabled && mobileEnabled;
  const activeTab: "app" | "adb" =
    tab === "app" && companionEnabled ? "app" : mobileEnabled ? "adb" : "app";

  return (
    <div className={styles.wrap}>
      {showSwitch && (
        <div className={styles.bar}>
          <Segmented
            size="small"
            value={activeTab}
            onChange={(v) => setTab(v as "app" | "adb")}
            options={[
              {
                value: "app",
                label: (
                  <span className={styles.tabLabel}>
                    <QrCode size={13} />
                    {t("phoneHub.tabs.app", "手机 App")}
                  </span>
                ),
              },
              {
                value: "adb",
                label: (
                  <span className={styles.tabLabel}>
                    <Usb size={13} />
                    {t("phoneHub.tabs.adb", "ADB 投屏")}
                  </span>
                ),
              },
            ]}
          />
        </div>
      )}
      <div className={styles.body}>
        <Suspense
          fallback={
            <div className={styles.loading}>
              <Spin size="small" />
            </div>
          }
        >
          {activeTab === "app" ? (
            <CompanionPhonesPanel isVisible={isVisible} />
          ) : (
            <RemoteAndroidPage embedded isVisible={isVisible} />
          )}
        </Suspense>
      </div>
    </div>
  );
}
