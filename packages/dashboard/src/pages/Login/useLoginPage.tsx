import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { message } from "@/utils/antdMessage";
import { useTranslation } from "react-i18next";
import {
  clearAuthToken,
  setAuthToken,
  setRememberLoginPreference,
} from "../../api";
import {
  authApi,
  isMfaChallenge,
  type AuthStatus,
  type LdapStatus,
  type MfaChallengeResponse,
  type MfaMethod,
  type OauthProviderStatus,
} from "../../api/modules/auth";
import { apiErrorMessage, parseApiError } from "../../utils/apiError";
import { useBranding } from "../../context/branding";
import { refreshServerLabels } from "../../i18n";
import { applyUserLocale, applyGuestLocale } from "../../utils/locale";
import { useTheme } from "../../context/ThemeContext";
import {
  isSsoPopupMessage,
  notifySsoOpener,
  openSsoPopup,
} from "../../utils/ssoPopup";
import {
  isConditionalMediationAvailable,
  isWebAuthnAbortError,
  isWebAuthnAvailable,
  isWebAuthnIpHost,
  webauthnErrorMessage,
  webauthnGet,
  webauthnGetConditional,
} from "../../utils/webauthn";
import { type CaptchaFieldHandle } from "./CaptchaField";
import { type PublicCaptchaConfig } from "./captchaAdapters";
import {
  desktopLocalAutoLoginHeld,
  isLocalDesktopUser,
  releaseDesktopLocalAutoLogin,
  renewDesktopSession,
} from "../../api/desktopSession";
import { isDesktopShell } from "../../utils/desktopBridge";

// Per page load, not per mount: the point is to stop a renew/refuse cycle from
// ping-ponging between /login and /chat.
let desktopAutoLoginTried = false;

export type MfaStepMode = "totp" | "recovery" | "passkey";

function defaultMfaMode(methods: MfaMethod[]): MfaStepMode {
  // Prefer the factor the user actually enrolled; recovery is a fallback only.
  if (methods.includes("totp")) return "totp";
  if (methods.includes("webauthn")) return "passkey";
  if (methods.includes("recovery")) return "recovery";
  return "totp";
}

