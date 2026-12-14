import { strict as assert } from "node:assert";
import { once } from "node:events";
import { mkdirSync, realpathSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { app, BrowserWindow, session } from "electron";
import { BrowserCache } from "../src/main/live-surfaces/browser-cache";

app.disableHardwareAcceleration();
app.dock?.hide();
const data = join(__dirname, "desktop");
assert.equal(realpathSync(app.getPath("userData")), realpathSync(data));
app.setPath("sessionData", data);
const content = Buffer.alloc(512 * 1024, 0x63);

async function check() {
  await app.whenReady();
  const server = createServer((req, res) => {
    if (req.url === "/fixture") {
      res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
      res.end("<!doctype html><title>Local cache test</title>");
      return;
    }
    res.writeHead(200, {
      "content-type": "application/octet-stream",
      "content-length": content.length,
      "cache-control": "public, max-age=3600",
    });
    res.end(content);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const local = join(data, "local");
  const excluded = join(data, "other");
  mkdirSync(local);
  mkdirSync(excluded);
  const a = session.fromPath(local, { cache: true });
  const b = session.fromPath(excluded, { cache: true });
  const page = new BrowserWindow({
    show: false,
    webPreferences: { session: a, sandbox: true, nodeIntegration: false, contextIsolation: true },
  });
  try {
    await page.loadURL(url + "/fixture");
    await page.webContents.executeJavaScript('localStorage.setItem("fixture", "saved")');
    for (const s of [a, b]) {
      await s.cookies.set({ url, name: "fixture", value: "present" });
      const response = await s.fetch(url + "/file");
      assert.equal((await response.arrayBuffer()).byteLength, content.length);
      for (let tries = 0; tries < 50 && (await s.getCacheSize()) < content.length; tries++)
        await wait(100);
      assert((await s.getCacheSize()) >= content.length);
    }
    const previous = await b.getCacheSize();
    const owner = new BrowserCache(() => [local]);
    owner.opened(local, a);
    owner.opened(excluded, b);
    const active = () => true;
    const plan = await owner.request(7, { action: "preview" }, active);
    assert(plan.state === "ready");
    assert.equal(plan.profiles, 1);
    const request = { action: "clear" as const, nonce: plan.nonce };
    const result = await owner.request(7, request, active);
    assert(result.state === "finished" && result.cleared === 1);
    assert(result.after !== null && result.after < result.before);
    assert.equal((await owner.request(7, request, active)).state, "stale");
    assert.equal(await b.getCacheSize(), previous);
    for (const s of [a, b])
      assert.equal((await s.cookies.get({ url, name: "fixture" }))[0]?.value, "present");
    await page.loadURL(url + "/fixture");
    assert.equal(
      await page.webContents.executeJavaScript('localStorage.getItem("fixture")'),
      "saved",
    );
    owner.dispose();
    process.stdout.write(
      JSON.stringify({
        before: result.before,
        after: result.after,
        otherCachePreserved: true,
        cookiesPreserved: true,
        localStoragePreserved: true,
      }) + "\n",
    );
  } finally {
    page.destroy();
    server.close();
  }
}
check()
  .then(() => app.exit(0))
  .catch((error) => {
    process.stderr.write((error.stack ?? String(error)) + "\n");
    app.exit(1);
  });
