/**
 * 阻止浏览器把“触摸并保持”识别为原生长按（上下文菜单/长按触觉反馈）。
 *
 * 只在需要持续按住的操作面上绑定：用非被动 touchstart 取消浏览器默认
 * 手势。Pointer Events 仍然照常触发，所以轨道击拍和屏幕琴键不受影响。
 */
export function suppressNativeLongPress(
  element: HTMLElement | null,
  shouldSuppress: (target: EventTarget | null) => boolean = () => true
): () => void {
  if (!element) return () => {};
  const onTouchStart = (event: TouchEvent) => {
    if (!shouldSuppress(event.target)) return;
    if (event.cancelable) event.preventDefault();
  };
  element.addEventListener("touchstart", onTouchStart, { passive: false });
  return () => element.removeEventListener("touchstart", onTouchStart);
}
