import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { OctopEmptyMascot } from "../../../components/EmptyState";
import { useEnterpriseSettingsModal } from "../../../enterprise/SettingsModalContext";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import styles from "../index.module.less";

interface ModelConfigEmptyProps {
  canConfigure: boolean;
}

export default function ModelConfigEmpty({
  canConfigure,
}: ModelConfigEmptyProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { openSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();

  return (
    <div className={styles.noAgentsEmpty}>
      <div className={styles.noAgentsEmptyInner}>
        <div className={styles.noAgentsEmptyIcon}>
          <OctopEmptyMascot className={styles.noAgentsEmptyMascot} />
        </div>
        <h1 className={styles.noAgentsEmptyTitle}>
          {t("modelConfig.promptTitle")}
        </h1>
        <p className={styles.noAgentsEmptyHint}>
          {canConfigure
            ? t("modelConfig.promptMessage")
            : t("modelConfig.promptMessageNoPermission")}
        </p>
        {canConfigure ? (
          <Button
            type="primary"
            size="large"
            onClick={() =>
              enterpriseShell
                ? openSettings("models")
                : navigate("/admin/models")
            }
          >
            {t("modelConfig.configureButton")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
