import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArrowRightLeft, ChevronDown } from "lucide-react";
import { useUserRole } from "../hooks/useUserRole";
import { useUpdateStatus } from "../hooks/useUpdateStatus";
import { prefetchRoute } from "../routes/prefetch";
import {
  navItemLabel,
  navSectionLabel,
  type NavItem,
  type NavSection,
} from "./sidebarNav";
import styles from "./Sidebar.module.less";
import { typeSize } from "../utils/mobileTypeScale";

const NAV_GROUPS_STORAGE_KEY = "octop:sidebar-nav-groups";
const LEGACY_COLLAPSED_GROUP_IDS: Record<string, string> = {
  "nav.resources": "resources",
  "nav.settings": "settings",
  "nav.control": "control",
  "nav.admin": "admin",
};

function loadCollapsedGroups(): Set<string> {
  try {
    const raw = localStorage.getItem(NAV_GROUPS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(
        parsed
          .filter((x): x is string => typeof x === "string")
          .map((id) => LEGACY_COLLAPSED_GROUP_IDS[id] ?? id),
      );
    }
  } catch {
    /* ignore */
  }
  return new Set();
}

function saveCollapsedGroups(collapsed: Set<string>) {
  try {
    localStorage.setItem(
      NAV_GROUPS_STORAGE_KEY,
      JSON.stringify([...collapsed]),
    );
  } catch {
    /* ignore */
  }
}

export function useNavGroupCollapse(
  navSections: NavSection[],
  selectedKey: string,
) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() =>
    loadCollapsedGroups(),
  );
  const activeGroupId = navSections.find(
    (section) =>
      section.id && section.items.some((item) => item.key === selectedKey),
  )?.id;

  const toggleGroup = useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      saveCollapsedGroups(next);
      return next;
    });
  }, []);

  const isGroupCollapsed = useCallback(
    (groupId: string) => collapsedGroups.has(groupId),
    [collapsedGroups],
  );

  useEffect(() => {
    if (!activeGroupId) return;
    setCollapsedGroups((prev) => {
      if (!prev.has(activeGroupId)) return prev;
      const next = new Set(prev);
      next.delete(activeGroupId);
      saveCollapsedGroups(next);
      return next;
    });
  }, [activeGroupId, selectedKey]);

  return { toggleGroup, isGroupCollapsed };
}

