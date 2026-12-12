import { useState, useCallback, useEffect, type ReactNode } from "react";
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
  Lock,
  LockOpen,
  SlidersHorizontal,
  CircleUserRound,
  Laptop,
  Info,
  Brain,
  ArrowUpCircle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "../context/ThemeContext";
import { useEnterpriseSettingsModal } from "../enterprise/SettingsModalContext";
import { formatPoints } from "../enterprise/format";
import { isEnterpriseDesktopShell } from "../utils/enterpriseShell";
import { authApi } from "../api/modules/auth";
import { preferencesApi } from "../api/modules/preferences";
import { clearAuthToken } from "../api/request";
import { applyGuestLocale, applyUserLocale } from "../utils/locale";
import { apiErrorMessage } from "../utils/apiError";
import { isSsoPopupMessage, openSsoPopup } from "../utils/ssoPopup";
import {
  MIN_PASSWORD_LENGTH,
  passwordPolicyIssue,
} from "../utils/passwordPolicy";
import { useUserRole } from "../hooks/useUserRole";
import { useIsMobile } from "../hooks/useIsMobile";
import ThemeSwitcher from "./ThemeSwitcher";
import PaletteSwitcher from "./PaletteSwitcher";
import type { OctopUser } from "../api/modules/auth";
import { useLayoutMode } from "../context/LayoutModeContext";
import type { LayoutMode } from "../layouts/layoutModeStorage";
import { userCan } from "../utils/permissions";
import feishuIcon from "../assets/channels/feishu.svg";
import dingtalkIcon from "../assets/channels/dingtalk.svg";
import wecomIcon from "../assets/channels/wecom.svg";
import {
  ProfileAvatar,
  ProfileAvatarPicker,
} from "../pages/Admin/Users/ProfileAvatar";
import { useEnterprise } from "../enterprise/EnterpriseContext";
import styles from "./AvatarDropdown.module.less";

const GITHUB_URL = "https://github.com/TencentCloud/Octop";
const HELP_FEEDBACK_URL = "https://octop.cloud";
const APP_OAUTH_KINDS = new Set(["feishu", "dingtalk", "wecom"]);

const PASSWORD_FIELD_ICON_PROPS = {
  size: 14 as const,
  style: { color: "var(--fn-text-tertiary)" },
};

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

interface AvatarDropdownProps {
  user: OctopUser | null;
  onUserChange?: (u: OctopUser) => void;
  /**
   * ``sidebar`` — brand-rail footer trigger (avatar [+ name when expanded]).
   * Default keeps a plain avatar button (legacy header style).
   */
  placement?: "default" | "sidebar";
  /** When placement is sidebar and true, show avatar only (collapsed rail). */
  compact?: boolean;
  /** Called before opening settings / password panels (e.g. close mobile nav drawer). */
  onBeforeOpenSettings?: () => void;
  /** Opens the sidebar layout editor. Omitted when that editor is unavailable. */
  onCustomizeNav?: () => void;
  /**
   * ``enterprise`` — Tabby enterprise menu: member identity from the tenant,
   * account / devices / about entries; appearance moves into settings.
   */
  variant?: "default" | "enterprise";
}

