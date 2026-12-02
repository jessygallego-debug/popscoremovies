import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 text-center text-foreground">
      <div>
        <h1 className="text-3xl font-black">Page not found</h1>
        <Link href="/" className="mt-5 inline-flex min-h-11 items-center rounded-full bg-yellow-400 px-5 text-sm font-bold text-slate-950 hover:bg-yellow-300">
          Back to PopScore
        </Link>
      </div>
    </main>
  );
}
