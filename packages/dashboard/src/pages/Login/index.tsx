import { type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Input, Button, Checkbox, Spin } from "antd";
import { Fingerprint, KeyRound, Lock, User } from "lucide-react";
import {
  type MfaMethod,
  type OauthProviderStatus,
} from "../../api/modules/auth";
import { wordmark } from "../../context/branding";
import BootOfflinePanel from "../../components/BootOfflinePanel";
import { isSsoPopup } from "../../utils/ssoPopup";
import feishuIcon from "../../assets/channels/feishu.svg";
import dingtalkIcon from "../../assets/channels/dingtalk.svg";
import wecomIcon from "../../assets/channels/wecom.svg";
import googleIcon from "../../assets/providers/google.svg";
import CaptchaField from "./CaptchaField";
import EnterpriseRegistration from "./EnterpriseRegistration";
import ForgotPasswordModal from "./ForgotPasswordModal";
import styles from "./index.module.less";
import { useLoginPage, type MfaStepMode } from "./useLoginPage";

function providerLabel(
  provider: OauthProviderStatus,
  t: (key: string, opts?: Record<string, string>) => string,
): string {
  const name = provider.display_name.trim();
  if (name) return name;
  return t(`login.providerKind.${provider.kind}`, {
    defaultValue: provider.kind,
  });
}

