"use client";
/** Several sign-ins per platform. The bridge keeps each one's sign-in apart; the app keeps what belongs to it (balance, project, models). */
import { bridgeHeaders } from "./bridge";
import { useStudio } from "./store";
import type { Platform, PlatformAccount } from "./types";
import { uid } from "./util";

const find = (id: string) => useStudio.getState().platforms.find((p) => p.id === id)!;
const patch = (id: string, x: Partial<Platform>) => useStudio.getState().update("platforms", (v) => v.map((p) => (p.id === id ? { ...p, ...x } : p)));

export const accountsOf = (p: Platform): PlatformAccount[] => (p.accounts?.length ? p.accounts : [{ id: "", label: "Account 1" }]);
export const accountLabel = (p: Platform) => (accountsOf(p).length > 1 ? accountsOf(p).find((a) => a.id === (p.account || ""))?.label || "" : "");

/** what this platform counts in: Google Vids gives a number of clips a month, the others have credits */
export const unitOf = (p?: Platform) => (p?.adapter === "vids" || p?.id === "pf_vids" ? "clips" : "cr");

const keep = (p: Platform): Partial<Platform> => ({ balance: p.balance, balanceSource: p.balanceSource, allotment: p.allotment, tokenEnc: p.tokenEnc, adapterConfig: p.adapterConfig, models: p.models, nativeModels: p.nativeModels, catalogAt: p.catalogAt, status: p.status });

/** Vids can't report how many clips are left, so until a number is typed in, the count is unknown, not zero. */
export const uncounted = (p: Platform) => unitOf(p) === "clips" && !p.allotment && !p.balance && p.balanceSource === "manual";

/** A number the person typed; it is also the month's allotment, so counting down to 0 stays 0. */
export function setClipCount(pfId: string, n: number) {
  const clips = Math.max(0, Math.floor(n));
  const p = find(pfId);
  patch(pfId, { balance: clips, allotment: Math.max(p.allotment, clips), balanceSource: "manual", sample: false });
}

/** Puts the current account away and brings another one back. Connect afterwards. */
export function switchAccount(pfId: string, to: string) {
  const p = find(pfId);
  const list = accountsOf(p).map((a) => (a.id === (p.account || "") ? { ...a, saved: keep(p) } : a));
  patch(pfId, { ...list.find((a) => a.id === to)?.saved, account: to, accounts: list, status: "disconnected", note: "" });
}

/** A new, empty account: it has its own sign-in, balance and project. */
export async function addAccount(pfId: string): Promise<void> {
  const p = find(pfId);
  if (p.mode === "mcp-stdio" || p.mode === "cli") {
    const r = await fetch(`${useStudio.getState().bridgeUrl}/health`, { headers: await bridgeHeaders() });
    if (!(await r.json()).accounts) throw new Error("Restart the bridge first: the one that's running can't keep accounts apart.");
  }
  const id = uid("a").replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
  const list = accountsOf(p);
  const n = Math.max(0, ...list.map((a) => Number(a.label.match(/^Account (\d+)$/)?.[1] || 0)), list.length) + 1;
  patch(pfId, { accounts: [...list, { id, label: `Account ${n}`, saved: { balance: 0, balanceSource: "manual", allotment: 0, tokenEnc: undefined, adapterConfig: {}, models: p.models, nativeModels: p.nativeModels, catalogAt: 0 } }] });
  switchAccount(pfId, id);
}

export const renameAccount = (p: Platform, label: string) => patch(p.id, { accounts: accountsOf(p).map((a) => (a.id === (p.account || "") ? { ...a, label } : a)) });

/** Forgets an added account and its saved sign-in on this computer. The platform account itself is untouched. */
export async function removeAccount(p: Platform): Promise<void> {
  if (!p.account) return;
  if (p.mode === "mcp-stdio" || p.mode === "cli") {
    const r = await fetch(`${useStudio.getState().bridgeUrl}/accounts/forget`, { method: "POST", headers: { "content-type": "application/json", ...(await bridgeHeaders()) }, body: JSON.stringify({ platform: p.id, account: p.account }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Bridge replied ${r.status}`);
  }
  const gone = p.account;
  switchAccount(p.id, "");
  patch(p.id, { accounts: accountsOf(find(p.id)).filter((a) => a.id !== gone) });
}
