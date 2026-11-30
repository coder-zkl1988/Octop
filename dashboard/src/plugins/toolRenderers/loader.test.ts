import { afterEach, expect, it, vi } from "vitest";
import { loadInstalledPluginUis, resetPluginUiLoader } from "./loader";
import { getPluginPage } from "./registry";

vi.mock("../../api/config", () => ({
  getApiUrl: (path: string) => `/api${path}`,
}));
vi.mock("../../api/request", () => ({ getAuthToken: () => "test-token" }));
vi.mock("./ensureBuiltins", () => ({ ensureBuiltinToolRenderers: vi.fn() }));

afterEach(() => {
  resetPluginUiLoader();
  vi.unstubAllGlobals();
});

it("loads the updated entry when a plugin is upgraded in the same window", async () => {
  const plugin = {
    id: "xhs-ops",
    version: "0.10.0",
    ui: { entry: "ui/index.js", manifest: "ui/manifest.json" },
  };
  const fetchEntry = vi.fn(async () => new Response("export default {}"));
  vi.stubGlobal("fetch", fetchEntry);
  // Node imports data URLs in tests where the browser would import a blob URL.
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        const source = `export function setup(host) { host.registerPage({ id: 'main', title: '${plugin.version}', component: () => null }) }`;
        return `data:text/javascript;base64,${Buffer.from(source).toString(
          "base64",
        )}`;
      }
      static revokeObjectURL() {}
    },
  );

  await loadInstalledPluginUis([plugin]);
  expect(getPluginPage(plugin.id)?.title).toBe("0.10.0");
  await loadInstalledPluginUis([plugin]);
  expect(fetchEntry).toHaveBeenCalledTimes(1);

  plugin.version = "0.10.1";
  await loadInstalledPluginUis([plugin]);
  expect(getPluginPage(plugin.id)?.title).toBe("0.10.1");
  const request = {
    cache: "no-cache",
    headers: { Authorization: "Bearer test-token" },
  };
  expect(fetchEntry).toHaveBeenNthCalledWith(
    1,
    "/api/plugins/xhs-ops/ui/index.js?v=0.10.0",
    request,
  );
  expect(fetchEntry).toHaveBeenNthCalledWith(
    2,
    "/api/plugins/xhs-ops/ui/index.js?v=0.10.1",
    request,
  );
});
