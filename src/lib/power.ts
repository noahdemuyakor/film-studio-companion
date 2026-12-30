"use client";
/** Power up: once Claude is signed in, reconnect every platform that is switched on and refresh its balance. */
import { create } from "zustand";
import { useStudio } from "./store";
import { mcpDiscover, syncBalance } from "./bridge";
import { detectAdapter, pixmaxStatus, syncCatalog } from "./adapters";
import type { Platform } from "./types";

export type PowerStep = { id: string; name: string; state: "waiting" | "on" | "failed"; note: string };
export const usePower = create<{ busy: boolean; steps: PowerStep[] }>(() => ({ busy: false, steps: [] }));

const platform = (id: string) => useStudio.getState().platforms.find((p) => p.id === id)!;
const patch = (id: string, x: Partial<Platform>) => useStudio.getState().update("platforms", (v) => v.map((p) => (p.id === id ? { ...p, ...x } : p)));

async function connect(p: Platform, say: (note: string) => void): Promise<string> {
  if (p.mode === "cli") {
    if (detectAdapter(p) !== "pixmax") return "";
    if (!(await pixmaxStatus()).loggedIn) throw new Error("Not signed in");
    patch(p.id, { status: "connected", adapter: "pixmax" });
  } else {
    const tools = await mcpDiscover(p);
    patch(p.id, { tools, status: "connected", note: `${tools.length} tools discovered`, balanceSource: tools.some((t) => t.role === "balance") ? "live" : "manual" });
  }
  const credits = await syncBalance(platform(p.id));
  const note = credits === null ? "Connected" : `${credits.toLocaleString()} credits`;
  // new models come out all the time: reload the list twice a day, and keep the old one if that fails
  if (["flow", "vids"].includes(platform(p.id).adapter || "") || Date.now() - (platform(p.id).catalogAt || 0) > 12 * 3600e3) {
    say(`${note} · looking for new models…`);
    await syncCatalog(platform(p.id)).catch(() => 0);
  }
  return `${note} · ${Object.keys(platform(p.id).models).length} models`;
}

export async function powerUp(): Promise<void> {
  if (usePower.getState().busy) return;
  const list = useStudio.getState().platforms.filter((p) => p.enabled && p.mode !== "api" && (p.mcpConfig || p.url || p.command));
  const mark = (id: string, x: Partial<PowerStep>) => usePower.setState((s) => ({ steps: s.steps.map((q) => (q.id === id ? { ...q, ...x } : q)) }));
  usePower.setState({ busy: true, steps: list.map((p) => ({ id: p.id, name: p.name, state: "waiting", note: "Connecting…" })) });
  await Promise.all(
    list.map(async (p) => {
      try {
        mark(p.id, { state: "on", note: await connect(p, (note) => mark(p.id, { state: "on", note })) });
      } catch (e) {
        const note = e instanceof Error ? e.message : String(e);
        patch(p.id, { status: "error", note });
        mark(p.id, { state: "failed", note: /timed out/i.test(note) ? "No answer: approve its sign-in page if one opened, then power up again" : note.slice(0, 160) });
      }
    }),
  );
  usePower.setState({ busy: false });
}

/** Once per browser session, the first time Claude is found signed in. */
export function powerUpOnce() {
  try {
    if (sessionStorage.getItem("fsc-powered")) return;
    sessionStorage.setItem("fsc-powered", "1");
  } catch {
    if (usePower.getState().steps.length) return;
  }
  void powerUp();
}

/** Quiet check every few minutes: re-check connected platforms and retry dropped ones. Ones that need a sign-in wait for you. */
export async function keepConnected(): Promise<void> {
  if (usePower.getState().busy) return;
  const list = useStudio.getState().platforms.filter(
    (p) => p.enabled && p.mode !== "api" && (p.mcpConfig || p.url || p.command) && (p.status === "connected" || (p.status === "error" && !/sign|auth|approve|timed out|401|403/i.test(p.note || ""))),
  );
  if (!list.length) return;
  usePower.setState({ busy: true });
  await Promise.all(
    list.map(async (p) => {
      try {
        await connect(p, () => {});
      } catch (e) {
        patch(p.id, { status: "error", note: e instanceof Error ? e.message : String(e) });
      }
    }),
  );
  usePower.setState({ busy: false });
}
