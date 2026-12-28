import i18n from "@/i18n";
import { requestStream } from "../request";
import { apiErrorMessage } from "@/utils/apiError";
import { request, getAuthToken } from "../request";

export type MobileSetupState =
  | "needs_device"
  | "needs_install"
  | "ready"
  | "unsupported";

export interface MobileAgentControl {
  enabled: boolean;
  device: string | null;
}

export interface MobileStatusResponse {
  ok: boolean;
  mobile_supported: boolean;
  setup_state: MobileSetupState;
  backend: string;
  platform: string;
  reason: string;
  adb_available: boolean;
  adb_path: string;
  devices: string[];
  selected_device: string | null;
  container_running: boolean;
  agent_control?: MobileAgentControl;
}

function streamMobileSse(
  path: string,
  onLog: (line: string) => void,
  onDone: (ok: boolean, error?: string) => void,
): AbortController {
  const controller = new AbortController();
  const token = getAuthToken();

  // ``onDone`` is the only thing that moves the caller out of its "installing"
  // phase, so it has to fire exactly once per stream - including the two ways
  // this endpoint can end without a clean terminal frame: a terminal frame
  // followed by another frame, and the body closing with no terminal frame at
  // all (``infra/control/mobile/setup.py`` runs ``bash`` unguarded, so a missing shell
  // or a dying subprocess truncates the body). desktop.ts/browser.ts already
  // settle after their read loop; this one returned straight into the caller.
  let settled = false;
  const settle = (ok: boolean, error?: string) => {
    if (settled) return;
    settled = true;
    onDone(ok, error);
  };

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  requestStream(path, {
    method: "POST",
    headers,
    signal: controller.signal,
  })
    .then(async (res) => {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim()) as {
              log?: string;
              done?: boolean;
              error?: string;
            };
            if (payload.log) onLog(payload.log);
            if (payload.done === true) {
              settle(true);
              return;
            }
            if (payload.done === false) {
              settle(false, payload.error);
              return;
            }
          } catch {
            /* ignore */
          }
        }
      }
      settle(false, "SSE stream ended before completion");
    })
    .catch((err: unknown) => {
      if ((err as Error).name !== "AbortError") {
        settle(false, apiErrorMessage(err, "Request failed", i18n.t));
      }
    });
  return controller;
}

export interface MobileDeviceInfo {
  device: string;
  model: string | null;
  manufacturer: string | null;
  android_version: string | null;
  sdk: number | null;
  width: number | null;
  height: number | null;
  density_dpi: number | null;
  refresh_hz: number | null;
  mem_total_mb: number | null;
  cpu_cores: number | null;
  storage_total_gb: number | null;
  storage_used_gb: number | null;
  storage_avail_gb: number | null;
}

export const mobileApi = {
  status: () =>
    request<MobileStatusResponse>("/mobile/status", { cache: "no-store" }),
  deviceInfo: (device: string) =>
    request<MobileDeviceInfo>(
      `/mobile/devices/${encodeURIComponent(device)}/info`,
      {
        cache: "no-store",
      },
    ),
  install: (
    onLog: (line: string) => void,
    onDone: (ok: boolean, error?: string) => void,
  ) => streamMobileSse("/mobile/install", onLog, onDone),
};

/** A phone paired through the companion app (phone dials Octop, no adb). */
export interface CompanionDevice {
  device_id: string;
  pairing_id: string;
  /** User-chosen display name; empty means use the model. */
  name: string;
  model: string;
  manufacturer: string;
  online: boolean;
  android_sdk: number | null;
  screen_width: number | null;
  screen_height: number | null;
  battery_level: number | null;
  is_charging: boolean | null;
  current_app: string;
  paired_at: number | null;
  last_seen: number | null;
  has_snapshot: boolean;
  running_task_id: string | null;
  running_task: string | null;
  running_state?: string | null;
  running_operation?: string | null;
  running_step: number | null;
  xhs_policy_version?: number | null;
  background_restricted?: boolean | null;
  battery_optimized?: boolean | null;
  power_save?: boolean | null;
  not_ready_reason?: string | null;
}

