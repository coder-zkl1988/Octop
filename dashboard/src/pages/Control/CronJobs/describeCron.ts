import type { TFunction } from "i18next";

/** A plain-language line under the cron expression ("每周五 17:00"). */
export function describeCron(
  expr: string | null | undefined,
  t: TFunction,
): string | null {
  const parts = (expr ?? "").trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const [min, hour, dom, mon, dow] = parts;
  const isNum = (v: string) => /^\d{1,2}$/.test(v);
  const time = () => `${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;

  const everyMin = /^\*\/(\d+)$/.exec(min);
  if (everyMin && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return t("cronJobs.describe.everyMinutes", { count: Number(everyMin[1]) });
  }
  const everyHour = /^\*\/(\d+)$/.exec(hour);
  if (isNum(min) && everyHour && dom === "*" && mon === "*" && dow === "*") {
    return t("cronJobs.describe.everyHours", { count: Number(everyHour[1]) });
  }
  if (!isNum(min) || !isNum(hour) || mon !== "*") return null;
  if (dom === "*" && dow === "*") {
    return t("cronJobs.describe.daily", { time: time() });
  }
  if (dom === "*" && (dow === "1-5" || dow === "MON-FRI")) {
    return t("cronJobs.describe.weekdays", { time: time() });
  }
  if (dom === "*" && /^[0-7]$/.test(dow)) {
    const day = t(`cronJobs.describe.dow.${Number(dow) % 7}`);
    return t("cronJobs.describe.weekly", { day, time: time() });
  }
  if (isNum(dom) && dow === "*") {
    return t("cronJobs.describe.monthly", { day: Number(dom), time: time() });
  }
  return null;
}
