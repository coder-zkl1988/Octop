/**
 * Single source of truth for the Tabby enterprise desktop shell
 * (WorkBuddy-inspired simplified IA + warm-cream sidebar + pure-white canvas).
 *
 * Scoped strictly to ``VITE_ENTERPRISE_MODE === "1"`` so self-hosted Octop
 * keeps its existing classic/minimal layouts untouched.
 */
export function isEnterpriseDesktopShell(): boolean {
  return import.meta.env.VITE_ENTERPRISE_MODE === "1";
}

export const ENTERPRISE_CAPABILITY_HUB_KEYS = new Set([
  "experts",
  "skill-packages",
  "connectors",
]);

export const ENTERPRISE_APPS_DEVICES_HUB_KEYS = new Set(["apps", "phone"]);

/** Routes that belong to the unified 专家·技能·连接器 top bar. */
export function isEnterpriseCapabilityHubPath(pathname: string): boolean {
  return (
    pathname === "/experts" ||
    pathname.startsWith("/experts/") ||
    pathname === "/skill-packages" ||
    pathname.startsWith("/skill-packages/") ||
    pathname === "/connectors" ||
    pathname.startsWith("/connectors/")
  );
}

/** Routes that belong to the unified 应用·设备 top bar (landing + phone devices). */
export function isEnterpriseAppsDevicesHubPath(pathname: string): boolean {
  return (
    pathname === "/apps" ||
    pathname === "/phone" ||
    pathname.startsWith("/phone/")
  );
}

/** Dispatched by the enterprise sidebar header icons to toggle task search / filter. */
export const SIDEBAR_SEARCH_TOGGLE_EVENT = "octop:enterprise-sidebar-search";
export const SIDEBAR_FILTER_TOGGLE_EVENT = "octop:enterprise-sidebar-filter";
