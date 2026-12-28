import { useState, useCallback, useEffect } from "react";
import { Form } from "antd";
import { message } from "@/utils/antdMessage";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "../context/ThemeContext";
import { useEnterpriseSettingsModal } from "../enterprise/SettingsModalContext";
import { isEnterpriseDesktopShell } from "../utils/enterpriseShell";
import { authApi } from "../api/modules/auth";
import { preferencesApi } from "../api/modules/preferences";
import { applyUserLocale } from "../utils/locale";
import { apiErrorMessage } from "../utils/apiError";
import { isSsoPopupMessage, openSsoPopup } from "../utils/ssoPopup";
import { useUserRole } from "../hooks/useUserRole";
import { useIsMobile } from "../hooks/useIsMobile";
import type { OctopUser } from "../api/modules/auth";
import { useLayoutMode } from "../context/LayoutModeContext";
import { ProfileAvatar } from "../pages/Admin/Users/ProfileAvatar";
import { useEnterprise } from "../enterprise/EnterpriseContext";
import styles from "./AvatarDropdown.module.less";

const APP_OAUTH_KINDS = new Set(["feishu", "dingtalk", "wecom"]);
export interface AvatarDropdownProps {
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

export function useAvatarDropdown({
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
  const [securityOpen, setSecurityOpen] = useState(false);
  const [securityMounted, setSecurityMounted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ssoProviders, setSsoProviders] = useState<
    { kind: string; display_name: string; enabled: boolean }[]
  >([]);
  const [ssoBindingKind, setSsoBindingKind] = useState<string | null>(null);
  const [profileForm] = Form.useForm<{ display_name: string }>();

  const handleLogout = useCallback(() => {
    setMenuOpen(false);
    // The login page applies its locale. Neither that nor model cleanup should
    // hold the user on a workspace they just left.
    void authApi.logout();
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
    deferOpen(() => {
      setSecurityMounted(true);
      setSecurityOpen(true);
    });
  };

  const openCustomizeNav = () => {
    setMenuOpen(false);
    onBeforeOpenSettings?.();
    deferOpen(() => onCustomizeNav?.());
  };

  const closeSettings = () => setSettingsOpen(false);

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

  return {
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
  };
}
