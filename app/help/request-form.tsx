"use client";
import { useState } from "react";
import Link from "next/link";
import { submitMemberRequest } from "@/lib/profile-store";
export default function RequestForm() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const kind =
          new FormData(form, (e.nativeEvent as SubmitEvent).submitter).get(
            "action",
          ) === "delete"
            ? "deletion"
            : "support";
        const subject =
          kind === "deletion"
            ? "Please review my account for deletion."
            : String(new FormData(form).get("details")).trim();
        if (!subject) return setMessage("Describe what you need help with.");
        if (
          kind === "deletion" &&
          !confirm(
            "Request deletion of your PopScore account and associated data?",
          )
        )
          return;
        setBusy(true);
        try {
          await submitMemberRequest(kind, subject);
          setMessage("Request submitted for review.");
          form.reset();
        } catch {
          setMessage(
            "Request not sent. Check that you’re signed in and try again later.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <Link
        className="text-yellow-300"
        href="/profile/edit?mode=signin&returnTo=%2Fhelp"
      >
        Sign in
      </Link>
      <label className="block">
        How can we help?
        <textarea
          className="block w-full rounded-xl bg-slate-900 p-3"
          name="details"
          maxLength={500}
        />
      </label>
      <button
        disabled={busy}
        className="min-h-11 rounded-xl bg-yellow-400 px-4 font-bold text-black"
      >
        Send support request
      </button>
      <button
        disabled={busy}
        name="action"
        value="delete"
        className="ml-3 min-h-11 text-red-300"
      >
        Request account deletion
      </button>

      <p role="status">{message}</p>
    </form>
  );
}
