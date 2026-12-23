"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Native modal dialogs enter the browser's top layer, above fixed navigation,
 * transformed cards and other stacking contexts. Track the visible viewport
 * while the iOS keyboard is open instead of relying on the layout viewport.
 */
export default function StackDialog({
  label,
  onClose,
  sheet = false,
  children,
}: {
  label: string;
  onClose: () => void;
  sheet?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const viewport = window.visualViewport;
    const syncViewport = () => {
      dialog.style.setProperty("--stack-visual-height", `${viewport?.height ?? window.innerHeight}px`);
      dialog.style.setProperty("--stack-visual-width", `${viewport?.width ?? window.innerWidth}px`);
      dialog.style.setProperty("--stack-visual-top", `${viewport?.offsetTop ?? 0}px`);
      dialog.style.setProperty("--stack-visual-left", `${viewport?.offsetLeft ?? 0}px`);
    };
    syncViewport();
    dialog.showModal();
    syncViewport();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={sheet ? "stack-dialog stack-dialog-sheet" : "stack-dialog"}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
        e.stopPropagation();
      }}
    >
      {children}
    </dialog>
  );
}
