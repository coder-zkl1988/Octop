import { Button, message, Popconfirm } from "antd";
import cx from "classnames";
import { Check, Info, Lock } from "lucide-react";
import { useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useLayoutMode } from "../../../context/LayoutModeContext";
import { enterpriseApi } from "../../../enterprise/api/core";
import { useEnterprise } from "../../../enterprise/EnterpriseContext";
import {
  formatInt,
  formatPercent,
  formatPoints,
  formatTokens,
} from "../../../enterprise/format";
import { relativeTimeLabel } from "../../../enterprise/relativeTime";
import type { EnterpriseSnapshot } from "../../../enterprise/types";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { useServerCapabilities } from "../../../hooks/useServerCapabilities";
import { useServerTimezone } from "../../../hooks/useServerTimezone";
import { buildNavSections } from "../../../layouts/sidebarNav";
import { formatServerYmd } from "../../../utils/formatMessageTime";
import styles from "./index.module.less";

const TABS = ["overview", "policy", "devices"] as const;
type AccountTab = (typeof TABS)[number];

function tabFromHash(hash: string): AccountTab {
  const key = hash.replace(/^#/, "");
  return (TABS as readonly string[]).includes(key)
    ? (key as AccountTab)
    : "overview";
}

function Card({
  title,
  desc,
  children,
}: {
  title: ReactNode;
  desc?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {desc ? <p className={styles.cardDesc}>{desc}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Meter({ pct }: { pct: number }) {
  return (
    <div className={styles.bar}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

function OverviewTab({ snapshot }: { snapshot: EnterpriseSnapshot }) {
  const { t } = useTranslation();
  const timeZone = useServerTimezone();
  const { layoutMode, setLayoutMode } = useLayoutMode();
  const { tenant, member, quota, usage, policy, app } = snapshot;
  const isTenantAdmin = member.role === "admin";
  const pct = Math.min(
    100,
    Number(formatPercent(quota.usedPoints, quota.quotaPoints)),
  );
  const total = usage.rows.reduce(
    (acc, r) => ({
      calls: acc.calls + r.calls,
      inputTokens: acc.inputTokens + r.inputTokens,
      outputTokens: acc.outputTokens + r.outputTokens,
      points: acc.points + r.points,
    }),
    { calls: 0, inputTokens: 0, outputTokens: 0, points: 0 },
  );
  const [year, month] = usage.month.split("-").map(Number);
  const monthLabel =
    year && month
      ? t("enterprise.account.usage.month", { year, month })
      : usage.month;
  const balanceOk = tenant.balancePoints > 0;

  return (
    <div className={styles.stack}>
      <section className={cx(styles.card, styles.profileCard)}>
        <div className={styles.who}>
          <span className={styles.whoAv}>{member.name.slice(0, 1)}</span>
          <div className={styles.whoCopy}>
            <div className={styles.whoNameRow}>
              <b className={styles.whoName}>{member.name}</b>
              <span className="is-badge is-badge--brand">
                {t(`enterprise.core.role.${member.role}`)}
              </span>
            </div>
            <div className={styles.whoEmail} title={member.email}>
              {member.email}
            </div>
          </div>
        </div>
        <dl className={styles.metaGrid}>
          <div className={styles.metaItem}>
            <dt className={styles.metaLabel}>
              {t("enterprise.account.loginMethod")}
            </dt>
            <dd className={styles.metaValue}>
              {t(`enterprise.core.loginMethod.${member.loginMethod}`)}
            </dd>
          </div>
          <div className={styles.metaItem}>
            <dt className={styles.metaLabel}>{t("enterprise.account.role")}</dt>
            <dd className={styles.metaValue}>
              {t("enterprise.account.roleAssigned", {
                role: t(`enterprise.core.role.${member.role}`),
              })}
            </dd>
          </div>
          <div className={styles.metaItem}>
            <dt className={styles.metaLabel}>
              {t("enterprise.account.policyVersion")}
            </dt>
            <dd className={styles.metaValue}>
              v{policy.version.replace(/^v/i, "")} ·{" "}
              {t("enterprise.account.policyUpdated", {
                time: relativeTimeLabel(t, policy.updatedAt),
              })}
            </dd>
          </div>
          {policy.fleet?.show_version !== false && (
            <div className={styles.metaItem}>
              <dt className={styles.metaLabel}>
                {t("enterprise.account.appVersion")}
              </dt>
              <dd className={styles.metaValue}>
                {app.version} · {t(`enterprise.core.channel.${app.channel}`)}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <div
        className={cx(styles.statGrid, !isTenantAdmin && styles.statGridSingle)}
      >
        {isTenantAdmin ? (
          <section className={cx(styles.card, styles.statCard)}>
            <div className={styles.statTop}>
              <span className={styles.statLabel}>
                {t("enterprise.account.balance.label")}
                <span
                  className={cx(
                    "is-badge is-badge--dot",
                    balanceOk ? "is-badge--success" : "is-badge--danger",
                  )}
                >
                  {balanceOk
                    ? t("enterprise.account.balance.ok")
                    : t("enterprise.account.balance.exhausted")}
                </span>
              </span>
              <div className={styles.statValue}>
                <span className={styles.statNum}>
                  {formatPoints(tenant.balancePoints)}
                </span>
                <span className={styles.statUnit}>
                  {t("enterprise.core.points")}
                </span>
              </div>
            </div>
            <div className={styles.statMeta}>
              <div>
                {t("enterprise.account.balance.account", {
                  tenant: tenant.name,
                })}
              </div>
              <div>{t("enterprise.account.balance.hint")}</div>
            </div>
          </section>
        ) : null}
        <section className={cx(styles.card, styles.statCard)}>
          <div className={styles.statTop}>
            <span className={styles.statLabel}>
              {t("enterprise.account.quota.label")}
            </span>
            <div className={styles.statValue}>
              <span className={styles.statNum}>
                {formatPoints(quota.usedPoints)}
              </span>
              <span className={styles.statUnit}>
                / {formatPoints(quota.quotaPoints)}{" "}
                {t("enterprise.core.points")}
              </span>
            </div>
          </div>
          <Meter pct={pct} />
          <div className={styles.statMeta}>
            {t("enterprise.account.quotaFoot", {
              date: formatServerYmd(quota.resetAt, timeZone),
              tokens: formatTokens(usage.local.tokens),
            })}
          </div>
        </section>
      </div>

      <Card title={t("enterprise.account.prefs.title")}>
        <div className={styles.lrow}>
          <div className={styles.lrowMain}>
            <div className={styles.lrowTitle}>{t("account.layoutMode")}</div>
            <div className={styles.lrowSub}>{t("account.layoutModeHint")}</div>
          </div>
          <div
            className={styles.seg}
            role="group"
            aria-label={t("account.layoutMode")}
          >
            {(["classic", "minimal"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={layoutMode === mode}
                className={cx(
                  styles.segItem,
                  layoutMode === mode && styles.segItemActive,
                )}
                onClick={() => setLayoutMode(mode)}
              >
                {t(`enterprise.account.prefs.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card
        title={t("enterprise.account.usage.title")}
        desc={t("enterprise.account.usage.subtitle", { month: monthLabel })}
      >
        <div className={styles.tblWrap}>
          <table className={styles.tbl}>
            <thead>
              <tr>
                {[
                  "model",
                  "kind",
                  "calls",
                  "inputTokens",
                  "outputTokens",
                  "points",
                ].map((k) => (
                  <th
                    key={k}
                    className={k !== "model" && k !== "kind" ? styles.r : ""}
                  >
                    {t(`enterprise.account.usage.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {usage.rows.map((r) => (
                <tr key={r.model}>
                  <td>{r.model}</td>
                  <td>
                    {r.kind === "cloud" ? (
                      <span className="is-badge">
                        {t("enterprise.account.usage.cloud")}
                      </span>
                    ) : (
                      <span className="is-badge is-badge--success">
                        {t("enterprise.account.usage.localFree")}
                      </span>
                    )}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {formatInt(r.calls)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {formatTokens(r.inputTokens)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {formatTokens(r.outputTokens)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {r.kind === "local" ? "—" : formatPoints(r.points)}
                  </td>
                </tr>
              ))}
              {usage.rows.length > 1 ? (
                <tr>
                  <td>
                    <b>{t("enterprise.account.usage.total")}</b>
                  </td>
                  <td />
                  <td className={cx(styles.r, styles.num)}>
                    {formatInt(total.calls)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {formatTokens(total.inputTokens)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    {formatTokens(total.outputTokens)}
                  </td>
                  <td className={cx(styles.r, styles.num)}>
                    <b>{formatPoints(total.points)}</b>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function PolicyTab({ snapshot }: { snapshot: EnterpriseSnapshot }) {
  const { t } = useTranslation();
  const timeZone = useServerTimezone();
  const user = useCurrentUser();
  const { mobileEnabled, companionEnabled } = useServerCapabilities();
  const { policy, member, quota, app } = snapshot;
  const cloudModels = snapshot.cloudModels ?? [];
  const localModels = snapshot.localModels ?? [];
  const menus = useMemo(
    () =>
      buildNavSections(user, {
        mobileEnabled: mobileEnabled || companionEnabled,
      }).flatMap((section) => section.items),
    [user, mobileEnabled, companionEnabled],
  );
  const pct = Math.min(
    100,
    Number(formatPercent(quota.usedPoints, quota.quotaPoints)),
  );
  const approvalKey = {
    every: "localSettings.approval.every",
    high_risk: "localSettings.approval.highRisk",
    first: "localSettings.approval.first",
    auto: "localSettings.approval.auto",
  }[policy.approvalMode];
  const audit = [
    policy.secretRedaction ? t("enterprise.account.policy.auditSecrets") : "",
    policy.piiRedaction ? t("enterprise.account.policy.auditPii") : "",
  ].filter(Boolean);
  const locked: { key: string; title: string; value: string }[] = [
    ...(policy.denyCommands?.length
      ? [
          {
            key: "deny",
            title: t("enterprise.account.policy.denyCommands"),
            value: policy.denyCommands.join(" · "),
          },
        ]
      : []),
    ...(policy.fsRoots?.length
      ? [
          {
            key: "roots",
            title: t("enterprise.account.policy.fsRoots"),
            value: policy.fsRoots.join(" · "),
          },
        ]
      : []),
    ...(policy.fsDenyRoots?.length
      ? [
          {
            key: "denyRoots",
            title: t("enterprise.account.policy.fsDenyRoots"),
            value: policy.fsDenyRoots.join(" · "),
          },
        ]
      : []),
    ...(policy.toolApprovalForced
      ? [
          {
            key: "approval",
            title: t("enterprise.account.policy.approval"),
            value: t(approvalKey),
          },
        ]
      : []),
    ...(policy.syncLocked
      ? [
          {
            key: "sync",
            title: t("enterprise.account.policy.sync"),
            value: t("enterprise.account.policy.syncLocked"),
          },
        ]
      : []),
    {
      key: "offline",
      title: t("enterprise.account.policy.offline"),
      value: t("enterprise.account.policy.offlineValue", {
        days: policy.offlineGraceDays,
      }),
    },
    {
      key: "channel",
      title: t("enterprise.account.policy.channel"),
      value: t(`enterprise.core.channel.${app.channel}`),
    },
    ...(audit.length
      ? [
          {
            key: "audit",
            title: t("enterprise.account.policy.audit"),
            value: audit.join(" · "),
          },
        ]
      : []),
  ];

  return (
    <div className={styles.stack}>
      <div className={styles.note}>
        <Info size={16} aria-hidden />
        <div>
          {t("enterprise.account.policy.note", {
            version: policy.version.replace(/^v/i, ""),
            time: relativeTimeLabel(t, policy.updatedAt),
            role: t(`enterprise.core.role.${member.role}`),
            department: member.department,
          })}
        </div>
      </div>
      <div className={styles.grid2}>
        <Card
          title={t("enterprise.account.policy.modulesTitle")}
          desc={t("enterprise.account.policy.modulesDesc", {
            on: menus.length,
          })}
        >
          <div className={cx(styles.cardBody, styles.wrapRow)}>
            {menus.map((item) => (
              <span key={item.key} className="is-badge is-badge--success">
                {item.icon}
                {t(item.labelKey)}
              </span>
            ))}
          </div>
        </Card>
        <Card
          title={t("enterprise.account.policy.capabilitiesTitle")}
          desc={t("enterprise.account.policy.capabilitiesDesc")}
        >
          <div className={cx(styles.cardBody, styles.capList)}>
            {(policy.capabilities ?? []).map((cap) => {
              const name = t(`enterprise.account.policy.capability.${cap.key}`);
              return (
                <div key={cap.key} className={styles.capRow}>
                  {cap.allowed ? (
                    <Check size={15} className={styles.okIc} aria-hidden />
                  ) : (
                    <Lock size={15} className={styles.lockIc} aria-hidden />
                  )}
                  <span className={cap.allowed ? undefined : styles.muted}>
                    {cap.allowed
                      ? name
                      : t("enterprise.account.policy.capabilityOff", { name })}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
        <Card
          title={t("enterprise.account.policy.modelsTitle")}
          desc={
            <Link to="/models">
              {t("enterprise.account.policy.modelsLink")}
            </Link>
          }
        >
          <div className={styles.tblWrap}>
            <table className={styles.tbl}>
              <thead>
                <tr>
                  <th>{t("enterprise.account.policy.modelCol")}</th>
                  <th>{t("enterprise.account.policy.kindCol")}</th>
                  <th>{t("enterprise.account.policy.noteCol")}</th>
                </tr>
              </thead>
              <tbody>
                {cloudModels
                  .filter((m) => m.available)
                  .map((m) => (
                    <tr key={`c-${m.id}`}>
                      <td>{m.id}</td>
                      <td>{t("enterprise.account.policy.cloud")}</td>
                      <td>
                        {m.isDefault
                          ? t("enterprise.account.policy.isDefault")
                          : m.description}
                      </td>
                    </tr>
                  ))}
                {policy.localModelsAllowed
                  ? localModels.map((m) => (
                      <tr key={`l-${m.id}`}>
                        <td>{m.id}</td>
                        <td>
                          {t("enterprise.account.policy.local")}
                          {m.use === "embedding"
                            ? ` · ${t("enterprise.account.policy.vector")}`
                            : ""}
                        </td>
                        <td>{m.runtime}</td>
                      </tr>
                    ))
                  : null}
              </tbody>
            </table>
          </div>
        </Card>
        <Card
          title={t("enterprise.account.policy.quotaTitle")}
          desc={t("enterprise.account.policy.quotaDesc")}
        >
          <div className={cx(styles.cardBody, styles.stack)}>
            <div className={styles.quotaRow}>
              <span>{t("enterprise.account.policy.myQuota")}</span>
              <div className={styles.usebar}>
                <span>
                  {t("enterprise.account.policy.quotaLine", {
                    used: formatPoints(quota.usedPoints),
                    quota: formatPoints(quota.quotaPoints),
                    pct,
                  })}
                </span>
                <Meter pct={pct} />
              </div>
            </div>
            <span className={styles.muted}>
              {t("enterprise.account.policy.quotaHint", {
                date: formatServerYmd(quota.resetAt, timeZone),
              })}
            </span>
          </div>
        </Card>
      </div>
      <Card
        title={t("enterprise.account.policy.lockedTitle")}
        desc={t("enterprise.account.policy.lockedDesc")}
      >
        <div className={styles.segList}>
          {locked.map((row) => (
            <div key={row.key} className={styles.lrow}>
              <div className={styles.lrowMain}>
                <div className={styles.lrowTitle}>
                  {row.title}{" "}
                  <span className="is-badge">
                    {t("enterprise.account.policy.lockedBadge")}
                  </span>
                </div>
                <div className={styles.lrowSub}>{row.value}</div>
              </div>
              <Lock size={15} className={styles.lockIc} aria-hidden />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function DevicesTab({ snapshot }: { snapshot: EnterpriseSnapshot }) {
  const { t } = useTranslation();
  const { refresh } = useEnterprise();
  const signOut = async (id: string, name: string) => {
    try {
      await enterpriseApi.signOutDevice(id);
      await refresh();
      void message.success(t("enterprise.account.devices.signedOut", { name }));
    } catch {
      void message.error(t("enterprise.account.devices.signOutFailed"));
    }
  };
  return (
    <div className={styles.stack}>
      <Card
        title={t("enterprise.account.devices.title")}
        desc={t("enterprise.account.devices.subtitle")}
      >
        <div className={styles.tblWrap}>
          <table className={styles.tbl}>
            <thead>
              <tr>
                {[
                  "device",
                  "os",
                  "version",
                  "status",
                  "lastSeen",
                  "actions",
                ].map((k) => (
                  <th key={k}>{t(`enterprise.account.devices.${k}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {snapshot.devices.map((d) => (
                <tr key={d.id}>
                  <td>
                    <span className={styles.num}>{d.name}</span>{" "}
                    {d.current && (
                      <span className="is-badge is-badge--brand">
                        {t("enterprise.account.devices.current")}
                      </span>
                    )}
                  </td>
                  <td>{d.os}</td>
                  <td>{d.appVersion}</td>
                  <td>
                    <span
                      className={cx(
                        "is-badge is-badge--dot",
                        d.online && "is-badge--success",
                      )}
                    >
                      {d.online
                        ? t("enterprise.account.devices.online")
                        : t("enterprise.account.devices.offline")}
                    </span>
                  </td>
                  <td>{relativeTimeLabel(t, d.lastSeenAt)}</td>
                  <td>
                    {d.current ? (
                      "—"
                    ) : (
                      <Popconfirm
                        title={t("enterprise.account.devices.signOutConfirm", {
                          name: d.name,
                        })}
                        description={t(
                          "enterprise.account.devices.signOutConfirmHint",
                        )}
                        onConfirm={() => void signOut(d.id, d.name)}
                      >
                        <Button size="small">
                          {t("enterprise.account.devices.signOut")}
                        </Button>
                      </Popconfirm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className={styles.footnote}>{t("enterprise.account.footnote")}</p>
    </div>
  );
}

export default function AccountPage({
  embedded = false,
}: {
  embedded?: boolean;
} = {}) {
  const { t } = useTranslation();
  const { snapshot, refresh } = useEnterprise();
  const location = useLocation();
  const navigate = useNavigate();
  const tab = tabFromHash(location.hash);
  useEffect(() => {
    if (!snapshot) void refresh();
  }, [refresh, snapshot]);
  if (!snapshot)
    return (
      <div className="page-container">
        <div className="page-content account-page-content">
          {t("common.loading")}
        </div>
      </div>
    );
  const { tenant, member } = snapshot;
  const tabList = (
    <div
      className={cx(styles.ltabs, embedded && styles.ltabsBorderless)}
      role="tablist"
    >
      {TABS.map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          className={cx(styles.ltab, tab === key && styles.ltabActive)}
          onClick={() =>
            navigate({ hash: key === "overview" ? "" : key }, { replace: true })
          }
        >
          {t(`enterprise.account.tabs.${key}`)}
        </button>
      ))}
    </div>
  );
  const tenantBadge = (
    <span className={styles.tenant}>
      <span className={styles.tenantMark}>{tenant.mark}</span>
      {tenant.name}
    </span>
  );
  return (
    <div className="page-container">
      <div className="page-content account-page-content">
        <div className={styles.page}>
          {embedded ? (
            <div className={styles.ltabsBar}>
              {tabList}
              {tenantBadge}
            </div>
          ) : (
            <>
              <header className={styles.head}>
                <div className={styles.titleRow}>
                  <h1 className={styles.title}>
                    {t("enterprise.account.title")}
                  </h1>
                  {tenantBadge}
                </div>
                <p className={styles.sub}>
                  {t(
                    member.role === "admin"
                      ? "enterprise.account.subtitleAdmin"
                      : "enterprise.account.subtitleMember",
                  )}
                </p>
              </header>
              {tabList}
            </>
          )}
          {tab === "overview" ? <OverviewTab snapshot={snapshot} /> : null}
          {tab === "policy" ? <PolicyTab snapshot={snapshot} /> : null}
          {tab === "devices" ? <DevicesTab snapshot={snapshot} /> : null}
        </div>
      </div>
    </div>
  );
}
