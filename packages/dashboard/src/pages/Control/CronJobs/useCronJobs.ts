import { useState, useEffect, useCallback, useRef } from "react";
import type { Dayjs } from "dayjs";
import { useTranslation } from "react-i18next";
import { octopCronApi } from "../../../api/modules/cronjob";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import { useAgent } from "../../../context/AgentContext";
import { ownedExperts } from "../../../utils/sharedExpert";
import type { CronJobSpecOutput, OctopCronRow } from "../../../api/types";
import {
  LATEST_SESSION_TARGET,
  THREAD_TARGET_PREFIX,
  channelFromSessionKey,
  cronDisplayChannel,
  pinnedThreadId,
} from "./cronDisplay";
import { presetToCron, cronToPreset } from "./components/constants";
import {
  isOnceTrigger,
  onceRunAtFromTrigger,
  scheduleFieldFromTrigger,
} from "./onceSchedule";
import { message } from "@/utils/antdMessage";

import {
  defaultModelFromForm,
  defaultModelToForm,
} from "../../../utils/modelOptions";

type CronJob = CronJobSpecOutput;

/** Scope value for the 全部专家 view. */
export const ALL_EXPERTS = "all";

/** The expert a listed job belongs to. */
export function jobAgentId(job: CronJob): string | null {
  const id = (job.meta as Record<string, unknown> | undefined)?.orca_agent_id;
  return typeof id === "string" && id ? id : null;
}

/** Octop-aligned form values for create / edit drawer. */
export interface CronJobFormValues {
  id?: string;
  name: string;
  enabled: boolean;
  schedule: {
    type: "cron";
    cron?: string;
    timezone: string;
  };
  _scheduleMode?: "preset" | "custom" | "agently" | "once";
  mail_instance_id?: string;
  /** Server-timezone wall clock (`YYYY-MM-DDTHH:mm:ss`) or a DatePicker value. */
  run_at?: string | Dayjs;
  _preset?: string;
  prompt: string;
  task_type: "text" | "agent" | "script";
  allow_all: boolean;
  script_lang?: "python" | "bash" | "powershell";
  script_source?: "inline" | "file";
  script_path?: string;
  model?: string;
  fresh_thread: boolean;
  /** ``latest`` or a historical thread id. Ignored while ``fresh_thread`` is on. */
  session_target?: string;
  /** Preserved channel key when the choice is "latest". */
  session_key?: string | null;
  mcp_servers?: string[];
  knowledge_base_ids?: string[];
}

