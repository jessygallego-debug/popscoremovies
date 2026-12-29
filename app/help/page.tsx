import VisibilityForm from "./visibility-form";
import Link from "next/link";
import RequestForm from "./request-form";

export default function Help() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-5 py-10 leading-7 text-slate-200">
      <Link href="/" className="font-bold text-yellow-300">
        ← PopScore
      </Link>
      <h1 className="text-3xl font-black">Help & account settings</h1>
      <h2 id="privacy" className="text-xl font-bold">
        Privacy & visibility
      </h2>
      <p>
        Supabase handles account sign-in and stores profile and movie activity.
        Your PopFile, viewing history and Watchlist are public by default. You
        can hide each one below. Scores, reviews and discussions remain public.
        Keep sensitive information out of public fields. This site uses Vercel
        Analytics. Rating drafts can be resumed on your device for up to 24 hours
        before expiring.
      </p>
      <VisibilityForm />
      <h2 id="terms" className="text-xl font-bold">
        Community guidelines
      </h2>
      <p>
        Share content you have permission to post. Avoid harassment,
        impersonation and spam. Streaming availability varies by region and can
        change. Check with your provider before paying.
      </p>
      <h2 id="credits" className="text-xl font-bold">
        Credits & data sources
      </h2>
      <p>
        This product uses the TMDB API but is not endorsed or certified by TMDB.
        Streaming information includes JustWatch data via TMDB and supplemental
        listings from Movie of the Night.
      </p>
      <h2 id="support" className="text-xl font-bold">
        Support & account deletion
      </h2>
      <p>
        Sign in to request help. Deletion requests require manual identity
        verification. Sending a request leaves your data intact pending review.
        Never include a password.
      </p>
      <RequestForm />
    </main>
  );
}
