import { useEffect, useState } from "react";
import { DatePicker, Input, Modal, Select, TimePicker } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import cx from "classnames";
import {
  ChevronDown,
  Folder,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useEnterpriseSettingsModal } from "../../../../enterprise/SettingsModalContext";
import type { CronJobFormValues } from "../useCronJobs";
import { defaultOnceRunAt } from "../onceSchedule";
import { CRON_NAME_MAX_LEN, CRON_PROMPT_MAX_LEN } from "../constants";
import styles from "./EnterpriseCronView.module.less";

export interface CronTemplatePreset {
  title: string;
  desc: string;
  prompt: string;
  repeat: RepeatKind;
  time: string; // HH:mm
}

export type RepeatKind =
  | "daily"
  | "weekdays"
  | "weekly"
  | "hourly"
  | "once"
  | "custom";

function parseRepeatAndTime(cron?: string): {
  repeat: RepeatKind;
  time: Dayjs;
  customCron: string;
} {
  const fallback = dayjs().hour(9).minute(0).second(0);
  const raw = (cron ?? "").trim();
  const parts = raw.split(/\s+/);
  if (parts.length !== 5) {
    return { repeat: "daily", time: fallback, customCron: raw || "0 9 * * *" };
  }
  const [min, hour, dom, mon, dow] = parts;
  const mNum = Number(min);
  const hNum = Number(hour);
  if (
    min === "0" &&
    hour === "*" &&
    dom === "*" &&
    mon === "*" &&
    dow === "*"
  ) {
    return { repeat: "hourly", time: fallback, customCron: raw };
  }
  if (
    Number.isInteger(mNum) &&
    Number.isInteger(hNum) &&
    mNum >= 0 &&
    mNum <= 59 &&
    hNum >= 0 &&
    hNum <= 23 &&
    dom === "*" &&
    mon === "*"
  ) {
    const t = dayjs().hour(hNum).minute(mNum).second(0);
    if (dow === "*") return { repeat: "daily", time: t, customCron: raw };
    if (dow === "1-5") return { repeat: "weekdays", time: t, customCron: raw };
    if (/^[0-6]$/.test(dow))
      return { repeat: "weekly", time: t, customCron: raw };
  }
  return { repeat: "custom", time: fallback, customCron: raw };
}

function buildCronExpr(
  repeat: RepeatKind,
  time: Dayjs | null,
  customCron: string,
): string {
  const m = time ? time.minute() : 0;
  const h = time ? time.hour() : 9;
  switch (repeat) {
    case "daily":
      return `${m} ${h} * * *`;
    case "weekdays":
      return `${m} ${h} * * 1-5`;
    case "weekly":
      return `${m} ${h} * * 1`;
    case "hourly":
      return `${m} * * * *`;
    case "once":
      return "";
    case "custom":
      return customCron.trim() || "0 9 * * *";
  }
}

interface EnterpriseCronJobModalProps {
  open: boolean;
  editingJob: CronJobFormValues | null;
  templatePreset: CronTemplatePreset | null;
  agentId: string | null;
  expertOptions: Array<{ value: string; label: string }>;
  onAgentChange: (id: string) => void;
  cronTimezone: string;
  onClose: () => void;
  onSubmit: (values: CronJobFormValues) => Promise<void> | void;
  onOpenAdvanced: () => void;
}

