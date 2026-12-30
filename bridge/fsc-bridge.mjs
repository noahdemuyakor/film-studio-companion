#!/usr/bin/env node
/**
 * Film Studio Companion — local bridge.
 *
 * The studio is a static web app, so it cannot start programs on your computer by itself.
 * Run this small helper to let it:
 *   - run authenticated creative CLIs you already have installed (pixmax-cli, gcloud, …)
 *   - talk to local stdio MCP servers defined in an "mcpServers" config block
 *   - serve the files those tools download, so they land on your timeline
 *   - run the Claude Power Engine through Claude Code, on your Claude sign-in (POST /claude)
 *
 * Start:   node bridge/fsc-bridge.mjs            (optional: PORT=4317 FSC_BRIDGE_TOKEN=…)
 * Then paste the printed token into Settings → Local bridge.
 *
 * Safety: listens on 127.0.0.1 only, requires the token on every request, only runs commands
 * listed in bridge/allowed.json, and never uses a shell (arguments are passed as an array).
 * No dependencies — plain Node.js 18+.
 */
import http from "node:http";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";
const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4317);
const TOKEN = process.env.FSC_BRIDGE_TOKEN || randomBytes(18).toString("base64url");
const CONFIG_FILE = join(HERE, "allowed.json");
const config = existsSync(CONFIG_FILE) ? JSON.parse(readFileSync(CONFIG_FILE, "utf8")) : { commands: [], outputDir: "./bridge-output" };
const OUT = resolve(HERE, config.outputDir || "./bridge-output");
mkdirSync(OUT, { recursive: true });
const allowed = new Set(config.commands || []);

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, x-bridge-token",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-private-network": "true",
};

function send(res, code, body, type = "application/json") {
  res.writeHead(code, { "content-type": type, ...cors });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((ok, fail) => {
    let s = "";
    req.on("data", (d) => {
      s += d;
      if (s.length > 40e6) fail(new Error("body too large"));
    });
    req.on("end", () => {
      try {
        ok(s ? JSON.parse(s) : {});
      } catch (e) {
        fail(e);
      }
    });
  });
}

function listFiles(dir) {
  try {
    return readdirSync(dir).map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }));
  } catch {
    return [];
  }
}

/* ----------------------------- CLI runner ----------------------------- */
function runCli(req, res, body) {
  const { command, args = [], cwdName = "default" } = body;
  if (!allowed.has(command)) return send(res, 403, { error: `"${command}" is not in bridge/allowed.json` });
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) return send(res, 400, { error: "args must be an array of strings" });
  const cwd = join(OUT, basename(String(cwdName)));
  mkdirSync(cwd, { recursive: true });
  const before = new Set(listFiles(cwd).map((x) => x.f));
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", ...cors });
  const emit = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  const child = spawn(command, args, { cwd, shell: false, env: process.env });
  child.stdout.on("data", (d) => emit({ type: "stdout", text: String(d) }));
  child.stderr.on("data", (d) => emit({ type: "stderr", text: String(d) }));
  child.on("error", (e) => {
    emit({ type: "stderr", text: String(e.message) });
    emit({ type: "exit", code: -1, files: [] });
    res.end();
  });
  child.on("close", (code) => {
    const files = listFiles(cwd)
      .filter((x) => !before.has(x.f))
      .sort((a, b) => b.t - a.t)
      .map((x) => `${basename(cwd)}/${x.f}`);
    emit({ type: "exit", code, files });
    res.end();
  });
  req.on("close", () => child.exitCode === null && child.kill());
}

/* ------------------- Claude Power Engine via Claude Code ------------------- */
// Runs `claude -p` so the studio uses your Claude Code sign-in (Pro/Max plan) instead of an API key.
// Override the program with FSC_CLAUDE_BIN. Tools, MCP servers, skills and settings files are all off:
// the call is plain text in, text out.
const HOME = process.env.USERPROFILE || process.env.HOME || "";
const CLAUDE_BIN =
  process.env.FSC_CLAUDE_BIN ||
  [join(HOME, ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude")].find((p) => existsSync(p)) ||
  "claude";
const CLAUDE_CWD = join(OUT, "claude-engine");
mkdirSync(CLAUDE_CWD, { recursive: true });

/* Claude sign-in: status and login are Claude Code's own commands, with fixed arguments. Login opens in its own window
   and in the browser, so passwords and codes go to Claude only; the bridge and the page never see them. */
// Subscription only: without these, Claude Code can't fall back to an API key or another provider that bills per use.
const CLAUDE_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE_CODE_USE_)/i.test(k)));
let authCache = { at: 0, value: null };
let loginOpenedAt = 0;
function claudeStatus(fresh) {
  if (!fresh && authCache.value && Date.now() - authCache.at < 15000) return Promise.resolve(authCache.value);
  return new Promise((ok) => {
    const child = spawn(CLAUDE_BIN, ["auth", "status"], { cwd: CLAUDE_CWD, shell: false, env: CLAUDE_ENV, windowsHide: true });
    let out = "";
    const timer = setTimeout(() => child.kill(), 20000);
    const done = (value) => {
      clearTimeout(timer);
      authCache = { at: Date.now(), value };
      ok(value);
    };
    child.stdout.on("data", (d) => (out += d));
    child.on("error", () => done({ installed: false, loggedIn: false }));
    child.on("close", () => {
      try {
        const j = JSON.parse(out);
        done({ installed: true, loggedIn: !!j.loggedIn && /^(claude\.ai|oauth)/i.test(j.authMethod || ""), plan: j.subscriptionType || "", expiresAt: j.loginExpiresAt || null });
      } catch {
        done({ installed: true, loggedIn: false, error: "Claude Code didn't report its sign-in state" });
      }
    });
  });
}
function claudeLogin(res) {
  if (Date.now() - loginOpenedAt < 15000) return send(res, 200, { opened: true, already: true });
  const args = ["auth", "login", "--claudeai"];
  const win = process.platform === "win32";
  const child = win
    ? spawn("cmd.exe", ["/d", "/c", "start", "Claude sign-in", CLAUDE_BIN, ...args], { cwd: CLAUDE_CWD, shell: false, env: CLAUDE_ENV })
    : spawn(CLAUDE_BIN, args, { cwd: CLAUDE_CWD, shell: false, env: CLAUDE_ENV, detached: true, stdio: "ignore" });
  child.on("error", (e) => !res.headersSent && send(res, 500, { error: `Couldn't open Claude's sign-in: ${e.message}` }));
  child.on("spawn", () => {
    loginOpenedAt = Date.now();
    authCache = { at: 0, value: null };
    if (!win) child.unref();
    if (!res.headersSent) send(res, 200, { opened: true });
  });
}

