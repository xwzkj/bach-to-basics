import { memo, useEffect, useMemo, useRef, useState } from "react";
import bravuraUrl from "@coderline/alphatab/font/Bravura.woff2?url";
import type { AlphaTabApi } from "@coderline/alphatab";
import {
  buildRhythmAlphaTex,
  rhythmStaffBarsPerPage,
  rhythmStaffPage,
} from "../../sightreading/rhythmScore";
import type { Meter, RhythmEvent } from "../../sightreading/rhythm";

interface RhythmStaffProps {
  meter: Meter;
  /** Every bar of the exercise, or null while no round is active. */
  bars: readonly (readonly RhythmEvent[])[] | null;
  current?: { bar: number; index: number } | null;
  pitched: boolean;
  dynamics: boolean;
}

interface MarkerBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const EMPTY_BAR: RhythmEvent[] = [];

/** 与主页共用的 AlphaTab；这里只做静态谱表，不启用播放器。 */
const SCORE_SETTINGS = {
  core: {
    engine: "svg",
    logLevel: 0,
    enableLazyLoading: false,
    useWorkers: false,
    fontDirectory: null,
    smuflFontSources: new Map([[2, bravuraUrl]]),
  },
  display: {
    layoutMode: 0,
    staveProfile: 0,
    scale: 1,
    stretchForce: 0.6,
    justifyLastSystem: true,
    padding: [2],
    resources: {
      mainGlyphColor: "#1b2437",
      secondaryGlyphColor: "#1b2437",
    },
  },
  player: {
    enablePlayer: false,
    enableCursor: false,
  },
} as const;

function RhythmStaffImpl({ meter, bars, current, pitched, dynamics }: RhythmStaffProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<AlphaTabApi | null>(null);
  const requestedKeyRef = useRef("");
  const [width, setWidth] = useState(0);
  const [epoch, setEpoch] = useState(0);
  const [renderedKey, setRenderedKey] = useState("");
  const [renderTick, setRenderTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [marker, setMarker] = useState<MarkerBox | null>(null);

  const columns = rhythmStaffBarsPerPage(width);
  const totalBars = bars?.length ?? 0;
  const page = rhythmStaffPage(totalBars, columns, current?.bar);
  const pageCount = page.count;

  const displayBars = useMemo(() => {
    if (bars && bars.length > 0) return bars.slice(page.start, page.start + page.count);
    return Array.from({ length: pageCount }, () => EMPTY_BAR);
  }, [bars, page.start, page.count, pageCount]);

  const tex = useMemo(
    () =>
      buildRhythmAlphaTex({
        meter,
        bars: displayBars,
        pitched,
        dynamics,
      }),
    [meter, displayBars, pitched, dynamics]
  );

  // Measure the staff width: it decides whether one, two or more bars fit.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // AlphaTab owns the inner canvas; React controls the page and the yellow marker.
  useEffect(() => {
    let disposed = false;
    void import("@coderline/alphatab")
      .then(({ AlphaTabApi: Api }) => {
        if (disposed || !hostRef.current) return;
        try {
          const api = new Api(hostRef.current, SCORE_SETTINGS as never);
          apiRef.current = api;
          api.error.on(() => setFailed(true));
          api.renderFinished.on(() => {
            setFailed(false);
            setRenderedKey(requestedKeyRef.current);
            setRenderTick((value) => value + 1);
          });
          setEpoch((value) => value + 1);
        } catch {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      try {
        apiRef.current?.destroy();
      } catch {
        /* 卸载不影响页面其余部分。 */
      }
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    try {
      api.settings.display.barsPerRow = displayBars.length;
      requestedKeyRef.current = tex;
      api.tex(tex);
    } catch {
      // 解析错误通常由 AlphaTab 的 error 事件上报；同步异常也转到下一帧标记。
      queueMicrotask(() => setFailed(true));
    }
  }, [tex, epoch, displayBars.length]);

  const currentBar = current?.bar;
  const currentIndex = current?.index;
  useEffect(() => {
    const hide = () => setMarker((previous) => (previous === null ? previous : null));
    const api = apiRef.current;
    if (
      !api ||
      epoch === 0 ||
      renderedKey !== tex ||
      !bars ||
      bars.length === 0 ||
      currentBar === undefined ||
      currentIndex === undefined ||
      currentIndex < 0
    ) {
      hide();
      return;
    }

    const relativeBar = currentBar - page.start;
    if (relativeBar < 0 || relativeBar >= pageCount) {
      hide();
      return;
    }

    const master = api.boundsLookup?.findMasterBarByIndex(relativeBar);
    const beat = master?.bars[0]?.beats[currentIndex];
    const staff = master?.lineAlignedBounds;
    const wrapRect = wrapRef.current?.getBoundingClientRect();
    const hostRect = hostRef.current?.getBoundingClientRect();
    if (!master || !beat || !staff || !wrapRect || !hostRect) {
      hide();
      return;
    }

    // Bounds are relative to AlphaTab's render surface; translate into our wrapper.
    const surface = hostRef.current?.querySelector<HTMLElement>(".at-surface");
    const surfaceRect = surface?.getBoundingClientRect();
    const originX = (surfaceRect?.left ?? hostRect.left) - wrapRect.left;
    const originY = (surfaceRect?.top ?? hostRect.top) - wrapRect.top;
    const markerWidth = Math.max(20, Math.min(38, staff.h * 0.68));
    const next: MarkerBox = {
      left: Math.round(originX + beat.onNotesX - markerWidth / 2),
      top: Math.round(originY + staff.y - 6),
      width: Math.round(markerWidth),
      height: Math.round(staff.h + 12),
    };
    setMarker((previous) =>
      previous &&
      previous.left === next.left &&
      previous.top === next.top &&
      previous.width === next.width &&
      previous.height === next.height
        ? previous
        : next
    );
  }, [epoch, renderedKey, tex, bars, currentBar, currentIndex, page.start, pageCount, renderTick]);

  const label =
    bars && bars.length > 0
      ? `${pitched ? "高音谱表" : "单线节奏谱"}，${meter} 拍，共 ${bars.length} 小节${
          currentBar === undefined ? "" : `，当前第 ${currentBar + 1} 小节`
        }`
      : `${pitched ? "高音谱表" : "单线节奏谱"}占位，${meter} 拍`;

  return (
    <div ref={wrapRef} className="rhythm-score-host" role="img" aria-label={label}>
      {marker && (
        <div
          className="rhythm-score-current"
          style={{
            left: marker.left,
            top: marker.top,
            width: marker.width,
            height: marker.height,
          }}
        />
      )}
      <div ref={hostRef} className="rhythm-score-canvas" aria-hidden="true" />
      {failed && <span className="rhythm-score-error">谱面无法显示</span>}
    </div>
  );
}

export const RhythmStaff = memo(RhythmStaffImpl);
