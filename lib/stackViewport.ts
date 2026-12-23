/** WebKit exposes different viewport measurements in Home Screen apps.
 * Use the smallest valid visible/layout measurement rather than a stale full-screen height.
 */
export type StackViewportMetrics = {
  innerWidth: number;
  innerHeight: number;
  clientWidth: number;
  clientHeight: number;
  visualWidth?: number;
  visualHeight?: number;
  offsetTop?: number;
  offsetLeft?: number;
  scale?: number;
};

function smallestPositive(...values: (number | undefined)[]) {
  const usable = values.filter((value): value is number =>
    typeof value === "number" && Number.isFinite(value) && value > 0
  );
  return Math.max(1, Math.floor(usable.length ? Math.min(...usable) : 1));
}

export function installedViewportBounds(
  metrics: StackViewportMetrics,
  {
    typing = false,
    restingHeight = 0,
  }: { typing?: boolean; restingHeight?: number } = {}
) {
  const width = smallestPositive(metrics.innerWidth, metrics.clientWidth, metrics.visualWidth);
  let height = smallestPositive(metrics.innerHeight, metrics.clientHeight, metrics.visualHeight);
  const zoomed = (metrics.scale ?? 1) > 1.01;
  // In an installed iOS web app, WebKit sometimes fails to report the keyboard
  // opening. Keep the scrollable form in a conservative region while typing.
  // Never apply this estimate to Safari tabs or a deliberate pinch zoom.
  if (typing && !zoomed && restingHeight > 0 && height > restingHeight * 0.82) {
    const fraction = width > restingHeight ? 0.5 : 0.56;
    height = Math.min(height, Math.max(120, Math.floor(restingHeight * fraction)));
  }
  // A stale offset can survive keyboard dismissal or an app switch. Only
  // follow the panned visual viewport while typing or during deliberate zoom.
  const top = typing || zoomed ? Math.max(0, metrics.offsetTop ?? 0) : 0;
  const left = zoomed ? Math.max(0, metrics.offsetLeft ?? 0) : 0;
  return { width, height, top, left };
}

export function isIOSHomeScreenApp() {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const ios = /iPhone|iPad|iPod/i.test(nav.userAgent) ||
    (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  return nav.standalone === true ||
    (ios && window.matchMedia("(display-mode: standalone)").matches);
}

export function isTypingControl(element: Element | null) {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly;
  if (element instanceof HTMLInputElement) {
    return !element.disabled && !element.readOnly && element.inputMode !== "none" &&
      ["text", "search", "url", "email", "tel", "password", "number"].includes(element.type);
  }
  return element.isContentEditable;
}
