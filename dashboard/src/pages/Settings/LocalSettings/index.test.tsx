import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { WorkspacePanel } from "./index";

const { migrate, settings, success } = vi.hoisted(() => ({
  migrate: vi.fn(),
  settings: { canUpload: true },
  success: vi.fn(),
}));
vi.mock("../../../enterprise/EnterpriseContext", () => ({
  useEnterprise: () => ({
    snapshot: {
      policy: { schema: 2, syncLocked: true, permissions: [] },
      cloudFiles: {
        state: "on",
        expertChoice: false,
        canUpload: settings.canUpload,
      },
    },
  }),
}));
vi.mock("../../../api/modules/localSettings", () => ({
  localSettingsApi: {
    workspaces: async () => ({
      items: [
        {
          path: "/qa/owned",
          experts: [
            { id: "mine", name: "First", cloud: false },
            { id: "already", name: "Second", cloud: true },
          ],
          size_bytes: 12,
          missing: false,
          truncated: false,
        },
      ],
      can_reveal: false,
    }),
  },
}));
vi.mock("../../../api/modules/cloudFiles", () => ({
  cloudFilesApi: { migrate },
  defaultStorageLocation: () => "local",
  setDefaultStorageLocation: vi.fn(),
}));
vi.mock("@/utils/antdMessage", () => ({
  message: { success, error: vi.fn() },
}));
vi.mock("../Environments", () => ({ default: () => null }));
vi.mock("../AdvancedSettings/UpdateConfig", () => ({ default: () => null }));
vi.mock("../../../components/AccountSecurityDrawer", () => ({
  default: () => null,
}));

beforeEach(() => {
  settings.canUpload = true;
  migrate.mockReset();
  success.mockReset();
  const getStyle = window.getComputedStyle.bind(window);
  const spy = vi
    .spyOn(window, "getComputedStyle")
    .mockImplementation((element) => getStyle(element));
  return () => spy.mockRestore();
});
it("asks before uploading an older workspace and keeps a failed migration available for retry", async () => {
  migrate
    .mockResolvedValueOnce({ location: "local", error: "unconfirmed_upload" })
    .mockResolvedValueOnce({ location: "cloud", files: 1 });
  render(
    <MemoryRouter>
      <WorkspacePanel />
    </MemoryRouter>,
  );
  const button = await screen.findByRole("button", {
    name: "localSettings.storage.migrate",
  });
  expect(migrate).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(migrate).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "localSettings.storage.confirm",
    }),
  );
  expect(
    await screen.findByText("localSettings.storage.incomplete"),
  ).toBeVisible();
  expect(migrate).toHaveBeenCalledWith("mine");
  expect(success).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "localSettings.storage.confirm",
    }),
  );
  await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
  expect(migrate).toHaveBeenCalledTimes(2);
  expect(
    screen.queryByRole("button", { name: "localSettings.storage.migrate" }),
  ).not.toBeInTheDocument();
});
it("explains unavailable storage instead of enabling migration", async () => {
  settings.canUpload = false;
  render(
    <MemoryRouter>
      <WorkspacePanel />
    </MemoryRouter>,
  );
  expect(await screen.findByText("First")).toBeInTheDocument();
  expect(screen.getByText("localSettings.storage.unavailable")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "localSettings.storage.migrate" }),
  ).not.toBeInTheDocument();
  expect(migrate).not.toHaveBeenCalled();
});
