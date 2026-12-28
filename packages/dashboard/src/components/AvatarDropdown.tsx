import { lazy, Suspense, type ReactNode } from "react";
import {
  Drawer,
  Form,
  Input,
  Button,
  Tag,
  Divider,
  Segmented,
  Tooltip,
  Popover,
  Modal,
} from "antd";
import { message } from "@/utils/antdMessage";
import {
  LogOut,
  ChevronDown,
  ChevronUp,
  Settings,
  Palette,
  CircleHelp,
  Github,
  RefreshCw,
  KeyRound,
  ShieldCheck,
  SlidersHorizontal,
  CircleUserRound,
  Laptop,
  Info,
  Brain,
  ArrowUpCircle,
} from "lucide-react";
import { formatPoints } from "../enterprise/format";
import { authApi } from "../api/modules/auth";
import { apiErrorMessage } from "../utils/apiError";
import ThemeSwitcher from "./ThemeSwitcher";
import type { LayoutMode } from "../layouts/layoutModeStorage";
import { userCan } from "../utils/permissions";
import feishuIcon from "../assets/channels/feishu.svg";
import dingtalkIcon from "../assets/channels/dingtalk.svg";
import wecomIcon from "../assets/channels/wecom.svg";
import { ProfileAvatarPicker } from "../pages/Admin/Users/ProfileAvatar";
import { GITHUB_URL } from "../utils/projectUrl";
import styles from "./AvatarDropdown.module.less";
import {
  useAvatarDropdown,
  type AvatarDropdownProps,
} from "./useAvatarDropdown";

const PaletteSwitcher = lazy(() => import("./PaletteSwitcher"));

const AccountSecurityDrawer = lazy(() => import("./AccountSecurityDrawer"));

const HELP_FEEDBACK_URL = "https://octop.cloud";
function oauthProviderIcon(kind: string): ReactNode {
  const src =
    kind === "feishu"
      ? feishuIcon
      : kind === "dingtalk"
        ? dingtalkIcon
        : kind === "wecom"
          ? wecomIcon
          : null;
  if (!src) return <KeyRound size={18} />;
  return <img src={src} alt="" width={20} height={20} draggable={false} />;
}

