import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildElementInspectorScript,
  clampEmbeddedBounds,
  computeCaptureRect,
  isEmbeddedBrowserPermissionAllowed,
  normalizeEmbeddedBrowserUrl,
} from "./embedded-browser-helpers";

describe("normalizeEmbeddedBrowserUrl", () => {
  it("normalizes localhost and bare domains to http/https", () => {
    assert.equal(normalizeEmbeddedBrowserUrl("localhost:5173"), "http://localhost:5173/");
    assert.equal(normalizeEmbeddedBrowserUrl("localhost:5173?tab=1"), "http://localhost:5173/?tab=1");
    assert.equal(normalizeEmbeddedBrowserUrl("localhost:5173#hero"), "http://localhost:5173/#hero");
    assert.equal(normalizeEmbeddedBrowserUrl("localhost?debug=1"), "http://localhost/?debug=1");
    assert.equal(normalizeEmbeddedBrowserUrl("127.0.0.1:3000/app"), "http://127.0.0.1:3000/app");
    assert.equal(normalizeEmbeddedBrowserUrl("127.0.0.1:3000?a=1"), "http://127.0.0.1:3000/?a=1");
    assert.equal(normalizeEmbeddedBrowserUrl("192.168.1.5:8080#s"), "http://192.168.1.5:8080/#s");
    assert.equal(normalizeEmbeddedBrowserUrl("app.example.com:8080/ui"), "https://app.example.com:8080/ui");
    assert.equal(normalizeEmbeddedBrowserUrl("app.example.com:8080?x=1"), "https://app.example.com:8080/?x=1");
    assert.equal(normalizeEmbeddedBrowserUrl("github.com/org/repo"), "https://github.com/org/repo");
    assert.equal(normalizeEmbeddedBrowserUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  });

  it("rejects empty strings and non-http(s) protocols", () => {
    assert.equal(normalizeEmbeddedBrowserUrl("   "), null);
    assert.equal(normalizeEmbeddedBrowserUrl("about:blank"), null);
    assert.equal(normalizeEmbeddedBrowserUrl("chrome-error://chromewebdata/"), null);
    assert.equal(normalizeEmbeddedBrowserUrl("file:///etc/passwd"), null);
    assert.equal(normalizeEmbeddedBrowserUrl("javascript:alert(1)"), null);
    assert.equal(normalizeEmbeddedBrowserUrl("data:text/html,<h1>x</h1>"), null);
    assert.equal(normalizeEmbeddedBrowserUrl("octop://app/chat"), null);
  });
});

describe("clampEmbeddedBounds", () => {
  it("applies zoom scaling and clamps negative coordinates", () => {
    assert.deepEqual(
      clampEmbeddedBounds({ x: -4.2, y: 50.4, width: 400.6, height: 600.2 }, 1.25),
      { x: 0, y: 63, width: 501, height: 750 },
    );
  });
});

describe("computeCaptureRect", () => {
  it("pads around small elements and clamps inside viewport", () => {
    const rect = computeCaptureRect(
      { x: 10, y: 10, width: 60, height: 30 },
      { width: 500, height: 700 },
      24,
    );
    assert.ok(rect);
    assert.equal(rect.x, 0);
    assert.equal(rect.y, 0);
    assert.ok(rect.width >= 100 && rect.width <= 500);
    assert.ok(rect.height >= 70 && rect.height <= 700);
  });

  it("returns null for empty viewports", () => {
    assert.equal(computeCaptureRect({ x: 0, y: 0, width: 50, height: 50 }, { width: 0, height: 400 }), null);
  });
});

describe("buildElementInspectorScript", () => {
  it("produces syntactically valid JavaScript with pointerup and scroll guards", () => {
    const src = buildElementInspectorScript();
    // Parsing via Function validates syntax without executing DOM APIs.
    assert.doesNotThrow(() => new Function(src));
    assert.ok(src.includes("pointerup"));
    assert.ok(src.includes("mouseup"));
    assert.ok(src.includes("getClassString"));
    assert.ok(src.includes("onViewportChange"));
  });
});

describe("isEmbeddedBrowserPermissionAllowed", () => {
  it("allows only harmless page permissions", () => {
    assert.equal(isEmbeddedBrowserPermissionAllowed("fullscreen"), true);
    assert.equal(isEmbeddedBrowserPermissionAllowed("clipboard-sanitized-write"), true);
  });

  it("denies device, location, notification and unknown permissions", () => {
    for (const permission of [
      "media",
      "geolocation",
      "notifications",
      "midi",
      "midiSysex",
      "hid",
      "serial",
      "usb",
      "clipboard-read",
      "openExternal",
      "display-capture",
      "pointerLock",
      "idle-detection",
      "some-future-permission",
    ]) {
      assert.equal(isEmbeddedBrowserPermissionAllowed(permission), false, permission);
    }
  });
});
