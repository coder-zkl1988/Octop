import { Dropdown } from "antd";
import {
  ChevronDown,
  CircleCheck,
  Download,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import { OctopCard } from "../../../../components/OctopCard";
import cards from "../../../../components/EnterpriseCapabilityHubBar/CapabilityCards.module.less";
import { SkillFolder } from "./SkillFolder";
import type { SkillHubSkill } from "./SkillHubDetailDrawer";

interface Props {
  skill: SkillHubSkill;
  description: string;
  requiresKey: boolean;
  installed: boolean;
  installing: boolean;
  busy?: boolean;
  picking: boolean;
  onOpen: () => void;
  onInstall: () => void;
}

export function SkillHubCard({
  skill,
  description,
  requiresKey,
  installed,
  installing,
  picking,
  busy,
  onOpen,
  onInstall,
}: Props) {
  const { t } = useTranslation();
  const installedButton = installed && !picking && !installing;
  return (
    <OctopCard
      className={cx(cards.card, cards.folder)}
      clickable
      onClick={onOpen}
      aria-label={skill.name}
    >
      <SkillFolder
        slug={skill.slug}
        name={skill.name}
        category={skill.category}
        iconUrl={skill.iconUrl}
        verified={skill.verified}
        requiresKey={requiresKey}
      />
      <div className={cards.body}>
        <p className={cards.description} title={description}>
          {description}
        </p>
        <div className={cards.footer}>
          {typeof skill.downloads === "number" && (
            <span className={cards.meta} title={t("skills.downloads")}>
              <Download size={15} aria-hidden />
              {skill.downloads.toLocaleString()}
            </span>
          )}
          <div
            className={cards.actions}
            onClick={(event) => event.stopPropagation()}
          >
            {installedButton ? (
              <Dropdown
                disabled={busy}
                trigger={["click"]}
                placement="bottomRight"
                menu={{
                  items: [
                    {
                      key: "detail",
                      label: t("common.viewDetail"),
                      onClick: onOpen,
                    },
                    {
                      key: "reinstall",
                      label: t("skills.reinstall"),
                      icon: <RefreshCw size={14} />,
                      onClick: onInstall,
                    },
                  ],
                }}
              >
                <button
                  type="button"
                  className={cx(cards.action, cards.success)}
                  disabled={busy}
                  aria-haspopup="menu"
                >
                  <CircleCheck size={15} aria-hidden />
                  {t("skills.installed")}
                  <ChevronDown size={14} aria-hidden />
                </button>
              </Dropdown>
            ) : (
              <button
                type="button"
                className={cx(
                  cards.action,
                  picking && installed && cards.success,
                )}
                disabled={busy || installing || (picking && installed)}
                onClick={onInstall}
              >
                {installing ? (
                  t("skills.installing")
                ) : picking && installed ? (
                  <>
                    <CircleCheck size={15} aria-hidden />
                    {t("experts.skillAlreadySelected")}
                  </>
                ) : (
                  <>
                    <Plus size={16} aria-hidden />
                    {t(picking ? "experts.pickSkill" : "skills.install")}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </OctopCard>
  );
}
