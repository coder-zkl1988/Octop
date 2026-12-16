import { useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Button, Drawer, Input, Modal, Result, Spin, Tag, Tooltip } from "antd";
import { message } from "@/utils/antdMessage";

import {
  Bookmark,
  CheckCircle,
  Download,
  Layers,
  Lightbulb,
  List,
  MessageCircle,
  RefreshCw,
  Search,
  X,
  Zap,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { setPendingPrefillText } from "../../Chat/hooks/chatStore";
import detailModalStyles from "../../../components/EnterpriseCapabilityHubBar/EnterpriseDetailModal.module.less";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ExpertSkillMatch } from "./ExpertSkillMatch";
import cx from "classnames";
import PillScroller from "../../../components/PillScroller";
import {
  expertMarketApi,
  type ExpertMarketQuickPrompt,
  type MarketExpert,
} from "../../../api/modules/expertMarket";
import type { PublishedExpert } from "../../../api/modules/publishedExperts";
import { PublishedExpertCard } from "./PublishedExpertCard";
import { OctopEmptyMascot } from "../../../components/EmptyState";
import { FadeInImg } from "../../../components/FadeInImg";
import type { ExpertCatalogState } from "../../../hooks/useExpertCatalog";
import { useAgent } from "../../../context/AgentContext";
import Markdown from "../../../components/Markdown/LazyMarkdown";
import { apiErrorMessage } from "../../../utils/apiError";
import { isCatalogNetworkError } from "../../../utils/networkError";
import { pickLocale } from "../../../utils/localizedText";
import { pastelIconBackground } from "../../../utils/pastelIconBackground";
import {
  parseWorkflowFrontmatterMeta,
  splitMarkdownFrontmatter,
} from "../../../utils/markdown";
import { ExpertIcon, iconForName } from "./iconForName";
import {
  matchesTemplate,
  MARKET_SCENE_FEATURED,
  visibleMarketExperts,
} from "./marketFeatured";
import { interactiveDivProps } from "@/utils/a11y";
import styles from "../index.module.less";

interface ExpertMarketTabProps {
  catalog: ExpertCatalogState;
  lang: "zh" | "en";
  installedExpertIds: Set<string>;
  onRequestCreate: (expert: MarketExpert) => void;
  publishedExperts: PublishedExpert[];
  publishedLoading: boolean;
  onInstallPublished: (expert: PublishedExpert) => void;
  onPublishedChanged: () => void;
}

const SCENE_ALL = "";
const SOURCE_REMOTE = "remote";
const SOURCE_PUBLISHED = "published";

function descOf(expert: MarketExpert, lang: "zh" | "en"): string {
  return pickLocale(expert.description, lang) || "";
}

function labelOf(expert: MarketExpert, lang: "zh" | "en"): string {
  return pickLocale(expert.label, lang) || expert.slug;
}

function sceneLabel(scene: string, t: TFunction): string {
  if (!scene) return t("experts.sceneAll", "全部");
  return t(`experts.scenes.${scene}`, { defaultValue: scene });
}

function promptText(
  prompt: ExpertMarketQuickPrompt,
  lang: "zh" | "en",
  field: "title" | "description",
): string {
  return pickLocale(prompt[field], lang) || "";
}

function taskExampleTexts(expert: MarketExpert, lang: "zh" | "en"): string[] {
  const raw = expert.task_examples;
  if (!raw) return [];
  const primary = lang === "zh" ? raw.zh : raw.en;
  const fallback = lang === "zh" ? raw.en : raw.zh;
  const picked = primary?.length ? primary : fallback;
  return (picked ?? []).map((item) => item.trim()).filter(Boolean);
}

