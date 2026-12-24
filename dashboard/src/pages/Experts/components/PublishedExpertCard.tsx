import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal, Tooltip, message } from "antd";
import { Download, Trash2, Zap } from "lucide-react";
import cx from "classnames";
import { ExpertBadge } from "./ExpertBadge";
import { pickLocale } from "../../../utils/localizedText";
import {
  publishedExpertsApi,
  type PublishedExpert,
} from "../../../api/modules/publishedExperts";
import { apiErrorMessage } from "../../../utils/apiError";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { interactiveDivProps } from "@/utils/a11y";
import styles from "../index.module.less";

interface PublishedExpertCardProps {
  expert: PublishedExpert;
  onInstall: (expert: PublishedExpert) => void;
  onDeleted?: () => void;
}

export const PublishedExpertCard = memo(function PublishedExpertCard({
  expert,
  onInstall,
  onDeleted,
}: PublishedExpertCardProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith("zh") ? "zh" : "en";
  const user = useCurrentUser();
  const accent = expert.color || "var(--fn-color-brand)";
  const canDelete = Boolean(
    onDeleted &&
      user &&
      (String(user.id) === String(expert.created_by) || user.role === "admin"),
  );

  const handleDelete = (event: React.MouseEvent) => {
    event.stopPropagation();
    Modal.confirm({
      title: t("experts.published.unpublishConfirm"),
      okText: t("experts.published.unpublish"),
      okButtonProps: { danger: true },
      cancelText: t("common.cancel"),
      onOk: async () => {
        try {
          await publishedExpertsApi.unpublish(expert.id);
          message.success(t("experts.published.unpublishSuccess"));
          onDeleted?.();
        } catch (err) {
          message.error(
            apiErrorMessage(err, t("experts.published.unpublishFailed"), t),
          );
        }
      },
    });
  };

  return (
    <div
      className={cx(styles.expertTemplateCard, styles.expertBadgeCard)}
      {...interactiveDivProps(() => onInstall(expert))}
    >
      <ExpertBadge
        heading={t("experts.badgePublished")}
        iconUrl={expert.icon_url}
        iconName={expert.icon_name}
        color={accent}
        name={expert.name}
        description={expert.description}
        serial={
          expert.creator_username && (
            <span
              className={styles.agentCardIdValue}
              title={expert.creator_username}
            >
              {t("experts.published.by", { name: expert.creator_username })}
            </span>
          )
        }
        labels={expert.quick_prompts?.map((item) =>
          pickLocale(item.title, lang),
        )}
        actions={
          canDelete && (
            <Tooltip title={t("experts.published.unpublish")}>
              <Button
                size="small"
                type="text"
                className={styles.agentCard2More}
                icon={<Trash2 size={14} />}
                aria-label={t("experts.published.unpublish")}
                onClick={handleDelete}
              />
            </Tooltip>
          )
        }
      />
      <div className={styles.agentCard2Footer}>
        <div className={styles.agentCard2Chips}>
          <span className={styles.marketMeta}>
            <Zap size={13} />
            {t("experts.marketSkillCount", { count: expert.skill_count ?? 0 })}
          </span>
        </div>
        <button
          type="button"
          className={styles.agentCard2ChatBtn}
          onClick={(event) => {
            event.stopPropagation();
            onInstall(expert);
          }}
        >
          <Download size={14} aria-hidden />
          {t("experts.createFromMarket")}
        </button>
      </div>
    </div>
  );
});
