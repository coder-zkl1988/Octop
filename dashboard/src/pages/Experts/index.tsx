/**
 * Experts page — redesigned as Agents Management Centre.
 *
 * Tab A: user's experts, shown as a card grid with start/stop/edit/delete.
 * Tab B: octop.cloud expert market, plus templates published by users on this instance.
 *
 * API (all via request() which already prefixes /api):
 *   GET  /experts/default                 → blank expert seed
 *   GET  /experts/published               → templates published on this instance
 *   GET  /experts/hub                     → octop.cloud market cards (+ scenes)
 *   GET  /experts/hub/{slug}              → market detail + quick prompts
 *   POST /experts/hub/{slug}/install      → create agent from market
 *   GET  /agents                          → via AgentContext
 *   POST /agents/from-expert/{id}         → create agent (via CreateFromExpertDrawer)
 *   POST /agents/{id}/start|stop          → lifecycle (via AgentCard)
 *   PATCH /agents/{id}                    → edit (via EditAgentDrawer)
 *   DELETE /agents/{id}                   → delete (via AgentCard)
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Input, Tabs, Segmented, Tooltip } from "antd";
import { message } from "@/utils/antdMessage";

import {
  Cable,
  Cloudy,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Search,
  Store,
} from "lucide-react";
import cx from "classnames";
import PageShell from "../../layouts/PageShell";
import BetaBadge from "../../components/BetaBadge";
import TabLabel from "../../components/TabLabel";
import StreamSetupGuide from "../../components/StreamSetupGuide/StreamSetupGuide";
import { useIsMobile } from "../../hooks/useIsMobile";
import { request } from "../../api/request";
import {
  publishedExpertsApi,
  type PublishedExpert,
} from "../../api/modules/publishedExperts";
import { useAgent } from "../../context/AgentContext";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { useCardTableView } from "../../hooks/useCardTableView";
import type { OctopAgent } from "../../context/AgentContext";
import { AgentCard } from "./components/AgentCard";
import type { ExpertSummary } from "./components/ExpertCard";
import { normalizeQuickPrompts } from "./components/welcomeManifest";
import EditAgentDrawer from "./components/EditAgentDrawer";
import CreateFromExpertDrawer, {
  type CreateFromTemplateSource,
} from "./components/CreateFromExpertDrawer";
import ManagedDrawer from "./components/ManagedDrawer";
import TeamDrawer from "./components/TeamDrawer";
import { useExpertCatalog } from "../../hooks/useExpertCatalog";
import type { TeamRecord } from "../../api/modules/teams";
import { TeamCard } from "./components/TeamCard";
import { TeamPresets } from "./components/TeamPresetGallery";
import { presetKeys } from "./components/presetRoster";
import AgentExpertsTable from "./components/AgentExpertsTable";
import ExpertMarketTab from "./components/ExpertMarketTab";
import { OctopEmptyMascot } from "../../components/EmptyState";
import { isOwnedExpert, ownedExperts } from "../../utils/sharedExpert";
import {
  matchesExpertLocation,
  type ExpertLocationFilter,
} from "../../utils/resourceAudience";
import { ResourceAudienceFilter } from "../../components/ResourceAudienceFilter";
import { apiErrorMessage } from "../../utils/apiError";
import { isEnterpriseDesktopShell } from "../../utils/enterpriseShell";
import { navAllowed } from "../../utils/permissions";
import styles from "./index.module.less";

type TabKey = "my" | "teams" | "market" | "team-market";

function tabFromQuery(raw: string | null): TabKey | null {
  if (raw === "library" || raw === "market") return "market";
  if (raw === "team-market" || raw === "teamMarket" || raw === "team_market")
    return "team-market";
  if (raw === "managed") return "my";
  if (raw === "my" || raw === "teams") return raw;
  return null;
}

type ViewMode = "card" | "table";
const VIEW_STORAGE_KEY = "octop:experts-view";

function loadViewMode(): ViewMode {
  const stored = localStorage.getItem(VIEW_STORAGE_KEY);
  return stored === "table" ? "table" : "card";
}

async function fetchPublishedExperts(): Promise<PublishedExpert[]> {
  return publishedExpertsApi.list();
}

function textMatchesQuery(
  query: string,
  ...parts: Array<string | null | undefined>
): boolean {
  if (!query) return true;
  return parts.some((part) => (part ?? "").toLowerCase().includes(query));
}

function templateId(agent: Pick<OctopAgent, "template_name" | "config">) {
  const legacy = agent.config?.expert_id;
  return (
    agent.template_name?.trim() ||
    (typeof legacy === "string" ? legacy.trim() : "")
  );
}

export default function ExpertsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const lang: "zh" | "en" = i18n.language?.startsWith("zh") ? "zh" : "en";
  const isMobile = useIsMobile();
  const { agents, refresh: refreshAgents } = useAgent();
  const currentUser = useCurrentUser();
  const canAddCloudExpert = navAllowed(currentUser, "bridge");
  const openCloudCollab = useCallback(() => {
    navigate("/bridge?create=1");
  }, [navigate]);

  // ── Tab state ──────────────────────────────────────────────────
  // Deep links may arrive as ?tab=. Apply once, then drop the param so the
  // address bar stays /experts while the user switches tabs.
  const [searchParams, setSearchParams] = useSearchParams();
  const enterpriseShell = isEnterpriseDesktopShell();
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    if (searchParams.get("create") === "team") return "teams";
    return (
      tabFromQuery(searchParams.get("tab")) ??
      (enterpriseShell ? "market" : "my")
    );
  });
  const { viewMode, setViewMode, showCardView } = useCardTableView(
    loadViewMode(),
  );
  // Resolve the same template labels on direct entry and after visiting Discover.
  const catalog = useExpertCatalog(
    activeTab !== "my" || (showCardView && agents.some(templateId)),
  );
  const templatesById = useMemo(
    () => new Map(catalog.items.map((item) => [item.id, item])),
    [catalog.items],
  );
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchNeedle = searchQuery.trim().toLowerCase();
  const [teamMarketQuery, setTeamMarketQuery] = useState("");
  const teamMarketNeedle = teamMarketQuery.trim().toLowerCase();
  const [locationFilter, setLocationFilter] =
    useState<ExpertLocationFilter>("all");

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [agentList, publishedList] = await Promise.all([
        request<OctopAgent[]>("/agents"),
        fetchPublishedExperts(),
      ]);
      setLocalAgents(agentList);
      setPublishedExperts(publishedList);
      await refreshAgents({ silent: true, force: true });
    } catch (err: unknown) {
      message.error(
        err instanceof Error ? err.message : t("experts.loadFailed"),
      );
    } finally {
      setRefreshing(false);
    }
  }, [refreshAgents, t]);

  const onViewChange = (value: string | number) => {
    const mode = value === "table" ? "table" : "card";
    setViewMode(mode);
    localStorage.setItem(VIEW_STORAGE_KEY, mode);
  };

  const [publishedExperts, setPublishedExperts] = useState<PublishedExpert[]>(
    [],
  );
  const [publishedExpertLoading, setPublishedExpertLoading] = useState(false);

  const publishedByAgentId = useMemo(() => {
    const map: Record<string, PublishedExpert> = {};
    for (const item of publishedExperts) {
      if (item.source_agent_id) {
        map[item.source_agent_id] = item;
      }
    }
    return map;
  }, [publishedExperts]);

  const refreshPublishedExperts = useCallback(async () => {
    try {
      setPublishedExperts(await fetchPublishedExperts());
    } catch (err: unknown) {
      message.error(
        err instanceof Error ? err.message : t("experts.loadFailed"),
      );
    }
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    setPublishedExpertLoading(true);
    fetchPublishedExperts()
      .then((publishedData) => {
        if (!cancelled) {
          setPublishedExperts(publishedData);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        message.error(
          err instanceof Error ? err.message : t("experts.loadFailed"),
        );
      })
      .finally(() => {
        if (!cancelled) {
          setPublishedExpertLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  // ── Local agent state (extends AgentContext for optimistic updates) ──
  const ownedAgents = useMemo(() => ownedExperts(agents), [agents]);
  const [localAgents, setLocalAgents] = useState<OctopAgent[]>(agents);
  const expertAgents = useMemo(
    () => localAgents.filter((item) => item.kind !== "team"),
    [localAgents],
  );
  const teamAgents = useMemo(
    () => localAgents.filter((item) => item.kind === "team"),
    [localAgents],
  );
  const visibleExpertAgents = useMemo(
    () =>
      expertAgents.filter(
        (agent) =>
          matchesExpertLocation(agent, locationFilter) &&
          textMatchesQuery(
            searchNeedle,
            agent.name,
            agent.description,
            agent.template_name,
          ),
      ),
    [expertAgents, locationFilter, searchNeedle],
  );
  const visibleTeamAgents = useMemo(
    () =>
      teamAgents.filter(
        (agent) =>
          matchesExpertLocation(agent, locationFilter) &&
          textMatchesQuery(searchNeedle, agent.name, agent.description),
      ),
    [locationFilter, searchNeedle, teamAgents],
  );

  const locationFilterControl = useMemo(
    () => (
      <ResourceAudienceFilter
        includeCloud
        value={locationFilter}
        onChange={(value) => setLocationFilter(value as ExpertLocationFilter)}
      />
    ),
    [locationFilter],
  );
  const pickableExperts = useMemo(
    () =>
      agents.filter(
        (item) =>
          item.kind !== "team" && (isOwnedExpert(item) || item.is_shared),
      ),
    [agents],
  );
  const localTeamMembers = useMemo(
    () => pickableExperts.filter((item) => !item.bridge),
    [pickableExperts],
  );
  const [newAgentId, setNewAgentId] = useState<string | null>(null);

  useEffect(() => {
    setLocalAgents(agents);
  }, [agents]);

  const handleStateChange = useCallback((agentId: string, newState: string) => {
    setLocalAgents((prev) =>
      prev.map((a) => (a.agent_id === agentId ? { ...a, state: newState } : a)),
    );
  }, []);

  const handleDeleted = useCallback(
    (agentId: string) => {
      setLocalAgents((prev) =>
        prev
          .filter((item) => item.agent_id !== agentId)
          .map((item) =>
            item.kind === "team" && item.member_ids?.includes(agentId)
              ? {
                  ...item,
                  member_ids: item.member_ids.filter((id) => id !== agentId),
                }
              : item,
          ),
      );
      void refreshAgents();
    },
    [refreshAgents],
  );

  // ── Edit Drawer ────────────────────────────────────────────────
  const [editAgent, setEditAgent] = useState<OctopAgent | null>(null);
  const [teamDrawer, setTeamDrawer] = useState<
    { mode: "create" } | { mode: "edit"; team: OctopAgent } | null
  >(null);
  const [managedOpen, setManagedOpen] = useState(false);

  const handleEditSaved = useCallback(
    (
      updated: Pick<
        OctopAgent,
        | "agent_id"
        | "name"
        | "description"
        | "default_model"
        | "is_shared"
        | "color"
        | "icon_url"
      >,
    ) => {
      setEditAgent(null);
      setLocalAgents((prev) =>
        prev.map((a) =>
          a.agent_id === updated.agent_id
            ? {
                ...a,
                name: updated.name,
                description: updated.description,
                default_model: updated.default_model,
                is_shared: updated.is_shared,
                color: updated.color,
                icon_url: updated.icon_url,
              }
            : a,
        ),
      );
      void refreshAgents({ silent: true });
    },
    [refreshAgents],
  );

  // ── Create-from-expert Drawer / Market create success ──────────
  const [createSource, setCreateSource] =
    useState<CreateFromTemplateSource | null>(null);

  const handleCreated = useCallback(
    (agentId: string, _agentName?: string) => {
      setCreateSource(null);
      void refreshAgents({ silent: true });
      setActiveTab("my");
      setNewAgentId(agentId);
      setTimeout(() => setNewAgentId(null), 1000);
    },
    [refreshAgents],
  );

  const [defaultCreating, setDefaultCreating] = useState(false);

  const openDefaultCreate = useCallback(async () => {
    setDefaultCreating(true);
    try {
      const expert = await request<ExpertSummary>("/experts/default");
      setCreateSource({ kind: "builtin", expert });
    } catch (err: unknown) {
      message.error(apiErrorMessage(err, t("experts.createFailed"), t));
    } finally {
      setDefaultCreating(false);
    }
  }, [t]);

  // Chat nav deep links: ?tab= and ?create=expert|team. Drop them after apply.
  useEffect(() => {
    const tab = searchParams.get("tab");
    const create = searchParams.get("create");
    if (!tab && !create) return;
    const nextTab = tabFromQuery(tab);
    if (create === "team") setActiveTab("teams");
    else if (create === "expert") setActiveTab("my");
    else if (nextTab) setActiveTab(nextTab);
    if (create === "team") setTeamDrawer({ mode: "create" });
    if (create === "expert") void openDefaultCreate();
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [openDefaultCreate, searchParams, setSearchParams]);

  const openExpertMarket = useCallback(() => {
    setActiveTab("market");
  }, []);

  const openTeamMarket = useCallback(() => {
    setActiveTab("team-market");
  }, []);

  // ── "Installed" badge lookup (template_name column; legacy config.expert_id) ──
  const agentExpertIds = useMemo(
    () => new Set(ownedAgents.map(templateId).filter(Boolean)),
    [ownedAgents],
  );

  const refreshButton = useMemo(
    () => (
      <Tooltip title={t("common.refresh")}>
        <button
          className={styles.toolbarIconBtn}
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          type="button"
        >
          <RefreshCw
            size={14}
            className={refreshing ? styles.spinning : undefined}
          />
        </button>
      </Tooltip>
    ),
    [handleRefresh, refreshing, t],
  );

  const toolbarSearch = useMemo(
    () => (
      <Input
        className={styles.toolbarSearch}
        prefix={<Search size={14} />}
        allowClear
        value={searchQuery}
        placeholder={t(
          activeTab === "teams"
            ? "experts.teams.search"
            : "experts.searchPlaceholder",
        )}
        onChange={(event) => setSearchQuery(event.target.value)}
      />
    ),
    [activeTab, searchQuery, t],
  );

  // ── Render helpers ─────────────────────────────────────────────

  const myExpertsContent = useMemo(() => {
    if (expertAgents.length === 0) {
      return (
        <div
          className={cx(
            styles.emptyLayout,
            isMobile && styles.emptyLayoutMobile,
          )}
        >
          <StreamSetupGuide
            className={styles.emptyGuide}
            wide
            plain
            icon={<OctopEmptyMascot />}
            title={t("experts.emptyGuideTitle")}
            description={t("experts.emptyGuideDesc")}
            steps={[
              {
                label: t("experts.emptyGuideStepWhat"),
                detail: t("experts.emptyGuideStepWhatDetail"),
              },
              {
                label: t("experts.emptyGuideStepHow"),
                detail: t("experts.emptyGuideStepHowDetail"),
              },
              {
                label: t("experts.emptyGuideStepTemplate"),
                detail: t("experts.emptyGuideStepTemplateDetail"),
              },
            ]}
            primaryAction={{
              label: t("experts.newExpert"),
              onClick: () => void openDefaultCreate(),
              icon: <Plus size={14} />,
              loading: defaultCreating,
              disabled: defaultCreating,
            }}
            secondaryAction={{
              label: t("experts.goToMarket"),
              onClick: openExpertMarket,
              icon: <Store size={14} />,
              type: "default",
            }}
            extraAction={
              canAddCloudExpert
                ? {
                    label: t("experts.addCloudExpert"),
                    onClick: openCloudCollab,
                    icon: <Cloudy size={14} />,
                    type: "default",
                    title: t("experts.addCloudExpertHint"),
                  }
                : undefined
            }
            moreActions={[
              {
                label: (
                  <span className={styles.titleWithBeta}>
                    {t("experts.managed.createTitle")}
                    <BetaBadge />
                  </span>
                ),
                onClick: () => setManagedOpen(true),
                icon: <Cable size={14} />,
                type: "default",
              },
            ]}
          />
        </div>
      );
    }

    return (
      <>
        <div className={styles.gridToolbar}>
          <div className={styles.gridToolbarLeft}>
            <span className={styles.gridCount}>
              {t("experts.totalAgents", { count: visibleExpertAgents.length })}
            </span>
            {locationFilterControl}
          </div>
          <div className={styles.gridToolbarRight}>
            {toolbarSearch}
            <Segmented
              size="small"
              value={viewMode}
              onChange={onViewChange}
              options={[
                {
                  value: "card",
                  label: (
                    <span className={styles.viewModeLabel}>
                      <LayoutGrid size={14} />
                      {t("experts.viewCard", "卡片")}
                    </span>
                  ),
                },
                {
                  value: "table",
                  label: (
                    <span className={styles.viewModeLabel}>
                      <List size={14} />
                      {t("experts.viewTable", "表格")}
                    </span>
                  ),
                },
              ]}
            />
            {refreshButton}
            {canAddCloudExpert ? (
              <Tooltip title={t("experts.addCloudExpertHint")}>
                <button
                  className={styles.toolbarBtn}
                  type="button"
                  onClick={openCloudCollab}
                >
                  <Cloudy size={14} />
                  {t("experts.addCloudExpert")}
                </button>
              </Tooltip>
            ) : null}
            <button
              className={styles.toolbarBtn}
              type="button"
              onClick={() => setManagedOpen(true)}
            >
              <Cable size={14} />
              <span className={styles.titleWithBeta}>
                {t("experts.managed.createTitle")}
                <BetaBadge />
              </span>
            </button>
            <button
              className={styles.toolbarBtn}
              type="button"
              onClick={openExpertMarket}
            >
              <Store size={14} />
              {t("experts.addFromMarket")}
            </button>
            <button
              className={styles.toolbarBtnPrimary}
              type="button"
              disabled={defaultCreating}
              onClick={() => void openDefaultCreate()}
            >
              <Plus size={14} />
              {t("experts.newExpert")}
            </button>
          </div>
        </div>
        {visibleExpertAgents.length === 0 ? (
          <div className={styles.searchEmpty}>
            {searchNeedle || locationFilter !== "all"
              ? t("experts.filterEmpty")
              : t("experts.searchEmpty")}
          </div>
        ) : showCardView ? (
          <div className={styles.cardGrid}>
            {visibleExpertAgents.map((agent) => (
              <div
                key={agent.agent_id}
                className={
                  newAgentId === agent.agent_id
                    ? styles.agentCardNew
                    : undefined
                }
              >
                <AgentCard
                  agent={agent}
                  iconName={agent.icon_name}
                  iconUrl={agent.icon_url}
                  accentColor={agent.color}
                  template={templatesById.get(templateId(agent))}
                  publishedExpert={publishedByAgentId[agent.agent_id] ?? null}
                  onPublishedChange={() => {
                    void refreshPublishedExperts();
                  }}
                  onEdit={(id) =>
                    setEditAgent(
                      localAgents.find((a) => a.agent_id === id) ?? null,
                    )
                  }
                  onDeleted={handleDeleted}
                  onStateChange={handleStateChange}
                />
              </div>
            ))}
          </div>
        ) : (
          <AgentExpertsTable
            agents={visibleExpertAgents}
            publishedByAgentId={publishedByAgentId}
            onPublishedChange={() => {
              void refreshPublishedExperts();
            }}
            onEdit={(id) =>
              setEditAgent(
                visibleExpertAgents.find((a) => a.agent_id === id) ?? null,
              )
            }
            onDeleted={handleDeleted}
            onStateChange={handleStateChange}
          />
        )}
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canAddCloudExpert,
    defaultCreating,
    expertAgents,
    isMobile,
    locationFilter,
    locationFilterControl,
    newAgentId,
    openCloudCollab,
    openDefaultCreate,
    openExpertMarket,
    publishedByAgentId,
    refreshButton,
    refreshPublishedExperts,
    searchNeedle,
    showCardView,
    t,
    toolbarSearch,
    templatesById,
    visibleExpertAgents,
  ]);

  const teamsContent = useMemo(() => {
    if (teamAgents.length === 0) {
      return (
        <div
          className={cx(
            styles.emptyLayout,
            isMobile && styles.emptyLayoutMobile,
          )}
        >
          <StreamSetupGuide
            className={styles.emptyGuide}
            wide
            plain
            icon={<OctopEmptyMascot />}
            title={t("experts.teams.emptyGuideTitle")}
            description={t("experts.teams.emptyGuideDesc")}
            steps={[
              {
                label: t("experts.teams.emptyGuideStepWhat"),
                detail: t("experts.teams.emptyGuideStepWhatDetail"),
              },
              {
                label: t("experts.teams.emptyGuideStepHow"),
                detail: t("experts.teams.emptyGuideStepHowDetail"),
              },
              {
                label: t("experts.teams.emptyGuideStepChat"),
                detail: t("experts.teams.emptyGuideStepChatDetail"),
              },
            ]}
            primaryAction={{
              label: t("experts.teams.goToMarket"),
              onClick: openTeamMarket,
              icon: <Store size={14} />,
            }}
            secondaryAction={{
              label: t("experts.teams.customTeam"),
              onClick: () => setTeamDrawer({ mode: "create" }),
              icon: <Plus size={14} />,
              type: "default",
              disabled: localTeamMembers.length < 2,
              title:
                localTeamMembers.length < 2
                  ? t("experts.teams.membersMin")
                  : undefined,
            }}
          />
        </div>
      );
    }

    return (
      <>
        <div className={styles.gridToolbar}>
          <div className={styles.gridToolbarLeft}>
            <span className={styles.gridCount}>
              {t("experts.teams.total", { count: visibleTeamAgents.length })}
            </span>
            {locationFilterControl}
          </div>
          <div className={styles.gridToolbarRight}>
            {toolbarSearch}
            {refreshButton}
            <button
              className={styles.toolbarBtn}
              type="button"
              onClick={openTeamMarket}
            >
              <Store size={14} />
              {t("experts.teams.goToMarket")}
            </button>
            <button
              className={styles.toolbarBtnPrimary}
              type="button"
              disabled={localTeamMembers.length < 2}
              title={
                localTeamMembers.length < 2
                  ? t("experts.teams.membersMin")
                  : undefined
              }
              onClick={() => setTeamDrawer({ mode: "create" })}
            >
              <Plus size={14} />
              {t("experts.teams.customTeam")}
            </button>
          </div>
        </div>
        {visibleTeamAgents.length === 0 ? (
          <div className={styles.searchEmpty}>
            {searchNeedle || locationFilter !== "all"
              ? t("experts.filterEmpty")
              : t("experts.searchEmpty")}
          </div>
        ) : (
          <div className={styles.cardGrid}>
            {visibleTeamAgents.map((agent) => (
              <div key={agent.agent_id}>
                <TeamCard
                  agent={agent}
                  experts={pickableExperts}
                  onEdit={(id) => {
                    const row = teamAgents.find((item) => item.agent_id === id);
                    if (row?.bridge) {
                      message.info(t("chat.remoteExpert.manageToast"));
                      return;
                    }
                    if (row) setTeamDrawer({ mode: "edit", team: row });
                  }}
                  onDeleted={handleDeleted}
                  onStateChange={handleStateChange}
                />
              </div>
            ))}
          </div>
        )}
      </>
    );
  }, [
    handleDeleted,
    handleStateChange,
    isMobile,
    localTeamMembers,
    locationFilter,
    locationFilterControl,
    openTeamMarket,
    pickableExperts,
    refreshButton,
    searchNeedle,
    t,
    teamAgents,
    toolbarSearch,
    visibleTeamAgents,
  ]);

  const teamMarketContent = useMemo(
    () => (
      <div className={styles.marketContainer}>
        <div className={cx(styles.gridToolbar, styles.marketSourceRow)}>
          <div className={styles.gridToolbarLeft}>
            <span className={styles.marketBlockTitle}>
              {t("experts.teams.presetTitle")} ({presetKeys.length})
            </span>
          </div>
          <div
            className={cx(styles.gridToolbarRight, styles.marketToolbarRight)}
          >
            <Input
              className={styles.marketSearch}
              prefix={<Search size={14} />}
              allowClear
              value={teamMarketQuery}
              placeholder={t("experts.teams.search")}
              onChange={(event) => setTeamMarketQuery(event.target.value)}
            />
            <Tooltip title={t("common.refresh")}>
              <button
                className={styles.toolbarIconBtn}
                disabled={catalog.loading}
                onClick={() => void catalog.reload()}
                type="button"
              >
                <RefreshCw
                  size={14}
                  className={catalog.loading ? styles.spinning : undefined}
                />
              </button>
            </Tooltip>
          </div>
        </div>
        <TeamPresets
          catalog={catalog}
          lang={lang}
          hasTeams={false}
          query={teamMarketNeedle}
          standalone
        />
      </div>
    ),
    [catalog, lang, t, teamMarketNeedle, teamMarketQuery],
  );

  const marketContent = useMemo(
    () => (
      <ExpertMarketTab
        catalog={catalog}
        lang={lang}
        installedExpertIds={agentExpertIds}
        publishedExperts={publishedExperts}
        publishedLoading={publishedExpertLoading}
        onInstallPublished={(expert) =>
          setCreateSource({ kind: "published", expert })
        }
        onPublishedChanged={() => {
          void refreshPublishedExperts();
        }}
        onRequestCreate={(expert) => {
          if (expert.bundled) {
            setCreateSource({
              kind: "builtin",
              expert: {
                ...expert,
                quick_prompts: normalizeQuickPrompts(expert.quick_prompts),
              },
            });
          } else setCreateSource({ kind: "market", expert });
        }}
      />
    ),
    [
      agentExpertIds,
      catalog,
      lang,
      publishedExpertLoading,
      publishedExperts,
      refreshPublishedExperts,
    ],
  );

  return (
    <PageShell.FillTabs
      title={t("pageShell.experts.title")}
      subtitle={t("pageShell.experts.subtitle")}
    >
      {enterpriseShell ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minHeight: 0,
          }}
        >
          <div className="ent-hub-subbar">
            <div
              className={cx("ent-hub-pills", styles.expertTabs)}
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "market"}
                className={cx(
                  "ent-hub-pill",
                  activeTab === "market" && "ent-hub-pill-active",
                )}
                onClick={() => setActiveTab("market")}
              >
                <span>{t("experts.expertMarket", "发现专家")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "team-market"}
                className={cx(
                  "ent-hub-pill",
                  activeTab === "team-market" && "ent-hub-pill-active",
                )}
                onClick={() => setActiveTab("team-market")}
              >
                <span>{t("experts.teamMarket", "发现团队")}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "my"}
                className={cx(
                  "ent-hub-pill",
                  activeTab === "my" && "ent-hub-pill-active",
                )}
                onClick={() => setActiveTab("my")}
              >
                <span>
                  {t("experts.myExperts", "我的专家")} ({expertAgents.length})
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "teams"}
                className={cx(
                  "ent-hub-pill",
                  activeTab === "teams" && "ent-hub-pill-active",
                )}
                onClick={() => setActiveTab("teams")}
              >
                <span>
                  {t("experts.myTeams", "我的团队")} ({teamAgents.length})
                </span>
              </button>
            </div>
            {activeTab === "market" && (
              <div className="ent-hub-subbar-actions">
                <button
                  type="button"
                  className={styles.toolbarBtnPrimary}
                  disabled={defaultCreating}
                  onClick={() => void openDefaultCreate()}
                >
                  <Plus size={14} />
                  {t("experts.newExpert", "新建专家")}
                </button>
              </div>
            )}
            {activeTab === "team-market" && (
              <div className="ent-hub-subbar-actions">
                <button
                  type="button"
                  className={styles.toolbarBtnPrimary}
                  disabled={localTeamMembers.length < 2}
                  title={
                    localTeamMembers.length < 2
                      ? t("experts.teams.membersMin")
                      : undefined
                  }
                  onClick={() => setTeamDrawer({ mode: "create" })}
                >
                  <Plus size={14} />
                  {t("experts.teams.customTeam")}
                </button>
              </div>
            )}
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
            {activeTab === "my"
              ? myExpertsContent
              : activeTab === "teams"
              ? teamsContent
              : activeTab === "team-market"
              ? teamMarketContent
              : marketContent}
          </div>
        </div>
      ) : (
        <Tabs
          className={styles.shellTabs}
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as TabKey)}
          items={[
            {
              key: "my",
              label: <TabLabel>{t("experts.myExperts")}</TabLabel>,
              children: myExpertsContent,
            },
            {
              key: "teams",
              label: <TabLabel>{t("experts.myTeams")}</TabLabel>,
              children: teamsContent,
            },
            {
              key: "market",
              label: <TabLabel>{t("experts.expertMarket")}</TabLabel>,
              children: marketContent,
            },
            {
              key: "team-market",
              label: <TabLabel>{t("experts.teamMarket")}</TabLabel>,
              children: teamMarketContent,
            },
          ]}
        />
      )}

      <EditAgentDrawer
        open={!!editAgent}
        agent={editAgent}
        onClose={() => setEditAgent(null)}
        onSaved={handleEditSaved}
      />

      <CreateFromExpertDrawer
        open={!!createSource}
        source={createSource}
        lang={lang}
        onClose={() => setCreateSource(null)}
        onCreated={handleCreated}
      />

      <ManagedDrawer
        open={managedOpen}
        onClose={() => setManagedOpen(false)}
        onCreated={(agentId) => {
          setManagedOpen(false);
          setActiveTab("my");
          setNewAgentId(agentId);
          void refreshAgents({ silent: true, force: true });
          setTimeout(() => setNewAgentId(null), 1000);
        }}
      />

      <TeamDrawer
        open={!!teamDrawer}
        mode={teamDrawer?.mode ?? "create"}
        team={teamDrawer?.mode === "edit" ? teamDrawer.team : null}
        experts={localTeamMembers}
        onClose={() => setTeamDrawer(null)}
        onIconUrlChange={(agentId, iconUrl) => {
          setLocalAgents((prev) =>
            prev.map((item) =>
              item.agent_id === agentId ? { ...item, icon_url: iconUrl } : item,
            ),
          );
          void refreshAgents({ silent: true });
        }}
        onSaved={(saved: TeamRecord) => {
          setTeamDrawer(null);
          setActiveTab("teams");
          setLocalAgents((prev) =>
            prev.map((item) =>
              item.agent_id === saved.agent_id
                ? {
                    ...item,
                    name: saved.name,
                    description: saved.description ?? null,
                    default_model: saved.default_model ?? null,
                    color: saved.color ?? item.color,
                    icon_name: saved.icon_name ?? item.icon_name,
                    icon_url: saved.icon_url ?? item.icon_url,
                    welcome_message:
                      saved.welcome_message ?? item.welcome_message,
                    member_ids: saved.member_ids,
                    members: saved.members,
                    is_shared: saved.is_shared,
                    visibility: saved.visibility,
                    group_ids: saved.group_ids,
                  }
                : item,
            ),
          );
          void refreshAgents({ silent: true, force: true });
        }}
      />
    </PageShell.FillTabs>
  );
}
