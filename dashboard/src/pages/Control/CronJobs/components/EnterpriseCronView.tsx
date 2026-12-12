import { Dropdown, Select, Spin, Switch, Tooltip } from "antd";
import type { MenuProps } from "antd";
import {
  AlarmClock,
  AlertCircle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Lightbulb,
  MoreHorizontal,
  Newspaper,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import type { CronJobSpecOutput } from "../../../../api/types";
import { OctopEmptyMascot } from "../../../../components/EmptyState";
import { extractPromptFromJob } from "../cronDisplay";
import { formatTriggerText, lastRunStatusTag } from "../onceSchedule";
import type { CronTemplatePreset } from "./EnterpriseCronJobModal";
import styles from "./EnterpriseCronView.module.less";

type CronJob = CronJobSpecOutput;

const TEMPLATE_ICONS = [
  Newspaper,
  BookOpen,
  FileSpreadsheet,
  Lightbulb,
  CalendarClock,
  Sparkles,
];

interface EnterpriseCronViewProps {
  jobs: CronJob[];
  visibleJobs: CronJob[];
  loading: boolean;
  statusFilter: "all" | "enabled" | "disabled";
  onStatusFilterChange: (next: "all" | "enabled" | "disabled") => void;
  query: string;
  onQueryChange: (next: string) => void;
  scope: string;
  onScopeChange: (next: string) => void;
  allScopeValue: string;
  expertOptions: Array<{ value: string; label: string }>;
  expertNameOf: (job: CronJob) => string | null;
  onCreateBlank: () => void;
  onCreateFromTemplate: (preset: CronTemplatePreset) => void;
  onToggleEnabled: (job: CronJob) => void;
  onExecuteNow: (job: CronJob) => void;
  onEdit: (job: CronJob) => void;
  onDetail: (job: CronJob) => void;
  onDelete: (jobId: string) => void;
}

export function EnterpriseCronView({
  jobs,
  visibleJobs,
  loading,
  statusFilter,
  onStatusFilterChange,
  query,
  onQueryChange,
  scope,
  onScopeChange,
  allScopeValue,
  expertOptions,
  expertNameOf,
  onCreateBlank,
  onCreateFromTemplate,
  onToggleEnabled,
  onExecuteNow,
  onEdit,
  onDetail,
  onDelete,
}: EnterpriseCronViewProps) {
  const { t } = useTranslation();

  const templates: CronTemplatePreset[] = [
    {
      title: t(
        "enterpriseShell.cron.templates.aiNews.title",
        "每日 AI 新闻推送",
      ),
      desc: t(
        "enterpriseShell.cron.templates.aiNews.desc",
        "关注当天 AI 领域重要动态，汇总关键进展与来源链接",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.aiNews.prompt",
        "每天早上整理当天 AI 与大模型领域最重要的 5 条动态，提炼核心影响并附来源。",
      ),
      repeat: "daily",
      time: "09:00",
    },
    {
      title: t(
        "enterpriseShell.cron.templates.english.title",
        "每日 5 个英语单词",
      ),
      desc: t(
        "enterpriseShell.cron.templates.english.desc",
        "每天推荐 5 个职场高频实用词汇，含音标与例句",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.english.prompt",
        "每天推荐 5 个实用职场英语单词，输出词义、音标、例句和一条记忆小提示。",
      ),
      repeat: "daily",
      time: "08:30",
    },
    {
      title: t("enterpriseShell.cron.templates.weekly.title", "每周工作周报"),
      desc: t(
        "enterpriseShell.cron.templates.weekly.desc",
        "每周五汇总本周进展与待办，生成结构化周报草稿",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.weekly.prompt",
        "汇总本周工作记录与产出，按「本周完成 / 下周计划 / 风险阻塞」整理一份清晰周报。",
      ),
      repeat: "weekdays",
      time: "17:30",
    },
    {
      title: t(
        "enterpriseShell.cron.templates.meeting.title",
        "会议前准备提醒",
      ),
      desc: t(
        "enterpriseShell.cron.templates.meeting.desc",
        "在工作日早间帮你梳理当日议程、目标与待确认项",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.meeting.prompt",
        "帮我梳理今天的重点会议议程、需要提前准备的材料和关键决策点。",
      ),
      repeat: "weekdays",
      time: "09:00",
    },
    {
      title: t("enterpriseShell.cron.templates.why.title", "每日一个为什么"),
      desc: t(
        "enterpriseShell.cron.templates.why.desc",
        "每天抛出一个跨学科趣味问题，先提问再深度解答",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.why.prompt",
        "每天分享一个有趣且有深度的跨学科冷知识问题，用通俗精炼的语言讲清楚背后原理。",
      ),
      repeat: "daily",
      time: "12:30",
    },
    {
      title: t(
        "enterpriseShell.cron.templates.competitor.title",
        "行业竞品动态追踪",
      ),
      desc: t(
        "enterpriseShell.cron.templates.competitor.desc",
        "定期关注重点行业与竞品更新，提炼变化要点",
      ),
      prompt: t(
        "enterpriseShell.cron.templates.competitor.prompt",
        "检索本周 AI 效率工具与企业软件领域的新产品发布与功能更新，整理对比简报。",
      ),
      repeat: "weekly",
      time: "09:30",
    },
  ];

  const enabledCount = jobs.filter((j) => j.enabled).length;
  const pausedCount = jobs.length - enabledCount;
  const isEmpty = !loading && jobs.length === 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t("cronJobs.title", "定时任务")}</h1>
        <div className={styles.headerActions}>
          {expertOptions.length > 1 && (
            <Select
              size="middle"
              popupMatchSelectWidth={false}
              value={scope}
              onChange={onScopeChange}
              className={styles.expertFilter}
              options={[
                { value: allScopeValue, label: t("cronJobs.allExperts") },
                ...expertOptions,
              ]}
            />
          )}
          <button
            type="button"
            className={styles.createBtn}
            onClick={onCreateBlank}
          >
            <Plus size={15} strokeWidth={2.2} />
            <span>{t("enterpriseShell.cron.newBtn", "新建")}</span>
          </button>
        </div>
      </header>

      {loading && jobs.length === 0 ? (
        <div className={styles.loadingState}>
          <Spin />
        </div>
      ) : isEmpty ? (
        <div className={styles.emptyWrap}>
          <div className={styles.emptyHero}>
            <div className={styles.emptyMascot}>
              <OctopEmptyMascot />
            </div>
            <p className={styles.emptyLabel}>
              {t("enterpriseShell.cron.emptyTitle", "暂无定时任务")}
            </p>
          </div>

          <section className={styles.templateSection}>
            <h2 className={styles.templateHeading}>
              {t("enterpriseShell.cron.tryTemplates", "试试这些常用任务")}
            </h2>
            <div className={styles.templateGrid}>
              {templates.map((tpl, idx) => {
                const Icon = TEMPLATE_ICONS[idx % TEMPLATE_ICONS.length];
                return (
                  <button
                    key={tpl.title}
                    type="button"
                    className={styles.templateCard}
                    onClick={() => onCreateFromTemplate(tpl)}
                  >
                    <div className={styles.templateCardHead}>
                      <Icon
                        size={16}
                        strokeWidth={1.8}
                        className={styles.templateIcon}
                      />
                      <span className={styles.templateTitle}>{tpl.title}</span>
                    </div>
                    <p className={styles.templateDesc}>{tpl.desc}</p>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className={styles.listWrap}>
          <div className={styles.filterBar}>
            <div className={styles.filterPills} role="tablist">
              {(
                [
                  [
                    "all",
                    `${t("enterpriseShell.cron.filterAll", "全部")} (${
                      jobs.length
                    })`,
                  ],
                  [
                    "enabled",
                    `${t(
                      "enterpriseShell.cron.filterActive",
                      "进行中",
                    )} (${enabledCount})`,
                  ],
                  [
                    "disabled",
                    `${t(
                      "enterpriseShell.cron.filterPaused",
                      "已暂停",
                    )} (${pausedCount})`,
                  ],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === key}
                  className={cx(
                    styles.filterPill,
                    statusFilter === key && styles.filterPillActive,
                  )}
                  onClick={() => onStatusFilterChange(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className={styles.searchWrap}>
              <Search size={14} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder={t("cronJobs.searchPlaceholder", "搜索定时任务")}
              />
            </div>
          </div>

          {visibleJobs.length === 0 ? (
            <div className={styles.emptyHero}>
              <p className={styles.emptyLabel}>
                {t("cronJobs.noMatches", "没有匹配的定时任务")}
              </p>
            </div>
          ) : (
            <div className={styles.jobGrid}>
              {visibleJobs.map((job) => {
                const prompt = extractPromptFromJob(job);
                const triggerLabel = formatTriggerText(job.schedule?.cron, {
                  mail: t("cronJobs.form.agentlyNewMail"),
                  once: t("cronJobs.form.scheduleModeOnce"),
                });
                const expertName = expertNameOf(job);
                const meta =
                  (job.meta as Record<string, unknown> | undefined) ?? {};
                const lastStatus =
                  typeof meta.octop_last_status === "string"
                    ? meta.octop_last_status
                    : null;
                const lastError =
                  typeof meta.octop_last_error === "string"
                    ? meta.octop_last_error
                    : null;
                const statusTag = lastStatus
                  ? lastRunStatusTag(lastStatus)
                  : null;

                const moreMenu: MenuProps["items"] = [
                  {
                    key: "detail",
                    label: t("common.detail", "查看详情"),
                    icon: <Eye size={13} />,
                    onClick: () => onDetail(job),
                  },
                  {
                    key: "delete",
                    label: job.enabled ? (
                      <Tooltip
                        title={t(
                          "enterpriseShell.cron.disableBeforeDelete",
                          "请先关闭任务开关后再删除",
                        )}
                      >
                        <span>{t("common.delete", "删除")}</span>
                      </Tooltip>
                    ) : (
                      t("common.delete", "删除")
                    ),
                    icon: <Trash2 size={13} />,
                    danger: true,
                    disabled: Boolean(job.enabled),
                    onClick: () => onDelete(job.id),
                  },
                ];

                return (
                  <div key={job.id} className={styles.jobCard}>
                    <div className={styles.jobCardTop}>
                      <button
                        type="button"
                        className={styles.jobNameBtn}
                        onClick={() => onDetail(job)}
                      >
                        {job.name || job.id}
                      </button>
                      <div className={styles.jobCardTools}>
                        <Tooltip title={t("cronJobs.executeNow", "立即执行")}>
                          <button
                            type="button"
                            className={styles.jobToolBtn}
                            aria-label={t("cronJobs.executeNow", "立即执行")}
                            onClick={() => onExecuteNow(job)}
                          >
                            <Play size={14} strokeWidth={1.9} />
                          </button>
                        </Tooltip>
                        <Tooltip title={t("common.edit", "编辑")}>
                          <button
                            type="button"
                            className={styles.jobToolBtn}
                            aria-label={t("common.edit", "编辑")}
                            onClick={() => onEdit(job)}
                          >
                            <Pencil size={14} strokeWidth={1.9} />
                          </button>
                        </Tooltip>
                        <Dropdown
                          menu={{ items: moreMenu }}
                          trigger={["click"]}
                        >
                          <button
                            type="button"
                            className={styles.jobToolBtn}
                            aria-label={t("common.more", "更多")}
                          >
                            <MoreHorizontal size={15} strokeWidth={1.9} />
                          </button>
                        </Dropdown>
                        <Switch
                          size="small"
                          checked={Boolean(job.enabled)}
                          onChange={() => onToggleEnabled(job)}
                        />
                      </div>
                    </div>

                    <p className={styles.jobPrompt}>{prompt || "—"}</p>

                    <div className={styles.jobCardFoot}>
                      <span className={styles.jobSchedule}>
                        <AlarmClock size={13} strokeWidth={1.8} />
                        <span>{triggerLabel}</span>
                      </span>
                      <div className={styles.jobCardFootMeta}>
                        {statusTag ? (
                          <Tooltip title={lastError || undefined}>
                            <span
                              className={cx(
                                styles.jobStatusBadge,
                                statusTag.color === "success" &&
                                  styles.jobStatusOk,
                                statusTag.color === "error" &&
                                  styles.jobStatusError,
                                statusTag.color === "warning" &&
                                  styles.jobStatusWarn,
                              )}
                            >
                              {statusTag.color === "success" ? (
                                <CheckCircle2 size={11} strokeWidth={2.2} />
                              ) : (
                                <AlertCircle size={11} strokeWidth={2.2} />
                              )}
                              <span>{t(statusTag.labelKey)}</span>
                            </span>
                          </Tooltip>
                        ) : null}
                        {expertName ? (
                          <span className={styles.jobExpert}>{expertName}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