export function EnterpriseCronJobModal({
  open,
  editingJob,
  templatePreset,
  agentId,
  expertOptions,
  onAgentChange,
  cronTimezone,
  onClose,
  onSubmit,
  onOpenAdvanced,
}: EnterpriseCronJobModalProps) {
  const { t } = useTranslation();
  const { openSettings } = useEnterpriseSettingsModal();
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [repeat, setRepeat] = useState<RepeatKind>("daily");
  const [time, setTime] = useState<Dayjs | null>(() =>
    dayjs().hour(9).minute(0).second(0),
  );
  const [onceRunAt, setOnceRunAt] = useState<Dayjs | null>(() =>
    dayjs(defaultOnceRunAt(cronTimezone)),
  );
  const [customCron, setCustomCron] = useState("0 9 * * *");
  const [allowAll, setAllowAll] = useState(false);
  const [freshThread, setFreshThread] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingJob) {
      setName(editingJob.name || "");
      setPrompt(editingJob.prompt || "");
      if (editingJob._scheduleMode === "once") {
        setRepeat("once");
        const parsedOnce = editingJob.run_at
          ? dayjs(editingJob.run_at)
          : dayjs(defaultOnceRunAt(cronTimezone));
        setOnceRunAt(
          parsedOnce.isValid()
            ? parsedOnce
            : dayjs(defaultOnceRunAt(cronTimezone)),
        );
        setTime(dayjs().hour(9).minute(0).second(0));
        setCustomCron("0 9 * * *");
      } else {
        const parsed = parseRepeatAndTime(editingJob.schedule?.cron);
        setRepeat(parsed.repeat);
        setTime(parsed.time);
        setCustomCron(parsed.customCron);
        setOnceRunAt(dayjs(defaultOnceRunAt(cronTimezone)));
      }
      setAllowAll(Boolean(editingJob.allow_all));
      setFreshThread(Boolean(editingJob.fresh_thread));
    } else if (templatePreset) {
      setName(templatePreset.title);
      setPrompt(templatePreset.prompt);
      setRepeat(templatePreset.repeat);
      const [hh, mm] = templatePreset.time.split(":").map(Number);
      setTime(
        dayjs()
          .hour(Number.isFinite(hh) ? hh : 9)
          .minute(Number.isFinite(mm) ? mm : 0)
          .second(0),
      );
      setOnceRunAt(dayjs(defaultOnceRunAt(cronTimezone)));
      setCustomCron(
        buildCronExpr(
          templatePreset.repeat,
          dayjs()
            .hour(Number.isFinite(hh) ? hh : 9)
            .minute(Number.isFinite(mm) ? mm : 0),
          "0 9 * * *",
        ),
      );
      setAllowAll(false);
      setFreshThread(true);
    } else {
      setName("");
      setPrompt("");
      setRepeat("daily");
      setTime(dayjs().hour(9).minute(0).second(0));
      setOnceRunAt(dayjs(defaultOnceRunAt(cronTimezone)));
      setCustomCron("0 9 * * *");
      setAllowAll(false);
      setFreshThread(true);
    }
  }, [open, editingJob, templatePreset, cronTimezone]);

  const canSubmit =
    Boolean(prompt.trim()) &&
    Boolean(editingJob?.id || agentId) &&
    (repeat !== "custom" || customCron.trim().split(/\s+/).length === 5) &&
    (repeat !== "once" || Boolean(onceRunAt && onceRunAt.isValid()));

  const handleConfirm = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    try {
      const isOnce = repeat === "once";
      const cron = isOnce ? "" : buildCronExpr(repeat, time, customCron);
      const values: CronJobFormValues = {
        ...(editingJob ?? {}),
        name:
          name.trim() ||
          prompt.trim().slice(0, 32) ||
          t("cronJobs.title", "定时任务"),
        prompt: prompt.trim(),
        enabled: editingJob ? editingJob.enabled : true,
        task_type: editingJob?.task_type ?? "agent",
        allow_all: allowAll,
        fresh_thread: freshThread,
        session_target: editingJob?.session_target ?? "latest",
        session_key: editingJob?.session_key ?? undefined,
        _scheduleMode: isOnce ? "once" : "custom",
        run_at: isOnce
          ? (onceRunAt?.format("YYYY-MM-DDTHH:mm:00") ??
            defaultOnceRunAt(cronTimezone))
          : undefined,
        schedule: {
          type: "cron",
          cron,
          timezone: cronTimezone,
        },
      };
      await onSubmit(values);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={620}
      rootClassName={styles.modalWrap}
    >
      <div className={styles.modalInner}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>
            {editingJob
              ? t("cronJobs.editJob", "编辑定时任务")
              : t("enterpriseShell.cron.createTitle", "新建定时任务")}
          </h3>
          <button
            type="button"
            className={styles.modalClose}
            aria-label={t("common.close", "关闭")}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <Input
          className={styles.nameInput}
          maxLength={CRON_NAME_MAX_LEN}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(
            "enterpriseShell.cron.namePlaceholder",
            "输入任务名称",
          )}
        />

        <div className={styles.promptBox}>
          <textarea
            className={styles.promptTextarea}
            maxLength={CRON_PROMPT_MAX_LEN}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t(
              "enterpriseShell.cron.promptPlaceholder",
              "添加提示词，描述你希望 Tabby 定时帮你完成的任务…",
            )}
            rows={4}
          />
          <div className={styles.promptTray}>
            <div className={styles.trayControl}>
              <Folder size={14} className={styles.trayIcon} />
              <Select
                size="small"
                variant="borderless"
                popupMatchSelectWidth={false}
                disabled={Boolean(editingJob)}
                value={agentId ?? undefined}
                placeholder={t(
                  "enterpriseShell.settings.selectExpert",
                  "选择专家",
                )}
                onChange={onAgentChange}
                options={expertOptions}
                suffixIcon={<ChevronDown size={13} />}
              />
            </div>

            <button
              type="button"
              className={`${styles.permToggle} ${
                allowAll ? styles.permToggleDanger : ""
              }`}
              onClick={() => setAllowAll((prev) => !prev)}
            >
              {allowAll ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
              <span>
                {allowAll
                  ? t("enterpriseShell.cron.fullAccess", "允许完全访问")
                  : t("enterpriseShell.cron.defaultPerm", "默认权限")}
              </span>
            </button>
          </div>
        </div>

        <div
          className={cx(
            styles.scheduleGrid,
            repeat === "once" && styles.scheduleGridOnce,
          )}
        >
          <div className={styles.scheduleCell}>
            <span className={styles.scheduleLabel}>
              {t("enterpriseShell.cron.repeat", "重复：")}
            </span>
            <Select<RepeatKind>
              variant="borderless"
              className={styles.scheduleSelect}
              value={repeat}
              onChange={setRepeat}
              options={[
                {
                  value: "daily",
                  label: t("enterpriseShell.cron.repeatDaily", "每天"),
                },
                {
                  value: "weekdays",
                  label: t("enterpriseShell.cron.repeatWeekdays", "工作日"),
                },
                {
                  value: "weekly",
                  label: t("enterpriseShell.cron.repeatWeekly", "每周一"),
                },
                {
                  value: "hourly",
                  label: t("enterpriseShell.cron.repeatHourly", "每小时"),
                },
                {
                  value: "once",
                  label: t("enterpriseShell.cron.repeatOnce", "仅一次"),
                },
                {
                  value: "custom",
                  label: t("enterpriseShell.cron.repeatCustom", "自定义 Cron"),
                },
              ]}
            />
          </div>

          <div className={styles.scheduleCell}>
            <span className={styles.scheduleLabel}>
              {repeat === "custom"
                ? "Cron："
                : t("enterpriseShell.cron.time", "时间：")}
            </span>
            {repeat === "custom" ? (
              <Input
                variant="borderless"
                size="small"
                className={styles.cronInlineInput}
                value={customCron}
                onChange={(e) => setCustomCron(e.target.value)}
                placeholder="0 9 * * *"
              />
            ) : repeat === "once" ? (
              <DatePicker
                variant="borderless"
                showTime={{ format: "HH:mm" }}
                format="YYYY-MM-DD HH:mm"
                allowClear={false}
                value={onceRunAt}
                onChange={setOnceRunAt}
                className={styles.timePicker}
              />
            ) : (
              <TimePicker
                variant="borderless"
                format="HH:mm"
                allowClear={false}
                value={time}
                onChange={setTime}
                disabled={repeat === "hourly"}
                className={styles.timePicker}
              />
            )}
          </div>

          <div className={styles.scheduleCell}>
            <span className={styles.scheduleLabel}>
              {t("enterpriseShell.cron.threadMode", "会话：")}
            </span>
            <Select<"fresh" | "reuse">
              variant="borderless"
              className={styles.scheduleSelect}
              value={freshThread ? "fresh" : "reuse"}
              onChange={(v) => setFreshThread(v === "fresh")}
              options={[
                {
                  value: "fresh",
                  label: t("enterpriseShell.cron.freshThread", "每次新建"),
                },
                {
                  value: "reuse",
                  label: t("enterpriseShell.cron.reuseThread", "沿用对话"),
                },
              ]}
            />
          </div>
        </div>

        <div className={styles.modalFoot}>
          <div className={styles.modalFootLinks}>
            <button
              type="button"
              className={styles.footLink}
              onClick={() => {
                onClose();
                openSettings("channels");
              }}
            >
              <Smartphone size={14} />
              <span>
                {t(
                  "enterpriseShell.cron.mobileNotifyHint",
                  "如何获取手机通知？",
                )}
              </span>
            </button>
            <button
              type="button"
              className={styles.footLink}
              onClick={onOpenAdvanced}
            >
              <SlidersHorizontal size={13} />
              <span>
                {t("enterpriseShell.cron.advancedOptions", "高级配置")}
              </span>
            </button>
          </div>
          <div className={styles.modalFootBtns}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
            >
              {t("common.cancel", "取消")}
            </button>
            <button
              type="button"
              className={styles.confirmBtn}
              disabled={!canSubmit || submitting}
              onClick={() => void handleConfirm()}
            >
              {submitting
                ? t("common.saving", "保存中…")
                : t("common.confirm", "确定")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
