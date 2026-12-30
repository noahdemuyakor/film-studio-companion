"use client";
import NextLink from "next/link";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "@/lib/store";
import { useHydrated } from "./Hydrate";
import { ClipCount } from "./studio/shared";
import { accountLabel, uncounted, unitOf } from "@/lib/accounts";
import { syncBalance } from "@/lib/bridge";
import { Rerun } from "./Icons";

// the bar is on the page twice (phone and desktop menus): ask each account for its balance once
const asked: Record<string, number> = {};

/** The chosen platform's own credits (or the total on Auto), with a per-platform breakdown. */
export default function WalletBar({ compact }: { compact?: boolean }) {
  const hydrated = useHydrated();
  const platforms = useStudio((s) => s.platforms);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, []);
  const live = platforms.filter((p) => p.enabled);
  const total = live.filter((p) => unitOf(p) === "cr").reduce((a, p) => a + p.balance, 0);
  const lock = useStudio((s) => (s.routeMode === "lock" ? s.lockPlatform : ""));
  const payer = platforms.find((p) => p.id === lock);
  const ready = hydrated && payer?.enabled && payer.status === "connected" ? `${payer.id}|${payer.account || ""}` : "";
  // choosing a platform reads its real balance
  useEffect(() => {
    if (!ready || Date.now() - (asked[ready] || 0) < 30000) return;
    asked[ready] = Date.now();
    const pf = useStudio.getState().platforms.find((p) => p.id === ready.split("|")[0]);
    if (pf) syncBalance(pf);
  }, [ready]);
  return (
    <div ref={ref} className="relative">
      <button
        aria-label="Studio wallet"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`h-6 px-2 rounded-6 bg-panel-2 flex items-center gap-1.5 text-12 font-semibold tabular-nums ${compact ? "" : ""}`}
      >
        <span className="w-2 h-2 rounded-full bg-lime" />
        {hydrated && payer ? (
          <>
            <span className="max-w-[90px] truncate text-w60">{payer.name}</span> {uncounted(payer) ? "clips: not set" : `${payer.balance.toLocaleString()} ${unitOf(payer)}`}
          </>
        ) : (
          <>{hydrated ? total.toLocaleString() : "—"} cr</>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-8 w-[300px] rounded-16 bg-pop border border-w10 p-3 shadow-2xl z-50">
          <div className="flex items-center justify-between">
            <p className="text-14 font-semibold">Studio Wallet</p>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await Promise.all(useStudio.getState().platforms.filter((p) => p.enabled && p.status === "connected").map(syncBalance));
                setBusy(false);
              }}
              className="text-12 text-w60 flex items-center gap-1"
            >
              <Rerun size={12} className={busy ? "spin" : ""} /> Sync live
            </button>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {live.map((p) => (
              <li key={p.id} className={`flex items-center gap-2 text-12 h-7 px-1.5 -mx-1.5 rounded-6 ${p.id === lock ? "bg-w10" : ""}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${p.status === "connected" ? "bg-lime" : p.status === "error" ? "bg-pink" : "bg-w30"}`} />
                <span className="flex-1 truncate">{p.name}{accountLabel(p) ? ` (${accountLabel(p)})` : ""}{p.id === lock ? " · paying" : ""}</span>
                <span className="text-w40">{p.balanceSource === "live" ? "live" : p.sample ? "sample" : "set by you"}</span>
                <span className="w-[72px] text-right tabular-nums font-semibold">{uncounted(p) ? "not set" : `${p.balance.toLocaleString()} ${unitOf(p)}`}</span>
              </li>
            ))}
          </ul>
          {live.filter(uncounted).map((p) => (
            <div key={p.id} className="mt-2">
              <ClipCount platform={p} />
            </div>
          ))}
          <NextLink href="/settings/#platforms" className="mt-3 h-8 rounded-8 bg-w10 text-12 font-semibold flex items-center justify-center">
            Manage platforms & wallets
          </NextLink>
        </div>
      )}
    </div>
  );
}
