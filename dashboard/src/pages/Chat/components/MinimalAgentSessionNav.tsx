import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import {
  ArrowLeft,
  ChevronRight,
  GitFork,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import cx from "classnames";
import type { OctopAgent } from "../../../context/AgentContext";
import { relativeTimeLabel } from "../../../enterprise/relativeTime";
import {
  SIDEBAR_FILTER_TOGGLE_EVENT,
  SIDEBAR_SEARCH_TOGGLE_EVENT,
  isEnterpriseDesktopShell,
} from "../../../utils/enterpriseShell";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import {
  confirmDeleteConversation,
  deleteConversation,
} from "../utils/deleteConversation";
import { isAgentChatReady } from "../../../utils/agentError";
import { isImeComposing } from "../../../utils/ime";
import { sortSessions, toSession, type Session } from "../hooks/useSessions";
import { openAgentUnread } from "../utils/openUnreadSession";
import { saveSessionShared } from "../utils/shareSession";
import { formatThreadTitle } from "../utils/threadTitle";
import {
  ExpertShortcutsHeader,
  ShortcutAvatar,
  useExpertShortcuts,
} from "./ExpertShortcuts";
import ProjectNavSection from "../projects/ProjectNavSection";
import { onSessionEvent } from "../hooks/chatStore";
import { useExpertSessionCatalog } from "../hooks/useExpertSessionCatalog";
import { useHiddenSharedExperts } from "../hooks/useHiddenSharedExperts";
import HiddenExpertsToggle from "./HiddenExpertsToggle";
import { useExpertSort } from "../hooks/useExpertSort";
import { ChatNavDrawerHost, useChatNavDrawers } from "./useChatNavDrawers";
import { usePinnedExperts } from "../hooks/usePinnedExperts";
import { useSessionWorkIds } from "../hooks/useSessionWorkIds";
import { sortExpertsByPin } from "../utils/pinnedExpertsPrefs";
import {
  initialChatNavScope,
  matchesChatNavScope,
  type ChatNavScope,
} from "../utils/chatNavScope";
import AgentUnreadBadge from "./AgentUnreadBadge";
import ChatNavScopeTabs, {
  ChatNavCreateButton,
  ChatNavScopeEmpty,
} from "./ChatNavScopeTabs";
import ExpertSortMenu from "./ExpertSortMenu";
import SessionRefreshButton from "./SessionRefreshButton";
import {
  expertVisibleInNavSearch,
  matchesNavQuery,
} from "../utils/navSessionSearch";
import {
  resolveSessionWorkStatus,
  type SessionWorkStatus,
} from "../utils/sessionWorkStatus";
import { ExpertOwnerShareFlag } from "./SharedExpertHint";
import RemoteExpertHint from "./RemoteExpertHint";
import SessionShareMark from "./SessionShareMark";
import SessionWorkStatusIcon from "./SessionWorkStatusIcon";
import TeamChatBadge from "./TeamChatBadge";
import { isTeamAgent } from "../../../utils/teamAgent";
import { teamAutoMemberIds } from "../../Experts/components/teamPresetMembers";
import ExpertNameLabel from "./ExpertNameLabel";
import ExpertNavActions, { ExpertPinMark } from "./ExpertNavActions";
import { canEditExpertFromChat } from "./canEditExpertFromChat";

const ChatEditExpertDrawer = lazy(() => import("./ChatEditExpertDrawer"));
import styles from "../index.module.less";

/** Default preview size per expert in minimal nav (matches session page size). */
export const MINIMAL_AGENT_SESSION_PREVIEW = 10;
const RECENT_LIMIT = 5;
const HISTORY_PAGE_SIZE = 100;

function storedPreviewLimit(
  limits: Record<string, number>,
  agentId: string,
): number {
  return limits[agentId] ?? MINIMAL_AGENT_SESSION_PREVIEW;
}

/** One extra row tells us whether another page exists, same as the classic list. */
async function fetchAgentPreview(
  agentId: string,
  limit: number,
): Promise<{ sessions: Session[]; hasMore: boolean }> {
  const rows = await octopThreadsApi.list(agentId, limit + 1);
  return {
    sessions: sortSessions(rows.slice(0, limit).map(toSession)),
    hasMore: rows.length > limit,
  };
}

const FOLDER_COLLAPSED_KEY = "octop:minimal-agent-folders-collapsed";

function loadCollapsedFolders(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDER_COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === "string"));
    }
  } catch {
    /* ignore */
  }
  return new Set();
}

function saveCollapsedFolders(collapsed: Set<string>) {
  try {
    localStorage.setItem(FOLDER_COLLAPSED_KEY, JSON.stringify([...collapsed]));
  } catch {
    /* ignore */
  }
}

interface MinimalAgentSessionNavProps {
  agents: OctopAgent[];
  activeId: string | null;
  activeAgentId: string | null;
  /** Live sessions for the currently active agent (keeps nav in sync). */
  activeSessions: Session[];
  onSelect: (sessionId: string, agentId: string) => void;
  onAgentSelect: (agentId: string) => void;
  /** Start a fresh (unsaved) chat with the given expert. */
  onNewChat: (agentId: string) => void;
  onDeleteActive: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  onRenameActive: (id: string, name: string) => void;
  onPinActive: (id: string, pinned: boolean) => void;
  onFork: (id: string, agentId?: string | null) => void;
  onShare?: (id: string, agentId?: string | null) => void;
  /** Reload the open expert's session list in the chat page store. */
  onRefreshSessions?: () => void | Promise<unknown>;
  activeForkDisabled?: boolean;
  activeForkDisabledHint?: string;
}

