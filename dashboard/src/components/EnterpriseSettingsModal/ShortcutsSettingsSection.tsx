import { useTranslation } from "react-i18next";
import { isMacPlatform } from "../../utils/railShortcuts";
import styles from "./index.module.less";

export default function ShortcutsSettingsSection() {
  const { t } = useTranslation();
  const mac = isMacPlatform();
  const mod = mac ? "⌘" : "Ctrl";

  const rows = [
    {
      label: t("enterpriseShell.settings.shortcuts.openSettings", "打开设置"),
      keys: `${mod} ,`,
    },
    {
      label: t(
        "enterpriseShell.settings.shortcuts.toggleNav",
        "展开 / 收起导航栏",
      ),
      keys: `${mod} B`,
    },
    {
      label: t("enterpriseShell.settings.shortcuts.sendMessage", "发送消息"),
      keys: "Enter",
    },
    {
      label: t("enterpriseShell.settings.shortcuts.newLine", "输入框换行"),
      keys: "Shift + Enter",
    },
    {
      label: t(
        "enterpriseShell.settings.shortcuts.slashTrigger",
        "调用技能与指令",
      ),
      keys: "/",
    },
    {
      label: t(
        "enterpriseShell.settings.shortcuts.mentionTrigger",
        "添加上下文 / 文件",
      ),
      keys: "@",
    },
  ];

  return (
    <div className={styles.sectionStack}>
      <div className={styles.sectionGroupLabel}>
        {t("enterpriseShell.settings.sections.shortcuts", "快捷键")}
      </div>
      <div className={styles.card}>
        {rows.map((row, idx) => (
          <div key={row.label}>
            {idx > 0 && <div className={styles.rowDivider} />}
            <div className={styles.settingRow}>
              <div className={styles.settingTitle}>{row.label}</div>
              <kbd className={styles.kbd}>{row.keys}</kbd>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
