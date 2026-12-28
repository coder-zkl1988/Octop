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

import { useMemo } from "react";
import { Tabs, Input, Tooltip } from "@octop/ui";
import { Plus, Search, RefreshCw } from "lucide-react";
import cx from "classnames";
import { normalizeQuickPrompts } from "./components/welcomeManifest";
import { TeamPresets } from "./components/TeamPresetGallery";
import { presetKeys } from "./components/presetRoster";
import styles from "./index.module.less";
import PageShell from "@/layouts/PageShell";
import TabLabel from "@/components/TabLabel";
import EditAgentDrawer from "./components/EditAgentDrawer";
import CreateFromExpertDrawer from "./components/CreateFromExpertDrawer";
import ManagedDrawer from "./components/ManagedDrawer";
import TeamDrawer from "./components/TeamDrawer";
import type { TeamRecord } from "@/api/modules/teams";
import ExpertMarketTab from "./components/ExpertMarketTab";
import { TabKey } from "./useExpertsPage";
import { useExpertsPage } from "./useExpertsPage";
import { useExpertsTabBodies } from "./useExpertsTabBodies";

export default function ExpertsPage() {
  const kbPage = useExpertsPage();
  const { myExpertsContent, teamsContent } = useExpertsTabBodies({ kbPage });
  const {
    enterpriseShell,
    catalog,
    expertAgents,
    teamAgents,
    defaultCreating,
    openDefaultCreate,
    teamMarketQuery,
    setTeamMarketQuery,
    teamMarketNeedle,
    activeTab,
    agentExpertIds,
    createSource,
    editAgent,
    handleCreated,
    handleEditSaved,
    lang,
    localTeamMembers,
    managedOpen,
    publishedExpertLoading,
    publishedExperts,
    refreshAgents,
    refreshPublishedExperts,
    setActiveTab,
    setCreateSource,
    setEditAgent,
    setLocalAgents,
    setManagedOpen,
    setNewAgentId,
    setTeamDrawer,
    t,
    teamDrawer,
  } = kbPage;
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
          void refreshAgents({ silent: true, force: true });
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
                    roster_state: saved.roster_state,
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
