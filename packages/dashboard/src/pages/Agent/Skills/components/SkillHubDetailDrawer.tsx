// dashboard/src/pages/Agent/Skills/components/SkillHubDetailDrawer.tsx
import type { ReactNode } from "react";
import { Drawer, Button, Tag, Empty, Modal } from "antd";
import {
  CircleCheck,
  Download,
  LayoutGrid,
  List,
  RefreshCw,
  Star,
  X,
  Zap,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { isEnterpriseDesktopShell } from "../../../../utils/enterpriseShell";
import { SkillArtwork, skillTopic } from "./SkillFolder";
import detailModalStyles from "../../../../components/EnterpriseCapabilityHubBar/EnterpriseDetailModal.module.less";

export interface SkillHubSkill {
  slug: string;
  name: string;
  description: string;
  version: string;
  // Optional rich fields returned by the rankings API (absent from search).
  description_zh?: string;
  downloads?: number;
  installs?: number;
  stars?: number;
  verified?: boolean;
  iconUrl?: string | null;
  category?: string;
  labels?: Record<string, unknown> | null;
}

interface SkillHubDetailDrawerProps {
  open: boolean;
  skill: SkillHubSkill | null;
  onClose: () => void;
  onInstall: (skill: SkillHubSkill) => void;
  installing: boolean;
  isInstalled: boolean;
  picking?: boolean;
  busy?: boolean;
}

function requiresApiKey(skill: SkillHubSkill): boolean {
  const v = skill.labels?.["requires_api_key"];
  return v === true || v === "true";
}

function fmt(n?: number): string {
  if (typeof n !== "number") return "—";
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}w`;
  return n.toLocaleString();
}

function Stat({
  icon,
  value,
  label,
}: {
  icon: ReactNode;
  value: string;
  label: string;
}) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
      }}
    >
      <div
        style={{
          fontSize: 18,
          fontWeight: 600,
          color: "var(--fn-text-primary)",
          lineHeight: 1.2,
        }}
      >
        {value}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          fontSize: 12,
          color: "var(--fn-text-tertiary)",
        }}
      >
        {icon}
        {label}
      </div>
    </div>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontSize: 12,
        fontWeight: 500,
        letterSpacing: 0.3,
        color: "var(--fn-text-tertiary)",
        marginBottom: 10,
      }}
    >
      {children}
    </div>
  );
}

export function SkillHubDetailDrawer({
  open,
  skill,
  onClose,
  onInstall,
  installing,
  isInstalled,
  picking = false,
  busy,
}: SkillHubDetailDrawerProps) {
  const { t } = useTranslation();
  const enterpriseShell = isEnterpriseDesktopShell();

  if (!skill) return null;

  const desc = skill.description_zh || skill.description;
  const hasStats =
    typeof skill.downloads === "number" ||
    typeof skill.installs === "number" ||
    typeof skill.stars === "number";

  if (enterpriseShell) {
    return (
      <Modal
        open={open}
        onCancel={onClose}
        footer={null}
        closable={false}
        centered
        width={500}
        destroyOnHidden
        rootClassName={detailModalStyles.modalWrap}
      >
        <div className={detailModalStyles.inner}>
          <div className={detailModalStyles.topRow}>
            <div className={detailModalStyles.identity}>
              <div className={detailModalStyles.avatarBox}>
                <SkillArtwork
                  compact
                  topic={skillTopic(skill)}
                  iconUrl={skill.iconUrl}
                />
              </div>
              <div className={detailModalStyles.titleCol}>
                <div className={detailModalStyles.titleLine}>
                  <h3 className={detailModalStyles.title}>{skill.name}</h3>
                  {skill.verified && (
                    <CircleCheck
                      size={15}
                      style={{
                        color: "var(--tabby-switch, #00a86b)",
                        flexShrink: 0,
                      }}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className={detailModalStyles.ctaBtn}
                  disabled={busy || installing || (picking && isInstalled)}
                  onClick={() => onInstall(skill)}
                >
                  {installing
                    ? t("common.loading", "安装中…")
                    : picking
                      ? t(
                          isInstalled
                            ? "experts.skillAlreadySelected"
                            : "experts.pickSkill",
                        )
                      : isInstalled
                        ? t("skills.reinstall", "重新安装")
                        : t("skills.install", "安装")}
                </button>
              </div>
            </div>
            <button
              type="button"
              className={detailModalStyles.closeBtn}
              aria-label={t("common.close", "关闭")}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>

          <p className={detailModalStyles.desc}>
            {desc || t("skills.noDescription")}
          </p>

          {(skill.category || requiresApiKey(skill)) && (
            <div className={detailModalStyles.tagRow}>
              {skill.category ? (
                <span className={detailModalStyles.pillTag}>
                  {skill.category}
                </span>
              ) : null}
              {requiresApiKey(skill) ? (
                <span className={detailModalStyles.pillTag}>
                  {t("skills.requiresApiKey")}
                </span>
              ) : null}
            </div>
          )}

          <div className={detailModalStyles.metricsRow}>
            <div className={detailModalStyles.metricItem}>
              <span className={detailModalStyles.metricVal}>
                {skill.version
                  ? `v${skill.version.replace(/^v/, "")}`
                  : "v1.0.0"}
              </span>
              <span className={detailModalStyles.metricLabel}>
                {t("enterpriseShell.hub.version", "版本")}
              </span>
            </div>
            {hasStats && (
              <>
                <div className={detailModalStyles.metricItem}>
                  <span className={detailModalStyles.metricVal}>
                    <Zap size={14} />
                    {fmt(skill.installs ?? skill.stars)}
                  </span>
                  <span className={detailModalStyles.metricLabel}>
                    {t("enterpriseShell.hub.installsCount", "安装量")}
                  </span>
                </div>
                <div className={detailModalStyles.metricItem}>
                  <span className={detailModalStyles.metricVal}>
                    <Download size={14} />
                    {fmt(skill.downloads)}
                  </span>
                  <span className={detailModalStyles.metricLabel}>
                    {t("enterpriseShell.hub.downloadsCount", "下载量")}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className={detailModalStyles.section}>
            <span className={detailModalStyles.sectionTitle}>
              <List size={14} />
              {t("common.more", "更多")}
            </span>
            <div className={detailModalStyles.idBar}>ID: {skill.slug}</div>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Drawer
      placement="right"
      onClose={onClose}
      open={open}
      width={520}
      destroyOnHidden
      title={
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            minWidth: 0,
          }}
        >
          {skill.iconUrl ? (
            <img
              src={skill.iconUrl}
              alt=""
              style={{
                width: 36,
                height: 36,
                borderRadius: 9,
                objectFit: "cover",
                flexShrink: 0,
              }}
            />
          ) : (
            <span
              style={{
                width: 36,
                height: 36,
                borderRadius: 9,
                flexShrink: 0,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                background: "var(--fn-color-brand-bg, rgba(79,110,247,0.12))",
                color: "var(--fn-color-brand)",
                fontSize: 18,
              }}
            >
              <Zap size={18} fill="currentColor" />
            </span>
          )}
          <span
            style={{
              fontSize: 16,
              fontWeight: 600,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {skill.name}
          </span>
          {skill.verified && (
            <CircleCheck
              size={15}
              style={{ color: "var(--fn-text-brand)", flexShrink: 0 }}
            />
          )}
        </div>
      }
      styles={{ body: { padding: "20px 24px" } }}
      footer={
        <Button
          type={isInstalled ? "default" : "primary"}
          size="large"
          icon={isInstalled ? <RefreshCw size={14} /> : <Download size={14} />}
          loading={installing}
          disabled={installing}
          onClick={() => onInstall(skill)}
          style={{ width: "100%" }}
        >
          {installing
            ? t("skills.installing")
            : isInstalled
              ? t("skills.reinstall")
              : t("skills.install")}
        </Button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        {/* Tags row: version + status + api-key + category */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
          }}
        >
          <Tag bordered={false} style={{ background: "var(--fn-bg-tertiary)" }}>
            {t("skills.skillVersion")} {skill.version || "—"}
          </Tag>
          {isInstalled && <Tag color="green">{t("skills.installed")}</Tag>}
          {requiresApiKey(skill) && (
            <Tag color="orange">{t("skills.requiresApiKey")}</Tag>
          )}
          {skill.category && <Tag bordered={false}>{skill.category}</Tag>}
        </div>

        {/* Stats card */}
        {hasStats && (
          <div
            style={{
              display: "flex",
              alignItems: "stretch",
              padding: "16px 8px",
              background: "var(--fn-bg-tertiary)",
              borderRadius: 12,
            }}
          >
            <Stat
              icon={<Download size={14} />}
              value={fmt(skill.downloads)}
              label={t("skills.downloads")}
            />
            <div
              style={{ width: 1, background: "var(--fn-card-border-normal)" }}
            />
            <Stat
              icon={<LayoutGrid size={14} fill="currentColor" />}
              value={fmt(skill.installs)}
              label={t("skills.installs")}
            />
            <div
              style={{ width: 1, background: "var(--fn-card-border-normal)" }}
            />
            <Stat
              icon={<Star size={14} fill="currentColor" />}
              value={fmt(skill.stars)}
              label={t("skills.stars")}
            />
          </div>
        )}

        {/* Description */}
        <div>
          <FieldLabel>{t("skills.skillDescription")}</FieldLabel>
          {desc ? (
            <div
              style={{
                fontSize: 14,
                lineHeight: 1.7,
                color: "var(--fn-text-primary)",
              }}
            >
              {desc}
            </div>
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={t("skills.noDescription")}
            />
          )}
        </div>

        {/* Slug */}
        <div>
          <FieldLabel>ID / Slug</FieldLabel>
          <div
            style={{
              fontSize: 13,
              fontFamily: "var(--fn-font-mono, monospace)",
              padding: "10px 14px",
              background: "var(--fn-bg-tertiary)",
              borderRadius: 8,
              wordBreak: "break-all",
              color: "var(--fn-text-secondary)",
            }}
          >
            {skill.slug}
          </div>
        </div>
      </div>
    </Drawer>
  );
}
