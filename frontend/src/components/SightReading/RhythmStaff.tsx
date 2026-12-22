import { useEffect, useMemo, useRef, useState } from "react";
import bravuraUrl from "@coderline/alphatab/font/Bravura.woff2?url";
import type { AlphaTabApi } from "@coderline/alphatab";
import { buildRhythmAlphaTex } from "../../sightreading/rhythmScore";
import type { Meter, RhythmEvent } from "../../sightreading/rhythm";

interface RhythmStaffProps {
  meter: Meter;
  events: RhythmEvent[];
  pitched: boolean;
}

/** 与主页共用的 AlphaTab；这里只做一张静态单谱表，不启用播放器。 */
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

export function RhythmStaff({ meter, events, pitched }: RhythmStaffProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<AlphaTabApi | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [failed, setFailed] = useState(false);
  const tex = useMemo(
    () => buildRhythmAlphaTex({ meter, events, pitched }),
    [meter, events, pitched]
  );

  useEffect(() => {
    let disposed = false;
    void import("@coderline/alphatab")
      .then(({ AlphaTabApi: Api }) => {
        if (disposed || !hostRef.current) return;
        try {
          const api = new Api(hostRef.current, SCORE_SETTINGS as never);
          apiRef.current = api;
          api.error.on(() => setFailed(true));
          api.renderFinished.on(() => setFailed(false));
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
      api.tex(tex);
    } catch {
      // 解析错误通常由 AlphaTab 的 error 事件上报；同步异常也转到下一帧标记。
      queueMicrotask(() => setFailed(true));
    }
  }, [tex, epoch]);

  const label = `${pitched ? "高音谱表" : "单线节奏谱"}，${meter} 拍，${events.length} 个音符或休止`;

  return (
    <div className="rhythm-score-host" role="img" aria-label={label}>
      <div ref={hostRef} className="rhythm-score-canvas" aria-hidden="true" />
      {failed && <span className="rhythm-score-error">谱面无法显示</span>}
    </div>
  );
}
