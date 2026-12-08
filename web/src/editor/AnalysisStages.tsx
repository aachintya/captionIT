// Progress chips under the preview: Captions → Emphasis → Emotion, plus how long they took.
import type { CaptionDoc, StageStatus } from "@captionit/shared";
import type { Project } from "../api";
import { formatSeconds } from "./time";

const STAGE_LABELS = {
  transcript: "Captions",
  prosody: "Emphasis",
  emotion: "Emotion",
} as const;

type StageKey = keyof typeof STAGE_LABELS;
const STAGE_ORDER: StageKey[] = ["transcript", "prosody", "emotion"];

function StageIcon({ status }: { status: StageStatus }) {
  switch (status) {
    case "running":
      return <i className="spin" />;
    case "done":
      return <>✓ </>;
    case "failed":
      return <>✕ </>;
    default: // pending or skipped
      return <>· </>;
  }
}

export function AnalysisStages({ project, doc }: { project: Project; doc: CaptionDoc }) {
  const { captionsVisible, total } = project.timings;

  let timingText = "";
  if (captionsVisible !== undefined) {
    timingText = `captions in ${formatSeconds(captionsVisible)}`;
    if (total !== undefined) timingText += ` · all done in ${formatSeconds(total)}`;
  }

  return (
    <div className="stages">
      {STAGE_ORDER.map((stage) => {
        const status = doc.stages[stage];
        return (
          <span key={stage} className={`stage ${status}`}>
            <StageIcon status={status} />
            {STAGE_LABELS[stage]}
          </span>
        );
      })}
      {timingText && <span className="timing">{timingText}</span>}
    </div>
  );
}
