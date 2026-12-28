import { create } from "zustand";
import {
  brandImage,
  fetchBranding,
  type Branding,
} from "../api/modules/branding";
import { getApiUrl } from "../api/config";
import { publicUrl } from "../utils/publicUrl";

export const defaultBranding: Branding = {
  revision: "",
  show_version: true,
  page_title: "",
  mark: false,
  use_mark: false,
  light: false,
  dark: false,
};

export const useBrandingStore = create<{ branding: Branding }>()(() => ({
  branding: defaultBranding,
}));
let original = defaultBranding;
let fleet:
  | { title?: string; logo_url?: string; show_version?: boolean }
  | undefined;
/** Enterprise appearance is an overlay; sign out returns to the local brand. */
export function applyEnterpriseBranding(next: typeof fleet) {
  if (JSON.stringify(fleet) === JSON.stringify(next)) return;
  fleet = next;
  applyBranding(original);
}

export function useBranding() {
  return useBrandingStore((s) => s.branding);
}

export function brandMark(view = useBrandingStore.getState().branding) {
  return (
    view.enterpriseLogo || (view.mark ? brandImage(view, "mark") : undefined)
  );
}

export function wordmark(view: Branding, dark: boolean) {
  if (view.enterpriseLogo) return view.enterpriseLogo;
  const slot = dark ? "dark" : "light";
  if (view[slot]) return brandImage(view, slot);
  if (view.use_mark && view.mark) return brandImage(view, "mark");
  return publicUrl(
    dark ? "logo_horizontal_white.png" : "logo_horizontal_dark.png",
  );
}

export function applyBranding(view: Branding) {
  original = view;
  const logo = fleet?.logo_url;
  const next = {
    ...defaultBranding,
    ...view,
    page_title: fleet?.title || view.page_title,
    show_version: fleet?.show_version ?? view.show_version,
    enterpriseLogo: logo && /^https:\/\//i.test(logo) ? logo : undefined,
  };
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const apple = document.querySelector<HTMLLinkElement>(
    'link[rel="apple-touch-icon"]',
  );
  const manifest = document.querySelector<HTMLLinkElement>(
    'link[rel="manifest"]',
  );
  if (icon) {
    icon.type = view.mark ? "image/png" : "image/svg+xml";
    icon.href = brandMark(next) ?? publicUrl("favico.svg");
  }
  if (apple)
    apple.href = view.mark
      ? brandImage(view, "apple")
      : publicUrl("apple-touch-icon.png");
  if (manifest)
    manifest.href = view.mark
      ? getApiUrl(`/branding/manifest.webmanifest?v=${view.revision}`)
      : publicUrl("manifest.json");
  try {
    localStorage.setItem(
      "octop:branding:" + publicUrl(""),
      JSON.stringify(view),
    );
  } catch {
    /* Private browsing. */
  }
  useBrandingStore.setState({ branding: next });
}

export async function initBranding() {
  try {
    applyBranding(await fetchBranding());
  } catch {
    try {
      const raw = localStorage.getItem("octop:branding:" + publicUrl(""));
      const cached = raw && JSON.parse(raw);
      if (cached && /^(?:[a-f0-9]{20})?$/.test(cached.revision))
        applyBranding(cached);
    } catch {
      /* The built-in artwork is always available. */
    }
  }
}
