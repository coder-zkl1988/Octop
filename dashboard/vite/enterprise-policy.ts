import type { ProxyOptions } from "vite";
import type { IncomingMessage } from "node:http";

// Only the Electron-spawned Vite process has this private parent pipe. No
// renderer method, HTTP endpoint or credential is added to the dev server.
export type PolicyNotice = {
  type: "tabby:device-policy";
  snapshot: null | { policy: Record<string, unknown> };
};

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function projectPolicy(
  value: unknown,
): PolicyNotice["snapshot"] | undefined {
  const policy = object(object(value).policy);
  if (policy.schema !== 2 || !Array.isArray(policy.permissions))
    return undefined;
  const { launchAtLogin, preventSleep, closeBehavior, theme } = object(
    policy.deviceSettings,
  );
  const { stable_only, update_url } = object(policy.fleet);
  return {
    policy: {
      schema: 2,
      deviceSettings: { launchAtLogin, preventSleep, closeBehavior, theme },
      fleet: { stable_only, update_url },
      permissions: policy.permissions.includes("update") ? ["update"] : [],
      upgradeRequired: !!policy.upgradeRequired,
    },
  };
}

export function observeEnterpriseResponses(
  send: (notice: PolicyNotice) => void,
): NonNullable<ProxyOptions["configure"]> {
  let started = 0,
    applied = 0;
  const tracked = new WeakMap<
    IncomingMessage,
    { seq: number; logout: boolean }
  >();
  return (proxy) => {
    proxy.on("proxyReq", (forward, req) => {
      const path = (req.url ?? "").split("?")[0];
      const logout = req.method === "POST" && path === "/api/auth/logout";
      if (
        !logout &&
        !(req.method === "GET" && path === "/api/enterprise/snapshot")
      )
        return;
      tracked.set(req, { seq: ++started, logout });
      if (!forward.headersSent)
        forward.setHeader("accept-encoding", "identity");
    });
    proxy.on("proxyRes", (res, req) => {
      const trackedRequest = tracked.get(req);
      if (
        !trackedRequest ||
        res.statusCode == null ||
        res.statusCode < 200 ||
        res.statusCode >= 300
      )
        return;
      const { seq, logout } = trackedRequest;
      const publish = (snapshot: PolicyNotice["snapshot"]) => {
        if (seq <= applied) return;
        applied = seq;
        send({ type: "tabby:device-policy", snapshot });
      };
      if (logout) {
        if (res.headers["x-octop-keep-desktop-policy"] !== "1") publish(null);
        return;
      }
      if (
        !res.headers["content-type"]?.toLowerCase().includes("application/json")
      )
        return;
      const buffers: Buffer[] = [];
      let count = 0;
      const limit = 4 * 1024 * 1024;
      res.on("data", (chunk: Buffer) => {
        count += chunk.length;
        if (count <= limit) buffers.push(chunk);
      });
      res.once("end", () => {
        if (count > limit || res.aborted || !res.complete) return;
        try {
          const snapshot = projectPolicy(
            JSON.parse(Buffer.concat(buffers).toString("utf8")),
          );
          if (snapshot) publish(snapshot);
        } catch {
          /* Incomplete replies must not clear the last valid settings. */
        }
      });
    });
  };
}

export const enterprisePolicyProxy =
  process.env.OCTOP_DESKTOP_POLICY_IPC === "1" &&
  typeof process.send === "function"
    ? observeEnterpriseResponses((notice) => {
        if (process.connected)
          process.send?.(notice, () => {
            /* Parent may have shut down. */
          });
      })
    : undefined;
