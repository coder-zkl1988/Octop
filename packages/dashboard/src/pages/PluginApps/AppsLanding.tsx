import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Descriptions,
  Empty,
  Input,
  Modal,
  Segmented,
  Spin,
  Typography,
  message,
} from "antd";
import cx from "classnames";
import { Check, Download, Info, Puzzle, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageShell from "../../layouts/PageShell";
import { useAgent } from "../../context/AgentContext";
import {
  pluginAppAccess,
  pluginAppsApi,
  type PluginApp,
} from "../../api/modules/pluginApps";
import { useAuthImageSrc } from "../../hooks/useAuthImageSrc";
import { needsAuthBlobFetch } from "../../utils/toolMediaBlocks";
import styles from "./AppsLanding.module.less";
import {
  enterprisePluginsApi,
  pluginsApi,
  type EnterprisePlugin,
  type InstalledPlugin,
} from "../../api/modules/plugins";

const { Paragraph, Text } = Typography;

type Tab = "mine" | "market";
/** Who gets a newly installed plugin. */
type InstallTarget = "all" | "current" | "off";
type Filter = "all" | "installable" | "installed";

interface Row {
  id: string;
  name: string;
  meta: string;
  summary: string;
  hasUi: boolean;
  installed: boolean;
  required: boolean;
  tools: string[];
  enabled: boolean;
  /** plugin.yaml ``icon``: emoji, or an image URL. */
  icon?: string | null;
  /** Licensed capabilities shown as chips, and how many the plugin has. */
  features?: string[];
  featureTotal?: number;
  access?: ReturnType<typeof pluginAppAccess>;
  /** Market only: what the enterprise allows for this plugin. */
  item?: EnterprisePlugin;
}

/** Capability names of licensed plugin apps (feature key → label). */
const FEATURE_LABELS: Record<string, string> = {
  "xhs.content": "内容创作",
  "xhs.publish": "内容发布",
  "xhs.ops": "运营管理",
  "xhs.comment": "评论互动",
  "xhs.takeover": "账号托管",
  "xhs.analytics": "数据分析",
};

/** Icon tile colours for plugins without an icon, picked from the id. */
const WASHES = ["b", "c", "g", "p", "y", "o"] as const;
const washOf = (id: string) =>
  WASHES[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % WASHES.length];

function isImageIcon(icon: string): boolean {
  return (
    /^(https?:)?\/\//i.test(icon) ||
    icon.startsWith("/") ||
    icon.startsWith("data:image/")
  );
}

function AuthImg({ url, alt }: { url: string; alt: string }) {
  const authNeeded = needsAuthBlobFetch(url);
  const { src } = useAuthImageSrc(authNeeded ? url : "");
  const shown = authNeeded ? src : url;
  return shown ? (
    <img className={styles.logo} src={shown} alt={alt} />
  ) : (
    <span className={cx(styles.wash, styles.washC)} aria-hidden />
  );
}

function AppIcon({ row }: { row: Row }) {
  const icon = (row.icon || "").trim();
  if (icon && isImageIcon(icon)) return <AuthImg url={icon} alt={row.name} />;
  const wash = washOf(row.id);
  return (
    <span
      className={cx(styles.wash, styles[`wash${wash.toUpperCase()}`])}
      aria-hidden
    >
      {icon || <Puzzle size={16} />}
    </span>
  );
}

/** Operations plugins on the roadmap, shown so members know they are coming. */
const COMING_SOON = [
  { name: "抖音运营", kind: "短视频运营", initial: "抖", color: "#111" },
  { name: "视频号运营", kind: "视频号运营", initial: "视", color: "#fa9d3b" },
];

const kindLabel = (kind: string) =>
  kind === "official" ? "官方" : kind === "third_party" ? "第三方" : "";

/** Installed apps and plugins, and the ones the enterprise allows this member to install. */
export default function AppsLanding() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("mine");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [apps, setApps] = useState<PluginApp[] | null>(null);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [allowed, setAllowed] = useState<{
    enforced: boolean;
    items: EnterprisePlugin[];
  }>({ enforced: false, items: [] });
  const [busy, setBusy] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const { activeAgent } = useAgent();
  const [installing, setInstalling] = useState<{
    row: Row;
    target: InstallTarget;
  } | null>(null);
  const [asking, setAsking] = useState<{ row: Row; reason: string } | null>(
    null,
  );

  const load = useCallback(async () => {
    const [appList, pluginList, enterprise] = await Promise.all([
      pluginAppsApi.list().catch(() => [] as PluginApp[]),
      pluginsApi.list().catch(() => [] as InstalledPlugin[]),
      // Not signed in to an enterprise, or it set no list: nothing is restricted.
      enterprisePluginsApi
        .list()
        .catch(() => ({ enforced: false, items: [] as EnterprisePlugin[] })),
    ]);
    setApps(appList);
    setInstalled(pluginList.filter((p) => !p.error));
    setAllowed({
      enforced: Boolean(enterprise?.enforced),
      items: enterprise?.items ?? [],
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const byId = useMemo(
    () => Object.fromEntries(allowed.items.map((i) => [i.id, i])),
    [allowed],
  );

  const mine: Row[] = useMemo(() => {
    const appIds = new Set((apps ?? []).map((a) => a.id));
    const fromApps = (apps ?? []).map((a) =>
      rowOf(a.id, a.name, a.version, true, a),
    );
    const fromPlugins = installed
      .filter((p) => !appIds.has(p.id) && p.enabled !== false)
      .map((p) => rowOf(p.id, p.name ?? p.id, p.version, Boolean(p.ui?.entry)));
    return [...fromApps, ...fromPlugins];

    function rowOf(
      id: string,
      name: string,
      version: string | number | undefined,
      hasUi: boolean,
      app?: PluginApp,
    ): Row {
      const plugin = installed.find((p) => p.id === id);
      const item = byId[id];
      const license = app?.license;
      const access = app && pluginAppAccess(app);
      // A licensed app is assigned by the enterprise admin: show its term.
      const term =
        license && access !== "locked"
          ? license.expires_at
            ? `至 ${String(license.expires_at).slice(0, 10)}`
            : "不限期"
          : "";
      const known = Object.keys(FEATURE_LABELS).filter((key) =>
        key.startsWith(`${id.split("-")[0]}.`),
      );
      return {
        id,
        name: item?.name || name,
        meta: [
          license ? "" : kindLabel(item?.kind ?? ""),
          version ? `v${version}` : "",
          term,
        ]
          .filter(Boolean)
          .join(" · "),
        summary:
          (item?.builtin && plugin?.description) ||
          item?.summary ||
          plugin?.description ||
          "",
        hasUi,
        installed: true,
        required: Boolean(item?.required),
        tools: (plugin?.tools ?? []).map((t) => t.name),
        enabled: plugin?.enabled !== false,
        icon: plugin?.icon,
        access,
        features: license
          ? known.filter((key) => (license.features ?? []).includes(key))
          : undefined,
        featureTotal: known.length || undefined,
      };
    }
  }, [apps, installed, byId]);

  const market: Row[] = useMemo(
    () =>
      allowed.items
        .filter((i) => !i.builtin)
        .map((i) => ({
          id: i.id,
          name: i.name,
          meta: [kindLabel(i.kind), i.version ? `v${i.version}` : ""]
            .filter(Boolean)
            .join(" · "),
          summary: i.summary,
          hasUi: Boolean(installed.find((p) => p.id === i.id)?.ui?.entry),
          installed: i.installed,
          required: i.required,
          tools: (installed.find((p) => p.id === i.id)?.tools ?? []).map(
            (t) => t.name,
          ),
          enabled: i.enabled,
          icon: installed.find((p) => p.id === i.id)?.icon,
          item: i,
        }))
        .filter(
          (r) =>
            filter === "all" ||
            (filter === "installed"
              ? r.installed
              : !r.installed && r.item?.installable !== false),
        )
        .filter((r) => {
          const needle = query.trim().toLowerCase();
          return (
            !needle ||
            r.name.toLowerCase().includes(needle) ||
            r.summary.toLowerCase().includes(needle)
          );
        }),
    [allowed, installed, filter, query],
  );

  const install = async (row: Row, target: InstallTarget) => {
    setBusy(row.id);
    try {
      const onlyAgent =
        target === "current" ? (activeAgent?.agent_id ?? undefined) : undefined;
      await enterprisePluginsApi.install(row.id, target !== "off", onlyAgent);
      message.success(
        target === "off"
          ? `${row.name} 已安装，还没有启用`
          : target === "current"
            ? `${row.name} 已安装，只给 ${activeAgent?.name ?? "当前专家"} 启用`
            : `${row.name} 已安装并启用`,
      );
      setInstalling(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "安装失败");
    } finally {
      setBusy("");
    }
  };

  const ask = async () => {
    if (!asking) return;
    setBusy(asking.row.id);
    try {
      await enterprisePluginsApi.request(asking.row.id, asking.reason.trim());
      message.success("申请已提交，管理员同意后会远程启用到这台电脑");
      setAsking(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "提交失败");
    } finally {
      setBusy("");
    }
  };

  const uninstall = async (row: Row) => {
    setBusy(row.id);
    try {
      await pluginsApi.uninstall(row.id);
      message.success(`${row.name} 已卸载`);
      setRemoving(null);
      setDetail(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "卸载失败");
    } finally {
      setBusy("");
    }
  };

  const open = (row: Row) =>
    row.hasUi
      ? navigate(`/apps/${encodeURIComponent(row.id)}`)
      : setDetail(row);

  const status = (row: Row) =>
    row.access === "unassigned" || row.access === "locked" ? (
      <span className="is-badge is-badge--dot">
        {t(
          row.access === "unassigned"
            ? "pluginApps.pendingAssignment"
            : "pluginApps.pendingLicense",
        )}
      </span>
    ) : row.access === "read" ? (
      <span className="is-badge">{t("pluginApps.readOnly")}</span>
    ) : row.required || row.access === "write" ? (
      <span className="is-badge is-badge--dot is-badge--brand">
        管理员已启用
      </span>
    ) : row.installed ? (
      <span className="is-badge is-badge--dot is-badge--success">已安装</span>
    ) : row.item?.installable === false ? (
      <span className="is-badge">需管理员启用</span>
    ) : null;

  const card = (row: Row) => (
    <section key={row.id} className={styles.card}>
      <div className={styles.top}>
        <AppIcon row={row} />
        <div className={styles.titles}>
          <div className={styles.name}>{row.name}</div>
          <div className={styles.meta}>{row.meta}</div>
        </div>
        {status(row)}
      </div>
      <div className={styles.desc}>
        {row.summary || "这个插件没有填写说明。"}
      </div>
      {row.features?.length ? (
        <div className={styles.chips}>
          {row.features.map((key) => (
            <span key={key} className="is-badge is-badge--success">
              <Check size={12} aria-hidden />
              {FEATURE_LABELS[key]}
            </span>
          ))}
        </div>
      ) : null}
      {row.item?.request?.status === "rejected" && (
        <div className={styles.rejected}>
          管理员没有同意
          {row.item.request.note ? `：${row.item.request.note}` : "。"}
        </div>
      )}
      <div className={styles.foot}>
        {row.installed ? (
          <Button
            autoInsertSpace={false}
            size="small"
            type="primary"
            onClick={() => open(row)}
          >
            打开
          </Button>
        ) : row.item?.installable === false ? (
          row.item.request?.status === "pending" ? (
            <span>已申请，等管理员处理</span>
          ) : (
            <Button
              autoInsertSpace={false}
              size="small"
              onClick={() => setAsking({ row, reason: "" })}
            >
              {row.item.request?.status === "rejected"
                ? "重新申请"
                : "申请启用"}
            </Button>
          )
        ) : (
          <Button
            autoInsertSpace={false}
            size="small"
            type="primary"
            icon={<Download size={13} />}
            loading={busy === row.id}
            onClick={() => setInstalling({ row, target: "all" })}
          >
            安装
          </Button>
        )}
        {!row.installed && row.item && (
          <Button
            autoInsertSpace={false}
            size="small"
            onClick={() => setDetail(row)}
          >
            查看详情
          </Button>
        )}
        {row.installed &&
          (row.features && row.featureTotal ? (
            <span className={styles.footEnd}>
              已分配 {row.features.length} / {row.featureTotal} 项能力
            </span>
          ) : row.required ? (
            <span className={styles.footEnd}>由管理员远程启用，不能卸载</span>
          ) : (
            row.id !== "xhs-ops" && (
              <Button
                autoInsertSpace={false}
                size="small"
                type="text"
                onClick={() => setRemoving(row)}
              >
                卸载
              </Button>
            )
          ))}
      </div>
    </section>
  );

  const grid = (rows: Row[]) => (
    <div className={styles.grid}>{rows.map(card)}</div>
  );

  const note = (text: string) => (
    <div className={styles.note}>
      <Info size={16} aria-hidden />
      <div>{text}</div>
    </div>
  );

  return (
    <PageShell
      title="应用"
      subtitle="已安装的应用与插件。你可以从企业允许的清单里自行安装，管理员也可以远程为你启用。"
      bare
    >
      <div className={styles.ltabs} role="tablist">
        {(
          [
            ["mine", "我的应用"],
            ["market", "插件市场"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={cx(styles.ltab, tab === key && styles.ltabActive)}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {apps === null ? (
        <Spin />
      ) : tab === "mine" ? (
        mine.length === 0 ? (
          <Empty description="还没有安装应用。去「插件市场」看看企业允许安装的插件。" />
        ) : (
          <div className={styles.stack}>
            {grid(mine)}
            {mine.some((r) => r.required) &&
              note(
                "「管理员已启用」的应用由企业管理员远程下发到这台电脑，随企业策略更新，不能卸载。",
              )}
          </div>
        )
      ) : (
        <div className={styles.stack}>
          <div className={styles.toolbar}>
            <Input
              allowClear
              className={styles.search}
              prefix={<Search size={14} aria-hidden />}
              placeholder="搜索插件"
              aria-label="搜索插件"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className={styles.filters} role="tablist">
              {(
                [
                  ["all", "全部"],
                  ["installable", "可安装"],
                  ["installed", "已安装"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  className={cx(
                    styles.filter,
                    filter === key && styles.filterActive,
                  )}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {market.length === 0 ? (
            <Empty
              description={
                allowed.enforced
                  ? "这个分类下没有插件"
                  : "企业还没有设置允许安装的插件清单"
              }
            />
          ) : (
            grid(market)
          )}
          {note(
            "这里只显示企业允许安装的插件。没有看到需要的插件？请联系企业管理员把它加入允许清单。",
          )}
          <div className={styles.grid}>
            {COMING_SOON.map((item) => (
              <section
                key={item.name}
                className={cx(styles.card, styles.soon)}
                aria-label={`${item.name}，即将接入`}
              >
                <div className={styles.top}>
                  <span
                    aria-hidden="true"
                    className={styles.wash}
                    style={{ background: item.color, color: "#fff" }}
                  >
                    {item.initial}
                  </span>
                  <div className={styles.titles}>
                    <div className={styles.name}>{item.name}</div>
                    <div className={styles.meta}>{item.kind}</div>
                  </div>
                  <span className="is-badge">即将接入</span>
                </div>
                <div className={styles.desc}>
                  上线后由企业管理员开通并分配。
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={!!detail}
        title={detail?.name}
        onCancel={() => setDetail(null)}
        footer={
          detail && !detail.installed ? (
            <>
              <Button onClick={() => setDetail(null)}>关闭</Button>
              {detail.item?.installable === false ? (
                detail.item.request?.status !== "pending" && (
                  <Button
                    type="primary"
                    onClick={() => {
                      setAsking({ row: detail, reason: "" });
                      setDetail(null);
                    }}
                  >
                    申请启用
                  </Button>
                )
              ) : (
                <Button
                  type="primary"
                  onClick={() => {
                    setInstalling({ row: detail, target: "all" });
                    setDetail(null);
                  }}
                >
                  安装
                </Button>
              )}
            </>
          ) : (
            <>
              {detail && !detail.required && detail.id !== "xhs-ops" && (
                <Button onClick={() => setRemoving(detail)}>卸载</Button>
              )}
              <Button onClick={() => setDetail(null)}>关闭</Button>
              <Button type="primary" onClick={() => navigate("/")}>
                去对话里使用
              </Button>
            </>
          )
        }
      >
        {detail &&
          (detail.installed ? (
            <>
              <Descriptions
                column={1}
                size="small"
                items={[
                  {
                    key: "state",
                    label: "状态",
                    children: detail.enabled ? "已启用" : "已停用",
                  },
                  {
                    key: "tools",
                    label: "工具",
                    children: detail.tools.join("、") || "没有声明工具",
                  },
                ]}
              />
              <Paragraph type="secondary" style={{ marginTop: 12 }}>
                这个插件没有自己的界面。启用后，专家会在对话里按需调用它的工具。
              </Paragraph>
            </>
          ) : (
            detail.item && <PluginFacts item={detail.item} />
          ))}
      </Modal>

      <Modal
        open={!!installing}
        title={`安装 ${installing?.row.name ?? ""}`}
        okText="安装"
        cancelText="取消"
        okButtonProps={{ loading: busy === installing?.row.id }}
        onCancel={() => setInstalling(null)}
        onOk={() =>
          installing && void install(installing.row, installing.target)
        }
      >
        {installing?.row.item && (
          <>
            <PluginFacts item={installing.row.item} />
            <div style={{ marginTop: 12 }}>
              <Text>安装后启用到</Text>
              <div style={{ marginTop: 6 }}>
                <Segmented<InstallTarget>
                  value={installing.target}
                  onChange={(target) =>
                    setInstalling({ ...installing, target })
                  }
                  options={[
                    { value: "all", label: "所有专家" },
                    {
                      value: "current",
                      label: "只给当前专家",
                      disabled: !activeAgent,
                    },
                    { value: "off", label: "先不启用" },
                  ]}
                />
              </div>
              {installing.target === "current" && activeAgent && (
                <Paragraph
                  type="secondary"
                  style={{ fontSize: 12, marginTop: 8 }}
                >
                  只有「{activeAgent.name}
                  」能用它。你的其他专家和之后新建的专家默认不启用，可以在专家的「工具」里单独打开。
                </Paragraph>
              )}
            </div>
          </>
        )}
      </Modal>

      <Modal
        open={!!asking}
        title="申请启用"
        okText="提交申请"
        cancelText="取消"
        okButtonProps={{
          loading: busy === asking?.row.id,
          disabled: !asking?.reason.trim(),
        }}
        onCancel={() => setAsking(null)}
        onOk={() => void ask()}
      >
        {asking && (
          <>
            <Paragraph type="secondary">
              管理员同意后会远程启用到这台电脑。
            </Paragraph>
            <Descriptions
              column={1}
              size="small"
              items={[
                { key: "plugin", label: "插件", children: asking.row.name },
              ]}
            />
            <Input.TextArea
              style={{ marginTop: 12 }}
              rows={3}
              maxLength={300}
              aria-label="用途"
              placeholder="告诉管理员你想用它做什么"
              value={asking.reason}
              onChange={(e) => setAsking({ ...asking, reason: e.target.value })}
            />
          </>
        )}
      </Modal>

      <Modal
        open={!!removing}
        title={`卸载 ${removing?.name ?? ""}`}
        okText="卸载"
        okButtonProps={{ danger: true, loading: busy === removing?.id }}
        cancelText="取消"
        onCancel={() => setRemoving(null)}
        onOk={() => removing && void uninstall(removing)}
      >
        卸载后专家不能再使用这个插件的工具，插件产生的文件保留。可以随时重新安装。
      </Modal>
    </PageShell>
  );
}

const SCAN_LABEL: Record<string, string> = {
  pass: "扫描通过",
  hint: "有提示项",
  high: "高风险",
};

/** What a member should know before installing or asking for a plugin. */
function PluginFacts({ item }: { item: EnterprisePlugin }) {
  const allowedTools = item.tools.filter((t) => !item.toolsDenied.includes(t));
  return (
    <Descriptions
      column={1}
      size="small"
      items={[
        {
          key: "version",
          label: "版本",
          children: [item.version && `v${item.version}`, kindLabel(item.kind)]
            .filter(Boolean)
            .join(" · "),
        },
        {
          key: "scan",
          label: "安全扫描",
          children: SCAN_LABEL[item.scan] ?? "—",
        },
        {
          key: "tools",
          label: "会用到的工具",
          children: allowedTools.join("、") || "插件包里没有找到工具名",
        },
        {
          key: "limits",
          label: "企业限制",
          children: item.toolsDenied.length
            ? `企业关闭了 ${item.toolsDenied.join("、")}，专家看不到这些工具`
            : "没有额外限制",
        },
      ]}
    />
  );
}