const PreviewSessionRow = memo(function PreviewSessionRow({
  session,
  isActive,
  workStatus,
  onSelect,
  onDelete,
  onRename,
  onPin,
  onFork,
  onShare,
  onContribute,
  shareable,
  forkDisabled,
  forkDisabledHint,
}: {
  session: Session;
  isActive: boolean;
  workStatus: SessionWorkStatus;
  onSelect: (id: string) => void;
  onDelete: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  onRename: (id: string, name: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onFork: (id: string) => void;
  onShare?: (id: string) => void;
  onContribute: (id: string, contributed: boolean) => void;
  shareable: boolean;
  forkDisabled?: boolean;
  forkDisabledHint?: string;
}) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(session.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) setEditValue(session.name);
  }, [session.name, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const commitEdit = useCallback(() => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== session.name) {
      onRename(session.id, trimmed);
    } else {
      setEditValue(session.name);
    }
    setIsEditing(false);
  }, [editValue, session.name, session.id, onRename]);

  const itemForkDisabled = Boolean(forkDisabled) || !session.hasActivity;
  const itemForkHint = !session.hasActivity
    ? t("chat.forkNoAssistant")
    : forkDisabledHint;
  const owned = session.owned !== false;

  const menuItems: MenuProps["items"] = owned
    ? [
        ...(onShare
          ? [
              {
                key: "share",
                label: t("chat.publicShare.action", "分享链接"),
                icon: <Link2 size={14} />,
                onClick: ({
                  domEvent,
                }: {
                  domEvent: { stopPropagation(): void };
                }) => {
                  domEvent.stopPropagation();
                  onShare(session.id);
                },
              },
            ]
          : []),
        ...(shareable
          ? [
              {
                key: "contribute",
                label: session.contributed
                  ? t("chat.uncontribute", "取消共享")
                  : t("chat.contribute", "共享会话"),
                icon: <Share2 size={14} />,
                onClick: (event: { domEvent: { stopPropagation(): void } }) => {
                  event.domEvent.stopPropagation();
                  onContribute(session.id, !session.contributed);
                },
              },
            ]
          : []),
        {
          key: "pin",
          label: session.pinned
            ? t("chat.unpin", "取消置顶")
            : t("chat.pin", "置顶"),
          icon: session.pinned ? <PinOff size={14} /> : <Pin size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onPin(session.id, !session.pinned);
          },
        },
        {
          key: "fork",
          label: t("chat.fork", "分叉"),
          icon: <GitFork size={14} />,
          disabled: itemForkDisabled,
          title: itemForkDisabled && itemForkHint ? itemForkHint : undefined,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onFork(session.id);
          },
        },
        {
          key: "rename",
          label: t("common.rename"),
          icon: <Pencil size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            setIsEditing(true);
          },
        },
        {
          key: "delete",
          label: t("common.delete", "Delete"),
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            confirmDeleteConversation(t, (compact) =>
              onDelete(session.id, compact),
            );
          },
        },
      ]
    : [];

  return (
    <div
      className={cx(
        styles.sessionRow,
        styles.sessionRowCompact,
        isActive && styles.sessionRowActive,
        session.pinned && styles.sessionRowPinned,
      )}
      onClick={() => {
        if (!isEditing) onSelect(session.id);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isEditing) onSelect(session.id);
      }}
    >
      {isEditing ? (
        <input
          ref={inputRef}
          className={styles.sessionNameInput}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") commitEdit();
            if (e.key === "Escape") {
              setEditValue(session.name);
              setIsEditing(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <>
          <span className={styles.sessionRowLead}>
            <SessionWorkStatusIcon status={workStatus} />
          </span>
          <span className={styles.sessionRowTitleGroup}>
            <span className={styles.sessionRowTitle}>{session.name}</span>
            <SessionShareMark
              contributed={session.contributed}
              owned={session.owned}
            />
          </span>
          {session.pinned ? (
            <span
              className={styles.sessionRowPinIndicator}
              title={t("chat.unpin")}
            >
              <Pin size={12} strokeWidth={2} />
            </span>
          ) : null}
          {menuItems && menuItems.length > 0 ? (
            <Dropdown
              menu={{ items: menuItems }}
              trigger={["click"]}
              placement="bottomRight"
            >
              <button
                type="button"
                className={styles.sessionRowMore}
                aria-label={t("common.more", "More")}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal size={15} />
              </button>
            </Dropdown>
          ) : null}
        </>
      )}
    </div>
  );
});

