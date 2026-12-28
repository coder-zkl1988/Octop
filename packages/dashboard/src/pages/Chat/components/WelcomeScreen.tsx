import { useMemo, useState } from "react";
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import {
  Calendar,
  ChartColumn,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  CircleCheck,
  ClipboardList,
  Compass,
  Copy,
  FileText,
  Files,
  Image,
  MessageSquare,
  PenLine,
  Pencil,
  Presentation,
  Receipt,
  Search,
  Smile,
  Sparkle,
  UserRound,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { brandMark, useBranding } from "../../../context/branding";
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

export interface WelcomeExpertOption {
  agent_id: string;
  name: string;
  kind?: string | null;
}

// Enterprise starters are for the original, single playbook examples only.
// Keep team mentions and user-authored cards intact.
const starterTasks: Record<string, string[]> = {
  "agency-finance-invoice-manager": ["duplicates", "expenses"],
  "agency-marketing-xiaohongshu-operator": ["xhsWeek", "xhsDraft", "xhsReview"],
  "agency-marketing-content-creator": ["article", "video", "copy"],
  "agency-hr-recruiter": ["job", "resume", "interview"],
  "hr-resume-screening": ["resume", "interview"],
  "agency-engineering-data-visualization-engineer": ["chart", "outliers"],
  "agency-data-consolidation-agent": ["mergeData", "outliers"],
  "business-data-analysis": ["sales", "chart", "outliers"],
  "sales-data-analysis": ["sales", "chart", "outliers"],
  "agency-design-image-prompt-engineer": ["image", "expressions"],
  "agency-product-manager": ["requests", "acceptance"],
};

const taskIcons: Record<string, LucideIcon> = {
  xhsWeek: Calendar,
  xhsDraft: Pencil,
  xhsReview: ChartNoAxesColumn,
  duplicates: Copy,
  expenses: Receipt,
  article: FileText,
  video: Video,
  copy: PenLine,
  job: ClipboardList,
  resume: UserRound,
  interview: MessageSquare,
  chart: ChartColumn,
  outliers: Search,
  mergeData: Files,
  sales: ChartColumn,
  image: Image,
  expressions: Smile,
  requests: ClipboardList,
  acceptance: CircleCheck,
  doc: FileText,
  data: ChartColumn,
  ppt: Presentation,
  research: Search,
  summary: ClipboardList,
};

interface WelcomeScreenProps {
  templateName?: string | null;
  onPromptClick: (text: string, options?: { prefill?: boolean }) => void;
  agentName?: string | null;
  activeAgentId?: string | null;
  experts?: WelcomeExpertOption[];
  onSelectExpert?: (agentId: string) => void;
  onBrowseExperts?: () => void;
  welcomeSuffix?: string | null;
  quickCards: WelcomeQuickCard[];
  hideMascot?: boolean;
  isTeam?: boolean;
}

export default function WelcomeScreen({
  onPromptClick,
  templateName,
  agentName,
  activeAgentId,
  experts,
  onSelectExpert,
  onBrowseExperts,
  welcomeSuffix,
  quickCards,
  hideMascot = false,
  isTeam = false,
}: WelcomeScreenProps) {
  const { t } = useTranslation();
  const enterpriseShell = isEnterpriseDesktopShell();
  const customMark = brandMark(useBranding());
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

  const expertMenuItems = useMemo<MenuProps["items"]>(() => {
    if (
      !enterpriseShell ||
      !experts ||
      experts.length === 0 ||
      !onSelectExpert
    ) {
      return [];
    }
    const items: MenuProps["items"] = experts.map((exp) => {
      const active = exp.agent_id === activeAgentId;
      return {
        key: exp.agent_id,
        label: (
          <span className={styles.entWelcomeExpertMenuItem}>
            <span className={styles.entWelcomeExpertMenuName}>{exp.name}</span>
            {active ? (
              <Check
                size={13}
                strokeWidth={2.2}
                className={styles.entWelcomeExpertMenuCheck}
                aria-hidden
              />
            ) : null}
          </span>
        ),
        onClick: () => {
          if (exp.agent_id !== activeAgentId) {
            onSelectExpert(exp.agent_id);
          }
        },
      };
    });
    if (onBrowseExperts) {
      items.push({ type: "divider" });
      items.push({
        key: "__browse_experts__",
        icon: <Compass size={13} strokeWidth={1.8} />,
        label: t("enterpriseShell.welcome.moreExperts", "更多专家…"),
        onClick: onBrowseExperts,
      });
    }
    return items;
  }, [
    activeAgentId,
    enterpriseShell,
    experts,
    onBrowseExperts,
    onSelectExpert,
    t,
  ]);

  if (enterpriseShell) {
    const [first] = quickCards;
    const isPlaybook =
      quickCards.length === 1 &&
      !first.expertName &&
      first.description === first.prompt;
    const starters =
      !isTeam && templateName && (isPlaybook || quickCards.length === 0)
        ? starterTasks[templateName]
        : undefined;
    const scenarioPills = starters
      ? starters.map((key) => ({
          Icon: taskIcons[key],
          label: t(`chat.starterTasks.${key}.label`),
          prompt: t(`chat.starterTasks.${key}.prompt`),
        }))
      : quickCards.length
        ? quickCards.map((card) => ({
            Icon: card.expertName ? UserRound : MessageSquare,
            label: card.title,
            prompt: card.expertName
              ? withExpertMention(card.prompt, card.expertName)
              : card.prompt,
          }))
        : ["doc", "data", "ppt", "research", "summary"].map((key) => ({
            Icon: taskIcons[key],
            label: t(`enterpriseShell.welcome.pills.${key}`),
            prompt: t(`enterpriseShell.welcome.prompts.${key}`),
          }));
    const heading = isTeam
      ? t("chatWelcome.teamHeading", {
          name: agentName?.trim() || t("chatWelcome.teamNameFallback"),
        })
      : t("enterpriseShell.welcome.heading", "Tabby，我帮你");
    const brand = "Tabby";
    const limit = scenarioPills.length > 3 ? 2 : 3;
    const extra = scenarioPills.slice(limit);
    const prefill = (prompt: string) =>
      onPromptClick(prompt, { prefill: true });

    return (
      <div className={styles.entWelcome} ref={welcomeRef}>
        <div className={styles.entWelcomeInner}>
          <div className={styles.entWelcomeHeading} ref={headingRef}>
            <h1 className={styles.entWelcomeTitle}>
              {!isTeam && heading.startsWith(brand) ? (
                <>
                  <span className={styles.entWelcomeBrand}>{brand}</span>
                  {heading.slice(brand.length)}
                </>
              ) : (
                heading
              )}
              <span className={styles.entWelcomeStars} aria-hidden>
                <Sparkle />
                <Sparkle />
              </span>
            </h1>
            {!isTeam && agentName ? (
              expertMenuItems && expertMenuItems.length > 0 ? (
                <Dropdown
                  menu={{ items: expertMenuItems }}
                  trigger={["click"]}
                  placement="bottom"
                >
                  <button
                    type="button"
                    className={styles.entWelcomeExpertPill}
                    title={t(
                      "enterpriseShell.welcome.switchExpert",
                      "切换对话专家",
                    )}
                    aria-label={t(
                      "enterpriseShell.welcome.switchExpert",
                      "切换对话专家",
                    )}
                  >
                    <span>{agentName}</span>
                    <ChevronDown size={12} strokeWidth={2} aria-hidden />
                  </button>
                </Dropdown>
              ) : (
                <span className={styles.entWelcomeExpertPill}>{agentName}</span>
              )
            ) : null}
          </div>

          {scenarioPills.length > 0 && (
            <div className={styles.entScenarioPills}>
              {scenarioPills.slice(0, limit).map((pill, i) => (
                <button
                  key={`${pill.label}-${i}`}
                  type="button"
                  className={styles.entScenarioPill}
                  title={pill.label}
                  onClick={() => prefill(pill.prompt)}
                >
                  <pill.Icon aria-hidden strokeWidth={1.9} />
                  <span>{pill.label}</span>
                </button>
              ))}
              {extra.length > 0 && (
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: extra.map((pill, i) => ({
                      key: String(i),
                      label: pill.label,
                      onClick: () => prefill(pill.prompt),
                    })),
                  }}
                >
                  <button type="button" className={styles.entScenarioPill}>
                    {t("chat.composerMoreExamples")}{" "}
                    <ChevronDown size={12} aria-hidden />
                  </button>
                </Dropdown>
              )}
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
          {showMascot && customMark && (
            <img
              className={styles.welcomeMascot}
              style={{ cursor: "default", marginBottom: 8 }}
              src={customMark}
              alt=""
              draggable={false}
            />
          )}
          {showMascot && !customMark && (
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
                    {agentName}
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
