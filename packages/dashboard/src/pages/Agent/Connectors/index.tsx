import { isEnterpriseDesktopShell } from "@/utils/enterpriseShell";
import { connectionState } from "./ConnectorLink";
import cards from "@/components/EnterpriseCapabilityHubBar/CapabilityCards.module.less";
import styles from "./index.module.less";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Spin, Input } from "@octop/ui";
import { message } from "@/utils/message";
import { Plug, Plus, RefreshCw, Search, Blocks, Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import PageShell from "@/layouts/PageShell";
import PillScroller from "@/components/PillScroller";
import TabBar, { type TabBarItem } from "@/components/TabLabel/TabBar";
import StreamSetupGuide from "@/components/StreamSetupGuide/StreamSetupGuide";
import { OctopEmptyMascot } from "@/components/EmptyState/OctopEmptyMascot";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { CONNECTOR_TAB_PERMISSIONS, userCan } from "@/utils/permissions";
import {
  connectorsApi,
  type ConnectorCatalogEntry,
  type ConnectorInstance,
} from "@/api/modules/connectors";
import { OctopCardGrid } from "@/components/OctopCard";
import { ConnectorCard } from "./ConnectorCard";
import { ConnectorInstanceCard } from "./ConnectorInstanceCard";
import { CustomMcpDrawer } from "./CustomMcpDrawer";
import {
  CONNECTOR_CATEGORY_ALL,
  connectorCategoryOptions,
  matchesConnectorCategory,
} from "./connectorCategories";
import { notifyConnectorsChanged } from "./customMcpUtils";
import { useConnectorInstances } from "./useConnectors";
import { ResourceAudienceFilter } from "@/components/ResourceAudienceFilter";
import {
  matchesResourceAudience,
  type ResourceAudience,
} from "@/utils/resourceAudience";
import { LOADING_STATE_CLASS } from "./connectorStyles";
import {
  FILTER_EMPTY_CLASS,
  LIST_TOOLBAR_CLASS,
  LIST_TOOLBAR_META_CLASS,
  TYPE_GRID_CLASS,
} from "./connectorConfigModel";
import { ConnectorConfigDrawer } from "./ConnectorConfigDrawer";

type ConnectorTab = "enabled" | "builtin";

const CONNECTOR_TABS: TabBarItem<ConnectorTab>[] = [
  { key: "enabled", labelKey: "connectors.tabEnabled" },
  { key: "builtin", labelKey: "connectors.tabBuiltin" },
];

export default function ConnectorsPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const enterpriseShell = isEnterpriseDesktopShell();
  const [activeTab, setActiveTab] = useState<ConnectorTab>(() =>
    enterpriseShell ? "builtin" : "enabled",
  );
  const [catalogQuery, setCatalogQuery] = useState("");
  const query = catalogQuery.trim().toLowerCase();
  const [activeCategory, setActiveCategory] = useState(CONNECTOR_CATEGORY_ALL);
  const [drawerEntry, setDrawerEntry] = useState<ConnectorCatalogEntry | null>(
    null,
  );
  const [drawerInstance, setDrawerInstance] =
    useState<ConnectorInstance | null>(null);
  const [customDrawer, setCustomDrawer] = useState<{
    open: boolean;
    serverName: string | null;
    avatarUrl: string | null;
  }>({ open: false, serverName: null, avatarUrl: null });
  const { catalog, instances, loading, refresh } = useConnectorInstances();
  const user = useCurrentUser();
  const canAddCustom = userCan(user, "connector_custom");
  const visibleConnectorTabs = useMemo(
    () =>
      CONNECTOR_TABS.filter((tab) =>
        userCan(user, CONNECTOR_TAB_PERMISSIONS[tab.key]),
      ),
    [user],
  );
  const resolvedConnectorTab = visibleConnectorTabs.some(
    (tab) => tab.key === activeTab,
  )
    ? activeTab
    : (visibleConnectorTabs[0]?.key ?? "enabled");
  const [audience, setAudience] = useState<ResourceAudience>("all");
  const visibleInstances = useMemo(
    () =>
      instances.filter((instance) =>
        matchesResourceAudience(audience, {
          owned: user != null && instance.owner_user_id === user.id,
          shared: instance.shared,
        }),
      ),
    [audience, instances, user],
  );

  const categoryOptions = useMemo(
    () =>
      connectorCategoryOptions(
        catalog.map((entry) => entry.category),
        (category) => t(`connectors.category.${category}`, category),
        t("connectors.categoryAll"),
      ),
    [catalog, t],
  );
  const showCategoryPills = categoryOptions.length > 1;

  useEffect(() => {
    if (
      activeCategory &&
      !categoryOptions.some((option) => option.value === activeCategory)
    ) {
      setActiveCategory(CONNECTOR_CATEGORY_ALL);
    }
  }, [activeCategory, categoryOptions]);

  const catalogByKind = useMemo(() => {
    const byKind = new Map<string, ConnectorCatalogEntry>();
    for (const entry of catalog) byKind.set(entry.kind, entry);
    return byKind;
  }, [catalog]);

  const visibleCatalog = useMemo(
    () =>
      catalog.filter(
        (entry) =>
          matchesConnectorCategory(entry.category, activeCategory) &&
          (!query ||
            [
              entry.name,
              entry.kind,
              entry.description,
              t("connectors.category." + entry.category, entry.category),
            ].some((text) => text.toLowerCase().includes(query))),
      ),
    [activeCategory, catalog, query, t],
  );
  const categoryInstances = useMemo(
    () =>
      visibleInstances.filter((instance) =>
        matchesConnectorCategory(
          catalogByKind.get(instance.kind)?.category,
          activeCategory,
        ),
      ),
    [activeCategory, catalogByKind, visibleInstances],
  );
  const instancesByKind = useMemo(() => {
    const groups = new Map<string, ConnectorInstance[]>();
    for (const instance of instances) {
      const rows = groups.get(instance.kind);
      if (rows) rows.push(instance);
      else groups.set(instance.kind, [instance]);
    }
    return groups;
  }, [instances]);

  // Count services here. Each card separately shows its number of live connections.
  const visibleConfiguredCount = visibleCatalog.filter((entry) =>
    instancesByKind
      .get(entry.kind)
      ?.some((item) =>
        enterpriseShell
          ? entry.phase === "available" && connectionState(item) === "connected"
          : item.has_credentials,
      ),
  ).length;

  const existingDisplayNames = useMemo(() => {
    const names = new Set<string>();
    for (const item of instances) {
      const normalized = item.display_name.trim().toLowerCase();
      if (normalized) names.add(normalized);
    }
    return names;
  }, [instances]);

  const categoryPills = showCategoryPills ? (
    <PillScroller
      className="mb-2.5"
      options={categoryOptions}
      active={activeCategory}
      onSelect={setActiveCategory}
      prevLabel={t("experts.marketScenePrev")}
      nextLabel={t("experts.marketSceneNext")}
    />
  ) : null;

  useEffect(() => {
    const oauthState = searchParams.get("oauth_state");
    if (!oauthState) return;
    void (async () => {
      try {
        const pending = await connectorsApi.oauthPending(oauthState);
        const kind = String(pending.kind || "");
        const entry = catalog.find((c) => c.kind === kind);
        const tokens = pending.tokens ?? {};
        if (!entry || !tokens.access_token) {
          message.error(t("connectors.oauthFailed", "获取授权结果失败"));
          return;
        }
        const credentials: Record<string, unknown> = {
          access_token: tokens.access_token,
        };
        if (tokens.refresh_token)
          credentials.refresh_token = tokens.refresh_token;
        if (tokens.expires_at) credentials.expires_at = tokens.expires_at;
        if (tokens.oauth_client_id)
          credentials.oauth_client_id = tokens.oauth_client_id;
        if (tokens.oauth_client_secret)
          credentials.oauth_client_secret = tokens.oauth_client_secret;
        if (tokens.openid) credentials.openid = tokens.openid;

        await connectorsApi.createInstance({
          kind: entry.kind,
          display_name: entry.name,
          description: entry.description,
          credentials,
          default_open: false,
        });
        await refresh();
        notifyConnectorsChanged();
        message.success(t("connectors.createSuccess", "连接器已创建"));
      } catch {
        message.error(t("connectors.oauthFailed", "获取授权结果失败"));
      }
      searchParams.delete("oauth_state");
      setSearchParams(searchParams, { replace: true });
    })();
  }, [searchParams, setSearchParams, catalog, refresh, t]);

  const handleConfigure = useCallback(
    (entry: ConnectorCatalogEntry, instance: ConnectorInstance | null) => {
      setDrawerEntry(entry);
      setDrawerInstance(instance);
    },
    [],
  );

  const handleSaved = useCallback(async () => {
    await refresh();
    notifyConnectorsChanged();
  }, [refresh]);

  const handleCloseDrawer = useCallback(() => {
    setDrawerEntry(null);
    setDrawerInstance(null);
  }, []);

  return (
    <PageShell.Tabbed
      title={t("pageShell.connectors.title")}
      subtitle={t("pageShell.connectors.subtitle")}
      tabBar={
        enterpriseShell ? (
          <div
            className={["ent-hub-subbar", cards.nav].join(" ")}
            style={{ marginBottom: 4 }}
          >
            <div className="ent-hub-pills" role="tablist">
              {visibleConnectorTabs
                .slice()
                .reverse()
                .map((tab) => {
                  const active = resolvedConnectorTab === tab.key;
                  const count =
                    tab.key === "enabled" ? instances.length : catalog.length;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={
                        active
                          ? "ent-hub-pill ent-hub-pill-active"
                          : "ent-hub-pill"
                      }
                      onClick={() => setActiveTab(tab.key)}
                    >
                      {tab.key === "builtin" ? (
                        <Blocks size={14} />
                      ) : (
                        <Link2 size={14} />
                      )}
                      <span>
                        {t(tab.labelKey)} ({count})
                      </span>
                    </button>
                  );
                })}
            </div>
            <div className="ent-hub-subbar-actions">
              {canAddCustom ? (
                <Button
                  type="primary"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    setCustomDrawer({
                      open: true,
                      serverName: null,
                      avatarUrl: null,
                    })
                  }
                >
                  {t("connectors.addCustom", "添加自定义连接器")}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <TabBar
            plain
            tabs={visibleConnectorTabs}
            activeKey={resolvedConnectorTab}
            onChange={setActiveTab}
          />
        )
      }
    >
      {resolvedConnectorTab === "enabled" ? (
        loading ? (
          <div className={LOADING_STATE_CLASS}>
            <Spin />
          </div>
        ) : (
          <>
            {instances.length === 0 ? (
              <div className="flex h-full min-h-0 flex-col overflow-auto">
                <StreamSetupGuide
                  className="flex-1"
                  wide
                  plain
                  icon={<OctopEmptyMascot />}
                  title={t("connectors.emptyGuideTitle")}
                  description={t("connectors.emptyGuideDesc")}
                  steps={[
                    {
                      label: t("connectors.emptyGuideStepWhat"),
                      detail: t("connectors.emptyGuideStepWhatDetail"),
                    },
                    {
                      label: t("connectors.emptyGuideStepHow"),
                      detail: t("connectors.emptyGuideStepHowDetail"),
                    },
                    {
                      label: t("connectors.emptyGuideStepShare"),
                      detail: t("connectors.emptyGuideStepShareDetail"),
                    },
                  ]}
                  primaryAction={{
                    label: t("connectors.emptyGuideBrowseBuiltin"),
                    onClick: () => setActiveTab("builtin"),
                    icon: <Plug size={14} />,
                  }}
                  secondaryAction={
                    canAddCustom
                      ? {
                          label: t("connectors.addCustom", "添加自定义连接器"),
                          onClick: () =>
                            setCustomDrawer({
                              open: true,
                              serverName: null,
                              avatarUrl: null,
                            }),
                          icon: <Plus size={14} />,
                          type: "default",
                        }
                      : undefined
                  }
                />
              </div>
            ) : (
              <>
                <div className={LIST_TOOLBAR_CLASS}>
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span className={LIST_TOOLBAR_META_CLASS}>
                      {t("connectors.enabledSummary", {
                        count: categoryInstances.length,
                        defaultValue: "已启用 {{count}} 个连接器实例",
                      })}
                    </span>
                    <ResourceAudienceFilter
                      value={audience}
                      onChange={(value) =>
                        setAudience(value as ResourceAudience)
                      }
                    />
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    {canAddCustom && !enterpriseShell ? (
                      <Button
                        type="primary"
                        icon={<Plus size={14} />}
                        onClick={() =>
                          setCustomDrawer({
                            open: true,
                            serverName: null,
                            avatarUrl: null,
                          })
                        }
                      >
                        {t("connectors.addCustom", "添加自定义连接器")}
                      </Button>
                    ) : null}
                    <Button
                      icon={<RefreshCw size={14} />}
                      loading={loading}
                      onClick={() => void refresh()}
                    >
                      {t("common.refresh")}
                    </Button>
                  </div>
                </div>
                {categoryPills}
                {visibleInstances.length === 0 ? (
                  <div className={FILTER_EMPTY_CLASS}>
                    {t("resourceAudience.empty")}
                  </div>
                ) : categoryInstances.length === 0 ? (
                  <div className={FILTER_EMPTY_CLASS}>
                    {t("connectors.categoryEmpty")}
                  </div>
                ) : (
                  <OctopCardGrid
                    className={enterpriseShell ? cards.grid : TYPE_GRID_CLASS}
                  >
                    {categoryInstances.map((instance) => (
                      <ConnectorInstanceCard
                        key={instance.instance_id}
                        instance={instance}
                        catalogEntry={catalog.find(
                          (entry) => entry.kind === instance.kind,
                        )}
                        onEdit={(item) => {
                          if (item.kind === "custom-mcp") {
                            setCustomDrawer({
                              open: true,
                              serverName: item.mcp_server_name,
                              avatarUrl: item.avatar_url ?? null,
                            });
                            return;
                          }
                          const entry = catalog.find(
                            (row) => row.kind === item.kind,
                          );
                          if (entry) handleConfigure(entry, item);
                        }}
                        onChanged={handleSaved}
                      />
                    ))}
                  </OctopCardGrid>
                )}
              </>
            )}
          </>
        )
      ) : (
        <>
          <div className={LIST_TOOLBAR_CLASS}>
            <span className={LIST_TOOLBAR_META_CLASS}>
              {t("connectors.listSummary", {
                total: visibleCatalog.length,
                configured: visibleConfiguredCount,
                defaultValue:
                  "当前支持 {{total}} 个连接器，已配置 {{configured}} 个",
              })}
            </span>
            <div className={styles.listToolbarActions}>
              {enterpriseShell && (
                <Input
                  className={styles.catalogSearch}
                  prefix={<Search size={15} aria-hidden />}
                  placeholder={t("connectors.chatPickerSearch")}
                  aria-label={t("connectors.chatPickerSearch")}
                  allowClear
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                />
              )}
              <Button
                icon={<RefreshCw size={14} />}
                loading={loading}
                onClick={() => void refresh()}
              >
                {t("common.refresh")}
              </Button>
            </div>
          </div>
          {categoryPills}
          {loading && catalog.length === 0 ? (
            <div className={LOADING_STATE_CLASS}>
              <Spin />
            </div>
          ) : (query || activeCategory) && visibleCatalog.length === 0 ? (
            <div className={FILTER_EMPTY_CLASS} role="status">
              {t(
                query ? "connectors.card.noMatch" : "connectors.categoryEmpty",
              )}
            </div>
          ) : (
            <OctopCardGrid
              className={enterpriseShell ? cards.grid : TYPE_GRID_CLASS}
            >
              {visibleCatalog.map((entry) => (
                <ConnectorCard
                  key={entry.kind}
                  entry={entry}
                  instances={instancesByKind.get(entry.kind)}
                  onConfigure={handleConfigure}
                />
              ))}
            </OctopCardGrid>
          )}
        </>
      )}

      <ConnectorConfigDrawer
        open={drawerEntry !== null}
        entry={drawerEntry}
        instance={drawerInstance}
        existingDisplayNames={existingDisplayNames}
        onClose={handleCloseDrawer}
        onSaved={(created) => {
          if (created) setDrawerInstance(created);
          void handleSaved();
        }}
      />
      <CustomMcpDrawer
        open={customDrawer.open}
        serverName={customDrawer.serverName}
        avatarUrl={customDrawer.avatarUrl}
        onClose={() =>
          setCustomDrawer({
            open: false,
            serverName: null,
            avatarUrl: null,
          })
        }
        onSaved={handleSaved}
      />
    </PageShell.Tabbed>
  );
}
