import { ConfigProvider, Empty } from "antd";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  applyDayjsLocale,
  cachedAntdLocale,
  loadAntdLocale,
} from "./antdLocale";
import {
  DesktopChromeProvider,
  useDesktopChrome,
} from "./hooks/useDesktopChrome";
import { useNativeWindowChrome } from "./hooks/useNativeWindowChrome";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { routerBasename } from "./utils/publicUrl";
import { useTranslation } from "react-i18next";
import DeviceRevokedPage from "./pages/Enterprise/DeviceRevoked";
import { EnterpriseProvider } from "./enterprise/EnterpriseContext";
import { EnterpriseSettingsModalProvider } from "./enterprise/SettingsModalContext";
import RevokedGate, { DEVICE_REVOKED_PATH } from "./enterprise/RevokedGate";
import EnterpriseStateGate from "./enterprise/EnterpriseStateGate";
import AuthGuard from "./components/AuthGuard";
import SelfHostedAuthRoutes from "./components/SelfHostedAuthRoutes";
import BrandLoading from "./components/BrandLoading";
import PwaUpdatePrompt from "./components/PwaUpdatePrompt";
import DesktopWindowDragBand from "./components/DesktopWindowDragBand";
import WindowsAppMenu from "./components/WindowsAppMenu";
import OctopSpinner from "./components/OctopSpinner";
import { AntdAppProvider } from "./components/AntdAppProvider";
import { popupLayer } from "./utils/overlayLayers";
import GlobalErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import { useBranding } from "./context/branding";
import { AgentProvider } from "./context/AgentContext";
import { LayoutModeProvider } from "./context/LayoutModeContext";
import { VoiceOutputProvider } from "./context/VoiceOutputContext";
import { useIsMobile } from "./hooks/useIsMobile";
import { useUnauthorizedRedirect } from "./hooks/useUnauthorizedRedirect";
import { ispaceAntdTheme } from "./styles/ispaceTheme";
import { isEnterpriseDesktopShell } from "./utils/enterpriseShell";
import { installAutoHideScrollbars } from "./utils/autoHideScrollbars";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "@fontsource/caveat/400.css";
import "./styles/theme-vars.css";
import "@octop/ui/styles.css";
import "./styles/components.css";
import "./styles/layout.css";
import "./styles/pages.css";
import { UiAppProvider } from "./components/UiAppProvider";
import { LIVE_CONTROL_PATH } from "./utils/liveControl";
import "./styles/form-override.css";
import "./styles/spin-override.css";
import "./styles/ispace-tokens.css";
import "./styles/ispace-skin.css";
import "./styles/tabby-enterprise-shell.css";

const LiveControlPage = lazy(
  () => import("./components/LiveControl/LiveControlPage"),
);
const MainLayout = lazy(() => import("./layouts/MainLayout"));
const LoginPage = lazy(() => import("./pages/Login"));
const OidcComplete = lazy(() => import("./pages/Login/OidcComplete"));
const SetupPage = lazy(() => import("./pages/Setup"));
const InvitePage = lazy(() => import("./pages/Invite"));
const SharePage = lazy(() => import("./pages/Share"));

const EMPTY_CONFIG = { image: Empty.PRESENTED_IMAGE_SIMPLE };

