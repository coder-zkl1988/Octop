import { legacyCarePaths, memoryPaths } from "./memoryPaths";
import { lazy } from "react";
import { Navigate, useLocation } from "react-router-dom";

// Lazy-loaded pages — Common
const ExpertsPage = lazy(() => import("../pages/Experts"));
const CronJobsPage = lazy(() => import("../pages/Control/CronJobs"));
const ConnectorsPage = lazy(() => import("../pages/Agent/Connectors"));
const SkillPackagesPage = lazy(() => import("../pages/SkillPackages"));
const KnowledgeBasesPage = lazy(() => import("../pages/KnowledgeBases"));
const BridgePage = lazy(() => import("../pages/Settings/Bridge"));
const PersonalizationPage = lazy(
  () => import("../pages/Agent/Personalization"),
);
const ACPPage = lazy(() => import("../pages/Agent/ACP"));
const TokenUsagePage = lazy(() => import("../pages/Control/TokenUsage"));

// Lazy-loaded pages — Control
const RemoteDesktopPage = lazy(() => import("../pages/Control/RemoteDesktop"));
const PhonePage = lazy(() => import("../pages/Control/Phone"));

// Lazy-loaded pages — Settings
const ModelsPage = lazy(() => import("../pages/Settings/Models"));

// Lazy-loaded pages — Admin
const OctopAdminUsersPage = lazy(() => import("../pages/Admin/Users"));
const AdminSecurityPage = lazy(() => import("../pages/Settings/Security"));
const AdvancedSettingsPage = lazy(
  () => import("../pages/Settings/AdvancedSettings"),
);
const AdminStoragePage = lazy(() => import("../pages/Admin/Storage"));
const AdminPluginsPage = lazy(() => import("../pages/Admin/Plugins"));
const AgentConfigPage = lazy(() => import("../pages/Agent/Config"));
const LocalSettingsPage = lazy(() => import("../pages/Settings/LocalSettings"));

// Enterprise
const AccountPage = lazy(() => import("../pages/Enterprise/Account"));
const SyncCenterPage = lazy(() => import("../pages/Enterprise/SyncCenter"));
const AppsLandingPage = lazy(() => import("../pages/PluginApps/AppsLanding"));
const PluginAppPage = lazy(() => import("../pages/PluginApps"));

// Misc
// One app of a plugin, hosted in an iframe (upstream).
const PluginAppHostPage = lazy(() => import("../pages/PluginAppPage"));
const PwaDebugPage = lazy(() => import("../pages/PwaDebug"));
const NotFoundPage = lazy(() => import("../components/NotFoundPage"));

function RedirectPreserveSearch({ to, hash }: { to: string; hash?: string }) {
  const location = useLocation();
  return (
    <Navigate
      to={{
        pathname: to,
        search: location.search,
        hash: hash ?? location.hash,
      }}
      replace
    />
  );
}

export interface RouteConfig {
  path: string;
  element: React.ReactNode;
  /** When true, the route uses a wrapper component instead of a plain element */
  useWrapper?: boolean;
}

export const pathToKey: Record<string, string> = {
  "/chat": "chat",
  // Common
  "/experts": "experts",
  "/tasks": "tasks",
  "/connectors": "connectors",
  "/skill-packages": "skill-packages",
  "/knowledge-bases": "knowledge-bases",
  "/bridge": "bridge",
  "/personalization": "personalization",
  "/personalization/skills": "personalization",
  "/personalization/tools": "personalization",
  "/personalization/plugins": "personalization",
  "/personalization/subagents": "personalization",
  "/personalization/channels": "channels",
  "/personalization/mbti": "personalization",
  "/personalization/memory": "personalization",
  "/skills": "personalization",
  "/token-usage": "token-usage",
  "/agent-config": "agent-config",
  "/local-settings": "local-settings",
  // Enterprise
  "/account": "account",
  "/sync": "sync",
  "/apps": "apps",
  // Control
  "/acp": "acp",
  "/channels": "channels",
  "/workbench": "workbench",
  "/workbench/terminal": "workbench",
  "/workbench/browser": "workbench",
  "/workbench/cloud": "workbench",
  "/terminal": "workbench",
  "/remote-browser": "workbench",
  "/remote-desktop": "remote-desktop",
  "/remote-desktop/desktop": "remote-desktop",
  "/phone": "phone",
  "/phone/app": "phone",
  "/phone/adb": "phone",
  "/phone/adb/screen": "phone",
  "/phone/adb/shell": "phone",
  "/remote-phone": "phone",
  "/remote-android": "phone",
  "/subagents": "personalization",
  "/mbti": "personalization",
  "/memory": "personalization",
  "/tokens": "personalization",
  // Admin
  "/admin/models": "models",
  // Admin
  "/admin/users": "admin-users",
  "/admin/memory": "personalization",
  "/admin/backend": "admin-storage",
  "/admin/plugins": "admin-plugins",
  "/admin/advanced": "admin-advanced",
  "/admin/security": "admin-security",
};

