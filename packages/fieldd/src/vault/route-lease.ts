import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer, type Socket } from "node:net";
import type { ServeSpec } from "../mesh-client";

const magic = Buffer.from("VFL1");
const frameSize = 68;

/** A loopback challenge for each protected native route. The table contains
 * a public key and an opaque grant, never the signing key. Reusing the old
 * daemon port cannot authorize an old listener. No URL or user data crosses
 * this channel. Reject unknown grants before doing disk or signing work. */
export async function routeAuthority(check: () => void, authorized: (lease: string) => boolean) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const verification = publicKey
    .export({ format: "der", type: "spki" })
    .subarray(-32)
    .toString("hex");
  const clients = new Set<Socket>();
  let stopped = false;
  let prefix = "";
  const server = createServer((client) => {
    if (stopped || !prefix) {
      client.destroy();
      return;
    }
    clients.add(client);
    client.on("close", () => clients.delete(client));
    client.on("error", () => client.destroy());
    const deadline = setTimeout(() => client.destroy(), 1500);
    deadline.unref();
    client.once("close", () => clearTimeout(deadline));
    const frame = Buffer.alloc(frameSize);
    let offset = 0;
    client.on("data", (chunk: Buffer) => {
      if (stopped || offset + chunk.length > frameSize) {
        client.destroy();
        return;
      }
      offset += chunk.copy(frame, offset);
      if (offset !== frameSize) return;
      client.pause();
      try {
        const lease = prefix + frame.subarray(4, 36).toString("hex");
        if (!magic.equals(frame.subarray(0, 4)) || !authorized(lease)) {
          client.destroy();
          return;
        }
        check();
        client.end(sign(null, frame, privateKey));
      } catch {
        client.destroy();
      }
    });
  });
  server.maxConnections = 128;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  function close() {
    if (stopped) return;
    stopped = true;
    for (const client of clients) client.destroy();
    server.close();
  }
  server.on("error", close);
  server.unref();
  const address = server.address();
  if (!address || typeof address === "string" || address.port < 1024) {
    close();
    throw new Error("Cannot bind vault route authority");
  }
  prefix = "v1." + address.port + "." + verification + ".";
  return {
    issue(spec: ServeSpec): ServeSpec {
      if (stopped) throw new Error("Vault routes suspended");
      check();
      return { ...spec, vaultLease: prefix + randomBytes(32).toString("hex") };
    },
    close,
  };
}
