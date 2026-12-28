import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { type ComponentType } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { openXhsTab } from "./xhsNav";
import type {
  OctopPluginUIHost,
  PluginPageProps,
  ToolRenderProps,
} from "./types";

const source = readFileSync(
  resolve(
    process.cwd(),
    "../../src/octop/infra/agents/plugins/bundled/xhs-ops/ui/index.js",
  ),
  "utf8",
);
// Fixtures are loose plugin JSON that tests read and mutate several levels deep.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const ALL = [
  "xhs.content",
  "xhs.publish",
  "xhs.ops",
  "xhs.comment",
  "xhs.takeover",
  "xhs.analytics",
];

function snapshotFor(features: string[], rules: Row = {}): Row {
  const soon = new Date(Date.now() + 3 * 86400_000).toISOString();
  const today = new Date().toISOString();
  return {
    license: {
      status: "active",
      version: 3,
      features,
      limits: { accounts: 10, devices: 5 },
      policy: {
        caps: {
          automation_cap: "semi",
          monthly_posts: 120,
          monthly_images: 600,
          template_scope: ["通用"],
        },
        rules: {
          automation_level: "semi",
          min_interval_hours: 48,
          weekly_max_posts: 4,
          marketing_ratio_max: 40,
          banned_words: ["最"],
          reviewer_name: "王审核",
          auto_reply_enabled: true,
          auto_reply_daily_cap: 20,
          paused: false,
          ...rules,
        },
        usage: {
          month: "2026-11",
          tenant: { posts: 40, images: 100 },
          member: { posts: 12, images: 30 },
        },
        member_quota: { monthly_posts: 30, monthly_images: 100 },
      },
    },
    read_only: false,
    devices: [{ device_id: "phone", name: "测试手机", online: true }],
    data: {
      version: 1,
      projects: [{ id: "p1", name: "通勤穿搭", version: 1 }],
      accounts: [
        {
          id: "a1",
          name: "小鹿",
          project_id: "p1",
          device_id: "phone",
          entry_mode: "new",
        },
        { id: "a2", name: "阿北", project_id: "p1", entry_mode: "existing" },
      ],
      drafts: [
        {
          id: "d1",
          version: 1,
          project_id: "p1",
          account_id: "a1",
          title: "秋天的天坛",
          content: "下午阳光很好",
          hashtags: [],
          images: [],
          source: "ai",
          nature: "life",
          review_status: "pending_review",
          checks: {
            digest: "x",
            blocking: false,
            high_risk: false,
            items: [
              { key: "words", label: "敏感词", level: "ok", detail: "未命中" },
            ],
          },
        },
        {
          id: "d2",
          version: 1,
          project_id: "p1",
          account_id: "a1",
          title: "通勤大衣怎么选",
          content: "三个要点",
          hashtags: [],
          images: [],
          source: "instruction",
          nature: "marketing",
          review_status: "scheduled",
          scheduled_at: soon,
        },
      ],
      content_tasks: [
        {
          id: "t1",
          title: "周末咖啡店",
          source: "ai",
          account_id: "a1",
          nature: "life",
          reason: "生活内容偏少",
          status: "to_make",
        },
      ],
      materials: [
        {
          id: "m1",
          kind: "experience",
          title: "天坛",
          text: "周末去了天坛",
          owner: "account",
          account_ids: ["a1"],
          origin: "spoken",
          status: "active",
          used: 0,
        },
      ],
      biz_docs: [
        {
          id: "b1",
          kind: "project",
          name: "秋冬大衣",
          fields: { 价格: "899" },
          source: "产品部",
        },
      ],
      authorizations: [
        {
          id: "c1",
          version: 1,
          person: "小王",
          role: "employee",
          covers: ["portrait"],
          account_ids: ["a1"],
          usage: "own_account_no_rewrite",
          valid_from: "2026-01-01",
          valid_to: "2027-12-31",
          proof_asset: "授权书.pdf",
          status: "active",
        },
      ],
      reply_items: [
        {
          id: "r1",
          version: 2,
          account_id: "a1",
          note_title: "秋天的天坛",
          author: "路人甲",
          text: "好好看",
          kind: "small_talk",
          draft: "谢谢喜欢",
          status: "sent",
          auto: true,
          sent_text: "谢谢喜欢",
          sent_at: today,
        },
        {
          id: "r2",
          version: 1,
          account_id: "a1",
          note_title: "通勤大衣怎么选",
          author: "路人乙",
          text: "多少钱",
          kind: "question",
          draft: "价格在笔记里",
          status: "new",
        },
      ],
      leads: [],
      member_settings: {
        automation_level: "semi",
        ai_proactive: "weekly",
        max_per_run: 12,
        min_interval_hours: 48,
        weekly_max_posts: 4,
        marketing_ratio_max: 40,
        publish_window: "08:00-22:30",
        profile_change_day: "hold",
        on_publish_failure: "stop",
        my_words: [],
        small_talk: "review",
        reply_wording: "phrases",
        reply_phrases: ["谢谢喜欢"],
        auto_reply_hourly: 5,
        auto_reply_daily: 20,
        notify: "card",
        reply_tone: "persona",
        inbox_cadence: "after_publish",
        daily_minutes_cap: 60,
        resume_mode: "start_stage",
        version: 4,
        paused: false,
        cold_start: [
          {
            name: "起步",
            day_from: 1,
            day_to: 3,
            daily_target_posts: 12,
            segments: 2,
            search_ratio_percent: 60,
            like: [false, 0, 0],
            collect: [false, 0, 0],
          },
        ],
      },
      effective_policy: {
        automation_level: "semi",
        automation_cap: "semi",
        min_interval_hours: 48,
        weekly_max_posts: 4,
        marketing_ratio_max: 40,
        publish_window: "08:00-22:30",
        banned_words: ["最"],
        reviewer_name: "王审核",
        auto_reply: false,
        auto_reply_enterprise: true,
        auto_reply_daily: 20,
        enterprise_paused: false,
        member_paused: false,
        chat_cards: true,
        libraries: ["医疗美容"],
      },
      queue: [
        {
          id: "d2",
          source: "schedule",
          device_id: "phone",
          account_id: "a1",
          kind: "publish",
          at: today,
          status: "awaiting_confirmation",
          title: "通勤大衣怎么选",
        },
      ],
      alerts: [
        {
          id: "paused:a2",
          level: "action",
          account_id: "a2",
          kind: "account",
          code: "account_paused",
          label: "账号已暂停",
          at: today,
        },
      ],
      account_health: [
        {
          account_id: "a1",
          login: "ok",
          nurture_rate: 90,
          publish_ok: 1,
          publish_total: 1,
          publish_unknown: 0,
          notices: [],
          state: "healthy",
        },
      ],
      cold_start_status: { a1: { name: "起步", day: 2 } },
      catalog_cache: {
        fetched_at: today,
        templates: [
          {
            id: "tpl_life",
            name: "生活碎片型",
            kind: "人设类",
            scope: "通用",
            structure: "一段经历 → 一个细节 → 一句感受",
            compliance: "通用",
            available: true,
          },
        ],
      },
      template_submissions: [],
      member_requests: [],
      last_plan: {
        instruction: "多一些生活内容",
        at: today,
        count: 3,
        templates: ["tpl_life"],
      },
      runs: [],
      transfers: {
        items: [
          {
            id: "tr_in",
            direction: "incoming",
            account_id: "x9",
            account_name: "北北的衣橱",
            platform_account_id: "889",
            from_member_name: "林清",
            note: "排期已做完",
            summary: { drafts: 3, materials: 2 },
            status: "approved",
            created_at: today,
          },
        ],
        members: [{ id: "mb_b", name: "阿北" }],
        fetched_at: today,
      },
      operation_clock: { date: "2026-11-25", timezone: "Asia/Shanghai" },
    },
  };
}

