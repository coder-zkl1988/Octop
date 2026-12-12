import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { isEnterpriseDesktopShell } from "../utils/enterpriseShell";

export type EnterpriseSettingsSection =
  | "general"
  | "account"
  | "shortcuts"
  | "personalization"
  | "memory"
  | "agents"
  | "models"
  | "channels"
  | "devices"
  | "chat-stream"
  | "data"
  | "security"
  | "about";

interface EnterpriseSettingsModalContextValue {
  open: boolean;
  section: EnterpriseSettingsSection;
  subTab: string | null;
  openSettings: (section?: EnterpriseSettingsSection, subTab?: string) => void;
  setSection: (section: EnterpriseSettingsSection) => void;
  closeSettings: () => void;
}

const EnterpriseSettingsModalContext =
  createContext<EnterpriseSettingsModalContextValue>({
    open: false,
    section: "general",
    subTab: null,
    openSettings: () => {},
    setSection: () => {},
    closeSettings: () => {},
  });

/** Optional sub-tab hint when redirecting legacy settings routes into the modal. */
export function settingsSubTabForLegacyPath(
  pathname: string,
  search = "",
): string | null {
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  if (pathname === "/token-usage") return "usage";
  if (pathname === "/account") return "account";
  if (pathname === "/sync") return "sync";
  if (pathname === "/acp") return "acp";
  if (pathname === "/bridge") return "bridge";
  if (pathname === "/local-settings") {
    if (tab === "passkeys") return "passkeys";
    if (tab === "env-vars") return "env";
    if (tab === "approval") return "approval";
    if (tab === "workspace") return "workspace";
  }
  if (pathname === "/personalization/tools") return "tools";
  if (pathname === "/personalization/plugins") return "plugins";
  if (pathname === "/subagents" || pathname === "/personalization/subagents") {
    return "subagents";
  }
  if (pathname === "/skills") return "skills";
  if (pathname === "/mbti") return "mbti";
  return null;
}

/** Map legacy settings paths onto their unified Settings modal section. */
export function settingsSectionForLegacyPath(
  pathname: string,
  search = "",
): EnterpriseSettingsSection | null {
  const params = new URLSearchParams(search);
  const tab = params.get("tab");

  if (pathname === "/local-settings") {
    if (tab === "approval" || tab === "passkeys" || tab === "env-vars") {
      return "security";
    }
    if (tab === "workspace") return "data";
    return "general";
  }
  if (pathname === "/account" || pathname === "/token-usage") return "account";
  if (pathname === "/sync") return "data";
  if (pathname === "/admin/models") return "models";
  if (pathname === "/bridge") return "devices";
  if (pathname === "/acp") return "agents";
  if (pathname === "/channels" || pathname === "/personalization/channels") {
    return "channels";
  }
  if (
    pathname === "/memory" ||
    pathname === "/personalization/memory" ||
    pathname.startsWith("/personalization/memory/")
  ) {
    return "memory";
  }
  if (
    pathname === "/subagents" ||
    pathname === "/personalization/subagents" ||
    pathname === "/personalization/tools" ||
    pathname === "/personalization/plugins"
  ) {
    return "agents";
  }
  if (
    pathname === "/personalization" ||
    pathname.startsWith("/personalization/") ||
    pathname === "/mbti" ||
    pathname === "/skills"
  ) {
    return "personalization";
  }
  return null;
}

export function EnterpriseSettingsModalProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<EnterpriseSettingsSection>("general");
  const [subTab, setSubTab] = useState<string | null>(null);

  const openSettings = useCallback(
    (nextSection?: EnterpriseSettingsSection, nextSubTab?: string) => {
      if (nextSection) setSection(nextSection);
      setSubTab(nextSubTab ?? null);
      setOpen(true);
    },
    [],
  );

  const closeSettings = useCallback(() => {
    setOpen(false);
  }, []);

  // Global Cmd+, / Ctrl+, shortcut in enterprise desktop shell.
  useEffect(() => {
    if (!isEnterpriseDesktopShell()) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key === ","
      ) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const value = useMemo(
    () => ({ open, section, subTab, openSettings, setSection, closeSettings }),
    [open, section, subTab, openSettings, closeSettings],
  );

  return (
    <EnterpriseSettingsModalContext.Provider value={value}>
      {children}
    </EnterpriseSettingsModalContext.Provider>
  );
}

export function useEnterpriseSettingsModal() {
  return useContext(EnterpriseSettingsModalContext);
}
