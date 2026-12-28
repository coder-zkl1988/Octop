import { Form } from "@octop/ui";
import { useState, useEffect, useMemo } from "react";
import {
  Button,
  Card,
  Empty,
  Input,
  Segmented,
  Select,
  Spin,
  Alert,
} from "antd";
import { AlertTriangle, Plus, RefreshCw, Search } from "lucide-react";
import type { CronJobSpecOutput } from "../../../api/types";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import cx from "classnames";
import { setPendingPrefillText } from "../../Chat/hooks/chatStore";
import {
  createColumns,
  CronJobCard,
  ExecuteNowModal,
  JobDrawer,
  JobDetailDrawer,
  RunHistoryDrawer,
  useCronJobs,
} from "./components";
import { ALL_EXPERTS, jobAgentId } from "./useCronJobs";
import type { CronJobFormValues } from "./useCronJobs";
import { extractPromptFromJob } from "./cronDisplay";
import { useCardTableView } from "../../../hooks/useCardTableView";
import { showConfirmModal } from "../../../utils/confirmModal";
import { OctopEmptyMascot } from "../../../components/EmptyState";
import { ResizableTable } from "../../../components/ResizableTable";
import PageShell from "../../../layouts/PageShell";
import { useAgent } from "../../../context/AgentContext";
import { ownedExperts } from "../../../utils/sharedExpert";
import { taskExampleColumns } from "./taskExamples";
import { useTaskExamples } from "./useTaskExamples";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { EnterpriseCronView } from "./components/EnterpriseCronView";
import {
  EnterpriseCronJobModal,
  type CronTemplatePreset,
} from "./components/EnterpriseCronJobModal";
import styles from "./index.module.less";

type CronJob = CronJobSpecOutput;
type TaskTypeFilter = "all" | "agent" | "text" | "script";

interface CronJobsEmptyStateProps {
  onCreate: () => void;
  onSuggestionClick: (text: string) => void;
  suggestions: string[];
}

function CronJobsEmptyState({
  onCreate,
  onSuggestionClick,
  suggestions,
}: CronJobsEmptyStateProps) {
  const { t } = useTranslation();

  return (
    <div className={styles.emptyState}>
      <div className={styles.emptyStateIcon}>
        <OctopEmptyMascot />
      </div>
      <h2 className={styles.emptyStateTitle}>{t("cronJobs.noJobs")}</h2>
      <p className={styles.emptyStateDesc}>{t("cronJobs.noJobsDesc")}</p>
      {suggestions.length > 0 ? (
        <div
          className={cx(
            styles.emptyStateSuggestions,
            taskExampleColumns(suggestions.length) === 2 &&
              styles.emptyStateSuggestionsCols2,
          )}
        >
          {suggestions.map((text, i) => (
            <button
              key={i}
              type="button"
              className={styles.emptyStateSuggestionItem}
              title={text}
              onClick={() => onSuggestionClick(text)}
            >
              <span className={styles.emptyStateSuggestionText}>{text}</span>
              <span className={styles.emptyStateSuggestionArrow}>→</span>
            </button>
          ))}
        </div>
      ) : null}
      <Button
        type="primary"
        onClick={onCreate}
        className={styles.emptyStateCreateBtn}
      >
        + {t("cronJobs.createJob")}
      </Button>
    </div>
  );
}

