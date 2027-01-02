"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { isTypingControl,isIOSHomeScreenApp } from "@/lib/stackViewport";

export default function StackPwa({build}:{build?:string}) {
  useEffect(()=>{
    let settle=0;
    const adjust=()=>{
      clearTimeout(settle);
      settle=window.setTimeout(()=>{
        const input=document.activeElement;
        const typing=isTypingControl(input);
        document.documentElement.dataset.typing=typing?"1":"0";
        if(!typing||!input||input.closest("dialog")||innerWidth>=640)return;
        const vv=window.visualViewport, box=input.getBoundingClientRect();
        const top=vv?.offsetTop??0;
        if(box.bottom>top+(vv?.height??innerHeight)-12||box.top<top)input.scrollIntoView({block:"center",behavior:"instant"});
      },100);
    };
    document.addEventListener("focusin",adjust);
    document.addEventListener("focusout",adjust);
    visualViewport?.addEventListener("resize",adjust);
    return ()=>{clearTimeout(settle);document.removeEventListener("focusin",adjust);document.removeEventListener("focusout",adjust);visualViewport?.removeEventListener("resize",adjust);delete document.documentElement.dataset.typing};
  },[]);
  useEffect(()=>{
    if(!build||!(isIOSHomeScreenApp()||matchMedia("(display-mode: standalone)").matches))return;
    let stopped=false,last=0;
    async function check(){
      if(document.hidden||!navigator.onLine||Date.now()-last<30000)return;
      last=Date.now();
      try{
        const response=await fetch("/api/stack-version",{cache:"no-store",signal:AbortSignal.timeout(8000)});
        if(!response.ok)return;
        const next=(await response.json()).build;
        if(!stopped&&typeof next==="string"&&next&&next!==build&&!document.hidden){
          if(sessionStorage.getItem("stack-last-update")===next)return;
          window.dispatchEvent(new CustomEvent("stack-update",{detail:next}));
        }
      }catch{ /* Retry on resume. */ }
    }
    const timer=setInterval(check,300000);
    document.addEventListener("visibilitychange",check);window.addEventListener("pageshow",check);window.addEventListener("online",check);
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener("visibilitychange",check);window.removeEventListener("pageshow",check);window.removeEventListener("online",check)};
  },[build]);
  useLayoutEffect(() => {
    if (isIOSHomeScreenApp()) document.documentElement.dataset.stackIosApp = "1";
    return () => { delete document.documentElement.dataset.stackIosApp; };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !window.isSecureContext ||
        !("serviceWorker" in navigator)) return;

    // Check for worker updates after a suspended Home Screen app resumes.
    // Worker activation never interrupts editing.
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
