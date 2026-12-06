import SiteHeader from "@/components/SiteHeader";
import CoachStudio from "@/components/studio/CoachStudio";

export const metadata = { title: "AI Coach — Channel, Script and Film Advice | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="coach" promo="app" />
      <main>
        <CoachStudio />
      </main>
    </div>
  );
}