export default function AvatarDropdown({
  user,
  onUserChange,
  placement = "default",
  compact = false,
  onBeforeOpenSettings,
  onCustomizeNav,
  variant = "default",
}: AvatarDropdownProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { snapshot: enterprise } = useEnterprise();
  const { mode: themeMode, setPreference: setThemePreference } = useTheme();
  const { openSettings: openEnterpriseSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();
  const isEnterprise = variant === "enterprise";
  const member = isEnterprise ? enterprise?.member : undefined;
  const [aboutOpen, setAboutOpen] = useState(false);
  const role = useUserRole();
  const isMobile = useIsMobile();
  const { layoutMode, setLayoutMode } = useLayoutMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ssoProviders, setSsoProviders] = useState<
    { kind: string; display_name: string; enabled: boolean }[]
  >([]);
  const [ssoBindingKind, setSsoBindingKind] = useState<string | null>(null);
  const [changingPw, setChangingPw] = useState(false);
  const [profileForm] = Form.useForm<{ display_name: string }>();
  const [pwForm] = Form.useForm<{
    old_password: string;
    new_password: string;
    confirm: string;
  }>();

  const handleLogout = useCallback(async () => {
    setMenuOpen(false);
    await authApi.logout();
    clearAuthToken();
    await applyGuestLocale();
    navigate("/login", { replace: true });
  }, [navigate]);

  const handleSaveProfile = async (values: { display_name: string }) => {
    setSaving(true);
    try {
      const updated = await authApi.updateProfile(
        values.display_name?.trim() || null,
      );
      onUserChange?.(updated);
      message.success(t("account.savedSuccess"));
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleChangePw = async (values: {
    old_password: string;
    new_password: string;
    confirm: string;
  }) => {
    setChangingPw(true);
    try {
      await authApi.changePassword(values.old_password, values.new_password);
      message.success(t("account.passwordChanged"));
      pwForm.resetFields();
      setPasswordOpen(false);
    } catch (e) {
      message.error(apiErrorMessage(e, t("account.passwordChangeFailed"), t));
    } finally {
      setChangingPw(false);
    }
  };

  const passwordPolicyMessage = (
    issue: ReturnType<typeof passwordPolicyIssue>,
  ) => {
    switch (issue) {
      case "same_as_old":
        return t("account.passwordSameAsOld");
      case "too_short":
        return t("account.passwordTooShort", { min: MIN_PASSWORD_LENGTH });
      case "need_letter_and_digit":
        return t("account.passwordNeedLetterAndDigit");
      case "too_common":
        return t("account.passwordTooCommon");
      default:
        return t("account.passwordTooWeak");
    }
  };

  const handleLocaleChange = (val: string) => {
    void preferencesApi
      .setLocale(val)
      .then(async (prefs) => {
        await applyUserLocale(prefs.locale);
        if (user) onUserChange?.({ ...user, locale: prefs.locale });
      })
      .catch((e) => {
        message.error(e instanceof Error ? e.message : String(e));
      });
  };

  const bindableProviders = ssoProviders.filter((item) =>
    APP_OAUTH_KINDS.has(item.kind),
  );
  const linkedKinds = new Set(
    (user?.sso_identities ?? [])
      .map((item) => item.kind)
      .concat(user?.sso_kind ? [user.sso_kind] : []),
  );
  const providerDisplayName = (kind: string, displayName?: string) =>
    displayName?.trim() ||
    t(`login.providerKind.${kind}`, { defaultValue: kind });
  const canUnbindKind = (kind: string) =>
    linkedKinds.has(kind) &&
    (user?.has_password !== false || linkedKinds.size > 1);

  const ssoRows: { kind: string; display_name: string }[] = [];
  const seenSsoKinds = new Set<string>();
  for (const provider of bindableProviders) {
    ssoRows.push({
      kind: provider.kind,
      display_name: provider.display_name,
    });
    seenSsoKinds.add(provider.kind);
  }
  for (const kind of linkedKinds) {
    if (!APP_OAUTH_KINDS.has(kind) || seenSsoKinds.has(kind)) continue;
    ssoRows.push({ kind, display_name: "" });
  }

  const handleBindOauth = async (kind: string) => {
    const popup = openSsoPopup();
    setSsoBindingKind(kind);
    try {
      const { authorization_url } = await authApi.startOauthBind(kind, "/chat");
      if (popup && !popup.closed) {
        popup.location.href = authorization_url;
        const timer = window.setInterval(() => {
          if (!popup || popup.closed) {
            window.clearInterval(timer);
            setSsoBindingKind(null);
          }
        }, 400);
      } else {
        popup?.close();
        message.error(t("account.ssoPopupBlocked"));
        setSsoBindingKind(null);
      }
    } catch (err) {
      popup?.close();
      message.error(apiErrorMessage(err, t("account.ssoBindFailed"), t));
      setSsoBindingKind(null);
    }
  };

  const handleUnbindOauth = async (kind: string) => {
    setSsoBindingKind(kind);
    try {
      const next = await authApi.unbindOauth(kind);
      onUserChange?.(next);
      message.success(t("account.ssoUnbindSuccess"));
    } catch (err) {
      message.error(apiErrorMessage(err, t("account.ssoUnbindFailed"), t));
    } finally {
      setSsoBindingKind(null);
    }
  };

  const currentLang = i18n.language?.startsWith("zh") ? "zh" : "en";
  const roleLabel =
    role === "admin" ? t("account.roleAdmin") : t("account.roleUser");

  const displayName =
    member?.name || user?.display_name || user?.username || "—";

  /** Defer panel open so the account Popover / mobile sidebar can unmount first. */
  const deferOpen = (open: () => void) => {
    window.setTimeout(open, 0);
  };

  const openSettings = () => {
    setMenuOpen(false);
    onBeforeOpenSettings?.();
    profileForm.setFieldsValue({ display_name: user?.display_name || "" });
    deferOpen(() => setSettingsOpen(true));
  };

  const openPassword = () => {
    setMenuOpen(false);
    onBeforeOpenSettings?.();
    pwForm.resetFields();
    deferOpen(() => setPasswordOpen(true));
  };

  const openCustomizeNav = () => {
    setMenuOpen(false);
    onBeforeOpenSettings?.();
    deferOpen(() => onCustomizeNav?.());
  };

  const closeSettings = () => setSettingsOpen(false);
  const closePassword = () => setPasswordOpen(false);

  useEffect(() => {
    if (!settingsOpen) return;
    void authApi
      .me()
      .then((next) => onUserChange?.(next))
      .catch(() => undefined);
    void authApi
      .getOauthStatus()
      .then((status) =>
        setSsoProviders(status.providers.filter((item) => item.enabled)),
      )
      .catch(() => undefined);
  }, [onUserChange, settingsOpen]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isSsoPopupMessage(event, window.location.origin)) return;
      setSsoBindingKind(null);
      if (!event.data.ok) {
        const code = event.data.error || "generic";
        message.error(
          t(`login.oidcError.${code}`, {
            defaultValue: t("login.oidcError.generic"),
          }),
        );
        return;
      }
      void authApi
        .me()
        .then((next) => {
          onUserChange?.(next);
          message.success(t("account.ssoBindSuccess"));
        })
        .catch(() => undefined);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onUserChange, t]);

  const goTo = (path: string) => {
    setMenuOpen(false);
    onBeforeOpenSettings?.();
    navigate(path);
  };

  const openAbout = () => {
    setMenuOpen(false);
    deferOpen(() => setAboutOpen(true));
  };

  const avatar = member ? (
    <span className={`is-avatar ${styles.initialAvatar}`} aria-hidden>
      {member.name.slice(0, 1)}
    </span>
  ) : (
    <ProfileAvatar
      key={`${user?.avatar_icon ?? ""}:${user?.avatar_url ?? ""}`}
      url={user?.avatar_url}
      icon={user?.avatar_icon}
      kind="user"
      className={styles.accountAvatar}
    />
  );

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
            {t("enterpriseShell.settings.sections.devices", "设备连接")}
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
        <KeyRound size={16} strokeWidth={1.8} />
        <span>{t("account.changePassword")}</span>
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
          <PaletteSwitcher />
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

  const passwordBody = (
    <div className={styles.settingsBody}>
      <section className={styles.settingsSection}>
        <div className={styles.settingsSectionHead}>
          <p className={styles.settingsSectionDesc}>
            {t("account.changePasswordHint")}
          </p>
        </div>
        <Form
          form={pwForm}
          onFinish={handleChangePw}
          layout="vertical"
          requiredMark={false}
          className={styles.settingsForm}
        >
          <Form.Item
            name="old_password"
            label={t("account.currentPassword")}
            rules={[
              {
                required: true,
                message: t("account.currentPasswordRequired"),
              },
            ]}
          >
            <Input.Password
              autoComplete="current-password"
              prefix={<Lock {...PASSWORD_FIELD_ICON_PROPS} />}
            />
          </Form.Item>
          <Form.Item
            name="new_password"
            label={t("account.newPassword")}
            dependencies={["old_password"]}
            rules={[
              {
                required: true,
                message: t("account.newPasswordRequired"),
              },
              ({ getFieldValue }) => ({
                validator(_, value: string) {
                  if (!value) return Promise.resolve();
                  const issue = passwordPolicyIssue(
                    value,
                    getFieldValue("old_password") as string | undefined,
                  );
                  if (issue) {
                    return Promise.reject(
                      new Error(passwordPolicyMessage(issue)),
                    );
                  }
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <Input.Password
              autoComplete="new-password"
              prefix={<Lock {...PASSWORD_FIELD_ICON_PROPS} />}
            />
          </Form.Item>
          <Form.Item
            name="confirm"
            label={t("account.confirmPassword")}
            dependencies={["new_password"]}
            rules={[
              {
                required: true,
                message: t("account.confirmPasswordRequired"),
              },
              ({ getFieldValue }) => ({
                validator(_, value: string) {
                  if (!value || getFieldValue("new_password") === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(
                    new Error(t("account.passwordMismatch")),
                  );
                },
              }),
            ]}
          >
            <Input.Password
              autoComplete="new-password"
              prefix={<LockOpen {...PASSWORD_FIELD_ICON_PROPS} />}
            />
          </Form.Item>
        </Form>
      </section>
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

      <Drawer
        title={t("account.changePassword")}
        open={passwordOpen}
        onClose={closePassword}
        placement="right"
        width={isMobile ? "100%" : 420}
        destroyOnHidden
        className={styles.settingsDrawer}
        footer={
          <div className={styles.settingsDrawerFooter}>
            <Button onClick={closePassword}>{t("common.cancel")}</Button>
            <Button
              type="primary"
              loading={changingPw}
              onClick={() => pwForm.submit()}
            >
              {t("account.changePassword")}
            </Button>
          </div>
        }
      >
        {passwordBody}
      </Drawer>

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