function fixture(features = ALL, rules: Row = {}) {
  Object.assign(window, { __OCTOP_REACT__: React });
  let Page: ComponentType<PluginPageProps> | undefined;
  let Renderer: ComponentType<ToolRenderProps> | undefined;
  let Card: ComponentType<ToolRenderProps> | undefined;
  const snapshot = snapshotFor(features, rules);
  const posts: Row[] = [];
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    await Promise.resolve();
    if (path.endsWith("/models")) return [];
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      posts.push(clone(body));
      if (body.command === "run.precheck") {
        snapshot.data.prechecks = [
          ...(snapshot.data.prechecks || []),
          {
            account_id: body.payload.account_id,
            digest: "prechecked-draft",
            expires_at: "2099-12-20T00:00:00Z",
          },
        ];
      }
      if (body.command === "content.generate") {
        snapshot.data.drafts.push({
          id: body.payload.id,
          project_id: body.payload.project_id,
          account_id: body.payload.account_id,
          version: 1,
          title: "本周穿搭建议",
          content: "演示文案",
          review_status: "pending_review",
          images: [],
          hashtags: [],
        });
      } else if (body.command === "content.meta") {
        Object.assign(
          snapshot.data.drafts.find((item: Row) => item.id === body.payload.id),
          body.payload.meta,
        );
      } else if (
        body.command === "plan.update" &&
        body.payload.action === "schedule"
      ) {
        for (const item of snapshot.data.drafts) {
          if (body.payload.ids.includes(item.id))
            item.scheduled_at = body.payload.scheduled_at;
        }
      }
      if (body.command === "reply.save") {
        const item = snapshot.data.reply_items.find(
          (row: Row) => row.id === body.payload.id,
        );
        item.draft = body.payload.draft;
        item.version++;
      }
      if (body.command === "pause.set")
        snapshot.data.member_settings.paused = body.payload.paused;
    }
    return clone(snapshot);
  });
  const host: OctopPluginUIHost = {
    registerPage: (registration) => {
      Page = registration.component;
    },
    registerRenderer: (registration) => {
      if (registration.id === "xhs_card") Card = registration.component;
      else Renderer = registration.component;
    },
    getToolContext: () => ({
      agentId: null,
      threadId: null,
      locale: "zh",
      theme: "light",
    }),
    request: request as OctopPluginUIHost["request"],
    requestBlob: vi.fn(async () => new Blob(["x"])),
    patchResult: vi.fn(),
    openSidePanel: vi.fn(),
    closeSidePanel: vi.fn(),
  };
  const setup = new Function(
    source.replace("export function setup", "function setup") +
      ";return setup;",
  )() as (host: OctopPluginUIHost) => void;
  setup(host);
  if (!Page || !Renderer) throw new Error("Plugin did not register");
  return { snapshot, posts, request, host, Page, Renderer, Card: Card! };
}

function renderPage(features = ALL, rules: Row = {}) {
  const value = fixture(features, rules);
  const { Page, host, snapshot } = value;
  render(<Page host={host} license={snapshot.license} />);
  return value;
}