export default function AvatarDropdown(props: AvatarDropdownProps) {
  const {
    user,
    onUserChange,
    placement,
    compact,
    onBeforeOpenSettings,
    onCustomizeNav,
    t,
    navigate,
    enterprise,
    themeMode,
    setThemePreference,
    openEnterpriseSettings,
    enterpriseShell,
    isEnterprise,
    member,
    aboutOpen,
    setAboutOpen,
    role,
    isMobile,
    layoutMode,
    setLayoutMode,
    menuOpen,
    setMenuOpen,
    settingsOpen,
    securityOpen,
    setSecurityOpen,
    securityMounted,
    saving,
    ssoBindingKind,
    profileForm,
    handleLogout,
    handleSaveProfile,
    handleLocaleChange,
    linkedKinds,
    providerDisplayName,
    canUnbindKind,
    ssoRows,
    handleBindOauth,
    handleUnbindOauth,
    currentLang,
    roleLabel,
    displayName,
    openSettings,
    openPassword,
    openCustomizeNav,
    closeSettings,
    goTo,
    openAbout,
    avatar,
  } = useAvatarDropdown(props);
  const enterpriseMenuContent = enterpriseShell ? (
    <div className={styles.wbMenu} role="menu">
      <div className={styles.wbCard}>
        <div className={styles.wbProfileRow}>
          {avatar}
          <div className={styles.wbProfileMeta}>
            <span className={styles.wbProfileName}>{displayName}</span>
            {member?.email && (
              <span className={styles.wbProfileMail}>{member.email}</span>
            )}
          </div>
        </div>
      </div>

      {enterprise ? (
        <div className={styles.wbCard}>
          <div className={styles.wbStatsGrid}>
            <div className={styles.wbStatCell}>
              <span className={styles.wbStatLabel}>
                {t("enterprise.core.edition", "企业版")}
              </span>
              <span className={styles.wbStatValue}>
                {enterprise.tenant.name}
              </span>
            </div>
            <div className={styles.wbStatCell}>
              <span className={styles.wbStatLabel}>
                {t("enterprise.core.tenantRemaining", "剩余点数")}
              </span>
              <span className={`num ${styles.wbStatValue}`}>
                {formatPoints(enterprise.tenant.balancePoints)}
              </span>
            </div>
          </div>
          <div className={styles.wbStatsActions}>
            <button
              type="button"
              className={styles.wbPrimaryBtn}
              onClick={() => {
                setMenuOpen(false);
                onBeforeOpenSettings?.();
                openEnterpriseSettings("account");
              }}
            >
              {t("enterprise.core.accountAndUsage", "账号与用量")}
            </button>
            <button
              type="button"
              className={styles.wbSecondaryBtn}
              onClick={() => {
                setMenuOpen(false);
                onBeforeOpenSettings?.();
                openEnterpriseSettings("data", "sync");
              }}
            >
              {t("enterpriseShell.settings.sections.data", "同步与数据")}
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.wbCard}>
        <button
          type="button"
          role="menuitem"
          className={styles.wbMenuItem}
          onClick={() => {
            setMenuOpen(false);
            onBeforeOpenSettings?.();
            openEnterpriseSettings("general");
          }}
        >
          <Settings size={16} strokeWidth={1.75} />
          <span>{t("account.settings", "设置")}</span>
          <span className={styles.wbMenuHint}>⌘,</span>
        </button>

        <div className={styles.wbMenuRow}>
          <span className={styles.wbMenuRowLabel}>
            <Palette size={16} strokeWidth={1.75} />
            <span>{t("account.appearance", "外观")}</span>
          </span>
          <div className={styles.wbThemeToggle} role="group">
            <button
              type="button"
              className={`${styles.wbThemeBtn} ${
                themeMode === "light" ? styles.wbThemeBtnActive : ""
              }`}
              onClick={() => setThemePreference("light")}
            >
              {t("enterpriseShell.account.light", "浅色")}
            </button>
            <button
              type="button"
              className={`${styles.wbThemeBtn} ${
                themeMode === "dark" ? styles.wbThemeBtnActive : ""
              }`}
              onClick={() => setThemePreference("dark")}
            >
              {t("enterpriseShell.account.dark", "深色")}
            </button>
          </div>
        </div>

        <button
          type="button"
          role="menuitem"
          className={styles.wbMenuItem}
          onClick={() => {
            setMenuOpen(false);
            onBeforeOpenSettings?.();
            openEnterpriseSettings("memory");
          }}
        >
          <Brain size={16} strokeWidth={1.75} />
          <span>
            {t("enterpriseShell.settings.sections.memory", "记忆与进化")}
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          className={styles.wbMenuItem}
          onClick={() => {
            setMenuOpen(false);
            onBeforeOpenSettings?.();
            openEnterpriseSettings("devices");
          }}
        >
          <Laptop size={16} strokeWidth={1.75} />
          <span>
            {t("enterpriseShell.settings.sections.devices", "云端 Tabby")}
          </span>
          {enterprise ? (
            <span className={`num ${styles.wbMenuHint}`}>
              {enterprise.devices.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          role="menuitem"
          className={styles.wbMenuItem}
          onClick={() => {
            setMenuOpen(false);
            onBeforeOpenSettings?.();
            openEnterpriseSettings("about");
          }}
        >
          <ArrowUpCircle size={16} strokeWidth={1.75} />
          <span>{t("account.checkUpdates", "检查更新")}</span>
          {enterprise?.app.version ? (
            <span className={`num ${styles.wbMenuHint}`}>
              v{enterprise.app.version}
            </span>
          ) : null}
        </button>

        <div className={styles.wbMenuSep} />

        <button
          type="button"
          role="menuitem"
          className={styles.wbMenuItem}
          onClick={() => void handleLogout()}
        >
          <LogOut size={16} strokeWidth={1.75} />
          <span>{t("auth.logout", "退出登录")}</span>
        </button>
      </div>
    </div>
  ) : (
    <div className={styles.entMenu} role="menu">
      <div className={styles.entMenuHead}>
        <span className={styles.entMenuName}>{displayName}</span>
        {member?.email && (
          <span className={styles.entMenuMail}>{member.email}</span>
        )}
      </div>
      <button
        type="button"
        role="menuitem"
        className={styles.entMenuItem}
        onClick={() => goTo("/account")}
      >
        <CircleUserRound size={16} strokeWidth={1.75} />
        {t("enterprise.core.accountAndUsage")}
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.entMenuItem}
        onClick={() => goTo("/account#devices")}
      >
        <Laptop size={16} strokeWidth={1.75} />
        {t("enterprise.core.myDevices")}
        <span className={`num ${styles.entMenuMeta}`}>
          {enterprise?.devices.length ?? 0}
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.entMenuItem}
        onClick={openAbout}
      >
        <Info size={16} strokeWidth={1.75} />
        {t("enterprise.core.aboutApp")}
        <span className={`num ${styles.entMenuMeta}`}>
          {enterprise?.app.version}
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.entMenuItem}
        onClick={openSettings}
      >
        <Settings size={16} strokeWidth={1.75} />
        {t("account.settings")}
      </button>
      <div className={styles.entMenuSep} />
      <button
        type="button"
        role="menuitem"
        className={styles.entMenuItem}
        onClick={() => void handleLogout()}
      >
        <LogOut size={16} strokeWidth={1.75} />
        {t("auth.logout")}
      </button>
    </div>
  );

  const menuContent = isEnterprise ? (
    enterpriseMenuContent
  ) : (
    <div className={styles.menu}>
      <div className={styles.menuHeader}>
        <div className={styles.menuHeaderTop}>
          <span className={styles.menuDisplayName}>{displayName}</span>
          <Tag
            color={role === "admin" ? "blue" : "default"}
            className={styles.roleTag}
          >
            {roleLabel}
          </Tag>
        </div>
        {user?.username && (
          <span className={styles.menuHandle}>@{user.username}</span>
        )}
      </div>

      <Divider className={styles.menuDivider} />

      <div className={styles.menuItemRow}>
        <div className={styles.menuItemLabel}>
          <Palette size={16} strokeWidth={1.8} />
          <span>{t("account.appearance")}</span>
        </div>
        <ThemeSwitcher compact />
      </div>

      <a
        className={styles.menuItem}
        href={HELP_FEEDBACK_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => setMenuOpen(false)}
      >
        <CircleHelp size={16} strokeWidth={1.8} />
        <span>{t("account.helpFeedback")}</span>
      </a>

      <a
        className={styles.menuItem}
        href={GITHUB_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => setMenuOpen(false)}
      >
        <Github size={16} strokeWidth={1.8} />
        <span>{t("account.projectUrl")}</span>
      </a>

      {onCustomizeNav ? (
        <button
          type="button"
          className={styles.menuItem}
          onClick={openCustomizeNav}
        >
          <SlidersHorizontal size={16} strokeWidth={1.8} />
          <span>{t("nav.customize")}</span>
        </button>
      ) : null}

      <button type="button" className={styles.menuItem} onClick={openSettings}>
        <Settings size={16} strokeWidth={1.8} />
        <span>{t("account.settings")}</span>
      </button>

      <button type="button" className={styles.menuItem} onClick={openPassword}>
        <ShieldCheck size={16} strokeWidth={1.8} />
        <span>{t("account.security")}</span>
      </button>

      {userCan(user, "update") && (
        <button
          type="button"
          className={styles.menuItem}
          onClick={() => {
            setMenuOpen(false);
            navigate("/admin/advanced?tab=updates");
          }}
        >
          <RefreshCw size={16} strokeWidth={1.8} />
          <span>{t("account.checkUpdates")}</span>
        </button>
      )}

      <Divider className={styles.menuDivider} />

      <button
        type="button"
        className={`${styles.menuItem} ${styles.menuItemDanger}`}
        onClick={() => void handleLogout()}
      >
        <LogOut size={16} strokeWidth={1.8} />
        <span>{t("auth.logout")}</span>
      </button>
    </div>
  );

  const triggerButton =
    placement === "sidebar" && !compact ? (
      <button
        type="button"
        className={styles.triggerExpanded}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "var(--fn-sidebar-item-hover)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "transparent";
        }}
      >
        {avatar}
        <span className={styles.triggerName}>{displayName}</span>
        {menuOpen ? (
          <ChevronUp
            size={14}
            strokeWidth={1.8}
            className={styles.triggerChevron}
          />
        ) : (
          <ChevronDown
            size={14}
            strokeWidth={1.8}
            className={styles.triggerChevron}
          />
        )}
      </button>
    ) : (
      <Tooltip
        title={placement === "sidebar" ? displayName : undefined}
        placement="right"
        mouseEnterDelay={0.3}
      >
        <span role="button" tabIndex={0} className={styles.triggerCompact}>
          {avatar}
        </span>
      </Tooltip>
    );

  const settingsBody = (
    <div className={styles.settingsBody}>
      <div className={styles.settingsIdentity}>
        <span className={styles.settingsIdentityName}>{displayName}</span>
        {user?.username ? (
          <span className={styles.settingsIdentityHandle}>
            @{user.username}
          </span>
        ) : null}
        <Tag
          color={role === "admin" ? "blue" : "default"}
          className={styles.roleTag}
        >
          {roleLabel}
        </Tag>
      </div>

      <section className={styles.settingsSection}>
        <div className={styles.settingsSectionHead}>
          <h3 className={styles.settingsSectionTitle}>{t("account.avatar")}</h3>
          <p className={styles.settingsSectionDesc}>
            {t("account.avatarHint")}
          </p>
        </div>
        {user ? (
          <div className={styles.settingsAvatarPicker}>
            <ProfileAvatarPicker
              kind="user"
              avatarUrl={user.avatar_url}
              icon={user.avatar_icon}
              onSelectIcon={async (icon) => {
                if (user) {
                  onUserChange?.({
                    ...user,
                    avatar_icon: icon,
                    avatar_url: null,
                  });
                }
                try {
                  onUserChange?.(await authApi.setAvatarIcon(icon));
                } catch (err) {
                  message.error(
                    apiErrorMessage(err, t("experts.avatarUploadFailed"), t),
                  );
                  throw err;
                }
              }}
              onPick={async (file) => {
                try {
                  const result = await authApi.uploadAvatar(file);
                  onUserChange?.({ ...user, avatar_url: result.avatar_url });
                } catch (err) {
                  message.error(
                    apiErrorMessage(err, t("experts.avatarUploadFailed"), t),
                  );
                  throw err;
                }
              }}
              onRemove={async () => {
                try {
                  await authApi.deleteAvatar();
                  onUserChange?.({ ...user, avatar_url: null });
                } catch (err) {
                  message.error(
                    apiErrorMessage(err, t("experts.avatarRemoveFailed"), t),
                  );
                  throw err;
                }
              }}
            />
          </div>
        ) : null}
      </section>

      <Divider className={styles.settingsDivider} />

      <section className={styles.settingsSection}>
        <div className={styles.settingsSectionHead}>
          <h3 className={styles.settingsSectionTitle}>
            {t("account.displayName")}
          </h3>
          <p className={styles.settingsSectionDesc}>
            {t("account.displayNameHint")}
          </p>
        </div>
        <Form
          form={profileForm}
          onFinish={handleSaveProfile}
          layout="vertical"
          requiredMark={false}
          initialValues={{ display_name: user?.display_name || "" }}
          className={styles.settingsForm}
        >
          <Form.Item
            name="display_name"
            style={{ marginBottom: 0 }}
            rules={[
              {
                max: 64,
                message: t("account.displayNameTooLong"),
              },
            ]}
          >
            <Input
              placeholder={t("account.displayNamePlaceholder")}
              maxLength={64}
            />
          </Form.Item>
        </Form>
      </section>

      <Divider className={styles.settingsDivider} />

      <section className={styles.settingsSection}>
        <div className={styles.settingsSectionHead}>
          <h3 className={styles.settingsSectionTitle}>
            {t("account.layoutMode")}
          </h3>
          <p className={styles.settingsSectionDesc}>
            {t("account.layoutModeHint")}
          </p>
        </div>
        <Segmented
          block
          value={layoutMode}
          options={[
            { label: t("account.layoutClassic"), value: "classic" },
            { label: t("account.layoutMinimal"), value: "minimal" },
          ]}
          onChange={(val) => setLayoutMode(val as LayoutMode)}
        />
      </section>

      <Divider className={styles.settingsDivider} />

      <section className={styles.settingsSection}>
        <div className={styles.settingsSectionHead}>
          <h3 className={styles.settingsSectionTitle}>
            {t("account.language")}
          </h3>
          <p className={styles.settingsSectionDesc}>
            {t("account.languageHint")}
          </p>
        </div>
        <Segmented
          block
          value={currentLang}
          options={[
            { label: t("account.langZh"), value: "zh" },
            { label: t("account.langEn"), value: "en" },
          ]}
          onChange={(val) => handleLocaleChange(val as string)}
        />
      </section>

      <Divider className={styles.settingsDivider} />

      {isEnterprise ? (
        <section className={styles.settingsSection}>
          <div className={styles.settingsSectionHead}>
            <h3 className={styles.settingsSectionTitle}>
              {t("account.appearance")}
            </h3>
          </div>
          <ThemeSwitcher compact />
        </section>
      ) : (
        <section className={styles.settingsSection}>
          <div className={styles.settingsSectionHead}>
            <h3 className={styles.settingsSectionTitle}>
              {t("account.palette")}
            </h3>
            <p className={styles.settingsSectionDesc}>
              {t("account.paletteHint")}
            </p>
          </div>
          {settingsOpen ? (
            <Suspense fallback={<div style={{ height: 42 }} aria-hidden />}>
              <PaletteSwitcher />
            </Suspense>
          ) : null}
        </section>
      )}

      {ssoRows.length > 0 && (
        <>
          <Divider className={styles.settingsDivider} />
          <section className={styles.settingsSection}>
            <div className={styles.settingsSectionHead}>
              <h3 className={styles.settingsSectionTitle}>
                {t("account.ssoTitle")}
              </h3>
              <p className={styles.settingsSectionDesc}>
                {t("account.ssoHint")}
              </p>
            </div>
            <ul className={styles.ssoList}>
              {ssoRows.map((provider) => {
                const name = providerDisplayName(
                  provider.kind,
                  provider.display_name,
                );
                const linked = linkedKinds.has(provider.kind);
                const busy = ssoBindingKind === provider.kind;
                return (
                  <li key={provider.kind} className={styles.ssoRow}>
                    <span className={styles.ssoIcon} aria-hidden>
                      {oauthProviderIcon(provider.kind)}
                    </span>
                    <div className={styles.ssoMeta}>
                      <span className={styles.ssoName}>{name}</span>
                      <span className={styles.ssoStatus}>
                        {linked
                          ? t("account.ssoStatusLinked")
                          : t("account.ssoStatusUnlinked")}
                      </span>
                    </div>
                    {linked ? (
                      canUnbindKind(provider.kind) ? (
                        <Button
                          size="small"
                          danger
                          loading={busy}
                          disabled={ssoBindingKind !== null && !busy}
                          onClick={() => void handleUnbindOauth(provider.kind)}
                        >
                          {t("account.ssoDisconnect")}
                        </Button>
                      ) : null
                    ) : (
                      <Button
                        size="small"
                        type="primary"
                        loading={busy}
                        disabled={ssoBindingKind !== null && !busy}
                        onClick={() => void handleBindOauth(provider.kind)}
                      >
                        {t("account.ssoConnect")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );

  return (
    <>
      <Popover
        content={menuContent}
        trigger="click"
        open={menuOpen}
        onOpenChange={setMenuOpen}
        placement="topLeft"
        arrow={false}
        overlayClassName={
          isEnterprise ? styles.entMenuPopover : styles.menuPopover
        }
        destroyOnHidden
        getPopupContainer={() => document.body}
      >
        {triggerButton}
      </Popover>

      <Drawer
        title={t("account.settings")}
        open={settingsOpen}
        onClose={closeSettings}
        placement="right"
        width={isMobile ? "100%" : 520}
        destroyOnHidden
        className={styles.settingsDrawer}
        footer={
          <div className={styles.settingsDrawerFooter}>
            <Button onClick={closeSettings}>{t("common.cancel")}</Button>
            <Button
              type="primary"
              loading={saving}
              onClick={() => profileForm.submit()}
            >
              {t("common.save")}
            </Button>
          </div>
        }
      >
        {settingsBody}
      </Drawer>

      {securityMounted ? (
        <Suspense fallback={null}>
          <AccountSecurityDrawer
            open={securityOpen}
            onClose={() => setSecurityOpen(false)}
          />
        </Suspense>
      ) : null}

      {isEnterprise && (
        <Modal
          title={t("enterprise.core.aboutApp")}
          open={aboutOpen}
          onCancel={() => setAboutOpen(false)}
          width={400}
          footer={
            userCan(user, "update") ? (
              <Button
                onClick={() => {
                  setAboutOpen(false);
                  navigate("/admin/advanced?tab=updates");
                }}
              >
                {t("account.checkUpdates")}
              </Button>
            ) : null
          }
        >
          <div className={styles.aboutBody}>
            <span className={styles.aboutName}>
              {t("enterprise.core.productName")}
            </span>
            <span className="num">
              {enterprise?.app.version}
              {enterprise
                ? ` · ${t(`enterprise.core.channel.${enterprise.app.channel}`)}`
                : ""}
            </span>
          </div>
        </Modal>
      )}
    </>
  );
}