/**
 * Pages that should fill the entire content area without padding/scroll wrapper.
 */
export const FULLSCREEN_PATHS = new Set([
  "/apps",
  "/workbench",
  "/workbench/terminal",
  "/workbench/browser",
  "/workbench/cloud",
  "/chat",
  "/remote-desktop",
  "/remote-desktop/desktop",
  "/phone",
  "/phone/app",
  "/phone/adb",
  "/phone/adb/screen",
  "/phone/adb/shell",
]);

/**
 * Pages that provide their own compact mobile header.
 */
export const SELF_HEADER_PATHS = new Set<string>([]);

/** Mobile-only fullscreen pages (custom header + no content padding). */
export const MOBILE_FULLSCREEN_PATHS = new Set<string>([]);

export function isWorkbenchPath(pathname: string): boolean {
  return pathname === "/workbench" || pathname.startsWith("/workbench/");
}

export function isRemoteDesktopPath(pathname: string): boolean {
  return (
    pathname === "/remote-desktop" || pathname.startsWith("/remote-desktop/")
  );
}

export function isPersonalizationPath(pathname: string): boolean {
  return (
    pathname === "/personalization" || pathname.startsWith("/personalization/")
  );
}

export function resolveSelectedKey(pathname: string): string {
  if (pathToKey[pathname]) return pathToKey[pathname];
  if (pathname.startsWith("/apps/")) {
    const parts = pathname.slice("/apps/".length).split("/").filter(Boolean);
    if (parts.length >= 2) {
      return `app:${decodeURIComponent(parts[0])}:${decodeURIComponent(
        parts[1],
      )}`;
    }
  }
  if (pathname.startsWith("/chat/")) return "chat";
  if (pathname.startsWith("/workbench/")) return "workbench";
  if (pathname.startsWith("/remote-desktop/")) return "remote-desktop";
  if (pathname.startsWith("/phone/")) return "phone";
  if (pathname.startsWith("/personalization/")) return "personalization";
  if (pathname.startsWith("/apps/")) return "apps";
  return "";
}

