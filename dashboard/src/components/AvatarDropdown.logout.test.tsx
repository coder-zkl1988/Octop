import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { getAuthToken, setAuthToken, clearAuthToken } from "../api/request";
import { authApi } from "../api/modules/auth";
import LoginPage from "../pages/Login";
import AvatarDropdown from "./AvatarDropdown";

vi.mock("../api/config", () => ({
  getApiUrl: (path: string) => "/api" + path,
}));
vi.mock("../utils/locale", () => ({ applyGuestLocale: async () => {} }));
vi.mock("../hooks/useUserRole", () => ({ useUserRole: () => "user" }));
vi.mock("../context/LayoutModeContext", () => ({
  useLayoutMode: () => ({ layoutMode: "classic", setLayoutMode: vi.fn() }),
}));
vi.mock("../context/ThemeContext", () => ({
  useTheme: () => ({ isDark: false, mode: "light", setPreference: vi.fn() }),
}));
afterEach(() => {
  clearAuthToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("shows the enterprise login form while cloud cleanup is pending and ignores its late renewal", async () => {
  vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
  const view = userEvent.setup();
  let finish!: (response: Response) => void;
  const cleanup = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const logouts: RequestInit[] = [];
  const leaving = vi.spyOn(authApi, "logout");
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url === "/api/auth/logout") {
      logouts.push(options);
      return cleanup;
    }
    const body =
      url === "/api/setup/status"
        ? { setup_required: false, enterprise_mode: true }
        : { provider: "off", providers: [] };
    return new Response(JSON.stringify(body), {
      headers: { "Content-Type": "application/json" },
    });
  });
  setAuthToken("signed-in");
  render(
    <MemoryRouter initialEntries={["/apps/xhs-ops"]}>
      <Routes>
        <Route
          path="/apps/xhs-ops"
          element={
            <AvatarDropdown
              user={{
                id: 1,
                username: "member",
                display_name: "Ada",
                locale: "zh",
                role: "user",
              }}
              placement="sidebar"
              variant="enterprise"
            />
          }
        />
        <Route path="/login" element={<LoginPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await view.click(screen.getByRole("button", { name: /Ada/ }));
  await view.click(
    await screen.findByRole("menuitem", { name: /退出登录|auth.logout/ }),
  );
  expect(await screen.findByPlaceholderText("login.workEmail")).toBeVisible();
  expect(getAuthToken()).toBe("");
  expect(logouts).toHaveLength(1);
  expect(logouts[0]).toMatchObject({
    method: "POST",
    headers: { Authorization: "Bearer signed-in" },
  });
  setAuthToken("another-session", false);
  finish(
    new Response(null, {
      status: 204,
      headers: { "X-Octop-Access-Token": "late-renewal" },
    }),
  );
  await leaving.mock.results[0].value;
  expect(getAuthToken()).toBe("another-session");
});
