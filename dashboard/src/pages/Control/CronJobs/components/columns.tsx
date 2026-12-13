import { Button, Dropdown, Switch, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { MenuProps } from "antd";
import type { CronJobSpecOutput } from "../../../../api/types";
import { MoreHorizontal } from "lucide-react";
import { TFunction } from "i18next";
import ExpertAgentAvatar from "../../../Chat/components/ExpertAgentAvatar";
import { formatCronTimestamp } from "../cronDisplay";
import { describeCron } from "../describeCron";
import {
  formatOnceWallClock,
  isOnceTrigger,
  lastRunStatusTag,
  oneShotPhase,
  oneShotPhaseLabelKey,
  onceRunAtFromTrigger,
} from "../onceSchedule";
import styles from "../index.module.less";

type CronJob = CronJobSpecOutput;

export interface CronJobExpert {
  name: string;
  icon_url?: string | null;
  icon_name?: string | null;
  color?: string | null;
}

interface ColumnHandlers {
  onDetail: (job: CronJob) => void;
  onToggleEnabled: (job: CronJob) => void;
  onExecuteNow: (job: CronJob) => void;
  onOpenRuns: (job: CronJob) => void;
  onEdit: (job: CronJob) => void;
  onDelete: (jobId: string) => void;
  t: TFunction;
  timeZone: string;
  /** The expert a job belongs to. */
  expertOf: (job: CronJob) => CronJobExpert | null;
  /** Pin leading/trailing columns (disable on narrow screens). */
  stickyColumns?: boolean;
}

/** Last-run status → `is-badge` modifier. */
const STATUS_BADGE: Record<"success" | "error" | "warning", string> = {
  success: "is-badge--success",
  error: "is-badge--danger",
  warning: "is-badge--warning",
};

function metaOf(record: CronJob): Record<string, unknown> {
  return (record.meta as Record<string, unknown> | undefined) ?? {};
}

function typeBadge(record: CronJob, t: TFunction): [string, string] {
  const trigger = record.schedule?.cron ?? "";
  if (trigger.startsWith("agently:")) {
    return [t("cronJobs.form.agentlyNewMail"), ""];
  }
  if (isOnceTrigger(trigger)) {
    return [t("cronJobs.form.scheduleModeOnce"), ""];
  }
  if (record.task_type === "script") {
    return [t("cronJobs.form.taskTypeScriptShort"), "is-badge--info"];
  }
  if (record.task_type === "text") {
    return [t("cronJobs.form.taskTypeTextShort"), ""];
  }
  return [t("cronJobs.form.taskTypeAgentShort"), "is-badge--brand"];
}

export const createColumns = (
  handlers: ColumnHandlers,
): ColumnsType<CronJob> => {
  const sticky = handlers.stickyColumns !== false;
  return [
    {
      title: handlers.t("cronJobs.col.name"),
      dataIndex: "name",
      key: "name",
      width: 180,
      fixed: sticky ? "left" : undefined,
      ellipsis: true,
      onHeaderCell: () => ({ style: { paddingLeft: 16 } }),
      render: (name: string, record: CronJob) => {
        const text = name?.trim() || record.id;
        return (
          <Tooltip title={text}>
            <button
              type="button"
              className={styles.nameCellButton}
              onClick={() => handlers.onDetail(record)}
            >
              {text}
            </button>
          </Tooltip>
        );
      },
    },
    {
      title: handlers.t("cronJobs.col.expert"),
      key: "expert",
      width: 150,
      ellipsis: true,
      render: (_: unknown, record: CronJob) => {
        const expert = handlers.expertOf(record);
        return expert ? (
          <span className={styles.expertCell}>
            <ExpertAgentAvatar
              iconName={expert.icon_name}
              iconUrl={expert.icon_url}
              color={expert.color}
              size={18}
              iconSize={11}
            />
            <span className={styles.expertCellName}>{expert.name}</span>
          </span>
        ) : (
          <span className={styles.mutedCell}>—</span>
        );
      },
    },
    {
      title: handlers.t("cronJobs.col.taskType"),
      key: "task_type",
      width: 110,
      render: (_: unknown, record: CronJob) => {
        const [label, tone] = typeBadge(record, handlers.t);
        return <span className={`is-badge ${tone}`}>{label}</span>;
      },
    },
    {
      title: handlers.t("cronJobs.col.schedule"),
      dataIndex: ["schedule", "cron"],
      key: "trigger",
      width: 180,
      render: (trigger: string) => {
        if (!trigger) return <span className={styles.mutedCell}>—</span>;
        if (trigger.startsWith("agently:")) {
          return <span>{handlers.t("cronJobs.form.agentlyNewMail")}</span>;
        }
        if (isOnceTrigger(trigger)) {
          return (
            <span>{formatOnceWallClock(onceRunAtFromTrigger(trigger))}</span>
          );
        }
        const desc = describeCron(trigger, handlers.t);
        return (
          <div className={styles.scheduleCell}>
            <code className={styles.triggerCode}>{trigger}</code>
            {desc ? <span className={styles.scheduleDesc}>{desc}</span> : null}
          </div>
        );
      },
    },
    {
      title: handlers.t("cronJobs.col.lastRunAt"),
      key: "last_run_at",
      width: 150,
      render: (_: unknown, record: CronJob) => {
        const ts = metaOf(record).octop_last_run_at;
        return (
          <span className={styles.timeCell}>
            {formatCronTimestamp(
              typeof ts === "number" ? ts : null,
              handlers.timeZone,
            )}
          </span>
        );
      },
    },
    {
      title: handlers.t("cronJobs.col.lastStatus"),
      key: "last_status",
      width: 100,
      render: (_: unknown, record: CronJob) => {
        const meta = metaOf(record);
        const status = meta.octop_last_status;
        const lastError =
          typeof meta.octop_last_error === "string"
            ? meta.octop_last_error
            : null;
        if (typeof status !== "string" || !status) {
          return <span className={styles.mutedCell}>—</span>;
        }
        const known = lastRunStatusTag(status);
        const tag = (
          <span
            className={`is-badge is-badge--dot ${
              known ? STATUS_BADGE[known.color] : ""
            }`}
          >
            {known ? handlers.t(known.labelKey) : status}
          </span>
        );
        if ((status === "error" || status === "skipped") && lastError) {
          return <Tooltip title={lastError}>{tag}</Tooltip>;
        }
        return tag;
      },
    },
    {
      title: handlers.t("cronJobs.col.enabledSwitch"),
      dataIndex: "enabled",
      key: "enabled",
      width: 72,
      render: (enabled: boolean, record: CronJob) => {
        const meta = metaOf(record);
        const lastStatus =
          typeof meta.octop_last_status === "string"
            ? meta.octop_last_status
            : null;
        const phase = oneShotPhase(record.schedule?.cron, enabled, lastStatus);
        const label = phase
          ? handlers.t(oneShotPhaseLabelKey(phase))
          : enabled
          ? handlers.t("common.enabled")
          : handlers.t("common.disabled");
        return (
          <Tooltip title={label}>
            <Switch
              size="small"
              checked={enabled}
              aria-label={label}
              onChange={() => handlers.onToggleEnabled(record)}
            />
          </Tooltip>
        );
      },
    },
    {
      title: handlers.t("cronJobs.action"),
      key: "action",
      width: 160,
      fixed: sticky ? "right" : undefined,
      className: styles.actionCell,
      render: (_: unknown, record: CronJob) => {
        const menuItems: MenuProps["items"] = [
          {
            key: "detail",
            label: handlers.t("cronJobs.viewDetail"),
            onClick: () => handlers.onDetail(record),
          },
          {
            key: "runs",
            label: handlers.t("cronJobs.runs.open"),
            onClick: () => handlers.onOpenRuns(record),
          },
          {
            key: "edit",
            label: handlers.t("common.edit"),
            disabled: record.enabled,
            onClick: () => handlers.onEdit(record),
          },
          {
            key: "delete",
            label: handlers.t("common.delete"),
            disabled: record.enabled,
            danger: true,
            onClick: () => handlers.onDelete(record.id),
          },
        ];

        return (
          <div className={styles.tableActionGroup}>
            <Button size="small" onClick={() => handlers.onExecuteNow(record)}>
              {handlers.t("cronJobs.executeNow")}
            </Button>
            <Dropdown menu={{ items: menuItems }} placement="bottomRight">
              <Button
                type="text"
                size="small"
                aria-label={handlers.t("common.more", "更多")}
                icon={<MoreHorizontal size={14} />}
              />
            </Dropdown>
          </div>
        );
      },
    },
  ];
};
