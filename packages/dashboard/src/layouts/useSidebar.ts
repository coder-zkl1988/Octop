import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "../context/ThemeContext";
import { useDesktopChromeStyle } from "../hooks/useDesktopChrome";
import { useAgent } from "../context/AgentContext";
import { useLayoutMode } from "../context/LayoutModeContext";
import { useEnterpriseSettingsModal } from "../enterprise/SettingsModalContext";
import { useUserRole } from "../hooks/useUserRole";
import { useCurrentUser, useSetCurrentUser } from "../hooks/useCurrentUser";
import { useUpdateStatus } from "../hooks/useUpdateStatus";
import { useServerCapabilities } from "../hooks/useServerCapabilities";
import { useChatSidebarOpen } from "../pages/Chat/hooks/useChatSidebarState";
import { EXPAND_CHAT_RAIL_EVENT } from "../pages/Chat/chatRailEvents";
import { OPEN_NAV_RECORDS_EVENT, isChatPath } from "./chatHistoryRail";
import type { MinimalNavPane } from "./layoutModeStorage";
import { preferencesApi } from "../api/modules/preferences";
import { pluginsApi, type PluginAppItem } from "../api/modules/plugins";
import { PLUGINS_CHANGED_EVENT } from "../pages/Admin/Plugins/pluginsEvents";
import { publicUrl } from "../utils/publicUrl";
import { useBranding, wordmark, brandMark } from "../context/branding";
import {
  EXPANDED_WIDTH,
  buildEnterpriseShellNavItems,
  buildNavSections,
  type NavItem,
} from "./sidebarNav";
import {
  ENTERPRISE_APPS_DEVICES_HUB_KEYS,
  ENTERPRISE_CAPABILITY_HUB_KEYS,
  isEnterpriseDesktopShell,
} from "../utils/enterpriseShell";
import { sectionsFromLayout, type SidebarNavLayout } from "./sidebarNavLayout";
import { useNavGroupCollapse } from "./SidebarNavList";

export interface SidebarProps {
  onGuideReady?: (userId: number | null) => void;
  selectedKey: string;
  collapsed: boolean;
  onToggle: () => void;
  onNavFold?: () => void;
  expandedWidth?: number;
  resizing?: boolean;
  railRef?: React.Ref<HTMLDivElement>;
  isMobile?: boolean;
}