const EnterpriseRecentRow = memo(function EnterpriseRecentRow({
  historyAgent,
  session,
  isActive,
  workStatus,
  onSelect,
  onDelete,
  onRename,
  onPin,
  onFork,
  onShare,
  onContribute,
  shareable,
  forkDisabled,
  forkDisabledHint,
}: {
  historyAgent?: OctopAgent;
  session: Session;
  isActive: boolean;
  workStatus: SessionWorkStatus;
  onSelect: () => void;
  onDelete: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  onRename: (id: string, name: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onFork: (id: string) => void;
  onShare?: (id: string) => void;
  onContribute: (id: string, contributed: boolean) => void;
  shareable: boolean;
  forkDisabled?: boolean;
  forkDisabledHint?: string;
}) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editValue, setEditValue] = useState(session.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) setEditValue(session.name);
  }, [session.name, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const commitEdit = useCallback(() => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== session.name) {
      onRename(session.id, trimmed);
    } else {
      setEditValue(session.name);
    }
    setIsEditing(false);
  }, [editValue, session.name, session.id, onRename]);

  const itemForkDisabled = Boolean(forkDisabled) || !session.hasActivity;
  const itemForkHint = !session.hasActivity
    ? t("chat.forkNoAssistant")
    : forkDisabledHint;
  const owned = session.owned !== false;

  const menuItems: MenuProps["items"] = owned
    ? [
        ...(onShare
          ? [
              {
                key: "share",
                label: t("chat.publicShare.action", "分享链接"),
                icon: <Link2 size={14} />,
                onClick: ({
                  domEvent,
                }: {
                  domEvent: { stopPropagation(): void };
                }) => {
                  domEvent.stopPropagation();
                  onShare(session.id);
                },
              },
            ]
          : []),
        ...(shareable
          ? [
              {
                key: "contribute",
                label: session.contributed
                  ? t("chat.uncontribute", "取消共享")
                  : t("chat.contribute", "共享会话"),
                icon: <Share2 size={14} />,
                onClick: (event: { domEvent: { stopPropagation(): void } }) => {
                  event.domEvent.stopPropagation();
                  onContribute(session.id, !session.contributed);
                },
              },
            ]
          : []),
        {
          key: "pin",
          label: session.pinned
            ? t("chat.unpin", "取消置顶")
            : t("chat.pin", "置顶"),
          icon: session.pinned ? <PinOff size={14} /> : <Pin size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onPin(session.id, !session.pinned);
          },
        },
        {
          key: "fork",
          label: t("chat.fork", "分叉"),
          icon: <GitFork size={14} />,
          disabled: itemForkDisabled,
          title: itemForkDisabled && itemForkHint ? itemForkHint : undefined,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onFork(session.id);
          },
        },
        {
          key: "rename",
          label: t("common.rename"),
          icon: <Pencil size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            setIsEditing(true);
          },
        },
        {
          key: "delete",
          label: t("common.delete", "Delete"),
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            confirmDeleteConversation(t, (compact) =>
              onDelete(session.id, compact),
            );
          },
        },
      ]
    : [];

  return (
    <div
      className={cx(
        styles.entRecentRow,
        isActive && styles.entRecentRowActive,
        menuOpen && styles.entRecentRowMenuOpen,
      )}
      role="button"
      aria-current={isActive ? "page" : undefined}
      tabIndex={0}
      onClick={() => {
        if (!isEditing) onSelect();
      }}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === "Enter" || e.key === " ") &&
          !isEditing
        ) {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      {isEditing ? (
        <input
          ref={inputRef}
          className={styles.sessionNameInput}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") commitEdit();
            if (e.key === "Escape") {
              setEditValue(session.name);
              setIsEditing(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <>
          {historyAgent && <ShortcutAvatar agent={historyAgent} />}
          <span className={styles.entRecentTitle} title={session.name}>
            {session.name}
            {historyAgent && (
              <small className={styles.entHistoryExpert}>
                {historyAgent.name}
              </small>
            )}
          </span>
          {historyAgent && session.pinned && (
            <Pin size={12} aria-label={t("chat.pin")} />
          )}
          <span className={styles.entRecentMeta}>
            {workStatus === "waiting" ? (
              <span className={styles.entWaitingPill}>
                {t("enterpriseShell.sidebar.waiting", "待确认")}
                <span className={styles.entWaitingDot} aria-hidden />
              </span>
            ) : workStatus === "working" ? (
              <Loader2
                size={12}
                strokeWidth={2.2}
                className={styles.entWorkingSpinner}
                aria-label={t("chat.sessionWorking")}
              />
            ) : session.updatedAt ? (
              <span className={styles.entRecentTime}>
                {relativeTimeLabel(t, session.updatedAt)}
              </span>
            ) : null}
            {menuItems && menuItems.length > 0 ? (
              <Dropdown
                menu={{ items: menuItems }}
                trigger={["click"]}
                placement="bottomRight"
                open={menuOpen}
                onOpenChange={setMenuOpen}
              >
                <button
                  type="button"
                  className={styles.entRecentMore}
                  aria-label={t("common.more", "More")}
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal size={14} />
                </button>
              </Dropdown>
            ) : null}
          </span>
        </>
      )}
    </div>
  );
});

