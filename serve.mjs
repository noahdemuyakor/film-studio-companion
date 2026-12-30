// Serves the built studio (the out folder) at http://127.0.0.1:5181/
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { readFile, stat } from "node:fs/promises";
import { join, extname, sep, delimiter } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(fileURLToPath(new URL(".", import.meta.url)), "out");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain", ".woff2": "font/woff2" };
const PORT = Number(process.env.APP_PORT || 5181);
const BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 4317);

/** The bridge token saved for this Windows user. */
function savedToken() {
  if (process.env.FSC_BRIDGE_TOKEN) return process.env.FSC_BRIDGE_TOKEN;
  try {
    return execFileSync("reg", ["query", "HKCU\\Environment", "/v", "FSC_BRIDGE_TOKEN"], { encoding: "utf8" }).match(/REG_\w+\s+(\S+)/)?.[1] || "";
  } catch {
    return "";
  }
}
const listening = () =>
  new Promise((ok) => {
    const s = createConnection({ port: BRIDGE_PORT, host: "127.0.0.1" }, () => (s.destroy(), ok(true)));
    s.on("error", () => ok(false));
  });

/** "Connect Claude": starts the bridge when it's off and hands this app its token. */
async function connect(req, res) {
  const answer = (code, body) => (res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }), res.end(JSON.stringify(body)));
  // only this app's own page may ask: another site's request carries its own Origin, and a borrowed name its own Host
  const host = req.headers.host;
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(host) || req.headers.origin !== `http://${host}` || req.headers["x-film-studio"] !== "connect") return answer(403, { error: "Not allowed" });
  const token = savedToken();
  if (!token) return answer(404, { error: "No saved bridge token on this computer. Run Install autostart.cmd once, or start-bridge.ps1." });
  if (!(await listening())) {
    const child = spawn(process.execPath, [join(root, "..", "bridge", "fsc-bridge.mjs")], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, PORT: String(BRIDGE_PORT), FSC_BRIDGE_TOKEN: token, PATH: `${process.env.PATH || ""}${delimiter}${join(homedir(), ".local", "bin")}` },
    });
    child.on("error", () => {});
    child.unref();
    for (let i = 0; i < 40 && !(await listening()); i++) await new Promise((ok) => setTimeout(ok, 250));
    if (!(await listening())) return answer(502, { error: "The bridge didn't start. Run start-bridge.ps1 to see why." });
  }
  answer(200, { token, bridgeUrl: `http://127.0.0.1:${BRIDGE_PORT}` });
}

createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/connect") return connect(req, res).catch((e) => (res.writeHead(500, { "content-type": "application/json" }), res.end(JSON.stringify({ error: String(e.message || e) }))));
  try {
    let file = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (file !== root && !file.startsWith(root + sep)) throw new Error("outside");
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}).listen(PORT, "127.0.0.1");
