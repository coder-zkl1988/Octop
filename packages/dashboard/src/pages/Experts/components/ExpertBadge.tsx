import type { ReactNode } from "react";
import { Tooltip } from "antd";
import { Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MarketExpert } from "../../../api/modules/expertMarket";
import {
  SharedAvatarMark,
  incomingShareProps,
} from "../../../components/SharedResourceBadge";
import type { OctopAgent } from "../../../context/AgentContext";
import { message } from "../../../utils/antdMessage";
import { copyText } from "../../../utils/copyText";
import { pickLocale } from "../../../utils/localizedText";
import { ExpertIcon } from "@/components/iconForName";
import { ManagedAvatarMark, managedRunnerId } from "./ManagedAvatarMark";
import styles from "../index.module.less";

export function CardId({ id, team }: { id: string; team?: boolean }) {
  const { t } = useTranslation();
  const label = t(team ? "experts.copyTeamId" : "experts.copyAgentId");
  const copy = async () => {
    if (await copyText(id)) message.success(t("common.copied"));
    else message.error(t("common.copyFailed"));
  };
  return (
    <Tooltip title={label + " · " + id}>
      <button
        type="button"
        className={styles.badgeSerialBtn}
        aria-label={label + " " + id}
        onClick={() => void copy()}
      >
        <span className={styles.agentCardIdValue}>{id}</span>
        <Copy size={13} aria-hidden />
      </button>
    </Tooltip>
  );
}

interface ExpertBadgeProps {
  heading?: string;
  actions?: ReactNode;
  agent?: OctopAgent;
  template?: MarketExpert;
  name: string;
  description?: string | null;
  iconUrl?: string | null;
  iconName?: string | null;
  color?: string | null;
  status?: ReactNode;
  serial?: ReactNode;
  labels?: (string | null | undefined)[];
  children?: ReactNode;
}

/** Shared identity panel for local experts, catalog templates and published snapshots. */
export function ExpertBadge({
  heading,
  actions,
  agent,
  template,
  name,
  description,
  iconUrl,
  iconName,
  color,
  status,
  serial,
  labels = [],
  children,
}: ExpertBadgeProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("zh") ? "zh" : "en";
  const skills = (template?.skill_slugs ?? []).map(
    (slug) =>
      pickLocale(template?.skill_labels?.[slug], lang) ||
      t("experts.skillNames." + slug, { defaultValue: "" }),
  );
  const role = pickLocale(template?.label, lang);
  const tags = [
    ...new Set(
      [...skills, ...labels].filter(
        (label): label is string => !!label && label !== name,
      ),
    ),
  ].slice(0, 2);
  const title = heading || t("experts.badgeRole");
  return (
    <>
      <div className={styles.badgeBand}>
        <span className={styles.badgeStampText} title={title}>
          {title}
        </span>
        <span className={styles.badgeLanyardSlot} aria-hidden />
        {actions}
      </div>
      <div className={styles.badgeBody}>
        <SharedAvatarMark {...incomingShareProps(agent)}>
          <ManagedAvatarMark runner={managedRunnerId(agent)}>
            <div
              className={styles.badgePhotoFrame}
              style={{ color: color || undefined }}
            >
              <ExpertIcon
                iconUrl={iconUrl}
                iconName={iconName}
                size={36}
                className={styles.agentCard2IconFill}
              />
            </div>
          </ManagedAvatarMark>
        </SharedAvatarMark>
        <div className={styles.agentCard2TitleBlock}>
          <div className={styles.agentCard2NameRow}>
            <div className={styles.agentCard2Name} title={name}>
              {name}
            </div>
            {status}
          </div>
          {description && (
            <p className={styles.agentCard2Desc} title={description}>
              {description}
            </p>
          )}
          {serial}
          {tags.length > 0 && (
            <div className={styles.badgeTags}>
              {tags.map((label) => {
                // Built-in playbook labels repeat the role already on the badge.
                const concise =
                  role && label.startsWith(role)
                    ? label.slice(role.length).trim()
                    : label;
                return (
                  <span key={label} title={label}>
                    {concise || label}
                  </span>
                );
              })}
            </div>
          )}
          {children}
        </div>
      </div>
    </>
  );
}
