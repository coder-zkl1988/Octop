import { useCallback, useEffect, useState } from "react";
import { Select, Switch } from "antd";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import { preferencesApi } from "../../api/modules/preferences";
import { applyUserLocale } from "../../utils/locale";
import { useTheme } from "../../context/ThemeContext";
import {
  getDesktopBridge,
  isDesktopShell,
  type DesktopClientSettings,
} from "../../utils/desktopBridge";
import styles from "./index.module.less";
import { useEnterprise } from "../../enterprise/EnterpriseContext";

export default function GeneralSettingsSection() {
  const { t, i18n } = useTranslation();
  const { preference, setPreference } = useTheme();
  const locks = useEnterprise().snapshot?.policy?.deviceSettings;
  const inDesktop = isDesktopShell();
  const [desktopSettings, setDesktopSettings] =
    useState<DesktopClientSettings | null>(null);

  useEffect(() => {
    if (!inDesktop) return;
    void getDesktopBridge()
      ?.clientSettings.get()
      .then(setDesktopSettings)
      .catch(() => {});
  }, [inDesktop]);

  const handleLanguageChange = useCallback(
    async (lang: string) => {
      try {
        const prefs = await preferencesApi.setLocale(lang);
        await applyUserLocale(prefs.locale);
      } catch {
        message.error(t("language.saveFailed", "保存语言偏好失败"));
      }
    },
    [t],
  );

  const updateDesktop = useCallback(
    async (
      patch: Partial<
        Pick<
          DesktopClientSettings,
          "launchAtLogin" | "closeBehavior" | "preventSleep"
        >
      >,
    ) => {
      try {
        const next = await getDesktopBridge()?.clientSettings.set(patch);
        if (next) setDesktopSettings(next);
      } catch {
        message.error(t("common.saveFailed", "保存失败"));
      }
    },
    [t],
  );

  const currentLang = i18n.language?.toLowerCase().startsWith("zh")
    ? "zh"
    : "en";

  return (
    <div className={styles.sectionStack}>
      <div className={styles.sectionGroupLabel}>
        {t("enterpriseShell.settings.general.basicGroup", "常规")}
      </div>
      <div className={styles.card}>
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <div className={styles.settingTitle}>
              {t("language.title", "语言")}
            </div>
            <div className={styles.settingDesc}>
              {t("language.description", "设置界面显示语言")}
            </div>
          </div>
          <Select
            style={{ width: 156 }}
            value={currentLang}
            onChange={(val) => void handleLanguageChange(val)}
            options={[
              { value: "zh", label: "简体中文" },
              { value: "en", label: "English" },
            ]}
          />
        </div>

        <div className={styles.rowDivider} />

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <div className={styles.settingTitle}>
              {t("account.appearance", "外观")}
            </div>
            <div className={styles.settingDesc}>
              {t(
                "enterpriseShell.settings.general.appearanceDesc",
                "选择浅色、深色或跟随系统外观",
              )}
            </div>
          </div>
          <Select
            style={{ width: 156 }}
            value={preference}
            onChange={(val) => setPreference(val)}
            options={[
              {
                value: "light",
                label: t("enterpriseShell.account.light", "浅色"),
              },
              {
                value: "dark",
                label: t("enterpriseShell.account.dark", "深色"),
              },
              {
                value: "system",
                label: t("enterpriseShell.account.system", "跟随系统"),
              },
            ]}
          />
        </div>
      </div>

      {inDesktop && (
        <>
          <div className={styles.sectionGroupLabel}>
            {t("enterpriseShell.settings.general.desktopGroup", "桌面端运行")}
          </div>
          <div className={styles.card}>
            <div className={styles.settingRow}>
              <div className={styles.settingInfo}>
                <div className={styles.settingTitle}>
                  {t(
                    "enterpriseShell.settings.general.preventSleep",
                    "运行时防止系统休眠",
                  )}
                </div>
                <div className={styles.settingDesc}>
                  {t(
                    "enterpriseShell.settings.general.preventSleepDesc",
                    "在 Tabby 执行任务时保持电脑唤醒状态",
                  )}
                </div>
              </div>
              <Switch
                disabled={locks?.preventSleep != null}
                checked={
                  locks?.preventSleep ?? Boolean(desktopSettings?.preventSleep)
                }
                onChange={(checked) =>
                  void updateDesktop({ preventSleep: checked })
                }
              />
            </div>

            <div className={styles.rowDivider} />

            <div className={styles.settingRow}>
              <div className={styles.settingInfo}>
                <div className={styles.settingTitle}>
                  {t(
                    "enterpriseShell.settings.general.launchAtLogin",
                    "开机自动启动",
                  )}
                </div>
                <div className={styles.settingDesc}>
                  {t(
                    "enterpriseShell.settings.general.launchAtLoginDesc",
                    "开启后 Tabby 会在登录电脑时自动启动",
                  )}
                </div>
              </div>
              <Switch
                disabled={locks?.launchAtLogin != null}
                checked={
                  locks?.launchAtLogin ??
                  Boolean(desktopSettings?.launchAtLogin)
                }
                onChange={(checked) =>
                  void updateDesktop({ launchAtLogin: checked })
                }
              />
            </div>

            <div className={styles.rowDivider} />

            <div className={styles.settingRow}>
              <div className={styles.settingInfo}>
                <div className={styles.settingTitle}>
                  {t(
                    "enterpriseShell.settings.general.keepBackground",
                    "关闭窗口后继续在后台运行",
                  )}
                </div>
                <div className={styles.settingDesc}>
                  {t(
                    "enterpriseShell.settings.general.keepBackgroundDesc",
                    "最小化到托盘保持远程通道与定时任务在线",
                  )}
                </div>
              </div>
              <Switch
                disabled={locks?.closeBehavior != null}
                checked={
                  (locks?.closeBehavior ?? desktopSettings?.closeBehavior) !==
                  "quit"
                }
                onChange={(checked) =>
                  void updateDesktop({
                    closeBehavior: checked ? "tray" : "quit",
                  })
                }
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
