"use client";

import { useEffect, useRef, type ComponentPropsWithoutRef } from "react";

const activeDialogs: HTMLElement[] = [];
const controls = "a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable=true]";

function focusable(panel: HTMLElement) {
  return [...panel.querySelectorAll<HTMLElement>(controls)].filter(element =>
    !element.matches(":disabled,[tabindex='-1']") && !element.closest("[inert]") && element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden");
}

type Props = ComponentPropsWithoutRef<"div"> & {
  as?: "div" | "section";
  onDismiss: () => void;
};

export default function ModalSurface({ as: Element = "div", onDismiss, ...props }: Props) {
  const ref = useRef<HTMLElement>(null);
  const dismiss = useRef(onDismiss);
  useEffect(() => { dismiss.current = onDismiss; }, [onDismiss]);

  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const trigger = document.activeElement;
    activeDialogs.push(panel);
    const isTop = () => activeDialogs.at(-1) === panel && !document.querySelector("dialog[open]");
    const first = () => panel.querySelector<HTMLElement>("[data-dialog-focus]") ?? focusable(panel)[0] ?? panel;
    const frame = requestAnimationFrame(() => { if (isTop()) first().focus(); });
    function keydown(event: KeyboardEvent) {
      if (!isTop() || event.defaultPrevented) return;
      if (event.key === "Escape" && (event.target as HTMLElement | null)?.closest("details[open]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss.current();
      } else if (event.key === "Tab") {
        const active = document.activeElement;
        const targets = focusable(panel!);
        const edge = event.shiftKey ? targets[0] : targets.at(-1);
        if (active === edge || !targets.includes(active as HTMLElement)) {
          event.preventDefault();
          (event.shiftKey ? targets.at(-1) : targets[0])?.focus();
        }
      }
    }
    function focusin(event: FocusEvent) {
      if (isTop() && !panel?.contains(event.target as Node)) first().focus();
    }
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin);
      const index = activeDialogs.indexOf(panel);
      const wasTop = activeDialogs.at(-1) === panel;
      if (index >= 0) activeDialogs.splice(index, 1);
      if (wasTop && trigger instanceof HTMLElement && trigger.isConnected &&
          (document.activeElement === document.body || panel.contains(document.activeElement))) trigger.focus();
    };
  }, []);

  return <Element {...props} ref={node => { ref.current = node; }} role="dialog" aria-modal="true" tabIndex={-1} />;
}
