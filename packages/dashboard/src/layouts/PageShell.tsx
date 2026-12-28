import type { ReactNode } from "react";
import { Segmented, Typography } from "antd";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import AgentSelector from "../components/AgentSelector";
import RemoteDisconnectBanner from "../components/RemoteDisconnectBanner";
import { useAgent } from "../context/AgentContext";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  titleRowEndPadding,
  DESKTOP_NO_DRAG_CLASS,
} from "../utils/desktopChrome";
import styles from "./PageShell.module.less";

const { Title, Text } = Typography;

/** One option for URL-synced path tabs (Workbench / Personalization). */
export interface PathTabOption {
  value: string;
  label: string;
  icon: ReactNode;
}

export interface PathTabsConfig {
  value: string;
  options: PathTabOption[];
  onChange: (value: string | number) => void;
}

interface PageShellProps {
  title: string;
  subtitle?: string;
  /** Right-aligned action buttons shown alongside the title. */
  actions?: React.ReactNode;
  /**
   * Path tabs shared by Workbench / Personalization:
   * desktop → title-row actions; mobile → full-width bar above content.
   */
  pathTabs?: PathTabsConfig;
  /** Render agent picker below the title row, outside the scrollable content card. */
  agentScoped?: boolean;
  /**
   * Where the agent picker sits (desktop): ``bar`` (chips under the title) or
   * ``inline`` (a 当前专家 select at the right of the title row).
   */
  agentPicker?: "bar" | "inline";
  /** Desktop path tabs: segmented control in the title row, or underline tabs below it. */
  tabsStyle?: "segmented" | "underline";
  /** Include team hosts in the agent picker (memory / channels). */
  showTeams?: boolean;
  /** Omit managed experts from the agent picker (tools / plugins / MBTI). */
  hideManaged?: boolean;
  /** When true, the content area does not scroll; children fill remaining height. */
  fill?: boolean;
  /**
   * Drop the white content card: sections inside render their own cards
   * (iSpace settings / list pages).
   */
  bare?: boolean;
  /**
   * Override the visual gap between the title row and the content below it
   * (default 24px; 12px when agentScoped). Tab shells default this to 8px.
   */
  titleGap?: number;
  /**
   * Override total bottom breathing room when explicitly requested.
   */
  bottomGap?: number;
  children: React.ReactNode;
}

function PathTabsSegmented({
  pathTabs,
  isMobile,
}: {
  pathTabs: PathTabsConfig;
  isMobile: boolean;
}) {
  return (
    <Segmented
      size={isMobile ? "small" : "middle"}
      value={pathTabs.value}
      block={isMobile}
      className={isMobile ? styles.pathTabsMobileSegmented : undefined}
      onChange={pathTabs.onChange}
      options={pathTabs.options.map((opt) => ({
        value: opt.value,
        label: isMobile ? (
          opt.label
        ) : (
          <span className={styles.pathTabLabel}>
            {opt.icon}
            {opt.label}
          </span>
        ),
      }))}
    />
  );
}

/**
 * Universal page wrapper for every non-fullscreen, non-Chat page.
 *
 * Visual contract (master spec §5 / sub-project ② spec §6.2):
 *  - iSpace: 28px top / 32px sides / 48px bottom (design `.dk-page`),
 *    content fills the available desktop width
 *  - Title row: 24px / 700 weight, fixed (does not scroll with content)
 *  - Subtitle: 13px / secondary colour, 6px below title
 *  - Optional agent bar (`agentScoped`): below title, outside content card
 *  - Gap between title row and content: 24px (12px + agent bar when scoped)
 *  - Content: surface-1 card, hairline border, 16px radius, 20px padding
 *    (`bare` drops the card for pages whose sections are cards themselves)
 *  - Only the content area scrolls internally
 *  - `actions` slot: right-aligned in the title row
 *  - `pathTabs`: desktop in title row; mobile full-width bar in content
 *
 * Tabbed helpers: `PageShell.FillTabs` (Ant Tabs) and `PageShell.Tabbed`
 * (custom tab bar) pin the tab chrome and scroll only the body on desktop.
 */
