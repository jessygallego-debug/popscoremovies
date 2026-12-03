import type { Metadata } from "next";
import SiteHeader from "@/app/components/site-header";
import ScrollMemory from "@/app/components/scroll-memory";
import StreamingBrowser from "./streaming-browser";

export const metadata: Metadata = { title: "Streaming Picks | PopScore", description: "Find recent and popular movies included with streaming subscriptions.", alternates: { canonical: "/streaming" } };

export default function StreamingPage() {
  return <main className="min-h-screen bg-background px-5 py-6 text-foreground sm:px-8"><div className="mx-auto max-w-[1500px]">
    <ScrollMemory />
    <SiteHeader />
    <section className="py-8"><h1 className="text-3xl font-black sm:text-5xl">Streaming Picks</h1>
      <p className="mt-3 mb-8 text-slate-300">Browse up to 50 popular movies included with a subscription, with recent digital releases first.</p>
      <StreamingBrowser />
      <p className="mt-8 text-xs leading-6 text-slate-400">Catalogs vary by country and subscription plan and may change. Confirm availability with your service.</p>
    </section>
  </div></main>;
}
