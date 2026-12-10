"use client";
/** Is Claude really signed in? Asks the local bridge (which asks Claude Code) and starts Claude's own sign-in. */
import { create } from "zustand";
import { useStudio } from "./store";
import { decryptSecret } from "./secure";

export type ClaudeState = "checking" | "api" | "ready" | "signed-out" | "not-installed" | "bridge-off" | "bad-token" | "old-bridge" | "no-token";
export const useClaude = create<{ state: ClaudeState; plan: string; expiresAt: string | null; waiting: boolean; error: string; open: boolean }>(() => ({ state: "checking", plan: "", expiresAt: null, waiting: false, error: "", open: false }));

async function post(path: string, body: unknown): Promise<Response> {
  const st = useStudio.getState();
  return fetch(`${st.bridgeUrl}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-bridge-token": await decryptSecret(st.bridgeTokenEnc) }, body: JSON.stringify(body) });
}

export async function refreshClaude(fresh = false): Promise<ClaudeState> {
  const st = useStudio.getState();
  const set = (state: ClaudeState, x: { plan?: string; expiresAt?: string | null } = {}) => (useClaude.setState({ state, plan: "", expiresAt: null, ...x }), state);
  if (st.claudeKeyEnc) return set("api");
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