function PageShell({
  title,
  subtitle,
  actions,
  pathTabs,
  agentScoped,
  agentPicker = "bar",
  tabsStyle = "segmented",
  showTeams,
  hideManaged,
  fill,
  bare,
  titleGap,
  bottomGap,
  children,
}: PageShellProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const inlinePicker = Boolean(
    agentScoped && agentPicker === "inline" && !isMobile,
  );
  const underline = Boolean(pathTabs && tabsStyle === "underline" && !isMobile);
  const { activeAgent } = useAgent();
  const outerPad = isMobile ? 12 : 32;
  const outerPadTop = isMobile ? 12 : 28;
  const outerPadEnd = isMobile ? 12 : 48;
  const contentPad = bare ? 0 : isMobile ? 12 : 20;
  const hasBottomGap = bottomGap !== undefined;
  /** Fill layout, or mobile path-tabs that must stay pinned above the body. */
  const pinBody = Boolean(fill || (isMobile && pathTabs));
  /**
   * iOS PWA home-indicator band. When the content area scrolls, the inset
   * belongs at the end of the scrollport so it is only spent once the user
   * reaches the bottom; a fixed outer pad would waste it on every screen.
   * Pinned bodies cannot scroll clear of the indicator, so they keep it
   * outside the card.
   */
  const safeBottom = "env(safe-area-inset-bottom, 0px)";
  const outerPadBottom = hasBottomGap
    ? "0px"
    : pinBody
      ? `calc(${outerPadEnd}px + ${safeBottom})`
      : `${outerPadEnd}px`;

  const picker = inlinePicker ? (
    <span className={styles.agentInline}>
      <Sparkles size={14} aria-hidden />
      <span className={styles.agentInlineLabel}>
        {t("agentSelector.current", "当前专家：")}
      </span>
      <AgentSelector
        variant="select"
        showLabel={false}
        showTeams={showTeams}
        hideManaged={hideManaged}
      />
    </span>
  ) : null;
  const titleActions =
    !isMobile && pathTabs && !underline ? (
      <>
        <PathTabsSegmented pathTabs={pathTabs} isMobile={false} />
        {actions}
        {picker}
      </>
    ) : actions || picker ? (
      <>
        {actions}
        {picker}
      </>
    ) : null;

  return (
    <div
      data-page-shell="root"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        padding: `${outerPadTop}px ${outerPad}px ${outerPadBottom}`,
        boxSizing: "border-box",
        overflow: "hidden",
        width: "100%",
        maxWidth: "none",
        marginInline: 0,
      }}
    >
      {/* Title row — fixed, never scrolls */}
      <div
        data-page-shell="header"
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
          flexShrink: 0,
          marginBottom: underline
            ? 20
            : agentScoped && !inlinePicker
              ? 12
              : (titleGap ?? 24),
          paddingRight: titleRowEndPadding(outerPad),
        }}
      >
        <div data-page-shell="title-group">
          <Title
            level={4}
            style={{
              margin: 0,
              lineHeight: 1.2,
              fontSize: isMobile ? 20 : 24,
              fontWeight: 700,
              letterSpacing: "-0.01em",
              color: "var(--text-heading)",
            }}
          >
            {title}
          </Title>
          {subtitle && (
            <Text
              type="secondary"
              style={{ fontSize: 13, marginTop: 6, display: "block" }}
            >
              {subtitle}
            </Text>
          )}
        </div>
        {titleActions && (
          <div
            data-page-shell="actions"
            className={`${styles.titleActions} ${DESKTOP_NO_DRAG_CLASS}`}
          >
            {titleActions}
          </div>
        )}
      </div>

      {underline && pathTabs ? (
        <div className={styles.ltabs} role="tablist">
          {pathTabs.options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={pathTabs.value === opt.value}
              className={
                pathTabs.value === opt.value
                  ? `${styles.ltab} ${styles.ltabActive}`
                  : styles.ltab
              }
              onClick={() => pathTabs.onChange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      ) : null}

      {agentScoped && !inlinePicker && (
        <div data-page-shell="agent-bar" className={styles.agentBar}>
          <AgentSelector showTeams={showTeams} hideManaged={hideManaged} />
        </div>
      )}

      {/* Content — scrolls internally. Tighter side padding on mobile so
         tabbed pages get more usable horizontal space. Path tabs on mobile
         pin above the body (same chrome as Workbench / Personalization). */}
      <div
        data-page-shell="content"
        className={`${DESKTOP_NO_DRAG_CLASS} ${styles.content}${
          bare ? ` ${styles.contentBare}` : ""
        }`}
        style={{
          flex: 1,
          padding: contentPad,
          paddingBottom: hasBottomGap
            ? pinBody
              ? `${bottomGap}px`
              : `calc(${bottomGap}px + ${safeBottom})`
            : pinBody
              ? contentPad
              : `calc(${contentPad}px + ${safeBottom})`,
          // Mobile: never create a page-level horizontal scrollbar; wide
          // tables scroll via antd scroll.x inside their own wrapper.
          overflowX: pinBody || isMobile ? "hidden" : "auto",
          overflowY: pinBody ? "hidden" : "auto",
          minHeight: 0,
          minWidth: 0,
          display: pinBody ? "flex" : undefined,
          flexDirection: pinBody ? "column" : undefined,
        }}
      >
        {isMobile && pathTabs && (
          <div className={styles.pathTabsMobile}>
            <PathTabsSegmented pathTabs={pathTabs} isMobile />
          </div>
        )}
        {agentScoped && activeAgent?.bridge_disconnected ? (
          <RemoteDisconnectBanner
            connectionName={activeAgent.bridge_connection_name}
            inbound={Boolean(activeAgent.bridge_inbound)}
          />
        ) : null}
        {children}
      </div>
    </div>
  );
}

type TabbedShellProps = Omit<PageShellProps, "fill" | "children"> & {
  children: ReactNode;
};

/** Ant Design Tabs: pin nav, scroll only the active pane (desktop). */
function PageShellFillTabs({ children, titleGap, ...shell }: TabbedShellProps) {
  const isMobile = useIsMobile();
  return (
    <PageShell {...shell} titleGap={titleGap ?? 8} fill={!isMobile}>
      <div className={styles.fillTabs}>{children}</div>
    </PageShell>
  );
}

type PageShellTabbedProps = TabbedShellProps & {
  /** Custom tab bar rendered above the scrollable body. */
  tabBar: ReactNode;
  /** Pin body as a non-scrolling flex column so inner tab content owns scrolling. */
  pinBody?: boolean;
};

/** Custom tab bar + scrollable body (desktop pins the bar). */
function PageShellTabbed({
  tabBar,
  pinBody = false,
  children,
  titleGap,
  ...shell
}: PageShellTabbedProps) {
  const isMobile = useIsMobile();
  return (
    <PageShell {...shell} titleGap={titleGap ?? 8} fill={!isMobile}>
      <div className={styles.tabbed}>
        {tabBar}
        <div
          className={
            pinBody
              ? `${styles.tabbedBody} ${styles.tabbedBodyPinned}`
              : styles.tabbedBody
          }
        >
          {children}
        </div>
      </div>
    </PageShell>
  );
}

PageShell.FillTabs = PageShellFillTabs;
PageShell.Tabbed = PageShellTabbed;

export default PageShell;
export { styles as pageShellStyles };
export type { PageShellProps };
