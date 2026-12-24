import { useState, type ReactNode } from "react";
import { BadgeCheck, KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuthImageSrc } from "../../../../hooks/useAuthImageSrc";
import styles from "./SkillFolder.module.less";

// The nine CSS sprite positions follow the rows in folder-tools.webp.
const topics = [
  [
    "data",
    /xlsx|excel|sheet|csv|analytics|data[-_ ]?analysis|chart|表格|统计|数据分析|图表/iu,
  ],
  ["slides", /ppt|slide|keynote|presentation|幻灯|演示文稿/iu],
  ["search", /search|browse|crawler|research|搜索|检索|调研|爬虫/iu],
  [
    "document",
    /docx?|pdf|writer|writing|word\b|report|files?|文档|文件|撰写|写作|报告/iu,
  ],
  [
    "code",
    /code|coding|developer|programming|git(hub)?\b|debug|python|javascript|编程|代码|开发|调试/iu,
  ],
  [
    "media",
    /video|image|photo|artwork|design|audio|media|绘画|图片|视频|设计|图像|音频/iu,
  ],
  ["workflow", /automation|workflow|tasks?|schedule|自动化|流程|任务|日程/iu],
  [
    "knowledge",
    /learn|memory|book|wiki|knowledge|notes?|阅读|学习|知识|记忆|笔记/iu,
  ],
] as const;

interface SkillFolderProps {
  slug: string;
  name: string;
  category?: string;
  iconUrl?: string | null;
  verified?: boolean;
  requiresKey?: boolean;
  children?: ReactNode;
  selection?: ReactNode;
  emoji?: string;
}

export function skillTopic({
  slug,
  name,
  category,
}: Pick<SkillFolderProps, "slug" | "name" | "category">) {
  return (
    topics.find(([, match]) => match.test(slug + " " + name))?.[0] ??
    topics.find(([, match]) => match.test(category || ""))?.[0] ??
    "general"
  );
}

export function SkillArtwork({
  topic,
  iconUrl,
  emoji,
  compact,
}: {
  topic: ReturnType<typeof skillTopic>;
  iconUrl?: string | null;
  emoji?: string;
  compact?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const { src } = useAuthImageSrc(iconUrl || "");
  return (
    <div
      className={compact ? styles.thumbnail : styles.illustration}
      data-topic={topic}
      aria-hidden
    >
      {src && src !== failedUrl ? (
        <img
          src={src}
          alt=""
          decoding="async"
          loading="lazy"
          onError={() => setFailedUrl(src)}
        />
      ) : emoji && topic === "general" ? (
        <span className={styles.emoji}>{emoji}</span>
      ) : (
        <span className={styles.sprite} />
      )}
    </div>
  );
}

export function SkillFolder({
  slug,
  name,
  category,
  iconUrl,
  verified,
  requiresKey,
  selection,
  emoji,
  children,
}: SkillFolderProps) {
  const { t } = useTranslation();
  const topic = skillTopic({ slug, name, category });
  const tab = category?.trim() || t("skills.folders." + topic);
  return (
    <div className={styles.cover} data-topic={topic}>
      <div className={styles.back}>
        <span className={styles.tab} title={tab}>
          {tab}
        </span>
      </div>
      {selection && <div className={styles.selection}>{selection}</div>}
      <div className={styles.front}>
        <div className={styles.label}>
          <div className={styles.title}>
            <span title={name}>{name}</span>
            {verified && (
              <BadgeCheck
                size={19}
                role="img"
                aria-label={t("skills.verifiedBadge")}
              />
            )}
          </div>
          {requiresKey && (
            <span className={styles.requirement}>
              <KeyRound size={14} aria-hidden />
              {t("skills.requiresApiKey")}
            </span>
          )}
          {children}
        </div>
        <SkillArtwork topic={topic} iconUrl={iconUrl} emoji={emoji} />
      </div>
    </div>
  );
}
