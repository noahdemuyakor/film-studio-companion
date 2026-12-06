import SiteHeader from "@/components/SiteHeader";
import FacelessFinder from "@/components/studio/FacelessFinder";

export const metadata = { title: "Faceless Finder — Find and Track YouTube Channels | Film Studio Companion" };

export default function Page() {
  return (
    <div className="min-h-screen bg-ink-2">
      <SiteHeader active="finder" promo="app" />
      <main>
        <FacelessFinder />
      </main>
    </div>
  );
}
