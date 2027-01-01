import { watchlistAlertPilotEnabled } from "@/lib/watchlist-alert-pilot";
import type { Metadata } from "next";
import SiteHeader from "@/app/components/site-header";
import ScrollMemory from "@/app/components/scroll-memory";
import WatchlistClient from "@/app/watchlist/watchlist-client";

export const metadata: Metadata = {
  title: "Your PopScore Watchlist",
  description: "Your saved PopScore movies.",
  robots: {
    index: false,
    follow: true,
  },
};

export default function WatchlistPage() {
  return (
    <main className="min-h-screen bg-background overflow-hidden text-foreground">
      <ScrollMemory />
      <section className="home-frame relative mx-auto max-w-[1500px] px-5 py-6 sm:px-8">
        <SiteHeader />

        <WatchlistClient alertsEnabled={watchlistAlertPilotEnabled()} />
      </section>
    </main>
  );
}
