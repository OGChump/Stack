"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { isIOSHomeScreenApp } from "@/lib/stackViewport";

export default function StackPwa() {
  useLayoutEffect(() => {
    if (isIOSHomeScreenApp()) document.documentElement.dataset.stackIosApp = "1";
    return () => { delete document.documentElement.dataset.stackIosApp; };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !window.isSecureContext ||
        !("serviceWorker" in navigator)) return;

    // Check for worker updates after a suspended Home Screen app resumes.
    // Never reload a page automatically: it might contain unsaved edits.
    let registration: ServiceWorkerRegistration | undefined;
    let stopped = false;
    let lastChecked = 0;
    const checkForUpdate = () => {
      if (!registration || document.visibilityState !== "visible" ||
          Date.now() - lastChecked < 30_000) return;
      lastChecked = Date.now();
      void registration.update().catch(() => {});
    };

    // No library, session, or API responses are cached by this worker.
    void navigator.serviceWorker.register("/stack-sw.js", {
      scope: "/",
      updateViaCache: "none",
    }).then((worker) => {
      if (stopped) return;
      registration = worker;
      checkForUpdate();
    }).catch((error: unknown) => {
      console.warn("Stack offline screen unavailable:", error);
    });
    window.addEventListener("pageshow", checkForUpdate);
    window.addEventListener("focus", checkForUpdate);
    document.addEventListener("visibilitychange", checkForUpdate);
    return () => {
      stopped = true;
      window.removeEventListener("pageshow", checkForUpdate);
      window.removeEventListener("focus", checkForUpdate);
      document.removeEventListener("visibilitychange", checkForUpdate);
    };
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
      <summary className="cursor-pointer min-h-[36px] flex items-center font-medium">
        Install Stack on your iPhone
      </summary>
      <ol className="list-decimal pl-5 space-y-2 pb-2 text-xs leading-5">
        <li>Open this site in Safari.</li>
        <li>Tap Share, then Add to Home Screen.</li>
        <li>Enable Open as Web App if shown, then tap Add.</li>
        <li>Open Stack from your Home Screen and sign in with your Stack email and password or GitHub.</li>
      </ol>
    </details>
  );
}
