import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";

/** Probe by binding, never by asking an existing service to identify itself. */
function reservePort(host: string, preferred: number): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(preferred, host, () => {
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
      return await reservePort(host, port);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EADDRINUSE" && code !== "EACCES") throw error;
    }
  }
  return reservePort(host, 0);
}

export async function rememberBackendPort(hintPath: string, port: number): Promise<void> {
  await writeFile(hintPath, String(port), { mode: 0o600 });
}
