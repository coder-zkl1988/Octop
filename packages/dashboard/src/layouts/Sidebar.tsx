import { lazy, Suspense, useEffect } from "react";
import LiveControlButton from "../components/LiveControl/LiveControlButton";
import AvatarDropdown from "../components/AvatarDropdown";
import AppVersionBadge from "../components/AppVersionBadge";
import CurrentVersionBadge from "../components/CurrentVersionBadge";
import { Tooltip } from "antd";
import {
  Cloud,
  ListFilter,
  PanelLeft,
  Search,
  Settings,
  X,
} from "lucide-react";
import { prefetchRoute } from "../routes/prefetch";
import { CHAT_HISTORY_RAIL_ID } from "./chatHistoryRail";
import SidebarCollapsedIconNav from "./SidebarCollapsedIconNav";
import SidebarMinimalPaneToggle from "./SidebarMinimalPaneToggle";
import {
  COLLAPSED_WIDTH,
  ENTERPRISE_EXPANDED_WIDTH,
  EXPANDED_WIDTH,
  navSectionLabel,
} from "./sidebarNav";
import {
  ENTERPRISE_APPS_DEVICES_HUB_KEYS,
  ENTERPRISE_CAPABILITY_HUB_KEYS,
  SIDEBAR_FILTER_TOGGLE_EVENT,
  SIDEBAR_SEARCH_TOGGLE_EVENT,
} from "../utils/enterpriseShell";
import SidebarNavCustomizer from "./SidebarNavCustomizer";
import {
  SidebarEnterpriseStatus,
  SidebarSyncButton,
  SidebarTenantChip,
} from "./SidebarEnterprise";
import styles from "./Sidebar.module.less";
import { useSidebar, type SidebarProps } from "./useSidebar";
import { NavList } from "./SidebarNavList";