function NavItemButton({
  item,
  active,
  isMobile,
  onNavigate,
  onToggleChatRail,
  showChatRailToggle,
  chatRailOpen,
  role,
  hasUpdate,
  t,
}: {
  item: NavItem;
  active: boolean;
  isMobile?: boolean;
  onNavigate: (path: string) => void;
  onToggleChatRail?: () => void;
  showChatRailToggle?: boolean;
  /** History rail is currently visible (classic chat route, panel open). */
  chatRailOpen?: boolean;
  role: string | null;
  hasUpdate: boolean;
  t: TFunction<"translation", undefined>;
}) {
  const showToggle = Boolean(
    showChatRailToggle && item.key === "chat" && onToggleChatRail,
  );
  const railLabel = chatRailOpen
    ? t("chat.collapseHistorySidebar", "收起对话历史")
    : t("chat.expandHistorySidebar", "展开对话历史");

  return (
    <div
      className={styles.navItemRow}
      style={{
        background: active ? "var(--fn-sidebar-item-active-bg)" : "transparent",
      }}
      onMouseEnter={(e) => {
        prefetchRoute(item.path);
        if (!active) {
          e.currentTarget.style.background = "var(--fn-sidebar-item-hover)";
        }
      }}
      onMouseLeave={(e) => {
        if (!active) {
          e.currentTarget.style.background = "transparent";
        }
      }}
    >
      <button
        type="button"
        className={styles.navItemMain}
        onClick={() => onNavigate(item.path)}
        style={{
          color: active
            ? "var(--fn-sidebar-item-active-text)"
            : "var(--fn-text-secondary)",
          fontSize: typeSize(13, isMobile),
          fontWeight: active ? 600 : 400,
          paddingRight: showToggle ? 4 : 12,
        }}
      >
        <span
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            color: active
              ? "var(--fn-sidebar-item-active-text)"
              : "var(--fn-text-secondary)",
          }}
        >
          {item.icon}
        </span>
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            display: "flex",
            alignItems: "center",
            gap: 6,
            minWidth: 0,
          }}
        >
          {navItemLabel(item, t)}
          {item.key === "admin-advanced" && role === "admin" && hasUpdate ? (
            <span className={styles.navUpdateBadge}>
              {t("nav.newVersionBadge", "有新版本")}
            </span>
          ) : null}
          {item.badge && (
            <span
              className="nav-badge-new"
              style={{
                fontSize: typeSize(9, isMobile),
                fontWeight: 600,
                padding: "1px 4px",
                borderRadius: "2px",
                whiteSpace: "nowrap",
                flexShrink: 0,
                textTransform: "uppercase",
                lineHeight: 1.2,
                letterSpacing: "0.5px",
              }}
            >
              {item.badge}
            </span>
          )}
        </span>
      </button>
      {showToggle ? (
        <button
          type="button"
          className={styles.chatRailExpandBtn}
          onClick={(e) => {
            e.stopPropagation();
            onToggleChatRail?.();
          }}
          aria-expanded={Boolean(chatRailOpen)}
          aria-label={railLabel}
          title={railLabel}
        >
          <ArrowRightLeft size={14} strokeWidth={1.8} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

export function NavList({
  sections,
  selectedKey,
  onNavigate,
  onToggleChatRail,
  showChatRailToggle,
  chatRailOpen,
  isMobile,
  isGroupCollapsed,
  toggleGroup,
  sectionFilter = "all",
  /** Group ids whose headers are omitted (items still render). */
  hideHeaderIds,
}: {
  sections: NavSection[];
  selectedKey: string;
  onNavigate: (path: string) => void;
  onToggleChatRail?: () => void;
  showChatRailToggle?: boolean;
  chatRailOpen?: boolean;
  isMobile?: boolean;
  isGroupCollapsed: (groupId: string) => boolean;
  toggleGroup: (groupId: string) => void;
  /** all = classic; primary = ungrouped; grouped = named groups */
  sectionFilter?: "all" | "primary" | "grouped";
  hideHeaderIds?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const role = useUserRole();
  const { hasUpdate } = useUpdateStatus();
  const navSections = sections.filter((section) => {
    if (sectionFilter === "primary") return !section.id;
    if (sectionFilter === "grouped") return Boolean(section.id);
    return true;
  });

  const MOBILE_HIDDEN_KEYS = new Set<string>();

  return (
    <div
      style={{
        padding:
          sectionFilter === "grouped"
            ? "0 12px 8px"
            : sectionFilter === "primary"
              ? "4px 12px 0"
              : "4px 12px 12px",
      }}
    >
      {navSections.map((section, sectionIndex) => {
        const visibleItems = isMobile
          ? section.items.filter((item) => !MOBILE_HIDDEN_KEYS.has(item.key))
          : section.items;
        if (visibleItems.length === 0) return null;

        const sectionKey = section.id ?? `flat-${sectionIndex}`;
        const hideHeader = Boolean(
          section.id && hideHeaderIds?.has(section.id),
        );
        const isFlat = !section.id || hideHeader;
        const groupCollapsed = section.id
          ? isGroupCollapsed(section.id)
          : false;

        if (isFlat) {
          return (
            <div key={sectionKey} className={styles.navGroup}>
              <div className={styles.navGroupItems}>
                {visibleItems.map((item) => (
                  <NavItemButton
                    key={item.key}
                    item={item}
                    active={selectedKey === item.key}
                    isMobile={isMobile}
                    onNavigate={onNavigate}
                    onToggleChatRail={onToggleChatRail}
                    showChatRailToggle={showChatRailToggle}
                    chatRailOpen={chatRailOpen}
                    role={role}
                    hasUpdate={hasUpdate}
                    t={t}
                  />
                ))}
              </div>
            </div>
          );
        }

        return (
          <div key={sectionKey} className={styles.navGroup}>
            <button
              type="button"
              className={styles.navGroupHeader}
              onClick={() => toggleGroup(section.id!)}
              aria-expanded={!groupCollapsed}
            >
              <span className={styles.navGroupLabel}>
                {navSectionLabel(section, t)}
              </span>
              <ChevronDown
                size={12}
                strokeWidth={2}
                className={`${styles.navGroupChevron} ${
                  groupCollapsed ? styles.navGroupChevronFolded : ""
                }`}
                aria-hidden
              />
            </button>

            {!groupCollapsed && (
              <div className={styles.navGroupItems}>
                {visibleItems.map((item) => (
                  <NavItemButton
                    key={item.key}
                    item={item}
                    active={selectedKey === item.key}
                    isMobile={isMobile}
                    onNavigate={onNavigate}
                    onToggleChatRail={onToggleChatRail}
                    showChatRailToggle={showChatRailToggle}
                    chatRailOpen={chatRailOpen}
                    role={role}
                    hasUpdate={hasUpdate}
                    t={t}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
