"use client";
import NextLink from "next/link";
import { useEffect } from "react";
import { useStudio } from "@/lib/store";
import { cancelSignIn, refreshClaude, signInClaude, connectClaude, useClaude, type ClaudeState } from "@/lib/claudeAuth";
import { keepConnected, powerUp, powerUpOnce, usePower } from "@/lib/power";
import { useHydrated } from "./Hydrate";

const TEXT: Record<ClaudeState, [string, string]> = {
  checking: ["Checking Claude…", ""],
  ready: ["Claude is signed in", "Claude Code runs the whole app on your Claude subscription, never an API key: scripts, prompts, breakdowns, planning and the coach."],
  artifact: ["Power Engine is on", "Claude answers directly in this artifact, using your Claude usage. It asks your permission the first time. Connected platforms and live renders still need the full app and its bridge."],
  "signed-out": ["Claude is signed out", "Sign in once and the whole app powers up: Claude runs it and your platforms reconnect. The sign-in is Claude's own page: this app never sees your password."],
  "not-installed": ["Claude Code isn't installed", "The engine runs through Claude Code on this computer. Install it from claude.com/claude-code, then check again."],
  "bridge-off": ["The local bridge isn't running", "Claude and your platforms connect through it. Run start-bridge.ps1 in the app folder, then check again."],
  "bad-token": ["The bridge token doesn't match", "Copy the token the bridge prints when it starts into Settings → Local bridge."],
  "old-bridge": ["The bridge needs a restart", "It's running an older version without sign-in. Close it and run start-bridge.ps1 again."],
  "no-token": ["Connect the local bridge first", "Run start-bridge.ps1 in the app folder and save the token it prints in Settings → Local bridge."],
};
const good = (s: ClaudeState) => s === "ready" || s === "artifact";

/** Claude's real state with the one thing to do next. */
export default function ClaudeSignIn({ onlyWhenNeeded = false }: { onlyWhenNeeded?: boolean }) {
  const c = useClaude();
  const power = usePower();
  if (onlyWhenNeeded && (good(c.state) || c.state === "checking")) return null;
  const [title, hint] = TEXT[c.state];
  const btn = "h-9 px-4 rounded-10 text-13 font-bold flex items-center";
  return (
    <div className="rounded-12 bg-black/20 border border-w10 p-4 flex flex-col gap-2 text-left" aria-live="polite">
      <p className="flex items-center gap-2 text-14 font-semibold">
        <span className={`w-2.5 h-2.5 rounded-full ${good(c.state) ? "bg-lime" : c.state === "checking" ? "bg-w30" : "bg-pink"}`} />
        {title}
        {c.plan && <span className="text-12 text-w50 font-normal capitalize">{c.plan} plan</span>}
      </p>
      {hint && <p className="text-13 text-w60">{hint}</p>}
      {c.state === "ready" && c.expiresAt && <p className="text-12 text-w50">Sign-in lasts until {new Date(c.expiresAt).toLocaleDateString()}.</p>}
      {c.waiting && <p className="text-13 text-lime">Claude&apos;s sign-in is open in your browser. Approve it there. If it gives you a code, paste it into the “Claude sign-in” window, not here.</p>}
      {c.error && <p className="text-13 text-pink">{c.error}</p>}
      {c.state === "ready" && power.steps.length > 0 && (
        <ul className="flex flex-col gap-1 text-12">
          {power.steps.map((p) => (
            <li key={p.id} className="flex items-baseline gap-2">
              <span className={p.state === "on" ? "text-lime" : p.state === "failed" ? "text-pink" : "text-w50"}>{p.state === "on" ? "✓" : p.state === "failed" ? "!" : "…"}</span>
              <span className="w-24 shrink-0 font-semibold">{p.name}</span>
              <span className="text-w60 min-w-0 break-words">{p.note}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {c.waiting ? (
          <button onClick={cancelSignIn} className={`${btn} bg-w10`}>Stop waiting</button>
        ) : (
          <>
            {c.state === "signed-out" && <button onClick={signInClaude} className={`${btn} bg-lime text-dark`}>Sign in with Claude</button>}
            {c.state === "ready" && <button disabled={power.busy} onClick={powerUp} className={`${btn} bg-lime text-dark disabled:opacity-50`}>{power.busy ? "Powering up…" : "Power up the platforms"}</button>}
            {c.state === "ready" && <button onClick={signInClaude} className={`${btn} bg-w10`}>Sign in again or switch account</button>}
            {(c.state === "no-token" || c.state === "bad-token" || c.state === "bridge-off") && <button disabled={c.connecting} onClick={connectClaude} className={`${btn} bg-lime text-dark disabled:opacity-50`}>{c.connecting ? "Connecting…" : "Connect Claude"}</button>}
            {(c.state === "no-token" || c.state === "bad-token") && <NextLink href="/settings/#bridge" onClick={() => useClaude.setState({ open: false })} className={`${btn} bg-w10`}>Open bridge settings</NextLink>}
            {c.state !== "artifact" && <button onClick={() => refreshClaude(true)} className={`${btn} bg-w10`}>Check again</button>}
          </>
        )}
      </div>
    </div>
  );
}

/** Small header button: Claude's state at a glance, sign-in one click away on every page. */
export function ClaudeButton() {
  const state = useClaude((s) => s.state);
  return (
    <button onClick={() => (state === "no-token" || state === "bad-token" || state === "bridge-off" ? void connectClaude() : useClaude.setState({ open: true }))} title={TEXT[state][0]} className={`h-6 px-2 rounded-6 flex items-center gap-1.5 text-12 font-semibold whitespace-nowrap ${good(state) || state === "checking" ? "bg-panel-2" : "bg-white text-dark"}`}>
      <span className={`w-2 h-2 rounded-full ${good(state) ? "bg-lime" : state === "checking" ? "bg-w30" : "bg-pink"}`} />
      {state === "signed-out" ? "Sign in to Claude" : good(state) || state === "checking" ? "Claude" : "Claude is off"}
    </button>
  );
}

/** Mounted once by the header: keeps the state fresh and shows the sign-in dialog. */
export function ClaudeDialog() {
  const hydrated = useHydrated();
  const open = useClaude((s) => s.open);
  const key = useStudio((s) => `${s.bridgeTokenEnc}|${s.bridgeUrl}`);
  useEffect(() => {
    if (!hydrated) return;
    const check = () => {
      if (document.visibilityState === "visible" && !useClaude.getState().waiting) void refreshClaude();
    };
    check();
    const id = setInterval(check, 120000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", check);
    };
  }, [hydrated, key]);
  // signed in: bring the rest of the engine up without being asked
  const ready = useClaude((s) => s.state === "ready");
  useEffect(() => {
    if (!hydrated || !ready) return;
    powerUpOnce();
    const id = setInterval(() => void keepConnected(), 10 * 60 * 1000);
    return () => clearInterval(id);
  }, [hydrated, ready]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && useClaude.setState({ open: false });
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Claude" onClick={() => useClaude.setState({ open: false })} className="fixed inset-0 z-[60] bg-black/70 grid place-items-center p-4">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[460px] rounded-16 bg-[#262d32] border border-w10 p-4 flex flex-col gap-3">
        <div className="flex items-center">
          <h2 className="text-18 font-bold">Claude engine</h2>
          <button aria-label="Close" onClick={() => useClaude.setState({ open: false })} className="ml-auto w-8 h-8 rounded-8 bg-w5">✕</button>
        </div>
        <ClaudeSignIn />
      </div>
    </div>
  );
}
