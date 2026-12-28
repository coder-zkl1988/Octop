import { lazy, Suspense } from "react";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import cx from "classnames";
import { isAgentChatReady } from "../../../utils/agentError";
import { isImeComposing } from "../../../utils/ime";
import { openAgentUnread } from "../utils/openUnreadSession";
import { ExpertShortcutsHeader, ShortcutAvatar } from "./ExpertShortcuts";
import ProjectNavSection from "../projects/ProjectNavSection";
import HiddenExpertsToggle from "./HiddenExpertsToggle";
import { ChatNavDrawerHost } from "./useChatNavDrawers";
import AgentUnreadBadge from "./AgentUnreadBadge";
import ChatNavScopeTabs, {
  ChatNavCreateButton,
  ChatNavScopeEmpty,
} from "./ChatNavScopeTabs";
import ExpertSortMenu from "./ExpertSortMenu";
import SessionRefreshButton from "./SessionRefreshButton";
import { matchesNavQuery } from "../utils/navSessionSearch";
import { resolveSessionWorkStatus } from "../utils/sessionWorkStatus";
import { ExpertOwnerShareFlag } from "./SharedExpertHint";
import RemoteExpertHint from "./RemoteExpertHint";
import TeamChatBadge from "./TeamChatBadge";
import { isTeamAgent } from "../../../utils/teamAgent";
import ExpertNameLabel from "./ExpertNameLabel";
import ExpertNavActions, { ExpertPinMark } from "./ExpertNavActions";
import { canEditExpertFromChat } from "./canEditExpertFromChat";
import styles from "../index.module.less";
import { PreviewSessionRow, EnterpriseRecentRow } from "./SessionPreviewRows";
import {
  useMinimalAgentSessionNav,
  type MinimalAgentSessionNavProps,
} from "./useMinimalAgentSessionNav";

const ChatEditExpertDrawer = lazy(() => import("./ChatEditExpertDrawer"));
export { MINIMAL_AGENT_SESSION_PREVIEW } from "./useMinimalAgentSessionNav";
export default function MinimalAgentSessionNav(
  props: MinimalAgentSessionNavProps,
) {
  const {
    onSelect,
    onFork,
    onShare,
    t,
    activeId,
    activeAgentId,
    activeSessions,
    onNewChat,
    activeForkDisabled,
    activeForkDisabledHint,
    enterpriseShell,
    rosterIds,
    historyAgentId,
    setHistoryAgentId,
    historyOpen,
    activeInGroup,
    setActiveInGroup,
    searchQuery,
    setSearchQuery,
    filterOpen,
    searchInputRef,
    openHistory,
    byAgent,
    hasMoreByAgent,
    loadingMoreByAgent,
    liveWorkingIds,
    loading,
    collapsedFolders,
    editAgent,
    setEditAgent,
    editDrawerMounted,
    showingHidden,
    setShowingHidden,
    navScope,
    setNavScope,
    isPinned,
    togglePin,
    sortMode,
    setSortMode,
    navCreate,
    hide,
    unhide,
    canHide,
    hiddenAgents,
    shortcuts,
    sortedAgents,
    searching,
    catalogByAgent,
    catalogLoading,
    visibleAgents,
    navBlocks,
    toggleFolder,
    openFolderAndSelect,
    refreshingSessions,
    refreshSessions,
    loadMore,
    handleDelete,
    handleRename,
    handlePin,
    handleContribute,
    moreAgents,
    loadingHistory,
    enterpriseSessions,
  } = useMinimalAgentSessionNav(props);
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
