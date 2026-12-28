import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import { describeCron } from "./describeCron";

const t = ((key: string, opts?: Record<string, unknown>) =>
  opts ? `${key}:${JSON.stringify(opts)}` : key) as unknown as TFunction;

describe("describeCron", () => {
  it("describes daily, weekday, weekly and monthly runs", () => {
    expect(describeCron("0 2 * * *", t)).toBe(
      'cronJobs.describe.daily:{"time":"02:00"}',
    );
    expect(describeCron("30 8 * * 1-5", t)).toBe(
      'cronJobs.describe.weekdays:{"time":"08:30"}',
    );
    expect(describeCron("0 17 * * 5", t)).toBe(
      'cronJobs.describe.weekly:{"day":"cronJobs.describe.dow.5","time":"17:00"}',
    );
    expect(describeCron("0 9 1 * *", t)).toBe(
      'cronJobs.describe.monthly:{"day":1,"time":"09:00"}',
    );
  });

  it("describes intervals", () => {
    expect(describeCron("*/30 * * * *", t)).toBe(
      'cronJobs.describe.everyMinutes:{"count":30}',
    );
    expect(describeCron("0 */4 * * *", t)).toBe(
      'cronJobs.describe.everyHours:{"count":4}',
    );
  });

  it("returns null for anything it cannot phrase", () => {
    expect(describeCron("once:2026-12-31T10:00", t)).toBeNull();
    expect(describeCron("0 9 1 6 *", t)).toBeNull();
    expect(describeCron("", t)).toBeNull();
  });
});