export default function ExpertMarketTab({
  catalog,
  lang,
  installedExpertIds,
  onRequestCreate,
  publishedExperts,
  publishedLoading,
  onInstallPublished,
  onPublishedChanged,
}: ExpertMarketTabProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const enterpriseShell = isEnterpriseDesktopShell();
  const {
    items,
    loading,
    localError,
    portalError,
    reload: reloadMarket,
  } = catalog;
  const { agents, setActiveAgent } = useAgent();
  const scenes = useMemo(
    () => [...new Set(items.map((e) => e.scene || "").filter(Boolean))],
    [items],
  );
  const [limit, setLimit] = useState(36);
  const [activeScene, setActiveScene] = useState(MARKET_SCENE_FEATURED);
  const [source, setSource] = useState<
    typeof SOURCE_REMOTE | typeof SOURCE_PUBLISHED
  >(SOURCE_REMOTE);
  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState<MarketExpert | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const version = useRef(0);
  const closeDetail = () => {
    version.current++;
    setSelected(null);
    setDetailLoading(false);
  };

  const openDetail = async (expert: MarketExpert) => {
    const current = ++version.current;
    setSelected(expert);
    if (expert.bundled && enterpriseShell) {
      setDetailLoading(false);
      return;
    }
    setDetailLoading(true);
    try {
      if (expert.bundled) {
        const detail = await expertMarketApi.bundledDetail(expert.id);
        const soul = detail.file_contents?.find(
          (file) => file.name === "SOUL.md",
        )?.content;
        if (current === version.current)
          setSelected({ ...expert, content: { [lang]: soul } });
      } else {
        const detail = await expertMarketApi.get(expert.slug);
        if (current === version.current)
          setSelected({ ...detail, bundled: false });
      }
    } catch (err) {
      if (current === version.current)
        message.error(
          apiErrorMessage(err, t("experts.marketDetailLoadFailed"), t),
        );
    } finally {
      if (current === version.current) setDetailLoading(false);
    }
  };

  const openCreate = (expert: MarketExpert) => {
    closeDetail();
    onRequestCreate(expert);
  };

  const selectedTaskExamples = selected ? taskExampleTexts(selected, lang) : [];

  const visibleItems = useMemo(() => {
    const queryText = keyword.trim();
    const filtered = queryText
      ? items.filter(
          (item) =>
            matchesTemplate(item, queryText) ||
            [
              ...(item.preferred_skills ?? []),
              ...(item.skill_profile?.optional_skills ?? []),
            ].some((id) =>
              t("experts.skillNames." + id, { defaultValue: id })
                .toLowerCase()
                .includes(queryText.toLowerCase()),
            ) ||
            item.skill_profile?.tools.some((id) =>
              t("tools." + id, { defaultValue: id })
                .toLowerCase()
                .includes(queryText.toLowerCase()),
            ) ||
            sceneLabel(item.scene || "", t)
              .toLowerCase()
              .includes(queryText.toLowerCase()),
        )
      : items;
    return visibleMarketExperts(filtered, activeScene, Boolean(queryText));
  }, [activeScene, items, keyword, t]);

  const sceneOptions = useMemo(
    () => [
      {
        value: MARKET_SCENE_FEATURED,
        label: t("experts.sceneFeatured", "精选"),
      },
      {
        value: SCENE_ALL,
        label: sceneLabel(SCENE_ALL, t) + " (" + items.length + ")",
      },
      ...scenes.map((scene) => ({
        value: scene,
        label: sceneLabel(scene, t),
      })),
    ],
    [scenes, items.length, t],
  );

  const workflowDoc = useMemo(() => {
    const raw =
      selected?.content?.[lang] ||
      selected?.content?.zh ||
      selected?.content?.en ||
      "";
    if (!raw.trim()) {
      return {
        body: "",
        meta: parseWorkflowFrontmatterMeta(null),
      };
    }
    const split = splitMarkdownFrontmatter(raw);
    return {
      body: split.body,
      meta: parseWorkflowFrontmatterMeta(split.raw),
    };
  }, [lang, selected]);

  const queryText = keyword.trim();
  const catalogReady = items.length > 0;
  const catalogFailed =
    !loading && !catalogReady && Boolean(portalError || localError);
  const initialLoading = loading && !catalogReady;
  const refreshing = loading && catalogReady;
  const networkFailure = isCatalogNetworkError(portalError, "NETWORK_ERROR");
  const skills = selected ? (
    <ExpertSkillMatch expert={selected} lang={lang} />
  ) : null;
  const visiblePublished = useMemo(() => {
    const query = queryText.toLowerCase();
    if (!query) return publishedExperts;
    return publishedExperts.filter((expert) =>
      [expert.name, expert.description, expert.creator_username].some((part) =>
        (part ?? "").toLowerCase().includes(query),
      ),
    );
  }, [publishedExperts, queryText]);
  const publishedOnly = source === SOURCE_PUBLISHED;
  const publishedCards =
    visiblePublished.length > 0 ? (
      <div className={styles.cardGrid}>
        {visiblePublished.map((expert) => (
          <PublishedExpertCard
            key={expert.id}
            expert={expert}
            onInstall={onInstallPublished}
            onDeleted={onPublishedChanged}
          />
        ))}
      </div>
    ) : null;
  const showSceneTabs =
    source === SOURCE_REMOTE &&
    !catalogFailed &&
    catalogReady &&
    !queryText &&
    sceneOptions.length > 1;

  return (
    <div className={styles.marketContainer}>
      {!initialLoading && (
        <div className={cx(styles.gridToolbar, styles.marketSourceRow)}>
          <div className={styles.marketSourceTabs} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={source === SOURCE_REMOTE}
              className={cx(
                styles.marketSourceTab,
                source === SOURCE_REMOTE && styles.marketSourceTabActive,
              )}
              onClick={() => setSource(SOURCE_REMOTE)}
            >
              {t("experts.marketSourceRemote")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === SOURCE_PUBLISHED}
              className={cx(
                styles.marketSourceTab,
                source === SOURCE_PUBLISHED && styles.marketSourceTabActive,
              )}
              onClick={() => setSource(SOURCE_PUBLISHED)}
            >
              {t("experts.published.scene")}
            </button>
          </div>
          <div
            className={cx(styles.gridToolbarRight, styles.marketToolbarRight)}
          >
            <Input
              className={styles.marketSearch}
              prefix={<Search size={14} />}
              allowClear
              value={keyword}
              placeholder={t("experts.marketSearchPlaceholder")}
              onChange={(e) => {
                setLimit(36);
                setKeyword(e.target.value);
              }}
            />
            <button
              className={styles.toolbarIconBtn}
              disabled={refreshing}
              onClick={() => {
                onPublishedChanged();
                reloadMarket();
              }}
              type="button"
            >
              <RefreshCw
                size={14}
                className={refreshing ? styles.spinning : undefined}
              />
            </button>
          </div>
        </div>
      )}

      {!publishedOnly &&
      catalogReady &&
      (Boolean(portalError) || localError) &&
      !loading ? (
        <div className={styles.localNotice} role="status">
          {t(
            portalError ? "experts.portalOffline" : "experts.templatesOffline",
          )}
          <Button size="small" type="link" onClick={() => void reloadMarket()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}
      {showSceneTabs ? (
        <PillScroller
          className={styles.marketSceneScroller}
          options={sceneOptions}
          active={activeScene}
          onSelect={(scene) => {
            setActiveScene(scene);
            setLimit(36);
          }}
          prevLabel={t("experts.marketScenePrev")}
          nextLabel={t("experts.marketSceneNext")}
        />
      ) : null}

      {initialLoading ? (
        <div className={styles.marketStage}>
          <Spin />
        </div>
      ) : publishedOnly ? (
        publishedCards ?? (
          <div className={styles.emptyState}>
            <div className={styles.emptyHint}>
              {publishedLoading
                ? null
                : queryText
                ? t("experts.filterEmpty")
                : t("experts.published.emptyHint")}
            </div>
          </div>
        )
      ) : catalogFailed ? (
        <>
          <div className={styles.marketStage}>
            <Result
              className={styles.marketLoadResult}
              icon={<OctopEmptyMascot size={120} />}
              title={t("experts.marketLoadFailed")}
              subTitle={
                networkFailure
                  ? t("apiErrors.NETWORK_ERROR")
                  : t("experts.marketUnavailable")
              }
              extra={
                <Button
                  type="primary"
                  loading={refreshing}
                  onClick={() => {
                    onPublishedChanged();
                    reloadMarket();
                  }}
                >
                  {t("common.retry")}
                </Button>
              }
            />
          </div>
        </>
      ) : (
        <>
          {visibleItems.length === 0 ? (
            <div className={styles.emptyState}>
              <Layers size={48} style={{ color: "var(--fn-text-tertiary)" }} />
              <div className={styles.emptyTitle}>
                {t("experts.emptyMarket")}
              </div>
              <div className={styles.emptyHint}>
                {t("experts.emptyMarketHint")}
              </div>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {visibleItems.slice(0, limit).map((expert) => {
                const installed = installedExpertIds.has(expert.id);
                const label = labelOf(expert, lang);
                const desc = descOf(expert, lang);
                const accent = expert.color || "#6366f1";
                const featured = expert.featured === true;
                return (
                  <div
                    key={expert.id}
                    className={styles.expertTemplateCard}
                    {...interactiveDivProps(() => void openDetail(expert))}
                    style={
                      {
                        "--expert-accent": accent,
                      } as CSSProperties
                    }
                  >
                    {featured ? (
                      <Tooltip title={t("experts.featuredHint")}>
                        <span
                          className={styles.marketFeaturedMark}
                          aria-label={t("experts.sceneFeatured", "精选")}
                        >
                          <Bookmark
                            size={16}
                            fill="currentColor"
                            strokeWidth={1.75}
                            aria-hidden
                          />
                        </span>
                      </Tooltip>
                    ) : null}
                    <div
                      className={cx(
                        styles.agentCard2Header,
                        styles.agentCard2HeaderCentered,
                        featured && styles.marketCardHeaderFeatured,
                      )}
                    >
                      <div
                        className={styles.agentCard2Icon}
                        style={{ color: accent }}
                      >
                        <ExpertIcon
                          iconUrl={expert.icon_url}
                          iconName={expert.icon_name || "zap"}
                          size={expert.icon_url ? 44 : 26}
                          className={
                            expert.icon_url
                              ? styles.agentCard2IconFill
                              : undefined
                          }
                        />
                      </div>
                      <div className={styles.agentCard2TitleBlock}>
                        <div className={styles.agentCard2NameRow}>
                          <div className={styles.agentCard2Name} title={label}>
                            {label}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className={styles.agentCard2Desc}>
                      {desc || t("experts.noMarketDescription")}
                    </div>
                    <div className={styles.agentCard2Footer}>
                      <div className={styles.agentCard2Chips}>
                        <span className={styles.marketMeta}>
                          <Zap size={13} />
                          {t("experts.marketSkillCount", {
                            count:
                              expert.skill_count ??
                              expert.skill_slugs?.length ??
                              0,
                          })}
                        </span>
                        {installed ? (
                          <div className={styles.expertInstalledLabel}>
                            <CheckCircle size={12} />
                            {t("experts.installedBadge")}
                          </div>
                        ) : null}
                      </div>
                      <Button
                        size="small"
                        type="primary"
                        className={styles.marketCreateBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreate(expert);
                        }}
                      >
                        {installed
                          ? t("experts.createAgainFromMarket")
                          : t("experts.createFromMarket")}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {visibleItems.length > limit ? (
            <div className={styles.showMore}>
              <Button onClick={() => setLimit((n) => n + 36)}>
                {t("experts.showMore", {
                  remaining: visibleItems.length - limit,
                })}
              </Button>
            </div>
          ) : null}
        </>
      )}

      {enterpriseShell ? (
        <Modal
          open={!!selected}
          onCancel={closeDetail}
          footer={null}
          closable={false}
          centered
          width={520}
          destroyOnHidden
          rootClassName={detailModalStyles.modalWrap}
        >
          {selected && (
            <div
              className={cx(detailModalStyles.inner, styles.expertDetailBody)}
            >
              <div className={detailModalStyles.topRow}>
                <div className={detailModalStyles.identity}>
                  <div className={detailModalStyles.avatarBox}>
                    {selected.icon_url ? (
                      <FadeInImg
                        src={selected.icon_url}
                        alt=""
                        className={detailModalStyles.avatarImg}
                      />
                    ) : (
                      iconForName(selected.icon_name || "sparkles", 26)
                    )}
                  </div>
                  <div className={detailModalStyles.titleCol}>
                    <div className={detailModalStyles.titleLine}>
                      <h3 className={detailModalStyles.title}>
                        {labelOf(selected, lang)}
                      </h3>
                    </div>
                    <button
                      type="button"
                      className={detailModalStyles.ctaBtn}
                      onClick={() => openCreate(selected)}
                    >
                      {installedExpertIds.has(selected.id)
                        ? t("enterpriseShell.hub.summonAgain", "再次召唤")
                        : t("enterpriseShell.hub.summon", "召唤")}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className={detailModalStyles.closeBtn}
                  aria-label={t("common.close", "关闭")}
                  onClick={closeDetail}
                >
                  <X size={16} />
                </button>
              </div>

              <p className={detailModalStyles.desc}>
                {descOf(selected, lang) || t("experts.noMarketDescription")}
              </p>

              {(selected.scene ||
                selected.sub_scene ||
                workflowDoc.meta.packageType) && (
                <div className={detailModalStyles.tagRow}>
                  {selected.scene ? (
                    <span className={detailModalStyles.pillTag}>
                      {sceneLabel(selected.scene, t)}
                    </span>
                  ) : null}
                  {selected.sub_scene ? (
                    <span className={detailModalStyles.pillTag}>
                      {selected.sub_scene}
                    </span>
                  ) : null}
                  {workflowDoc.meta.packageType ? (
                    <span className={detailModalStyles.pillTag}>
                      {workflowDoc.meta.packageType}
                    </span>
                  ) : null}
                </div>
              )}

              <div className={detailModalStyles.metricsRow}>
                <div className={detailModalStyles.metricItem}>
                  <span className={detailModalStyles.metricVal}>
                    {selected.bundled
                      ? t("experts.sourceLocal")
                      : t("experts.sourceMarket")}
                  </span>
                  <span className={detailModalStyles.metricLabel}>
                    {t("experts.sourceLabel")}
                  </span>
                </div>
                <div className={detailModalStyles.metricItem}>
                  <span className={detailModalStyles.metricVal}>
                    <Zap size={14} />
                    {selected.skill_count ?? selected.skill_slugs?.length ?? 0}
                  </span>
                  <span className={detailModalStyles.metricLabel}>
                    {t("enterpriseShell.hub.skillsCount", "包含技能")}
                  </span>
                </div>
              </div>

              {skills}
              {detailLoading ? (
                <div style={{ textAlign: "center", padding: "12px 0" }}>
                  <Spin size="small" />
                </div>
              ) : (selected.quick_prompts?.length ?? 0) > 0 ||
                selectedTaskExamples.length > 0 ? (
                <div className={detailModalStyles.section}>
                  <span className={detailModalStyles.sectionTitle}>
                    <Lightbulb size={14} />
                    {t("enterpriseShell.hub.expertHelps", "专家帮你做")}
                  </span>
                  <div className={detailModalStyles.promptList}>
                    {(selected.quick_prompts?.length
                      ? selected.quick_prompts
                          .slice(0, 3)
                          .map(
                            (c) =>
                              promptText(c, lang, "description") ||
                              promptText(c, lang, "title"),
                          )
                      : selectedTaskExamples.slice(0, 3)
                    ).map((text, idx) => (
                      <button
                        key={`${text}-${idx}`}
                        type="button"
                        className={detailModalStyles.promptItem}
                        onClick={() => {
                          const agent = agents.find(
                            (a) => a.template_name === selected.id && !a.bridge,
                          );
                          if (!agent) {
                            openCreate(selected);
                            return;
                          }
                          setPendingPrefillText(text);
                          setActiveAgent(agent.agent_id);
                          closeDetail();
                          navigate("/chat/" + agent.agent_id, {
                            state: { prefillInput: text },
                          });
                        }}
                      >
                        <span>“{text}”</span>
                        <MessageCircle
                          size={15}
                          className={detailModalStyles.promptItemIcon}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className={detailModalStyles.section}>
                <span className={detailModalStyles.sectionTitle}>
                  <List size={14} />
                  {t("common.more", "更多")}
                </span>
                <div className={detailModalStyles.idBar}>
                  ID: {selected.slug || selected.id}
                </div>
              </div>
            </div>
          )}
        </Modal>
      ) : (
        <Drawer
          open={!!selected}
          width={560}
          styles={{ wrapper: { maxWidth: "100vw" } }}
          destroyOnHidden
          onClose={closeDetail}
          title={selected ? labelOf(selected, lang) : ""}
          footer={
            selected ? (
              <Button
                type="primary"
                size="large"
                block
                icon={<Download size={14} />}
                onClick={() => openCreate(selected)}
              >
                {installedExpertIds.has(selected.id)
                  ? t("experts.createAgainFromMarket")
                  : t("experts.createFromMarket")}
              </Button>
            ) : null
          }
        >
          {selected && (
            <div className={styles.marketDrawerBody}>
              <p className={styles.marketDrawerDesc}>
                {descOf(selected, lang) || t("experts.noMarketDescription")}
              </p>
              {skills}
              <div>
                <div className={styles.marketSectionTitle}>
                  {t("experts.marketQuickPrompts")}
                </div>
                {detailLoading ? (
                  <Spin size="small" />
                ) : selected.quick_prompts &&
                  selected.quick_prompts.length > 0 ? (
                  <div className={styles.marketQuickPromptList}>
                    {selected.quick_prompts.map((card, idx) => (
                      <div
                        key={`${promptText(card, lang, "title")}-${idx}`}
                        className={styles.marketQuickPromptCard}
                      >
                        <div
                          className={styles.marketQuickPromptIcon}
                          style={{
                            background: pastelIconBackground(card.color, idx),
                          }}
                        >
                          {iconForName(card.icon_name || "zap", 16)}
                        </div>
                        <div>
                          <div className={styles.marketQuickPromptTitle}>
                            {promptText(card, lang, "title")}
                          </div>
                          <div className={styles.marketQuickPromptDesc}>
                            {promptText(card, lang, "description")}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={styles.marketWorkflowPreview}>
                    {t("experts.marketQuickPromptsEmpty")}
                  </div>
                )}
              </div>
              <div>
                <div className={styles.marketSectionTitle}>
                  {t("experts.marketTaskExamples")}
                </div>
                {detailLoading ? (
                  <Spin size="small" />
                ) : selectedTaskExamples.length > 0 ? (
                  <div className={styles.marketTaskExampleList}>
                    {selectedTaskExamples.map((text, idx) => (
                      <div
                        key={`${text}-${idx}`}
                        className={styles.marketTaskExampleItem}
                        title={text}
                      >
                        {text}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={styles.marketWorkflowEmpty}>
                    {t("experts.marketTaskExamplesEmpty")}
                  </div>
                )}
              </div>
              <div>
                <div className={styles.marketSectionTitle}>
                  {t("experts.marketWorkflowPrompt")}
                </div>
                {detailLoading ? (
                  <div className={styles.marketWorkflowPreview}>
                    <Spin size="small" />
                  </div>
                ) : workflowDoc.body ||
                  workflowDoc.meta.version ||
                  workflowDoc.meta.children.length > 0 ? (
                  <div className={styles.marketWorkflowPanel}>
                    {(workflowDoc.meta.displayName ||
                      workflowDoc.meta.version ||
                      workflowDoc.meta.packageType ||
                      workflowDoc.meta.children.length > 0) && (
                      <div className={styles.marketWorkflowMeta}>
                        <div className={styles.marketWorkflowMetaTitle}>
                          {t("experts.marketWorkflowMeta")}
                        </div>
                        <div className={styles.marketTagRow}>
                          {workflowDoc.meta.displayName && (
                            <Tag bordered={false}>
                              {workflowDoc.meta.displayName}
                            </Tag>
                          )}
                          {workflowDoc.meta.version && (
                            <Tag bordered={false}>
                              {t("experts.marketWorkflowVersion", {
                                version: workflowDoc.meta.version,
                              })}
                            </Tag>
                          )}
                          {workflowDoc.meta.packageType && (
                            <Tag bordered={false}>
                              {workflowDoc.meta.packageType}
                            </Tag>
                          )}
                        </div>
                        {workflowDoc.meta.children.length > 0 && (
                          <div className={styles.marketWorkflowChildren}>
                            <div className={styles.marketWorkflowChildrenLabel}>
                              {t("experts.marketWorkflowChildren")}
                            </div>
                            <div className={styles.marketSkillList}>
                              {workflowDoc.meta.children.map((slug) => (
                                <Tag key={slug}>{slug}</Tag>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {workflowDoc.body ? (
                      <div className={styles.marketWorkflowPreview}>
                        <Markdown
                          content={workflowDoc.body}
                          className={styles.marketWorkflowMarkdown}
                        />
                      </div>
                    ) : (
                      <div className={styles.marketWorkflowPreview}>
                        <span className={styles.marketWorkflowEmpty}>
                          {t("experts.marketWorkflowEmpty")}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={styles.marketWorkflowPreview}>
                    <span className={styles.marketWorkflowEmpty}>
                      {t("experts.marketWorkflowEmpty")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </Drawer>
      )}
    </div>
  );
}
