"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { installedViewportBounds, isIOSHomeScreenApp, isTypingControl } from "@/lib/stackViewport";

/**
 * Native dialogs enter the browser's top layer above the library and dock.
 * Installed iOS apps need conservative viewport bounds and remeasurement
 * after focus, rotation, and resuming from the app switcher.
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

  const backdropStart = useRef<{ x: number; y: number } | null>(null);
  const cancelFromEscape = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const viewport = window.visualViewport;
    const installed = isIOSHomeScreenApp();
    let restingHeight = 0;
    let restingWidth = 0;
    let frame = 0;
    let typingSince = 0;
    let previousHeight = 0;
    let timers: number[] = [];
    let wasTyping = false;
    let releaseTimer = 0;
    let keepTypingUntil = 0;

    const syncViewport = () => {
      const inputFocused = dialog.contains(document.activeElement) && isTypingControl(document.activeElement);
      const typing = installed && (inputFocused || (wasTyping && Date.now() < keepTypingUntil));
      if (typing && !wasTyping) typingSince = Date.now();
      const metrics = {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        clientWidth: document.documentElement.clientWidth,
        clientHeight: document.documentElement.clientHeight,
        visualWidth: viewport?.width,
        visualHeight: viewport?.height,
        offsetTop: viewport?.offsetTop,
        offsetLeft: viewport?.offsetLeft,
        scale: viewport?.scale,
      };
      const visible = installedViewportBounds(metrics);
      // Relearn the rest height after rotation, but not while the keyboard
      // is shrinking the viewport or while zoomed.
      if (installed && (viewport?.scale ?? 1) <= 1.01) {
        if (!restingHeight || Math.abs(visible.width - restingWidth) > 40) {
          restingHeight = visible.height;
          restingWidth = visible.width;
        } else if (!typing && !wasTyping) {
          restingHeight = visible.height;
        }
      }
      const bounds = installed
        ? installedViewportBounds(metrics, { typing, restingHeight: Date.now() - typingSince >= 400 ? restingHeight : 0 })
        : {
          height: viewport?.height ?? window.innerHeight,
          width: viewport?.width ?? window.innerWidth,
          top: viewport?.offsetTop ?? 0,
          left: viewport?.offsetLeft ?? 0,
        };
      dialog.dataset.stackIosApp = installed ? "1" : "0";
      dialog.dataset.stackTyping = typing ? "1" : "0";
      dialog.style.setProperty("--stack-visual-height", `${bounds.height}px`);
      dialog.style.setProperty("--stack-visual-width", `${bounds.width}px`);
      dialog.style.setProperty("--stack-visual-top", `${bounds.top}px`);
      dialog.style.setProperty("--stack-visual-left", `${bounds.left}px`);
      if (installed && typing && inputFocused && bounds.height !== previousHeight) {
        const field = document.activeElement;
        const body = field?.closest(".stack-dialog-body");
        if (field && body && body.clientHeight > 0) {
          const box = body.getBoundingClientRect();
          const rect = field.getBoundingClientRect();
          if (rect.bottom < box.top || rect.top > box.bottom - 24) {
            body.scrollTop += rect.top - box.top - 12;
          }
        }
      }
      previousHeight = bounds.height;
      wasTyping = typing;
    };

    const settleViewport = () => {
      syncViewport();
      if (!installed) return;
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      frame = window.requestAnimationFrame(syncViewport);
      timers = [80, 300, 650].map((delay) => window.setTimeout(syncViewport, delay));
    };

    // Blur can happen before a Save tap's click event. Do not move the
    // top action row until the click has been dispatched.
    const onFocusOut = () => {
      if (!installed) return;
      keepTypingUntil = Date.now() + 180;
      window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(settleViewport, 200);
    };

    syncViewport();
    const trigger=document.activeElement?.closest(".stack-poster-card, .library-tools button");
    if(trigger){
      const box=trigger.getBoundingClientRect();
      dialog.style.setProperty("--origin", (box.left+box.width/2)+"px "+(box.top+box.height/2)+"px");
    }
    dialog.showModal();
    settleViewport();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", settleViewport);
    window.addEventListener("pageshow", settleViewport);
    window.addEventListener("focus", settleViewport);
    window.addEventListener("orientationchange", settleViewport);
    document.addEventListener("visibilitychange", settleViewport);
    dialog.addEventListener("focusin", settleViewport);
    dialog.addEventListener("focusout", onFocusOut);
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", settleViewport);
      window.removeEventListener("pageshow", settleViewport);
      window.removeEventListener("focus", settleViewport);
      window.removeEventListener("orientationchange", settleViewport);
      document.removeEventListener("visibilitychange", settleViewport);
      dialog.removeEventListener("focusin", settleViewport);
      dialog.removeEventListener("focusout", onFocusOut);
      window.clearTimeout(releaseTimer);
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={sheet ? "stack-dialog stack-dialog-sheet" : "stack-dialog"}
      aria-label={label}
      onKeyDown={(e) => { cancelFromEscape.current = e.key === "Escape"; }}
      onKeyUp={() => { cancelFromEscape.current = false; }}
      onPointerDownCapture={(e) => {
        cancelFromEscape.current = false;
        backdropStart.current = e.target === e.currentTarget &&
          e.currentTarget.dataset.stackTyping !== "1" && e.isPrimary && e.button === 0
          ? { x: e.clientX, y: e.clientY } : null;
      }}
      onPointerCancel={() => { backdropStart.current = null; }}
      onCancel={(e) => {
        e.preventDefault();
        if (e.currentTarget.dataset.stackIosApp !== "1" || cancelFromEscape.current) onClose();
        cancelFromEscape.current = false;
      }}
      onClick={(e) => {
        // iOS can retarget a field tap to the backdrop as the keyboard opens.
        const start = backdropStart.current;
        backdropStart.current = null;
        if (start && e.target === e.currentTarget &&
            Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) onClose();
        e.stopPropagation();
      }}
    >
      {children}
    </dialog>
  );
}