export default function MinimalAgentSessionNav({
  agents: roster,
  activeId,
  activeAgentId,
  activeSessions,
  onSelect,
  onAgentSelect,
  onNewChat,
  onDeleteActive,
  onRenameActive,
  onPinActive,
  onFork,
  onShare,
  onRefreshSessions,
  activeForkDisabled,
  activeForkDisabledHint,
}: MinimalAgentSessionNavProps) {
  const { t } = useTranslation();
  const enterpriseShell = isEnterpriseDesktopShell();
  const agents = useMemo(() => {
    if (!enterpriseShell) return roster;
    const teamOnly = teamAutoMemberIds(roster);
    return roster.filter((agent) => !teamOnly.has(agent.agent_id));
  }, [roster, enterpriseShell]);
  const rosterIds = useMemo(
    () => new Set(roster.map((agent) => agent.agent_id)),
    [roster],
  );
  // null = normal rail, empty string = all experts, otherwise one expert.
  const [historyAgentId, setHistoryAgentId] = useState<string | null>(null);
  const historyOpen = enterpriseShell && historyAgentId !== null;
  const [activeInGroup, setActiveInGroup] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const openHistory = useCallback((agentId: string | null) => {
    setHistoryAgentId(agentId);
    setSearchQuery("");
    if (agentId !== null) setFilterOpen(false);
  }, []);
  useEffect(() => {
    if (historyOpen) searchInputRef.current?.focus();
  }, [historyOpen]);
  useEffect(() => {
    if (!enterpriseShell) return;
    const onToggleSearch = () => openHistory(historyOpen ? null : "");
    const onToggleFilter = () => {
      openHistory(null);
      setFilterOpen((prev) => !prev);
    };
    window.addEventListener(SIDEBAR_SEARCH_TOGGLE_EVENT, onToggleSearch);
    window.addEventListener(SIDEBAR_FILTER_TOGGLE_EVENT, onToggleFilter);
    return () => {
      window.removeEventListener(SIDEBAR_SEARCH_TOGGLE_EVENT, onToggleSearch);
      window.removeEventListener(SIDEBAR_FILTER_TOGGLE_EVENT, onToggleFilter);
    };
  }, [enterpriseShell, historyOpen, openHistory]);
  const [byAgent, setByAgent] = useState<Record<string, Session[]>>({});
  const [hasMoreByAgent, setHasMoreByAgent] = useState<Record<string, boolean>>(
    {},
  );
  const [loadingMoreByAgent, setLoadingMoreByAgent] = useState<
    Record<string, boolean>
  >({});
  const limitsRef = useRef<Record<string, number>>({});
  const requestedLimitsRef = useRef<Record<string, number>>({});
  const requestIdsRef = useRef<Record<string, number>>({});
  const loadingMoreRef = useRef<Set<string>>(new Set());
  const rosterRef = useRef("");
  const liveWorkingIds = useSessionWorkIds();
  const [loading, setLoading] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() =>
    loadCollapsedFolders(),
  );
  const agentKey = useMemo(
    () =>
      [...agents]
        .map((a) => a.agent_id)
        .sort()
        .join(","),
    [agents],
  );

  const [editAgent, setEditAgent] = useState<OctopAgent | null>(null);
  // The editor pulls PDF, JSZip, and the skill catalog. Load it on first edit
  // and keep it mounted so the drawer can animate closed.
  const editDrawerMounted = useRef(false);
  if (editAgent) editDrawerMounted.current = true;
  const [showingHidden, setShowingHidden] = useState(false);
  const [navScope, setNavScope] = useState<ChatNavScope>(() =>
    initialChatNavScope(
      agents.find((agent) => agent.agent_id === activeAgentId),
    ),
  );
  const { pinnedIds, isPinned, togglePin } = usePinnedExperts();
  const { mode: sortMode, setMode: setSortMode } = useExpertSort();
  const navCreate = useChatNavDrawers();
  const { filterVisible, pickHidden, hide, unhide, canHide } =
    useHiddenSharedExperts();
  // Without an explicit scope, the enterprise rail lists teams alongside
  // standalone experts, including immediately after installing a preset.
  const scope = enterpriseShell && !filterOpen ? null : navScope;
  const hiddenAgents = useMemo(
    () =>
      sortExpertsByPin(pickHidden(agents), pinnedIds, sortMode).filter(
        (agent) => !scope || matchesChatNavScope(agent, scope),
      ),
    [agents, pickHidden, pinnedIds, scope, sortMode],
  );
  const availableAgents = useMemo(
    () => sortExpertsByPin(filterVisible(agents), pinnedIds, sortMode),
    [agents, filterVisible, pinnedIds, sortMode],
  );
  const shortcuts = useExpertShortcuts(availableAgents, pinnedIds);
  const sortedAgents = useMemo(
    () =>
      availableAgents.filter(
        (agent) => !scope || matchesChatNavScope(agent, scope),
      ),
    [availableAgents, scope],
  );
  const searching = !enterpriseShell && searchQuery.trim().length > 0;
  const {
    byAgent: catalogByAgent,
    loading: catalogLoading,
    reload: reloadCatalog,
    patch: patchCatalog,
  } = useExpertSessionCatalog(sortedAgents, searching);
  const visibleAgents = useMemo(() => {
    if (!searching) return sortedAgents;
    return sortedAgents.filter((agent) => {
      const own =
        agent.agent_id === activeAgentId && activeSessions.length > 0
          ? activeSessions
          : catalogByAgent[agent.agent_id] ?? byAgent[agent.agent_id] ?? [];
      return expertVisibleInNavSearch(
        agent.name,
        own.map((session) => session.name),
        searchQuery,
      );
    });
  }, [
    activeAgentId,
    activeSessions,
    byAgent,
    catalogByAgent,
    searchQuery,
    searching,
    sortedAgents,
  ]);
  const listedHiddenAgents = useMemo(() => {
    if (!showingHidden) return [];
    const shown = new Set(visibleAgents.map((agent) => agent.agent_id));
    return hiddenAgents.filter((agent) => {
      if (shown.has(agent.agent_id)) return false;
      if (!searching) return true;
      return matchesNavQuery(agent.name, searchQuery);
    });
  }, [hiddenAgents, searchQuery, searching, showingHidden, visibleAgents]);
  const navBlocks = useMemo(() => {
    const blocks: Array<
      | { kind: "agent"; agent: OctopAgent; key: string }
      | { kind: "toggle"; key: string }
    > = visibleAgents.map((agent) => ({
      kind: "agent",
      agent,
      key: agent.agent_id,
    }));
    if (hiddenAgents.length === 0) return blocks;
    blocks.push({ kind: "toggle", key: "hidden-toggle" });
    if (showingHidden) {
      for (const agent of listedHiddenAgents) {
        blocks.push({
          kind: "agent",
          agent,
          key: `hidden-${agent.agent_id}`,
        });
      }
    }
    return blocks;
  }, [hiddenAgents.length, listedHiddenAgents, showingHidden, visibleAgents]);

  // Ensure the active expert folder stays open in classic minimal mode.
  useEffect(() => {
    if (!activeAgentId || enterpriseShell) return;
    setCollapsedFolders((prev) => {
      if (!prev.has(activeAgentId)) return prev;
      const next = new Set(prev);
      next.delete(activeAgentId);
      saveCollapsedFolders(next);
      return next;
    });
  }, [activeAgentId, enterpriseShell]);

  const toggleFolder = useCallback((agentId: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      saveCollapsedFolders(next);
      return next;
    });
  }, []);

  const openFolderAndSelect = useCallback(
    (agentId: string) => {
      if (enterpriseShell) {
        onNewChat(agentId);
        return;
      }
      setCollapsedFolders((prev) => {
        if (!prev.has(agentId)) return prev;
        const next = new Set(prev);
        next.delete(agentId);
        saveCollapsedFolders(next);
        return next;
      });
      onAgentSelect(agentId);
    },
    [enterpriseShell, onAgentSelect, onNewChat],
  );

  const applyPreview = useCallback(
    (
      agentId: string,
      page: { sessions: Session[]; hasMore: boolean },
      limit: number,
    ) => {
      limitsRef.current[agentId] = limit;
      setByAgent((prev) => ({ ...prev, [agentId]: page.sessions }));
      setHasMoreByAgent((prev) => ({ ...prev, [agentId]: page.hasMore }));
    },
    [],
  );

  const refreshAgentPreview = useCallback(
    async (agentId: string, limit?: number) => {
      if (!agentId) return;
      let pageSize =
        limit ??
        requestedLimitsRef.current[agentId] ??
        storedPreviewLimit(limitsRef.current, agentId);
      const requestId = (requestIdsRef.current[agentId] ?? 0) + 1;
      requestIdsRef.current[agentId] = requestId;
      try {
        while (requestIdsRef.current[agentId] === requestId) {
          const page = await fetchAgentPreview(agentId, pageSize);
          if (requestIdsRef.current[agentId] !== requestId) return;
          if (!rosterRef.current.split(",").includes(agentId)) return;
          // The API orders pins first. They may predate every unpinned chat.
          if (
            enterpriseShell &&
            page.hasMore &&
            page.sessions.filter((s) => !s.pinned && s.hasActivity).length <
              RECENT_LIMIT
          ) {
            pageSize *= 2;
            continue;
          }
          applyPreview(agentId, page, pageSize);
          return;
        }
      } catch {
        /* keep the previous page; the expand button stays clickable */
      }
    },
    [applyPreview, enterpriseShell],
  );

  const [refreshingSessions, setRefreshingSessions] = useState(false);
  const refreshSessions = useCallback(async () => {
    const ids = rosterRef.current.split(",").filter(Boolean);
    setRefreshingSessions(true);
    try {
      await Promise.all([
        ...ids.map((id) => refreshAgentPreview(id)),
        onRefreshSessions?.(),
        reloadCatalog(),
      ]);
    } finally {
      setRefreshingSessions(false);
    }
  }, [reloadCatalog, onRefreshSessions, refreshAgentPreview]);

  const loadMore = useCallback(
    async (agentId: string) => {
      if (loadingMoreRef.current.has(agentId)) return;
      loadingMoreRef.current.add(agentId);
      const current = storedPreviewLimit(limitsRef.current, agentId);
      const limit = historyOpen
        ? (Math.floor(current / HISTORY_PAGE_SIZE) + 1) * HISTORY_PAGE_SIZE
        : current + MINIMAL_AGENT_SESSION_PREVIEW;
      requestedLimitsRef.current[agentId] = limit;
      setLoadingMoreByAgent((prev) => ({ ...prev, [agentId]: true }));
      try {
        await refreshAgentPreview(agentId, limit);
      } finally {
        delete requestedLimitsRef.current[agentId];
        loadingMoreRef.current.delete(agentId);
        setLoadingMoreByAgent((prev) => ({ ...prev, [agentId]: false }));
      }
    },
    [historyOpen, refreshAgentPreview],
  );

  // Fetch preview threads for every expert (independent of classic session store).
  // Keep each expert's already-expanded page size across roster refreshes.
  useEffect(() => {
    rosterRef.current = agentKey;
    if (!agentKey) {
      setByAgent({});
      setHasMoreByAgent({});
      setLoading(false);
      return;
    }
    const ids = new Set(agentKey.split(",").filter(Boolean));
    setByAgent((prev) => {
      if (Object.keys(prev).every((id) => ids.has(id))) return prev;
      const next: Record<string, Session[]> = {};
      for (const id of ids) {
        if (prev[id]) next[id] = prev[id];
      }
      return next;
    });
    setHasMoreByAgent((prev) => {
      if (Object.keys(prev).every((id) => ids.has(id))) return prev;
      const next: Record<string, boolean> = {};
      for (const id of ids) {
        if (id in prev) next[id] = prev[id];
      }
      return next;
    });
    let cancelled = false;
    setLoading(true);
    void (async () => {
      await Promise.all([...ids].map((id) => refreshAgentPreview(id)));
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [agentKey, refreshAgentPreview]);

  // Keep the active expert aligned with the live session store.
  // Skip empty lists — a host that passes [] must not wipe fetched previews
  // when the user selects a session. Merge instead of replacing so an
  // expanded page is not clipped back to the live first page.
  useEffect(() => {
    if (!activeAgentId || activeSessions.length === 0) return;
    const agentId = activeAgentId;
    setByAgent((prev) => {
      const limit = storedPreviewLimit(limitsRef.current, agentId);
      const merged = new Map(
        (prev[agentId] ?? []).map((session) => [session.id, session]),
      );
      for (const session of activeSessions) merged.set(session.id, session);
      return {
        ...prev,
        [agentId]: sortSessions([...merged.values()]).slice(0, limit),
      };
    });
  }, [activeAgentId, activeSessions]);

  useEffect(() => {
    return onSessionEvent((event) => {
      if (event.kind === "sessionDeleted") {
        const { sessionId } = event;
        setByAgent((prev) => {
          const next: Record<string, Session[]> = {};
          for (const [aid, list] of Object.entries(prev)) {
            next[aid] = list.filter((s) => s.id !== sessionId);
          }
          return next;
        });
        return;
      }
      if (event.kind === "turnSettled") {
        setByAgent((prev) => {
          let changed = false;
          const next: Record<string, Session[]> = {};
          for (const [aid, list] of Object.entries(prev)) {
            let listChanged = false;
            const updated = list.map((session) => {
              if (
                session.id !== event.sessionId ||
                (!session.turnActive && !event.lastTurn)
              ) {
                return session;
              }
              listChanged = true;
              return {
                ...session,
                turnActive: false,
                lastTurn: event.lastTurn ?? session.lastTurn,
              };
            });
            if (listChanged) {
              changed = true;
              next[aid] = updated;
            } else {
              next[aid] = list;
            }
          }
          return changed ? next : prev;
        });
        if (event.agentId) {
          patchCatalog(event.agentId, (prev) =>
            prev.map((session) =>
              session.id !== event.sessionId ||
              (!session.turnActive && !event.lastTurn)
                ? session
                : {
                    ...session,
                    turnActive: false,
                    lastTurn: event.lastTurn ?? session.lastTurn,
                  },
            ),
          );
        }
        return;
      }
      const target = event.agentId || activeAgentId;
      if (target) void refreshAgentPreview(target);
    });
  }, [activeAgentId, patchCatalog, refreshAgentPreview]);

  const patchLocal = useCallback(
    (agentId: string, updater: (prev: Session[]) => Session[]) => {
      setByAgent((prev) => ({
        ...prev,
        [agentId]: sortSessions(updater(prev[agentId] ?? [])).slice(
          0,
          storedPreviewLimit(limitsRef.current, agentId),
        ),
      }));
      patchCatalog(agentId, updater);
    },
    [patchCatalog],
  );

  const handleDelete = useCallback(
    async (agentId: string, sessionId: string, compact: boolean) => {
      if (agentId === activeAgentId) {
        const deleted = await onDeleteActive(sessionId, compact);
        if (deleted !== true) return deleted;
        patchLocal(agentId, (prev) => prev.filter((s) => s.id !== sessionId));
        return true;
      }
      const deleted = await deleteConversation(agentId, sessionId, compact, t);
      if (deleted !== true) return deleted;
      patchLocal(agentId, (prev) => prev.filter((s) => s.id !== sessionId));
      return true;
    },
    [activeAgentId, onDeleteActive, patchLocal, t],
  );

  const handleRename = useCallback(
    (agentId: string, sessionId: string, name: string) => {
      const next = formatThreadTitle(name) || name.trim();
      if (!next) return;
      if (agentId === activeAgentId) {
        onRenameActive(sessionId, next);
      } else {
        void octopThreadsApi.rename(agentId, sessionId, next).catch(() => {});
      }
      patchLocal(agentId, (prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, name: next } : s)),
      );
    },
    [activeAgentId, onRenameActive, patchLocal],
  );

  const handlePin = useCallback(
    (agentId: string, sessionId: string, pinned: boolean) => {
      if (agentId === activeAgentId) {
        onPinActive(sessionId, pinned);
      } else {
        void octopThreadsApi
          .patch(agentId, sessionId, { pinned })
          .catch(() => {});
      }
      patchLocal(agentId, (prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, pinned } : s)),
      );
    },
    [activeAgentId, onPinActive, patchLocal],
  );

  const handleContribute = useCallback(
    (agentId: string, sessionId: string, contributed: boolean) => {
      void saveSessionShared(
        agentId,
        sessionId,
        contributed,
        () => {
          patchLocal(agentId, (prev) =>
            prev.map((session) =>
              session.id === sessionId ? { ...session, contributed } : session,
            ),
          );
        },
        t("chat.shareFailed", "没能改共享状态，请再试一次"),
      );
    },
    [patchLocal, t],
  );

  const historyAgents = useMemo(
    () =>
      historyAgentId
        ? sortedAgents.filter((agent) => agent.agent_id === historyAgentId)
        : sortedAgents,
    [historyAgentId, sortedAgents],
  );
  const moreAgents = historyAgents.filter(
    (agent) => hasMoreByAgent[agent.agent_id],
  );
  const loadingHistory =
    loading ||
    historyAgents.some((agent) => loadingMoreByAgent[agent.agent_id]);

  // Expand the same preview cache for history instead of maintaining another
  // list that can go stale on rename, pin or delete.
  useEffect(() => {
    if (!historyOpen) return;
    for (const agent of historyAgents) {
      const id = agent.agent_id;
      if (
        hasMoreByAgent[id] &&
        storedPreviewLimit(limitsRef.current, id) < HISTORY_PAGE_SIZE
      ) {
        void loadMore(id);
      }
    }
  }, [historyOpen, historyAgents, hasMoreByAgent, loadMore]);

  const enterpriseSessions = useMemo(() => {
    if (!enterpriseShell) return [];
    const combined: Array<{ agent: OctopAgent; session: Session; ts: number }> =
      [];
    for (const agent of historyAgents) {
      const sessions = new Map(
        (byAgent[agent.agent_id] ?? []).map((s) => [s.id, s]),
      );
      if (agent.agent_id === activeAgentId) {
        for (const session of activeSessions) sessions.set(session.id, session);
      }
      for (const session of sessions.values()) {
        if (!historyOpen && !session.hasActivity) continue;
        if (
          searchQuery &&
          !matchesNavQuery(agent.name, searchQuery) &&
          !matchesNavQuery(session.name, searchQuery)
        )
          continue;
        combined.push({
          agent,
          session,
          ts: Date.parse(session.updatedAt ?? "") || 0,
        });
      }
    }
    combined.sort((a, b) => {
      if (historyOpen && !!a.session.pinned !== !!b.session.pinned)
        return a.session.pinned ? -1 : 1;
      return b.ts - a.ts;
    });
    return historyOpen ? combined : combined.slice(0, RECENT_LIMIT);
  }, [
    enterpriseShell,
    historyAgents,
    historyOpen,
    activeAgentId,
    activeSessions,
    byAgent,
    searchQuery,
  ]);

  return (
    <div
      className={cx(
        styles.sessionList,
        styles.minimalAgentNav,
        enterpriseShell && styles.entSessionNav,
      )}
    >
      {editDrawerMounted.current ? (
        <Suspense fallback={null}>
          <ChatEditExpertDrawer
            agent={editAgent}
            onClose={() => setEditAgent(null)}
          />
        </Suspense>
      ) : null}
      {historyOpen && (
        <div className={styles.entHistoryHeader}>
          <button
            type="button"
            className={styles.projectNavAdd}
            aria-label={t("common.back")}
            onClick={() => openHistory(null)}
          >
            <ArrowLeft size={15} aria-hidden />
          </button>
          <span>{t("enterpriseShell.sidebar.history", "历史会话")}</span>
        </div>
      )}
      {(!enterpriseShell || historyOpen) && (
        <div className={styles.sessionSearchWrap}>
          <Search
            size={14}
            className={styles.sessionSearchIcon}
            strokeWidth={2}
          />
          <input
            ref={searchInputRef}
            type="search"
            className={styles.sessionSearchInput}
            value={searchQuery}
            onKeyDown={(event) => {
              if (
                historyOpen &&
                event.key === "Escape" &&
                !isImeComposing(event)
              ) {
                event.preventDefault();
                if (searchQuery) setSearchQuery("");
                else openHistory(null);
              }
            }}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("chat.searchSessions", "搜索会话")}
            aria-label={t("chat.searchSessions", "搜索会话")}
          />
        </div>
      )}
      {historyOpen && (
        <select
          className={styles.entHistoryFilter}
          aria-label={t("enterpriseShell.sidebar.filterExpert", "按专家筛选")}
          value={historyAgentId ?? ""}
          onChange={(event) => setHistoryAgentId(event.target.value)}
        >
          <option value="">
            {t("enterpriseShell.sidebar.allExperts", "全部专家和团队")}
          </option>
          {sortedAgents.map((agent) => (
            <option key={agent.agent_id} value={agent.agent_id}>
              {agent.name}
            </option>
          ))}
        </select>
      )}
      {(!enterpriseShell || filterOpen) && (
        <>
          <div className={styles.sessionScopeRow}>
            <ChatNavScopeTabs value={navScope} onChange={setNavScope} />
          </div>
          <div className={styles.sessionCreateRow}>
            <ChatNavCreateButton
              scope={navScope}
              onCreate={() => navCreate.open(navScope)}
            />
            <SessionRefreshButton
              busy={refreshingSessions}
              onClick={() => void refreshSessions()}
            />
            <ExpertSortMenu mode={sortMode} onChange={setSortMode} />
          </div>
        </>
      )}
      <ChatNavDrawerHost scope={navCreate.scope} onClose={navCreate.close} />
      {enterpriseShell && (
        <div className={styles.entRecentSection}>
          {!historyOpen && (
            <div className={cx(styles.entSectionLabel, styles.projectNavLabel)}>
              <span>{t("enterpriseShell.sidebar.recent", "最近")}</span>
              <button
                type="button"
                className={styles.entViewAll}
                onClick={() => openHistory("")}
              >
                {t("enterpriseShell.sidebar.viewAll", "查看全部")}
              </button>
            </div>
          )}
          {enterpriseSessions.length === 0 ? (
            <div className={styles.entRecentEmpty}>
              {loadingHistory
                ? t("common.loading")
                : searchQuery.trim()
                ? t("chat.noSearchResults", "没有匹配的会话")
                : t("enterpriseShell.sidebar.noTasks", "暂无任务")}
            </div>
          ) : (
            <div className={styles.entRecentList}>
              {enterpriseSessions.map(({ agent, session }) => {
                const isActive =
                  session.id === activeId && agent.agent_id === activeAgentId;
                const workStatus = resolveSessionWorkStatus(
                  session,
                  liveWorkingIds,
                );
                return (
                  <EnterpriseRecentRow
                    key={`recent:${agent.agent_id}:${session.id}`}
                    session={session}
                    historyAgent={historyOpen ? agent : undefined}
                    isActive={isActive && (historyOpen || !activeInGroup)}
                    workStatus={workStatus}
                    onSelect={() => {
                      if (historyOpen) openHistory(null);
                      onSelect(session.id, agent.agent_id);
                    }}
                    onDelete={(id, compact) =>
                      handleDelete(agent.agent_id, id, compact)
                    }
                    onRename={(id, name) =>
                      handleRename(agent.agent_id, id, name)
                    }
                    onPin={(id, pinned) =>
                      handlePin(agent.agent_id, id, pinned)
                    }
                    onContribute={(id, contributed) =>
                      handleContribute(agent.agent_id, id, contributed)
                    }
                    shareable={Boolean(agent.is_shared)}
                    onShare={
                      onShare ? (id) => onShare(id, agent.agent_id) : undefined
                    }
                    onFork={(id) => onFork(id, agent.agent_id)}
                    forkDisabled={isActive ? activeForkDisabled : undefined}
                    forkDisabledHint={
                      isActive ? activeForkDisabledHint : undefined
                    }
                  />
                );
              })}
            </div>
          )}
          {historyOpen && moreAgents.length > 0 && (
            <button
              type="button"
              className={styles.sessionLoadMore}
              disabled={loadingHistory}
              onClick={() =>
                moreAgents.forEach((agent) => void loadMore(agent.agent_id))
              }
            >
              {loadingHistory
                ? t("common.loading")
                : t("chat.expandMore", "展开更多")}
            </button>
          )}
        </div>
      )}
      {enterpriseShell && (
        <ProjectNavSection
          hidden={historyOpen}
          onActiveVisibleChange={setActiveInGroup}
          activeThreadId={activeId}
          activeAgentId={activeAgentId}
          visibleAgentIds={rosterIds}
          onSelect={onSelect}
          onNewChat={onNewChat}
        />
      )}
      {enterpriseShell && !historyOpen && visibleAgents.length > 0 && (
        <ExpertShortcutsHeader agents={sortedAgents} {...shortcuts} />
      )}
      {!historyOpen &&
      visibleAgents.length === 0 &&
      (searching || loading || hiddenAgents.length === 0) ? (
        searching ? (
          <div className={styles.minimalAgentEmpty}>
            {catalogLoading
              ? t("common.loading")
              : t("chat.noSearchResults", "没有匹配的会话")}
          </div>
        ) : (
          <ChatNavScopeEmpty
            scope={navScope}
            onCreate={() => navCreate.open(navScope)}
          />
        )
      ) : null}
      {(historyOpen ? [] : navBlocks).map((block) => {
        if (block.kind === "toggle") {
          return (
            <HiddenExpertsToggle
              key={block.key}
              expanded={showingHidden}
              count={hiddenAgents.length}
              onToggle={() => setShowingHidden((open) => !open)}
            />
          );
        }
        const agent = block.agent;
        const shortcut = enterpriseShell && !hiddenAgents.includes(agent);
        if (shortcut && !shortcuts.selected.has(agent.agent_id)) return null;
        const preview = byAgent[agent.agent_id] ?? [];
        const catalogList = catalogByAgent[agent.agent_id] ?? [];
        const live =
          agent.agent_id === activeAgentId && activeSessions.length > 0
            ? activeSessions
            : null;
        const source = searching
          ? live && live.length >= catalogList.length
            ? live
            : catalogList.length > 0
            ? catalogList
            : preview
          : preview;
        const list = searching
          ? source.filter((session) =>
              matchesNavQuery(session.name, searchQuery),
            )
          : source;
        const ready = isAgentChatReady(agent.state);
        const expanded =
          !enterpriseShell &&
          (searching ? list.length > 0 : !collapsedFolders.has(agent.agent_id));

        return (
          <section key={block.key} className={styles.minimalAgentSection}>
            <div className={styles.minimalAgentHeader}>
              {!enterpriseShell && (
                <span className={styles.minimalAgentIconSlot}>
                  <button
                    type="button"
                    className={styles.minimalAgentChevronBtn}
                    aria-expanded={expanded}
                    aria-label={
                      expanded
                        ? t("nav.collapseSidebar")
                        : t("nav.expandSidebar")
                    }
                    onClick={() => toggleFolder(agent.agent_id)}
                  >
                    <ChevronRight
                      size={14}
                      strokeWidth={2}
                      className={cx(
                        styles.minimalAgentChevron,
                        expanded && styles.minimalAgentChevronOpen,
                      )}
                      aria-hidden
                    />
                  </button>
                </span>
              )}
              <button
                type="button"
                className={styles.minimalAgentFolderBtn}
                title={enterpriseShell ? t("chatWelcome.newChat") : undefined}
                onClick={() => openFolderAndSelect(agent.agent_id)}
              >
                {enterpriseShell && <ShortcutAvatar agent={agent} />}
                <span className={styles.agentNameCluster}>
                  <ExpertNameLabel
                    name={agent.name}
                    className={styles.minimalAgentName}
                  />
                  <ExpertOwnerShareFlag agent={agent} />
                  <ExpertPinMark pinned={isPinned(agent.agent_id)} />
                  <TeamChatBadge agent={agent} compact />
                  <RemoteExpertHint agent={agent} compact />
                </span>
              </button>
              <AgentUnreadBadge
                count={agent.unread_count ?? 0}
                onOpen={() => {
                  void openAgentUnread(agent.agent_id, list, onSelect);
                }}
              />
              <ExpertNavActions
                variant="minimal"
                pinned={isPinned(agent.agent_id)}
                onTogglePin={() => togglePin(agent.agent_id)}
                onNewChat={
                  enterpriseShell ? undefined : () => onNewChat(agent.agent_id)
                }
                onHistory={
                  shortcut ? () => openHistory(agent.agent_id) : undefined
                }
                onRemoveShortcut={
                  shortcut ? () => shortcuts.toggle(agent.agent_id) : undefined
                }
                onEdit={
                  canEditExpertFromChat(agent)
                    ? () => setEditAgent(agent)
                    : undefined
                }
                editingTeam={isTeamAgent(agent)}
                onHide={
                  !enterpriseShell &&
                  canHide(agent) &&
                  !hiddenAgents.some((row) => row.agent_id === agent.agent_id)
                    ? () => hide(agent.agent_id)
                    : undefined
                }
                onUnhide={
                  hiddenAgents.some((row) => row.agent_id === agent.agent_id)
                    ? () => unhide(agent.agent_id)
                    : undefined
                }
              />
            </div>

            {expanded ? (
              <div className={styles.minimalAgentSessions}>
                {!ready ? (
                  <div className={styles.minimalAgentEmpty}>
                    {t("chat.agentNotRunningHint")}
                  </div>
                ) : loading && list.length === 0 ? (
                  <div className={styles.minimalAgentEmpty}>
                    {t("common.loading")}
                  </div>
                ) : list.length === 0 ? (
                  <div className={styles.minimalAgentEmpty}>
                    {t("chat.noSessionsYet", "直接发消息即可开始对话")}
                  </div>
                ) : (
                  <>
                    {list.map((session) => (
                      <PreviewSessionRow
                        key={session.id}
                        session={session}
                        isActive={session.id === activeId}
                        workStatus={resolveSessionWorkStatus(
                          session,
                          liveWorkingIds,
                        )}
                        onSelect={(id) => onSelect(id, agent.agent_id)}
                        onDelete={(id, compact) =>
                          handleDelete(agent.agent_id, id, compact)
                        }
                        onRename={(id, name) =>
                          handleRename(agent.agent_id, id, name)
                        }
                        onPin={(id, pinned) =>
                          handlePin(agent.agent_id, id, pinned)
                        }
                        onContribute={(id, contributed) =>
                          handleContribute(agent.agent_id, id, contributed)
                        }
                        shareable={Boolean(agent.is_shared)}
                        onShare={
                          onShare
                            ? (id) => onShare(id, agent.agent_id)
                            : undefined
                        }
                        onFork={(id) => onFork(id, agent.agent_id)}
                        forkDisabled={
                          session.id === activeId
                            ? activeForkDisabled
                            : undefined
                        }
                        forkDisabledHint={
                          session.id === activeId
                            ? activeForkDisabledHint
                            : undefined
                        }
                      />
                    ))}
                    {!searching && hasMoreByAgent[agent.agent_id] ? (
                      <button
                        type="button"
                        className={styles.sessionLoadMore}
                        onClick={() => void loadMore(agent.agent_id)}
                        disabled={loadingMoreByAgent[agent.agent_id]}
                      >
                        {loadingMoreByAgent[agent.agent_id]
                          ? t("common.loading")
                          : t("chat.expandMore", "展开更多")}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
