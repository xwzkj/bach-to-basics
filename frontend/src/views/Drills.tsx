import { SightReadingView } from "./SightReadingView";
import { EarTraining } from "./EarTraining";
import { RhythmTraining } from "./RhythmTraining";
import "./drills.css";

export type DrillMode = "sight" | "ear" | "rhythm";

const DRILL_TABS: { id: DrillMode; label: string; title: string }[] = [
  { id: "sight", label: "读谱", title: "读谱练习" },
  { id: "ear", label: "听音", title: "听音练习" },
  { id: "rhythm", label: "节奏", title: "节奏练习" },
];

export function DrillSwitch({
  mode,
  onChange,
}: {
  mode: DrillMode;
  onChange: (mode: DrillMode) => void;
}) {
  return (
    <div className="drill-switch" role="tablist" aria-label="练习类型">
      {DRILL_TABS.map(({ id, label, title }) => (
        <button
          key={id}
          type="button"
          role="tab"
          title={title}
          aria-selected={mode === id}
          aria-label={title}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const DRILL_VIEWS = {
  sight: SightReadingView,
  ear: EarTraining,
  rhythm: RhythmTraining,
};

export function Drills({ mode }: { mode: DrillMode }) {
  const ActiveDrill = DRILL_VIEWS[mode];
  return (
    <div className="flex flex-col flex-1 min-w-0 min-h-0">
      <ActiveDrill />
    </div>
  );
}
