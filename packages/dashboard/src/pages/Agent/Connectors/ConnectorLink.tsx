import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "antd";
import { ChevronDown, Folder, Plus } from "lucide-react";
import cx from "classnames";
import type {
  ConnectorCatalogEntry,
  ConnectorInstance,
} from "../../../api/modules/connectors";
import { OctopCard } from "../../../components/OctopCard";
import cards from "../../../components/EnterpriseCapabilityHubBar/CapabilityCards.module.less";
import { ExpertIcon } from "@/components/iconForName";
import { ConnectorLogo } from "@/components/connectorDefs";
import { needsAuthorization } from "./connectorOAuth";
import styles from "./ConnectorLink.module.less";

export function connectionState(instance: ConnectorInstance) {
  if (instance.status === "disabled") return "disabled";
  if (needsAuthorization(instance)) return "authorization";
  if (!instance.has_credentials) return "credentials";
  if (
    instance.usable === false ||
    (instance.status !== "active" && instance.status !== "ready")
  )
    return "unavailable";
  return "connected";
}

type LinkState = ReturnType<typeof connectionState> | "disconnected" | "soon";

export function ConnectionStatus({
  state,
  count = 1,
}: {
  state: LinkState;
  count?: number;
}) {
  const { t } = useTranslation();
  const label = {
    connected:
      count > 1
        ? t("connectors.card.connectedCount", { count })
        : t("connectors.configuredBadge"),
    disconnected: t("connectors.card.disconnected"),
    disabled: t("common.disabled"),
    authorization: t("connectors.card.authorization"),
    credentials: t("connectors.noCredentials"),
    unavailable: t("connectors.card.unavailable"),
    soon: t("connectors.comingSoon"),
  }[state];
  return (
    <span
      className={cx(
        cards.status,
        styles.status,
        state === "connected" && cards.success,
        (state === "credentials" || state === "authorization") &&
          styles.warning,
      )}
    >
      {label}
    </span>
  );
}

export function ConnectorLink({
  logo,
  connected,
}: {
  logo: ReactNode;
  connected: boolean;
}) {
  return (
    <div className={styles.linkPanel} data-connected={connected}>
      <div className={styles.endpoint}>{logo}</div>
      <div className={styles.cable} aria-hidden>
        <span className={styles.plug} />
        <span className={styles.socket} />
      </div>
      <div className={cx(styles.endpoint, styles.tabby)} aria-hidden>
        <ExpertIcon
          iconUrl="/experts/avatars/general-assistant.webp"
          size={32}
        />
      </div>
    </div>
  );
}

interface Props {
  entry: ConnectorCatalogEntry;
  instances: ConnectorInstance[];
  connectedCount?: number;
  onConfigure: (
    entry: ConnectorCatalogEntry,
    instance: ConnectorInstance | null,
  ) => void;
}

export function ConnectorCatalogCard({
  entry,
  instances,
  connectedCount,
  onConfigure,
}: Props) {
  const { t } = useTranslation();
  const disabled = entry.phase !== "available";
  const connected = instances.filter(
    (item) => connectionState(item) === "connected",
  );
  const count = connectedCount ?? connected.length;
  // CalDAV templates only add new accounts. Edit an existing one on its instance card.
  const isTemplate = entry.kind === "caldav";
  const editable = isTemplate
    ? []
    : instances.filter((item) => item.can_manage);
  const first =
    editable.find((item) => !item.shared && connected.includes(item)) ??
    editable.find((item) => connected.includes(item)) ??
    editable[0];
  const representative = first ?? instances[0];
  const state: LinkState = disabled
    ? "soon"
    : count
      ? "connected"
      : representative
        ? connectionState(representative)
        : "disconnected";
  const category = t("connectors.category." + entry.category, entry.category);
  const create = () => onConfigure(entry, null);
  const manage = () => onConfigure(entry, first ?? null);
  return (
    <OctopCard
      className={cx(cards.card, disabled && styles.disabled)}
      clickable={!disabled && !isTemplate}
      onClick={disabled || isTemplate ? undefined : manage}
      aria-disabled={disabled || undefined}
      aria-label={entry.name}
    >
      <ConnectorLink
        connected={state === "connected"}
        logo={<ConnectorLogo kind={entry.kind} icon={entry.icon} size={44} />}
      />
      <div className={cards.body}>
        <div className={styles.nameRow}>
          <span className={styles.name} title={entry.name}>
            {entry.name}
          </span>
          <ConnectionStatus state={state} count={count} />
        </div>
        <p className={cards.description} title={entry.description}>
          {entry.description}
        </p>
        <div
          className={cards.footer}
          onClick={(event) => {
            if (event.target !== event.currentTarget) event.stopPropagation();
          }}
        >
          {!disabled && first ? (
            <button type="button" className={cards.link} onClick={create}>
              <Plus size={16} aria-hidden />
              {t("connectors.card.add")}
            </button>
          ) : (
            <span className={cards.meta}>
              <Folder size={15} aria-hidden />
              {category}
            </span>
          )}
          {!disabled &&
            (editable.length > 1 ? (
              <Dropdown
                placement="bottomRight"
                trigger={["click"]}
                menu={{
                  items: editable.map((item) => ({
                    key: item.instance_id,
                    label: item.display_name,
                    onClick: () => onConfigure(entry, item),
                  })),
                }}
              >
                <button
                  type="button"
                  className={cards.secondary}
                  aria-haspopup="menu"
                >
                  {t("connectors.card.manage")}
                  <ChevronDown size={14} aria-hidden />
                </button>
              </Dropdown>
            ) : first ? (
              <button
                type="button"
                className={cards.secondary}
                onClick={manage}
              >
                {t("connectors.card.manage")}
              </button>
            ) : (
              <button type="button" className={cards.action} onClick={create}>
                {t(
                  isTemplate || instances.length
                    ? "connectors.card.add"
                    : "connectors.card.connect",
                )}
              </button>
            ))}
        </div>
      </div>
    </OctopCard>
  );
}