function CronJobsPage() {
  const { t } = useTranslation();
  const { isMobile } = useCardTableView("table");
  const navigate = useNavigate();
  const { agents, activeAgentId } = useAgent();
  const [scope, setScope] = useState<string>(ALL_EXPERTS);
  const manageableExperts = ownedExperts(agents);
  const isAll = scope === ALL_EXPERTS;
  // Where 创建定时任务 lands in 全部专家: the current expert when it is one of
  // mine, otherwise my first expert. The drawer lets the user change it.
  const defaultTarget = isAll
    ? (manageableExperts.find((agent) => agent.agent_id === activeAgentId)
        ?.agent_id ??
      manageableExperts[0]?.agent_id ??
      null)
    : scope;
  const [drawerAgentId, setDrawerAgentId] = useState<string | null>(null);
  const scopeAgent = isAll
    ? undefined
    : agents.find((agent) => agent.agent_id === scope);
  const taskExamples = useTaskExamples(defaultTarget);
  const {
    jobs,
    canManageJobs,
    loading,
    listRefreshing,
    listStale,
    cronTimezone,
    createJob,
    updateJob,
    deleteJob,
    toggleEnabled,
    executeNow,
    jobToFormValues,
    refetchJobs,
  } = useCronJobs(scope);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [enterpriseModalOpen, setEnterpriseModalOpen] = useState(false);
  const [templatePreset, setTemplatePreset] =
    useState<CronTemplatePreset | null>(null);
  const [editingJob, setEditingJob] = useState<CronJobFormValues | null>(null);
  const enterpriseShell = isEnterpriseDesktopShell();
  const [form] = Form.useForm<CronJobFormValues>();
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    "all" | "enabled" | "disabled"
  >("all");
  const [query, setQuery] = useState("");

  // Detail drawer state
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [detailJob, setDetailJob] = useState<CronJob | null>(null);
  const [runsJob, setRunsJob] = useState<CronJob | null>(null);

  // Execute-now confirmation
  const [executingJob, setExecutingJob] = useState<CronJob | null>(null);
  const [executing, setExecuting] = useState(false);
  const [taskTypeFilter, setTaskTypeFilter] = useState<TaskTypeFilter>("all");

  // Close transient UI when switching experts — avoid dangling drawers
  // tied to the previous agent's jobs.
  useEffect(() => {
    setDrawerOpen(false);
    setEditingJob(null);
    setDetailDrawerOpen(false);
    setDetailJob(null);
    setRunsJob(null);
    setExecutingJob(null);
    setTaskTypeFilter("all");
  }, [scope]);

  // A picked expert that is no longer mine falls back to 全部专家.
  useEffect(() => {
    if (!isAll && !ownedExperts(agents).some((a) => a.agent_id === scope)) {
      setScope(ALL_EXPERTS);
    }
  }, [agents, isAll, scope]);

  const handleDetail = (job: CronJob) => {
    setDetailJob(job);
    setDetailDrawerOpen(true);
  };

  const handleDetailClose = () => {
    setDetailDrawerOpen(false);
    setDetailJob(null);
  };

  // Keep detail drawer in sync after list refresh (e.g. run-now).
  useEffect(() => {
    if (!detailDrawerOpen || !detailJob) return;
    const fresh = jobs.find((j) => j.id === detailJob.id);
    if (fresh) setDetailJob(fresh);
  }, [jobs, detailDrawerOpen, detailJob]);

  const handleCreate = () => {
    setEditingJob(null);
    setTemplatePreset(null);
    setDrawerAgentId(defaultTarget);
    form.resetFields();
    if (enterpriseShell) {
      setEnterpriseModalOpen(true);
    } else {
      setDrawerOpen(true);
    }
  };

  const handleCreateFromTemplate = (preset: CronTemplatePreset) => {
    setEditingJob(null);
    setTemplatePreset(preset);
    setDrawerAgentId(defaultTarget);
    setEnterpriseModalOpen(true);
  };

  const handleSuggestionClick = (text: string) => {
    setPendingPrefillText(text);
    navigate("/chat", { state: { prefillInput: text } });
  };

  const handleEdit = (job: CronJob) => {
    const formValues = jobToFormValues(job, cronTimezone);
    setEditingJob(formValues);
    setTemplatePreset(null);
    setDrawerAgentId(jobAgentId(job) ?? (isAll ? null : scope));
    // Mail-triggered ("agently:") and script tasks carry settings not exposed
    // in the simplified modal; open the full JobDrawer so editing preserves them.
    const needsAdvancedDrawer =
      formValues._scheduleMode === "agently" ||
      formValues.task_type === "script";
    if (enterpriseShell && !needsAdvancedDrawer) {
      setEnterpriseModalOpen(true);
    } else {
      setDrawerOpen(true);
    }
  };

  const handleDelete = (jobId: string) => {
    showConfirmModal(
      {
        title: t("cronJobs.confirmDelete"),
        content: t("cronJobs.deleteConfirm"),
        okText: t("common.delete"),
        okType: "primary",
        cancelText: t("common.cancel"),
        onOk: async () => {
          await deleteJob(jobId);
        },
      },
      { isMobile },
    );
  };

  const handleToggleEnabled = async (job: CronJob) => {
    await toggleEnabled(job);
  };

  const handleExecuteNow = async (job: CronJob) => {
    setExecutingJob(job);
  };

  const handleExecuteNowConfirm = async () => {
    if (!executingJob) return;
    setExecuting(true);
    try {
      await executeNow(executingJob.id);
      setExecutingJob(null);
    } finally {
      setExecuting(false);
    }
  };

  const handleExecuteNowCancel = () => {
    if (executing) return;
    setExecutingJob(null);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refetchJobs(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleDrawerClose = () => {
    setDrawerOpen(false);
    setEditingJob(null);
  };

  const handleSubmit = async (values: CronJobFormValues) => {
    let success = false;
    if (editingJob?.id) {
      success = await updateJob(editingJob.id, values);
    } else {
      success = drawerAgentId ? await createJob(drawerAgentId, values) : false;
    }
    if (success) {
      setDrawerOpen(false);
      setEnterpriseModalOpen(false);
      setEditingJob(null);
      setTemplatePreset(null);
    }
  };

  const columns = createColumns({
    onDetail: handleDetail,
    onToggleEnabled: handleToggleEnabled,
    onExecuteNow: handleExecuteNow,
    onOpenRuns: setRunsJob,
    onEdit: handleEdit,
    onDelete: handleDelete,
    t,
    timeZone: cronTimezone,
    expertOf: (job) => {
      const id = jobAgentId(job) ?? (isAll ? null : scope);
      const agent = agents.find((item) => item.agent_id === id);
      return agent
        ? {
            name: agent.name,
            icon_url: agent.icon_url,
            icon_name: agent.icon_name,
            color: agent.color,
          }
        : null;
    },
    stickyColumns: !isMobile,
  });

  const enabledCount = jobs.filter((job) => job.enabled).length;
  const visibleJobs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter === "enabled" && !job.enabled) return false;
      if (statusFilter === "disabled" && job.enabled) return false;
      if (taskTypeFilter !== "all") {
        const normalized =
          job.task_type === "text" || job.task_type === "script"
            ? job.task_type
            : "agent";
        if (normalized !== taskTypeFilter) return false;
      }
      if (!needle) return true;
      if ((job.name || job.id).toLowerCase().includes(needle)) return true;
      return (
        enterpriseShell &&
        extractPromptFromJob(job).toLowerCase().includes(needle)
      );
    });
  }, [enterpriseShell, jobs, query, statusFilter, taskTypeFilter]);
  const drawerAgent = drawerAgentId
    ? agents.find((agent) => agent.agent_id === drawerAgentId)
    : undefined;
  const drawerScriptSupported =
    drawerAgent?.script_cron_supported ??
    (drawerAgent?.kind !== "managed" && drawerAgent?.kind !== "team");
  const runsAgentId =
    (runsJob ? jobAgentId(runsJob) : null) ?? (isAll ? activeAgentId : scope);
  const failedNotes = jobs.flatMap((job) => {
    const meta = (job.meta as Record<string, unknown> | undefined) ?? {};
    const error = meta.octop_last_error;
    return meta.octop_last_status === "error" && typeof error === "string"
      ? [{ id: job.id, name: job.name || job.id, error }]
      : [];
  });
  const subtitle = t("cronJobs.subtitleTz", { tz: cronTimezone });
  const expertOptions = manageableExperts.map((agent) => ({
    value: agent.agent_id,
    label: agent.name,
  }));
  const expertPicker = (
    <Select
      className={styles.expertSelect}
      popupMatchSelectWidth={false}
      value={scope}
      onChange={setScope}
      aria-label={t("cronJobs.col.expert")}
      options={[
        { value: ALL_EXPERTS, label: t("cronJobs.allExperts") },
        ...expertOptions,
      ]}
    />
  );
  const drawerExpertPicker =
    isAll && !editingJob ? (
      <Select
        value={drawerAgentId ?? undefined}
        onChange={setDrawerAgentId}
        aria-label={t("cronJobs.form.expert")}
        options={expertOptions}
        style={{ width: "100%" }}
      />
    ) : null;

  // Shared experts are not a task scope: with no expert of my own there is
  // nothing to list.
  if (!canManageJobs) {
    return (
      <PageShell title={t("cronJobs.title")} subtitle={subtitle} bare>
        <div className={styles.taskToolbar}>
          <div className={styles.taskToolbarEnd}>{expertPicker}</div>
        </div>
        <Card>
          <Empty description={t("cronJobs.noAgentSelected")} />
        </Card>
      </PageShell>
    );
  }

  // Keep list shell stable across expert switches, but do NOT show the
  // table/card toolbar when there's nothing to manage (empty already has CTAs).
  const contentBusy = listRefreshing || refreshing || listStale;
  const showList = jobs.length > 0;
  const showEmpty = !loading && !listStale && jobs.length === 0;
  const showBodySpinner = loading || (contentBusy && !showList && !showEmpty);
  const showToolbar = showList;

  if (enterpriseShell) {
    return (
      <>
        <EnterpriseCronView
          jobs={jobs}
          visibleJobs={visibleJobs}
          loading={showBodySpinner}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          query={query}
          onQueryChange={setQuery}
          scope={scope}
          onScopeChange={setScope}
          allScopeValue={ALL_EXPERTS}
          expertOptions={expertOptions}
          expertNameOf={(job) => {
            const id = jobAgentId(job) ?? (isAll ? null : scope);
            return agents.find((item) => item.agent_id === id)?.name ?? null;
          }}
          onCreateBlank={handleCreate}
          onCreateFromTemplate={handleCreateFromTemplate}
          onToggleEnabled={handleToggleEnabled}
          onExecuteNow={handleExecuteNow}
          onEdit={handleEdit}
          onDetail={handleDetail}
          onDelete={handleDelete}
        />

        <EnterpriseCronJobModal
          open={enterpriseModalOpen}
          editingJob={editingJob}
          templatePreset={templatePreset}
          agentId={drawerAgentId}
          expertOptions={expertOptions}
          onAgentChange={setDrawerAgentId}
          cronTimezone={cronTimezone}
          onClose={() => {
            setEnterpriseModalOpen(false);
            setEditingJob(null);
            setTemplatePreset(null);
          }}
          onSubmit={handleSubmit}
          onOpenAdvanced={() => {
            setEnterpriseModalOpen(false);
            setDrawerOpen(true);
          }}
        />

        <JobDrawer
          open={drawerOpen}
          editingJob={editingJob}
          activeAgentId={drawerAgentId}
          expertPicker={drawerExpertPicker}
          scriptSupported={drawerScriptSupported}
          cronTimezone={cronTimezone}
          form={form}
          onClose={handleDrawerClose}
          onSubmit={handleSubmit}
        />

        <JobDetailDrawer
          open={detailDrawerOpen}
          job={detailJob}
          timeZone={cronTimezone}
          onClose={handleDetailClose}
          onOpenRuns={setRunsJob}
        />

        <RunHistoryDrawer
          open={runsJob !== null}
          job={runsJob}
          agentId={runsAgentId}
          timeZone={cronTimezone}
          onClose={() => setRunsJob(null)}
        />

        <ExecuteNowModal
          open={executingJob !== null}
          job={executingJob}
          loading={executing}
          onCancel={handleExecuteNowCancel}
          onConfirm={handleExecuteNowConfirm}
        />
      </>
    );
  }

  return (
    <PageShell
      title={t("cronJobs.title")}
      subtitle={subtitle}
      bare
      actions={
        <>
          <Button
            icon={<RefreshCw size={14} />}
            loading={refreshing || listRefreshing || listStale}
            onClick={() => void handleRefresh()}
          >
            {t("common.refresh")}
          </Button>
          <Button
            type="primary"
            className="is-cta"
            icon={<Plus size={14} />}
            onClick={handleCreate}
            disabled={listStale}
          >
            {t("cronJobs.createJob")}
          </Button>
        </>
      }
    >
      {scopeAgent?.bridge ? (
        <Alert
          type="info"
          showIcon
          message={t("chat.remoteExpert.editBanner")}
          description={t("chat.remoteExpert.editTasks")}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <div className={styles.taskToolbar}>
        {showToolbar ? (
          <div className={styles.taskTabs} role="tablist">
            {(
              [
                ["all", t("cronJobs.filterAll", { count: jobs.length })],
                [
                  "enabled",
                  t("cronJobs.filterEnabled", { count: enabledCount }),
                ],
                [
                  "disabled",
                  t("cronJobs.filterDisabled", {
                    count: jobs.length - enabledCount,
                  }),
                ],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusFilter === key}
                className={cx(
                  styles.taskTab,
                  statusFilter === key && styles.taskTabActive,
                )}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
            <Segmented
              size="small"
              value={taskTypeFilter}
              onChange={(v) => setTaskTypeFilter(v as TaskTypeFilter)}
              options={[
                { value: "all", label: t("cronJobs.filterTypeAll") },
                { value: "agent", label: t("cronJobs.filterAgent") },
                { value: "text", label: t("cronJobs.filterText") },
                { value: "script", label: t("cronJobs.filterScript") },
              ]}
            />
            {contentBusy ? (
              <span className={styles.refreshHint}>
                {listStale ? t("cronJobs.loadingJobs") : t("cronJobs.syncing")}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className={styles.taskToolbarEnd}>
          {showToolbar ? (
            <Input
              allowClear
              className={styles.taskSearch}
              prefix={<Search size={16} aria-hidden />}
              placeholder={t("cronJobs.searchPlaceholder")}
              aria-label={t("cronJobs.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : null}
          {expertPicker}
        </div>
      </div>

      {showBodySpinner ? (
        <div className={styles.firstLoad}>
          <Spin />
        </div>
      ) : showEmpty ? (
        <CronJobsEmptyState
          onCreate={handleCreate}
          onSuggestionClick={handleSuggestionClick}
          suggestions={taskExamples}
        />
      ) : (
        <div
          className={cx(styles.listShell, contentBusy && styles.listShellBusy)}
        >
          {contentBusy ? (
            <div className={styles.listBusyBar} aria-hidden>
              <Spin size="small" />
            </div>
          ) : null}
          {isMobile ? (
            visibleJobs.length === 0 ? (
              <div className={styles.filterEmpty}>
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t("cronJobs.noMatches")}
                />
              </div>
            ) : (
              <div className={styles.cardGrid}>
                {visibleJobs.map((job) => (
                  <CronJobCard
                    key={job.id}
                    job={job}
                    timeZone={cronTimezone}
                    onToggleEnabled={handleToggleEnabled}
                    onExecuteNow={handleExecuteNow}
                    onOpenRuns={setRunsJob}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            )
          ) : (
            <ResizableTable
              className={styles.cronTable}
              columns={columns}
              dataSource={visibleJobs}
              rowKey="id"
              size="middle"
              tableLayout="fixed"
              scroll={{ x: 1102 }}
              storageKey="cron-jobs-table-widths-v3"
              minWidth={72}
              locale={{ emptyText: t("cronJobs.noMatches") }}
              pagination={
                visibleJobs.length > 10
                  ? {
                      pageSize: 10,
                      showSizeChanger: false,
                      showTotal: (total) =>
                        t("cronJobs.totalItems", { count: total }),
                    }
                  : false
              }
            />
          )}
          {failedNotes.map((note) => (
            <div key={note.id} className={styles.failNote} role="note">
              <AlertTriangle size={15} aria-hidden />
              <span>
                {t("cronJobs.lastFailedNote", {
                  name: note.name,
                  error: note.error,
                })}
              </span>
            </div>
          ))}
        </div>
      )}

      <JobDrawer
        open={drawerOpen}
        editingJob={editingJob}
        activeAgentId={drawerAgentId}
        expertPicker={drawerExpertPicker}
        scriptSupported={drawerScriptSupported}
        cronTimezone={cronTimezone}
        form={form}
        onClose={handleDrawerClose}
        onSubmit={handleSubmit}
      />

      <JobDetailDrawer
        open={detailDrawerOpen}
        job={detailJob}
        timeZone={cronTimezone}
        onClose={handleDetailClose}
        onOpenRuns={setRunsJob}
      />

      <RunHistoryDrawer
        open={runsJob !== null}
        job={runsJob}
        agentId={runsAgentId}
        timeZone={cronTimezone}
        onClose={() => setRunsJob(null)}
      />

      <ExecuteNowModal
        open={executingJob !== null}
        job={executingJob}
        loading={executing}
        onCancel={handleExecuteNowCancel}
        onConfirm={handleExecuteNowConfirm}
      />
    </PageShell>
  );
}

export default CronJobsPage;