export interface CompanionPairing {
  pairing_id: string;
  url: string;
  expires_at: number;
  reachable_from_lan: boolean;
}

/** An iTabby phone on the LAN asking to pair; a signed-in user approves it. */
export interface CompanionPairRequest {
  request_id: string;
  /** 6-digit code the phone shows too; the user compares them before approving. */
  code: string;
  device_id: string;
  model: string;
  manufacturer: string;
  /** Unix seconds. */
  expires_at: number;
}

export interface CompanionVlmCandidate {
  provider: string;
  model: string;
  vision: boolean;
}

export interface CompanionSettings {
  provider: string;
  model: string;
  max_tokens: number | null;
  ready: boolean;
  automatic?: boolean;
  candidates: CompanionVlmCandidate[];
}

export interface CompanionReceipt {
  task_id: string;
  device_id: string;
  operation: string;
  state: string;
  steps: number;
  started_ms: number;
  updated_ms: number;
  terminal_ms: number | null;
  ack_ms: number | null;
  duration_ms: number;
  error_code: string | null;
  has_body: boolean;
  has_screenshot: boolean;
  had_screenshot: boolean;
  summary: {
    coverage?: string;
    skillBundleVersion?: number;
    mediaCount?: number;
    actionCounts?: Record<string, number>;
  };
  trace: {
    step: number;
    state: string;
    action: string;
    at_ms: number;
    seq?: number | null;
    outcome?: string | null;
    backfilled?: boolean;
  }[];
}

function receiptsPath(device: string) {
  return "/mobile/companion/devices/" + encodeURIComponent(device) + "/tasks";
}

export const companionApi = {
  receipts: (device: string, signal: AbortSignal) =>
    request<CompanionReceipt[]>(receiptsPath(device), {
      cache: "no-store",
      signal,
    }),
  taskStatus: (device: string, id: string, signal: AbortSignal) =>
    request<CompanionReceipt>(
      receiptsPath(device) + "/" + encodeURIComponent(id),
      { cache: "no-store", signal },
    ),
  taskSnapshot: (device: string, id: string, signal: AbortSignal) =>
    request<{ jpeg_base64: string }>(
      receiptsPath(device) + "/" + encodeURIComponent(id) + "/snapshot",
      { cache: "no-store", signal },
    ),
  devices: () =>
    request<{ devices: CompanionDevice[] }>("/mobile/companion/devices", {
      cache: "no-store",
    }),
  createPairing: () =>
    request<CompanionPairing>("/mobile/companion/pairings", { method: "POST" }),
  rename: (deviceId: string, name: string) =>
    request<CompanionDevice>(
      `/mobile/companion/devices/${encodeURIComponent(deviceId)}`,
      { method: "PATCH", body: JSON.stringify({ name }) },
    ),
  unpair: (deviceId: string) =>
    request<void>(`/mobile/companion/devices/${encodeURIComponent(deviceId)}`, {
      method: "DELETE",
    }),
  cancelTask: (deviceId: string) =>
    request<unknown>(
      `/mobile/companion/devices/${encodeURIComponent(deviceId)}/cancel`,
      { method: "POST" },
    ),
  snapshot: (deviceId: string) =>
    request<{ jpeg_base64: string }>(
      `/mobile/companion/devices/${encodeURIComponent(deviceId)}/snapshot`,
      { cache: "no-store" },
    ),
  pairRequests: () =>
    request<{ requests: CompanionPairRequest[] }>(
      "/mobile/companion/pair-requests",
      { cache: "no-store" },
    ),
  approvePairRequest: (requestId: string) =>
    request<void>(
      `/mobile/companion/pair-requests/${encodeURIComponent(
        requestId,
      )}/approve`,
      { method: "POST" },
    ),
  rejectPairRequest: (requestId: string) =>
    request<void>(
      `/mobile/companion/pair-requests/${encodeURIComponent(requestId)}/reject`,
      { method: "POST" },
    ),
  settings: () =>
    request<CompanionSettings>("/mobile/companion/settings", {
      cache: "no-store",
    }),
  saveSettings: (body: {
    provider: string;
    model: string;
    max_tokens?: number | null;
  }) =>
    request<CompanionSettings>("/mobile/companion/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
};
