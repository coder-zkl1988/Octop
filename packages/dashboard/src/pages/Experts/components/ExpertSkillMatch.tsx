import { ExpertExtensionLink } from "../../../components/ExpertExtensionLink";
import { Tag } from "antd";
import { useTranslation } from "react-i18next";
import type { MarketExpert } from "../../../api/modules/expertMarket";
import { pickLocale } from "../../../utils/localizedText";
import styles from "../index.module.less";

export function ExpertSkillMatch({
  expert,
  lang,
}: {
  expert: MarketExpert;
  lang: "zh" | "en";
}) {
  const { t } = useTranslation();
  const plan = expert.skill_profile;
  const slugs = expert.skill_slugs ?? [];
  if (!slugs.length && !plan) return null;
  const names = (skills: string[]) =>
    skills.map((slug) =>
      t("experts.skillNames." + slug, { defaultValue: slug }),
    );
  const join = (items: string[]) => items.join(lang === "zh" ? "、" : ", ");
  const tags = (items: string[]) => (
    <div className={styles.marketTagRow}>
      {items.map((slug) => (
        <Tag key={slug} title={slug}>
          {pickLocale(expert.skill_labels?.[slug], lang) || slug}
        </Tag>
      ))}
    </div>
  );
  const packages = slugs.filter((slug) => slug !== plan?.slug);
  const access = plan
    ? [
        ...plan.tools.map((tool) =>
          tool === "xhs-ops"
            ? t("experts.skillMatch.xhs")
            : t("tools." + tool, { defaultValue: tool }),
        ),
        ...Object.values(plan.connectors).map((label) =>
          pickLocale(label, lang),
        ),
      ]
    : [];
  const source = plan?.extension;
  return (
    <section className={styles.skillSummary}>
      <strong>{t("experts.localSkillSet")}</strong>
      {packages.length > 3 && plan ? (
        <>
          {tags([plan.slug])}
          <details>
            <summary>
              {t("experts.skillMatch.more", { count: packages.length })}
            </summary>
            {tags(packages)}
          </details>
        </>
      ) : (
        tags(slugs)
      )}
      {plan && (
        <>
          <span>{pickLocale(plan.task, lang)}</span>
          <dl className={styles.skillMatch}>
            <dt>{t("experts.skillMatch.default")}</dt>
            <dd>{join(names(plan.preferred_skills))}</dd>
            <dt>{t("experts.skillMatch.optional")}</dt>
            <dd>{join(names(plan.optional_skills))}</dd>
            {access.length > 0 && (
              <>
                <dt>{t("experts.skillMatch.access")}</dt>
                <dd>{join(access)}</dd>
              </>
            )}
            {source && (
              <>
                <dt>{t("experts.skillMatch.reference")}</dt>
                <dd>
                  <ExpertExtensionLink source={source} />
                  <small>{t("experts.skillMatch.downloadHint")}</small>
                </dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  );
}