export function useSidebar({
  onGuideReady,
  selectedKey,
  collapsed,
  onToggle,
  onNavFold,
  expandedWidth: navWidth = EXPANDED_WIDTH,
  resizing,
  railRef,
  isMobile,
}: SidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const { activeAgentId } = useAgent();
  const { openSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();
  const branding = useBranding();
  const role = useUserRole();
  const user = useCurrentUser();
  const setUser = useSetCurrentUser();
  const { hasUpdate } = useUpdateStatus();
  const { mobileEnabled, companionEnabled } = useServerCapabilities();
  const { layoutMode, minimalPane, setMinimalPane } = useLayoutMode();
  const isMinimal = !enterpriseShell && layoutMode === "minimal";
  const onChatPath = isChatPath(location.pathname);
  const enterpriseNavItems = useMemo(
    () => (enterpriseShell ? buildEnterpriseShellNavItems(user) : []),
    [enterpriseShell, user],
  );
  const [chatSidebarOpen, setChatSidebarOpen] = useChatSidebarOpen();
  // Classic only: keep the control beside Chat whether the history rail is open or closed.
  const showChatRailToggle = !isMinimal;
  const chatRailOpen = showChatRailToggle && onChatPath && chatSidebarOpen;
  const [pluginApps, setPluginApps] = useState<PluginAppItem[]>([]);
  const locale = i18n.resolvedLanguage || i18n.language;
  const catalog = useMemo(
    // The phone tabs share the remote-desktop entry: adb or companion app.
    () =>
      buildNavSections(user, {
        mobileEnabled: mobileEnabled || companionEnabled,
        pluginApps,
        locale,
      }),
    [user, mobileEnabled, companionEnabled, pluginApps, locale],
  );
  const [savedLayout, setSavedLayout] = useState<SidebarNavLayout | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [guideDoneFor, setGuideDoneFor] = useState<number | null>(null);
  useEffect(() => {
    onGuideReady?.(guideDoneFor);
  }, [guideDoneFor, onGuideReady]);
  const navSections = useMemo(
    () => sectionsFromLayout(catalog, savedLayout),
    [catalog, savedLayout],
  );
  const { toggleGroup, isGroupCollapsed } = useNavGroupCollapse(
    navSections,
    selectedKey,
  );

  useEffect(() => {
    if (!user) {
      setPluginApps([]);
      return;
    }
    let cancelled = false;
    const loadPluginApps = () => {
      void pluginsApi
        .listApps()
        .then((apps) => {
          if (!cancelled) setPluginApps(apps);
        })
        .catch(() => {
          /* plugin apps are optional */
        });
    };
    loadPluginApps();
    window.addEventListener(PLUGINS_CHANGED_EVENT, loadPluginApps);
    return () => {
      cancelled = true;
      window.removeEventListener(PLUGINS_CHANGED_EVENT, loadPluginApps);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void preferencesApi
      .get()
      .then((prefs) => {
        if (cancelled) return;
        setSavedLayout(prefs.sidebar_nav ?? null);
        setGuideDoneFor(prefs.onboarding_completed ? user.id : null);
      })
      .catch(() => {
        /* keep the default nav */
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const isRailCollapsed = collapsed && !isMobile;
  const desktopChrome = useDesktopChromeStyle();
  // macOS traffic lights sit above the brand; Windows already has its own
  // caption row, so the logo starts at the top of the rail.
  const reserveTrafficLightBand = desktopChrome === "mac";
  const wordmarkSrc = wordmark(branding, isDark);
  const markSrc = brandMark(branding) ?? publicUrl("tabby-mark.svg");

  const selectMinimalPane = useCallback(
    (pane: MinimalNavPane, opts?: { expand?: boolean }) => {
      setMinimalPane(pane);
      if (opts?.expand && collapsed) {
        onToggle();
      }
    },
    [collapsed, onToggle, setMinimalPane],
  );

  // Pane choice is user-controlled; do not flip 记录/设置 when the route changes.
  // Both records-open events map to the same pane switch in minimal mode.
  useEffect(() => {
    if (!isMinimal) return;
    const handler = () => {
      selectMinimalPane("records", { expand: true });
    };
    window.addEventListener(OPEN_NAV_RECORDS_EVENT, handler);
    window.addEventListener(EXPAND_CHAT_RAIL_EVENT, handler);
    return () => {
      window.removeEventListener(OPEN_NAV_RECORDS_EVENT, handler);
      window.removeEventListener(EXPAND_CHAT_RAIL_EVENT, handler);
    };
  }, [isMinimal, selectMinimalPane]);

  const handleNavigate = (path: string) => {
    // When navigating to /chat, preserve the current chatId in the URL so the
    // Chat component is not remounted (key stays the same) and the user stays
    // on their most recent conversation instead of seeing a blank welcome screen.
    if (path === "/chat" && window.location.pathname.startsWith("/chat/")) {
      if (isMobile) onToggle();
      return;
    }
    navigate(path);
    if (isMobile) onToggle();
  };

  const handleEnterpriseNavClick = (item: NavItem) => {
    if (item.key === "new-task") {
      const target = activeAgentId ? `/chat/${activeAgentId}` : "/chat";
      navigate(target, { state: { newChat: true } });
      if (isMobile) onToggle();
      return;
    }
    navigate(item.path);
    if (isMobile) onToggle();
  };

  const isEnterpriseItemActive = (item: NavItem): boolean => {
    if (item.key === "new-task") {
      return onChatPath && !/^\/chat\/[^/]+\/[^/]+/.test(location.pathname);
    }
    if (item.key === "capability-hub") {
      return ENTERPRISE_CAPABILITY_HUB_KEYS.has(selectedKey);
    }
    if (item.key === "apps") {
      return ENTERPRISE_APPS_DEVICES_HUB_KEYS.has(selectedKey);
    }
    return selectedKey === item.key;
  };

  const handleToggleChatRail = useCallback(() => {
    if (isMinimal) {
      selectMinimalPane("records", { expand: true });
      return;
    }
    if (onChatPath && chatSidebarOpen) {
      setChatSidebarOpen(false);
      return;
    }
    window.dispatchEvent(new Event(EXPAND_CHAT_RAIL_EVENT));
    setChatSidebarOpen(true);
    if (!onChatPath) {
      navigate("/chat");
    }
    if (isMobile) onToggle();
  }, [
    chatSidebarOpen,
    isMinimal,
    isMobile,
    navigate,
    onChatPath,
    onToggle,
    selectMinimalPane,
    setChatSidebarOpen,
  ]);

  return {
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
  };
}
