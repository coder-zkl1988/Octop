import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useWelcomeQuickCardsLayout } from "../hooks/useWelcomeQuickCardsLayout";
import WelcomeQuickCards, { WelcomeQuickCardProbe } from "./WelcomeQuickCards";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { withExpertMention } from "../utils/expertMention";
import styles from "../index.module.less";

// Animated WebP keeps alpha on Safari; VP9 WebM alpha is unreliable there.
const MASCOT_PEEK = "/octop-mascot-peek.webp";
const MASCOT_TYPE = "/octop-mascot-type.webp";
const MASCOT_IMAGES = [MASCOT_PEEK, MASCOT_TYPE];

function getRandomMascot(current?: string): string {
  if (MASCOT_IMAGES.length <= 1) return MASCOT_IMAGES[0];
  let next = current;
  // Avoid picking the same image twice in a row.
  while (next === current) {
    next = MASCOT_IMAGES[Math.floor(Math.random() * MASCOT_IMAGES.length)];
  }
  return next as string;
}

export interface WelcomeQuickCard {
  title: string;
  description: string;
  prompt: string;
  color: string;
  icon_name?: string | null;
  icon_url?: string | null;
  expertName?: string;
}

interface WelcomeScreenProps {
  onPromptClick: (text: string, options?: { prefill?: boolean }) => void;
  agentName?: string | null;
  welcomeSuffix?: string | null;
  quickCards: WelcomeQuickCard[];
  hideMascot?: boolean;
  isTeam?: boolean;
}

export default function WelcomeScreen({
  onPromptClick,
  agentName,
  welcomeSuffix,
  quickCards,
  hideMascot = false,
  isTeam = false,
}: WelcomeScreenProps) {
  const { t } = useTranslation();
  const enterpriseShell = isEnterpriseDesktopShell();
  const [mascotSrc, setMascotSrc] = useState(MASCOT_PEEK);
  const {
    welcomeRef,
    headingRef,
    sectionTitleRef,
    probeRef,
    expanded,
    setExpanded,
    cards,
    showToggle,
    autoHideMascot,
  } = useWelcomeQuickCardsLayout(quickCards);

  const handleMascotClick = () => {
    setMascotSrc((prev) => getRandomMascot(prev));
  };

  const showMascot = !hideMascot && !autoHideMascot;

  if (enterpriseShell) {
    const scenarioPills =
      quickCards.length > 0
        ? quickCards.slice(0, 6).map((card) => ({
            label: card.title,
            prompt: card.expertName
              ? withExpertMention(card.prompt, card.expertName)
              : card.prompt,
            prefill: Boolean(card.expertName),
          }))
        : [
            {
              label: t("enterpriseShell.welcome.pills.doc", "创作文档"),
              prompt: t(
                "enterpriseShell.welcome.prompts.doc",
                "帮我起草一份结构清晰的文档：",
              ),
              prefill: true,
            },
            {
              label: t("enterpriseShell.welcome.pills.data", "分析数据"),
              prompt: t(
                "enterpriseShell.welcome.prompts.data",
                "帮我分析这份数据并输出关键结论与可视化建议：",
              ),
              prefill: true,
            },
            {
              label: t("enterpriseShell.welcome.pills.ppt", "制作 PPT"),
              prompt: t(
                "enterpriseShell.welcome.prompts.ppt",
                "帮我规划并制作一份演示文稿大纲与页面内容：",
              ),
              prefill: true,
            },
            {
              label: t("enterpriseShell.welcome.pills.research", "深度研究"),
              prompt: t(
                "enterpriseShell.welcome.prompts.research",
                "帮我围绕以下主题做一次带来源引用的深度调研：",
              ),
              prefill: true,
            },
            {
              label: t("enterpriseShell.welcome.pills.summary", "总结汇报"),
              prompt: t(
                "enterpriseShell.welcome.prompts.summary",
                "帮我将以下进展整理成一份面向管理层的简洁周报：",
              ),
              prefill: true,
            },
          ];

    return (
      <div className={styles.entWelcome} ref={welcomeRef}>
        <div className={styles.entWelcomeInner}>
          <div className={styles.entWelcomeHeading} ref={headingRef}>
            <h1 className={styles.entWelcomeTitle}>
              {isTeam
                ? t("chatWelcome.teamHeading", {
                    name:
                      agentName?.trim() || t("chatWelcome.teamNameFallback"),
                  })
                : t("enterpriseShell.welcome.heading", "Tabby，我帮你")}
            </h1>
            {!isTeam && agentName ? (
              <span className={styles.entWelcomeExpertPill}>@{agentName}</span>
            ) : null}
          </div>

          {scenarioPills.length > 0 && (
            <div className={styles.entScenarioPills}>
              {scenarioPills.map((pill, i) => (
                <button
                  key={`${pill.label}-${i}`}
                  type="button"
                  className={styles.entScenarioPill}
                  onClick={() =>
                    onPromptClick(pill.prompt, { prefill: pill.prefill })
                  }
                >
                  {pill.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.welcome} ref={welcomeRef}>
      <div className={styles.welcomeInner}>
        <div className={styles.welcomeHeading} ref={headingRef}>
          {showMascot && (
            <img
              className={styles.welcomeMascot}
              src={mascotSrc}
              alt=""
              draggable={false}
              onClick={handleMascotClick}
              role="button"
              tabIndex={0}
              title={t("chatWelcome.mascotSwitchHint")}
              aria-label="Tabby mascot"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleMascotClick();
                }
              }}
            />
          )}
          <h1 className={styles.welcomeTitle}>
            {isTeam
              ? t("chatWelcome.teamHeading", {
                  name: agentName?.trim() || t("chatWelcome.teamNameFallback"),
                })
              : t("chatWelcome.greeting")}
          </h1>
          <p className={styles.welcomeSubtitle}>
            {isTeam ? (
              <span className={styles.welcomeSubtitleText}>
                {welcomeSuffix ?? t("chatWelcome.descriptionWithTeamSuffix")}
              </span>
            ) : agentName ? (
              <>
                <span className={styles.welcomeAgentLine}>
                  <span className={styles.welcomeAgentMention}>
                    @{agentName}
                  </span>
                </span>
                <span className={styles.welcomeSubtitleText}>
                  {welcomeSuffix ?? t("chatWelcome.descriptionWithAgentSuffix")}
                </span>
              </>
            ) : (
              t("chatWelcome.description")
            )}
          </p>
        </div>

        {quickCards.length > 0 && (
          <WelcomeQuickCards
            cards={cards}
            showToggle={showToggle}
            expanded={expanded}
            onToggle={() => setExpanded((prev) => !prev)}
            onPromptClick={onPromptClick}
            sectionTitleRef={sectionTitleRef}
          />
        )}
      </div>

      {quickCards.length > 0 && <WelcomeQuickCardProbe probeRef={probeRef} />}
    </div>
  );
}
