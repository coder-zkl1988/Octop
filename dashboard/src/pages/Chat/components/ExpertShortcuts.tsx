import { useEffect, useState } from "react";
import { Popover } from "antd";
import { Check, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import type { OctopAgent } from "../../../context/AgentContext";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { matchesNavQuery } from "../utils/navSessionSearch";
import ExpertAgentAvatar from "./ExpertAgentAvatar";
import styles from "../index.module.less";

function readSelection(key: string): string[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(value) && value.every((id) => typeof id === "string")
      ? value
      : null;
  } catch {
    return null;
  }
}

/** Until customized, follow the user's expert sort order and keep all pins. */
export function useExpertShortcuts(agents: OctopAgent[], pinnedIds: string[]) {
  const key = "octop:expert-shortcuts:" + (useCurrentUser()?.id ?? 0);
  const [saved, setSaved] = useState(() => readSelection(key));
  useEffect(() => setSaved(readSelection(key)), [key]);
  const selected = new Set(
    saved ?? [
      ...pinnedIds,
      ...agents.slice(0, 5).map((agent) => agent.agent_id),
    ],
  );
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSaved([...next]);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // Keep the current selection even when storage is unavailable.
    }
  }
  return { selected, toggle };
}

export function ShortcutAvatar({ agent }: { agent: OctopAgent }) {
  return (
    <ExpertAgentAvatar
      iconName={agent.icon_name}
      iconUrl={agent.icon_url}
      color={agent.color}
      size={22}
    />
  );
}

export function ExpertShortcutsHeader({
  agents,
  selected,
  toggle,
}: {
  agents: OctopAgent[];
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const matches = agents.filter((agent) => matchesNavQuery(agent.name, query));
  const label = t("enterpriseShell.sidebar.manageShortcuts", "管理常用专家");
  return (
    <div className={styles.entRecentSection}>
      <div className={cx(styles.entSectionLabel, styles.projectNavLabel)}>
        <span>{t("enterpriseShell.sidebar.experts", "常用专家")}</span>
        <Popover
          placement="rightTop"
          trigger="click"
          onOpenChange={(open) => {
            if (!open) setQuery("");
          }}
          content={
            <div className={styles.shortcutPicker}>
              <input
                type="search"
                className={styles.sessionSearchInput}
                placeholder={t(
                  "enterpriseShell.sidebar.findExpert",
                  "搜索专家或团队",
                )}
                aria-label={t(
                  "enterpriseShell.sidebar.findExpert",
                  "搜索专家或团队",
                )}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className={styles.shortcutOptions}>
                {matches.map((agent) => (
                  <button
                    key={agent.agent_id}
                    type="button"
                    className={styles.entRecentRow}
                    aria-pressed={selected.has(agent.agent_id)}
                    onClick={() => toggle(agent.agent_id)}
                  >
                    <ShortcutAvatar agent={agent} />
                    <span className={styles.entRecentTitle}>{agent.name}</span>
                    {selected.has(agent.agent_id) && (
                      <Check size={15} aria-hidden />
                    )}
                  </button>
                ))}
                {!matches.length && (
                  <div className={styles.entRecentEmpty}>
                    {t(
                      "enterpriseShell.sidebar.noExperts",
                      "没有匹配的专家或团队",
                    )}
                  </div>
                )}
              </div>
            </div>
          }
        >
          <button
            type="button"
            className={styles.projectNavAdd}
            aria-label={label}
            title={label}
          >
            <Plus size={14} aria-hidden />
          </button>
        </Popover>
      </div>
    </div>
  );
}
