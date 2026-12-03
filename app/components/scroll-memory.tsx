"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const SCROLL_MEMORY_KEY = "popscore-home-scroll";

type ScrollMemory = {
  path: string;
  y: number;
  shelf?: { id: string; x: number };
};

function pathKey(href: string) {
  const url = new URL(href, window.location.origin);
  url.searchParams.sort();
  return url.pathname + url.search;
}

function readMemory(): ScrollMemory | null {
  try {
    return JSON.parse(sessionStorage.getItem(SCROLL_MEMORY_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function MovieDetailsClose({ href, className }: { href: string; className: string }) {
  const router = useRouter();

  return (
    <Link href={href} aria-label="Close movie details" className={className} onNavigate={event => {
      if (readMemory()?.path !== pathKey(href)) return;
      event.preventDefault();
      router.push(href, { scroll: false });
    }}>
      X
    </Link>
  );
}

export default function ScrollMemory() {
  useEffect(() => {
    const memory = readMemory();
    let stopRestoring: (() => void) | undefined;
    if (memory?.path === pathKey(window.location.href)) {
      // Client-loaded shelves can be shorter than the saved offset on first paint.
      const observer = new ResizeObserver(() => restore());
      const timeout = window.setTimeout(() => restore(true), 10000);
      const frame = window.requestAnimationFrame(() => restore());
      stopRestoring = () => {
        observer.disconnect();
        window.clearTimeout(timeout);
        window.cancelAnimationFrame(frame);
        window.removeEventListener("wheel", stop);
        window.removeEventListener("touchstart", stop);
        window.removeEventListener("keydown", stop);
      };
      function stop() {
        sessionStorage.removeItem(SCROLL_MEMORY_KEY);
        stopRestoring?.();
      }
      function restore(force = false) {
        if (!memory) return;
        const shelf = memory.shelf && document.getElementById(memory.shelf.id);
        const enoughHeight = document.documentElement.scrollHeight - window.innerHeight >= memory.y - 1;
        const shelfReady = !memory.shelf || (shelf && shelf.scrollWidth - shelf.clientWidth >= Math.abs(memory.shelf.x) - 1);
        if (!force && (!enoughHeight || !shelfReady)) return;
        stop();
        if (shelf && memory.shelf) shelf.scrollTo({ left: memory.shelf.x, behavior: "instant" });
        window.scrollTo({ top: memory.y, behavior: "instant" });
      }
      observer.observe(document.body);
      window.addEventListener("wheel", stop, { passive: true });
      window.addEventListener("touchstart", stop, { passive: true });
      window.addEventListener("keydown", stop);
    }
    const rememberScroll = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Element) || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
        return;
      }

      const link = target.closest("[data-remember-scroll]");

      if (!link) {
        return;
      }

      const shelf = link.closest<HTMLElement>(".home-scroll[id]");
      const memory: ScrollMemory = {
        path: pathKey(window.location.href),
        y: window.scrollY,
        shelf: shelf ? { id: shelf.id, x: shelf.scrollLeft } : undefined,
      };

      window.sessionStorage.setItem(SCROLL_MEMORY_KEY, JSON.stringify(memory));
    };

    document.addEventListener("click", rememberScroll);

    return () => {
      stopRestoring?.();
      document.removeEventListener("click", rememberScroll);
    };
  }, []);

  return null;
}
