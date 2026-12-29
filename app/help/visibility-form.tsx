"use client";
import { useEffect, useState } from "react";
import { usePopFile } from "@/app/components/popfile-provider";
import {
  getVisibility,
  setVisibility,
  changeBlock,
  getBlockedMembers,
  type Visibility,
} from "@/lib/profile-store";

export default function VisibilityForm() {
  const { user } = usePopFile();
  return user ? <Settings key={user.id} owner={user.id} /> : null;
}
const labels = {
  hide_profile: "Hide my PopFile",
  hide_journal: "Hide my viewing history",
  hide_watchlist: "Hide my Watchlist",
};
function Settings({ owner }: { owner: string }) {
  const [values, setValues] = useState<Visibility>();
  const [exists, setExists] = useState(false);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    Promise.all([getVisibility(owner), getBlockedMembers(owner)])
      .then(([v, b]) => {
        if (current) {
          setValues(
            v ?? {
              hide_profile: false,
              hide_watchlist: false,
              hide_journal: false,
            },
          );
          setExists(Boolean(v));
          setBlocked(b);
        }
      })
      .catch(() => {
        if (current)
          setNotice("Privacy settings are unavailable. No changes were made.");
      });
    return () => {
      current = false;
    };
  }, [owner]);
  return (
    <section className="rounded-xl bg-slate-900 p-4">
      <h3 className="font-bold">Who can see my activity?</h3>
      <p className="my-3 text-sm">
        Each setting is separate. Your public ratings, discussions, comments and
        reviews remain public. Your username may still appear with past
        activity.
      </p>
      {values && (
        <fieldset disabled={busy}>
          {(Object.keys(labels) as (keyof Visibility)[]).map((k) => (
            <label key={k} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                checked={values[k]}
                onChange={(e) => {
                  setValues({ ...values, [k]: e.target.checked });
                  setNotice("Unsaved changes");
                }}
              />
              {labels[k]}
            </label>
          ))}
          <button
            className="my-2 min-h-11 rounded-xl bg-yellow-400 px-4 font-bold text-black"
            onClick={async () => {
              setBusy(true);
              try {
                await setVisibility(owner, values, exists);
                setExists(true);
                setNotice("Privacy settings saved.");
              } catch {
                setNotice("Could not save. Reload to check your settings.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save privacy settings
          </button>
          {blocked.map((id) => (
            <button
              key={id}
              className="block min-h-11 text-yellow-300"
              onClick={async () => {
                setBusy(true);
                try {
                  await changeBlock(owner, id, false);
                  setBlocked(blocked.filter((b) => b !== id));
                } catch {
                  setNotice("Could not unblock. Try again later.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Unblock member · {id.slice(0, 8)}
            </button>
          ))}
        </fieldset>
      )}
      <p role="status">{notice}</p>
    </section>
  );
}