const MinimalRecordsHost = lazy(() => import("./MinimalRecordsHost"));
export default function Sidebar(props: SidebarProps) {
  const {
    collapsed,
    navSections,
    selectedKey,
    toggleGroup,
    isGroupCollapsed,
    isMobile,
    showChatRailToggle,
    chatRailOpen,
    role,
    hasUpdate,
    t,
    onToggle,
    onNavFold,
    navWidth,
    resizing,
    railRef,
    location,
    openSettings,
    enterpriseShell,
    branding,
    user,
    setUser,
    minimalPane,
    setMinimalPane,
    isMinimal,
    onChatPath,
    enterpriseNavItems,
    catalog,
    savedLayout,
    setSavedLayout,
    customizerOpen,
    setCustomizerOpen,
    isRailCollapsed,
    reserveTrafficLightBand,
    wordmarkSrc,
    markSrc,
    selectMinimalPane,
    handleNavigate,
    handleEnterpriseNavClick,
    isEnterpriseItemActive,
    handleToggleChatRail,
  } = useSidebar(props);
  const centerDrawerLogo = isMobile && !branding.show_version;
  const brandInner = (
    <>
      <img
        src={isRailCollapsed ? markSrc : wordmarkSrc}
        alt={branding.page_title || "Tabby"}
        style={{
          height: isRailCollapsed
            ? 32
            : isMobile
              ? 44
              : enterpriseShell
                ? "clamp(46px, 3.6vw, 56px)"
                : branding.show_version
                  ? 36
                  : 40,
          width: isRailCollapsed ? 32 : "auto",
          maxWidth: isRailCollapsed
            ? 32
            : centerDrawerLogo
              ? "calc(100% - 80px)"
              : isMobile
                ? 190
                : branding.show_version
                  ? "min(170px, 65%)"
                  : 170,
          objectFit: "contain",
          display: "block",
          flexShrink: 0,
          borderRadius: isRailCollapsed ? 8 : undefined,
        }}
      />
      {!isRailCollapsed && !isMobile && branding.show_version && (
        <div className={styles.brandMeta}>
          <CurrentVersionBadge />
        </div>
      )}
      {!isRailCollapsed && !isMobile && <AppVersionBadge />}
    </>
  );

  const userFooter = (
    <div
      className={styles.sidebarUser}
      style={{
        flexShrink: 0,
        padding: isRailCollapsed ? "10px 0" : "4px 12px 12px",
        display: "flex",
        justifyContent: isRailCollapsed ? "center" : "stretch",
        flexDirection: isRailCollapsed ? "column" : "row",
        alignItems: "center",
      }}
    >
      <LiveControlButton
        className={isRailCollapsed ? undefined : "order-last"}
        onOpen={isMobile && !collapsed ? onToggle : undefined}
      />
      <AvatarDropdown
        user={user}
        onUserChange={setUser}
        placement="sidebar"
        variant="enterprise"
        compact={isRailCollapsed}
        onBeforeOpenSettings={isMobile && !collapsed ? onToggle : undefined}
        onCustomizeNav={() => setCustomizerOpen(true)}
      />
    </div>
  );

  const customizer = (
    <SidebarNavCustomizer
      open={customizerOpen}
      catalog={catalog}
      layout={savedLayout}
      onClose={() => setCustomizerOpen(false)}
      onSaved={setSavedLayout}
    />
  );

  const primaryItems = navSections.find((section) => !section.id)?.items ?? [];
  const namedSections = navSections.filter((section) => section.id);
  const firstNamed = namedSections[0];
  const settingsPaneLabel = firstNamed ? navSectionLabel(firstNamed, t) : null;
  const groupedItems = namedSections.flatMap((section) =>
    section.id && isGroupCollapsed(section.id) ? [] : section.items,
  );

  useEffect(() => {
    if (isMinimal && !settingsPaneLabel && minimalPane === "settings") {
      setMinimalPane("records");
    }
  }, [isMinimal, settingsPaneLabel, minimalPane, setMinimalPane]);

  const paneToggle = settingsPaneLabel ? (
    <SidebarMinimalPaneToggle
      settingsLabel={settingsPaneLabel}
      minimalPane={minimalPane}
      collapsed={isRailCollapsed}
      onSelect={selectMinimalPane}
    />
  ) : null;

  const classicNavBody = isRailCollapsed ? (
    <div style={{ padding: "8px 0" }}>
      <SidebarCollapsedIconNav
        items={navSections.flatMap((section) => {
          if (section.id && isGroupCollapsed(section.id)) {
            return [];
          }
          return section.items;
        })}
        selectedKey={selectedKey}
        onNavigate={handleNavigate}
        role={role}
        hasUpdate={hasUpdate}
        t={t}
      />
    </div>
  ) : (
    <NavList
      sections={navSections}
      selectedKey={selectedKey}
      onNavigate={handleNavigate}
      onToggleChatRail={handleToggleChatRail}
      showChatRailToggle={showChatRailToggle}
      chatRailOpen={chatRailOpen}
      isMobile={isMobile}
      isGroupCollapsed={isGroupCollapsed}
      toggleGroup={toggleGroup}
    />
  );

  const minimalNavBody = (
    <div className={styles.minimalNavBody}>
      {isRailCollapsed ? (
        <div style={{ padding: "8px 0", flexShrink: 0 }}>
          <SidebarCollapsedIconNav
            items={primaryItems}
            selectedKey={selectedKey}
            onNavigate={handleNavigate}
            role={role}
            hasUpdate={hasUpdate}
            t={t}
          />
          {paneToggle}
          {minimalPane === "settings" ? (
            <SidebarCollapsedIconNav
              items={groupedItems}
              selectedKey={selectedKey}
              onNavigate={handleNavigate}
              role={role}
              hasUpdate={hasUpdate}
              t={t}
            />
          ) : null}
        </div>
      ) : (
        <>
          <div className={styles.minimalPrimaryBlock}>
            <NavList
              sections={navSections}
              selectedKey={selectedKey}
              onNavigate={handleNavigate}
              onToggleChatRail={handleToggleChatRail}
              showChatRailToggle={false}
              isMobile={isMobile}
              isGroupCollapsed={isGroupCollapsed}
              toggleGroup={toggleGroup}
              sectionFilter="primary"
            />
            {paneToggle}
          </div>
          <div
            className={styles.minimalSettingsPane}
            hidden={minimalPane !== "settings"}
          >
            <NavList
              sections={navSections}
              selectedKey={selectedKey}
              onNavigate={handleNavigate}
              isMobile={isMobile}
              isGroupCollapsed={isGroupCollapsed}
              toggleGroup={toggleGroup}
              sectionFilter="grouped"
              hideHeaderIds={
                firstNamed?.id ? new Set([firstNamed.id]) : undefined
              }
            />
          </div>
        </>
      )}
      {/*
        Chat route: empty mount point — Chat portals live sessions here.
        Other routes: MinimalRecordsHost keeps expert/session nav available.
      */}
      <div
        id={CHAT_HISTORY_RAIL_ID}
        className={styles.minimalRecordsPane}
        hidden={isRailCollapsed || minimalPane !== "records"}
      >
        {!onChatPath ? (
          <Suspense fallback={null}>
            <MinimalRecordsHost />
          </Suspense>
        ) : null}
      </div>
    </div>
  );

  const enterpriseNavBody = (
    <div className={styles.minimalNavBody}>
      {isRailCollapsed ? (
        <div style={{ padding: "4px 0", flexShrink: 0 }}>
          <SidebarCollapsedIconNav
            items={enterpriseNavItems}
            selectedKey={
              ENTERPRISE_CAPABILITY_HUB_KEYS.has(selectedKey)
                ? "capability-hub"
                : ENTERPRISE_APPS_DEVICES_HUB_KEYS.has(selectedKey)
                  ? "apps"
                  : selectedKey === "chat" &&
                      !/^\/chat\/[^/]+\/[^/]+/.test(location.pathname)
                    ? "new-task"
                    : selectedKey
            }
            onNavigate={(path) => {
              const found = enterpriseNavItems.find((i) => i.path === path);
              if (found) handleEnterpriseNavClick(found);
              else handleNavigate(path);
            }}
            role={role}
            hasUpdate={hasUpdate}
            t={t}
          />
        </div>
      ) : (
        <>
          <nav
            className={styles.entPrimaryNav}
            aria-label={t("nav.primary", "主导航")}
          >
            {enterpriseNavItems.map((item) => {
              const active = isEnterpriseItemActive(item);
              return (
                <button
                  key={item.key}
                  type="button"
                  className={
                    active
                      ? `${styles.entNavBtn} ${styles.entNavBtnActive}`
                      : styles.entNavBtn
                  }
                  aria-current={active ? "page" : undefined}
                  onMouseEnter={() => prefetchRoute(item.path)}
                  onClick={() => handleEnterpriseNavClick(item)}
                >
                  {item.icon}
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {t(item.labelKey)}
                  </span>
                </button>
              );
            })}
          </nav>
          <div className={styles.entNavDivider} />
        </>
      )}
      <div
        id={CHAT_HISTORY_RAIL_ID}
        className={styles.minimalRecordsPane}
        hidden={isRailCollapsed}
      >
        {!onChatPath ? <MinimalRecordsHost /> : null}
      </div>
    </div>
  );

  const navScrollBody = enterpriseShell
    ? enterpriseNavBody
    : isMinimal
      ? minimalNavBody
      : classicNavBody;

  const enterpriseUserFooter = (
    <div
      className={`${styles.entFooterBar} ${
        isRailCollapsed ? styles.entFooterBarCollapsed : ""
      }`}
    >
      <div className={styles.entFooterUserSlot}>
        <LiveControlButton
          className={isRailCollapsed ? undefined : "order-last"}
          onOpen={isMobile && !collapsed ? onToggle : undefined}
        />
        <AvatarDropdown
          user={user}
          onUserChange={setUser}
          placement="sidebar"
          variant="enterprise"
          compact={isRailCollapsed}
          onBeforeOpenSettings={isMobile && !collapsed ? onToggle : undefined}
        />
      </div>
      {!isRailCollapsed ? (
        <div className={styles.entFooterActions}>
          <SidebarSyncButton onNavigate={handleNavigate} />
          <Tooltip
            title={t("enterpriseShell.settings.sections.devices", "云端 Tabby")}
          >
            <button
              type="button"
              className={styles.entIconBtn}
              aria-label={t(
                "enterpriseShell.settings.sections.devices",
                "云端 Tabby",
              )}
              onClick={() => openSettings("devices")}
            >
              <Cloud size={15} strokeWidth={1.8} />
            </button>
          </Tooltip>
          <Tooltip title={`${t("account.settings", "设置")} (⌘,)`}>
            <button
              type="button"
              className={styles.entIconBtn}
              aria-label={t("account.settings", "设置")}
              onClick={() => openSettings("general")}
            >
              <Settings size={15} strokeWidth={1.8} />
            </button>
          </Tooltip>
        </div>
      ) : (
        <Tooltip title={t("account.settings", "设置")} placement="right">
          <button
            type="button"
            className={styles.entIconBtn}
            aria-label={t("account.settings", "设置")}
            onClick={() => openSettings("general")}
          >
            <Settings size={16} strokeWidth={1.8} />
          </button>
        </Tooltip>
      )}
    </div>
  );

  // Mobile: fixed overlay drawer
  if (isMobile) {
    return (
      <div
        style={{
          position: "fixed",
          top: 0,
          bottom: 0,
          left: 0,
          height: "auto",
          width: EXPANDED_WIDTH,
          boxSizing: "border-box",
          paddingLeft: "env(safe-area-inset-left, 0px)",
          background: "var(--fn-sidebar-bg)",
          borderRight: "1px solid var(--fn-sidebar-border)",
          zIndex: 100,
          display: "flex",
          flexDirection: "column",
          transform: collapsed ? "translateX(-100%)" : "translateX(0)",
          transition: "transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)",
          boxShadow: collapsed ? "none" : "4px 0 20px rgba(0,0,0,0.10)",
        }}
      >
        <div
          style={{
            // Match Header: iOS PWA draws under the status bar (#664).
            height: "calc(56px + env(safe-area-inset-top, 0px))",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            position: "relative",
            padding: centerDrawerLogo
              ? "env(safe-area-inset-top, 0px) 12px 0"
              : "env(safe-area-inset-top, 0px) 12px 0 16px",
            boxSizing: "border-box",
            flexShrink: 0,
            gap: 8,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: centerDrawerLogo ? "center" : undefined,
              gap: 6,
              minWidth: 0,
              flex: 1,
            }}
          >
            {brandInner}
          </div>
          <button
            type="button"
            onClick={onToggle}
            aria-label={t("nav.collapseSidebar")}
            style={{
              ...(centerDrawerLogo && { position: "absolute", right: 12 }),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 32,
              height: 32,
              border: "none",
              borderRadius: "var(--fn-radius-md)",
              background: "transparent",
              color: "var(--fn-text-tertiary)",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        {!enterpriseShell && <SidebarTenantChip />}

        <div
          style={{
            flex: 1,
            overflow:
              enterpriseShell || (isMinimal && minimalPane === "records")
                ? "hidden"
                : "auto",
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {navScrollBody}
        </div>

        <div
          style={{
            paddingBottom: "calc(8px + env(safe-area-inset-bottom, 0px))",
          }}
        >
          <SidebarEnterpriseStatus onNavigate={handleNavigate} />
          {enterpriseShell ? enterpriseUserFooter : userFooter}
          {!enterpriseShell && customizer}
        </div>
      </div>
    );
  }

  const expandedWidth = enterpriseShell
    ? `var(--sidebar-width, ${ENTERPRISE_EXPANDED_WIDTH}px)`
    : navWidth;

  // Desktop: custom sidebar with icon-only collapsed mode.
  // Right border is drawn by MainLayout's RailEdgeControl.
  return (
    <div
      ref={railRef}
      style={{
        width: isRailCollapsed ? COLLAPSED_WIDTH : expandedWidth,
        minWidth: 0,
        background: "var(--fn-sidebar-bg)",
        borderRight: enterpriseShell
          ? "1px solid var(--fn-sidebar-border)"
          : "none",
        transition: resizing
          ? "none"
          : "width 0.25s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.25s cubic-bezier(0.4, 0, 0.2, 1)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        alignSelf: "stretch",
        minHeight: 0,
      }}
    >
      {enterpriseShell ? (
        <>
          <div
            className={`${styles.entTopBar} ${
              isRailCollapsed ? styles.entTopBarCollapsed : ""
            }`}
          >
            <Tooltip
              title={
                isRailCollapsed
                  ? t("layout.expandNav", "展开导航栏")
                  : t("layout.collapseNav", "收起导航栏")
              }
            >
              <button
                type="button"
                className={styles.entIconBtn}
                aria-label={
                  isRailCollapsed
                    ? t("layout.expandNav", "展开导航栏")
                    : t("layout.collapseNav", "收起导航栏")
                }
                aria-expanded={!isRailCollapsed}
                onClick={() => (onNavFold ?? onToggle)()}
              >
                <PanelLeft size={15} strokeWidth={1.8} />
              </button>
            </Tooltip>
            {!isRailCollapsed && (
              <>
                <Tooltip title={t("chat.searchSessions", "搜索任务")}>
                  <button
                    type="button"
                    className={styles.entIconBtn}
                    aria-label={t("chat.searchSessions", "搜索任务")}
                    onClick={() =>
                      window.dispatchEvent(
                        new Event(SIDEBAR_SEARCH_TOGGLE_EVENT),
                      )
                    }
                  >
                    <Search size={15} strokeWidth={1.8} />
                  </button>
                </Tooltip>
                <Tooltip
                  title={t("enterpriseShell.sidebar.filterTasks", "筛选任务")}
                >
                  <button
                    type="button"
                    className={styles.entIconBtn}
                    aria-label={t(
                      "enterpriseShell.sidebar.filterTasks",
                      "筛选任务",
                    )}
                    onClick={() =>
                      window.dispatchEvent(
                        new Event(SIDEBAR_FILTER_TOGGLE_EVENT),
                      )
                    }
                  >
                    <ListFilter size={15} strokeWidth={1.8} />
                  </button>
                </Tooltip>
              </>
            )}
          </div>
          <div
            className={`${styles.entBrandRow} ${
              isRailCollapsed ? styles.entBrandRowCollapsed : ""
            }`}
          >
            {brandInner}
          </div>
        </>
      ) : (
        <>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
              padding: isRailCollapsed
                ? "10px 0"
                : branding.show_version
                  ? "10px 14px 6px 20px"
                  : "8px 18px 8px 24px",
              marginTop: reserveTrafficLightBand ? 36 : 0,
              justifyContent: isRailCollapsed ? "center" : "flex-start",
              flexShrink: 0,
            }}
          >
            {brandInner}
          </div>
          {!isRailCollapsed && <SidebarTenantChip />}
        </>
      )}

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY:
            enterpriseShell || (isMinimal && minimalPane === "records")
              ? "hidden"
              : "auto",
          overflowX: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {navScrollBody}
      </div>

      {!isRailCollapsed && (
        <SidebarEnterpriseStatus onNavigate={handleNavigate} />
      )}
      {enterpriseShell ? enterpriseUserFooter : userFooter}
      {!enterpriseShell && customizer}
    </div>
  );
}