function promptLabel(prompt: string, id: string): string {
  const text = prompt.trim();
  if (!text) return id;
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function fromOctop(
  row: OctopCronRow,
  timezone: string,
  threadChannels?: ReadonlyMap<string, string>,
): CronJob {
  const cron = scheduleFieldFromTrigger(row.trigger);
  const channel = cronDisplayChannel(row.session_key, threadChannels);

  return {
    id: row.id,
    name: row.name?.trim() || promptLabel(row.prompt, row.id),
    enabled: row.enabled,
    schedule: {
      type: "cron",
      cron,
      timezone,
    },
    task_type:
      row.task_type === "text" || row.task_type === "script"
        ? row.task_type
        : "agent",
    model: row.model ?? undefined,
    request: {
      input: [
        {
          role: "user",
          content: [{ text: row.prompt || "", type: "text" }],
        },
      ],
    },
    dispatch: {
      type: "channel",
      channel,
      target: {
        user_id: "admin",
        session_id: "default",
      },
      mode: "final",
    },
    meta: {
      orca_agent_id: row.agent_id,
      octop_fresh_thread: row.fresh_thread,
      octop_session_key: row.session_key,
      octop_model: row.model,
      octop_task_type: row.task_type,
      octop_allow_all: Boolean(row.allow_all),
      octop_script_lang: row.script_lang,
      octop_script_source: row.script_source,
      octop_script_path: row.script_path,
      octop_mcp_servers: row.mcp_servers ?? [],
      octop_knowledge_base_ids: row.knowledge_base_ids ?? [],
      octop_last_run_at: row.last_run_at,
      octop_last_status: row.last_status,
      octop_last_error: row.last_error,
    },
  };
}

export function jobToFormValues(
  job: CronJob,
  timezone: string,
): CronJobFormValues {
  const meta = (job.meta as Record<string, unknown> | undefined) ?? {};
  const input = job.request?.input;
  let prompt = "";
  if (Array.isArray(input) && input.length > 0) {
    const last = input[input.length - 1] as
      | { content?: Array<{ type: string; text: string }> }
      | undefined;
    const part = last?.content?.find?.((c) => c.type === "text");
    if (part?.text) prompt = part.text;
  }
  const rawTrigger = job.schedule?.cron || "";
  const once = isOnceTrigger(rawTrigger);
  const mail = rawTrigger.startsWith("agently:");
  const cronExpr = once || mail ? "" : rawTrigger;
  const matchedPreset = cronToPreset(cronExpr);
  return {
    id: job.id,
    name: job.name || "",
    enabled: Boolean(job.enabled),
    schedule: {
      type: "cron",
      cron: cronExpr,
      timezone,
    },
    run_at: once ? onceRunAtFromTrigger(rawTrigger) : undefined,
    prompt,
    task_type:
      job.task_type === "text" || job.task_type === "script"
        ? job.task_type
        : "agent",
    allow_all: Boolean(meta.octop_allow_all),
    script_lang:
      meta.octop_script_lang === "bash" ||
      meta.octop_script_lang === "powershell"
        ? meta.octop_script_lang
        : "python",
    script_source: meta.octop_script_source === "file" ? "file" : "inline",
    script_path:
      typeof meta.octop_script_path === "string" ? meta.octop_script_path : "",
    model: defaultModelToForm(
      job.model ??
        (typeof meta.octop_model === "string" ? meta.octop_model : undefined),
    ),
    fresh_thread: Boolean(meta.octop_fresh_thread),
    session_target: sessionTargetFromKey(
      typeof meta.octop_session_key === "string" ? meta.octop_session_key : "",
    ),
    session_key:
      typeof meta.octop_session_key === "string" &&
      !pinnedThreadId(meta.octop_session_key)
        ? meta.octop_session_key
        : null,
    mcp_servers: Array.isArray(meta.octop_mcp_servers)
      ? (meta.octop_mcp_servers as string[])
      : [],
    knowledge_base_ids: Array.isArray(meta.octop_knowledge_base_ids)
      ? (meta.octop_knowledge_base_ids as string[])
      : [],
    _scheduleMode: once
      ? "once"
      : mail
        ? "agently"
        : matchedPreset
          ? "preset"
          : "custom",
    mail_instance_id: mail ? rawTrigger.slice("agently:".length) : undefined,
    _preset: matchedPreset || "daily_9am",
  };
}

function onceTriggerFromForm(values: CronJobFormValues): string {
  const raw = values.run_at;
  const text =
    typeof raw === "string"
      ? raw.trim()
      : (raw?.format("YYYY-MM-DDTHH:mm:ss") ?? "");
  return `date:${text.replace(" ", "T")}`;
}

function resolveCronExpression(values: CronJobFormValues): string {
  if (values._scheduleMode === "once") {
    return onceTriggerFromForm(values);
  }
  if (values._scheduleMode === "agently") {
    return `agently:${values.mail_instance_id || ""}`;
  }
  if (values._scheduleMode === "preset" && values._preset) {
    const presetCron = presetToCron(values._preset);
    if (presetCron) return `cron:${presetCron}`;
  }
  const cron = values.schedule?.cron || "";
  return /^(cron|interval|date|agently):/.test(cron) ? cron : `cron:${cron}`;
}

function sessionTargetFromKey(sessionKey: string): string {
  return pinnedThreadId(sessionKey) || LATEST_SESSION_TARGET;
}

/** Channel key, ``latest``, or ``thread:{id}``. Fresh runs drop a history pin. */
function sessionKeyFromForm(values: CronJobFormValues): string | null {
  const kept =
    typeof values.session_key === "string" &&
    values.session_key &&
    !values.session_key.startsWith(THREAD_TARGET_PREFIX)
      ? values.session_key
      : "";
  if (values.fresh_thread) {
    return kept || LATEST_SESSION_TARGET;
  }
  const target = values.session_target || LATEST_SESSION_TARGET;
  if (target === LATEST_SESSION_TARGET) {
    return kept || LATEST_SESSION_TARGET;
  }
  return `${THREAD_TARGET_PREFIX}${target}`;
}

export function toOctopCreateBody(values: CronJobFormValues) {
  const scriptFile =
    values.task_type === "script" && values.script_source === "file";
  const scriptPath = (values.script_path || "").trim();
  return {
    name: (values.name || "").trim(),
    trigger: resolveCronExpression(values),
    prompt: scriptFile ? scriptPath : values.prompt.trim(),
    task_type: values.task_type,
    session_key: sessionKeyFromForm(values),
    fresh_thread: Boolean(values.fresh_thread),
    enabled: Boolean(values.enabled),
    model:
      values.task_type === "script" ? null : defaultModelFromForm(values.model),
    mcp_servers:
      values.task_type === "script" ? [] : (values.mcp_servers ?? []),
    knowledge_base_ids:
      values.task_type === "script" ? [] : (values.knowledge_base_ids ?? []),
    allow_all: values.task_type === "agent" && Boolean(values.allow_all),
    script_lang:
      values.task_type === "script" ? values.script_lang || "python" : null,
    script_source:
      values.task_type === "script" ? values.script_source || "inline" : null,
    script_path: scriptFile ? scriptPath : null,
  };
}

function toOctopPatchBody(values: CronJobFormValues) {
  return {
    ...toOctopCreateBody(values),
    enabled: Boolean(values.enabled),
  };
}

/**
 * Jobs for one expert, or for every expert the user owns when ``scope`` is
 * {@link ALL_EXPERTS}. Mutations go to each job's own expert.
 */
export function useCronJobs(scope: string | null) {
  const { t } = useTranslation();
  const { agents } = useAgent();
  const owned = ownedExperts(agents);
  const isAll = scope === ALL_EXPERTS;
  const canManageJobs = isAll
    ? owned.length > 0
    : owned.some((agent) => agent.agent_id === scope);
  // Remote (Bridge) experts are not in the local aggregate; list them per expert.
  const bridgeIds = owned
    .filter((agent) => agent.bridge)
    .map((agent) => agent.agent_id)
    .join(",");
  const bridgeIdsRef = useRef(bridgeIds);
  bridgeIdsRef.current = bridgeIds;
  const activeAgentId = scope;
  const [jobs, setJobs] = useState<CronJob[]>([]);
  /** Which agent the currently painted `jobs` belong to (may lag activeAgent). */
  const [jobsOwnerId, setJobsOwnerId] = useState<string | null>(null);
  /**
   * Only true on cold start with nothing to paint.
   * Expert switches never flip this — they keep shell + previous list until new data.
   */
  const [loading, setLoading] = useState(false);
  /** Background revalidate / expert switch in flight. */
  const [refreshing, setRefreshing] = useState(false);
  const [cronTimezone, setCronTimezone] = useState("UTC");
  const fetchGenRef = useRef(0);
  const timezoneRef = useRef(cronTimezone);
  timezoneRef.current = cronTimezone;
  const activeAgentRef = useRef(activeAgentId);
  activeAgentRef.current = activeAgentId;
  const canManageRef = useRef(canManageJobs);
  canManageRef.current = canManageJobs;
  const jobsOwnerRef = useRef<string | null>(null);
  jobsOwnerRef.current = jobsOwnerId;
  /** Per-agent list cache — instant paint when hopping back to an expert. */
  const jobsCacheRef = useRef(new Map<string, CronJob[]>());
  const threadChannelsRef = useRef(new Map<string, string>());

  const resolveThreadChannels = useCallback(
    async (agentId: string, sessionKeys: string[]) => {
      const missing = sessionKeys.some((key) => {
        const threadId = pinnedThreadId(key);
        return Boolean(threadId) && !threadChannelsRef.current.has(threadId);
      });
      if (!missing) return threadChannelsRef.current;
      try {
        const threads = await octopThreadsApi.list(agentId, 200);
        const next = new Map(threadChannelsRef.current);
        for (const thread of threads) {
          const channel =
            thread.channel_type ||
            channelFromSessionKey(thread.session_key || "");
          if (thread.thread_id && channel) next.set(thread.thread_id, channel);
        }
        threadChannelsRef.current = next;
      } catch (error) {
        console.error("Failed to resolve task thread channels", error);
      }
      return threadChannelsRef.current;
    },
    [],
  );

  const writeJobs = useCallback((agentId: string, next: CronJob[]) => {
    jobsCacheRef.current.set(agentId, next);
    if (activeAgentRef.current === agentId) {
      setJobs(next);
      setJobsOwnerId(agentId);
      jobsOwnerRef.current = agentId;
    }
  }, []);

  const patchJobs = useCallback(
    (agentId: string, updater: (prev: CronJob[]) => CronJob[]) => {
      const prev =
        activeAgentRef.current === agentId
          ? undefined
          : (jobsCacheRef.current.get(agentId) ?? []);
      if (activeAgentRef.current === agentId) {
        setJobs((live) => {
          const next = updater(live);
          jobsCacheRef.current.set(agentId, next);
          return next;
        });
        setJobsOwnerId(agentId);
        jobsOwnerRef.current = agentId;
      } else {
        jobsCacheRef.current.set(agentId, updater(prev ?? []));
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void octopCronApi
      .settings()
      .then((s) => {
        if (!cancelled) setCronTimezone(s.timezone || "UTC");
      })
      .catch((error) => {
        console.error("Failed to load cron settings", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Timezone is display-only — remap without APIs or loading toggles.
  useEffect(() => {
    const agentId = activeAgentRef.current;
    setJobs((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((job) => {
        if (job.schedule.timezone === cronTimezone) return job;
        changed = true;
        return {
          ...job,
          schedule: { ...job.schedule, timezone: cronTimezone },
        };
      });
      if (changed && agentId) {
        jobsCacheRef.current.set(agentId, next);
      }
      return changed ? next : prev;
    });
  }, [cronTimezone]);

  const fetchJobs = useCallback(
    async (opts?: { soft?: boolean }) => {
      const agentId = activeAgentRef.current;
      if (!agentId || !canManageRef.current) {
        setJobs([]);
        setJobsOwnerId(null);
        jobsOwnerRef.current = null;
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const soft = Boolean(opts?.soft);
      const gen = ++fetchGenRef.current;
      const cached = jobsCacheRef.current.get(agentId);
      const hasCache = cached !== undefined;
      // Keep previous expert's rows as a placeholder so the list chrome
      // never unmounts on the first hop to an unseen expert.
      const hasPlaceholder = jobsOwnerRef.current != null || hasCache;

      if (soft) {
        setLoading(false);
        setRefreshing(true);
      } else if (hasCache) {
        setJobs(cached);
        setJobsOwnerId(agentId);
        jobsOwnerRef.current = agentId;
        setLoading(false);
        setRefreshing(true);
      } else if (hasPlaceholder) {
        setLoading(false);
        setRefreshing(true);
      } else {
        setLoading(true);
        setRefreshing(false);
      }

      try {
        let data: OctopCronRow[];
        if (agentId === ALL_EXPERTS) {
          const remote = bridgeIdsRef.current.split(",").filter(Boolean);
          const [mine, ...peers] = await Promise.all([
            octopCronApi.listMine(),
            ...remote.map((id) =>
              octopCronApi
                .list(id)
                // Rows from a peer carry the peer's own id; keep the shadow id.
                .then((rows) => rows.map((row) => ({ ...row, agent_id: id })))
                .catch((error) => {
                  console.error("Failed to load remote cron jobs", id, error);
                  return [] as OctopCronRow[];
                }),
            ),
          ]);
          data = [...(mine || []), ...peers.flat()];
        } else {
          data = (await octopCronApi.list(agentId)).map((row) => ({
            ...row,
            agent_id: agentId,
          }));
        }
        if (gen !== fetchGenRef.current) return;
        // Pinned threads belong to each job's own expert — 全部专家 is not
        // an agent the threads API knows.
        const keysByOwner = new Map<string, string[]>();
        for (const row of data || []) {
          const owner = row.agent_id || agentId;
          if (owner === ALL_EXPERTS) continue;
          keysByOwner.set(owner, [
            ...(keysByOwner.get(owner) ?? []),
            row.session_key,
          ]);
        }
        await Promise.all(
          [...keysByOwner].map(([owner, keys]) =>
            resolveThreadChannels(owner, keys),
          ),
        );
        if (gen !== fetchGenRef.current) return;
        const channels = threadChannelsRef.current;
        const mapped = (data || []).map((row) =>
          fromOctop(row, timezoneRef.current, channels),
        );
        writeJobs(agentId, mapped);
      } catch (error) {
        if (gen !== fetchGenRef.current) return;
        console.error("Failed to load cron jobs", error);
        message.error(t("cronJobs.loadFailed"));
        if (!hasCache && jobsOwnerRef.current !== agentId) {
          setJobs([]);
          setJobsOwnerId(agentId);
          jobsOwnerRef.current = agentId;
        }
      } finally {
        if (gen === fetchGenRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [resolveThreadChannels, t, writeJobs],
  );

  // Expert switch: paint cache immediately, revalidate in background.
  useEffect(() => {
    void fetchJobs({ soft: false });
  }, [activeAgentId, canManageJobs, bridgeIds, fetchJobs]);

  /** A change made from one scope leaves other scopes' caches stale. */
  const dropOtherCaches = () => {
    for (const key of [...jobsCacheRef.current.keys()]) {
      if (key !== activeAgentRef.current) jobsCacheRef.current.delete(key);
    }
  };

  const ownerOf = (job: CronJob | undefined) =>
    (job && jobAgentId(job)) || (isAll ? null : activeAgentId);

  const createJob = async (
    targetAgentId: string,
    values: CronJobFormValues,
  ) => {
    if (!activeAgentId || !targetAgentId) return false;
    try {
      const created = await octopCronApi.create(
        targetAgentId,
        toOctopCreateBody(values),
      );
      const channels = await resolveThreadChannels(targetAgentId, [
        created.session_key,
      ]);
      const row = fromOctop(
        { ...created, agent_id: targetAgentId },
        cronTimezone,
        channels,
      );
      dropOtherCaches();
      patchJobs(activeAgentId, (prev) => [row, ...prev]);
      if (values.enabled && !row.enabled && isOnceTrigger(row.schedule?.cron)) {
        message.warning(t("cronJobs.oneShotEnableBlocked"));
      } else {
        message.success(t("cronJobs.createdSuccess"));
      }
      return true;
    } catch (error) {
      console.error("Failed to create cron job", error);
      message.error(t("common.saveFailed"));
      return false;
    }
  };

  const updateJob = async (jobId: string, values: CronJobFormValues) => {
    const original = jobs.find((j) => j.id === jobId);
    const owner = ownerOf(original);
    if (!activeAgentId || !owner) return false;
    const body = toOctopPatchBody(values);
    const optimistic = {
      ...original,
      name: (values.name || "").trim(),
      enabled: values.enabled,
      task_type: values.task_type,
      model: values.model ?? undefined,
      schedule: {
        ...original?.schedule,
        cron: scheduleFieldFromTrigger(body.trigger),
      },
      request: {
        input: [
          { role: "user", content: [{ text: values.prompt, type: "text" }] },
        ],
      },
      meta: {
        ...(original?.meta as object),
        octop_fresh_thread: values.fresh_thread,
        octop_session_key: values.session_key,
        octop_model: values.model,
        octop_allow_all: values.task_type === "agent" && values.allow_all,
        octop_script_lang: values.script_lang,
        octop_script_source: values.script_source,
        octop_script_path: values.script_path,
      },
    } as CronJob;
    patchJobs(activeAgentId, (prev) =>
      prev.map((j) => (j.id === jobId ? optimistic : j)),
    );

    try {
      const updated = await octopCronApi.patch(owner, jobId, body);
      const channels = await resolveThreadChannels(owner, [
        updated.session_key,
      ]);
      const row = fromOctop(
        { ...updated, agent_id: owner },
        cronTimezone,
        channels,
      );
      dropOtherCaches();
      patchJobs(activeAgentId, (prev) =>
        prev.map((j) => (j.id === jobId ? row : j)),
      );
      if (values.enabled && !row.enabled && isOnceTrigger(row.schedule?.cron)) {
        message.warning(t("cronJobs.oneShotEnableBlocked"));
      } else {
        message.success(t("cronJobs.updatedSuccess"));
      }
      return true;
    } catch (error) {
      console.error("Failed to update cron job", error);
      if (original) {
        patchJobs(activeAgentId, (prev) =>
          prev.map((j) => (j.id === jobId ? original : j)),
        );
      }
      message.error(t("common.saveFailed"));
      return false;
    }
  };

  const deleteJob = async (jobId: string) => {
    const original = jobs.find((j) => j.id === jobId);
    const owner = ownerOf(original);
    if (!activeAgentId || !owner) return false;
    patchJobs(activeAgentId, (prev) => prev.filter((j) => j.id !== jobId));

    try {
      await octopCronApi.delete(owner, jobId);
      dropOtherCaches();
      message.success(t("cronJobs.deletedSuccess"));
      return true;
    } catch (error) {
      console.error("Failed to delete cron job", error);
      if (original) {
        patchJobs(activeAgentId, (prev) => [...prev, original]);
      }
      message.error(t("cronJobs.deleteFailed"));
      return false;
    }
  };

  const toggleEnabled = async (job: CronJob) => {
    const owner = ownerOf(job);
    if (!activeAgentId || !owner) return false;
    const nextEnabled = !job.enabled;
    const optimistic = { ...job, enabled: nextEnabled };
    patchJobs(activeAgentId, (prev) =>
      prev.map((j) => (j.id === job.id ? optimistic : j)),
    );

    try {
      const returned = await octopCronApi.patch(owner, job.id, {
        enabled: nextEnabled,
      });
      const channels = await resolveThreadChannels(owner, [
        returned.session_key,
      ]);
      const row = fromOctop(
        { ...returned, agent_id: owner },
        cronTimezone,
        channels,
      );
      dropOtherCaches();
      patchJobs(activeAgentId, (prev) =>
        prev.map((j) => (j.id === job.id ? row : j)),
      );
      if (nextEnabled && !row.enabled && isOnceTrigger(row.schedule?.cron)) {
        message.warning(t("cronJobs.oneShotEnableBlocked"));
      } else {
        message.success(
          nextEnabled ? t("common.enabled") : t("common.disabled"),
        );
      }
      return true;
    } catch (error) {
      console.error("Failed to toggle cron job", error);
      patchJobs(activeAgentId, (prev) =>
        prev.map((j) => (j.id === job.id ? job : j)),
      );
      message.error(t("cronJobs.operationFailed"));
      return false;
    }
  };

  const executeNow = async (jobId: string) => {
    const owner = ownerOf(jobs.find((j) => j.id === jobId));
    if (!activeAgentId || !owner) return false;
    try {
      await octopCronApi.runNow(owner, jobId);
      await fetchJobs({ soft: true });
      message.success(t("cronJobs.triggeredSuccess"));
      return true;
    } catch (error) {
      console.error("Failed to execute cron job", error);
      message.error(t("cronJobs.executeFailed"));
      return false;
    }
  };

  const listStale =
    Boolean(activeAgentId) &&
    jobsOwnerId != null &&
    jobsOwnerId !== activeAgentId;

  return {
    jobs,
    canManageJobs,
    loading,
    listRefreshing: refreshing,
    listStale,
    cronTimezone,
    activeAgentId,
    createJob,
    updateJob,
    deleteJob,
    toggleEnabled,
    executeNow,
    refetchJobs: (soft = true) => fetchJobs({ soft }),
    jobToFormValues,
  };
}
