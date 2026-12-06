import SiteHeader from "@/components/SiteHeader";
import AutopilotStudio from "@/components/studio/AutopilotStudio";

export const metadata = { title: "Autopilot — Faceless Videos on a Schedule | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="autopilot" promo="app" />
      <main>
        <AutopilotStudio />
      </main>
    </div>
  );
}
