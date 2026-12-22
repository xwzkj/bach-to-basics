import { afterEach, describe, expect, it, vi } from "vitest";
import { preventMouseContextMenu } from "../utils/contextMenu";

function contextMenuEvent(pointerType?: string, firesTouchEvents?: boolean) {
  const preventDefault = vi.fn();
  const event = {
    nativeEvent: {
      pointerType,
      sourceCapabilities: firesTouchEvents === undefined ? undefined : { firesTouchEvents },
    },
    preventDefault,
  } as unknown as Parameters<typeof preventMouseContextMenu>[0];
  return { event, preventDefault };
}

describe("preventMouseContextMenu", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("blocks the browser menu for a desktop mouse right-click", () => {
    const { event, preventDefault } = contextMenuEvent("mouse");
    preventMouseContextMenu(event);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("lets touch long-press through so Chrome Android does not vibrate", () => {
    const { event, preventDefault } = contextMenuEvent("touch");
    preventMouseContextMenu(event);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("recognizes touch from source capabilities when pointerType is absent", () => {
    const { event, preventDefault } = contextMenuEvent(undefined, true);
    preventMouseContextMenu(event);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("never blocks on a primary coarse-pointer device, even for a mouse-shaped event", () => {
    vi.stubGlobal("window", {
      matchMedia: () => ({ matches: true }),
    });
    const { event, preventDefault } = contextMenuEvent("mouse");
    preventMouseContextMenu(event);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("never blocks on any touch-capable device, even if the primary pointer looks fine", () => {
    vi.stubGlobal("window", {
      ontouchstart: null,
      matchMedia: () => ({ matches: false }),
    });
    const { event, preventDefault } = contextMenuEvent("mouse");
    preventMouseContextMenu(event);
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
