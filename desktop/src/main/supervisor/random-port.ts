import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

/**
 * Reserve a free loopback port from the OS, then release it for the child.
 *
 * Binding ``127.0.0.1:0`` asks the kernel for an ephemeral port; we close the
 * socket immediately so the Python child can bind it. There is a small TOCTOU
 * window (another process could steal the port), but the supervisor treats a
 * failed bind as a hard error and reports it rather than silently re-picking.
 */
export function reserveRandomPort(host = "127.0.0.1"): Promise<number> {
  return bindAndRelease(0, host);
}

/** The leader may exit just before its descendants release their sockets. */
export async function waitForPortRelease(port: number): Promise<boolean> {
  const deadline = performance.now() + 1_000;
  for (;;) {
    try {
      await bindAndRelease(port, "127.0.0.1");
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE" || performance.now() >= deadline) {
        return false;
      }
      await delay(50);
    }
  }
}

function bindAndRelease(requestedPort: number, host: string): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close();
        reject(new Error("could not determine reserved port"));
        return;
      }
      const port = address.port;
      server.close((err) => {
        if (err) reject(err);
        else resolvePromise(port);
      });
    });
  });
}

/**
 * Phones reconnect to the address that was paired. Prefer the last healthy
 * port for this profile, falling back to a fresh OS allocation if unavailable.
 * The supervisor still starts a new child and verifies its health on each boot.
 */
export async function reserveBackendPort(host: string, hintPath: string): Promise<number> {
  const saved = await readFile(hintPath, "utf8").catch(() => "");
  const port = Number(saved.trim());
  if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
    try {
      return await bindAndRelease(port, host);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EADDRINUSE" && code !== "EACCES") throw error;
    }
  }
  return reserveRandomPort(host);
}

export async function rememberBackendPort(hintPath: string, port: number): Promise<void> {
  await writeFile(hintPath, String(port), { mode: 0o600 });
}