export const routeConfigs: RouteConfig[] = [
  // Chat (handled via ChatWithKey wrapper in MainLayout)
  { path: "/chat", element: null, useWrapper: true },
  { path: "/chat/:agentId", element: null, useWrapper: true },
  { path: "/chat/:agentId/:threadId", element: null, useWrapper: true },

  // Common
  { path: "/experts", element: <ExpertsPage /> },
  { path: "/tasks", element: <CronJobsPage /> },
  { path: "/connectors", element: <ConnectorsPage /> },
  { path: "/skill-packages", element: <SkillPackagesPage /> },
  { path: "/knowledge-bases", element: <KnowledgeBasesPage /> },
  { path: "/bridge", element: <BridgePage /> },
  {
    path: "/personalization/acp",
    element: <RedirectPreserveSearch to="/acp" />,
  },
  {
    path: legacyCarePaths.care,
    element: <RedirectPreserveSearch to={memoryPaths.care} />,
  },
  {
    path: legacyCarePaths.proactive,
    element: <RedirectPreserveSearch to={memoryPaths.care} hash="#schedule" />,
  },
  {
    path: legacyCarePaths.libraryEpisodes,
    element: <RedirectPreserveSearch to={memoryPaths.episodes} />,
  },
  {
    path: legacyCarePaths.episodes,
    element: <RedirectPreserveSearch to={memoryPaths.episodes} />,
  },
  { path: "/personalization/*", element: <PersonalizationPage /> },
  {
    path: "/skills",
    element: <RedirectPreserveSearch to="/personalization/skills" />,
  },
  { path: "/token-usage", element: <TokenUsagePage /> },

  // Enterprise
  { path: "/account", element: <AccountPage /> },
  { path: "/sync", element: <SyncCenterPage /> },
  { path: "/apps", element: <AppsLandingPage /> },
  { path: "/apps/:pluginId", element: <PluginAppPage /> },

  // Control (RequirePermission via pathPermissionKeys in MainLayout)
  { path: "/acp", element: <ACPPage /> },
  {
    path: "/channels",
    element: <RedirectPreserveSearch to="/personalization/channels" />,
  },
  // Workbench (terminal + browser) is keep-alive mounted in MainLayout.
  { path: "/workbench", element: null },
  { path: "/workbench/terminal", element: null },
  { path: "/workbench/browser", element: null },
  { path: "/workbench/cloud", element: null },
  {
    path: "/terminal",
    element: <RedirectPreserveSearch to="/workbench/terminal" />,
  },
  {
    path: "/remote-browser",
    element: <RedirectPreserveSearch to="/workbench/browser" />,
  },
  { path: "/remote-desktop", element: <RemoteDesktopPage /> },
  { path: "/remote-desktop/desktop", element: <RemoteDesktopPage /> },
  { path: "/phone", element: <PhonePage /> },
  { path: "/phone/app", element: <PhonePage /> },
  { path: "/phone/adb", element: <PhonePage /> },
  { path: "/phone/adb/screen", element: <PhonePage /> },
  { path: "/phone/adb/shell", element: <PhonePage /> },
  // Phones used to live under remote desktop; keep old links working.
  {
    path: "/remote-desktop/phone",
    element: <RedirectPreserveSearch to="/phone/adb" />,
  },
  {
    path: "/remote-desktop/phone/screen",
    element: <RedirectPreserveSearch to="/phone/adb/screen" />,
  },
  {
    path: "/remote-desktop/phone/shell",
    element: <RedirectPreserveSearch to="/phone/adb/shell" />,
  },
  {
    path: "/remote-desktop/companion",
    element: <RedirectPreserveSearch to="/phone/app" />,
  },
  {
    path: "/remote-phone",
    element: <RedirectPreserveSearch to="/phone/adb" />,
  },
  {
    path: "/remote-android",
    element: <Navigate to="/phone/adb" replace />,
  },
  {
    path: "/subagents",
    element: <RedirectPreserveSearch to="/personalization/subagents" />,
  },
  {
    path: "/mbti",
    element: <RedirectPreserveSearch to="/personalization/mbti" />,
  },
  {
    path: "/memory",
    element: <RedirectPreserveSearch to="/personalization/memory" />,
  },
  {
    path: "/tokens",
    element: <RedirectPreserveSearch to="/personalization/memory/mcp" />,
  },
  { path: "/workspace", element: <Navigate to="/experts" replace /> },

  // Settings
  { path: "/admin/models", element: <ModelsPage /> },

  // Admin (RequirePermission wrapper applied in MainLayout)
  { path: "/admin/users", element: <OctopAdminUsersPage /> },
  {
    path: "/admin/sso",
    element: <Navigate to="/admin/users?tab=oidc" replace />,
  },
  {
    path: "/admin/shared-models",
    element: <Navigate to="/admin/models" replace />,
  },
  { path: "/models", element: <Navigate to="/admin/models" replace /> },
  {
    path: "/admin/memory",
    element: <RedirectPreserveSearch to={memoryPaths.global} />,
  },
  { path: "/admin/backend", element: <AdminStoragePage /> },
  {
    path: "/admin/audit",
    element: <Navigate to="/admin/security?tab=audit" replace />,
  },
  { path: "/admin/agents", element: <Navigate to="/admin/users" replace /> },
  { path: "/admin/plugins", element: <AdminPluginsPage /> },
  { path: "/admin/advanced", element: <AdvancedSettingsPage /> },
  { path: "/admin/security", element: <AdminSecurityPage /> },
  {
    path: "/admin/voice",
    element: <Navigate to="/admin/models?tab=voice" replace />,
  },
  {
    path: "/admin/updates",
    element: <Navigate to="/admin/advanced?tab=updates" replace />,
  },

  // Legacy redirects — keeps old bookmarks working
  { path: "/admin/storage", element: <Navigate to="/admin/backend" replace /> },
  { path: "/orca/cron", element: <Navigate to="/tasks" replace /> },
  { path: "/orca/channels", element: <Navigate to="/channels" replace /> },
  {
    path: "/orca/admin/users",
    element: <Navigate to="/admin/users" replace />,
  },
  {
    path: "/orca/admin/audit",
    element: <Navigate to="/admin/security?tab=audit" replace />,
  },
  { path: "/octop/cron", element: <Navigate to="/tasks" replace /> },
  { path: "/octop/channels", element: <Navigate to="/channels" replace /> },
  {
    path: "/octop/admin/users",
    element: <Navigate to="/admin/users" replace />,
  },
  {
    path: "/octop/admin/audit",
    element: <Navigate to="/admin/security?tab=audit" replace />,
  },
  {
    path: "/advanced-settings",
    element: <Navigate to="/admin/advanced" replace />,
  },
  { path: "/environments", element: <Navigate to="/admin/advanced" replace /> },
  { path: "/agent-config", element: <AgentConfigPage /> },
  { path: "/local-settings", element: <LocalSettingsPage /> },
  { path: "/apps/:pluginId/:appId", element: <PluginAppHostPage /> },
  { path: "/apps/:pluginId/:appId/*", element: <PluginAppHostPage /> },
  {
    path: "/updates",
    element: <Navigate to="/admin/advanced?tab=updates" replace />,
  },
  {
    path: "/plugins",
    element: <Navigate to="/admin/plugins" replace />,
  },
  { path: "/sessions", element: <Navigate to="/chat" replace /> },
  { path: "/cron-jobs", element: <Navigate to="/tasks" replace /> },

  // Misc
  { path: "/pwa-debug", element: <PwaDebugPage /> },
  { path: "/", element: <Navigate to="/chat" replace /> },
  { path: "*", element: <NotFoundPage /> },
];
