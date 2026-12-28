import { Button, Drawer, Input, Modal, Result, Spin, Tag, Tooltip } from "antd";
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
import { setPendingPrefillText } from "../../Chat/hooks/chatStore";
import detailModalStyles from "../../../components/EnterpriseCapabilityHubBar/EnterpriseDetailModal.module.less";
import cx from "classnames";
import PillScroller from "../../../components/PillScroller";
import { ExpertBadge } from "./ExpertBadge";
import { OctopEmptyMascot } from "../../../components/EmptyState";
import { FadeInImg } from "../../../components/FadeInImg";
import Markdown from "../../../components/Markdown/LazyMarkdown";
import { pickLocale } from "../../../utils/localizedText";
import { pastelIconBackground } from "../../../utils/pastelIconBackground";
import { iconForName } from "@/components/iconForName";
import { interactiveDivProps } from "@/utils/a11y";
import styles from "../index.module.less";
import {
  useExpertMarket,
  type ExpertMarketTabProps,
  SOURCE_REMOTE,
  SOURCE_PUBLISHED,
  descOf,
  labelOf,
  sceneLabel,
  promptText,
} from "./useExpertMarket";

export default function ExpertMarketTab(props: ExpertMarketTabProps) {
  const {
    lang,
    t,
    installedExpertIds,
    publishedLoading,
    onPublishedChanged,
    navigate,
    enterpriseShell,
    loading,
    localError,
    portalError,
    reloadMarket,
    agents,
    setActiveAgent,
    limit,
    setLimit,
    activeScene,
    setActiveScene,
    source,
    setSource,
    keyword,
    setKeyword,
    selected,
    detailLoading,
    closeDetail,
    openDetail,
    openCreate,
    selectedTaskExamples,
    visibleItems,
    sceneOptions,
    workflowDoc,
    queryText,
    catalogReady,
    catalogFailed,
    initialLoading,
    refreshing,
    networkFailure,
    skills,
    publishedOnly,
    publishedCards,
    showSceneTabs,
  } = useExpertMarket(props);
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
        (publishedCards ?? (
          <div className={styles.emptyState}>
            <div className={styles.emptyHint}>
              {publishedLoading
                ? null
                : queryText
                  ? t("experts.filterEmpty")
                  : t("experts.published.emptyHint")}
            </div>
          </div>
        ))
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
                const accent = expert.color || "#ee5c2a";
                const featured = expert.featured === true;
                const deptLabel = expert.scene
                  ? sceneLabel(expert.scene, t)
                  : t("experts.badgeRole");
                const serialCode = (expert.slug || expert.id).toUpperCase();
                return (
                  <div
                    key={expert.id}
                    className={cx(
                      styles.expertTemplateCard,
                      styles.expertBadgeCard,
                    )}
                    {...interactiveDivProps(() => void openDetail(expert))}
                  >
                    <ExpertBadge
                      heading={deptLabel}
                      template={expert}
                      iconUrl={expert.icon_url}
                      iconName={expert.icon_name}
                      color={accent}
                      name={label}
                      description={desc || t("experts.noMarketDescription")}
                      serial={
                        <span
                          className={styles.agentCardIdValue}
                          title={serialCode}
                        >
                          {serialCode}
                        </span>
                      }
                      labels={expert.quick_prompts?.map((item) =>
                        pickLocale(item.title, lang),
                      )}
                      status={
                        installed && (
                          <span className={styles.badgeInstalledPill}>
                            <CheckCircle size={12} />
                            {t("experts.installedBadge")}
                          </span>
                        )
                      }
                      actions={
                        featured ? (
                          <Tooltip title={t("experts.featuredHint")}>
                            <span
                              className={styles.badgeFeaturedPill}
                              aria-label={t("experts.sceneFeatured", "精选")}
                            >
                              <Bookmark
                                size={11}
                                fill="currentColor"
                                strokeWidth={2}
                                aria-hidden
                              />
                              {t("experts.sceneFeatured", "精选")}
                            </span>
                          </Tooltip>
                        ) : null
                      }
                    />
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
                      </div>
                      <button
                        type="button"
                        className={styles.agentCard2ChatBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreate(expert);
                        }}
                      >
                        {installed
                          ? t("experts.createAgainFromMarket")
                          : t("experts.createFromMarket")}
                      </button>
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
