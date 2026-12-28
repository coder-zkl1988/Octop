import { Select, Switch } from "antd";
import { useTranslation } from "react-i18next";
import { useCollapseThinking } from "../../pages/Chat/hooks/useCollapseThinking";
import styles from "./index.module.less";

export default function ChatStreamSettingsSection() {
  const { t } = useTranslation();
  const [collapseSolo, setCollapseSolo] = useCollapseThinking(false);
  const [collapseTeam, setCollapseTeam] = useCollapseThinking(true);

  return (
    <div className={styles.sectionStack}>
      <div className={styles.sectionGroupLabel}>
        {t("enterpriseShell.settings.chatStream.group", "基础设置")}
      </div>
      <div className={styles.card}>
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <div className={styles.settingTitle}>
              {t(
                "enterpriseShell.settings.chatStream.processStyle",
                "对话过程展示方式",
              )}
            </div>
            <div className={styles.settingDesc}>
              {t(
                "enterpriseShell.settings.chatStream.processStyleDesc",
                "控制单聊任务运行过程中思考与工具调用的默认展开方式",
              )}
            </div>
          </div>
          <Select
            style={{ width: 140 }}
            value={collapseSolo ? "compact" : "detailed"}
            onChange={(val) => setCollapseSolo(val === "compact")}
            options={[
              {
                value: "compact",
                label: t(
                  "enterpriseShell.settings.chatStream.compact",
                  "简洁（默认折叠）",
                ),
              },
              {
                value: "detailed",
                label: t(
                  "enterpriseShell.settings.chatStream.detailed",
                  "详细（实时展开）",
                ),
              },
            ]}
          />
        </div>

        <div className={styles.rowDivider} />

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <div className={styles.settingTitle}>
              {t(
                "enterpriseShell.settings.chatStream.collapseTeam",
                "专家团默认折叠过程",
              )}
            </div>
            <div className={styles.settingDesc}>
              {t(
                "enterpriseShell.settings.chatStream.collapseTeamDesc",
                "多智能体协作时自动折叠中间思考步骤，突出最终结论",
              )}
            </div>
          </div>
          <Switch
            checked={Boolean(collapseTeam)}
            onChange={(checked) => setCollapseTeam(checked)}
          />
        </div>
      </div>
    </div>
  );
}
