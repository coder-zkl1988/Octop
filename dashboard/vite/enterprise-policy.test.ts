import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { observeEnterpriseResponses, projectPolicy } from "./enterprise-policy";

const body = {
  policy: {
    schema: 2,
    permissions: ["update", "terminal"],
    fleet: { update_url: "https://example.test/app", title: "ignore" },
    deviceSettings: { preventSleep: true },
    channels: [{ id: "ignore" }],
  },
  member: { email: "ignore" },
};
describe("desktop's private development proxy", () => {
  it("selects only non-sensitive policy fields and ignores invalid replies", () => {
    const policy = JSON.parse(JSON.stringify(projectPolicy(body)));
    expect(policy).toEqual({
      policy: {
        schema: 2,
        permissions: ["update"],
        fleet: { update_url: "https://example.test/app" },
        deviceSettings: { preventSleep: true },
        upgradeRequired: false,
      },
    });
    expect(projectPolicy({ policy: { schema: 2 } })).toBeUndefined();
  });
  it("observes trusted replies without replaying a stale login after logout", () => {
    const proxy = new EventEmitter();
    const send = vi.fn();
    observeEnterpriseResponses(send)(proxy as never, {});
    function request(
      url: string,
      method = "GET",
      statusCode = 200,
      keep = false,
    ) {
      const req = { method, url };
      const res = Object.assign(new EventEmitter(), {
        headers: {
          "content-type": "application/json",
          "x-octop-keep-desktop-policy": keep ? "1" : undefined,
        },
        complete: true,
        statusCode,
      });
      proxy.emit("proxyReq", { setHeader: vi.fn() }, req);
      proxy.emit("proxyRes", res, req);
      return (payload: unknown) => {
        res.emit("data", Buffer.from(JSON.stringify(payload)));
        res.emit("end");
      };
    }
    const path = "/api/enterprise/snapshot";
    request(path, "GET", 403)(body);
    request("/api/other")(body);
    request(path)({});
    expect(send).not.toHaveBeenCalled();
    request(path)(body);
    expect(send).toHaveBeenCalledWith({
      type: "tabby:device-policy",
      snapshot: projectPolicy(body),
    });
    request("/api/auth/logout", "POST", 204, true)(null);
    expect(send).toHaveBeenCalledTimes(1);
    const late = request(path);
    request("/api/auth/logout", "POST", 204)(null);
    late(body);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.lastCall?.[0].snapshot).toBeNull();
  });
});
