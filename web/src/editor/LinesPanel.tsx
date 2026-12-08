// The transcript, one row per caption line: see what the AI decided, jump to a line,
// fix a word's spelling, or override a line's emotion.
import type { CSSProperties } from "react";
import { EMPHASIS_THRESHOLD } from "@captionit/shared/composition";
import {
  EMOTIONS,
  lineStart,
  type CaptionDoc,
  type Emotion,
  type Line,
  type Op,
  type ThisLine,
  type Word,
} from "@captionit/shared";

interface LinesPanelProps {
  doc: CaptionDoc;
  /** The line "is line" refers to; highlighted, and dimmer when it's only the last one shown. */
  thisLine?: ThisLine;
  onSeek: (seconds: number) => void;
  onOps: (ops: Op[]) => void;
}

export function LinesPanel({ doc, thisLine, onSeek, onOps }: LinesPanelProps) {
  if (!doc.lines.length) return null;

  function highlightFor(line: Line): LineHighlight {
    if (line.id !== thisLine?.line.id) return "none";
    return thisLine.onScreen ? "on-screen" : "last-shown";
  }

  return (
    <div className="panel lines">
      <h2>
        Lines <small>click to jump · double-click a word to fix spelling</small>
      </h2>
      <ul>
        {doc.lines.map((line) => (
          <LineRow key={line.id} line={line} highlight={highlightFor(line)} onSeek={onSeek} onOps={onOps} />
        ))}
      </ul>
    </div>
  );
}

// ---------- One line ----------

type LineHighlight = "none" | "on-screen" | "last-shown";

interface LineRowProps {
  line: Line;
  highlight: LineHighlight;
  onSeek: (seconds: number) => void;
  onOps: (ops: Op[]) => void;
}

function LineRow({ line, highlight, onSeek, onOps }: LineRowProps) {
  const start = lineStart(line);
  const emotion = line.emotion?.value ?? "neutral";
  const setByUser = line.emotion?.by === "user";

  function setEmotion(emotion: Emotion) {
    onOps([{ op: "setLineEmotion", lineIds: [line.id], emotion, by: "user" }]);
  }

  function fixSpelling(word: Word) {
    const text = prompt("Fix this word", word.text)?.trim();
    if (text && text !== word.text) {
      onOps([{ op: "setWordText", wordId: word.id, text, by: "user" }]);
    }
  }

  return (
    <li className={highlight} onClick={() => onSeek(start)}>
      <span className="time">{start.toFixed(1)}s</span>

      <span className="words">
        {line.words.map((word) => (
          <LineWord key={word.id} word={word} onFixSpelling={() => fixSpelling(word)} />
        ))}
      </span>

      <select
        value={emotion}
        className={setByUser ? "user" : ""}
        title={setByUser ? "Set by you" : "Picked by AI"}
        onClick={(e) => e.stopPropagation()} // don't also seek
        onChange={(e) => setEmotion(e.target.value as Emotion)}
      >
        {EMOTIONS.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </li>
  );
}

// ---------- One word ----------

/** Underlined = emphasised, italic = stretched; colour/bold show the word's style. */
function LineWord({ word, onFixSpelling }: { word: Word; onFixSpelling: () => void }) {
  const { prosody, style } = word;

  const classes = ["w"];
  if ((prosody?.emphasis ?? 0) >= EMPHASIS_THRESHOLD) classes.push("emph");
  if (prosody?.elongated) classes.push("long");

  const wordStyle: CSSProperties = {
    color: style.color?.value,
    fontWeight: style.bold?.value ? 800 : undefined,
  };

  const tooltip = prosody
    ? `loudness ${prosody.loudZ}, pitch ${prosody.pitchZ}, emphasis ${prosody.emphasis}`
    : undefined;

  return (
    <span
      className={classes.join(" ")}
      style={wordStyle}
      title={tooltip}
      onDoubleClick={(e) => {
        e.stopPropagation(); // don't also seek
        onFixSpelling();
      }}
    >
      {word.text}
    </span>
  );
}