async function runClaude(res, body) {
  if (!(await claudeStatus()).loggedIn) return send(res, 401, { error: "You're signed out of your Claude subscription. Sign in with the Claude button at the top of the page." });
  const { system = "", user = "", model = "" } = body;
  if (typeof system !== "string" || typeof user !== "string") return send(res, 400, { error: "system and user must be strings" });
  if (model && !/^[a-z0-9][a-z0-9.\-]{1,60}$/i.test(model)) return send(res, 400, { error: "bad model name" });
  const args = ["-p", "--output-format", "json", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands"];
  if (system) args.push("--system-prompt", system);
  if (model) args.push("--model", model);
  const child = spawn(CLAUDE_BIN, args, { cwd: CLAUDE_CWD, shell: false, env: CLAUDE_ENV });
  let out = "";
  let err = "";
  let done = false;
  const finish = (code, payload) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    send(res, code, payload);
  };
  const timer = setTimeout(() => {
    child.kill();
    finish(504, { error: "Claude Code took longer than 5 minutes" });
  }, 300000);
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.on("error", (e) => finish(500, { error: `Couldn't start Claude Code (${CLAUDE_BIN}): ${e.message}` }));
  child.on("close", (code) => {
    let j;
    try {
      j = JSON.parse(out);
    } catch {
      return finish(502, { error: (err || out || `claude exited with ${code}`).trim().slice(0, 400) });
    }
    if (j.is_error) return finish(502, { error: String(j.result || j.subtype || "Claude Code error").slice(0, 400) });
    finish(200, { text: String(j.result ?? ""), model: model || "default", ms: j.duration_ms });
  });
  child.stdin.end(user);
}

/* ------------------- local media (e.g. Google Flow downloads) ------------------- */
// Tools like flow-mcp save results as files on this computer. The studio can only show a URL, so a file
// inside one of allowed.json's "mediaRoots" is copied into the served output folder under a random name.
const MEDIA_ROOTS = (config.mediaRoots || []).map((r) => resolve(String(r).replace(/^~(?=$|[\\/])/, HOME)));
const MEDIA_EXT = /\.(png|jpe?g|webp|gif|mp4|mov|webm|m4a|mp3|wav)$/i;
function importMedia(res, body) {
  const p = resolve(String(body.path || ""));
  const inRoot = MEDIA_ROOTS.some((r) => p.toLowerCase().startsWith((r.endsWith(sep) ? r : r + sep).toLowerCase()));
  if (!inRoot) return send(res, 403, { error: `Only files under mediaRoots in bridge/allowed.json can be shared (${MEDIA_ROOTS.join(", ") || "none set"})` });
  if (!MEDIA_EXT.test(p)) return send(res, 400, { error: "Only image, video and audio files can be shared" });
  if (!existsSync(p)) return send(res, 404, { error: "File not found" });
  const dir = join(OUT, "imports");
  mkdirSync(dir, { recursive: true });
  const name = `${randomBytes(9).toString("base64url")}-${basename(p).replace(/[^\w.-]+/g, "_")}`;
  copyFileSync(p, join(dir, name));
  send(res, 200, { file: `imports/${name}` });
}

