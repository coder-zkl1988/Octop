import cx from "classnames";
import { isEnterpriseDesktopShell } from "../../utils/enterpriseShell";
import cards from "../../components/EnterpriseCapabilityHubBar/CapabilityCards.module.less";
import { SkillFolder } from "../Agent/Skills/components/SkillFolder";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Empty, Modal, Spin, Tooltip, Typography } from "antd";
import { ChevronRight, Download, Puzzle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  expertMarketApi,
  type MarketExpert,
} from "../../api/modules/expertMarket";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import type { SkillPackageDetail } from "../../api/types/skillPackage";
import {
  OctopCard,
  OctopCardDesc,
  OctopCardFlag,
  OctopCardFooter,
  OctopCardFooterRight,
  OctopCardFooterStart,
  OctopCardGrid,
  OctopCardHeader,
  OctopCardIcon,
  OctopCardId,
  OctopCardName,
  OctopCardNameRow,
  OctopCardOutlineBtn,
  OctopCardTitleBlock,
} from "../../components/OctopCard";
import { pickLocale } from "../../utils/localizedText";
import { showApiError } from "../../utils/showApiToast";
import skillStyles from "../Agent/Skills/index.module.less";
import { useSkillDisplayName } from "../Agent/Skills/skillDisplayNames";
import { PackageIcon } from "@/components/PackageIcon";
import styles from "./index.module.less";
import market from "./SkillPackageMarketPanel.module.less";

interface SkillPackageMarketPanelProps {
  onCreated: (pkg: SkillPackageDetail) => void;
}