export function useLoginPage() {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const branding = useBranding();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const enterpriseMode =
    import.meta.env.VITE_ENTERPRISE_MODE === "1" ||
    status?.enterprise_mode === true;
  const registration = enterpriseMode && searchParams.get("register") === "1";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [directory, setDirectory] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [providers, setProviders] = useState<OauthProviderStatus[]>([]);
  const [ldap, setLdap] = useState<LdapStatus | null>(null);
  const [ssoLoadingKind, setSsoLoadingKind] = useState<string | null>(null);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [showCreateLocal, setShowCreateLocal] = useState(false);
  const [localAccountExists, setLocalAccountExists] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const [captcha, setCaptcha] = useState<PublicCaptchaConfig>({
    provider: "slider",
  });
  const captchaRef = useRef<CaptchaFieldHandle>(null);
  // Enterprise logins use the platform's captcha: shown from the start when it
  // asks on every login, otherwise once the platform says it is needed.
  const [enterpriseCaptcha, setEnterpriseCaptcha] =
    useState<PublicCaptchaConfig | null>(null);
  const [enterpriseCaptchaAlways, setEnterpriseCaptchaAlways] = useState(false);
  const [enterpriseCaptchaAsked, setEnterpriseCaptchaAsked] = useState(false);
  const showEnterpriseCaptcha = Boolean(
    enterpriseMode &&
    enterpriseCaptcha &&
    (enterpriseCaptchaAlways || enterpriseCaptchaAsked),
  );
  const canSubmit = Boolean(
    (enterpriseMode ? username.trim() : username) &&
    password &&
    (enterpriseMode ? !showEnterpriseCaptcha || captchaReady : captchaReady),
  );

  // MFA challenge — mfa_token stays in React state only (never localStorage).
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeResponse | null>(
    null,
  );
  const [enterpriseMfaTicket, setEnterpriseMfaTicket] = useState<string | null>(
    null,
  );
  const [mfaMode, setMfaMode] = useState<MfaStepMode>("totp");
  const [mfaCode, setMfaCode] = useState("");
  const [passkeyAvailable] = useState(() => isWebAuthnAvailable());
  const [passkeyIpHost] = useState(() => isWebAuthnIpHost());
  const [passwordlessLogin, setPasswordlessLogin] = useState(false);
  const [conditionalOk, setConditionalOk] = useState(false);
  const conditionalAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void applyGuestLocale();
  }, []);

  // Desktop: landing here does not mean a signed-out user. The shell holds a
  // device credential and the wizard minted a password no human ever types, so
  // try a refresh before showing a form nobody can fill in. Runs once per page
  // load, so a server that keeps refusing cannot bounce us in a loop.
  useEffect(() => {
    if (!status || enterpriseMode || desktopAutoLoginTried) return;
    desktopAutoLoginTried = true;
    // Logout of the local account sets this so the form stays up for other
    // accounts. The flag dies with the window; the next launch can enter again.
    if (desktopLocalAutoLoginHeld()) return;
    let cancelled = false;
    void renewDesktopSession().then((issued) => {
      if (
        cancelled ||
        !issued?.access_token ||
        !isLocalDesktopUser(issued.access_token)
      ) {
        return;
      }
      setAuthToken(issued.access_token, true);
      navigate("/chat", { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [enterpriseMode, navigate, status]);

  useEffect(() => {
    let cancelled = false;
    void isConditionalMediationAvailable().then((ok) => {
      if (!cancelled) setConditionalOk(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .getAuthStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        if (!cancelled) setOffline(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!status || !enterpriseMode) return;
    let cancelled = false;
    authApi
      .getEnterpriseCaptcha()
      .then((next) => {
        if (cancelled || next.provider === "off" || !next.site_key) return;
        setEnterpriseCaptcha({
          provider: next.provider,
          site_key: next.site_key,
        });
        setEnterpriseCaptchaAlways(next.trigger === "always");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enterpriseMode, status]);

  useEffect(() => {
    if (!status || enterpriseMode) return;
    if (status.setup_required) {
      clearAuthToken();
      navigate("/setup", { replace: true });
      return;
    }
    if (isDesktopShell()) {
      setShowCreateLocal(true);
      setLocalAccountExists(status.local_account);
    }
    let cancelled = false;
    authApi
      .getOauthStatus()
      .then((next) => {
        if (!cancelled) {
          setProviders(next.providers.filter((item) => item.enabled));
        }
      })
      .catch(() => {});
    authApi
      .getLdapStatus()
      .then((next) => {
        if (!cancelled) setLdap(next);
      })
      .catch(() => {});
    authApi
      .getPasskeyLoginStatus()
      .then((next) => {
        if (!cancelled) setPasswordlessLogin(next.passwordless_login === true);
      })
      .catch(() => {});
    authApi
      .getCaptcha()
      .then((next) => {
        if (!cancelled) setCaptcha(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enterpriseMode, navigate, status]);

  useEffect(() => {
    if (!status || enterpriseMode) return;
    const code = searchParams.get("oidc_error");
    if (!code) return;
    if (notifySsoOpener({ ok: false, error: code })) return;
    message.error(
      t(`login.oidcError.${code}`, {
        defaultValue: t("login.oidcError.generic"),
      }),
    );
    navigate("/login", { replace: true });
  }, [enterpriseMode, navigate, searchParams, status, t]);

  useEffect(() => {
    if (!status || enterpriseMode) return;
    const onMessage = (event: MessageEvent) => {
      if (!isSsoPopupMessage(event, window.location.origin) || !event.data.ok) {
        if (
          isSsoPopupMessage(event, window.location.origin) &&
          !event.data.ok
        ) {
          setSsoLoadingKind(null);
          const code = event.data.error || "generic";
          message.error(
            t(`login.oidcError.${code}`, {
              defaultValue: t("login.oidcError.generic"),
            }),
          );
        }
        return;
      }
      if (event.data.access_token) {
        setAuthToken(event.data.access_token, event.data.remember ?? true);
      }
      window.location.replace(event.data.redirect || "/chat");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enterpriseMode, status, t]);

  const resetCaptcha = () => {
    setCaptchaReady(false);
    setCaptchaResetKey((k) => k + 1);
  };

  const finishLogin = useCallback(
    async (accessToken: string, locale: string | null | undefined) => {
      conditionalAbortRef.current?.abort();
      setAuthToken(accessToken, remember);
      setMfaChallenge(null);
      setEnterpriseMfaTicket(null);
      setMfaCode("");
      const applied = await applyUserLocale(locale);
      void refreshServerLabels(applied);
      navigate("/chat", { replace: true });
    },
    [navigate, remember],
  );

  // Conditional UI: passkeys appear in the username autofill when available.
  useEffect(() => {
    if (
      mfaChallenge ||
      !passwordlessLogin ||
      !passkeyAvailable ||
      passkeyIpHost ||
      !conditionalOk
    ) {
      return;
    }
    let cancelled = false;
    const ac = new AbortController();
    conditionalAbortRef.current = ac;
    void (async () => {
      try {
        const options = await authApi.passkeyLoginOptions();
        if (cancelled || ac.signal.aborted) return;
        const credential = await webauthnGetConditional(options, ac.signal);
        if (cancelled || ac.signal.aborted) return;
        setLoading(true);
        const res = await authApi.passkeyLoginVerify(credential);
        await finishLogin(res.access_token, res.user.locale);
      } catch (err) {
        if (cancelled || ac.signal.aborted || isWebAuthnAbortError(err)) {
          return;
        }
        // User dismissed autofill / no matching passkey — stay silent.
        const name =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: string }).name || "")
            : "";
        if (name === "NotAllowedError") return;
        message.error(
          webauthnErrorMessage(err, t) ??
            apiErrorMessage(err, t("login.passkeyFailed"), t),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
      if (conditionalAbortRef.current === ac) {
        conditionalAbortRef.current = null;
      }
    };
  }, [
    conditionalOk,
    finishLogin,
    mfaChallenge,
    passkeyAvailable,
    passkeyIpHost,
    passwordlessLogin,
    t,
  ]);

  const clearMfaStep = () => {
    setMfaChallenge(null);
    setEnterpriseMfaTicket(null);
    setMfaCode("");
    setPassword("");
    resetCaptcha();
  };

  const onSso = async (kind: string) => {
    setSsoLoadingKind(kind);
    setRememberLoginPreference(remember);
    let popup: Window | null = null;
    if (kind !== "oidc") {
      popup = openSsoPopup();
    }
    try {
      const { authorization_url } = await authApi.startOauth(kind, "/chat");
      if (kind === "oidc") {
        window.location.href = authorization_url;
        return;
      }
      if (popup && !popup.closed) {
        popup.location.href = authorization_url;
        const timer = window.setInterval(() => {
          if (!popup || popup.closed) {
            window.clearInterval(timer);
            setSsoLoadingKind((current) => (current === kind ? null : current));
          }
        }, 400);
      } else {
        popup?.close();
        message.error(t("account.ssoPopupBlocked"));
        setSsoLoadingKind(null);
      }
    } catch (err) {
      popup?.close();
      message.error(apiErrorMessage(err, t("login.oidcStartFailed"), t));
      setSsoLoadingKind(null);
    }
  };

  const handleLocalAccount = async () => {
    if (!localAccountExists) {
      navigate("/setup?localAccount=1");
      return;
    }
    setLocalLoading(true);
    try {
      releaseDesktopLocalAutoLogin();
      const issued = await renewDesktopSession();
      if (!issued?.access_token || !isLocalDesktopUser(issued.access_token)) {
        message.error(t("login.localSignInFailed"));
        return;
      }
      setAuthToken(issued.access_token, true);
      navigate("/chat", { replace: true });
    } finally {
      setLocalLoading(false);
    }
  };

  const handleLogin = async () => {
    if (!canSubmit || loading) return;
    setLoading(true);
    try {
      if (enterpriseMode) {
        const captchaToken = showEnterpriseCaptcha
          ? await captchaRef.current?.getToken()
          : undefined;
        const res = await authApi.enterpriseLogin(
          username.trim(),
          password,
          captchaToken,
          directory,
        );
        if (res.status === "mfa_required" && res.mfa_ticket) {
          setEnterpriseMfaTicket(res.mfa_ticket);
          setMfaCode("");
          setPassword("");
          return;
        }
        if (!res.access_token) {
          throw new Error("Invalid enterprise login response");
        }
        await finishLogin(res.access_token, res.user?.locale);
        return;
      }
      const token = await captchaRef.current?.getToken();
      const res = await authApi.login(username, password, token);
      if (isMfaChallenge(res)) {
        setMfaChallenge(res);
        setMfaMode(defaultMfaMode(res.methods));
        setMfaCode("");
        setPassword("");
        return;
      }
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      const code = parseApiError(err)?.code;
      if (
        enterpriseMode &&
        (code === "CAPTCHA_REQUIRED" || code === "CAPTCHA_FAILED")
      ) {
        setEnterpriseCaptchaAsked(true);
      }
      message.error(apiErrorMessage(err, t("login.failed"), t));
      resetCaptcha();
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async () => {
    if ((!mfaChallenge && !enterpriseMfaTicket) || !mfaCode.trim()) return;
    setLoading(true);
    try {
      if (enterpriseMfaTicket) {
        const res = await authApi.enterpriseMfa(
          enterpriseMfaTicket,
          mfaCode.trim(),
        );
        await finishLogin(res.access_token, res.user.locale);
        return;
      }
      if (!mfaChallenge) return;
      const method: MfaMethod = mfaMode === "recovery" ? "recovery" : "totp";
      const res = await authApi.mfaVerify({
        mfa_token: mfaChallenge.mfa_token,
        method,
        code: mfaCode.trim(),
      });
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      message.error(apiErrorMessage(err, t("login.mfaFailed"), t));
    } finally {
      setLoading(false);
    }
  };

  const handleMfaPasskey = async () => {
    if (!mfaChallenge) return;
    if (!passkeyAvailable) {
      message.warning(t("login.mfaPasskeyUnavailable"));
      return;
    }
    if (passkeyIpHost) {
      message.warning(t("apiErrors.WEBAUTHN_INVALID_DOMAIN"));
      return;
    }
    setLoading(true);
    try {
      const options = await authApi.mfaPasskeyOptions(mfaChallenge.mfa_token);
      const credential = await webauthnGet(options);
      const res = await authApi.mfaVerify({
        mfa_token: mfaChallenge.mfa_token,
        method: "webauthn",
        credential,
      });
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      message.error(
        webauthnErrorMessage(err, t) ??
          apiErrorMessage(err, t("login.mfaFailed"), t),
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    if (!passkeyAvailable) {
      message.warning(t("login.passkeyHttpsRequired"));
      return;
    }
    if (passkeyIpHost) {
      message.warning(t("apiErrors.WEBAUTHN_INVALID_DOMAIN"));
      return;
    }
    // Modal ceremony — abort Conditional UI so only one get() runs.
    conditionalAbortRef.current?.abort();
    setLoading(true);
    try {
      const options = await authApi.passkeyLoginOptions();
      const credential = await webauthnGet(options);
      const res = await authApi.passkeyLoginVerify(credential);
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      if (isWebAuthnAbortError(err)) return;
      message.error(
        webauthnErrorMessage(err, t) ??
          apiErrorMessage(err, t("login.passkeyFailed"), t),
      );
    } finally {
      setLoading(false);
    }
  };
  return {
    t,
    isDark,
    branding,
    searchParams,
    status,
    offline,
    enterpriseMode,
    registration,
    username,
    setUsername,
    password,
    setPassword,
    directory,
    setDirectory,
    remember,
    setRemember,
    loading,
    providers,
    ldap,
    ssoLoadingKind,
    setCaptchaReady,
    captchaResetKey,
    showForgotHelp,
    setShowForgotHelp,
    showCreateLocal,
    localAccountExists,
    localLoading,
    captcha,
    captchaRef,
    enterpriseCaptcha,
    showEnterpriseCaptcha,
    canSubmit,
    mfaChallenge,
    enterpriseMfaTicket,
    mfaMode,
    setMfaMode,
    mfaCode,
    setMfaCode,
    passkeyAvailable,
    passkeyIpHost,
    passwordlessLogin,
    conditionalOk,
    clearMfaStep,
    onSso,
    handleLocalAccount,
    handleLogin,
    handleMfaVerify,
    handleMfaPasskey,
    handlePasskeyLogin,
  };
}