/* ---------------------- reference images for platforms ---------------------- */
// References reach platforms in different ways: some take a local file path (Google Flow, Pixmax uploads),
// some take bytes (ImagineArt upload, OpenArt signed PUT). The page may only hold a data: URL or a web URL
// (which the browser can't always fetch across origins), so the bridge turns either into bytes or a file.
const REFS = join(OUT, "refs");
mkdirSync(REFS, { recursive: true });
const MAX_REF = 25 * 1024 * 1024;
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav" };
async function refBytes(src) {
  const s = String(src || "");
  const m = s.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (m) {
    const buf = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]));
    return { buf, type: m[1] || "application/octet-stream" };
  }
  const own = s.match(/^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/files\/([^?#]+)/i);
  if (own && Number(own[1]) === PORT) {
    const p = resolve(OUT, decodeURIComponent(own[2]));
    if (!p.startsWith(OUT + sep) || !existsSync(p)) throw new Error("That bridge file no longer exists");
    return { buf: readFileSync(p), type: MIME[extname(p).toLowerCase()] || "application/octet-stream" };
  }
  if (!/^https:\/\//i.test(s)) throw new Error("Only data:, https: or this bridge's own files can be used as references");
  const r = await fetch(s, { redirect: "follow" });
  if (!r.ok) throw new Error(`Couldn't download the reference (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { buf, type: (r.headers.get("content-type") || "application/octet-stream").split(";")[0] };
}
const extOf = (type, src) => ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/wav": ".wav", "audio/mpeg": ".mp3" })[type] || (String(src).match(/\.(png|jpe?g|webp|gif|mp4|webm|mov)(\?|$)/i)?.[0].replace("?", "") ?? ".bin");
async function refRoute(res, url, body) {
  const { buf, type } = await refBytes(body.src);
  if (buf.length > MAX_REF) return send(res, 413, { error: "Reference is larger than 25 MB" });
  if (!/^(image|video)\//.test(type) && !(url === "/media/keep" && /^audio\//.test(type))) return send(res, 400, { error: `Not an image or video (${type})` });
  if (url === "/media/save") {
    const p = join(REFS, `${randomBytes(9).toString("base64url")}${extOf(type, body.src)}`);
    writeFileSync(p, buf);
    return send(res, 200, { path: p, type, size: buf.length });
  }
  if (url === "/media/bytes") return send(res, 200, { base64: buf.toString("base64"), type, size: buf.length });
  if (url === "/media/keep") {
    const dir = join(OUT, "uploads");
    mkdirSync(dir, { recursive: true });
    const name = `${randomBytes(9).toString("base64url")}${extOf(type, body.src)}`;
    writeFileSync(join(dir, name), buf);
    return send(res, 200, { file: `uploads/${name}`, type, size: buf.length });
  }
  if (url === "/media/put") {
    // presigned upload (OpenArt): only https URLs, bytes exactly as given
    if (!/^https:\/\//i.test(String(body.signUrl || ""))) return send(res, 400, { error: "signUrl must be https" });
    if (body.fields) {
      // a signed form (PixVerse): its fields first, the file last
      const form = new FormData();
      for (const [k, v] of Object.entries(body.fields)) form.append(k, String(v));
      form.append("file", new Blob([buf], { type }), `picture${extOf(type, body.src)}`);
      const f = await fetch(body.signUrl, { method: "POST", body: form });
      return send(res, f.ok ? 200 : 502, f.ok ? { ok: true, size: buf.length, type } : { error: `Upload refused (${f.status}): ${(await f.text()).slice(0, 200)}` });
    }
    const r = await fetch(body.signUrl, { method: "PUT", headers: { "content-type": body.contentType || type }, body: buf });
    return send(res, r.ok ? 200 : 502, r.ok ? { ok: true, size: buf.length, type } : { error: `Upload refused (${r.status}): ${(await r.text()).slice(0, 200)}` });
  }
  send(res, 404, { error: "unknown route" });
}

/* ------------------------------ MP4 export ------------------------------ */
// Stitches real clips (videos, or stills with a slow zoom), narration, music and burned-in captions into one MP4
// with ffmpeg. ffmpeg is a fixed internal command run without a shell; media comes only from data: URLs, https
// links or this bridge's own served files.
const EXPORTS = join(OUT, "exports");
mkdirSync(EXPORTS, { recursive: true });
const MAX_EXPORT_MEDIA = 300 * 1024 * 1024;
const extFor = (type, src) =>
  ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/mp4": ".m4a", "audio/aac": ".aac", "audio/ogg": ".ogg", "audio/webm": ".webm" })[type] ||
  (String(src).match(/\.(png|jpe?g|webp|gif|mp4|webm|mov|mp3|wav|m4a|aac|ogg)(\?|#|$)/i)?.[0].replace(/[?#]$/, "") ?? ".bin");

async function exportBytes(src) {
  const s = String(src || "");
  const m = s.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (m) return { buf: m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3])), type: m[1] || "application/octet-stream" };
  const own = s.match(/^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/files\/([^?#]+)/i);
  if (own && Number(own[1]) === PORT) {
    const p = resolve(OUT, decodeURIComponent(own[2]));
    if (!p.startsWith(OUT + sep) || !existsSync(p)) throw new Error("A bridge file in the edit no longer exists");
    return { buf: readFileSync(p), type: MIME[extname(p).toLowerCase()] || "application/octet-stream" };
  }
  if (!/^https:\/\//i.test(s)) throw new Error("Only data:, https: or this bridge's own files can go into an export");
  const r = await fetch(s, { redirect: "follow" });
  if (!r.ok) throw new Error(`Couldn't download a clip (${r.status})`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_EXPORT_MEDIA) throw new Error("A clip is larger than 300 MB");
  return { buf, type: (r.headers.get("content-type") || "application/octet-stream").split(";")[0] };
}

function ffmpeg(args, cwd) {
  return new Promise((ok, fail) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { shell: false, cwd });
    let err = "";
    child.stderr.on("data", (d) => (err += d).length > 8000 && (err = err.slice(-8000)));
    child.on("error", (e) => fail(new Error(`ffmpeg couldn't start: ${e.message}. Install ffmpeg and restart the bridge.`)));
    child.on("close", (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg failed: ${err.trim().slice(-600)}`))));
  });
}

const srtTime = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

const SILENCE = ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"];
const AAC = ["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"];

async function exportRoute(res, body) {
  const sizes = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "3:4": [1080, 1440], "4:3": [1440, 1080], "21:9": [2520, 1080] };
  const [W, H] = sizes[body.aspect] || sizes["16:9"];
  const vertical = H > W;
  const clips = (Array.isArray(body.clips) ? body.clips : []).filter((c) => c && c.url && Number(c.duration) > 0).slice(0, 400);
  if (!clips.length) return send(res, 400, { error: "The edit has no clips with media" });
  const audio = (Array.isArray(body.audio) ? body.audio : []).filter((a) => a && a.url).slice(0, 400);
  const subs = (Array.isArray(body.subtitles) ? body.subtitles : []).filter((s) => s && String(s.text || "").trim());
  const work = join(EXPORTS, `work-${randomBytes(6).toString("hex")}`);
  mkdirSync(work, { recursive: true });
  // 1. every clip becomes a same-size, same-rate, silent segment of its exact length
  const segs = [];
  for (const [i, c] of clips.entries()) {
    const { buf, type } = await exportBytes(c.url);
    const src = join(work, `in${i}${extFor(type, c.url)}`);
    writeFileSync(src, buf);
    const d = Math.min(600, Number(c.duration)).toFixed(3);
    const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
    const seg = `seg${i}.mp4`;
    if (/^image\//.test(type) || /\.(png|jpe?g|webp)$/i.test(src)) {
      // a slow push-in so stills don't sit dead on screen
      const frames = Math.max(1, Math.round(Number(d) * 30));
      await ffmpeg(["-loop", "1", "-i", src, ...(body.clipSound ? SILENCE : []), "-t", d, "-vf", `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='min(zoom+0.0006,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=30,setsar=1`, "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", ...(body.clipSound ? ["-map", "0:v:0", "-map", "1:a:0", ...AAC] : ["-an"]), seg], work);
    } else {
      const enc = ["-vf", `${fit},fps=30`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast"];
      if (!body.clipSound) await ffmpeg(["-stream_loop", "-1", "-i", src, "-t", d, ...enc, "-an", seg], work);
      // keep the clip's own sound; one without any gets silence so every part joins up
      else
        await ffmpeg(["-stream_loop", "-1", "-i", src, "-t", d, ...enc, "-map", "0:v:0", "-map", "0:a:0", ...AAC, seg], work).catch(() =>
          ffmpeg(["-stream_loop", "-1", "-i", src, ...SILENCE, "-t", d, ...enc, "-map", "0:v:0", "-map", "1:a:0", ...AAC, seg], work),
        );
    }
    segs.push(seg);
  }
  writeFileSync(join(work, "list.txt"), segs.map((s) => `file '${s}'`).join("\n"));
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "video.mp4"], work);
  const total = clips.reduce((a, c) => a + Number(c.duration), 0);
  // 2. narration at its start times, music under it (quieter, looped to the end)
  const inputs = ["-i", "video.mp4"];
  const parts = [];
  for (const [i, a] of audio.entries()) {
    const { buf, type } = await exportBytes(a.url);
    const f = `a${i}${extFor(type, a.url)}`;
    writeFileSync(join(work, f), buf);
    if (a.loop) inputs.push("-stream_loop", "-1");
    inputs.push("-i", f);
    const vol = Math.max(0, Math.min(2, Number(a.gain ?? (a.loop ? 0.22 : 1))));
    const delay = Math.max(0, Math.round(Number(a.start || 0) * 1000));
    parts.push(`[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${vol},adelay=${delay}|${delay},atrim=0:${total.toFixed(3)}[m${i}]`);
  }
  // 3. captions burned in from an .srt next to the work files (relative path avoids Windows drive-letter escaping)
  let vf = null;
  if (subs.length && body.burnSubtitles !== false && body.captionStyle !== "none") {
    writeFileSync(join(work, "subs.srt"), subs.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${String(s.text).trim()}\n`).join("\n"));
    // caption looks: clean (white, outline), boxed (black box), yellow, bold pop (big), minimal (small, thin)
    const look = String(body.captionStyle || "clean");
    const base = vertical ? 13 : 20;
    const st = {
      clean: { size: base, bold: 1, colour: "&H00FFFFFF", border: 1, outline: 2 },
      boxed: { size: base, bold: 1, colour: "&H00FFFFFF", border: 3, outline: 1 },
      yellow: { size: base + 1, bold: 1, colour: "&H0000E5FF", border: 1, outline: 2 },
      pop: { size: Math.round(base * 1.35), bold: 1, colour: "&H00FFFFFF", border: 1, outline: 3 },
      minimal: { size: Math.round(base * 0.8), bold: 0, colour: "&H00FFFFFF", border: 1, outline: 1 },
    }[look] || { size: base, bold: 1, colour: "&H00FFFFFF", border: 1, outline: 2 };
    vf = `subtitles=subs.srt:force_style='FontName=Arial,FontSize=${st.size},Bold=${st.bold},PrimaryColour=${st.colour},OutlineColour=&H00000000,BackColour=&H99000000,BorderStyle=${st.border},Outline=${st.outline},Shadow=0,Alignment=2,MarginV=${vertical ? 120 : 60}'`;
  }
  const name = `${String(body.name || "film").replace(/[^\w-]+/g, "-").slice(0, 60) || "film"}-${randomBytes(3).toString("hex")}.mp4`;
  const outPath = join(EXPORTS, name);
  const args = [...inputs];
  const mixed = parts.map((_, i) => `[m${i}]`);
  if (body.clipSound) {
    parts.push("[0:a]aresample=48000[own]");
    mixed.unshift("[own]");
  }
  if (parts.length) args.push("-filter_complex", `${parts.join(";")};${mixed.join("")}amix=inputs=${mixed.length}:normalize=0:duration=longest[aout]`);
  if (vf) args.push("-vf", vf);
  args.push("-map", "0:v");
  if (parts.length) args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k");
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", "-t", total.toFixed(3), "-movflags", "+faststart", outPath);
  await ffmpeg(args, work);
  send(res, 200, { file: `exports/${name}`, seconds: Math.round(total * 10) / 10 });
}

/* --------------------- research: YouTube trends & channels --------------------- */
// Public data only, no keys or sign-ins: Google Trends (YouTube search), YouTube search suggestions, YouTube
// search results, channel pages and channel feeds. Only these fixed hosts are fetched (never a URL from the page),
// answers are cached, and requests are spaced out so Google isn't hammered.
const RS_UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36", "accept-language": "en-US,en;q=0.9" };
const rsCache = new Map();
const cached = async (key, ms, fn) => {
  const hit = rsCache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await fn();
  // never keep an empty answer: it is more often a hiccup than the truth
  const empty = value && typeof value === "object" && Object.values(value).some((v) => Array.isArray(v) && v.length === 0) && !Object.values(value).some((v) => Array.isArray(v) && v.length > 0);
  if (!empty) rsCache.set(key, { at: Date.now(), value });
  if (rsCache.size > 500) rsCache.delete(rsCache.keys().next().value);
  return value;
};
let gtCookie = "";
let gtLast = 0;
async function gtFetch(path, params) {
  // Trends wants a cookie from its home page, and gets unhappy with rapid-fire calls
  const wait = 1200 - (Date.now() - gtLast);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  gtLast = Date.now();
  if (!gtCookie) {
    const home = await fetch("https://trends.google.com/trends/?geo=US", { headers: RS_UA });
    gtCookie = (home.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  }
  const url = `https://trends.google.com/trends/api/${path}?${new URLSearchParams({ hl: "en-US", tz: "0", ...params })}`;
  let r = await fetch(url, { headers: { ...RS_UA, cookie: gtCookie } });
  if (r.status === 429) {
    gtCookie = "";
    await new Promise((res) => setTimeout(res, 4000));
    r = await fetch(url, { headers: RS_UA });
  }
  if (!r.ok) throw new Error(r.status === 429 ? "Google Trends is rate-limiting this computer: wait a minute and try again" : `Google Trends answered ${r.status}`);
  return JSON.parse((await r.text()).replace(/^\)\]\}',?\s*/, ""));
}
const TIMES = { "12m": "today 12-m", "5y": "today 5-y", "3m": "today 3-m", "30d": "today 1-m" };

/** Interest over time for 1–5 keywords on YouTube search, plus related queries for the first. */
async function trends({ keywords, geo = "", time = "12m" }) {
  const kws = (Array.isArray(keywords) ? keywords : [keywords]).map((k) => String(k || "").trim().slice(0, 100)).filter(Boolean).slice(0, 5);
  if (!kws.length) throw new Error("Type a keyword");
  const g = /^[A-Z]{2}$/.test(String(geo)) ? geo : "";
  const t = TIMES[time] || TIMES["12m"];
  return cached(`tr|${kws.join("|")}|${g}|${t}`, 6 * 3600e3, async () => {
    const ex = await gtFetch("explore", { req: JSON.stringify({ comparisonItem: kws.map((keyword) => ({ keyword, geo: g, time: t })), category: 0, property: "youtube" }) });
    const ts = ex.widgets.find((w) => w.id === "TIMESERIES");
    const multi = await gtFetch("widgetdata/multiline", { req: JSON.stringify(ts.request), token: ts.token });
    const points = multi.default.timelineData.map((p) => ({ t: Number(p.time) * 1000, label: p.formattedTime, v: p.value }));
    const series = kws.map((k, i) => {
      const vals = points.map((p) => p.v[i] ?? 0);
      const n = vals.length;
      const recent = vals.slice(Math.max(0, n - Math.ceil(n / 4)));
      const before = vals.slice(0, Math.max(1, n - recent.length));
      const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
      const growth = avg(before) > 0 ? Math.round(((avg(recent) - avg(before)) / avg(before)) * 100) : null;
      return { keyword: k, growth, recentAvg: Math.round(avg(recent)), peak: Math.max(...vals, 0) };
    });
    let rising = [];
    let top = [];
    const rq = ex.widgets.filter((w) => w.id === "RELATED_QUERIES" || w.id.startsWith("RELATED_QUERIES"))[0];
    if (rq) {
      try {
        const rel = await gtFetch("widgetdata/relatedsearches", { req: JSON.stringify(rq.request), token: rq.token });
        const L = rel.default.rankedList || [];
        top = (L[0]?.rankedKeyword || []).slice(0, 15).map((k) => ({ q: k.query, v: k.formattedValue }));
        rising = (L[1]?.rankedKeyword || []).slice(0, 15).map((k) => ({ q: k.query, v: k.formattedValue }));
      } catch {
        /* related queries are a bonus */
      }
    }
    return { keywords: kws, geo: g, time, points, series, rising, top };
  });
}

/** What people type into YouTube search after a phrase. */
async function ytSuggest({ q, geo = "" }) {
  const s = String(q || "").trim().slice(0, 100);
  if (!s) return { suggestions: [] };
  return cached(`sg|${s}|${geo}`, 3600e3, async () => {
    const r = await fetch(`https://suggestqueries.google.com/complete/search?${new URLSearchParams({ client: "firefox", ds: "yt", q: s, ...(geo ? { gl: geo } : {}) })}`, { headers: RS_UA });
    const j = await r.json();
    return { suggestions: (j[1] || []).slice(0, 10) };
  });
}

/** Today's trending searches (Google Trends RSS) for a country. */
async function dailyTrends({ geo = "US" }) {
  const g = /^[A-Z]{2}$/.test(String(geo)) ? geo : "US";
  return cached(`dt|${g}`, 3 * 3600e3, async () => {
    const xml = await (await fetch(`https://trends.google.com/trending/rss?geo=${g}`, { headers: RS_UA })).text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map(([, it]) => ({
      title: unent((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").trim()),
      traffic: (it.match(/<ht:approx_traffic>([^<]+)<\/ht:approx_traffic>/) || [])[1],
    }));
    return { geo: g, items: items.filter((i) => i.title) };
  });
}

const unent = (s) => (s == null ? s : String(s).replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
const ytInitial = (html) => {
  // find "ytInitialData = {" and read up to its matching brace (strings and escapes respected)
  const at = html.search(/ytInitialData"?\]?\s*=\s*\{/);
  if (at < 0) return null;
  const start = html.indexOf("{", at);
  let depth = 0;
  let inStr = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
};
const parseCount = (s) => {
  const m = String(s || "").replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  return Math.round(Number(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || "").toUpperCase()] || 1));
};
function walk(o, key, out = []) {
  if (!o || typeof o !== "object") return out;
  if (o[key]) out.push(o[key]);
  for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, key, out);
  return out;
}

/** Channels YouTube returns for a search (its channel filter). */
async function ytSearchChannels({ q }) {
  const s = String(q || "").trim().slice(0, 100);
  if (!s) throw new Error("Type a niche or keyword");
  return cached(`sc|${s}`, 6 * 3600e3, async () => {
    const html = await (await fetch(`https://www.youtube.com/results?${new URLSearchParams({ search_query: s, sp: "EgIQAg==" })}`, { headers: RS_UA })).text();
    const data = ytInitial(html);
    const channels = walk(data, "channelRenderer").slice(0, 20).map((c) => {
      const subsText = c.videoCountText?.simpleText || c.subscriberCountText?.simpleText || ""; // YouTube swaps these fields for @handles
      const handle = c.subscriberCountText?.simpleText?.startsWith("@") ? c.subscriberCountText.simpleText : c.canonicalBaseUrl?.replace(/^\//, "") || "";
      return {
        id: c.channelId,
        title: c.title?.simpleText || "",
        handle,
        subscribersText: /subscriber/i.test(subsText) ? subsText : "",
        subscribers: /subscriber/i.test(subsText) ? parseCount(subsText) : null,
        description: (c.descriptionSnippet?.runs || []).map((r) => r.text).join("").slice(0, 200),
        avatar: c.thumbnail?.thumbnails?.slice(-1)[0]?.url?.replace(/^\/\//, "https://") || "",
      };
    });
    return { q: s, channels: channels.filter((c) => c.id) };
  });
}

/** One channel's public stats: subscribers, video count, and its 15 latest videos with views. */
async function ytChannel({ ref }) {
  let s = String(ref || "").trim();
  const id0 = s.match(/(UC[\w-]{20,})/)?.[1];
  const handle = s.match(/@([\w.-]{2,60})/)?.[1];
  if (!id0 && !handle) throw new Error("Paste a channel link, @handle or channel id");
  return cached(`ch|${id0 || handle}`, 3600e3, async () => {
    const page = id0 ? `https://www.youtube.com/channel/${id0}` : `https://www.youtube.com/@${handle}`;
    const html = await (await fetch(page, { headers: RS_UA })).text();
    const id = id0 || html.match(/<meta itemprop="identifier" content="(UC[\w-]+)"/)?.[1] || html.match(/"externalId":"(UC[\w-]+)"/)?.[1];
    if (!id) throw new Error("Couldn't find that channel");
    const title = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] || "";
    const avatar = html.match(/<meta property="og:image" content="([^"]*)"/)?.[1] || "";
    // the channel's own counts sit next to its own @handle ("@HISTORY • 15.6M subscribers"); other subscriber
    // counts on the page belong to featured channels, so they are only a fallback
    const clean = html.replace(/[‎‏⁦-⁩]/g, "");
    const own = clean.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/)?.[1] || (handle ? `@${handle}` : "");
    const lines = [...clean.matchAll(/"content":"(@[^"\s]+)\s*•\s*([\d.,]+[KMB]?) subscribers"/g)];
    const mine = lines.find((m) => own && m[1].toLowerCase() === own.toLowerCase());
    const subsLabel = mine ? `${mine[2]} subscribers` : html.match(/"subscriberCountText":\{"accessibility":\{"accessibilityData":\{"label":"([^"]+)"/)?.[1] || "";
    const vids = clean.match(/"content":"([\d.,]+[KMB]?) videos"/)?.[1] || html.match(/"videosCountText":\{"runs":\[\{"text":"([\d,.KM]+)"/)?.[1] || "";
    const desc = html.match(/<meta property="og:description" content="([^"]*)"/)?.[1] || "";
    const rss = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { headers: RS_UA })).text();
    const recent = [...rss.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
      id: e.match(/<yt:videoId>([^<]+)/)?.[1],
      title: unent((e.match(/<title>([^<]*)<\/title>/) || [])[1]),
      published: e.match(/<published>([^<]+)/)?.[1],
      views: Number(e.match(/<media:statistics views="(\d+)"/)?.[1] || 0),
      short: /\/shorts\//.test(e) || /#shorts/i.test(e),
    }));
    const views = recent.map((v) => v.views).sort((a, b) => a - b);
    const median = views.length ? views[Math.floor(views.length / 2)] : 0;
    const avg = views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : 0;
    const times = recent.map((v) => Date.parse(v.published)).filter(Boolean).sort((a, b) => b - a);
    const spanDays = times.length > 1 ? (times[0] - times[times.length - 1]) / 86400e3 : 0;
    const perWeek = spanDays > 0 ? Math.round(((times.length - 1) / spanDays) * 7 * 10) / 10 : 0;
    return {
      id,
      title: unent(title),
      handle: own || (handle ? `@${handle}` : ""),
      avatar,
      description: unent(desc).slice(0, 300),
      subscribersText: subsLabel,
      subscribers: parseCount(subsLabel),
      videoCount: parseCount(vids),
      recent,
      medianViews: median,
      avgViews: avg,
      uploadsPerWeek: perWeek,
      lastUpload: times[0] ? new Date(times[0]).toISOString() : null,
      // videos posted in the last 30 days × median views per video (views on the feed are lifetime views)
      uploads30d: times.filter((t) => Date.now() - t < 30 * 86400e3).length,
      monthlyViewsEstimate: Math.round(median * times.filter((t) => Date.now() - t < 30 * 86400e3).length),
      checkedAt: new Date().toISOString(),
    };
  });
}

async function researchRoute(res, url, body) {
  const fn = { "/research/trends": trends, "/research/suggest": ytSuggest, "/research/daily": dailyTrends, "/research/channels": ytSearchChannels, "/research/channel": ytChannel }[url];
  if (!fn) return send(res, 404, { error: "unknown research route" });
  send(res, 200, await fn(body || {}));
}

/* ------------------------------ accounts ------------------------------ */
// A platform's first account uses its normal sign-in. Every extra one keeps its own sign-in in its own folder, so
// switching never signs anyone out.
const ACCOUNTS = join(HOME, ".fsc-accounts");
function accountDir(platform, account) {
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(String(platform)) || !/^[a-z0-9]{1,24}$/.test(String(account))) throw new Error("Bad account name");
  return join(ACCOUNTS, platform, account);
}
function accountEnv(platform, account) {
  if (!account) return {};
  const dir = accountDir(platform, account);
  mkdirSync(dir, { recursive: true });
  // Google Flow: its own Chrome window and its own queue, on ports that stay the same for this account
  const n = [...`${platform}/${account}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 500, 7);
  return { MCP_REMOTE_CONFIG_DIR: dir, FLOW_MCP_HOME: dir, FLOW_MCP_CDP_PORT: String(9400 + n), FLOW_MCP_PORT: String(18200 + n), PIXMAX_CLI_HOME: dir, VIDS_MCP_HOME: dir, VIDS_MCP_PROFILE: join(dir, "chrome-profile"), VIDS_MCP_CDP_PORT: String(9400 + n) };
}
function forgetAccount(res, body) {
  const dir = accountDir(body.platform, body.account);
  servers.get(`${body.platform}@${body.account}`)?.child.kill();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    return send(res, 409, { error: "Its sign-in is still in use. Close that account's window and try again." });
  }
  send(res, 200, { ok: true });
}

/* ------------------------------- Pixmax ------------------------------- */
// The Pixmax CLI (pixmax.cmd -> python launcher.py) can't be spawned without a shell, so the bridge runs its
// launcher directly. Only these fixed, read-only or generate commands are reachable: no free-form arguments.
function findPixmax() {
  const roots = [join(process.env.APPDATA || "", "Python"), join(HOME, "AppData", "Roaming", "Python")];
  for (const r of roots) {
    if (!existsSync(r)) continue;
    for (const d of readdirSync(r)) {
      const cmd = join(r, d, "Scripts", "pixmax.cmd");
      if (!existsSync(cmd)) continue;
      const t = readFileSync(cmd, "utf8");
      const home = t.match(/PIXMAX_CLI_HOME=([^"\r\n]+)/)?.[1];
      const run = t.match(/"([^"]+python[^"]*\.exe)"\s+"([^"]+launcher\.py)"/i);
      if (!run) continue;
      // Run the active runtime's entry.py directly: the launcher re-executes itself with os.execv, which on
      // Windows drops the quoting, so any argument with a space (every prompt) would be split into words.
      let launcher = run[2];
      try {
        const cur = JSON.parse(readFileSync(join(home || dirname(dirname(run[2])), "runtime", "current.json"), "utf8"));
        const entry = join(home || dirname(dirname(run[2])), cur.runtimeDir, "entry.py");
        if (existsSync(entry)) launcher = entry;
      } catch {
        /* fall back to the launcher */
      }
      return { python: run[1], launcher, home };
    }
  }
  return null;
}
const PIXMAX = findPixmax();
const pmText = (v, max = 4000) => String(v ?? "").slice(0, max);
const pmSafe = (v) => /^[A-Za-z0-9_.:-]{1,64}$/.test(String(v ?? ""));
function runPixmax(res, body) {
  if (!PIXMAX) return send(res, 404, { error: "Pixmax CLI not found. Install it from console.pixmax.ai/cli and run: pixmax auth login web" });
  const a = body.action;
  let args;
  if (a === "status") args = ["--json", "auth", "login", "status"];
  else if (a === "credit") args = ["--json", "auth", "credit"];
  else if (a === "login") args = ["--json", "auth", "login", "web"]; // opens Pixmax's own approval page
  else if (a === "projects") args = ["--json", "project", "list"];
  else if (a === "files" && pmSafe(body.project)) args = ["--json", "project", "files", "--project", body.project];
  else if (a === "models" && /^GENERATE_(IMAGE|VIDEO)$/.test(body.type)) args = ["--json", "model", "search", "--type", body.type];
  else if (a === "upload" && pmSafe(body.file) && typeof body.path === "string" && resolve(body.path).startsWith(REFS + sep) && existsSync(body.path))
    args = ["--json", "assets", "upload", resolve(body.path), "--file-uuid", body.file, "--as-node", `FSC ref ${randomBytes(3).toString("hex")}`, "--x", "0", "--y", String(400 + Math.floor(Math.random() * 400))];
  else if (a === "explain" && /^GENERATE_(IMAGE|VIDEO)$/.test(body.type) && pmSafe(body.model)) args = ["--json", "model", "explain", body.model, "--type", body.type];
  else if ((a === "image" || a === "video") && body.prompt && pmSafe(body.file) && (!body.model || pmSafe(body.model))) {
    const label = `FSC ${new Date().toISOString().slice(0, 19).replace("T", " ")}`;
    // with a reference node (an uploaded image on the canvas): edit from it / animate it
    const ref = /^[0-9a-f-]{36}$/i.test(String(body.refNode || "")) ? body.refNode : "";
    args =
      a === "image"
        ? ref ? ["--json", "image", "edit", label, "--image-node", ref] : ["--json", "image", "generate", label]
        : ref ? ["--json", "video", "image-to-video", label, "--image-node", ref] : ["--json", "video", "text-to-video", label];
    args.push("--file", body.file, "--prompt", pmText(body.prompt));
    if (body.model) args.push("--model", body.model);
    if (pmSafe(body.aspect)) args.push("--aspect-ratio", body.aspect);
    if (pmSafe(body.resolution)) args.push("--resolution", body.resolution);
    if (a === "video" && pmSafe(body.duration)) args.push("--duration", String(body.duration));
    // the model's other required settings (e.g. quality), filled from its own defaults by the studio
    for (const [k, v] of Object.entries(body.extra && typeof body.extra === "object" ? body.extra : {}))
      if (/^[A-Za-z][A-Za-z0-9_.]{0,40}$/.test(k) && /^[\w.:-]{1,40}$/.test(String(v))) args.push("-s", `${k}=${v}`);
    if (a === "image") args.push("--run");
    args.push("--allow-failed", "--timeout", "1500");
  } else return send(res, 400, { error: "Unsupported Pixmax request" });
  const env = { ...process.env, PYTHONIOENCODING: "utf-8", ...(PIXMAX.home ? { PIXMAX_CLI_HOME: PIXMAX.home } : {}), ...accountEnv("pf_pixmax", body.account) };
  const child = spawn(PIXMAX.python, [PIXMAX.launcher, ...args], { shell: false, env, cwd: OUT });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.on("error", (e) => send(res, 500, { error: e.message }));
  child.on("close", (code) => {
    let json = null;
    try {
      json = JSON.parse(out);
    } catch {
      const m = out.match(/\{[\s\S]*\}\s*$/);
      try {
        json = m ? JSON.parse(m[0]) : null;
      } catch {}
    }
    if (code !== 0 && !json) return send(res, 502, { error: (err || out || `pixmax exited with ${code}`).trim().slice(0, 600) });
    send(res, 200, { code, result: json, raw: json ? undefined : out.slice(0, 4000) });
  });
}

/* ----------------------------- stdio MCP ----------------------------- */
const servers = new Map(); // id -> { child, pending: Map, buf }

function startServer(id, configText, platform = id, account = "") {
  const cfg = JSON.parse(configText || "{}");
  const entries = Object.entries(cfg.mcpServers || {});
  if (!entries.length) throw new Error("mcpServers block is empty");
  const [, def] = entries[0];
  if (!allowed.has(def.command)) throw new Error(`"${def.command}" is not in bridge/allowed.json`);
  let command = def.command;
  let args = (def.args || []).map((a) => (String(a).startsWith("~/") ? join(HOME, a.slice(2)) : a));
  // Windows has npx only as npx.cmd, which can't be spawned without a shell: run its script with node instead
  if (process.platform === "win32" && command === "npx") {
    args = [join(dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js"), ...args];
    command = process.execPath;
  }
  const child = spawn(command, args, { shell: false, env: { ...process.env, ...(def.env || {}), ...accountEnv(platform, account) } });
  const signsIn = account || args.includes("mcp-remote"); // the person needs time to sign in
  const s = { child, pending: new Map(), buf: "", nextId: 1, wait: signsIn ? 300000 : 120000 };
  child.on("error", (e) => {
    servers.delete(id);
    for (const p of s.pending.values()) p.fail(new Error(`Couldn't start the MCP server: ${e.message}`));
    s.pending.clear();
  });
  child.stdout.on("data", (d) => {
    s.buf += String(d);
    let i;
    while ((i = s.buf.indexOf("\n")) >= 0) {
      const line = s.buf.slice(0, i).trim();
      s.buf = s.buf.slice(i + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        const p = s.pending.get(msg.id);
        if (p) {
          s.pending.delete(msg.id);
          msg.error ? p.fail(new Error(msg.error.message || "MCP error")) : p.ok(msg.result);
        }
      } catch {
        /* server log line */
      }
    }
  });
  child.stderr.on("data", (d) => process.stderr.write(`[mcp ${id}] ${d}`));
  child.on("close", () => servers.delete(id));
  servers.set(id, s);
  return s;
}

function rpc(s, method, params) {
  if (method.startsWith("notifications/")) {
    s.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    return Promise.resolve(null);
  }
  const id = s.nextId++;
  return new Promise((ok, fail) => {
    s.pending.set(id, { ok, fail });
    s.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    setTimeout(() => {
      if (!s.pending.has(id)) return;
      s.pending.delete(id);
      // a server that stops answering (e.g. stuck waiting on a sign-in after its host hiccuped) is dropped,
      // so the next request starts a fresh one instead of timing out again
      try {
        s.child.kill();
      } catch {}
      fail(new Error("MCP server timed out: it has been restarted, so try again (approve a sign-in page if one opens)"));
    }, s.wait);
  });
}

/* ----------------------------- server ----------------------------- */
// one bad request must never take the whole bridge down: log it and keep serving
process.on("unhandledRejection", (e) => console.error("[bridge] request failed:", e instanceof Error ? e.message : e));
process.on("uncaughtException", (e) => console.error("[bridge] error:", e instanceof Error ? e.message : e));
http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return send(res, 204, "");
    if (req.headers["x-bridge-token"] !== TOKEN && !req.url.startsWith("/files/")) return send(res, 401, { error: "bad or missing x-bridge-token" });
    try {
      if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, version: VERSION, allowed: [...allowed], outputDir: OUT, claude: CLAUDE_BIN, pixmax: !!PIXMAX, accounts: true });
      if (req.method === "POST" && req.url === "/accounts/forget") return forgetAccount(res, await readBody(req));
      if (req.method === "POST" && req.url === "/cli/run") return runCli(req, res, await readBody(req));
      if (req.method === "POST" && req.url === "/claude") return runClaude(res, await readBody(req));
      if (req.method === "POST" && req.url === "/claude/status") return send(res, 200, await claudeStatus(!!(await readBody(req)).fresh));
      if (req.method === "POST" && req.url === "/claude/login") return claudeLogin(res);
      if (req.method === "POST" && req.url === "/media/import") return importMedia(res, await readBody(req));
      if (req.method === "POST" && req.url === "/pixmax") return runPixmax(res, await readBody(req));
      if (req.method === "POST" && ["/media/save", "/media/bytes", "/media/put", "/media/keep"].includes(req.url)) return await refRoute(res, req.url, await readBody(req));
      if (req.method === "POST" && req.url === "/export") return await exportRoute(res, await readBody(req));
      if (req.method === "POST" && req.url.startsWith("/research/")) return await researchRoute(res, req.url, await readBody(req));
      const m = req.url.match(/^\/mcp\/([^/]+)\/rpc$/);
      if (req.method === "POST" && m) {
        const body = await readBody(req);
        const platform = decodeURIComponent(m[1]);
        const id = body.account ? `${platform}@${body.account}` : platform;
        const s = servers.get(id) || startServer(id, body.config, platform, body.account);
        return send(res, 200, { result: await rpc(s, body.method, body.params || {}) });
      }
      const f = req.url.match(/^\/files\/(.+)$/);
      if (req.method === "GET" && f) {
        const p = resolve(OUT, decodeURIComponent(f[1]));
        if (!p.startsWith(OUT + sep) || !existsSync(p)) return send(res, 404, { error: "not found" });
        res.writeHead(200, { ...cors, "content-type": MIME[extname(p).toLowerCase()] || "application/octet-stream" });
        return createReadStream(p).pipe(res);
      }
      send(res, 404, { error: "unknown route" });
    } catch (e) {
      send(res, 500, { error: String(e.message || e) });
    }
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`Film Studio Companion bridge v${VERSION} on http://127.0.0.1:${PORT}`);
    console.log(`Token (paste into Settings → Local bridge): ${TOKEN}`);
    console.log(`Allowed commands: ${[...allowed].join(", ") || "(none — edit bridge/allowed.json)"}`);
    console.log(`Claude Power Engine: Claude Code at ${CLAUDE_BIN} (your Claude sign-in, no API key needed)`);
  });