export function SkillPackageMarketPanel({
  onCreated,
}: SkillPackageMarketPanelProps) {
  const enterprise = isEnterpriseDesktopShell();
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<MarketExpert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importingSlug, setImportingSlug] = useState<string | null>(null);
  const [detailSlug, setDetailSlug] = useState<string | null>(null);
  // The expert detail endpoint can add skills that package imports don't include.
  const selected = items.find((item) => item.slug === detailSlug);
  const skillName = useSkillDisplayName();
  const tRef = useRef(t);
  tRef.current = t;
  const lang = i18n.language.startsWith("zh") ? "zh" : "en";

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = Boolean(opts?.silent);
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const response = await expertMarketApi.list("", "", { skillset: true });
      setItems(response.items);
    } catch (error) {
      showApiError(
        error,
        tRef.current("skillPackages.loadFailed"),
        tRef.current,
      );
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const response = await expertMarketApi.list("", "", { skillset: true });
        if (active) setItems(response.items);
      } catch (error) {
        if (active) {
          showApiError(
            error,
            tRef.current("skillPackages.loadFailed"),
            tRef.current,
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const importSkillset = async (expert: MarketExpert) => {
    if (importingSlug) return;
    setImportingSlug(expert.slug);
    try {
      const pkg = await skillPackagesApi.fromSkillHub({ slug: expert.slug });
      setDetailSlug(null);
      await onCreated(pkg);
    } catch (error) {
      showApiError(error, t("skillPackages.importFailed"), t);
    } finally {
      setImportingSlug(null);
    }
  };

  if (loading) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: 240 }}>
        <Spin />
      </div>
    );
  }

  return (
    <div>
      <div className={skillStyles.gridToolbar}>
        <span className={skillStyles.gridCount}>
          {t("skillPackages.marketTotal", { count: items.length })}
        </span>
        <div className={skillStyles.gridToolbarRight}>
          <Tooltip title={t("common.refresh")}>
            <button
              type="button"
              className={skillStyles.toolbarIconBtn}
              disabled={refreshing}
              onClick={() => void load({ silent: true })}
            >
              <RefreshCw
                size={14}
                className={refreshing ? skillStyles.spinning : undefined}
              />
            </button>
          </Tooltip>
        </div>
      </div>
      {items.length === 0 ? (
        <Empty description={t("skillPackages.marketEmpty")} />
      ) : (
        <OctopCardGrid className={cx(market.grid, enterprise && cards.grid)}>
          {items.map((expert) => {
            const name = pickLocale(expert.label, lang) || expert.slug;
            const description = pickLocale(expert.description, lang);
            const skillCount =
              expert.skill_count ?? expert.skill_slugs?.length ?? 0;
            return (
              <OctopCard
                key={expert.slug}
                role="group"
                aria-label={name}
                className={
                  enterprise ? cx(cards.card, cards.folder) : undefined
                }
              >
                {enterprise ? (
                  <SkillFolder
                    name={name}
                    slug={expert.slug}
                    category={t("skillPackages.skillCount", {
                      count: skillCount,
                    })}
                    iconUrl={expert.icon_url}
                  >
                    <OctopCardId
                      value={expert.slug}
                      label={t("skills.idLabel")}
                      copyTitle={t("skills.copyId")}
                    />
                  </SkillFolder>
                ) : (
                  <OctopCardHeader>
                    <OctopCardIcon
                      style={{
                        color: "var(--fn-color-brand)",
                        backgroundColor: "transparent",
                      }}
                    >
                      <PackageIcon
                        iconUrl={expert.icon_url ?? undefined}
                        iconName={expert.icon_name ?? undefined}
                        size={expert.icon_url ? 44 : 26}
                        imageClassName={
                          expert.icon_url ? styles.cardIconImage : undefined
                        }
                      />
                    </OctopCardIcon>
                    <OctopCardTitleBlock>
                      <OctopCardNameRow>
                        <OctopCardName>{name}</OctopCardName>
                        <OctopCardFlag>
                          {t("skillPackages.skillCount", { count: skillCount })}
                        </OctopCardFlag>
                      </OctopCardNameRow>
                      <OctopCardId
                        value={expert.slug}
                        label={t("skills.idLabel")}
                        copyTitle={t("skills.copyId")}
                      />
                    </OctopCardTitleBlock>
                  </OctopCardHeader>
                )}
                <OctopCardDesc
                  className={cx(
                    market.summary,
                    enterprise && cards.managedDesc,
                  )}
                >
                  <Typography.Paragraph
                    className={market.preview}
                    ellipsis={{
                      rows: 3,
                      expandable: "collapsible",
                      symbol: (expanded) =>
                        t(
                          expanded
                            ? "skillPackages.collapseIntro"
                            : "skillPackages.expandIntro",
                        ),
                    }}
                  >
                    {description || t("skillPackages.noDescription")}
                  </Typography.Paragraph>
                </OctopCardDesc>
                <OctopCardFooter
                  className={cx(
                    market.footer,
                    enterprise && cards.managedFooter,
                  )}
                >
                  <OctopCardFooterStart className={market.detailStart}>
                    <button
                      type="button"
                      className={market.detailLink}
                      aria-haspopup="dialog"
                      onClick={() => setDetailSlug(expert.slug)}
                    >
                      {t("common.viewDetail")}
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  </OctopCardFooterStart>
                  <OctopCardFooterRight>
                    <OctopCardOutlineBtn
                      className={enterprise ? cards.action : undefined}
                      disabled={Boolean(importingSlug)}
                      onClick={() => void importSkillset(expert)}
                    >
                      <Download size={13} />
                      {importingSlug === expert.slug
                        ? t("common.loading")
                        : t("skillPackages.addAsPackage")}
                    </OctopCardOutlineBtn>
                  </OctopCardFooterRight>
                </OctopCardFooter>
              </OctopCard>
            );
          })}
        </OctopCardGrid>
      )}
      <Modal
        open={Boolean(selected)}
        onCancel={() => setDetailSlug(null)}
        centered
        destroyOnHidden
        width={560}
        rootClassName={market.detailRoot}
        classNames={{ content: market.dialog, body: market.detailBody }}
        title={
          selected && (
            <div className={market.identity}>
              <span className={market.portrait}>
                <PackageIcon
                  iconUrl={selected.icon_url ?? undefined}
                  iconName={selected.icon_name ?? undefined}
                  size={selected.icon_url ? 48 : 26}
                  imageClassName={
                    selected.icon_url ? styles.cardIconImage : undefined
                  }
                />
              </span>
              <div className={market.heading}>
                {pickLocale(selected.label, lang) || selected.slug}
                <OctopCardId value={selected.slug} />
              </div>
            </div>
          )
        }
        footer={
          selected && (
            <Button
              type="primary"
              icon={<Download size={15} />}
              loading={importingSlug === selected.slug}
              disabled={Boolean(importingSlug)}
              onClick={() => void importSkillset(selected)}
            >
              {t("skillPackages.addAsPackage")}
            </Button>
          )
        }
      >
        {selected && (
          <>
            <p className={market.intro}>
              {pickLocale(selected.description, lang) ||
                t("skillPackages.noDescription")}
            </p>
            <h3 className={market.included}>
              {t("experts.marketIncludedSkills")}
              <span>
                {selected.skill_count ?? selected.skill_slugs?.length ?? 0}
              </span>
            </h3>
            {selected.skill_slugs?.length ? (
              <ul className={market.skills}>
                {selected.skill_slugs.map((slug) => (
                  <li key={slug}>
                    <Puzzle size={15} aria-hidden />
                    {skillName({ slug, label: selected.skill_labels?.[slug] })}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={market.intro}>
                {t("skillPackages.noSkillPreview")}
              </p>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
