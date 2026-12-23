"use client";

import { useEffect, useState } from "react";

export default function StackPwa() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !window.isSecureContext ||
        !("serviceWorker" in navigator)) return;

    // No library, session, or API responses are cached by this worker.
    void navigator.serviceWorker.register("/stack-sw.js", {
      scope: "/",
      updateViaCache: "none",
    }).catch((error: unknown) => {
      console.warn("Stack offline screen unavailable:", error);
    });
  }, []);

  return null;
}

export function StackInstallHelp() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setShow(ios && !standalone);
  }, []);

  if (!show) return null;

  return (
    <details className="rounded-xl border border-white/10 px-3 py-2 text-sm text-neutral-300">
      <summary className="cursor-pointer min-h-[36px] py-2 font-medium">
        Install Stack on your iPhone
      </summary>
      <ol className="list-decimal pl-5 space-y-2 pb-2 text-xs leading-5">
        <li>Open this site in Safari.</li>
        <li>Tap Share, then Add to Home Screen.</li>
        <li>Enable Open as Web App if shown, then tap Add.</li>
        <li>Open Stack from your Home Screen and sign in with your existing GitHub account.</li>
      </ol>
    </details>
  );
}