describe("小红薯运营 workbench", () => {
  it("uses a fresh key only for an explicitly stopped audit on the same page", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.runs = [];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("老号接管");
    fireEvent.click(screen.getByRole("button", { name: "账号审计" }));
    fireEvent.change(screen.getByLabelText("账号"), {
      target: { value: "a2" },
    });
    const preview = async () => {
      fireEvent.click(
        await screen.findByRole("button", { name: "生成操作预览" }),
      );
      await screen.findByRole("button", { name: "确认并开始" });
      return posts.filter((p) => p.command === "run.precheck").slice(-1)[0]
        .payload;
    };
    const first = await preview();
    expect(first.kind).toBe("audit");
    expect(first.draft_id).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "返回检查" }));
    expect((await preview()).idempotency_key).toBe(first.idempotency_key);
    snapshot.data.runs = [{ ...first, id: "audit-1", status: "unknown" }];
    fireEvent.click(screen.getByRole("button", { name: "确认并开始" }));
    const stop = await screen.findByRole("button", {
      name: "确认手机任务已停止",
    });
    snapshot.data.runs[0].status = "stopped_unverified";
    fireEvent.click(stop);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "确认手机任务已停止" }),
      ).toBeNull(),
    );
    expect((await preview()).idempotency_key).not.toBe(first.idempotency_key);
    expect(posts.filter((p) => p.command === "run.start")).toHaveLength(1);
  });

  it("opens on the overview and renders every workbench tab", async () => {
    renderPage();
    expect(await screen.findByText("系统已为你准备好")).toBeInTheDocument();
    for (const tab of [
      "执行队列",
      "账号档案",
      "异常与告警",
      "冷启动方案",
      "内容计划",
      "素材库",
      "内容母版",
      "业务资料",
      "排期日历",
      "笔记维护",
      "自动化与风控",
      "授权台账",
      "能力与配额",
    ])
      await openXhsTab(tab);
    expect(screen.getAllByText("向管理员申请").length).toBeGreaterThan(0);
  });

  it("approves a prepared draft from the overview", async () => {
    const { posts } = renderPage();
    await screen.findByText("秋天的天坛");
    fireEvent.click(screen.getAllByRole("button", { name: "通过" })[0]);
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "plan.update",
        payload: { action: "approve", ids: ["d1"] },
      }),
    );
  });

  it("keeps automation levels above the enterprise cap unselectable", async () => {
    const { posts } = renderPage();
    await openXhsTab("自动化与风控");
    expect(screen.getByRole("radio", { name: /全自动/ })).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button", { name: "保存" })[0]);
    await waitFor(() =>
      expect(posts.some((p) => p.command === "settings.save")).toBe(true),
    );
    const saved = posts.find((p) => p.command === "settings.save")!.payload;
    expect(saved).toMatchObject({ automation_level: "semi", version: 4 });
    expect(saved).not.toHaveProperty("paused");
    expect(saved).not.toHaveProperty("cold_start");
  });

  it("lists automatic replies afterwards and saves an edited reply before approving", async () => {
    const { posts } = renderPage();
    await openXhsTab("笔记维护");
    expect(
      screen.getByRole("heading", { name: /已自动回复 · 今天/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "删除回复" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "reply.delete",
        payload: { id: "r1" },
      }),
    );
    fireEvent.change(screen.getByDisplayValue("价格在笔记里"), {
      target: { value: "价格写在第二张图" },
    });
    fireEvent.click(screen.getByRole("button", { name: "通过并发送" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "reply.approve",
        payload: { id: "r2", version: 2, handwritten: false },
      }),
    );
    expect(posts).toContainEqual({
      command: "reply.save",
      payload: { id: "r2", version: 1, draft: "价格写在第二张图" },
    });
  });

  it("pauses every automatic task after an explicit confirmation", async () => {
    const { posts } = renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "暂停全部自动任务" }),
    );
    expect(posts.some((p) => p.command === "pause.set")).toBe(false);
    fireEvent.click(screen.getByLabelText("数据回收"));
    fireEvent.click(screen.getByRole("button", { name: "暂停" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "pause.set",
        payload: { paused: true, scope: ["nurture", "publish", "reply"] },
      }),
    );
    expect(
      await screen.findByRole("button", { name: "恢复自动任务" }),
    ).toBeInTheDocument();
  });

  it("locks tabs that are not assigned to the member", async () => {
    renderPage(["xhs.comment"]);
    await openXhsTab("内容计划");
    expect(screen.getByText(/当前授权未包含此功能/)).toBeInTheDocument();
  });

  it("reports automatic replies in the chat card with a delete action", async () => {
    const { Renderer, host, posts } = fixture();
    render(
      <Renderer
        pluginId="xhs-ops"
        toolName="xhs_workbench"
        status="done"
        args={{}}
        data={{}}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByText("已自动回复 · 1 条闲聊评论"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "删除回复" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "reply.delete",
        payload: { id: "r1" },
      }),
    );
    expect(
      screen.getByRole("button", { name: "打开小红薯运营工作台" }),
    ).toBeInTheDocument();
  });

  it("falls back to the workbench link when the enterprise turns chat cards off", async () => {
    const { Renderer, host, snapshot } = fixture();
    snapshot.data.effective_policy.chat_cards = false;
    render(
      <Renderer
        pluginId="xhs-ops"
        toolName="xhs_workbench"
        status="done"
        args={{}}
        data={{}}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "打开小红薯运营工作台" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/已自动回复/)).not.toBeInTheDocument();
  });

  it("opens an account's profile from the overview and hands it to a colleague", async () => {
    const { posts } = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "小鹿" }));
    expect(
      await screen.findByRole("heading", { name: /小鹿 · 人设与兴趣池/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /账号档案/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "转交给同事" }));
    const send = screen.getByRole("button", { name: "发起转交" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByLabelText("我已确认上面的说明"));
    fireEvent.click(send);
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "transfer.create",
        payload: {
          account_id: "a1",
          to_member_id: "mb_b",
          note: "",
          confirmed: true,
        },
      }),
    );
    expect(posts).toContainEqual({ command: "transfer.sync", payload: {} });
  });

  it("accepts an incoming account into a new project", async () => {
    const { posts } = renderPage();
    await openXhsTab("账号档案");
    expect(screen.getByText("北北的衣橱")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "接收" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "transfer.accept",
        payload: { transfer_id: "tr_in", project_id: "", confirmed: true },
      }),
    );
  });

  it("shows a frozen account and lets the sender withdraw the transfer", async () => {
    const value = fixture();
    value.snapshot.data.accounts[0].transfer = {
      id: "tr_out",
      status: "pending_approval",
      to_member_name: "阿北",
    };
    render(<value.Page host={value.host} license={value.snapshot.license} />);
    await openXhsTab("账号档案");
    expect(screen.getByText("正在转交给 阿北")).toBeInTheDocument();
    expect(screen.getByText("待管理员审批")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "转交给同事" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "撤回转交" }));
    await waitFor(() =>
      expect(value.posts).toContainEqual({
        command: "transfer.cancel",
        payload: { transfer_id: "tr_out" },
      }),
    );
  });

  it("decides takeover proposals one by one before confirming the plan", async () => {
    const value = fixture();
    value.snapshot.data.diagnoses = [
      {
        id: "dg1",
        account_id: "a2",
        status: "draft",
        summary: "简介偏官方",
        proposals: [
          { id: "p1", field: "bio", after: "每周一套通勤穿搭", risk: "L1" },
          { id: "p2", field: "nickname", after: "新昵称", risk: "L2" },
        ],
        recommendations: ["通勤包怎么选"],
      },
    ];
    render(<value.Page host={value.host} license={value.snapshot.license} />);
    await openXhsTab("老号接管");
    const confirm = await screen.findByRole("button", { name: "确认方案" });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button", { name: "采纳" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "不采纳" })[1]);
    expect(confirm).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText("我已逐项核对提案，理解每项的观察期"),
    );
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(value.posts).toContainEqual({
        command: "diagnosis.confirm",
        payload: { id: "dg1", confirmed: true },
      }),
    );
    expect(value.posts).toContainEqual({
      command: "diagnosis.decisions",
      payload: {
        id: "dg1",
        decisions: { p1: { decision: "adopt" }, p2: { decision: "skip" } },
        confirmed: true,
      },
    });
  });

  it("shows the read-only operations brief within current entitlements", async () => {
    const { Card, host, posts } = fixture(["xhs.content"]);
    render(
      <Card
        pluginId="xhs-ops"
        toolName="xhs_operations_brief"
        status="done"
        args={{}}
        data={{
          kind: "brief",
          scope: "指定账号",
          lines: [
            {
              feature: "xhs.content",
              label: "内容",
              value: "待出稿 5，待审核 3",
            },
            {
              feature: "xhs.analytics",
              label: "24 小时",
              value: "篇均互动率 9%",
            },
          ],
        }}
        host={host}
        isStreaming={false}
      />,
    );
    expect(await screen.findByText("小红书运营简报")).toBeInTheDocument();
    expect(screen.getByText("待出稿 5，待审核 3")).toBeInTheDocument();
    expect(screen.queryByText(/篇均互动率/)).not.toBeInTheDocument();
    expect(screen.queryByText("内容表现")).not.toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it("shows a generated audience profile in chat and confirms it only on a click", async () => {
    const { Card, host, posts, snapshot } = fixture();
    snapshot.data.projects[0].profile = {
      summary: "通勤时间长的职场女性",
      base: {
        age_range: "25–34 岁",
        gender_ratio: "女 90%",
        regions: ["上海"],
      },
      vertical_interests: ["通勤穿搭"],
      general_interests: ["咖啡"],
      confirmed_at: null,
    };
    const project = snapshot.data.projects[0];
    render(
      <Card
        pluginId="xhs-ops"
        toolName="xhs_generate_profile"
        status="done"
        args={{}}
        data={{ kind: "profile", project_id: project.id }}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByText(`目标画像确认 · ${project.name}`),
    ).toBeInTheDocument();
    expect(screen.getByText("需要你确认")).toBeInTheDocument();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "确认画像" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "profile.confirm",
        payload: expect.objectContaining({
          project_id: project.id,
          version: project.version,
          confirmed: true,
        }),
      }),
    );
  });

  it("falls back to the workbench link for a card it cannot show", async () => {
    const { Card, host } = fixture();
    render(
      <Card
        pluginId="xhs-ops"
        toolName="xhs_generate_personas"
        status="done"
        args={{}}
        data={{ kind: "personas", project_id: "missing" }}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "打开小红薯运营工作台" }),
    ).toBeInTheDocument();
  });

  it("starts a prechecked daily plan from the chat card with its exact digest", async () => {
    const { Card, host, posts, snapshot } = fixture();
    snapshot.data.operation_days = [
      {
        id: "day1",
        version: 3,
        account_id: "a1",
        date: "2026-11-25",
        round: 1,
        status: "planned",
        plans: [
          {
            keywords: [{ keyword: "通勤", count: 2 }],
            home_feed_count: 1,
            dwell_sec_min: 11,
            dwell_sec_max: 25,
            interaction: { like: { enabled: true, daily_cap: 3 } },
          },
        ],
        precheck: {
          digest: "abc",
          expires_at: new Date(Date.now() + 240000).toISOString(),
        },
      },
    ];
    render(
      <Card
        pluginId="xhs-ops"
        toolName="xhs_daily_plan"
        status="done"
        args={{}}
        data={{ kind: "daily", day_id: "day1" }}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByText(/今日养号计划确认 · 11-25/),
    ).toBeInTheDocument();
    expect(screen.getByText(/「通勤」2 篇/)).toBeInTheDocument();
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "确认启动日常运营" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "ops.start",
        payload: {
          id: "day1",
          version: 3,
          confirm_digest: "abc",
          confirmed: true,
        },
      }),
    );
  });

  it("will not start a daily plan whose precheck has expired", async () => {
    const { Card, host, snapshot } = fixture();
    snapshot.data.operation_days = [
      {
        id: "day1",
        version: 3,
        account_id: "a1",
        date: "2026-11-25",
        status: "planned",
        plans: [],
        precheck: { digest: "abc", expires_at: "2020-01-01T00:00:00Z" },
      },
    ];
    render(
      <Card
        pluginId="xhs-ops"
        toolName="xhs_daily_plan"
        status="done"
        args={{}}
        data={{ kind: "daily", day_id: "day1" }}
        host={host}
        isStreaming={false}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "确认启动日常运营" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "重新预检" })).toBeEnabled();
  });

  it("renders 5 consolidated nav groups and wires scheduled confirm and batch task generation", async () => {
    const value = fixture();
    value.snapshot.data.queue = [
      {
        source: "schedule",
        id: "d1",
        account_id: "a1",
        device_id: "p1",
        kind: "publish",
        at: new Date(Date.now() - 60000).toISOString(),
        status: "awaiting_confirmation",
        title: "定时笔记",
      },
    ];
    value.snapshot.data.content_tasks = [
      {
        id: "t-pending",
        title: "待批量制作",
        account_id: "a1",
        status: "to_make",
      },
    ];
    render(<value.Page host={value.host} license={value.snapshot.license} />);
    for (const groupName of [
      "工作台",
      "账号与养号",
      "内容与发布",
      "复盘",
      "设置",
    ]) {
      expect(
        await screen.findByRole("button", { name: groupName }),
      ).toBeInTheDocument();
    }
    await openXhsTab("执行队列");
    fireEvent.click(await screen.findByRole("button", { name: "确认执行" }));
    await waitFor(() =>
      expect(value.posts).toContainEqual({
        command: "publish.confirm_scheduled",
        payload: { draft_id: "d1", confirmed: true },
      }),
    );
    await openXhsTab("内容计划");
    fireEvent.click(
      await screen.findByRole("button", { name: "批量生成待制作草稿" }),
    );
    await waitFor(() =>
      expect(value.posts).toContainEqual({
        command: "task.generate_batch",
        payload: { task_ids: ["t-pending"] },
      }),
    );
  });

  it("distinguishes platform review, automatic verification and a read-only recheck", async () => {
    const { snapshot, host, Page, posts } = fixture();
    const created = "2026-12-16T00:30:00+00:00";
    snapshot.data.operation_clock = { timezone: "Asia/Shanghai" };
    snapshot.data.runs = [
      {
        id: "review",
        kind: "publish",
        draft_id: "d1",
        status: "platform_reviewing",
        created_at: created,
        draft_snapshot: { title: "秋天的天坛" },
      },
      {
        id: "auto",
        kind: "publish",
        draft_id: "d2",
        status: "operator_verified",
        auto_verified: true,
        created_at: created,
        draft_snapshot: { title: "通勤大衣怎么选" },
      },
    ];
    snapshot.data.drafts[0].review_status = "platform_reviewing";
    snapshot.data.drafts[1].review_status = "published";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("运行历史");
    expect(screen.getByText("已自动核验")).toBeInTheDocument();
    expect(screen.queryByText("已人工核验")).not.toBeInTheDocument();
    expect(screen.getAllByText(/08:30/)).toHaveLength(2);
    expect(screen.getByText("平台审核中")).toBeInTheDocument();
    expect(screen.queryByText("我已核验")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "复查平台状态" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "publish.recheck",
        payload: { run_id: "review", confirmed: true },
      }),
    );
    expect(posts.some((p) => p.command === "run.start")).toBe(false);
    await openXhsTab("内容计划");
    fireEvent.click(await screen.findByRole("tab", { name: "已提交 1" }));
    expect(screen.getByLabelText("选择 秋天的天坛")).toBeDisabled();
    expect(screen.queryByLabelText("秋天的天坛 排期")).not.toBeInTheDocument();
    await openXhsTab("内容表现");
    expect(screen.queryByText("秋天的天坛")).not.toBeInTheDocument();
  });

  it("shows the actual per-device state for blocked, unknown, reviewed and auto-verified tasks", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.queue = [
      "unknown",
      "blocked",
      "operator_verified",
      "platform_reviewing",
      "platform_rejected",
    ].map((status, n) => ({
      id: "queue" + n,
      source: "run",
      kind: "publish",
      device_id: "device" + n,
      account_id: "a1",
      at: "2026-12-15T19:10:00Z",
      status,
      auto_verified: n === 2,
    }));
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("执行队列");
    expect(screen.getByText("待对账")).toBeInTheDocument();
    expect(screen.getAllByText("已阻止")).toHaveLength(2);
    expect(screen.getByText("今日已完成")).toBeInTheDocument();
    expect(screen.getByText("已自动核验")).toBeInTheDocument();
    expect(screen.getAllByText("平台审核中")).toHaveLength(2);
    expect(screen.getAllByText("平台未通过")).toHaveLength(2);
    expect(screen.getAllByText("排队")).toHaveLength(1);
  });
});