function providerIcon(provider: OauthProviderStatus): ReactNode {
  if (provider.kind === "feishu") {
    return (
      <img src={feishuIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  if (provider.kind === "dingtalk") {
    return (
      <img src={dingtalkIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  if (provider.kind === "wecom") {
    return (
      <img src={wecomIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  const name = provider.display_name.trim().toLowerCase();
  if (
    provider.kind === "oidc" &&
    (name === "google" || name.includes("google"))
  ) {
    return (
      <img src={googleIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  return <KeyRound size={18} />;
}

function mfaHintKey(methods: MfaMethod[], mode: MfaStepMode): string {
  if (mode === "passkey") return "login.mfaHintPasskey";
  if (mode === "recovery") return "login.mfaHintRecovery";
  if (methods.includes("webauthn") || methods.includes("recovery")) {
    return "login.mfaHint";
  }
  return "login.mfaHintTotp";
}

export default function LoginPage() {
  const {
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
  } = useLoginPage();
  if (offline) return <BootOfflinePanel />;
  if (!status || (!enterpriseMode && status.setup_required)) {
    return (
      <div className={styles.shell}>
        <Spin />
      </div>
    );
  }

  if (!enterpriseMode && isSsoPopup() && searchParams.get("oidc_error")) {
    return null;
  }

  const cardStyle = {
    width: "100%",
    maxWidth: 360,
    padding: "48px 32px 40px",
    background: "var(--fn-bg-elevated)",
    borderRadius: 16,
    boxShadow: "0 8px 32px rgba(0,0,0,0.08)",
    border: "1px solid var(--fn-border-primary)",
    display: "flex",
    flexDirection: "column" as const,
    alignItems: "center",
    gap: 20,
    margin: "0 16px",
  };

  const logo = (
    <img
      src={wordmark(branding, isDark)}
      alt={branding.page_title || "Tabby"}
      style={{
        height: 48,
        width: "auto",
        maxWidth: 260,
        objectFit: "contain",
        display: "block",
      }}
    />
  );

  if (registration) {
    return <EnterpriseRegistration logo={logo} onRegistered={setUsername} />;
  }

  if (mfaChallenge || enterpriseMfaTicket) {
    const enterpriseMfa = Boolean(enterpriseMfaTicket);
    const methods = mfaChallenge?.methods ?? [];
    const showTotp = methods.includes("totp");
    const showRecovery = methods.includes("recovery");
    const showPasskey = !enterpriseMfa && methods.includes("webauthn");
    const showCodeField =
      enterpriseMfa ||
      (mfaMode === "totp" && showTotp) ||
      (mfaMode === "recovery" && showRecovery);
    const codeLabel =
      mfaMode === "recovery" ? t("login.mfaRecovery") : t("login.mfaTotp");
    const codePlaceholder =
      mfaMode === "recovery"
        ? t("login.mfaRecoveryPlaceholder")
        : t("login.mfaTotpPlaceholder");

    return (
      <div
        style={{
          minHeight: "100dvh",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding:
            "max(24px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(24px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px))",
          background: "var(--fn-bg-layout)",
          transition: "background var(--fn-transition)",
        }}
      >
        <div style={cardStyle}>
          {logo}
          <h2
            style={{
              fontSize: 20,
              fontWeight: 600,
              color: "var(--fn-text-primary)",
              margin: 0,
              textAlign: "center",
            }}
          >
            {t("login.mfaTitle")}
          </h2>
          {mfaChallenge?.user_hint ? (
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: "var(--fn-text-tertiary)",
                textAlign: "center",
              }}
            >
              {mfaChallenge.user_hint}
            </p>
          ) : null}
          <p
            style={{
              margin: 0,
              fontSize: 13,
              lineHeight: 1.5,
              color: "var(--fn-text-tertiary)",
              textAlign: "center",
            }}
          >
            {t(mfaHintKey(methods, mfaMode))}
          </p>

          {showCodeField ? (
            <>
              <Input
                prefix={
                  <Lock
                    size={16}
                    style={{ color: "var(--fn-text-quaternary)" }}
                  />
                }
                placeholder={codePlaceholder}
                aria-label={codeLabel}
                size="large"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                onPressEnter={() => void handleMfaVerify()}
                autoFocus
                autoComplete="one-time-code"
                style={{ borderRadius: 10 }}
              />
              <Button
                type="primary"
                size="large"
                block
                loading={loading}
                onClick={() => void handleMfaVerify()}
                disabled={!mfaCode.trim()}
                style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
              >
                {t("login.mfaVerify")}
              </Button>
            </>
          ) : null}

          {mfaMode === "passkey" && showPasskey ? (
            <Button
              type="primary"
              size="large"
              block
              icon={<Fingerprint size={18} />}
              loading={loading}
              onClick={() => void handleMfaPasskey()}
              style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
            >
              {t("login.mfaUsePasskey")}
            </Button>
          ) : null}

          <div
            style={{
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {showTotp && mfaMode !== "totp" ? (
              <Button type="link" onClick={() => setMfaMode("totp")}>
                {t("login.mfaUseTotp")}
              </Button>
            ) : null}
            {showRecovery && mfaMode !== "recovery" ? (
              <Button type="link" onClick={() => setMfaMode("recovery")}>
                {t("login.mfaUseRecovery")}
              </Button>
            ) : null}
            {showPasskey && mfaMode !== "passkey" ? (
              <Button
                type="link"
                icon={<Fingerprint size={16} />}
                onClick={() => setMfaMode("passkey")}
              >
                {t("login.mfaUsePasskey")}
              </Button>
            ) : null}
            {showPasskey && !passkeyAvailable ? (
              <p
                style={{
                  margin: 0,
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: "var(--fn-text-tertiary)",
                  textAlign: "center",
                }}
              >
                {t("login.mfaPasskeyUnavailable")}
              </p>
            ) : null}
            <Button type="link" onClick={clearMfaStep}>
              {t("login.mfaBack")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100dvh",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding:
          "max(24px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(24px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px))",
        background: "var(--fn-bg-layout)",
        transition: "background var(--fn-transition)",
      }}
    >
      <div style={cardStyle}>
        {logo}

        <h2
          style={{
            fontSize: 20,
            fontWeight: 600,
            color: "var(--fn-text-primary)",
            margin: 0,
            textAlign: "center",
          }}
        >
          {t(enterpriseMode ? "login.enterpriseTitle" : "login.title")}
        </h2>

        <Input
          prefix={
            <User size={16} style={{ color: "var(--fn-text-quaternary)" }} />
          }
          placeholder={t(enterpriseMode ? "login.workEmail" : "login.username")}
          inputMode={enterpriseMode ? "email" : undefined}
          size="large"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete={passwordlessLogin ? "username webauthn" : "username"}
          name="username"
          autoFocus
          style={{ borderRadius: 10 }}
        />

        <Input.Password
          prefix={
            <Lock size={16} style={{ color: "var(--fn-text-quaternary)" }} />
          }
          placeholder={t("login.password")}
          size="large"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onPressEnter={handleLogin}
          autoComplete="current-password"
          name="password"
          style={{ borderRadius: 10 }}
        />

        {enterpriseMode && (
          <label
            style={{
              display: "flex",
              gap: 8,
              alignItems: "center",
              fontSize: 13,
            }}
          >
            <input
              type="checkbox"
              checked={directory}
              onChange={(e) => {
                setDirectory(e.target.checked);
                setPassword("");
              }}
            />
            {t("login.enterpriseLdap", "使用企业 LDAP 目录密码")}
          </label>
        )}
        {ldap?.enabled && (
          <p
            style={{
              margin: 0,
              marginTop: -8,
              width: "100%",
              fontSize: 12,
              lineHeight: 1.5,
              color: "var(--fn-text-tertiary)",
              textAlign: "center",
            }}
          >
            {t("login.ldapHint", {
              name: ldap.display_name.trim() || t("adminSso.ldap.kind"),
            })}
          </p>
        )}

        {(!enterpriseMode || showEnterpriseCaptcha) && (
          <CaptchaField
            ref={captchaRef}
            config={
              enterpriseMode && enterpriseCaptcha ? enterpriseCaptcha : captcha
            }
            resetKey={captchaResetKey}
            slideHint={t("login.slideHint")}
            slideVerifiedLabel={t("login.slideVerified")}
            unsupportedLabel={t("login.unsupportedCaptcha")}
            onReadyChange={setCaptchaReady}
          />
        )}

        <div
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Checkbox
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            style={{
              margin: 0,
              fontSize: 13,
              color: "var(--fn-text-tertiary)",
            }}
          >
            {t("login.remember")}
          </Checkbox>
          <button
            type="button"
            data-testid="login-forgot-password-toggle"
            onClick={() => setShowForgotHelp(true)}
            style={{
              margin: 0,
              padding: 0,
              border: "none",
              background: "none",
              cursor: "pointer",
              fontSize: 13,
              lineHeight: 1.5,
              color: "var(--fn-text-tertiary)",
              flexShrink: 0,
            }}
          >
            {t("login.forgotPassword", "Forgot password?")}
          </button>
        </div>
        <ForgotPasswordModal
          open={showForgotHelp}
          onClose={() => setShowForgotHelp(false)}
        />

        <Button
          type="primary"
          size="large"
          block
          loading={loading}
          onClick={handleLogin}
          disabled={!canSubmit}
          style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
        >
          {t("login.submit")}
        </Button>

        {enterpriseMode && (
          <Link to="/login?register=1" onClick={() => setPassword("")}>
            {t("login.enterpriseRegister.title")}
          </Link>
        )}

        {passwordlessLogin ? (
          passkeyAvailable && !passkeyIpHost ? (
            conditionalOk ? (
              <Button
                type="link"
                block
                icon={<Fingerprint size={16} />}
                loading={loading}
                onClick={() => void handlePasskeyLogin()}
                style={{ height: 36, fontWeight: 500 }}
              >
                {t("login.passkeySignIn")}
              </Button>
            ) : (
              <Button
                size="large"
                block
                icon={<Fingerprint size={18} />}
                loading={loading}
                onClick={() => void handlePasskeyLogin()}
                style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
              >
                {t("login.passkeySignIn")}
              </Button>
            )
          ) : (
            <p
              style={{
                margin: 0,
                marginTop: -8,
                width: "100%",
                fontSize: 12,
                lineHeight: 1.5,
                color: "var(--fn-text-tertiary)",
                textAlign: "center",
              }}
            >
              {passkeyIpHost
                ? t("apiErrors.WEBAUTHN_INVALID_DOMAIN")
                : t("login.passkeyHttpsRequired")}
            </p>
          )
        ) : null}

        {(showCreateLocal || providers.length > 0) && (
          <div
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 12,
              color: "var(--fn-text-tertiary)",
              fontSize: 13,
            }}
          >
            <span
              style={{
                flex: 1,
                height: 1,
                background: "var(--fn-border-primary)",
              }}
            />
            {t("login.or")}
            <span
              style={{
                flex: 1,
                height: 1,
                background: "var(--fn-border-primary)",
              }}
            />
          </div>
        )}

        {showCreateLocal && (
          <Button
            size="large"
            block
            data-testid="login-create-local"
            loading={localLoading}
            onClick={() => void handleLocalAccount()}
            style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
          >
            {t(
              localAccountExists
                ? "login.signInLocalAccount"
                : "login.createLocalAccount",
            )}
          </Button>
        )}

        {providers.length > 0 && (
          <>
            {providers.map((provider) => (
              <Button
                key={provider.kind}
                size="large"
                block
                icon={providerIcon(provider)}
                loading={ssoLoadingKind === provider.kind}
                onClick={() => void onSso(provider.kind)}
                style={{ borderRadius: 10, height: 44, fontWeight: 500 }}
              >
                {t("login.oidcWith", { name: providerLabel(provider, t) })}
              </Button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
