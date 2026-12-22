import type { MouseEvent as ReactMouseEvent } from "react";

type NativeContextMenu = MouseEvent & {
  pointerType?: string;
  sourceCapabilities?: { firesTouchEvents?: boolean } | null;
};

/**
 * 只拦截桌面鼠标的右键菜单。触屏/触控笔长按也会触发 contextmenu，而
 * 此时调用 preventDefault 会激活 Chrome Android 的长按震动反馈；菜单本身
 * 已由 CSS 的 touch-callout / user-select / touch-action 抑制。
 */
export function preventMouseContextMenu(event: ReactMouseEvent<HTMLElement>) {
  const native = event.nativeEvent as NativeContextMenu;
  // 任何触摸设备都不拦：即使某些 WebView 没给出 pointerType，或接了指纹鼠标，
  // 也不调用会触发 Chrome Android / Edge Android 长按震动的那次 preventDefault。
  const touchDevice =
    typeof window !== "undefined" &&
    ("ontouchstart" in window ||
      window.matchMedia?.("(pointer: coarse)")?.matches ||
      (typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0));
  const fromTouch =
    touchDevice ||
    native.pointerType === "touch" ||
    native.pointerType === "pen" ||
    native.sourceCapabilities?.firesTouchEvents === true;
  if (fromTouch) return;
  event.preventDefault();
}
