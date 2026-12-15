import { CloudCheck, CloudOff, CloudUpload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useEnterprise } from "../enterprise/EnterpriseContext";
import { useEnterpriseSettingsModal } from "../enterprise/SettingsModalContext";
import { formatPercent, formatPoints } from "../enterprise/format";
import { isEnterpriseDesktopShell } from "../utils/enterpriseShell";
import styles from "./SidebarEnterprise.module.less";

/** Tenant identity, also used as the heading of the enterprise balance card. */
export function SidebarTenantChip() {
  const { t } = useTranslation();
  const { snapshot } = useEnterprise();
  if (!snapshot) return null;
  return (
    <span className={styles.tenant} title={t("enterprise.core.tenantTitle")}>
      <span className={styles.tenantMark} aria-hidden>
        {snapshot.tenant.mark}
      </span>
      <span className={styles.tenantName} title={snapshot.tenant.name}>
        {snapshot.tenant.name}
      </span>
      <span className={styles.tenantTag}>{t("enterprise.core.edition")}</span>
    </span>
  );
}

/** Sync dot + label; shared by the sidebar and the chat header chip. */
export function useSyncLabel(): {
  text: string;
  tone: "ok" | "pending" | "offline";
} {
  const { t } = useTranslation();
  const { snapshot, syncState } = useEnterprise();
  if (syncState === "offline") {
    return { text: t("enterprise.core.sync.offline"), tone: "offline" };
  }
  if (syncState === "pending") {
    return {
      text: t("enterprise.core.sync.pending", {
        count: snapshot?.sync.pending ?? 0,
      }),
      tone: "pending",
    };
  }
  return { text: t("enterprise.core.sync.synced"), tone: "ok" };
}

/** Footer block for the tenant balance and sync status. */
export function SidebarEnterpriseStatus({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const { t } = useTranslation();
  const { snapshot } = useEnterprise();
  const { openSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();
  if (!snapshot) return null;
  const { tenant, quota } = snapshot;
  const balance = formatPoints(tenant.balancePoints);
  const pct = Math.min(
    100,
    Number(formatPercent(quota.usedPoints, quota.quotaPoints)),
  );

  return (
    <div className={styles.ent}>
      <button
        type="button"
        className={styles.bal}
        title={t("enterprise.core.accountAndUsage")}
        onClick={() =>
          enterpriseShell ? openSettings("account") : onNavigate("/account")
        }
      >
        {enterpriseShell && <SidebarTenantChip />}
        <span className={styles.balRow}>
          <span className={styles.balLabel}>
            {t("enterprise.core.tenantRemaining")}
          </span>
          <span className={styles.balVal}>
            <span className={`num ${styles.balNum}`}>{balance}</span>{" "}
            {t("enterprise.core.points")}
          </span>
        </span>
        {!enterpriseShell && (
          <>
            <span className={`${styles.balRow} ${styles.balRowMeta}`}>
              <span>{t("enterprise.core.monthUsage")}</span>
              <span className={`num ${styles.balMetaNum}`}>
                {formatPoints(quota.usedPoints)} /{" "}
                {formatPoints(quota.quotaPoints)}
              </span>
            </span>
            <span className={styles.balTrack} aria-hidden>
              <span className={styles.balFill} style={{ width: `${pct}%` }} />
            </span>
          </>
        )}
      </button>
      {!enterpriseShell && <SidebarSyncButton onNavigate={onNavigate} />}
    </div>
  );
}

export function SidebarSyncButton({
  onNavigate,
}: {
  onNavigate: (path: string) => void;
}) {
  const { snapshot } = useEnterprise();
  const { openSettings } = useEnterpriseSettingsModal();
  const sync = useSyncLabel();
  const enterpriseShell = isEnterpriseDesktopShell();
  if (!snapshot) return null;
  const SyncIcon = { ok: CloudCheck, pending: CloudUpload, offline: CloudOff }[
    sync.tone
  ];
  return (
    <button
      type="button"
      className={styles.sync}
      data-tone={sync.tone}
      title={sync.text}
      aria-label={sync.text}
      onClick={() =>
        enterpriseShell ? openSettings("data", "sync") : onNavigate("/sync")
      }
    >
      {enterpriseShell ? (
        <SyncIcon size={18} strokeWidth={1.75} aria-hidden />
      ) : (
        <>
          <span className={styles.syncDot} aria-hidden />
          <span>{sync.text}</span>
        </>
      )}
    </button>
  );
}
