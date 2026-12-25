import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "antd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ConnectorCatalogEntry,
  ConnectorInstance,
} from "../../../api/modules/connectors";
import { connectorsApi } from "../../../api/modules/connectors";
import { ConnectorCard } from "./ConnectorCard";
import { ConnectorInstanceCard } from "./ConnectorInstanceCard";
import { connectionState } from "./ConnectorLink";

const entry: ConnectorCatalogEntry = {
  kind: "notion",
  name: "Notion",
  description: "页面与数据库",
  auth_kind: "oauth",
  doc_url: "",
  icon: "notion",
  color: "#000",
  phase: "available",
  mcp_mode: "gateway",
  category: "knowledge",
};
const own: ConnectorInstance = {
  instance_id: "i-01",
  kind: entry.kind,
  display_name: "个人",
  owner_user_id: 1,
  can_manage: true,
  has_credentials: true,
  status: "active",
  mcp_server_name: "notes",
  shared: false,
  created_at: 0,
  updated_at: 0,
};
const shared: ConnectorInstance = {
  ...own,
  instance_id: "i-02",
  display_name: "团队",
  shared: true,
  can_manage: false,
  owner_user_id: 2,
};
beforeEach(() => {
  vi.stubEnv("VITE_ENTERPRISE_MODE", "1");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("enterprise connector cards", () => {
  it.each([true, false])(
    "adds CalDAV accounts only from the template (configured %s)",
    (configured) => {
      const configure = vi.fn();
      const calendar = {
        ...entry,
        kind: "caldav",
        name: "CalDAV",
        icon: "caldav",
      };
      render(
        <ConnectorCard
          entry={calendar}
          instances={configured ? [{ ...own, kind: "caldav" }] : []}
          onConfigure={configure}
        />,
      );
      fireEvent.click(screen.getByText("CalDAV"));
      expect(configure).not.toHaveBeenCalled();
      expect(screen.queryByText("connectors.card.manage")).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: "connectors.card.add" }),
      );
      expect(configure).toHaveBeenCalledExactlyOnceWith(calendar, null);
    },
  );
  it("opens the private instance, keeps shared connections out of the management menu and adds separately", async () => {
    const configure = vi.fn();
    const second = { ...own, instance_id: "i-03", display_name: "工作" };
    const { container } = render(
      <ConnectorCard
        entry={entry}
        instances={[shared, own, second]}
        onConfigure={configure}
      />,
    );
    expect(container.querySelector('[data-connected="true"]')).not.toBeNull();
    expect(
      container.querySelector('img[src*="general-assistant.webp"]'),
    ).not.toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: entry.name }), {
      key: "Enter",
    });
    expect(configure).toHaveBeenCalledTimes(1);
    expect(configure).toHaveBeenCalledWith(entry, own);
    fireEvent.click(screen.getByText("connectors.card.manage"));
    fireEvent.click(await screen.findByText("工作"));
    expect(screen.queryByText("团队")).toBeNull();
    expect(configure).toHaveBeenLastCalledWith(entry, second);
    fireEvent.click(screen.getByText("connectors.card.add"));
    expect(configure).toHaveBeenLastCalledWith(entry, null);
    expect(configure).toHaveBeenCalledTimes(3);
  });
  it("allows owned setup without exposing edit for a shared-only connection", () => {
    const configure = vi.fn();
    render(
      <ConnectorCard
        entry={entry}
        instances={[shared]}
        onConfigure={configure}
      />,
    );
    expect(screen.queryByText("connectors.card.manage")).toBeNull();
    fireEvent.click(screen.getByText("connectors.card.add"));
    expect(configure).toHaveBeenCalledWith(entry, null);
  });
  it("keeps unavailable services inert and changes the cable after connecting", () => {
    const configure = vi.fn();
    const view = render(
      <ConnectorCard
        entry={{ ...entry, phase: "coming_soon" }}
        onConfigure={configure}
      />,
    );
    fireEvent.click(screen.getByText(entry.name));
    expect(configure).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
    view.rerender(
      <ConnectorCard entry={entry} instances={[]} onConfigure={configure} />,
    );
    expect(
      view.container.querySelector('[data-connected="false"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByText("connectors.card.connect"));
    expect(configure).toHaveBeenCalledWith(entry, null);
    view.rerender(
      <ConnectorCard entry={entry} instances={[own]} onConfigure={configure} />,
    );
    expect(
      view.container.querySelector('[data-connected="true"]'),
    ).not.toBeNull();
  });
  it.each([
    [{ status: "disabled" }, "disabled"],
    [{ auth_status: "expired" }, "authorization"],
    [{ auth_status: "required" }, "authorization"],
    [{ has_credentials: false }, "credentials"],
    [{ usable: false }, "unavailable"],
    [{ status: "error" }, "unavailable"],
  ] as const)(
    "does not mark unusable instances connected (%j)",
    (patch, state) => {
      expect(connectionState({ ...own, ...patch })).toBe(state);
    },
  );
  it("does not open the editor when toggling status, and hides controls for read-only instances", async () => {
    const edit = vi.fn(),
      refresh = vi.fn();
    const patch = vi
      .spyOn(connectorsApi, "patchInstance")
      .mockResolvedValue(own);
    const card = (instance: ConnectorInstance) => (
      <App>
        <ConnectorInstanceCard
          instance={instance}
          catalogEntry={entry}
          onEdit={edit}
          onChanged={refresh}
        />
      </App>
    );
    const view = render(card(own));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith(own.instance_id, { status: "disabled" });
    expect(edit).not.toHaveBeenCalled();
    view.rerender(card(shared));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText("connectors.card.manage")).toBeNull();
    fireEvent.click(screen.getByText(shared.display_name));
    expect(edit).not.toHaveBeenCalled();
  });
});
