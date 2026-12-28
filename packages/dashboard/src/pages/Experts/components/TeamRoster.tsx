import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Tooltip } from "antd";
import { Users } from "lucide-react";
import { SharedAvatarMark } from "../../../components/SharedResourceBadge";
import { ExpertIcon } from "@/components/iconForName";
import { ManagedAvatarMark } from "./ManagedAvatarMark";
import styles from "../index.module.less";

export interface RosterMember {
  id: string;
  name: string;
  color?: string;
  iconName?: string | null;
  avatar?: string | null;
  runner?: string | null;
  shared?: boolean;
  owned?: boolean;
  ownerName?: string | null;
}

export function TeamHeading({
  name,
  icon,
  subtitle,
  actions,
  status,
}: {
  name: string;
  icon?: ReactNode;
  subtitle: ReactNode;
  actions?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <div className={styles.teamBand}>
      {icon ?? <Users size={32} strokeWidth={1.6} aria-hidden />}
      <div className={styles.teamHeadingText}>
        <div className={styles.agentCard2NameRow}>
          <span className={styles.agentCard2Name} title={name}>
            {name}
          </span>
          {status}
        </div>
        {subtitle}
      </div>
      {actions}
    </div>
  );
}

const PREVIEW_COUNT = 3;

export function TeamRoster({
  members,
  full = false,
  onShowAll,
}: {
  members: RosterMember[];
  full?: boolean;
  onShowAll?: () => void;
}) {
  const { t } = useTranslation();
  const visible = full ? members : members.slice(0, PREVIEW_COUNT);
  const hidden = members.slice(visible.length);
  const more = t("experts.teams.memberMore", { count: hidden.length });
  const count = t("experts.teams.membersCount", { count: members.length });
  if (!members.length)
    return full ? null : <p className={styles.teamRosterEmpty}>{count}</p>;
  return (
    <div className={full ? styles.teamFullRoster : styles.teamRosterTray}>
      <ul className={styles.teamRosterFaces} aria-label={count}>
        {visible.map((member) => (
          <li key={member.id} title={member.name} aria-label={member.name}>
            <SharedAvatarMark
              shared={member.shared}
              owned={member.owned ?? true}
              ownerName={member.ownerName}
            >
              <ManagedAvatarMark runner={member.runner}>
                <span
                  className={styles.teamMemberAvatar}
                  style={{ color: member.color }}
                >
                  <ExpertIcon
                    iconUrl={member.avatar}
                    iconName={member.iconName}
                    size={22}
                    className={styles.agentCard2IconFill}
                  />
                </span>
              </ManagedAvatarMark>
            </SharedAvatarMark>
            <span className={styles.teamMemberName}>
              {full ? member.name : member.name.split(" · ")[0] || member.name}
            </span>
          </li>
        ))}
      </ul>
      {hidden.length > 0 && (
        <Tooltip title={hidden.map((m) => m.name).join(" · ")}>
          {onShowAll ? (
            <button
              type="button"
              className={styles.teamMemberMore}
              onClick={onShowAll}
              aria-label={more + " · " + t("experts.teams.members")}
            >
              {more}
            </button>
          ) : (
            <span className={styles.teamMemberMore}>{more}</span>
          )}
        </Tooltip>
      )}
      {!full && (
        <span className={styles.teamBandCount}>
          {t("experts.teams.rosterCount", { count: members.length })}
        </span>
      )}
    </div>
  );
}
