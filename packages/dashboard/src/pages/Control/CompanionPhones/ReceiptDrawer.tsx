import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Drawer, Input, Spin, Tag } from "antd";
import {
  CheckCircle2,
  ChevronDown,
  Image as ImageIcon,
  RefreshCw,
} from "lucide-react";
import {
  companionApi,
  type CompanionDevice,
  type CompanionReceipt,
} from "../../../api/modules/mobile";
import styles from "./ReceiptDrawer.module.less";

const labels = "companionPhone.receipts.";
const time = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

function ReceiptDetails({ row }: { row: CompanionReceipt }) {
  const { t } = useTranslation();
  const [image, setImage] = useState("");
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const inspect = async () => {
    if (image) {
      setImage("");
      return;
    }
    const job = new AbortController();
    request.current = job;
    setPending(true);
    setError(false);
    try {
      const result = await companionApi.taskSnapshot(
        row.device_id,
        row.task_id,
        job.signal,
      );
      if (!job.signal.aborted) setImage(result.jpeg_base64);
    } catch {
      if (!job.signal.aborted) setError(true);
    } finally {
      if (!job.signal.aborted) setPending(false);
    }
  };
  const [cursor, setCursor] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const highlighted = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!playing) return;
    highlighted.current?.scrollIntoView?.({ block: "nearest" });
    const timer = window.setTimeout(() => {
      if (cursor + 1 >= row.trace.length) setPlaying(false);
      else setCursor(cursor + 1);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, row.trace.length]);
  const coverage = row.summary.coverage;
  const tip = row.state.startsWith("waiting_")
    ? t(labels + "handoff", "请在原手机处理，处理后查询原任务。")
    : row.state === "unknown" || row.state === "interrupted"
      ? t(
          labels + "uncertain",
          "尚未核实结果，请先核对手机和业务记录，避免重复操作。",
        )
      : null;
  return (
    <div className={styles.details}>
      <code className={styles.identity}>{row.task_id}</code>
      {tip && <Alert showIcon type="warning" message={tip} />}
      {row.terminal_ms && (
        <div className={styles.line}>
          <span>
            {t(labels + "steps", {
              count: row.steps,
              defaultValue: "共 {{count}} 步",
            })}
          </span>
          <span>{(row.duration_ms / 1000).toFixed(1)} s</span>
          <span>
            {row.ack_ms
              ? t(labels + "ack", "已发送收件确认")
              : t(labels + "unacked", "回执已保存，待确认收件")}
          </span>
        </div>
      )}
      {coverage && (
        <div>
          {t(labels + "phoneProof", "手机盘点证据")} ·{" "}
          {t(labels + "coverage." + coverage, coverage)}
        </div>
      )}
      {row.error_code && <code className={styles.error}>{row.error_code}</code>}
      <div className={styles.line}>
        {row.summary.skillBundleVersion != null && (
          <span>
            {t(labels + "skills", "技能包")} v{row.summary.skillBundleVersion}
          </span>
        )}
        {row.summary.actionCounts?.["com.xingin.xhs"] != null && (
          <span>
            {t(labels + "clicks", "有效点击")}{" "}
            {row.summary.actionCounts["com.xingin.xhs"]}
          </span>
        )}
      </div>
      {row.trace.length > 1 && (
        <div className={styles.line}>
          <Button
            size="small"
            aria-pressed={playing}
            onClick={() => {
              if (!playing && (cursor < 0 || cursor + 1 >= row.trace.length))
                setCursor(0);
              setPlaying(!playing);
            }}
          >
            {playing
              ? t(labels + "pause", "暂停回放")
              : t(labels + "play", "回放步骤")}
          </Button>
          <span>{t(labels + "local", "仅回放记录，不操作手机")}</span>
          {cursor >= 0 && (
            <span>
              {cursor + 1}/{row.trace.length}
            </span>
          )}
        </div>
      )}
      <ol className={styles.steps} aria-label={t(labels + "trace", "步骤回放")}>
        {row.trace.map((event, i) => (
          <li
            key={event.seq ?? "legacy-" + i}
            aria-current={cursor === i ? "step" : undefined}
            ref={cursor === i ? highlighted : null}
          >
            <time>{time(event.at_ms)}</time>
            <span>{event.step > 0 ? "#" + event.step : "–"}</span>
            <span>
              {event.state === "running" || event.action === "takeover"
                ? t(
                    labels + "actions." + event.action,
                    t(labels + "states.running", "执行中"),
                  )
                : t(labels + "states." + event.state, event.state)}
              {event.outcome && (
                <small className={styles.outcome} data-status={event.outcome}>
                  {t(labels + "outcomes." + event.outcome, event.outcome)}
                  {event.backfilled && <> · {t(labels + "backfilled")}</>}
                </small>
              )}
            </span>
          </li>
        ))}
      </ol>
      {row.has_screenshot ? (
        <>
          <Button
            block
            icon={<ImageIcon size={15} />}
            loading={pending}
            onClick={() => void inspect()}
          >
            {image
              ? t(labels + "hide", "收起截图")
              : t(labels + "view", "查看结果截图")}
          </Button>
          {image && (
            <img
              className={styles.preview}
              src={"data:image/jpeg;base64," + image}
              alt={t(labels + "final", "本次任务的结果截图")}
            />
          )}
        </>
      ) : (
        row.had_screenshot && (
          <span>{t(labels + "expired", "结果截图已按保留策略清理")}</span>
        )
      )}
      {error && (
        <Alert
          type="warning"
          message={t(labels + "unavailable", "截图不可用，请更新任务状态。")}
        />
      )}
    </div>
  );
}

