import { useTranslation } from "react-i18next";
import cx from "classnames";
import TabLabel, { type TabIcon } from "./index";
import styles from "./index.module.less";

export interface TabBarItem<T extends string = string> {
  key: T;
  labelKey: string;
  /** Optional; page-level tabs should omit icons. */
  icon?: TabIcon;
}

interface TabBarProps<T extends string> {
  tabs: readonly TabBarItem<T>[];
  activeKey: T;
  onChange: (key: T) => void;
  /**
   * Match Experts-style underline tabs. Also suppresses the extra
   * container border so Ant Design's nav line is the only separator.
   */
  plain?: boolean;
}

/** Shared segmented tab bar with Lucide icons. */
export default function TabBar<T extends string>({
  tabs,
  activeKey,
  onChange,
  plain = false,
}: TabBarProps<T>) {
  const { t } = useTranslation();

  void plain;

  return (
    <div className={styles.tabBar} role="tablist">
      {tabs.map((tab) => {
        const selected = activeKey === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cx(styles.tab, selected && styles.active)}
            onClick={() => onChange(tab.key)}
          >
            <TabLabel icon={tab.icon}>{t(tab.labelKey)}</TabLabel>
          </button>
        );
      })}
    </div>
  );
}
