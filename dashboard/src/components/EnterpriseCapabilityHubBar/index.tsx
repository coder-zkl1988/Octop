import { GraduationCap, Link2, Sparkles } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { navAllowed } from "../../utils/permissions";
import styles from "./index.module.less";

interface HubTab {
  key: "experts" | "skill-packages" | "connectors";
  path: string;
  labelKey: string;
  fallback: string;
  icon: typeof GraduationCap;
}

const HUB_TABS: HubTab[] = [
  {
    key: "experts",
    path: "/experts",
    labelKey: "enterpriseShell.hub.experts",
    fallback: "专家",
    icon: GraduationCap,
  },
  {
    key: "skill-packages",
    path: "/skill-packages",
    labelKey: "enterpriseShell.hub.skills",
    fallback: "技能",
    icon: Sparkles,
  },
  {
    key: "connectors",
    path: "/connectors",
    labelKey: "enterpriseShell.hub.connectors",
    fallback: "连接器",
    icon: Link2,
  },
];

/**
 * WorkBuddy-style unified top tab bar spanning 专家 / 技能 / 连接器
 * in Tabby enterprise desktop mode.
 */
export default function EnterpriseCapabilityHubBar() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useCurrentUser();

  const visibleTabs = HUB_TABS.filter((tab) => navAllowed(user, tab.key));
  if (visibleTabs.length <= 1) return null;

  return (
    <div
      className={styles.bar}
      role="tablist"
      aria-label={t("enterpriseShell.nav.capabilityHub", "专家·技能·连接器")}
    >
      {visibleTabs.map((tab) => {
        const Icon = tab.icon;
        const active =
          location.pathname === tab.path ||
          location.pathname.startsWith(`${tab.path}/`);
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
