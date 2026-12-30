"use client";
/** Is Claude really signed in? Asks the local bridge (which asks Claude Code) and starts Claude's own sign-in. */
import { create } from "zustand";
import { useStudio } from "./store";
import { decryptSecret, encryptSecret } from "./secure";
import { artifactClaude } from "./artifact";

export type ClaudeState = "checking" | "ready" | "artifact" | "signed-out" | "not-installed" | "bridge-off" | "bad-token" | "old-bridge" | "no-token";
export const useClaude = create<{ state: ClaudeState; plan: string; expiresAt: string | null; waiting: boolean; connecting: boolean; error: string; open: boolean }>(() => ({ state: "checking", plan: "", expiresAt: null, waiting: false, connecting: false, error: "", open: false }));

async function post(path: string, body: unknown): Promise<Response> {
  const st = useStudio.getState();
  return fetch(`${st.bridgeUrl}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-bridge-token": await decryptSecret(st.bridgeTokenEnc) }, body: JSON.stringify(body) });
}

export async function refreshClaude(fresh = false): Promise<ClaudeState> {
  const st = useStudio.getState();
  const set = (state: ClaudeState, x: { plan?: string; expiresAt?: string | null } = {}) => (useClaude.setState({ state, plan: "", expiresAt: null, ...x }), state);
  if (await artifactClaude()) return set("artifact");
  if (!st.bridgeTokenEnc) return set("no-token");
  try {
    const r = await post("/claude/status", { fresh });
    if (r.status === 401) return set("bad-token");
    if (r.status === 404) return set("old-bridge");
    const j = await r.json();
    if (!r.ok) return set("signed-out");
    if (!j.installed) return set("not-installed");
    return j.loggedIn ? set("ready", { plan: j.plan, expiresAt: j.expiresAt }) : set("signed-out");
  } catch {
    return set("bridge-off");
  }
}

/** The app served on this computer can start the bridge and read its token itself. Elsewhere (the website) this isn't possible. */
async function connectLocal(): Promise<string> {
  if (!["127.0.0.1", "localhost"].includes(location.hostname)) return "This is the website copy, so it can't start the bridge for you. Open the app on this computer, or paste the bridge token once in bridge settings.";
  try {
    const r = await fetch("/connect", { method: "POST", headers: { "x-film-studio": "connect" } });
    const j = (await r.json().catch(() => ({}))) as { token?: string; bridgeUrl?: string; error?: string };
    if (!r.ok || !j.token || !j.bridgeUrl) return j.error || "Close the app and start it again, so it can connect by itself.";
    useStudio.getState().set({ bridgeTokenEnc: await encryptSecret(j.token), bridgeUrl: j.bridgeUrl });
    return "";
  } catch {
    return "The app on this computer has stopped. Start it again, then click Connect.";
  }
}

/** One click: bridge, token, Claude. Opens Claude's own sign-in only when Claude is signed out. */
export async function connectClaude(): Promise<void> {
  if (useClaude.getState().connecting) return;
  useClaude.setState({ connecting: true, error: "" });
  try {
    let s = await refreshClaude(true);
    if (s === "no-token" || s === "bad-token" || s === "bridge-off") {
      const problem = await connectLocal();
      s = await refreshClaude(true);
      if (problem && s !== "ready") useClaude.setState({ error: problem });
      else if (s === "bad-token") useClaude.setState({ error: "The bridge that's running uses a different token. Run Fix token.cmd in the app folder, then click Connect again." });
    }
    if (s !== "ready" && s !== "artifact") useClaude.setState({ open: true });
    if (s === "signed-out") void signInClaude();
  } finally {
    useClaude.setState({ connecting: false });
  }
}

let run = 0;
/** Opens Claude's sign-in on this computer, then watches until it's done (5 minutes at most). */
export async function signInClaude() {
  const me = ++run;
  useClaude.setState({ waiting: true, error: "" });
  try {
    const r = await post("/claude/login", {});
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Bridge ${r.status}`);
    for (let i = 0; i < 100 && me === run; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      if (me !== run) return;
      if ((await refreshClaude(true)) === "ready") return useClaude.setState({ waiting: false });
    }
    if (me === run) useClaude.setState({ waiting: false, error: "The sign-in wasn't finished. Try again when you're ready." });
  } catch (e) {
    if (me === run) useClaude.setState({ waiting: false, error: e instanceof Error ? e.message : String(e) });
  }
}
export const cancelSignIn = () => (run++, useClaude.setState({ waiting: false }));
