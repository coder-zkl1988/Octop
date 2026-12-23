import { AppWindow, Smartphone } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { navAllowed } from "../../utils/permissions";
import styles from "../EnterpriseCapabilityHubBar/index.module.less";

interface HubTab {
  key: "apps" | "phone";
  path: string;
  labelKey: string;
  fallback: string;
  icon: typeof AppWindow;
}

const HUB_TABS: HubTab[] = [
  {
    key: "apps",
    path: "/apps",
    labelKey: "enterpriseShell.hub.apps",
    fallback: "应用",
    icon: AppWindow,
  },
  {
    key: "phone",
    path: "/phone",
    labelKey: "enterpriseShell.hub.devices",
    fallback: "设备",
    icon: Smartphone,
  },
];

/**
 * WorkBuddy-style unified top tab bar spanning 应用 / 设备
 * in Tabby enterprise desktop mode, matching EnterpriseCapabilityHubBar.
 */
export default function EnterpriseAppsDevicesHubBar() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useCurrentUser();

  const visibleTabs = HUB_TABS.filter(
    (tab) => tab.key === "apps" || navAllowed(user, tab.key),
  );
  if (visibleTabs.length <= 1) return null;

  return (
    <div
      className={styles.bar}
      role="tablist"
      aria-label={t("enterpriseShell.nav.appsAndDevices", "应用·设备")}
    >
      {visibleTabs.map((tab) => {
        const Icon = tab.icon;
        const active =
          tab.key === "apps"
            ? location.pathname === "/apps"
            : location.pathname === "/phone" ||
              location.pathname.startsWith("/phone/");
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            className={cx(styles.tab, active && styles.tabActive)}
            onClick={() => navigate(tab.path)}
          >
            <Icon size={17} strokeWidth={active ? 2.1 : 1.75} aria-hidden />
            <span>{t(tab.labelKey, tab.fallback)}</span>
          </button>
        );
      })}
    </div>
  );
}
