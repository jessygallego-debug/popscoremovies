import type { Metadata } from "next";
import SiteHeader from "@/app/components/site-header";
import ScrollMemory from "@/app/components/scroll-memory";
import "@/app/components/home-discovery.css";
import StreamingPicks from "./streaming-picks";

export const metadata: Metadata = { title: "Streaming Picks | PopScore", description: "Browse streaming subscriptions and find Tonight picks by country, service and runtime.", alternates: { canonical: "/streaming" } };

export default function StreamingPage() {
  return <main className="min-h-screen bg-background px-5 py-6 text-foreground sm:px-8"><div className="home-frame mx-auto max-w-[1500px]">
    <ScrollMemory />
    <SiteHeader />
    <section className="py-5 sm:py-6"><h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Streaming <span className="text-yellow-400">Picks</span></h1>
      <p className="mb-5 mt-1 text-sm text-slate-300 sm:text-base">Discover what to watch across your favorite streaming services.</p>
      <StreamingPicks />
      <p className="mt-8 text-xs leading-6 text-slate-400">Catalogs vary by country and subscription plan and may change. Confirm availability with your service.</p>
    </section>
  </div></main>;
}
