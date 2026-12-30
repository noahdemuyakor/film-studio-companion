"use client";
import NextLink from "next/link";
import { useState } from "react";
import { Building, Close, Crown, Logo, Tag } from "./Icons";
import WalletBar from "./WalletBar";
import SideNav, { SideLinks } from "./SideNav";
import AutopilotRunner from "./AutopilotRunner";
import { ClaudeButton, ClaudeDialog } from "./ClaudeSignIn";
import { connectClaude, useClaude } from "@/lib/claudeAuth";
import { useHydrated } from "./Hydrate";
import { useStudio } from "@/lib/store";

/** Real engine status for the top bar: is Claude connected, and do Generate buttons spend real credits? */
function useEngineStatus() {
  const hydrated = useHydrated();
  const connected = useClaude((s) => s.state === "ready" || s.state === "artifact");
  const live = useStudio((s) => s.liveRenders);
  return { hydrated, connected, live };
}

function PromoBar({ slim, noLg }: { slim?: boolean; noLg?: boolean }) {
  const [open, setOpen] = useState(true);
  const { hydrated, connected, live } = useEngineStatus();
  const connecting = useClaude((s) => s.connecting);
  if (!open || !hydrated) return null;
  return (
    <>
      <header
        className={`relative hidden md:block overflow-hidden h-10 ${slim ? "lg:h-5" : ""} ${noLg ? "lg:hidden" : ""}`}
        style={{ background: "linear-gradient(90deg,#5f7d00 0%,#8db600 50%,#5f7d00 100%)" }}
      >
        <div className="flex items-center gap-2 h-10 mx-4">
        <div className="flex items-center gap-2 rounded-8 bg-black/80 h-6 px-2 shrink-0">
          <span className={`w-2 h-2 rounded-full ${connected ? "bg-lime" : "bg-pink"}`} />
          <span className="text-12 font-semibold">{connected ? "Claude connected" : "Claude not connected"}</span>
          <span className="text-12 text-w50">·</span>
          <span className="text-12 font-semibold">{live ? "Live: Generate spends credits" : "Preview: no credits spent"}</span>
        </div>
        <p className="text-14 font-semibold truncate">
          {connected
            ? "The Claude Power Engine plans every shot; you choose which platform's credits pay."
            : "Sign in with Claude to switch on the Power Engine. Your platforms reconnect by themselves."}
        </p>
        <div className="ml-auto flex items-center gap-3 shrink-0">
          {connected ? (
            <NextLink href="/settings/" className="rounded-full bg-white text-dark text-12 font-semibold h-6 px-3 flex items-center">Engine settings</NextLink>
          ) : (
            <button onClick={connectClaude} disabled={connecting} className="rounded-full bg-white text-dark text-12 font-semibold h-6 px-3 flex items-center">
              {connecting ? "Connecting…" : "Connect Claude"}
            </button>
          )}
          <button aria-label="Close status bar" onClick={() => setOpen(false)} className="text-white/80">
            <Close size={16} />
          </button>
        </div>
        </div>
      </header>
      <header className={`${slim ? "hidden" : "flex"} md:hidden bg-lime text-dark-2 text-14 font-semibold leading-[18px] h-[52px]`}>
        <div className="flex items-start gap-2 mx-3 my-2">
          <Tag size={16} className="mt-0.5 shrink-0" />
          {connected ? <span>{`Claude connected · ${live ? "Live renders spend credits" : "Preview mode, no credits spent"}`}</span> : <button onClick={connectClaude} className="text-left underline">{connecting ? "Connecting…" : "Connect Claude to switch on the live Power Engine"}</button>}
        </div>
      </header>
    </>
  );
}

export default function SiteHeader({ active, promo = "none", mobile = "home" }: { active?: string; promo?: "none" | "app" | "slim" | "app-md"; mobile?: "home" | "doc" }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="relative z-40">
      <ClaudeDialog />
      {promo !== "none" && <PromoBar slim={promo === "slim"} noLg={promo === "app-md"} />}
      {/* desktop: the menu is a side panel; this bar only carries status */}
      <SideNav active={active} />
      <header className="hidden lg:flex min-h-9 py-1 items-center justify-end gap-2 text-soft bg-ink">
        <div className="flex items-center gap-3 shrink-0 mr-4 mt-0.5">
          <ClaudeButton />
          <AutopilotRunner />
          <WalletBar />
          <NextLink href="/settings/" className="hidden lg:flex items-center gap-1 h-6 text-14 font-medium text-w30 hover:text-white">
            <Building size={13} /> Enterprise
          </NextLink>
          <NextLink href="/settings/#platforms" className="h-6 px-2 rounded-6 text-14 font-semibold text-lime bg-[#8db60026] flex items-center">Platforms</NextLink>
        </div>
      </header>
      {/* phone */}
      <header className="lg:hidden flex h-[52px] items-center gap-2 bg-ink">
        <button aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} onClick={() => setMenu(!menu)} className="ml-2 w-10 h-10 grid place-items-center rounded-10 hover:bg-w5">
          {menu ? (
            <Close size={20} />
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          )}
        </button>
        <NextLink href="/" className="flex items-center gap-2 shrink-0 min-w-0">
          <Logo size={32} />
          <span className="text-18 font-semibold tracking-tight max-[360px]:hidden">FilmStudio</span>
        </NextLink>
        {mobile === "home" ? (
          <div className="ml-auto mr-4 flex items-center gap-2">
            <NextLink href="/canvas/" aria-label="Canvas" className="w-9 h-9 grid place-items-center">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>
            </NextLink>
            <NextLink href="/ai/video/" className="h-9 px-3 rounded-10 bg-panel-2 flex items-center gap-1.5 text-14 font-semibold max-[400px]:hidden">
              <Crown size={14} className="text-lime" /> Studio
            </NextLink>
            <NextLink href="/short-drama/" className="h-9 px-2.5 rounded-10 bg-lime text-dark-2 text-14 font-semibold flex items-center">New</NextLink>
          </div>
        ) : (
          <div className="ml-auto mr-4 flex items-center gap-2">
            <NextLink href="/settings/" className="h-9 px-3 rounded-10 bg-white text-dark-2 text-14 font-semibold flex items-center">Settings</NextLink>
            <NextLink href="/short-drama/" className="h-9 px-3 rounded-10 bg-lime text-dark-2 text-14 font-semibold flex items-center">New project</NextLink>
          </div>
        )}
      </header>
      {menu && (
        <div className="lg:hidden fixed inset-x-0 top-[52px] bottom-0 z-50 flex">
          <nav aria-label="Main" className="w-[280px] max-w-[85%] h-full overflow-y-auto bg-ink border-r border-w10 py-3">
            <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
              <WalletBar />
              <ClaudeButton />
          <AutopilotRunner />
              <NextLink href="/settings/#platforms" onClick={() => setMenu(false)} className="h-8 px-3 rounded-8 text-13 font-semibold text-lime bg-[#8db60026] flex items-center">Platforms</NextLink>
            </div>
            <SideLinks active={active} onPick={() => setMenu(false)} />
          </nav>
          <button aria-label="Close menu overlay" onClick={() => setMenu(false)} className="flex-1 bg-black/60" />
        </div>
      )}
    </div>
  );
}
