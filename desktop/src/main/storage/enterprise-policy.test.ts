import { test } from "node:test";
import assert from "node:assert/strict";
import {
  policyReceiver,
  readShellPolicy,
  unlockedChanges,
} from "./enterprise-policy";

test("only enterprise snapshots may impose settings or a release feed", () => {
  const input = {
    deviceSettings: {
      preventSleep: false,
      launchAtLogin: true,
      closeBehavior: "tray",
      theme: "desk",
    },
    fleet: { stable_only: true, update_url: "https://example.org/tabby.json" },
  };
  assert.deepEqual(readShellPolicy({ policy: input }), { locked: {} });
  const policy = readShellPolicy({
    policy: { ...input, schema: 2, permissions: ["update"] },
  });
  assert.equal(policy.updateUrl, input.fleet.update_url);
  assert.equal(policy.locked.preventSleep, false);
  assert.equal(policy.theme, "desk");
  assert.deepEqual(
    unlockedChanges(
      { preventSleep: true, stableOnly: false, themeBackground: "dark" },
      policy,
    ),
    { themeBackground: "dark" },
  );
});
test("a missing or malformed feed never falls back to an upstream release", () => {
  for (const url of [
    "",
    "file:///tmp/app",
    "http://example.org",
    "https://user@example.org/",
    "invalid",
  ]) {
    const policy = readShellPolicy({
      policy: {
        schema: 2,
        fleet: { update_url: url },
        deviceSettings: { theme: "../broken" },
      },
    });
    assert.equal(policy.updateUrl, undefined);
    assert.equal(policy.theme, undefined);
    assert.equal(policy.prohibitUpdates, true);
  }
});

test("only ordered policy responses and logout change shell settings", () => {
  const changes: unknown[] = [];
  const begin = policyReceiver((p) => changes.push(p));
  const slow = begin();
  const reply = begin();
  reply({
    policy: {
      schema: 2,
      deviceSettings: { preventSleep: true },
      permissions: ["update"],
      fleet: { update_url: "https://example.test/manifest" },
    },
  });
  assert.deepEqual(changes, [
    {
      locked: { preventSleep: true },
      prohibitUpdates: false,
      updateUrl: "https://example.test/manifest",
    },
  ]);
  begin()({ notPolicy: true });
  assert.equal(changes.length, 1);
  begin()(null);
  slow({ policy: { schema: 2, deviceSettings: { launchAtLogin: true } } });
  assert.deepEqual(changes[1], { locked: {} });
  assert.equal(changes.length, 2);
});
