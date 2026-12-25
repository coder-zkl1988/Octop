import type { ClientSettings } from "../../shared/ipc-contract";

export interface ShellPolicy {
  locked: Partial<ClientSettings>;
  updateUrl?: string;
  theme?: string;
  prohibitUpdates?: boolean;
}

function record(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

// Only main receives a copy of the authenticated sidecar response. There is
// deliberately no IPC for setting the feed, applying a policy or installing it.
export function readShellPolicy(snapshot: unknown): ShellPolicy {
  const policy = record(record(snapshot).policy);
  const device = record(policy.deviceSettings);
  const fleet = record(policy.fleet);
  const locked: Partial<ClientSettings> = {};
  if (policy.schema !== 2) return { locked };
  if (typeof device.launchAtLogin === "boolean")
    locked.launchAtLogin = device.launchAtLogin;
  if (typeof device.preventSleep === "boolean")
    locked.preventSleep = device.preventSleep;
  if (device.closeBehavior === "tray" || device.closeBehavior === "quit")
    locked.closeBehavior = device.closeBehavior;
  if (typeof fleet.stable_only === "boolean")
    locked.stableOnly = fleet.stable_only;
  const out: ShellPolicy = {
    locked,
    prohibitUpdates:
      !policy.upgradeRequired &&
      (!Array.isArray(policy.permissions) ||
        !policy.permissions.includes("update")),
  };
  if (
    typeof device.theme === "string" &&
    /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(device.theme)
  )
    out.theme = device.theme;
  if (typeof fleet.update_url === "string" && fleet.update_url) {
    try {
      const url = new URL(fleet.update_url);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.hash &&
        !url.search
      )
        out.updateUrl = url.href;
    } catch {
      /* Keep the feed unset on malformed policy. */
    }
  }
  return out;
}

export function unlockedChanges(
  patch: Partial<ClientSettings>,
  policy: ShellPolicy,
): Partial<ClientSettings> {
  return Object.fromEntries(
    Object.entries(patch).filter(([key]) => !Object.hasOwn(policy.locked, key)),
  );
}

/** An authenticated logout is the only explicit reset. A late response from
 * a previous request must not restore the departed member's controls. */
export function policyReceiver(apply: (value: ShellPolicy) => void) {
  let started = 0;
  let applied = 0;
  return () => {
    const sequence = ++started;
    return (snapshot: unknown) => {
      if (sequence <= applied) return;
      if (snapshot !== null && record(record(snapshot).policy).schema !== 2)
        return;
      applied = sequence;
      apply(snapshot === null ? { locked: {} } : readShellPolicy(snapshot));
    };
  };
}
