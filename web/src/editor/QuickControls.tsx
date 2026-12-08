// One-tap controls that don't need the AI: caption position and highlight colour.
import { POSITIONS, type CaptionDoc, type Op, type Position } from "@captionit/shared";

interface QuickControlsProps {
  doc: CaptionDoc;
  onOps: (ops: Op[]) => void;
}

export function QuickControls({ doc, onOps }: QuickControlsProps) {
  function setPosition(position: Position) {
    onOps([{ op: "setPosition", position, by: "user" }]);
  }

  function setHighlightColor(color: string) {
    onOps([{ op: "setAccent", color: color.toUpperCase(), by: "user" }]);
  }

  return (
    <div className="panel quick">
      <span>Position</span>
      <div className="seg">
        {POSITIONS.map((position) => (
          <button
            key={position}
            className={doc.style.position.value === position ? "active" : ""}
            onClick={() => setPosition(position)}
          >
            {position}
          </button>
        ))}
      </div>

      <span>Highlight</span>
      <input type="color" value={doc.style.accent} onChange={(e) => setHighlightColor(e.target.value)} />
    </div>
  );
}
