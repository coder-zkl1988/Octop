import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { rememberBackendPort, reserveBackendPort } from "./random-port";

test("reuse a profile's healthy phone endpoint and never attach to another listener", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tabby-phone-port-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "port");
  const host = "127.0.0.1";
  const port = await reserveBackendPort(host, path);
  assert.ok(port >= 1024);
  await rememberBackendPort(path, port);
  assert.equal(await reserveBackendPort(host, path), port);
  const busy = createServer();
  t.after(() => busy.close());
  await new Promise<void>((resolve, reject) => {
    busy.on("error", reject);
    busy.listen(port, host, resolve);
  });
  assert.notEqual(await reserveBackendPort(host, path), port);
  for (const malformed of ["0", "-1", "808", "65536", "broken"]) {
    await writeFile(path, malformed);
    assert.ok((await reserveBackendPort(host, path)) >= 1024);
  }
});
