import type { Metadata } from "next";
import Link from "next/link";
import ScrollMemory from "@/app/components/scroll-memory";
import StreamingBrowser from "@/app/streaming/streaming-browser";

export const metadata: Metadata = {
  title: "Now Streaming",
  description: "See up to 50 popular movies included with streaming subscriptions, with recent digital releases first.",
  alternates: { canonical: "/now-streaming" },
};

export default function NowStreamingPage() {
  return (
    <main className="min-h-screen bg-background px-5 py-6 text-foreground sm:px-8">
      <ScrollMemory />
      <div className="mx-auto max-w-[1500px]">
        <Link href="/#trending" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-yellow-300 hover:text-yellow-200">
          <span aria-hidden="true">←</span> Back to PopScore Movies
        </Link>
        <h1 className="mt-3 text-3xl font-black sm:text-5xl">Now Streaming</h1>
        <p className="mb-8 mt-3 text-slate-300">Browse up to 50 popular movies included with a subscription, with recent digital releases first.</p>
        <StreamingBrowser returnTo="/now-streaming" />
        <p className="mt-8 text-xs leading-6 text-slate-400">Catalogs vary by country and subscription plan and may change. Confirm availability with your service.</p>
      </div>
    </main>
  );
}
