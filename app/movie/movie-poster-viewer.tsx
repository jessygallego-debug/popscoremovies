"use client";

import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";

export default function MoviePosterViewer({
  children,
  src,
  title,
}: {
  children: ReactNode;
  src: string;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label={`View full-size poster for ${title}`}
        aria-haspopup="dialog"
        className="relative block aspect-[2/3] w-full overflow-hidden rounded-lg bg-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-300"
        onClick={() => {
          setOpened(true);
          dialog.current?.showModal();
        }}
      >
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-label={`${title} poster`}
        className="fixed inset-0 m-auto max-h-[100dvh] max-w-[calc(100vw-2rem)] overflow-auto rounded-xl bg-gray-950 p-3 text-white backdrop:bg-black/85"
      >
        <form method="dialog" className="mb-2 flex justify-end">
          <button autoFocus className="min-h-11 rounded-lg border border-white/25 px-4 text-sm font-bold hover:bg-white/10">
            Close poster
          </button>
        </form>
        {opened ? (
          <Image
            src={src}
            alt={`${title} movie poster`}
            width={800}
            height={1200}
            unoptimized
            className="mx-auto h-auto max-h-[calc(100dvh-6rem)] w-auto max-w-full rounded-md object-contain"
          />
        ) : null}
      </dialog>
    </>
  );
}
