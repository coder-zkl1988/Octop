import { getApiUrl } from "../../api/config";
import { getAuthToken } from "../../api/request";
import type { InstalledPlugin } from "../../api/modules/plugins";
import { ensureBuiltinToolRenderers } from "./ensureBuiltins";
import { createPluginUiHost } from "./host";
import { unregisterPluginPages, unregisterPluginRenderers } from "./registry";
import type { PluginUiModule } from "./types";

const loadedPlugins = new Map<string, string>();
const blobUrls: string[] = [];

async function fetchAuthedText(path: string): Promise<string> {
  const url = getApiUrl(path);
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers, cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`plugin UI fetch failed: ${res.status} ${path}`);
  }
  return res.text();
}

function pluginUiPath(
  pluginId: string,
  entryRel: string,
  version?: string,
): string {
  // plugin.yaml entry is usually ``ui/dist/index.js``; API paths are under ``…/ui/``.
  const normalized = entryRel.replace(/^\/+/, "");
  const underUi = normalized.startsWith("ui/")
    ? normalized.slice(3)
    : normalized;
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  return `/plugins/${encodeURIComponent(pluginId)}/ui/${underUi}${query}`;
}

/** Import the authenticated, self-contained plugin entry as an ES module. */
async function importPluginEsm(apiPath: string): Promise<PluginUiModule> {
  const source = await fetchAuthedText(apiPath);
  const blob = new Blob([source], { type: "text/javascript" });
  const blobUrl = URL.createObjectURL(blob);
  blobUrls.push(blobUrl);
  return (await import(/* @vite-ignore */ blobUrl)) as PluginUiModule;
}

function runSetup(mod: PluginUiModule, pluginId: string): void {
  const host = createPluginUiHost(pluginId);
  const setup = mod.setup ?? mod.default?.setup;
  if (typeof setup === "function") {
    setup(host);
  }
}

/** Load UI modules for installed plugins that declare ``ui.entry``. */
export async function loadInstalledPluginUis(
  plugins: InstalledPlugin[],
): Promise<void> {
  // Plugin bundles read React from a window global. A plugin app page opened
  // directly (before any chat view mounted) must still find it.
  ensureBuiltinToolRenderers();
  for (const plugin of plugins) {
    if (plugin.error || !plugin.ui?.entry) continue;
    const path = pluginUiPath(plugin.id, plugin.ui.entry, plugin.version);
    if (loadedPlugins.get(plugin.id) === path) continue;
    try {
      const mod = await importPluginEsm(path);
      unregisterPluginRenderers(plugin.id);
      unregisterPluginPages(plugin.id);
      runSetup(mod, plugin.id);
      loadedPlugins.set(plugin.id, path);
    } catch (err) {
      console.warn(`[plugin-ui] failed to load ${plugin.id}:`, err);
    }
  }
}

/**
 * Force re-fetch and re-register UI modules (after install/uninstall in Admin).
 * Keeps builtin renderers; drops previously loaded third-party UI blobs.
 */
export async function reloadPluginToolUis(
  plugins: InstalledPlugin[],
): Promise<void> {
  resetPluginUiLoader();
  await loadInstalledPluginUis(plugins);
}

/** Drop cached load state (e.g. after uninstall); blob URLs are revoked. */
export function resetPluginUiLoader(): void {
  for (const id of loadedPlugins.keys()) {
    unregisterPluginRenderers(id);
    unregisterPluginPages(id);
  }
  loadedPlugins.clear();
  while (blobUrls.length) {
    const url = blobUrls.pop();
    if (url) URL.revokeObjectURL(url);
  }
}

export function isPluginUiLoaded(pluginId: string): boolean {
  return loadedPlugins.has(pluginId);
}