describe("XHS project and queue boundaries", () => {
  it("counts only today's schedules and separates future and due items", async () => {
    const { snapshot, host, Page } = fixture();
    const slot = snapshot.data.queue[0];
    snapshot.data.queue = [
      { ...slot, at: new Date(Date.now() - 60000).toISOString() },
      { ...slot, id: "future", at: new Date(Date.now() + 60000).toISOString() },
      { ...slot, id: "done", source: "run", status: "operator_verified" },
      { ...slot, id: "checking", source: "run", status: "platform_reviewing" },
    ];
    render(<Page host={host} license={snapshot.license} />);
    expect(await screen.findByText("2 篇已排期")).toBeInTheDocument();
    expect(screen.getByText("到点待确认 1")).toBeInTheDocument();
    await openXhsTab("执行队列");
    expect(screen.getAllByRole("button", { name: "确认执行" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("tab", { name: /排队中/ }));
    expect(
      screen.queryByRole("button", { name: "确认执行" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "改时间" })).toBeInTheDocument();
  });
  it("requires explicit project and account, clears stale checks, and posts only selected targets", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.projects.push({ id: "p2", name: "第二项目" });
    snapshot.data.cold_start_status = {};
    snapshot.data.accounts.push({
      ...snapshot.data.accounts[0],
      id: "a3",
      project_id: "p2",
      name: "小猫",
    });
    snapshot.data.cold_start_by_project = {
      p2: [
        {
          ...snapshot.data.member_settings.cold_start[0],
          daily_target_posts: 35,
        },
      ],
    };
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("冷启动方案");
    const project = screen.getByLabelText("冷启动所属项目");
    const action = () => screen.getByRole("button", { name: "应用到所选新号" });
    const select = (id: string) =>
      fireEvent.change(project, { target: { value: id } });
    expect(project).toHaveValue("");
    select("p1");
    expect(action()).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "小鹿" }));
    expect(action()).toBeEnabled();
    select("p2");
    expect(action()).toBeDisabled();
    expect(screen.getByLabelText("起步 daily_target_posts")).toHaveValue(35);
    expect(
      screen.queryByRole("checkbox", { name: "小鹿" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "小猫" }));
    fireEvent.click(action());
    await waitFor(() =>
      expect(posts.filter((p) => p.command === "coldstart.apply")).toEqual([
        {
          command: "coldstart.apply",
          payload: { account_id: "a3", project_id: "p2" },
        },
      ]),
    );
  });

  it("closes dialogs on Escape and via the top-right close button", async () => {
    renderPage();
    const trigger = await screen.findByRole("button", {
      name: "暂停全部自动任务",
    });
    trigger.focus();
    fireEvent.click(trigger);
    expect(
      screen.getByRole("dialog", { name: "暂停全部自动任务" }),
    ).toBeInTheDocument();
    const close = screen.getByRole("button", { name: "关闭弹窗" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "暂停" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(
      screen.queryByRole("dialog", { name: "暂停全部自动任务" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "暂停全部自动任务" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭弹窗" }));
    expect(
      screen.queryByRole("dialog", { name: "暂停全部自动任务" }),
    ).not.toBeInTheDocument();
  });

  it("marks the active automation tier card in settings", async () => {
    renderPage();
    await openXhsTab("自动化与风控");
    const semiRadio = screen.getByRole("radio", { name: /半自动/ });
    const fullRadio = screen.getByRole("radio", { name: /全自动/ });
    expect(semiRadio.closest("label")).toHaveClass("xhs-level", "is-active");
    expect(fullRadio.closest("label")).toHaveClass("xhs-level", "is-off");
  });

  it("reveals upkeep bulk approval only after selecting replies and supports select-all", async () => {
    const { posts } = renderPage();
    await openXhsTab("笔记维护");
    expect(
      screen.queryByRole("button", { name: "批量通过所选" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "全选可审核" }));
    expect(
      screen.getByRole("region", { name: "批量审核操作" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "批量通过所选" }));
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "reply.approve",
        payload: { id: "r2", version: 1, handwritten: false },
      }),
    );
  });

  it("shows a back-to-this-week button after navigating calendar weeks", async () => {
    renderPage();
    await openXhsTab("排期日历");
    expect(
      screen.queryByRole("button", { name: "回到本周" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "下一周" }));
    const back = screen.getByRole("button", { name: "回到本周" });
    expect(back).toBeInTheDocument();
    fireEvent.click(back);
    expect(
      screen.queryByRole("button", { name: "回到本周" }),
    ).not.toBeInTheDocument();
  });

  it("opens one draft without a second list and restores the selected filter and focus", async () => {
    renderPage();
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^全部/ }));
    fireEvent.click(screen.getByRole("button", { name: "秋天的天坛" }));
    expect(
      await screen.findByRole("article", { name: "图文预览" }),
    ).not.toHaveTextContent("0/0");
    expect(screen.queryByText("内容草稿")).toBeNull();
    expect(screen.queryByText("通勤大衣怎么选")).toBeNull();
    expect(screen.getByText("待审核")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "返回内容计划" }));
    expect(
      screen.getByRole("tab", { name: /^全部/, selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "秋天的天坛" })).toHaveFocus();
  });

  it("keeps the selected template and confirms before leaving an unsaved note", async () => {
    const { posts } = renderPage();
    await openXhsTab("内容母版");
    fireEvent.click(screen.getByRole("button", { name: "用它创作" }));
    expect(
      await screen.findByLabelText("内容母版（自动匹配，可切换）"),
    ).toHaveValue("tpl_life");
    fireEvent.change(screen.getByLabelText(/^正文（/), {
      target: { value: "待保存的新内容" },
    });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      fireEvent.click(screen.getByRole("button", { name: "工作台" }));
      expect(screen.getByLabelText(/^正文（/)).toHaveValue("待保存的新内容");
      fireEvent.click(screen.getByRole("button", { name: "返回内容母版" }));
      expect(screen.getByText("内容母版库")).toBeVisible();
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(posts).toHaveLength(0);
    } finally {
      confirm.mockRestore();
    }
  });

  it("navigates from overview KPI cards and shows the last instruction quote", async () => {
    renderPage();
    expect(await screen.findByText("“多一些生活内容”")).toBeInTheDocument();
    expect(screen.getByText("阿北 · 账号已暂停")).toBeInTheDocument();
    expect(
      screen.getByText("阿北 · 账号已暂停").closest(".xhs-row"),
    ).toHaveClass("is-alert-bad");
    fireEvent.click(screen.getByRole("button", { name: /待审核内容/ }));
    expect(await screen.findByText("内容任务池")).toBeInTheDocument();
  });

  it("hides bulk approval on the overview when no drafts await review", async () => {
    const value = fixture();
    value.snapshot.data.drafts = value.snapshot.data.drafts.filter(
      (d: Row) => d.review_status !== "pending_review",
    );
    render(<value.Page host={value.host} license={value.snapshot.license} />);
    expect(await screen.findByText("没有待审核的内容")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "批量通过所选" }),
    ).not.toBeInTheDocument();
  });

  it("approves only explicitly checked drafts from the four visible overview rows", async () => {
    const { snapshot, host, Page, posts } = fixture();
    const draft = snapshot.data.drafts[0];
    snapshot.data.drafts = [1, 2, 3, 4, 5].map((i) => ({
      ...draft,
      id: "d" + i,
      title: "待审核草稿" + i,
      checks: { ...draft.checks, blocking: i === 1 },
    }));
    render(<Page host={host} license={snapshot.license} />);
    await screen.findByText("待审核草稿1");
    expect(screen.queryByText("待审核草稿5")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "批量通过所选" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("选择 待审核草稿1")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("选择 待审核草稿2"));
    fireEvent.click(screen.getByLabelText("选择 待审核草稿4"));
    fireEvent.click(screen.getByRole("button", { name: "批量通过所选" }));
    await waitFor(() =>
      expect(posts).toEqual([
        {
          command: "plan.update",
          payload: { action: "approve", ids: ["d2", "d4"] },
        },
      ]),
    );
    expect(
      screen.queryByRole("button", { name: "批量通过所选" }),
    ).not.toBeInTheDocument();
  });

  it("keeps plan selection and bulk actions limited to editable drafts still in the filter", async () => {
    const { posts } = renderPage();
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^全部/ }));
    expect(screen.getByLabelText("选择 周末咖啡店")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("全选当前列表"));
    const bar = screen.getByRole("region", { name: "批量操作" });
    expect(bar).toHaveTextContent("已选 2 篇");
    const mine = screen.getByLabelText("只看我需要处理的");
    fireEvent.click(mine);
    expect(
      screen.queryByLabelText("选择 通勤大衣怎么选"),
    ).not.toBeInTheDocument();
    expect(bar).toHaveTextContent("已选 1 篇");
    fireEvent.click(mine);
    expect(screen.getByLabelText("选择 通勤大衣怎么选")).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "批量通过" }));
    await waitFor(() =>
      expect(posts).toEqual([
        { command: "plan.update", payload: { action: "approve", ids: ["d1"] } },
      ]),
    );
  });

  it("keeps queue KPI counts, status filters, timelines and visible rows in sync", async () => {
    const { snapshot, host, Page } = fixture();
    const pending = snapshot.data.queue[0];
    snapshot.data.queue.push({
      ...pending,
      id: "running",
      source: "run",
      status: "running",
      title: "进行中的发布",
    });
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("执行队列");
    const blocks = document.querySelectorAll<HTMLElement>(".xhs-blk");
    expect(blocks).toHaveLength(2);
    expect(blocks[0].style.left).toBe(blocks[1].style.left);
    expect(blocks[0].style.top).not.toBe(blocks[1].style.top);
    fireEvent.click(screen.getByRole("button", { name: /^执行中\s/ }));
    expect(
      screen.getByRole("tab", { name: /执行中/, selected: true }),
    ).toHaveTextContent("1");
    expect(screen.getByText(/进行中的发布/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "确认执行" }),
    ).not.toBeInTheDocument();
    expect(document.querySelectorAll(".xhs-blk")).toHaveLength(1);
    const attention = screen.getByRole("button", { name: /^待处理/ });
    expect(attention).toHaveTextContent("1");
    fireEvent.click(attention);
    expect(screen.getByRole("button", { name: "确认执行" })).toBeVisible();
    expect(screen.queryByText(/进行中的发布/)).not.toBeInTheDocument();
    expect(document.querySelectorAll(".xhs-blk")).toHaveLength(1);
  });

  it("explains why a platform notice cannot be recorded before adding an account", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.accounts = [];
    snapshot.data.account_health = [];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("异常与告警");
    expect(screen.getByRole("button", { name: "登记平台通知" })).toBeDisabled();
    expect(screen.getByText(/添加账号后.*登记平台通知/)).toBeVisible();
  });

  it("sorts urgent devices first, filters queue statuses, and highlights unbound accounts", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.queue = [
      {
        id: "q-done",
        source: "run",
        kind: "nurture",
        device_id: "phone-ok",
        account_id: "a1",
        at: "2026-12-23T10:00:00Z",
        status: "completed",
      },
      {
        id: "q-blocked",
        source: "run",
        kind: "publish",
        device_id: "phone-bad",
        account_id: "a1",
        at: "2026-12-23T11:00:00Z",
        status: "blocked",
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("执行队列");
    expect(screen.getByLabelText("到点的发布策略")).toBeInTheDocument();
    expect(screen.getByText("1 个未绑定")).toBeInTheDocument();
    const badHeading = screen.getByRole("heading", { name: /phone-bad/ });
    const okHeading = screen.getByRole("heading", { name: /phone-ok/ });
    expect(
      badHeading.compareDocumentPosition(okHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /已完成/ }));
    expect(
      screen.queryByRole("heading", { name: /phone-bad/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /phone-ok/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /排队中/ }));
    expect(screen.getByText("当前筛选下没有任务")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    expect(
      screen.getByRole("heading", { name: /phone-bad/ }),
    ).toBeInTheDocument();
  });

  it("keeps old unresolved alerts visible without counting them as recent or newly paused", async () => {
    const { snapshot, host, Page } = fixture();
    const old = new Date(Date.now() - 9 * 86400000).toISOString();
    const today = new Date().toISOString();
    const paused = snapshot.data.alerts[0];
    snapshot.data.alerts = [
      { ...paused, at: old },
      { ...paused, id: "old", at: old, level: "auto", label: "过去的记录" },
      {
        ...paused,
        id: "recent",
        at: today,
        level: "auto",
        label: "今天的记录",
      },
    ];
    snapshot.data.accounts[0].paused = true;
    snapshot.data.accounts[0].safety_pause = { code: "rate_limited", at: old };
    snapshot.data.account_health[0].state = "paused";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("异常与告警");
    expect(screen.getByText("阿北 · 账号已暂停")).toBeVisible();
    expect(screen.queryByText("过去的记录")).toBeNull();
    expect(screen.getByText("今天的记录")).toBeVisible();
    expect(
      screen.getByRole("button", { name: /7 天内异常 1 1 次已自动处理/ }),
    ).toBeEnabled();
    expect(
      screen.getByText("今日自动暂停").closest(".xhs-stat"),
    ).toHaveTextContent("0—");
  });

  it("prevents a long platform notice from being silently truncated", async () => {
    const { posts } = renderPage();
    await openXhsTab("异常与告警");
    fireEvent.click(screen.getByRole("button", { name: "登记平台通知" }));
    const input = screen.getByLabelText("通知内容");
    const submit = screen.getByRole("button", { name: "登记" });
    const full = "提醒".repeat(100);
    fireEvent.change(input, { target: { value: full + "！" } });
    expect(screen.getByRole("alert")).toHaveTextContent("超出 1 字");
    expect(submit).toBeDisabled();
    expect(posts).toHaveLength(0);
    fireEvent.change(input, { target: { value: full } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(posts).toContainEqual({
        command: "notice.record",
        payload: { account_id: "a1", text: full, restricted: false },
      }),
    );
  });

  it("shows dash for zero paused alerts, online device pill, and health actions", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.alerts = [];
    snapshot.data.account_health = [
      {
        account_id: "a1",
        login: "ok",
        device_id: "phone",
        device_online: true,
        nurture_rate: 90,
        publish_ok: 1,
        publish_total: 1,
        publish_unknown: 0,
        notices: [],
        state: "healthy",
      },
    ];
    snapshot.devices = [{ device_id: "phone", name: "测试机", online: true }];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("异常与告警");
    expect(screen.getByText("全部正常")).toBeInTheDocument();
    expect(screen.getByText("健康账号").closest(".xhs-stat")).toHaveClass(
      "is-ok",
    );
    expect(
      screen.getByText("今日自动暂停").closest(".xhs-stat"),
    ).toHaveTextContent("—");
    expect(
      screen.getByRole("button", { name: "登记平台通知" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "导出健康记录" }),
    ).toBeInTheDocument();
    expect(screen.getByText("在线")).toBeInTheDocument();
  });

  it("filters run records by status tabs in RunPanel", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.runs = [
      {
        id: "r-run",
        kind: "publish",
        status: "running",
        account_id: "a1",
        created_at: "2026-12-23T08:00:00Z",
        draft_snapshot: { title: "进行中稿件" },
      },
      {
        id: "r-err",
        kind: "publish",
        status: "unknown",
        account_id: "a1",
        created_at: "2026-12-23T09:00:00Z",
        draft_snapshot: { title: "异常稿件" },
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("运行历史");
    expect(screen.getByText(/异常稿件/).closest(".xhs-row")).toHaveClass(
      "is-alert-bad",
    );
    fireEvent.click(screen.getByRole("tab", { name: /进行中/ }));
    expect(screen.getByText(/进行中稿件/)).toBeInTheDocument();
    expect(screen.queryByText(/异常稿件/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /待核验/ }));
    expect(screen.getByText("当前筛选下暂无运行记录")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看全部" }));
    expect(screen.getByText(/异常稿件/)).toBeInTheDocument();
  });

  it("places report KPIs above migration tools", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.reports = {
      date: "2026-12-23",
      dates: ["2026-12-22", "2026-12-23"],
      timezone: "Asia/Shanghai",
      totals: {
        runs: 3,
        planned: 6,
        browsed: 5,
        like: 2,
        collect: 1,
        follow: 0,
        unresolved_chunks: 1,
      },
      accounts: [],
      keywords: [
        {
          keyword: "通勤穿搭",
          planned: 3,
          browsed: 3,
          interactions: 1,
          unresolved_chunks: 0,
          verdict: "good",
        },
      ],
      home: { browsed: 2, interactions: 1, observations: 1 },
      anomalies: [],
      projects: {},
    };
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("复盘报表");
    const unresolved = screen.getByText("未决块");
    const migration = screen.getByText("同步与历史导入演练");
    expect(unresolved.closest(".xhs-stat")).toHaveClass("is-bad");
    expect(
      unresolved.compareDocumentPosition(migration) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("highlights the row being edited in ConsentPanel", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.authorizations = [
      {
        id: "c1",
        person: "王小美",
        role: "employee",
        covers: ["portrait"],
        account_ids: ["a1"],
        valid_from: "2026-01-01",
        valid_to: "2028-01-01",
        status: "active",
        proof_asset: "auth.pdf",
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("授权台账");
    const viewBtn = screen.getByRole("button", { name: "查看" });
    fireEvent.click(viewBtn);
    expect(viewBtn.closest("tr")).toHaveClass("is-selected");
  });

  it("renders string sensitive-word libraries without React key warnings", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      renderPage();
      await openXhsTab("自动化与风控");
      expect(screen.getByText("医疗美容")).toBeInTheDocument();
      const keyWarnings = errorSpy.mock.calls.filter((args) =>
        args.join(" ").includes('unique "key" prop'),
      );
      expect(keyWarnings).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("XHS combined workbench views", () => {
  it("carries an approved draft into a single preview and never approves or sends on navigation", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.prechecks = [
      { account_id: "a1", digest: "previous-preview" },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByLabelText("选择 秋天的天坛"));
    expect(screen.queryByRole("button", { name: "准备发布" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^待发布/ }));
    fireEvent.click(screen.getByLabelText("选择 通勤大衣怎么选"));
    fireEvent.click(screen.getByRole("button", { name: "准备发布" }));
    expect(screen.getByLabelText("草稿")).toHaveValue("d2");
    expect(screen.getByLabelText("账号")).toHaveValue("a1");
    expect(screen.queryByRole("button", { name: "确认并开始" })).toBeNull();
    expect(posts).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "生成操作预览" }));
    const preview = await screen.findByRole("region", { name: "操作预览" });
    expect(preview).toHaveTextContent("三个要点");
    expect(preview).toHaveTextContent("测试手机");
    expect(posts.map((p) => p.command)).toEqual(["run.precheck"]);
    fireEvent.click(screen.getByRole("button", { name: "确认并开始" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toEqual({
      command: "run.start",
      payload: {
        kind: "publish",
        draft_id: "d2",
        account_id: "a1",
        confirmed: true,
        confirm_digest: "prechecked-draft",
        idempotency_key: posts[0].payload.idempotency_key,
      },
    });
  });

  it("opens approved drafts in a prefilled, unsaved batch and clears them when changing projects", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.projects.push({ id: "p2", name: "另一项目" });
    snapshot.data.drafts[0].review_status = "approved";
    snapshot.data.drafts[1].account_id = "a2";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^待发布/ }));
    fireEvent.click(screen.getByLabelText("全选当前列表"));
    fireEvent.click(screen.getByRole("button", { name: "创建发布批次" }));
    expect(screen.getByLabelText("批次所属项目")).toHaveValue("p1");
    expect(screen.getByLabelText("第1篇草稿")).toHaveValue("d1");
    expect(screen.getByLabelText("第1篇账号")).toHaveValue("a1");
    expect(screen.getByLabelText("第2篇草稿")).toHaveValue("d2");
    expect(screen.getByLabelText("第2篇账号")).toHaveValue("a2");
    fireEvent.change(screen.getByLabelText("批次所属项目"), {
      target: { value: "p2" },
    });
    expect(screen.queryByLabelText("第1篇草稿")).toBeNull();
    expect(screen.getByRole("button", { name: "保存发布批次" })).toBeDisabled();
    expect(posts).toHaveLength(0);
  });

  it("restores the calendar week and keeps the task list filter when opening a note", async () => {
    const { snapshot, host, Page } = fixture();
    snapshot.data.drafts[1].scheduled_at = new Date(
      Date.now() + 7 * 86400000,
    ).toISOString();
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^待发布/ }));
    fireEvent.click(screen.getByRole("button", { name: "排期日历" }));
    fireEvent.click(screen.getByRole("button", { name: "下一周" }));
    fireEvent.click(screen.getByRole("button", { name: /通勤大衣怎么选/ }));
    expect(await screen.findByRole("article")).toHaveTextContent("三个要点");
    fireEvent.click(screen.getByRole("button", { name: "返回排期日历" }));
    expect(
      screen.getByRole("button", { name: /通勤大衣怎么选/ }),
    ).toHaveFocus();
    expect(
      screen.getByRole("button", { name: "回到本周" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "任务列表" }));
    expect(
      screen.getByRole("tab", { name: /^待发布/, selected: true }),
    ).toBeInTheDocument();
  });

  it("lets publish-only users reach the calendar without exposing editing controls", async () => {
    const { posts } = renderPage(["xhs.publish"]);
    await openXhsTab("内容计划");
    expect(screen.getByRole("heading", { name: "排期日历" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "新建草稿" })).toBeNull();
    await openXhsTab("发布管理");
    expect(screen.getByRole("button", { name: "生成操作预览" })).toBeDisabled();
    expect(posts).toHaveLength(0);
  });

  it("keeps active comments and replies in separate review contexts", async () => {
    const { posts } = renderPage(["xhs.comment"]);
    await openXhsTab("笔记维护");
    fireEvent.click(screen.getByLabelText("全选可审核"));
    expect(screen.getByRole("button", { name: "通过并发送" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "主动评论" }));
    expect(screen.queryByRole("button", { name: "通过并发送" })).toBeNull();
    expect(screen.getByText("手写评论草稿")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "收到的评论" }));
    expect(screen.getByLabelText("全选可审核")).not.toBeChecked();
    expect(posts).toHaveLength(0);
  });

  it("opens exactly the requested run, supports resetting and filters in server time", async () => {
    const { snapshot, host, Page, posts } = fixture();
    const run = {
      id: "review1",
      kind: "publish",
      account_id: "a1",
      status: "awaiting_verification",
      created_at: "2026-12-20T18:00:00Z",
      draft_snapshot: { title: "需要核实的发布" },
    };
    snapshot.data.runs = [
      run,
      {
        ...run,
        id: "review2",
        kind: "audit",
        account_id: "a2",
        created_at: "2026-12-20T12:00:00Z",
        draft_snapshot: { title: "其他任务" },
      },
    ];
    snapshot.data.queue = [
      { ...run, source: "run", device_id: "phone", at: run.created_at },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("执行队列");
    fireEvent.click(screen.getByRole("button", { name: "查看截图证据" }));
    expect(screen.getByText(/需要核实的发布/)).toBeVisible();
    expect(screen.queryByText(/其他任务/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    expect(screen.getByText(/其他任务/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("运行日期"), {
      target: { value: "2026-12-21" },
    });
    expect(screen.queryByText(/其他任务/)).toBeNull();
    expect(screen.getByText(/需要核实的发布/)).toBeVisible();
    expect(posts).toHaveLength(0);
  });
});

describe("XHS navigation and object scope", () => {
  it("exposes five groups and exactly sixteen page entries without starting work", async () => {
    const { posts } = renderPage();
    const grouped = {
      工作台: ["总览", "执行中心", "异常与告警"],
      账号与养号: ["项目管理", "账号管理", "养号计划"],
      内容与发布: ["内容计划", "发布管理", "素材库", "内容母版", "评论互动"],
      复盘: ["养号复盘", "内容表现"],
      设置: ["自动化与风控", "授权台账", "能力与配额"],
    };
    const groups = await screen.findByRole("group", { name: "运营分组" });
    expect(within(groups).getAllByRole("button")).toHaveLength(5);
    for (const [group, pages] of Object.entries(grouped)) {
      fireEvent.click(within(groups).getByRole("button", { name: group }));
      const nav = screen.getByRole("group", { name: group + "导航" });
      const buttons = within(nav).getAllByRole("button");
      expect(buttons.map((button) => button.textContent)).toEqual(pages);
      for (const button of buttons) {
        fireEvent.click(button);
        expect(button).toHaveAttribute("aria-pressed", "true");
      }
    }
    expect(posts).toHaveLength(0);
  });

  it("carries project context between personas and business docs while separating public records", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.projects.push({ id: "p2", name: "运动项目", version: 2 });
    snapshot.data.biz_docs = [
      { id: "b1", kind: "project", name: "秋冬大衣", project_id: "p1" },
      { id: "b2", kind: "project", name: "运动鞋", project_id: "p2" },
      { id: "b3", kind: "project", name: "通用配饰", shared: true },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("项目");
    fireEvent.change(screen.getByLabelText("当前项目"), {
      target: { value: "p2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "人设规划" }));
    expect(screen.getByLabelText("人设所属项目")).toHaveValue("p2");
    fireEvent.click(screen.getByRole("button", { name: "业务资料" }));
    expect(screen.getByLabelText("当前项目")).toHaveValue("p2");
    fireEvent.click(screen.getByRole("tab", { name: "产品与服务" }));
    expect(screen.getByText("运动鞋")).toBeVisible();
    expect(screen.queryByText("秋冬大衣")).toBeNull();
    expect(screen.queryByText("通用配饰")).toBeNull();
    fireEvent.change(screen.getByLabelText("当前项目"), {
      target: { value: "__shared__" },
    });
    fireEvent.click(screen.getByRole("tab", { name: "产品与服务" }));
    expect(screen.getByText("通用配饰")).toBeVisible();
    expect(screen.queryByText("运动鞋")).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it("selects the right new account, preserves its project and never starts a task from navigation", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.projects.push({ id: "p2", name: "旅行", version: 1 });
    snapshot.data.accounts.push({
      ...snapshot.data.accounts[0],
      name: "露营手记",
      id: "a3",
      project_id: "p2",
    });
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("账号与设备");
    function camping() {
      return within(
        screen.getByText("露营手记").closest(".xhs-row") as HTMLElement,
      );
    }
    expect(camping().queryByRole("button", { name: "老号接管" })).toBeNull();
    fireEvent.click(camping().getByRole("button", { name: "新号资料" }));
    expect(await screen.findByLabelText("选择新号")).toHaveValue("a3");
    fireEvent.click(screen.getByRole("button", { name: "返回账号列表" }));
    fireEvent.click(camping().getByRole("button", { name: "日常计划" }));
    expect(screen.getByLabelText("运营账号")).toHaveValue("a3");
    fireEvent.click(screen.getByRole("button", { name: "冷启动方案" }));
    expect(screen.getByLabelText("冷启动所属项目")).toHaveValue("p2");
    fireEvent.click(screen.getByRole("button", { name: "日常运营" }));
    expect(screen.getByLabelText("运营账号")).toHaveValue("a3");
    expect(posts).toHaveLength(0);
  });

  it("keeps takeover-only users inside the selected account and clears unrelated change orders", async () => {
    const { host, Page, snapshot, posts } = fixture(["xhs.takeover"]);
    snapshot.data.accounts.push({
      id: "a3",
      entry_mode: "existing",
      project_id: "p1",
      name: "第三个账号",
    });
    snapshot.data.audits = [
      { id: "au2", account_id: "a2", summary: "第二账号盘点" },
      { id: "au3", account_id: "a3", summary: "第三账号盘点" },
    ];
    snapshot.data.change_orders = [
      {
        id: "order2",
        account_id: "a2",
        fields: { nickname: "旧名称" },
        status: "draft",
      },
      {
        id: "order3",
        account_id: "a3",
        fields: { occupation: "花艺师" },
        status: "draft",
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("账号与设备");
    expect(screen.queryByRole("button", { name: "绑定手机" })).toBeNull();
    const row = within(
      screen.getByText("阿北").closest(".xhs-row") as HTMLElement,
    );
    fireEvent.click(row.getByRole("button", { name: "老号接管" }));
    expect(screen.getByLabelText("接管账号")).toHaveValue("a2");
    expect(screen.getByText("第二账号盘点")).toBeVisible();
    expect(screen.queryByText("第三账号盘点")).toBeNull();
    expect(screen.queryByText("occupation")).toBeNull();
    fireEvent.change(screen.getByLabelText("接管账号"), {
      target: { value: "a3" },
    });
    expect(screen.getByText("第三账号盘点")).toBeVisible();
    expect(screen.queryByText("第二账号盘点")).toBeNull();
    expect(screen.queryByText("nickname")).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it("keeps the legacy release link on history and separates audit from publish", async () => {
    const from = window.location.href;
    try {
      window.history.replaceState({}, "", "#tab=runs");
      const { posts } = renderPage(["xhs.analytics"]);
      expect(
        await screen.findByRole("heading", { name: "运行记录" }),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "执行中心" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.queryByRole("button", { name: "生成操作预览" })).toBeNull();
      expect(posts).toHaveLength(0);
    } finally {
      window.history.replaceState({}, "", from);
    }
  });

  it("shows a scoped read-only inbox, lead list and rules without enabling sends or changing access", async () => {
    const { snapshot, host, Page, posts } = fixture([]);
    snapshot.read_only = true;
    snapshot.license.status = "revoked";
    snapshot.license.read_features = ["xhs.comment"];
    snapshot.data.leads = [
      {
        id: "lead1",
        account_id: "a1",
        status: "new",
        comment: "想了解",
        note_title: "天坛",
        author: "张三",
        created_at: new Date().toISOString(),
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("笔记维护");
    expect(screen.getByRole("button", { name: "通过并发送" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "意向线索" }));
    expect(screen.getByText("“想了解”")).toBeVisible();
    expect(screen.getByRole("button", { name: "转交同事" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "回复规则" }));
    expect(screen.getByRole("button", { name: "管理短句" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "发布管理" }));
    expect(screen.getByText(/当前授权未包含/)).toBeVisible();
    expect(posts).toHaveLength(0);
  });
});

describe("XHS scheduling and preflight boundaries", () => {
  it("round trips a server-local time across midnight from the list to the editor", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.operation_clock.timezone = "America/Los_Angeles";
    snapshot.data.drafts[1].scheduled_at = "2027-01-03T00:45:00Z";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^待发布/ }));
    const date = screen.getByLabelText("通勤大衣怎么选 排期");
    expect(date).toHaveValue("2027-01-02T16:45");
    fireEvent.change(date, { target: { value: "2027-01-02T17:45" } });
    await waitFor(() =>
      expect(posts[0]).toEqual({
        command: "plan.update",
        payload: {
          action: "schedule",
          ids: ["d2"],
          scheduled_at: "2027-01-03T01:45:00.000Z",
        },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "通勤大衣怎么选" }));
    expect(await screen.findByLabelText("发布时间")).toHaveValue(
      "2027-01-02T17:45",
    );
    expect(screen.getByRole("article")).toHaveTextContent(
      "预计发布 2027-01-02 17:45",
    );
    expect(posts).toHaveLength(1);
  });

  it("rejects a nonexistent server clock hour before scheduling", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.operation_clock.timezone = "America/Los_Angeles";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.change(screen.getByLabelText("秋天的天坛 排期"), {
      target: { value: "2027-03-14T02:30" },
    });
    expect(await screen.findByText(/请重新选择发布时间/)).toBeVisible();
    expect(posts).toHaveLength(0);
  });

  it("does not reuse a prior preflight when the draft changes during review", async () => {
    const { snapshot, host, Page, posts } = fixture();
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("发布管理");
    fireEvent.change(screen.getByLabelText("草稿"), {
      target: { value: "d2" },
    });
    expect(screen.getByLabelText("账号")).toHaveValue("a1");
    snapshot.data.drafts[1].version++;
    fireEvent.click(screen.getByRole("button", { name: "生成操作预览" }));
    expect(await screen.findByText(/预览已失效/)).toBeVisible();
    expect(screen.getByRole("button", { name: "确认并开始" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "返回检查" }));
    fireEvent.click(screen.getByRole("button", { name: "生成操作预览" }));
    expect(await screen.findByText(/未取得本篇笔记的发布预检/)).toBeVisible();
    expect(posts.map((p) => p.command)).toEqual([
      "run.precheck",
      "run.precheck",
    ]);
  });

  it("does not offer batch submission for drafts from multiple projects", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.drafts[0].review_status = "approved";
    snapshot.data.drafts[0].project_id = "p2";
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("内容计划");
    fireEvent.click(screen.getByRole("tab", { name: /^待发布/ }));
    fireEvent.click(screen.getByLabelText("全选当前列表"));
    expect(screen.getByText("请分别发布不同项目的草稿")).toBeVisible();
    expect(screen.queryByRole("button", { name: "创建发布批次" })).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it("links unverified runs from alerts even when the account has no current warnings", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.alerts = [];
    snapshot.data.runs = [
      {
        id: "stopped",
        account_id: "a1",
        kind: "audit",
        status: "stopped_unverified",
      },
      { id: "ok", account_id: "a2", kind: "publish", status: "success" },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("异常与告警");
    expect(screen.queryByText("全部正常")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "查看待核验任务" }));
    expect(
      screen.getByRole("tab", { name: /^待核验/, selected: true }),
    ).toBeVisible();
    expect(screen.getByText("已停止 · 待对账")).toBeVisible();
    expect(screen.queryByText("成功")).toBeNull();
    expect(posts).toHaveLength(0);
  });
});

it("prefills template extraction from a reference without submitting until confirmed", async () => {
  const { snapshot, host, Page, posts } = fixture();
  snapshot.data.materials[0].kind = "reference";
  render(<Page host={host} license={snapshot.license} />);
  await openXhsTab("素材库");
  fireEvent.click(screen.getByRole("button", { name: "提交提炼母版" }));
  expect(screen.getByLabelText("样本标题")).toHaveValue("天坛");
  expect(screen.getByLabelText("样本正文")).toHaveValue("周末去了天坛");
  expect(posts).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "提取并保存" }));
  await waitFor(() =>
    expect(posts).toEqual([
      {
        command: "template.extract",
        payload: { title: "天坛", content: "周末去了天坛" },
      },
    ]),
  );
});

it("uses the chosen template for generation and retains it on the saved draft", async () => {
  const { posts } = renderPage();
  await openXhsTab("内容母版");
  fireEvent.click(screen.getByRole("button", { name: "用它创作" }));
  fireEvent.change(await screen.findByLabelText("内容主题与文案要求"), {
    target: { value: "冬季搭配" },
  });
  fireEvent.click(screen.getByRole("button", { name: "生成内容" }));
  expect(await screen.findByDisplayValue("本周穿搭建议")).toBeVisible();
  expect(posts.map((p) => p.command)).toEqual([
    "content.generate",
    "content.meta",
  ]);
  expect(posts[0].payload.template_id).toEqual("tpl_life");
  expect(posts[1].payload).toEqual({
    id: posts[0].payload.id,
    meta: { template_id: "tpl_life" },
  });
  expect(screen.getByLabelText("内容母版（自动匹配，可切换）")).toHaveValue(
    "tpl_life",
  );
  expect(screen.queryByText("未保存")).toBeNull();
});

describe("原始回执与盘点完整性", () => {
  it("shows an untitled post and a missing overlap even after reaching the end", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.audits = [
      {
        id: "after-skip",
        account_id: "a2",
        status: "partial",
        verified: false,
        evidence: {
          evidenceCompleteness: "partial",
          evidenceReasons: ["page_gap"],
          listEndObserved: true,
          scrollPages: 4,
          pageGapCount: 1,
          metrics: { visibleNoteCount: 1, visibleLikes: 0, visibleReads: 96 },
          observations: [
            {
              type: "笔记",
              title: "",
              untitled: true,
              date: "07-27",
              likes: 0,
              reads: 96,
            },
          ],
        },
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("老号接管");
    fireEvent.change(screen.getByLabelText("接管账号"), {
      target: { value: "a2" },
    });
    expect(await screen.findByText(/已观察到列表末尾/)).toHaveTextContent(
      "可能漏读作品",
    );
    fireEvent.click(screen.getByText(/逐篇核对/));
    expect(
      screen.getByText("无标题笔记 · 07-27 · 阅读 96 · 点赞 0"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "确认审计基线" })).toBeNull();
    expect(posts).toHaveLength(0);
  });

  it("offers recovery only for an unresolved read and does not redispatch or confirm", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.runs = ["audit", "reply_delete"].map((kind) => ({
      kind,
      id: kind + "-1",
      account_id: "a2",
      task_id: "xhs_" + kind,
      read_authorization: "active",
      status: "interrupted",
    }));
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("老号接管");
    fireEvent.change(screen.getByLabelText("接管账号"), {
      target: { value: "a2" },
    });
    const button = await screen.findByRole("button", { name: "恢复原回执" });
    expect(posts).toHaveLength(0);
    fireEvent.click(button);
    await waitFor(() =>
      expect(posts).toEqual([
        {
          command: "run.recover_read",
          payload: { run_id: "audit-1", confirmed: true },
        },
      ]),
    );
  });
  it("keeps partial and historical evidence visible without offering an active baseline action", async () => {
    const { snapshot, host, Page, posts } = fixture();
    snapshot.data.audits = [
      {
        id: "short",
        account_id: "a2",
        status: "partial",
        verified: false,
        evidence: {
          evidenceCompleteness: "partial",
          listEndObserved: false,
          scrollPages: 9,
          unknownMetricCount: 1,
          metrics: { visibleNoteCount: 1, visibleLikes: 0 },
          observations: [{ title: "样本记录", likes: 0, reads: null }],
        },
      },
      {
        id: "old",
        account_id: "a2",
        status: "pending_confirmation",
        verified: true,
        evidence: {},
      },
    ];
    render(<Page host={host} license={snapshot.license} />);
    await openXhsTab("老号接管");
    fireEvent.change(screen.getByLabelText("接管账号"), {
      target: { value: "a2" },
    });
    expect(await screen.findByText(/未读到列表末尾/)).toHaveTextContent(
      "1 项指标未知",
    );
    expect(screen.getByText("完整性未知")).toBeInTheDocument();
    expect(screen.getByText(/逐篇核对/)).toHaveTextContent(
      "阅读 未知 · 点赞 0",
    );
    expect(screen.getByRole("button", { name: "确认审计基线" })).toBeDisabled();
    expect(posts).toHaveLength(0);
  });
});
