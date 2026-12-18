import type { Metadata } from "next";
import LetterboxdImport from "./letterboxd-import";
import SiteHeader from "@/app/components/site-header";
export const metadata: Metadata = {
  title: "Import Movie History",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-[1500px] px-5 pt-6 sm:px-8">
        <SiteHeader />
      </div>
      <LetterboxdImport />
    </div>
  );
}
