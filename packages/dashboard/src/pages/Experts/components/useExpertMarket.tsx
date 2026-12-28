import { useMemo, useRef, useState } from "react";
import { message } from "@/utils/antdMessage";
import { useNavigate } from "react-router-dom";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ExpertSkillMatch } from "./ExpertSkillMatch";
import {
  expertMarketApi,
  type ExpertMarketQuickPrompt,
  type MarketExpert,
} from "../../../api/modules/expertMarket";
import type { PublishedExpert } from "../../../api/modules/publishedExperts";
import { PublishedExpertCard } from "./PublishedExpertCard";
import type { ExpertCatalogState } from "../../../hooks/useExpertCatalog";
import { useAgent } from "../../../context/AgentContext";
import { apiErrorMessage } from "../../../utils/apiError";
import { isCatalogNetworkError } from "../../../utils/networkError";
import { pickLocale } from "../../../utils/localizedText";
import {
  parseWorkflowFrontmatterMeta,
  splitMarkdownFrontmatter,
} from "../../../utils/markdown";
import {
  matchesTemplate,
  MARKET_SCENE_FEATURED,
  visibleMarketExperts,
} from "./marketFeatured";
import styles from "../index.module.less";

export interface ExpertMarketTabProps {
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
export const SOURCE_REMOTE = "remote";
export const SOURCE_PUBLISHED = "published";

export function descOf(expert: MarketExpert, lang: "zh" | "en"): string {
  return pickLocale(expert.description, lang) || "";
}

export function labelOf(expert: MarketExpert, lang: "zh" | "en"): string {
  return pickLocale(expert.label, lang) || expert.slug;
}

export function sceneLabel(scene: string, t: TFunction): string {
  if (!scene) return t("experts.sceneAll", "全部");
  return t(`experts.scenes.${scene}`, { defaultValue: scene });
}

export function promptText(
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

export function useExpertMarket({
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

  return {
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
  };
}