function ThemedApp() {
  const { isDark } = useTheme();
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const desktopChrome = useDesktopChrome();
  const enterpriseShell = isEnterpriseDesktopShell();
  // Native window buttons follow the app theme. Linux draws square ones.
  useNativeWindowChrome();
  // Make antd built-ins (Popconfirm OK/Cancel, Modal default footer, Empty,
  // Pagination, DatePicker, Table… ) follow the current UI language.
  // DatePicker month/weekday labels come from dayjs — keep it in sync too.
  const isZh = i18n.language?.toLowerCase().startsWith("zh") ?? false;
  const [antdLocale, setAntdLocale] = useState(() => cachedAntdLocale(isZh));

  useUnauthorizedRedirect();
  const bare = useLocation().pathname === LIVE_CONTROL_PATH;

  useEffect(() => {
    let cancelled = false;
    void loadAntdLocale(isZh).then((locale) => {
      if (cancelled) return;
      applyDayjsLocale(isZh);
      setAntdLocale(locale);
    });
    return () => {
      cancelled = true;
    };
  }, [isZh]);

  const pageTitle = useBranding().page_title || t("app.pageTitle");
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  useEffect(() => {
    if (enterpriseShell) {
      document.documentElement.dataset.enterpriseShell = "tabby";
    } else {
      delete document.documentElement.dataset.enterpriseShell;
    }
    return () => {
      delete document.documentElement.dataset.enterpriseShell;
    };
  }, [enterpriseShell]);

  useEffect(() => {
    if (enterpriseShell) return installAutoHideScrollbars();
  }, [enterpriseShell]);

  // A new theme object re-renders every antd consumer; rebuild only on change.
  const themeConfig = useMemo(
    () => ispaceAntdTheme(isDark, isMobile, enterpriseShell),
    [isDark, isMobile, enterpriseShell],
  );

  return (
    <ConfigProvider
      theme={themeConfig}
      prefixCls="octop"
      locale={antdLocale}
      empty={EMPTY_CONFIG}
      button={{ autoInsertSpace: false }}
      getPopupContainer={popupLayer}
      spin={{ indicator: <OctopSpinner /> }}
    >
      <AntdAppProvider>
        <UiAppProvider>
          <DesktopChromeProvider value={desktopChrome}>
            {bare ? null : <DesktopWindowDragBand />}
            {bare ? null : <WindowsAppMenu />}
            {bare ? null : <PwaUpdatePrompt />}
            <EnterpriseProvider>
              <Suspense fallback={<BrandLoading viewport />}>
                <Routes>
                  <Route
                    path={LIVE_CONTROL_PATH}
                    element={
                      <AuthGuard>
                        <AgentProvider>
                          <LiveControlPage />
                        </AgentProvider>
                      </AuthGuard>
                    }
                  />
                  <Route path="/login" element={<LoginPage />} />
                  <Route element={<SelfHostedAuthRoutes />}>
                    <Route
                      path="/login/oidc/complete"
                      element={<OidcComplete />}
                    />
                    <Route path="/setup" element={<SetupPage />} />
                    <Route path="/invite" element={<InvitePage />} />
                  </Route>
                  <Route path="/share/:shareId" element={<SharePage />} />
                  <Route
                    path={DEVICE_REVOKED_PATH}
                    element={<DeviceRevokedPage />}
                  />
                  <Route
                    path="/*"
                    element={
                      <RevokedGate>
                        <AuthGuard>
                          <AgentProvider>
                            <LayoutModeProvider>
                              <VoiceOutputProvider>
                                <EnterpriseSettingsModalProvider>
                                  <MainLayout />
                                </EnterpriseSettingsModalProvider>
                              </VoiceOutputProvider>
                            </LayoutModeProvider>
                          </AgentProvider>
                        </AuthGuard>
                      </RevokedGate>
                    }
                  />
                </Routes>
              </Suspense>
              <EnterpriseStateGate />
            </EnterpriseProvider>
          </DesktopChromeProvider>
        </UiAppProvider>
      </AntdAppProvider>
    </ConfigProvider>
  );
}

function App() {
  return (
    // `useTransitions` off: with router transitions on, React keeps the old
    // page mounted while a lazy route chunk downloads and never renders the
    // Suspense fallback, so a nav click looks like it did nothing.
    <BrowserRouter basename={routerBasename()} useTransitions={false}>
      <GlobalErrorBoundary>
        <ThemeProvider>
          <ThemedApp />
        </ThemeProvider>
      </GlobalErrorBoundary>
    </BrowserRouter>
  );
}

export default App;