export default function ReceiptDrawer({
  device,
  onClose,
}: {
  device: CompanionDevice;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = device.device_id;
  const [rows, setRows] = useState<CompanionReceipt[]>([]);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const job = new AbortController();
    request.current = job;
    companionApi
      .receipts(id, job.signal)
      .then((data) => {
        if (!job.signal.aborted)
          setRows(data.filter((row) => row.device_id === id));
      })
      .catch(() => {
        if (!job.signal.aborted) setMessage("loadFailed");
      })
      .finally(() => {
        if (!job.signal.aborted) setLoading(false);
      });
    return () => request.current?.abort();
  }, [id, revision]);
  const refresh = async (task: string) => {
    if (loading) return;
    setMessage("");
    setLoading(true);
    if (!task) {
      setRevision((value) => value + 1);
      return;
    }
    const job = new AbortController();
    request.current = job;
    try {
      const status = await companionApi.taskStatus(id, task, job.signal);
      if (job.signal.aborted) return;
      if (status.task_id !== task || status.device_id !== id) {
        setMessage("notFound");
        return;
      }
      setRows((previous) => [
        status,
        ...previous.filter((item) => item.task_id !== task),
      ]);
      setSelected(task);
    } catch {
      if (!job.signal.aborted) setMessage("notFound");
    } finally {
      if (!job.signal.aborted) setLoading(false);
    }
  };
  return (
    <Drawer
      open
      width={480}
      title={t(labels + "title", "任务记录与对账")}
      onClose={onClose}
    >
      <div className={styles.body}>
        <div className={styles.top}>
          <strong>{device.name || device.model || id}</strong>
          <Button
            loading={loading}
            size="small"
            icon={<RefreshCw size={14} />}
            onClick={() => void refresh("")}
          >
            {t(labels + "refresh", "刷新记录")}
          </Button>
        </div>
        <div className={styles.hint}>
          {t(
            labels + "scope",
            "仅查询当前绑定的任务。收件确认不代表业务审核通过。",
          )}
        </div>
        <Input.Search
          aria-label={t(labels + "find", "查询原任务")}
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={256}
          placeholder={t(labels + "placeholder", "输入完整任务 ID")}
          loading={loading}
          onSearch={(value) => void refresh(value.trim())}
          enterButton={t(labels + "find", "查询原任务")}
        />
        {message && (
          <Alert showIcon type="warning" message={t(labels + message)} />
        )}
        {loading && !rows.length && <Spin />}
        {!loading && !message && !rows.length && (
          <p className={styles.hint}>
            {t(labels + "empty", "此绑定暂无任务记录")}
          </p>
        )}
        {rows.map((row) => {
          const open = selected === row.task_id;
          const ok = row.state === "completed";
          return (
            <section className={styles.item} key={row.task_id}>
              <button
                type="button"
                aria-expanded={open}
                className={styles.heading}
                onClick={() => setSelected(open ? "" : row.task_id)}
              >
                <span className={styles.rowName}>
                  <strong>
                    {t(
                      labels + "kinds." + row.operation,
                      t(labels + "kinds.task", "桌面任务"),
                    )}
                  </strong>
                  <span className={styles.hint}>
                    {time(row.started_ms)} · {row.task_id.slice(-10)}
                  </span>
                </span>
                <Tag
                  color={
                    ok
                      ? "success"
                      : row.state === "failed"
                        ? "error"
                        : row.state === "running"
                          ? "processing"
                          : "warning"
                  }
                >
                  {ok && <CheckCircle2 size={12} aria-hidden />}{" "}
                  {t(labels + "states." + row.state, row.state)}
                </Tag>
                <ChevronDown size={15} aria-hidden />
              </button>
              {open && (
                <>
                  <ReceiptDetails
                    key={
                      row.task_id +
                      ":" +
                      row.updated_ms +
                      ":" +
                      row.has_screenshot
                    }
                    row={row}
                  />
                  {!row.terminal_ms && (
                    <Button
                      className={styles.check}
                      type="link"
                      loading={loading}
                      onClick={() => void refresh(row.task_id)}
                    >
                      {t(labels + "check", "更新原任务状态")}
                    </Button>
                  )}
                </>
              )}
            </section>
          );
        })}
        <span className={styles.hint}>
          {t(
            labels + "retention",
            "默认显示最近 30 条。最多保留 30 天、每台 200 条终态摘要。原回执保留 72 小时，最多保留最近 10 张结果截图。",
          )}
        </span>
      </div>
    </Drawer>
  );
}
