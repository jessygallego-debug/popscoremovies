"use client";

import { useState, useTransition } from "react";

export default function CheckServices({ checkAction }: {
  checkAction: () => Promise<string[] | null>;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string[] | null>();
  return (
    <div className="mt-2 text-sm text-slate-300" aria-live="polite">
      {result ? (
        result.length ? <p>Also included with {result.join(", ")}</p> :
          <p>No additional subscription services found.</p>
      ) : (
        <>
          {result === null && <p>Additional listings are unavailable right now.</p>}
          <button type="button" disabled={pending}
            className="min-h-10 font-bold text-yellow-300 hover:underline disabled:opacity-60"
            onClick={event => {
              if (!event.isTrusted || pending || document.visibilityState !== "visible" ||
                  navigator.webdriver || navigator.userActivation?.isActive === false) return;
              start(async () => {
                try { setResult(await checkAction()); }
                catch { setResult(null); }
              });
            }}>
            {pending ? "Checking services…" : result === null ? "Try again" : "Check more services"}
          </button>
        </>
      )}
    </div>
  );
}
